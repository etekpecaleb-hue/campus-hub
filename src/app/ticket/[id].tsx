import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { TicketPass } from '@/components/events/ticket-pass';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { eventById } from '@/data/events';
import { useEventTiming } from '@/hooks/use-events';
import { useLayout } from '@/hooks/use-layout';
import { clockTime } from '@/lib/format';
import { useEvents } from '@/store/events';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function TicketScreen() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const ticket = useEvents((s) => s.tickets.find((tk) => tk.id === id));
  const event = ticket ? eventById(ticket.eventId) : undefined;
  const timing = useEventTiming(event);

  useEffect(() => {
    if (fresh === '1') toast('Saved to My tickets — it works offline', '🎟️');
  }, [fresh]);

  if (!ticket || !event || !timing) {
    return (
      <Screen>
        <Header title="Ticket not found" />
        <View style={{ padding: 24, gap: 12 }}>
          <Text color="textMuted">This ticket isn’t on this device. Tickets you buy show up in My tickets.</Text>
          <Button title="My tickets" icon="ticket-outline" onPress={() => router.replace('/tickets')} />
        </View>
      </Screen>
    );
  }

  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'calendar-outline', label: 'Add to calendar', onPress: () => toast(`${event.title} added to your calendar`, '📅') },
    { icon: 'navigate-outline', label: 'Directions', onPress: () => toast(`Walking route to ${event.venue} opens on the campus map`, '🗺️') },
    {
      icon: 'swap-horizontal-outline',
      label: 'Transfer',
      onPress: () => toast('Pick a friend — they get a fresh code and this one stops working', '🔁'),
    },
    { icon: 'information-circle-outline', label: 'Event details', onPress: () => router.push(`/event/${event.id}`) },
  ];

  const body = (
    <View style={{ gap: 18, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
      <Animated.View entering={FadeInDown.springify().damping(16)}>
        <TicketPass ticket={ticket} event={event} timing={timing} />
      </Animated.View>
      <View style={styles.actions}>
        {actions.map((a) => (
          <Tap key={a.label} onPress={a.onPress} style={styles.action}>
            <View style={[styles.actionIcon, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Icon name={a.icon} size={20} />
            </View>
            <Text variant="small" center style={{ fontSize: 12 }}>
              {a.label}
            </Text>
          </Tap>
        ))}
      </View>
      <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
        <Icon name="cloud-offline-outline" size={16} color="textMuted" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          Saved on this phone, so it opens with no data at the gate. Bought {clockTime(ticket.boughtAt)} · {ticket.id}
        </Text>
      </View>
    </View>
  );

  if (isDesktop) {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: t.background }} contentContainerStyle={{ padding: 32, paddingBottom: 56 }}>
        <View style={{ gap: 20 }}>
          <Tap onPress={() => router.push('/tickets')} style={styles.back}>
            <Icon name="arrow-back" size={16} color="textMuted" />
            <Text variant="smallStrong" color="textMuted">
              My tickets
            </Text>
          </Tap>
          {body}
        </View>
      </ScrollView>
    );
  }

  return (
    <Screen>
      <Header title="Your ticket" subtitle={event.title} onBack={() => (router.canGoBack() ? router.back() : router.replace('/tickets'))} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>{body}</ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  action: { flex: 1, alignItems: 'center', gap: 6 },
  actionIcon: { width: 52, height: 52, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', width: '100%', maxWidth: 420 },
});
