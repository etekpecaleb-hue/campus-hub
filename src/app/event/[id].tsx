import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DirectionsSheet } from '@/components/events/directions-sheet';
import { FriendsGoing } from '@/components/events/event-card';
import { shareLink } from '@/components/share-sheet';
import { PaymentOverlay, PaymentPicker, stageFor, type PayStage } from '@/components/pay/payment';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton, Divider, Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Stepper } from '@/components/ui/stepper';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { communityById, people } from '@/data/chat';
import type { CampusEvent } from '@/data/events';
import { me } from '@/data/user';
import { useCatalogueEvent, useCatalogueReady } from '@/hooks/use-catalogue';
import { useEventTiming } from '@/hooks/use-events';
import { useLayout } from '@/hooks/use-layout';
import { MAX_TICKETS_PER_ORDER, quoteTickets, type EventTiming } from '@/lib/events';
import { compact, naira } from '@/lib/format';
import { fmtTime } from '@/lib/hours';
import { dbTierId, ordersLive } from '@/lib/catalogue';
import { payments, PaymentError, reserveServerTickets } from '@/lib/payments';
import { eventLink } from '@/lib/share';
import { useEvents } from '@/store/events';
import type { PaymentMethod } from '@/store/orders';
import { usePayments } from '@/store/payments';
import { useGuest } from '@/store/session';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useCatalogueEvent(id);
  const ready = useCatalogueReady();
  const timing = useEventTiming(event);
  if (!ready) return <Screen />;
  if (!event || !timing) {
    return (
      <Screen>
        <Header title="Event not found" />
        <View style={{ padding: 24, gap: 12 }}>
          <Text color="textMuted">This event may have been cancelled or moved.</Text>
          <Button title="See all events" icon="calendar-outline" onPress={() => router.replace('/events')} />
        </View>
      </Screen>
    );
  }
  return <EventDetail event={event} timing={timing} />;
}

