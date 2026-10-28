import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { people } from '@/data/chat';
import { fromPrice, type CampusEvent } from '@/data/events';
import { compact, naira } from '@/lib/format';
import type { EventTiming } from '@/lib/events';
import { useEvents } from '@/store/events';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export function priceLabel(e: CampusEvent) {
  const from = fromPrice(e);
  if (from === 0) return e.tiers.every((t) => t.price === 0) ? 'Free' : 'Free entry';
  return e.tiers.length > 1 ? `From ${naira(from)}` : naira(from);
}

/** White calendar block: "OCT / 31". */
export function DateBlock({ timing, size = 52 }: { timing: EventTiming; size?: number }) {
  return (
    <View style={[styles.dateBlock, { width: size, height: size + 4 }]}>
      <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.dateTop}>
        <Text style={{ fontFamily: fonts.extrabold, fontSize: 10, letterSpacing: 0.8, color: '#fff' }}>{timing.live ? 'NOW' : timing.month}</Text>
      </LinearGradient>
      <Text style={{ fontFamily: fonts.display, fontSize: size * 0.42, lineHeight: size * 0.5, color: '#0D0C1D' }}>{timing.dayNum}</Text>
    </View>
  );
}

export function FriendsGoing({ event, size = 24, onDark }: { event: CampusEvent; size?: number; onDark?: boolean }) {
  const t = useTheme();
  const friends = event.friends.map((id) => people[id]).filter(Boolean);
  return (
    <View style={styles.inline}>
      <View style={{ flexDirection: 'row' }}>
        {friends.slice(0, 3).map((p, i) => (
          <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -8, borderRadius: size, borderWidth: 2, borderColor: onDark ? '#fff' : t.surface }}>
            <Avatar initials={p.initials} photo={p.avatar} size={size} />
          </View>
        ))}
      </View>
      <Text variant="small" color="textMuted" numberOfLines={1} style={[{ flexShrink: 1 }, onDark && { color: 'rgba(255,255,255,0.9)' }]}>
        {friends.length > 0 ? `${friends[0].name.split(' ')[0]}${friends.length > 1 ? ` +${friends.length - 1}` : ''} · ` : ''}
        {compact(event.going)} going
      </Text>
    </View>
  );
}

/** Photo-led card for grids and feeds. */
export function EventCard({ event, timing, height = 168 }: { event: CampusEvent; timing: EventTiming; height?: number }) {
  const t = useTheme();
  const ticketed = useEvents((s) => s.tickets.some((tk) => tk.eventId === event.id));
  const almostFull = event.going / event.capacity > 0.85;
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.push(`/event/${event.id}`)} style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Photo id={event.photo} requestWidth={640} requestHeight={height * 2} height={height} fallbackEmoji={event.emoji} fallbackGradient={event.gradient}>
        <LinearGradient colors={['rgba(13,12,29,0)', 'rgba(13,12,29,0.55)']} style={StyleSheet.absoluteFill} />
        <View style={styles.cardTop}>
          <DateBlock timing={timing} />
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            {timing.live ? (
              <View style={[styles.live, { backgroundColor: t.danger }]}>
                <PulseDot color="#fff" size={7} />
                <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, color: '#fff' }}>LIVE</Text>
              </View>
            ) : (
              <Badge label={event.category} tone="inverse" />
            )}
            {ticketed && <Badge label="Ticket" tone="success" icon="ticket" />}
          </View>
        </View>
        <View style={styles.cardBottom}>
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 13, color: '#fff' }}>
            {timing.day} · {timing.time}
          </Text>
        </View>
      </Photo>
      <View style={styles.cardBody}>
        <Text variant="title" numberOfLines={2} style={{ minHeight: 44 }}>
          {event.title}
        </Text>
        <View style={styles.inline}>
          <Icon name="location-outline" size={14} color="textMuted" />
          <Text variant="small" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
            {event.venue}
          </Text>
        </View>
        <View style={[styles.cardFoot, { borderTopColor: t.border }]}>
          <View style={{ flex: 1 }}>
            <FriendsGoing event={event} size={22} />
          </View>
          <View style={[styles.price, { backgroundColor: fromPrice(event) === 0 ? t.successSoft : t.primarySoft }]}>
            <Text variant="smallStrong" style={{ color: fromPrice(event) === 0 ? t.success : t.primary }}>
              {priceLabel(event)}
            </Text>
          </View>
        </View>
        {almostFull && (
          <Text variant="small" color="danger" style={{ fontSize: 12 }}>
            🔥 {event.capacity - event.going} spots left
          </Text>
        )}
      </View>
    </Tap>
  );
}

/** Compact row for side rails and community pages. */
export function EventRow({ event, timing }: { event: CampusEvent; timing: EventTiming }) {
  const t = useTheme();
  return (
    <Tap scaleTo={0.98} onPress={() => router.push(`/event/${event.id}`)} style={styles.row}>
      <Photo id={event.photo} requestWidth={96} requestHeight={96} width={48} height={48} radius={14} fallbackEmoji={event.emoji} fallbackGradient={event.gradient}>
        <Stripes color="rgba(255,255,255,0.06)" />
      </Photo>
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="smallStrong" numberOfLines={1}>
          {event.title}
        </Text>
        <Text variant="small" color={timing.live ? 'danger' : 'textMuted'} style={{ fontSize: 12 }} numberOfLines={1}>
          {timing.live ? 'Happening now' : `${timing.day} · ${timing.time}`} · {event.venue}
        </Text>
        <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
          {compact(event.going)} going
        </Text>
      </View>
      <View style={[styles.price, { backgroundColor: fromPrice(event) === 0 ? t.successSoft : t.primarySoft }]}>
        <Text variant="smallStrong" style={{ color: fromPrice(event) === 0 ? t.success : t.primary, fontSize: 12 }}>
          {fromPrice(event) === 0 ? 'Free' : naira(fromPrice(event))}
        </Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateBlock: { borderRadius: 12, backgroundColor: '#fff', overflow: 'hidden', alignItems: 'center' },
  dateTop: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 2 },
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', padding: 12 },
  cardBottom: { position: 'absolute', left: 12, bottom: 10 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, height: 24, borderRadius: radius.pill },
  cardBody: { padding: 14, gap: 8 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  price: { paddingHorizontal: 10, height: 28, borderRadius: radius.pill, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
