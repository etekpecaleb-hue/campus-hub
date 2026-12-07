import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { KpiGrid, KpiTile, Panel } from '@/components/business/ui';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { campus } from '@/data/campus';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { useRemote } from '@/hooks/use-remote';
import type { Portal } from '@/lib/backend';
import { naira } from '@/lib/format';
import { campusDays, tickets, ticketsMessage, type CampusDay, type EventSalesRow, type OrganiserEventRow, type TierSalesRow } from '@/lib/tickets';
import { radius, type GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { num, OrganiseFrame, portalFrom, RemoteState, STATUS, whenLabel } from './common';
import { blankTier, tierInput, tierProblem, TierFields, WhenPicker, whenFromIso, whenToIso, type TierDraft, type When } from './fields';

const kobo = (v: number | string | null | undefined) => naira(num(v) / 100);

/**
 * One event, for its organisers: sales tier by tier, the money, the door's numbers, and what they can
 * do next — publish, edit, add or change ticket types, open the door, or cancel (every paid ticket is
 * refunded through the refund queue). Door staff land on the door screen instead.
 */
export function EventDashboard() {
  const params = useLocalSearchParams<{ id: string; as?: string }>();
  const portal = portalFrom(params.as);
  const id = params.id;
  const list = useRemote(`organiser:${portal}:${id}`, () => tickets.organiserEvents(portal));
  const sales = useRemote(`sales:${portal}:${id}`, () => tickets.eventSales(portal, id));
  const event = list.data?.find((e) => e.id === id);
  const reload = () => {
    list.reload();
    sales.reload();
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace(portal === 'staff' ? '/staff' : '/sug?s=events'));

  if (list.loading || sales.loading || list.error || sales.error || !event || !sales.data) {
    const missing = !list.loading && !list.error && !event;
    return (
      <OrganiseFrame title={missing ? 'Event not found' : 'Your event'} back={back}>
        {missing ? (
          <Text color="textMuted">This event isn’t one you organise, or it ended more than 30 days ago.</Text>
        ) : (
          <RemoteState loading={list.loading || sales.loading} error={list.error ?? sales.error} portal={portal} onRetry={reload} />
        )}
      </OrganiseFrame>
    );
  }
  return <Dashboard event={event} sales={sales.data} portal={portal} reload={reload} back={back} />;
}

function Dashboard({ event, sales, portal, reload, back }: { event: OrganiserEventRow; sales: EventSalesRow; portal: Portal; reload: () => void; back: () => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const now = useNow(60_000);
  const dayKey = Math.floor((now + campus.utcOffsetMin * 60_000) / 86_400_000);
  const days = useMemo(() => campusDays(dayKey * 86_400_000 - campus.utcOffsetMin * 60_000, campus.utcOffsetMin, 120), [dayKey]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tier, setTier] = useState<TierDraft | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const status = STATUS[event.status];
  const sold = num(event.sold);
  const held = num(event.held);
  const inside = num(event.checked_in);
  const gross = num(event.gross_kobo);
  const commission = num(sales.commission_rate);
  const cancelled = event.status === 'cancelled';
  const over = Date.parse(event.starts_at) + event.duration_min * 60_000 <= now;
  const paidTickets = sales.tiers.reduce((n, x) => n + (num(x.price_kobo) > 0 ? num(x.sold) : 0), 0);

  const publish = async () => {
    setBusy(true);
    try {
      const result = await tickets.publishEvent(portal, event.id);
      toast(result === 'review' ? 'Sent to the campus team. It goes on sale once they approve it' : 'It’s on sale. Students can buy tickets now', '🎟️');
      reload();
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <View style={[styles.hero, { backgroundColor: t.surface, borderColor: t.border }]}>
      <ArtTile emoji={event.emoji ?? '🎟️'} gradient={(event.gradient as GradientName | null) ?? 'coral'} size={72} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.inline}>
          <Badge label={status.label} tone={status.tone} />
          <Text variant="small" color="textMuted">
            {event.category}
          </Text>
        </View>
        <Text variant="h2" numberOfLines={2}>
          {event.title}
        </Text>
        <Text variant="small" color="textMuted">
          {whenLabel(event.starts_at)} · {event.venue}
        </Text>
      </View>
    </View>
  );

  const notices = (
    <>
      {event.status === 'review' && <Notice tone="warning" icon="time-outline" text="The campus team checks new events before they go on sale. You’ll get a notification either way." />}
      {event.review_note && event.status === 'draft' && <Notice tone="warning" icon="chatbox-ellipses-outline" text={`The campus team asked for a change: ${event.review_note}`} />}
      {cancelled && <Notice tone="danger" icon="close-circle-outline" text={`Cancelled${event.cancel_reason ? `: ${event.cancel_reason}` : ''}. Paid tickets were refunded to whoever paid; holders were told.`} />}
    </>
  );

  const kpis = (
    <KpiGrid>
      <KpiTile label="Tickets sold" value={`${sold.toLocaleString('en-NG')} / ${event.capacity.toLocaleString('en-NG')}`} delta={held ? `${held} held while people pay` : 'no unpaid holds'} icon="ticket-outline" />
      <KpiTile label="Ticket money" value={kobo(gross)} delta={gross ? `${naira((gross * (1 - commission)) / 100)} after the ${Math.round(commission * 100)}% commission` : 'free or nothing sold yet'} icon="wallet-outline" />
      <KpiTile label="At the door" value={`${inside.toLocaleString('en-NG')} in`} delta={`${num(sales.scans.duplicates)} repeat scans · ${num(sales.scans.stale)} old passes`} icon="scan-outline" good={!num(sales.scans.duplicates)} />
    </KpiGrid>
  );

  const tierPanel = (
    <Panel
      title="Ticket types"
      action={!cancelled && sales.tiers.length < 8 ? <Button title="Add" icon="add" size="sm" variant="secondary" onPress={() => setTier(blankTier('new', ''))} /> : undefined}>
      {sales.tiers.map((x) => (
        <TierRow key={x.id} tier={x} editable={!cancelled && !over} onEdit={() => setTier(draftOf(x))} />
      ))}
    </Panel>
  );

  const actions = (
    <Panel title="What next">
      {event.status === 'draft' && <Button title="Publish and start selling" icon="rocket-outline" variant="brand" full loading={busy} onPress={publish} />}
      {!cancelled && <Button title="Open the door" icon="scan" variant={event.status === 'published' ? 'brand' : 'secondary'} full onPress={() => router.push({ pathname: '/door/[id]', params: { id: event.id, as: portal } })} />}
      {!cancelled && !over && <Button title="Edit details" icon="create-outline" variant="secondary" full onPress={() => setEditing(true)} />}
      {!cancelled && <Button title="Cancel the event" icon="close-circle-outline" variant="ghost" full onPress={() => setCancelling(true)} />}
      <Text variant="small" color="textFaint">
        Ticket money is paid out to the organisers after the event, less the commission. Buyers’ booking fees are Campus Hub’s.
      </Text>
    </Panel>
  );

  return (
    <OrganiseFrame title="Your event" subtitle={event.title} back={back} wide>
      {header}
      {notices}
      {kpis}
      {isDesktop ? (
        <View style={styles.cols}>
          <View style={{ flex: 3 }}>{tierPanel}</View>
          <View style={{ flex: 2 }}>{actions}</View>
        </View>
      ) : (
        <>
          {actions}
          {tierPanel}
        </>
      )}
      {tier && <TierSheet portal={portal} eventId={event.id} capacity={event.capacity} days={days} startsAt={event.starts_at} draft={tier} onClose={() => setTier(null)} onSaved={reload} />}
      {editing && <EditSheet portal={portal} event={event} days={days} onClose={() => setEditing(false)} onSaved={reload} />}
      {cancelling && <CancelSheet portal={portal} event={event} paidTickets={paidTickets} onClose={() => setCancelling(false)} onDone={reload} />}
    </OrganiseFrame>
  );
}

function draftOf(x: TierSalesRow): TierDraft {
  return {
    key: x.id,
    id: x.id,
    name: x.name,
    price: String(num(x.price_kobo) / 100 || ''),
    seats: x.quantity != null ? String(x.quantity) : '',
    perks: x.perks ?? '',
    maxPerOrder: x.max_per_order,
    opens: x.sales_start ? whenFromIso(x.sales_start) : null,
    closes: x.sales_end ? whenFromIso(x.sales_end) : null,
  };
}

function TierRow({ tier, editable, onEdit }: { tier: TierSalesRow; editable: boolean; onEdit: () => void }) {
  const t = useTheme();
  const sold = num(tier.sold);
  const price = num(tier.price_kobo);
  const windowText = [tier.sales_start ? `opens ${whenLabel(tier.sales_start)}` : null, tier.sales_end ? `closes ${whenLabel(tier.sales_end)}` : null].filter(Boolean).join(' · ');
  return (
    <View style={[styles.tierRow, { borderColor: t.border }]}>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={styles.inline}>
          <Text variant="bodyStrong" style={{ flexShrink: 1 }} numberOfLines={1}>
            {tier.name}
          </Text>
          <Text variant="smallStrong" color="textMuted">
            {price ? kobo(price) : 'Free'}
          </Text>
        </View>
        <Text variant="small" color="textMuted">
          {sold.toLocaleString('en-NG')} sold{tier.quantity != null ? ` of ${tier.quantity.toLocaleString('en-NG')}` : ''}
          {num(tier.held) ? ` · ${num(tier.held)} held` : ''}
          {num(tier.checked_in) ? ` · ${num(tier.checked_in)} in` : ''}
          {num(tier.refunded) ? ` · ${num(tier.refunded)} refunded` : ''}
          {price && sold ? ` · ${kobo(tier.gross_kobo)}` : ''}
        </Text>
        {!!windowText && (
          <Text variant="small" color="textFaint">
            Sales {windowText}
          </Text>
        )}
      </View>
      {editable && (
        <Tap onPress={onEdit} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Edit ${tier.name}`}>
          <Icon name="create-outline" size={18} color="textMuted" />
        </Tap>
      )}
    </View>
  );
}

function Notice({ tone, icon, text }: { tone: 'warning' | 'danger'; icon: IconName; text: string }) {
  const t = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: tone === 'danger' ? t.dangerSoft : t.warningSoft }]}>
      <Icon name={icon} size={16} color={tone} />
      <Text variant="small" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

function TierSheet({ portal, eventId, capacity, days, startsAt, draft, onClose, onSaved }: { portal: Portal; eventId: string; capacity: number; days: CampusDay[]; startsAt: string; draft: TierDraft; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(draft);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const problem = tierProblem(value, capacity);
  const save = async () => {
    setBusy('save');
    try {
      await tickets.saveTier(portal, eventId, tierInput(value, days));
      toast(draft.id ? 'Ticket type updated' : 'Ticket type added', '🎟️');
      onSaved();
      onClose();
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!draft.id) return;
    setBusy('remove');
    try {
      await tickets.removeTier(portal, draft.id);
      toast('Ticket type removed', '🗑️');
      onSaved();
      onClose();
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet
      title={draft.id ? 'Edit ticket type' : 'New ticket type'}
      onClose={onClose}
      footer={
        <View style={{ gap: 8 }}>
          <Button title={draft.id ? 'Save changes' : 'Add ticket type'} variant="brand" full disabled={!!problem || !!busy} loading={busy === 'save'} onPress={save} />
          {draft.id && <Button title="Remove this ticket type" icon="trash-outline" variant="ghost" full disabled={!!busy} loading={busy === 'remove'} onPress={remove} />}
        </View>
      }>
      <TierFields value={value} onChange={setValue} days={days} defaultWhen={whenFromIso(startsAt)} />
      {problem && (
        <Text variant="small" color="textMuted">
          {problem}
        </Text>
      )}
    </Sheet>
  );
}

function EditSheet({ portal, event, days, onClose, onSaved }: { portal: Portal; event: OrganiserEventRow; days: CampusDay[]; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(event.title);
  const [venue, setVenue] = useState(event.venue);
  const [capacity, setCapacity] = useState(String(event.capacity));
  const [start, setStart] = useState<When>(whenFromIso(event.starts_at));
  const [busy, setBusy] = useState(false);
  const cap = Number(capacity || '0');
  const ready = title.trim().length >= 4 && venue.trim().length >= 3 && cap >= 1;
  const save = async () => {
    setBusy(true);
    try {
      const startsAt = whenToIso(start, days);
      await tickets.updateEvent(portal, event.id, {
        title: title.trim(),
        venue: venue.trim(),
        capacity: cap,
        ...(startsAt && startsAt !== new Date(Date.parse(event.starts_at)).toISOString() ? { starts_at: startsAt } : {}),
      });
      toast('Saved. Ticket holders hear about a new time or place', '✅');
      onSaved();
      onClose();
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="Edit details" onClose={onClose} footer={<Button title="Save" variant="brand" full disabled={!ready} loading={busy} onPress={save} />}>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={80} />
      <Field label="Venue" value={venue} onChangeText={setVenue} maxLength={80} />
      <Field label="Capacity" value={capacity} onChangeText={(v) => setCapacity(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={5} hint="It can’t go below the tickets already sold." />
      <WhenPicker label="Starts" value={start} days={days} onChange={setStart} />
    </Sheet>
  );
}

function CancelSheet({ portal, event, paidTickets, onClose, onDone }: { portal: Portal; event: OrganiserEventRow; paidTickets: number; onClose: () => void; onDone: () => void }) {
  const t = useTheme();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try {
      const r = await tickets.cancelEvent(portal, event.id, reason.trim());
      toast(r.refunded ? `Cancelled. ${r.refunded} paid ticket${r.refunded === 1 ? '' : 's'} (${kobo(r.refund_kobo)}) going back to buyers` : 'Cancelled. Ticket holders have been told', '✅');
      onDone();
      onClose();
    } catch (e) {
      toast(ticketsMessage(e), '⚠️');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Cancel this event?"
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <Button title="Keep it" variant="secondary" onPress={onClose} />
          <Button title="Cancel the event" icon="close-circle" variant="primary" disabled={reason.trim().length < 3} loading={busy} onPress={confirm} />
        </View>
      }>
      <Text color="textMuted">{event.title} comes off sale and every ticket stops opening the door. This can’t be undone.</Text>
      <View style={[styles.consequences, { backgroundColor: t.dangerSoft }]}>
        {[
          paidTickets ? `${paidTickets} paid ticket${paidTickets === 1 ? ' is' : 's are'} refunded in full to whoever paid, automatically.` : 'No paid tickets to refund.',
          'Free tickets and unpaid bookings are cancelled.',
          'Ticket holders and people who marked it interesting get a notification with your reason.',
        ].map((line) => (
          <View key={line} style={styles.inline}>
            <Icon name="alert-circle" size={16} color="danger" />
            <Text variant="small" style={{ flex: 1 }}>
              {line}
            </Text>
          </View>
        ))}
      </View>
      <Field label="Why (ticket holders see this)" value={reason} onChangeText={setReason} placeholder="e.g. The venue is flooded" maxLength={200} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cols: { flexDirection: 'row', gap: 18, alignItems: 'flex-start' },
  tierRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  notice: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
  footer: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  consequences: { gap: 8, padding: 12, borderRadius: radius.lg },
});
