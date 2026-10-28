import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useVendorHours } from '@/hooks/use-live-vendor';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/clock';
import { dayLabel, todayKey, WEEK, type OpenStatus } from '@/lib/hours';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Storefront hours: live status line that expands into the full week. */
export function HoursList({ vendorId, status, startOpen }: { vendorId: string; status: OpenStatus; startOpen?: boolean }) {
  const t = useTheme();
  const hours = useVendorHours(vendorId);
  const now = useNow(60_000);
  const today = todayKey(zonedDate(now));
  const [open, setOpen] = useState(!!startOpen);
  const color = status.open ? (status.closingSoon ? t.warning : t.success) : t.danger;

  return (
    <View style={[styles.wrap, { backgroundColor: t.surfaceAlt }]}>
      <Tap scaleTo={0.99} onPress={() => setOpen(!open)} style={styles.head} accessibilityLabel="Opening hours">
        <Icon name="time" size={16} tint={color} />
        <Text variant="smallStrong" style={{ color, flex: 1 }}>
          {status.text}
        </Text>
        <Text variant="small" color="textMuted">
          {open ? 'Hide hours' : 'See hours'}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} color="textMuted" />
      </Tap>
      {open && (
        <Animated.View entering={FadeIn.duration(180)} style={{ gap: 6, paddingTop: 4 }}>
          {WEEK.map(({ key, long }) => {
            const isToday = key === today;
            return (
              <View key={key} style={styles.row}>
                <Text variant={isToday ? 'smallStrong' : 'small'} color={isToday ? 'text' : 'textMuted'} style={{ width: 96 }}>
                  {long}
                </Text>
                <Text variant={isToday ? 'smallStrong' : 'small'} color={hours[key].open ? (isToday ? 'text' : 'textMuted') : 'textFaint'} style={{ flex: 1 }}>
                  {dayLabel(hours[key])}
                </Text>
              </View>
            );
          })}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