function EventDetail({ event, timing }: { event: CampusEvent; timing: EventTiming }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const guest = useGuest();
  const tickets = useEvents((s) => s.tickets);
  const interested = useEvents((s) => !!s.interested[event.id]);
  const toggleInterested = useEvents((s) => s.toggleInterested);
  const buy = useEvents((s) => s.buy);

  const [tierId, setTierId] = useState(event.tiers[0].id);
  const [qty, setQty] = useState(1);
  // Starts on what you picked in Profile → Payment methods.
  const [payment, setPayment] = useState<PaymentMethod>(() => usePayments.getState().preferred);
  const [directions, setDirections] = useState(false);
  const [stage, setStage] = useState<PayStage>('idle');

  const mine = tickets.filter((tk) => tk.eventId === event.id);
  const tier = event.tiers.find((x) => x.id === tierId) ?? event.tiers[0];
  const maxQty = Math.min(MAX_TICKETS_PER_ORDER, tier.left ?? MAX_TICKETS_PER_ORDER);
  const q = quoteTickets(tier.price, qty);
  const host = people[event.hostId];
  const community = event.communityId ? communityById(event.communityId) : undefined;
  const spotsLeft = event.capacity - event.going;

  const get = async () => {
    setStage('processing');
    const server: { id: string | null } = { id: null };
    // Mock: today's simulated confirmation. Paystack: the server books and prices the tickets first.
    const result = await payments.pay({
      amount: q.total,
      method: payment,
      simulateMs: q.total > 0 ? 1600 : 700,
      onStep: (step) => setStage(stageFor(step)),
      target: async () => {
        const dbTier = dbTierId(event.id, tier.id);
        if (!dbTier) throw new PaymentError('not_available', 'Tickets for this event aren’t sold online yet.');
        const target = await reserveServerTickets(dbTier, qty);
        server.id = target.id;
        return target;
      },
    });
    if (!result.ok) {
      setStage('idle');
      toast(result.message, result.cancelled ? '↩️' : '⚠️');
      return;
    }
    if (ordersLive && server.id) {
      // The ticket is valid on the server now: show it with the code the gate scanner reads.
      const booked = server.id;
      const id = await useEvents
        .getState()
        .fetchTicket(booked)
        .catch(() => null);
      setStage('success');
      setTimeout(() => router.replace(id ? { pathname: '/ticket/[id]', params: { id, fresh: '1' } } : '/tickets'), 1200);
      return;
    }
    const ticketId = buy({
      eventId: event.id,
      tierId: tier.id,
      qty,
      holder: `${me.firstName} ${me.lastName}`,
      total: q.total,
      payment: q.total > 0 ? payment : undefined,
    });
    setStage('success');
    setTimeout(() => router.replace({ pathname: '/ticket/[id]', params: { id: ticketId, fresh: '1' } }), 1200);
  };

  // Guests can look at every event; tickets live in an account (it's also how refunds reach you).
  const cta = guest ? (
    <View style={{ gap: 8 }}>
      <Button title="Join to get tickets" variant="brand" size="lg" full icon="person-add" onPress={() => router.push('/onboarding')} />
      <Text variant="small" color="textMuted" center>
        Tickets live in your account.{' '}
        <Text variant="smallStrong" color="primary" onPress={() => router.push('/login')}>
          Log in
        </Text>
      </Text>
    </View>
  ) : (
    <Button
      title={q.total > 0 ? `Pay ${naira(q.total)}` : qty > 1 ? `Get ${qty} free tickets` : 'Get free ticket'}
      variant="brand"
      size="lg"
      full
      icon={q.total > 0 ? 'lock-closed' : 'ticket'}
      onPress={get}
    />
  );

  const hero = (
    <View style={[styles.hero, isDesktop && styles.heroDesk]}>
      <Photo id={event.photo} requestWidth={isDesktop ? 1200 : 760} requestHeight={isDesktop ? 720 : 640} style={StyleSheet.absoluteFill} fallbackEmoji={event.emoji} fallbackGradient={event.gradient} />
      <LinearGradient colors={['rgba(13,12,29,0.25)', 'rgba(13,12,29,0.1)', 'rgba(13,12,29,0.92)']} locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
      <Stripes color="rgba(255,255,255,0.04)" />
      <View style={[styles.heroTop, { paddingTop: isDesktop ? 16 : insets.top + 8 }]}>
        <CircleButton icon="chevron-back" label="Back" variant="glass" onPress={() => (router.canGoBack() ? router.back() : router.replace('/events'))} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <CircleButton icon="share-outline" label="Share" variant="glass" onPress={() => shareLink({ title: event.title, text: `${event.title} — get your ticket on Campus Hub`, url: eventLink(event.id) })} />
          <CircleButton
            icon={interested ? 'star' : 'star-outline'}
            label="Interested"
            variant="glass"
            onPress={() => {
              toggleInterested(event.id);
              toast(interested ? 'Removed from interested' : 'We’ll remind you 2 hours before it starts', interested ? '☆' : '⭐');
            }}
          />
        </View>
      </View>
      <View style={styles.heroBody}>
        <View style={styles.inline}>
          {timing.live ? (
            <View style={[styles.live, { backgroundColor: t.danger }]}>
              <PulseDot color="#fff" size={7} />
              <Text style={{ fontFamily: fonts.extrabold, fontSize: 11, color: '#fff' }}>HAPPENING NOW</Text>
            </View>
          ) : (
            <Badge label={event.category} tone="accent" />
          )}
          {interested && <Badge label="Interested" tone="inverse" icon="star" />}
        </View>
        <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 44 : 32, lineHeight: isDesktop ? 48 : 36, color: '#fff' }}>{event.title}</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: 'rgba(255,255,255,0.85)' }}>
          {timing.date} · {timing.time} · {event.venue}
        </Text>
      </View>
    </View>
  );

  const facts = (
    <Card padded={false}>
      <Fact icon="calendar" title={`${timing.date}, ${timing.time} – ${fmtTime(event.start + event.durationMin)}`} detail={timing.live ? 'Happening right now' : `Starts ${timing.startsIn}`} detailTone={timing.live ? 'danger' : 'primary'} />
      <Divider style={{ marginLeft: 60 }} />
      <Fact icon="location" title={event.venue} detail="Directions" onPress={() => setDirections(true)} />
      <Divider style={{ marginLeft: 60 }} />
      <Fact
        icon="people"
        title={host ? `Hosted by ${host.name}` : 'Campus event'}
        detail={community ? `From the ${community.name} community` : 'Verified organiser'}
        onPress={community ? () => router.push(`/community/${community.id}`) : undefined}
      />
      {event.dressCode && (
        <>
          <Divider style={{ marginLeft: 60 }} />
          <Fact icon="shirt" title={`Dress code: ${event.dressCode}`} detail="Strictly encouraged, never enforced" />
        </>
      )}
      {directions && <DirectionsSheet venue={event.venue} placeId={event.placeId} onClose={() => setDirections(false)} />}
    </Card>
  );

  const going = (
    <Card style={{ gap: 10 }}>
      <View style={styles.between}>
        <FriendsGoing event={event} size={30} />
        {host && <Avatar initials={host.initials} photo={host.avatar} size={30} />}
      </View>
      <View style={[styles.bar, { backgroundColor: t.surfaceAlt }]}>
        <LinearGradient colors={['#E8B923', '#067C35']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.barFill, { width: `${Math.min(100, (event.going / event.capacity) * 100)}%` }]} />
      </View>
      <Text variant="small" color={spotsLeft < event.capacity * 0.15 ? 'danger' : 'textMuted'}>
        {compact(event.going)} going · {spotsLeft < event.capacity * 0.15 ? `only ${spotsLeft} spots left` : `${compact(spotsLeft)} spots left`}
      </Text>
    </Card>
  );

  const about = (
    <View style={{ gap: 12 }}>
      <Text variant="h3">About</Text>
      <Text color="textMuted">{event.about}</Text>
      <View style={{ gap: 10 }}>
        {event.highlights.map((h) => (
          <View key={h} style={[styles.inline, { alignItems: 'flex-start' }]}>
            <View style={[styles.tick, { backgroundColor: t.primarySoft }]}>
              <Icon name="checkmark" size={13} color="primary" />
            </View>
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              {h}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );

  const ticketsPanel = (
    <View style={{ gap: 14 }}>
      {mine.length > 0 && (
        <Tap onPress={() => router.push(`/ticket/${mine[0].id}`)} style={[styles.have, { backgroundColor: t.successSoft }]}>
          <Icon name="ticket" size={18} color="success" />
          <Text variant="smallStrong" style={{ flex: 1, color: t.success }}>
            You have {mine.reduce((n, tk) => n + tk.qty, 0)} ticket{mine.reduce((n, tk) => n + tk.qty, 0) > 1 ? 's' : ''} for this
          </Text>
          <Text variant="smallStrong" style={{ color: t.success }}>
            View
          </Text>
        </Tap>
      )}
      <Text variant="h3">{mine.length ? 'Get more tickets' : 'Tickets'}</Text>
      <View style={{ gap: 8 }}>
        {event.tiers.map((x) => {
          const selected = x.id === tier.id;
          return (
            <Tap
              key={x.id}
              scaleTo={0.99}
              onPress={() => {
                setTierId(x.id);
                setQty((n) => Math.min(n, Math.min(MAX_TICKETS_PER_ORDER, x.left ?? MAX_TICKETS_PER_ORDER)));
              }}
              accessibilityRole="radio"
              aria-checked={selected}
              style={[styles.tier, { backgroundColor: selected ? t.primarySoft : t.surface, borderColor: selected ? t.primary : t.border }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.inline}>
                  <Text variant="bodyStrong">{x.name}</Text>
                  {x.left !== undefined && x.left <= 25 && <Badge label={`${x.left} left`} tone="danger" />}
                </View>
                <Text variant="small" color="textMuted">
                  {x.perks}
                </Text>
              </View>
              <Text variant="price" style={{ color: x.price === 0 ? t.success : t.text }}>
                {x.price === 0 ? 'Free' : naira(x.price)}
              </Text>
              <View style={[styles.radio, { borderColor: selected ? t.primary : t.border }]}>
                {selected && <Animated.View entering={FadeIn.duration(220)} style={[styles.radioDot, { backgroundColor: t.primary }]} />}
              </View>
            </Tap>
          );
        })}
      </View>
      <View style={styles.between}>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">How many?</Text>
          <Text variant="small" color="textMuted">
            Up to {maxQty} per order · one code admits everyone
          </Text>
        </View>
        <Stepper removable={false} value={qty} onIncrement={() => setQty((n) => Math.min(maxQty, n + 1))} onDecrement={() => setQty((n) => Math.max(1, n - 1))} />
      </View>
      {q.total > 0 && (
        <>
          <PaymentPicker value={payment} onChange={setPayment} />
          <Card style={{ gap: 8 }}>
            <Row label={`${qty} × ${tier.name}`} value={naira(q.subtotal)} />
            <Row label="Booking fee" value={naira(q.fee)} />
            <Divider />
            <View style={styles.between}>
              <Text variant="h3">Total</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, color: t.text }}>{naira(q.total)}</Text>
            </View>
          </Card>
        </>
      )}
      <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
        <Icon name="shield-checkmark" size={16} color="trust" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          {q.total > 0
            ? 'The organiser is paid after the event. If it’s cancelled, you get every naira back automatically.'
            : 'Free, but your spot is held for you — cancel any time so someone else can come.'}
        </Text>
      </View>
    </View>
  );

  const overlay = (
    <PaymentOverlay
      stage={stage}
      amount={q.total}
      method={payment}
      done={q.total > 0 ? `Your ticket${qty > 1 ? 's are' : ' is'} ready 🎟️` : `See you at ${event.venue} 🎉`}
    />
  );

  if (isDesktop) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: t.background }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.deskScroll}>
          <View style={styles.deskMain}>
            {hero}
            <View style={styles.deskCols}>
              <View style={{ flex: 1, gap: 18 }}>
                {facts}
                {about}
              </View>
              <View style={{ width: 300 }}>{going}</View>
            </View>
          </View>
        </ScrollView>
        <View style={[styles.deskSide, { borderLeftColor: t.border, backgroundColor: t.surface }]}>
          <ScrollView contentContainerStyle={{ padding: 22, gap: 14 }}>{ticketsPanel}</ScrollView>
          <View style={[styles.deskCta, { borderTopColor: t.border }]}>{cta}</View>
        </View>
        {overlay}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        {hero}
        <View style={{ padding: 16, gap: 18 }}>
          {facts}
          {going}
          {about}
          {ticketsPanel}
        </View>
      </ScrollView>
      <View style={[styles.payBar, { backgroundColor: t.background, borderTopColor: t.border, paddingBottom: Math.max(insets.bottom, 12) }]}>{cta}</View>
      {overlay}
    </View>
  );
}

