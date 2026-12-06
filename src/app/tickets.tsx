import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { DateBlock } from '@/components/events/event-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import type { CampusEvent } from '@/data/events';
import { useCatalogueEvents } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/clock';
import { eventTiming } from '@/lib/events';
import { useEvents, type Ticket } from '@/store/events';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function TicketsScreen() {
  const { isDesktop } = useLayout();
  const tickets = useEvents((s) => s.tickets);
  const events = useCatalogueEvents();
  const now = zonedDate(useNow(60_000));
  const rows = tickets
    .map((ticket) => {
      const event = events.find((e) => e.id === ticket.eventId);
      return event ? { ticket, event, timing: eventTiming(event, now) } : undefined;
    })
    .filter((r) => r !== undefined)
    .sort((a, b) => a.timing.minutes - b.timing.minutes);

  const cards = rows.map((r, i) => (
    <Animated.View key={r.ticket.id} entering={FadeInDown.delay(i * 60).duration(220)}>
      <TicketRow {...r} />
    </Animated.View>
  ));

  const empty = (
    <View style={styles.empty}>
      <Text style={{ fontSize: 48 }}>🎟️</Text>
      <Text variant="h3">No tickets yet</Text>
      <Text color="textMuted" center>
        Dinners, hackathons, matches and culture nights — grab a spot and it lands here, ready to scan.
      </Text>
      <Button title="Find events" icon="calendar-outline" variant="brand" onPress={() => router.push('/events')} />
    </View>
  );

  if (isDesktop) {
    return (
      <Page>
        <PageHeader
          eyebrow="Wallet"
          title="My tickets"
          subtitle="Every ticket is saved on this device and opens offline at the gate."
          right={<Button title="Find events" icon="calendar-outline" variant="secondary" onPress={() => router.push('/events')} />}
        />
        {rows.length ? (
          <Grid minItemWidth={420} maxColumns={2} gap={16}>
            {cards}
          </Grid>
        ) : (
          empty
        )}
      </Page>
    );
  }

  return (
    <Screen>
      <Header title="My tickets" subtitle={`${rows.length} saved · work offline`} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>{rows.length ? cards : empty}</ScrollView>
    </Screen>
  );
}

function TicketRow({ ticket, event, timing }: { ticket: Ticket; event: CampusEvent; timing: ReturnType<typeof eventTiming> }) {
  const t = useTheme();
  const tier = event.tiers.find((x) => x.id === ticket.tierId);
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.push(`/ticket/${ticket.id}`)} style={[styles.row, { backgroundColor: t.surface, borderColor: timing.live ? t.danger : t.border }]}>
      <Photo id={event.photo} requestWidth={220} requestHeight={260} width={96} style={{ alignSelf: 'stretch' }} fallbackEmoji={event.emoji} fallbackGradient={event.gradient}>
        <View style={styles.dateOnPhoto}>
          <DateBlock timing={timing} size={44} />
        </View>
      </Photo>
      <View style={styles.rowBody}>
        <Text variant="title" numberOfLines={2}>
          {event.title}
        </Text>
        <Text variant="small" color={timing.live ? 'danger' : 'textMuted'} numberOfLines={1}>
          {timing.live ? 'Happening now' : `${timing.day} · ${timing.time}`} · {event.venue}
        </Text>
        <View style={styles.inline}>
          <Badge label={`${ticket.qty} × ${tier?.name ?? 'General'}`} tone="primary" icon="ticket" />
          {!timing.live && (
            <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
              {timing.startsIn}
            </Text>
          )}
        </View>
      </View>
      <View style={[styles.stub, { borderLeftColor: t.border }]}>
        <Icon name="qr-code" size={26} color="text" />
        <Text variant="small" color="textMuted" style={{ fontSize: 11 }}>
          Show
        </Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: 10, padding: 32, maxWidth: 420, alignSelf: 'center' },
  row: { flexDirection: 'row', borderRadius: radius.xl, borderWidth: 1, overflow: 'hidden', minHeight: 116 },
  dateOnPhoto: { position: 'absolute', left: 10, top: 10 },
  rowBody: { flex: 1, padding: 14, gap: 6, justifyContent: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  stub: { width: 70, alignItems: 'center', justifyContent: 'center', gap: 4, borderLeftWidth: 1, borderStyle: 'dashed' },
});
