import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconName } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { campus } from '@/data/campus';
import { useRemote } from '@/hooks/use-remote';
import { isLive } from '@/lib/backend';
import { campusWhen, tickets, TicketsError, ticketsMessage, type OfferState, type TicketOfferRow } from '@/lib/tickets';
import { useEvents } from '@/store/events';
import { useSession } from '@/store/session';
import { radius, type GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const CLOSED: Record<Exclude<OfferState, 'open'>, { title: string; body: string }> = {
  claimed: { title: 'Already claimed', body: 'Someone else claimed this ticket first. A link works once.' },
  cancelled: { title: 'Link taken back', body: 'The person who sent it took it back, or passed the ticket on another way.' },
  event_cancelled: { title: 'Event cancelled', body: 'This event was cancelled. Paid tickets are refunded automatically to whoever paid.' },
  expired: { title: 'Link expired', body: 'Ticket links stop working when the event starts, or a week after they were made.' },
};

/**
 * A ticket passed on by link (live mode). Shows what it is and who sent it, then claims it: the
 * ticket moves to this account with a fresh pass, and the sender's copy stops opening the door.
 */
export function ClaimTicket() {
  const t = useTheme();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const portal = useSession((s) => s.as);
  const signedIn = useSession((s) => !!s.accounts[s.as]);
  const [claiming, setClaiming] = useState(false);
  const offer = useRemote<TicketOfferRow>(isLive && token ? `offer:${portal}:${token}` : null, () => tickets.ticketOffer(portal, token ?? ''));

  const claim = async () => {
    if (!token) return;
    setClaiming(true);
    try {
      const ticketId = await tickets.claimTicket(portal, token);
      const appId = await useEvents.getState().fetchTicket(ticketId).catch(() => null);
      router.replace({ pathname: '/ticket/[id]', params: { id: appId ?? ticketId, fresh: '1' } });
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
      offer.reload();
    } finally {
      setClaiming(false);
    }
  };

  const wrap = (content: ReactNode) => (
    <Screen>
      <Header title="A ticket for you" onBack={() => (router.canGoBack() ? router.back() : router.replace('/tickets'))} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.column}>{content}</View>
      </ScrollView>
    </Screen>
  );

  if (!isLive || !token) {
    return wrap(
      <Message
        icon="link-outline"
        title={token ? 'Ticket links open in the live app' : 'This link is incomplete'}
        body={token ? 'This preview has no live tickets. Open the link on a phone with Campus Hub signed in.' : 'Ask the sender to share the ticket link again.'}
      />,
    );
  }
  const code = offer.error instanceof TicketsError ? offer.error.code : null;
  if (!signedIn || code === 'sign_in_required') {
    return wrap(
      <Message icon="person-circle-outline" title="Sign in to claim it" body="Tickets go to verified students and staff, so the door knows whose they are.">
        <Button title="Sign in" icon="log-in-outline" variant="brand" onPress={() => router.push({ pathname: '/login', params: { portal } })} />
      </Message>,
    );
  }
  if (offer.loading) return wrap(<ActivityIndicator style={{ marginTop: 48 }} color={t.primary} />);
  if (offer.error || !offer.data) {
    return wrap(
      <Message icon="alert-circle-outline" title={code === 'offer_not_found' ? 'Link not valid' : 'Couldn’t open this link'} body={ticketsMessage(offer.error)}>
        {code !== 'offer_not_found' && <Button title="Try again" icon="refresh" variant="secondary" onPress={offer.reload} />}
      </Message>,
    );
  }

  const o = offer.data;
  const when = campusWhen(Date.parse(o.starts_at), campus.utcOffsetMin);
  const card = (
    <Card style={{ gap: 14 }}>
      <View style={styles.row}>
        <ArtTile emoji={o.emoji ?? '🎟️'} gradient={(o.gradient as GradientName | null) ?? 'coral'} size={64} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title" numberOfLines={2}>
            {o.title}
          </Text>
          <Text variant="small" color="textMuted">
            {when.date} · {when.time}
          </Text>
          <Text variant="small" color="textMuted" numberOfLines={1}>
            {o.venue}
          </Text>
        </View>
      </View>
      <View style={styles.inline}>
        <Badge label={`${o.qty} × ${o.tier ?? 'General'}`} tone="primary" icon="ticket" />
        {o.from && <Text variant="small" color="textMuted">from {o.from}</Text>}
      </View>
    </Card>
  );

  if (o.state === 'claimed' && o.claimed_by_me && o.ticket_id) {
    return wrap(
      <>
        {card}
        <Message icon="checkmark-circle" title="It’s yours" body="This ticket is in your Campus Hub tickets with a fresh code.">
          <Button title="Show my ticket" icon="qr-code-outline" variant="brand" onPress={() => router.replace({ pathname: '/ticket/[id]', params: { id: o.ticket_id! } })} />
        </Message>
      </>,
    );
  }
  if (o.state !== 'open') {
    return wrap(
      <>
        {card}
        <Message icon="close-circle-outline" title={CLOSED[o.state].title} body={CLOSED[o.state].body} />
      </>,
    );
  }
  if (o.mine) {
    return wrap(
      <>
        {card}
        <Message icon="paper-plane-outline" title="This is your own link" body="Send it to the friend you want to have the ticket. It works once, and your copy stops opening the door when they claim it." />
      </>,
    );
  }
  return wrap(
    <Animated.View entering={FadeInDown.duration(220)} style={{ gap: 16 }}>
      {card}
      <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
        <Icon name="shield-checkmark" size={16} color="trust" />
        <Text variant="small" style={{ flex: 1 }}>
          Claiming gives you a fresh code. The sender’s copy stops opening the door, so this ticket is only ever yours.
        </Text>
      </View>
      <Button title="Claim ticket" icon="ticket" variant="brand" size="lg" full loading={claiming} onPress={claim} />
    </Animated.View>,
  );
}

function Message({ icon, title, body, children }: { icon: IconName; title: string; body: string; children?: ReactNode }) {
  return (
    <View style={styles.message}>
      <Icon name={icon} size={36} color="textMuted" />
      <Text variant="h3" center>
        {title}
      </Text>
      <Text color="textMuted" center>
        {body}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 40 },
  column: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: 16 },
  row: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  message: { alignItems: 'center', gap: 10, paddingVertical: 24 },
});