function Fact({ icon, title, detail, detailTone = 'textMuted', onPress }: { icon: IconName; title: string; detail: string; detailTone?: 'textMuted' | 'primary' | 'danger'; onPress?: () => void }) {
  const t = useTheme();
  const body: ReactNode = (
    <>
      <View style={[styles.factIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name={icon} size={18} color="primary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="small" color={detailTone}>
          {detail}
        </Text>
      </View>
      {onPress && <Icon name="chevron-forward" size={16} color="textFaint" />}
    </>
  );
  return onPress ? (
    <Tap onPress={onPress} scaleTo={0.99} style={styles.fact}>
      {body}
    </Tap>
  ) : (
    <View style={styles.fact}>{body}</View>
  );
}

function Row({ label, value, hint, struck }: { label: string; value: string; hint?: string; struck?: string }) {
  return (
    <View style={styles.between}>
      <Text color="textMuted">
        {label}
        {hint ? ` · ${hint}` : ''}
      </Text>
      <View style={styles.inline}>
        {struck && (
          <Text variant="small" color="textFaint" style={{ textDecorationLine: 'line-through' }}>
            {struck}
          </Text>
        )}
        <Text variant="bodyStrong">{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { height: 420, justifyContent: 'space-between', overflow: 'hidden' },
  heroDesk: { height: 440, borderRadius: radius.xxl },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  heroBody: { padding: 20, gap: 10 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 24, borderRadius: radius.pill },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  factIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  tick: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  have: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  tier: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg, borderWidth: 1.5 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 11, height: 11, borderRadius: 6 },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  payBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  deskScroll: { paddingHorizontal: 32, paddingTop: 24, paddingBottom: 56 },
  deskMain: { width: '100%', maxWidth: 900, alignSelf: 'center', gap: 24 },
  deskCols: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  deskSide: { width: 400, borderLeftWidth: StyleSheet.hairlineWidth },
  deskCta: { padding: 20, borderTopWidth: StyleSheet.hairlineWidth },
});
