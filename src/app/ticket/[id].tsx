import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ChatPickerModal } from '@/components/chat/chat-picker';
import { DirectionsSheet } from '@/components/events/directions-sheet';
import { TicketPass, type PassStamp } from '@/components/events/ticket-pass';
import { TransferSheet } from '@/components/events/transfer-sheet';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { firstName } from '@/data/chat';
import { useCatalogueEvent, useCatalogueReady } from '@/hooks/use-catalogue';
import { useEventTiming } from '@/hooks/use-events';
import { useLayout } from '@/hooks/use-layout';
import { isUuid, ordersLive } from '@/lib/catalogue';
import { calendarLink } from '@/lib/events';
import { clockTime } from '@/lib/format';
import { useChats } from '@/store/chats';
import { canTransferTickets, useEvents, type ClosedTicket } from '@/store/events';
import { usePasses } from '@/store/passes';
import { useSession } from '@/store/session';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const CLOSED_TEXT: Record<ClosedTicket, { title: string; body: string }> = {
  refunded: { title: 'This ticket was refunded', body: 'It no longer opens the door. The money goes back to whoever paid, usually within a few working days.' },
  cancelled: { title: 'This ticket was cancelled', body: 'It no longer opens the door. If the event was cancelled, paid tickets are refunded automatically.' },
  expired: { title: 'This booking expired', body: 'It wasn’t paid for in time, so the seats went back on sale.' },
  pending_payment: { title: 'Waiting for payment', body: 'This booking shows up here once the payment is confirmed.' },
};

