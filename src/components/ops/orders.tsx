import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import type { CampusOrder, Incident } from '@/data/ops';
import { runnerById, runners } from '@/data/runners';
import { vendorById } from '@/data/vendors';
import { isLate, isLive, minutesSince, STATUS_LABEL, useCampusOrders } from '@/hooks/use-campus-orders';
import { useNow } from '@/hooks/use-now';
import { naira, timeAgo } from '@/lib/format';
import { useChats } from '@/store/chats';
import { useOps } from '@/store/ops';
import { useOrders } from '@/store/orders';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Filter = 'live' | 'late' | 'delivery' | 'pickup' | 'done';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'live', label: 'Live' },
  { key: 'late', label: 'Late' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'pickup', label: 'Pickup' },
  { key: 'done', label: 'Done today' },
];

/** Every order moving on campus — late ones first — and what the team can do about each. */
export function LiveOrders() {
  const t = useTheme();
  const now = useNow(15_000);
  const orders = useCampusOrders();
  const [filter, setFilter] = useState<Filter>('live');
  const [openId, setOpenId] = useState<string | null>(null);

  const shown = orders
    .filter((o) =>
      filter === 'done' ? !isLive(o.status) : !isLive(o.status) ? false : filter === 'late' ? isLate(o, now) : filter === 'delivery' ? o.delivery : filter === 'pickup' ? !o.delivery : true,
    )
    .sort((a, b) => Number(isLate(b, now)) - Number(isLate(a, now)) || a.placedAt - b.placedAt);
  const open = openId ? orders.find((o) => o.id === openId) : undefined;

  return (
    <BizPage>
      <View style={styles.wrap}>
        {FILTERS.map((f) => (
          <Chip key={f.key} label={f.key === 'late' ? `Late ${orders.filter((o) => isLate(o, now)).length}` : f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </View>
      <Panel>
        {shown.length === 0 && (
          <Text color="textMuted" center style={{ paddingVertical: 24 }}>
            Nothing here right now.
          </Text>
        )}
        {shown.map((o) => {
          const vendor = vendorById(o.vendorId);
          const runner = runnerById(o.runnerId);
          const age = minutesSince(o.placedAt, now);
          const late = isLate(o, now);
          return (
            <Tap key={o.id} scaleTo={0.99} onPress={() => setOpenId(o.id)} accessibilityRole="button" accessibilityLabel={`Order ${o.id}`} style={[styles.order, { borderColor: t.border }]}>
              <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                <View style={styles.inline}>
                  <Text variant="bodyStrong">{o.id}</Text>
                  <Badge label={STATUS_LABEL[o.status]} tone={o.status === 'refunded' ? 'danger' : o.status === 'on_the_way' ? 'violet' : isLive(o.status) ? 'primary' : 'success'} />
                  {late && <Badge label={`${age - o.promisedMins} min late`} tone="danger" icon="time" />}
                  {o.mine && <Badge label="This browser" tone="neutral" />}
                </View>
                <Text variant="small" color="textMuted" numberOfLines={1}>
                  {vendor?.name} → {o.student} · {o.spot}
                </Text>
                <Text variant="small" color="textFaint" numberOfLines={1}>
                  {o.items}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                <Text variant="bodyStrong">{naira(o.total)}</Text>
                <Text variant="small" color={late ? 'danger' : 'textMuted'}>
                  {isLive(o.status) ? `${age} min · promised ${o.promisedMins}` : timeAgo(o.placedAt, now)}
                </Text>
                {runner && (
                  <Text variant="small" color="textMuted">
                    🛵 {runner.name}
                  </Text>
                )}
              </View>
            </Tap>
          );
        })}
      </Panel>
      {open && <OrderSheet order={open} onClose={() => setOpenId(null)} />}
    </BizPage>
  );
}

/** One order up close: what happened when, and the team's tools — a new runner, a refund, a message. */
function OrderSheet({ order, onClose }: { order: CampusOrder; onClose: () => void }) {
  const t = useTheme();
  const now = useNow(15_000);
  const vendor = vendorById(order.vendorId);
  const runner = runnerById(order.runnerId);
  const pausedRunners = useOps((s) => s.pausedRunners);
  const reassign = useOps((s) => s.reassign);
  const refundCampusOrder = useOps((s) => s.refundCampusOrder);
  const replyTo = useOps((s) => s.replyTo);
  const threads = useOps((s) => s.threads);
  const refundMine = useOrders((s) => s.refund);
  const assignRunner = useOrders((s) => s.assignRunner);
  const openSupport = useChats((s) => s.openSupport);
  const postAs = useChats((s) => s.postAs);
  const [confirming, setConfirming] = useState(false);
  const live = isLive(order.status);
  const available = runners.filter((r) => r.id !== order.runnerId && !pausedRunners[r.id]).slice(0, 4);

  const refund = () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    if (order.mine) refundMine(order.id);
    else refundCampusOrder(order.id);
    toast(`Refunded ${naira(order.total)} to ${order.student} — nobody is paid for this order`, '↩️');
    onClose();
  };
  const message = () => {
    const text = `Hi ${order.student.split(' ')[0]}, this is Campus Hub support about order ${order.id}. We’re on it and will update you in a few minutes.`;
    if (order.mine) {
      // The student's own support chat, signed by the support team.
      const chatId = openSupport(`order ${order.id}`);
      postAs(chatId, 'support', text);
    } else {
      const thread = threads.find((th) => th.orderId === order.id);
      if (thread) replyTo(thread.id, text);
    }
    toast(`Message sent to ${order.student}`, '💬');
  };

  return (
    <Sheet
      title={`Order ${order.id}`}
      onClose={onClose}
      footer={
        live ? (
          <View style={{ gap: 8 }}>
            <Button title="Message the student" icon="chatbubble-ellipses-outline" variant="secondary" full onPress={message} />
            <Button title={confirming ? `Tap again to refund ${naira(order.total)}` : `Refund ${naira(order.total)} in full`} icon="return-down-back" variant={confirming ? 'brand' : 'secondary'} full onPress={refund} />
          </View>
        ) : undefined
      }>
      <View style={styles.inline}>
        <Badge label={STATUS_LABEL[order.status]} tone={order.status === 'refunded' ? 'danger' : 'primary'} />
        {isLate(order, now) && <Badge label={`${minutesSince(order.placedAt, now) - order.promisedMins} min late`} tone="danger" icon="time" />}
      </View>
      <View style={[styles.facts, { backgroundColor: t.surfaceAlt }]}>
        <Fact label="Store" value={vendor?.name ?? '—'} />
        <Fact label="Student" value={`${order.student} · ${order.spot}`} />
        <Fact label="Items" value={order.items} />
        <Fact label="Paid" value={`${naira(order.total)} · held until the student confirms`} />
        <Fact label="Placed" value={`${minutesSince(order.placedAt, now)} min ago · promised in ${order.promisedMins} min`} />
        {order.seal && <Fact label="Seal" value={`${order.seal} · scanned at pickup`} />}
      </View>
      {order.delivery && live && (
        <SheetSection title="Runner">
          <Text color="textMuted">{runner ? `${runner.name} · ${runner.detail}` : 'Not picked yet — nearby runners are offering.'}</Text>
          <Text variant="small" color="textMuted">
            Give it to someone closer:
          </Text>
          <View style={styles.wrap}>
            {available.map((r) => (
              <Chip
                key={r.id}
                label={`${r.name} · ${r.minutesAway} min`}
                icon="bicycle-outline"
                onPress={() => {
                  if (order.mine) assignRunner(order.id, r.id);
                  else reassign(order.id, r.id);
                  toast(`${r.name} has it now — the student is told`, '🛵');
                }}
              />
            ))}
          </View>
        </SheetSection>
      )}
    </Sheet>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text variant="small" color="textMuted" style={{ width: 70 }}>
        {label}
      </Text>
      <Text variant="small" style={{ flex: 1 }}>
        {value}
      </Text>
    </View>
  );
}

const KIND: Record<Incident['kind'], { label: string; tone: 'danger' | 'warning' | 'violet' | 'neutral' }> = {
  broken_seal: { label: 'Broken seal', tone: 'danger' },
  late: { label: 'Late', tone: 'warning' },
  wrong_item: { label: 'Wrong item', tone: 'violet' },
  unwell: { label: 'Felt unwell', tone: 'danger' },
  other: { label: 'Problem', tone: 'neutral' },
};

/** Broken seals, late or wrong orders, students who felt unwell: what happened and how it ended. */
export function Incidents() {
  const t = useTheme();
  const now = useNow(30_000);
  const incidents = useOps((s) => s.incidents);
  const resolve = useOps((s) => s.resolveIncident);
  const pausedRunners = useOps((s) => s.pausedRunners);
  const pauseRunner = useOps((s) => s.pauseRunner);
  const sorted = [...incidents].sort((a, b) => Number(a.status === 'resolved') - Number(b.status === 'resolved') || b.at - a.at);

  return (
    <BizPage>
      <Text color="textMuted">A broken seal refunds the student automatically and nobody is paid. Here you decide what happens to the runner and close the case.</Text>
      {sorted.map((i) => {
        const runner = runnerById(i.runnerId);
        const vendor = vendorById(i.vendorId ?? '');
        const paused = !!(i.runnerId && pausedRunners[i.runnerId]);
        const kind = KIND[i.kind];
        const closed = i.status === 'resolved';
        return (
          <View key={i.id} style={[styles.card, { backgroundColor: t.surface, borderColor: closed ? t.border : t.danger, opacity: closed ? 0.7 : 1 }]}>
            <View style={styles.inline}>
              <Badge label={kind.label} tone={kind.tone} />
              <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                {i.orderId} · {timeAgo(i.at, now)}
              </Text>
              {closed && <Badge label="Closed" tone="success" icon="checkmark" />}
            </View>
            <Text variant="title">{i.title}</Text>
            <Text color="textMuted">{i.detail}</Text>
            <Text variant="small" color="textMuted">
              Student: {i.student}
              {vendor ? ` · Store: ${vendor.name}` : ''}
              {runner ? ` · Runner: ${runner.name}${paused ? ' (paused)' : ''}` : ''}
            </Text>
            {closed ? (
              <Text variant="small" color="success">
                {i.outcome}
              </Text>
            ) : (
              <View style={styles.wrap}>
                {runner && (
                  <Button
                    title={paused ? `Let ${runner.name.split(' ')[0]} work again` : `Pause ${runner.name.split(' ')[0]}`}
                    icon={paused ? 'play-outline' : 'pause-outline'}
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      pauseRunner(runner.id, !paused);
                      toast(paused ? `${runner.name} can take jobs again` : `${runner.name} is paused while we review`, paused ? '▶️' : '⏸️');
                    }}
                  />
                )}
                <Button
                  title={i.kind === 'broken_seal' ? 'Close: runner cleared' : 'Close: sorted with the student'}
                  icon="checkmark"
                  size="sm"
                  variant="brand"
                  onPress={() => {
                    if (runner && i.kind === 'broken_seal') pauseRunner(runner.id, false);
                    resolve(i.id, i.kind === 'broken_seal' ? `Closed by the team: ${runner?.name ?? 'the runner'} cleared after review.` : 'Closed by the team: sorted with the student.');
                    toast('Case closed', '✅');
                  }}
                />
                {i.kind === 'broken_seal' && runner && (
                  <Button
                    title="Close: remove runner"
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      pauseRunner(runner.id, true);
                      resolve(i.id, `Closed by the team: ${runner.name} removed from Campus Runners and back to the New badge if they reapply.`);
                      toast(`${runner.name} removed from Campus Runners`, '🛑');
                    }}
                  />
                )}
              </View>
            )}
          </View>
        );
      })}
    </BizPage>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  order: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  facts: { gap: 8, padding: 12, borderRadius: radius.lg },
  fact: { flexDirection: 'row', gap: 10 },
  card: { gap: 8, padding: 14, borderRadius: radius.lg, borderWidth: 1 },
});
