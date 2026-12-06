import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { isLive } from '@/lib/backend/config';
import { PORTALS } from '@/lib/backend/portals';
import { loadPush } from '@/lib/notify/sync';
import { useSession } from '@/store/session';
import { useTheme } from '@/theme/use-theme';

/** "Not now" holds until the app is next opened. */
let dismissed = false;

const COPY = {
  order: { title: 'Know the moment it moves', detail: 'Get a buzz when your order is ready and when your runner reaches the drop spot.' },
  inbox: { title: 'Get alerts on your lock screen', detail: 'Order steps, notices from the school and event reminders, as they happen.' },
};

/**
 * Asks for permission to send notifications, at a moment it makes sense (after ordering, or in the
 * inbox), before the system prompt. Shows only in live mode, on a phone that can receive pushes,
 * when the person hasn't decided yet. Renders nothing otherwise, so mock mode looks as it always has.
 */
export function PushPrompt({ reason, style }: { reason: keyof typeof COPY; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!isLive || dismissed) return;
    let alive = true;
    void loadPush().then(async (push) => {
      const undecided = push.supported && (await push.permission()) === 'undetermined';
      if (alive && undecided && !dismissed) setShow(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!show) return null;

  const turnOn = async () => {
    setShow(false);
    const push = await loadPush();
    if (await push.request()) await push.register(PORTALS.filter((p) => useSession.getState()[p]));
  };
  const notNow = () => {
    dismissed = true;
    setShow(false);
  };

  return (
    <Animated.View entering={FadeIn.duration(220)} style={style}>
      <Card style={{ gap: 12 }}>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: t.primarySoft }]}>
            <Icon name="notifications" size={20} color="primary" />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">{COPY[reason].title}</Text>
            <Text variant="small" color="textMuted">
              {COPY[reason].detail}
            </Text>
          </View>
        </View>
        <View style={styles.note}>
          <Icon name="shield-checkmark" size={14} color="trust" />
          <Text variant="small" color="trust" style={{ flex: 1 }}>
            Pickup codes and seal numbers never show on your lock screen.
          </Text>
        </View>
        <View style={styles.actions}>
          <Button title="Not now" variant="ghost" size="sm" onPress={notNow} />
          <Button title="Turn on" icon="notifications-outline" size="sm" onPress={() => void turnOn()} />
        </View>
      </Card>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