export default function TicketScreen() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  // Live tickets open by their number or by their database id (a link from a notification).
  const listed = useEvents((s) => s.tickets.find((tk) => tk.id === id || tk.dbId === id));
  const closed = useEvents((s) => (id ? s.closed[id] : undefined));
  // Live: the copy saved with its pass, so the ticket opens with no signal even after a restart.
  const saved = usePasses((s) => Object.values(s.passes).find((p) => p.ticket.id === id || p.ticket.dbId === id));
  const ticket = listed ?? saved?.ticket;
  const gone = usePasses((s) => (ticket?.dbId ? s.gone[ticket.dbId] : undefined));
  const portal = useSession((s) => s.as);
  const owner = useSession((s) => s.accounts[s.as]?.userId ?? null);
  const listedEvent = useCatalogueEvent(ticket?.eventId);
  const event = listedEvent ?? saved?.event;
  const ready = useCatalogueReady();
  const timing = useEventTiming(event);
  const transfer = useEvents((s) => s.transfer);
  const send = useChats((s) => s.send);
  const chats = useChats((s) => s.chats);
  const [directions, setDirections] = useState(false);
  const [transferring, setTransferring] = useState(false);

  useEffect(() => {
    if (fresh === '1') toast('Saved to My tickets — it works offline', '🎟️');
  }, [fresh]);

  // Live: a link from a notification can open before the tickets have loaded, so look it up once.
  const [looked, setLooked] = useState(!ordersLive);
  const missing = !listed;
  useEffect(() => {
    if (!ordersLive || !missing || !id) return;
    const events = useEvents.getState();
    const passes = owner ? usePasses.getState().load(owner) : Promise.resolve();
    void Promise.allSettled([passes, isUuid(id) ? events.fetchTicket(id) : events.sync()]).finally(() => setLooked(true));
  }, [id, missing, owner]);

  // Live: fetch (or refresh) the signed pass whenever the ticket opens; offline, the saved one shows.
  const dbId = ticket?.dbId;
  useEffect(() => {
    if (!dbId || !owner) return;
    const current = useEvents.getState().tickets.find((tk) => tk.dbId === dbId) ?? usePasses.getState().passes[dbId]?.ticket;
    if (current && !current.transferredTo) void usePasses.getState().refresh(portal, owner, current);
  }, [dbId, owner, portal]);

  if (!ready || (!ticket && !looked)) return <Screen />;
  if (!ticket || !event || !timing) {
    const why = closed ? CLOSED_TEXT[closed] : null;
    return (
      <Screen>
        <Header title={why ? why.title : 'Ticket not found'} />
        <View style={{ padding: 24, gap: 12 }}>
          <Text color="textMuted">{why ? why.body : 'This ticket isn’t on this device. Tickets you buy show up in My tickets.'}</Text>
          <Button title="My tickets" icon="ticket-outline" onPress={() => router.replace('/tickets')} />
        </View>
      </Screen>
    );
  }

  const live = !!ticket.dbId;
  // Moved to someone else: sent from this phone, or claimed from a link while it was away.
  const sentTo = ticket.transferredTo ?? (gone === 'not_yours' ? 'someone' : undefined);
  const stamp: PassStamp | undefined = gone === 'event_cancelled' ? 'cancelled' : gone === 'not_valid' ? 'cancelled' : ticket.status === 'used' ? 'used' : undefined;
  const canPassOn = canTransferTickets && !stamp && (!live || !timing.live);

  const details = { icon: 'information-circle-outline' as IconName, label: 'Event details', onPress: () => router.push(`/event/${event.id}`) };
  const actions: { icon: IconName; label: string; onPress: () => void }[] = sentTo
    ? [details]
    : [
        { icon: 'calendar-outline', label: 'Add to calendar', onPress: () => Linking.openURL(calendarLink(event, timing.start)) },
        { icon: 'navigate-outline', label: 'Directions', onPress: () => setDirections(true) },
        ...(canPassOn ? [{ icon: 'swap-horizontal-outline' as IconName, label: 'Transfer', onPress: () => setTransferring(true) }] : []),
        details,
      ];

  /** The friend gets a fresh code; this one stops working at the gate. */
  const sendTo = (chatId: string) => {
    const personId = chats.find((c) => c.id === chatId)?.personId;
    setTransferring(false);
    if (!personId) return;
    transfer(ticket.id, personId);
    send(chatId, { kind: 'text', text: `🎟️ I’ve sent you my ticket for ${event.title} (${timing.date}, ${timing.time}). It’s in your Campus Hub tickets with a fresh code.` });
    toast(`Ticket sent to ${firstName(personId)}`, '🎟️');
  };

  const sentName = sentTo && sentTo !== 'someone' && !isUuid(sentTo) ? firstName(sentTo) : null;

  const body = (
    <View style={{ gap: 18, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
      {sentTo && (
        <View style={[styles.note, { backgroundColor: t.primarySoft }]}>
          <Icon name="swap-horizontal" size={16} color="primary" />
          <Text variant="small" style={{ flex: 1 }}>
            {sentName ? (
              <>
                You sent this ticket to <Text variant="smallStrong">{sentName}</Text>. Their copy has a fresh code — this one no longer opens the gate.
              </>
            ) : (
              'This ticket now belongs to someone else. Their copy has a fresh code — this one no longer opens the gate.'
            )}
          </Text>
        </View>
      )}
      {!sentTo && stamp === 'cancelled' && (
        <View style={[styles.note, { backgroundColor: t.dangerSoft }]}>
          <Icon name="close-circle" size={16} color="danger" />
          <Text variant="small" style={{ flex: 1 }}>
            {gone === 'event_cancelled'
              ? 'This event was cancelled. Paid tickets are refunded automatically to whoever paid.'
              : 'This ticket can’t be used at the door any more. If you paid, the refund is on its way.'}
          </Text>
        </View>
      )}
      <Animated.View entering={FadeInDown.duration(220)} style={sentTo ? { opacity: 0.35 } : undefined} pointerEvents={sentTo ? 'none' : 'auto'}>
        <TicketPass ticket={ticket} event={event} timing={timing} {...(live ? { pass: saved?.pass ?? null, stamp } : {})} />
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
      {directions && <DirectionsSheet venue={event.venue} placeId={event.placeId} onClose={() => setDirections(false)} />}
      {transferring && !live && <ChatPickerModal title="Send your ticket to…" only={(c) => c.kind === 'dm' && !!c.personId} onClose={() => setTransferring(false)} onPick={sendTo} />}
      {transferring && live && <TransferSheet ticket={ticket} title={event.title} when={`${timing.date}, ${timing.time}`} portal={portal} onClose={() => setTransferring(false)} />}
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
