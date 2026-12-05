import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, KpiGrid, KpiTile, Panel, ShareBars } from '@/components/business/ui';
import { BandStat, BandStats, CampusTag, ConfirmSheet, HqBand, Kv, money, Mono, useInScope } from '@/components/hq/ui';
import { Cols, Status, Table, type Tone } from '@/components/office/ictc/ui';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { emptyMetrics, metrics, payments, type PaymentStatus } from '@/data/hq';
import { BADGES, TIER_ORDER, type BadgeTier } from '@/data/runners';
import { useNow } from '@/hooks/use-now';
import { useOnChange } from '@/hooks/use-on-change';
import { naira, timeAgo } from '@/lib/format';
import { AVG_DELIVERY_FEE } from '@/lib/pricing';
import { diffSettings, sampleImpact, settingsProblems, type PlatformSettings } from '@/lib/platform-settings';
import { useHq } from '@/store/hq';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Tab = 'settings' | 'payments' | 'payouts';

const PAY_TONE: Record<PaymentStatus, Tone> = { held: 'violet', released: 'success', refunded: 'warning', failed: 'danger' };
const PAY_LABEL: Record<PaymentStatus, string> = { held: 'Held', released: 'Released', refunded: 'Refunded', failed: 'Failed' };

export function Money() {
  const chapters = useHq((s) => s.chapters);
  const refunds = useHq((s) => s.refunds);
  const payouts = useHq((s) => s.payouts);
  const inScope = useInScope();
  const [tab, setTab] = useState<Tab>('settings');
  const shown = chapters.filter((c) => inScope(c.id));
  const gmv = shown.reduce((n, c) => n + (metrics[c.id] ?? emptyMetrics).gmv7d, 0);
  const revenue = shown.reduce((n, c) => n + (metrics[c.id] ?? emptyMetrics).revenue7d, 0);
  const held = payments.filter((p) => p.status === 'held' && inScope(p.campus)).reduce((n, p) => n + p.amount, 0);
  const next = payouts.filter((p) => p.status === 'scheduled' && inScope(p.campus)).reduce((n, p) => n + p.vendors + p.runners, 0);

  return (
    <BizPage>
      <HqBand eyebrow="Money" title="Fees, commission and payouts" subtitle="Students pay the same small fees on every campus. Runners are paid by Campus Hub when the student confirms the delivery, never by vendors.">
        <BandStats>
          <BandStat label="Paid through us, 7d" value={money(gmv)} />
          <BandStat label="Platform revenue, 7d" value={money(revenue)} note={gmv ? `${((revenue / gmv) * 100).toFixed(1)}% of payments` : undefined} />
          <BandStat label="Held right now" value={money(held)} note="released on confirmation" />
          <BandStat label="Next payout" value={money(next)} note="today, 6 PM" />
          <BandStat label="Refunds waiting" value={String(refunds.filter((r) => r.status === 'pending' && inScope(r.campus)).length)} />
        </BandStats>
      </HqBand>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { key: 'settings', label: 'Settings', icon: 'options-outline' },
          { key: 'payments', label: 'Payments', icon: 'card-outline' },
          { key: 'payouts', label: 'Payouts', icon: 'wallet-outline' },
        ]}
      />

      {tab === 'settings' && <Settings />}
      {tab === 'payments' && <Payments />}
      {tab === 'payouts' && <Payouts />}
    </BizPage>
  );
}

// ── Settings ─────────────────────────────────────────────────────────────────────────────────
type Draft = { under: string[]; fees: string[]; commission: string; shares: Record<BadgeTier, string>; noShow: string };

const toDraft = (s: PlatformSettings): Draft => ({
  under: s.serviceFee.map((b) => (b.under === null ? '' : String(b.under))),
  fees: s.serviceFee.map((b) => String(b.fee)),
  commission: String(Math.round(s.commission * 1000) / 10),
  shares: Object.fromEntries(TIER_ORDER.map((t) => [t, String(Math.round(s.runnerShare[t] * 1000) / 10)])) as Record<BadgeTier, string>,
  noShow: String(s.noShowFee),
});

const fromDraft = (d: Draft): PlatformSettings => ({
  serviceFee: d.fees.map((fee, i) => ({ under: i === d.fees.length - 1 ? null : Number(d.under[i]), fee: Number(fee) })),
  commission: Number(d.commission) / 100,
  runnerShare: Object.fromEntries(TIER_ORDER.map((t) => [t, Number(d.shares[t]) / 100])) as Record<BadgeTier, number>,
  noShowFee: Number(d.noShow),
});

const digits = (v: string) => v.replace(/[^0-9.]/g, '');

function Settings() {
  const t = useTheme();
  const now = useNow(60_000);
  const history = useHq((s) => s.settings);
  const current = history[0];
  const [draft, setDraft] = useState<Draft>(() => toDraft(current.values));
  const [reviewing, setReviewing] = useState(false);
  const [rollback, setRollback] = useState<number | null>(null);
  const rollbackTo = useHq((s) => s.rollbackTo);
  // A new version (published here or rolled back) resets the form to what's now current.
  useOnChange(current.version, () => setDraft(toDraft(current.values)));

  const values = fromDraft(draft);
  const changes = diffSettings(current.values, values);
  const problems = settingsProblems(values);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <>
      <View style={[styles.notice, { backgroundColor: t.trustSoft }]}>
        <Icon name="information-circle" size={18} color="trust" />
        <Text variant="small" style={{ flex: 1 }}>
          <Text variant="smallStrong">Not live yet.</Text> These settings are saved and versioned, but checkout, tickets, listings and payouts still use the values in the app’s pricing code until the backend serves
          `platform_settings`. Version 1 is exactly what the app charges today.
        </Text>
      </View>
      <Cols ratio={[3, 2]}>
        <Panel title={`Settings · v${current.version}`} action={<Status label={changes.length ? `${changes.length} unpublished` : 'Up to date'} tone={changes.length ? 'warning' : 'success'} />}>
          <SheetSection title="Buyer service fee (per order, ticket or listing)">
            {draft.fees.map((fee, i) => {
              const last = i === draft.fees.length - 1;
              return (
                <View key={i} style={styles.band}>
                  <View style={{ flex: 1 }}>
                    {last ? (
                      <View style={{ gap: 6 }}>
                        <Text variant="smallStrong">Orders of</Text>
                        <View style={[styles.fixed, { backgroundColor: t.surfaceAlt, borderColor: t.border }]}>
                          <Text color="textMuted">₦{draft.under[i - 1] || '…'} and over</Text>
                        </View>
                      </View>
                    ) : (
                      <Field label="Orders under (₦)" value={draft.under[i]} onChangeText={(v) => set({ under: draft.under.map((u, j) => (j === i ? digits(v) : u)) })} keyboardType="number-pad" maxLength={6} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field label="Fee (₦)" value={fee} onChangeText={(v) => set({ fees: draft.fees.map((f, j) => (j === i ? digits(v) : f)) })} keyboardType="number-pad" maxLength={4} />
                  </View>
                </View>
              );
            })}
          </SheetSection>
          <SheetSection title="Vendor commission">
            <Field label="Share of each store’s sales (%)" value={draft.commission} onChangeText={(v) => set({ commission: digits(v) })} keyboardType="decimal-pad" maxLength={4} hint="Taken when the student confirms; a store’s own free-delivery promo comes out of its share." />
          </SheetSection>
          <SheetSection title="Runner share of the delivery fee">
            <View style={styles.grid}>
              {TIER_ORDER.map((tier) => (
                <View key={tier} style={{ flexBasis: '46%', flexGrow: 1 }}>
                  <Field label={`${BADGES[tier].emoji} ${BADGES[tier].label} (%)`} value={draft.shares[tier]} onChangeText={(v) => set({ shares: { ...draft.shares, [tier]: digits(v) } })} keyboardType="decimal-pad" maxLength={4} />
                </View>
              ))}
            </View>
            <Field label="No-show fee to the runner (₦)" value={draft.noShow} onChangeText={(v) => set({ noShow: digits(v) })} keyboardType="number-pad" maxLength={4} hint="Paid when the student can’t be reached after a 10-minute wait." />
          </SheetSection>
          {problems.map((p) => (
            <View key={p} style={[styles.notice, { backgroundColor: t.dangerSoft }]}>
              <Icon name="alert-circle" size={16} color="danger" />
              <Text variant="small" style={{ flex: 1 }}>
                {p}
              </Text>
            </View>
          ))}
          <View style={styles.actions}>
            <Button title="Review changes" icon="eye-outline" variant="brand" disabled={!changes.length || !!problems.length} onPress={() => setReviewing(true)} />
            {!!changes.length && <Button title="Discard" variant="ghost" onPress={() => setDraft(toDraft(current.values))} />}
          </View>
        </Panel>
        <Panel title="History">
          {history.map((v, i) => {
            const prev = history[i + 1];
            const diff = prev ? diffSettings(prev.values, v.values) : [];
            return (
              <View key={v.version} style={[styles.version, { borderColor: t.border }]}>
                <View style={styles.inline}>
                  <View style={[styles.vTag, { backgroundColor: i === 0 ? t.primary : t.surfaceAlt }]}>
                    <Text variant="smallStrong" style={{ color: i === 0 ? t.onPrimary : t.textMuted, fontSize: 12 }}>
                      v{v.version}
                    </Text>
                  </View>
                  <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                    {v.by} · {timeAgo(v.at, now)}
                  </Text>
                  {i === 0 ? <Status label="Current" tone="success" /> : <Button title="Roll back" size="sm" variant="ghost" onPress={() => setRollback(v.version)} />}
                </View>
                <Text variant="small">{v.note}</Text>
                {diff.map((c) => (
                  <Text key={c.label} variant="small" color="textMuted">
                    {c.label}: {c.from} → <Text variant="smallStrong">{c.to}</Text>
                  </Text>
                ))}
              </View>
            );
          })}
        </Panel>
      </Cols>

      {reviewing && <ReviewSheet values={values} onClose={() => setReviewing(false)} />}
      {rollback !== null && (
        <ConfirmSheet
          title={`Roll back to v${rollback}?`}
          body={`v${rollback}’s values are published again as a new version, so the history stays complete.`}
          confirmLabel="Roll back"
          danger={false}
          onConfirm={(reason) => {
            rollbackTo(rollback, reason);
            toast(`Rolled back to v${rollback}`, '↩️');
          }}
          onClose={() => setRollback(null)}
        />
      )}
    </>
  );
}

function ReviewSheet({ values, onClose }: { values: PlatformSettings; onClose: () => void }) {
  const t = useTheme();
  const current = useHq((s) => s.settings[0]);
  const publish = useHq((s) => s.publishSettings);
  const [note, setNote] = useState('');
  const changes = diffSettings(current.values, values);
  const impact = sampleImpact(current.values, values);
  const sales = 10_000;
  const fee = AVG_DELIVERY_FEE;
  const change = (from: number, to: number) => (Math.round(from) === Math.round(to) ? naira(to) : `${naira(from)} → ${naira(to)}`);

  return (
    <Sheet
      title={`Publish v${current.version + 1}?`}
      onClose={onClose}
      footer={
        <View style={styles.actions}>
          <Button title="Back to editing" variant="secondary" onPress={onClose} />
          <Button
            title={`Publish v${current.version + 1}`}
            variant="primary"
            disabled={note.trim().length < 6}
            onPress={() => {
              publish(values, note.trim());
              toast(`Settings v${current.version + 1} published`, '✅');
              onClose();
            }}
          />
        </View>
      }>
      <SheetSection title="What changes">
        {changes.map((c) => (
          <View key={c.label} style={[styles.change, { borderColor: t.border }]}>
            <Text variant="small" style={{ flex: 1 }}>
              {c.label}
            </Text>
            <Text variant="small" color="textMuted" style={{ textDecorationLine: 'line-through' }}>
              {c.from}
            </Text>
            <Icon name="arrow-forward" size={14} color="textFaint" />
            <Text variant="smallStrong">{c.to}</Text>
          </View>
        ))}
      </SheetSection>
      <SheetSection title="What it means in naira">
        {impact.map((r) => (
          <Kv key={r.basket} k={`A ${naira(r.basket)} order`} v={change(r.from, r.to)} />
        ))}
        <Kv k={`Commission on ${naira(sales)} of store sales`} v={change(sales * current.values.commission, sales * values.commission)} />
        {TIER_ORDER.filter((tier) => current.values.runnerShare[tier] !== values.runnerShare[tier]).map((tier) => (
          <Kv key={tier} k={`${BADGES[tier].label} runner, on a ${naira(fee)} delivery`} v={change(fee * current.values.runnerShare[tier], fee * values.runnerShare[tier])} />
        ))}
        {current.values.noShowFee !== values.noShowFee && <Kv k="Runner no-show fee" v={change(current.values.noShowFee, values.noShowFee)} />}
      </SheetSection>
      <View style={[styles.notice, { backgroundColor: t.trustSoft }]}>
        <Icon name="information-circle" size={16} color="trust" />
        <Text variant="small" style={{ flex: 1 }}>
          Saved as a new version for every campus. The app keeps charging today’s fees until the backend reads these settings.
        </Text>
      </View>
      <Field label="Why (goes in the history and the audit log)" value={note} onChangeText={setNote} placeholder="e.g. Gold runners keep more during the exam-week rush" maxLength={200} />
    </Sheet>
  );
}

// ── Payments ─────────────────────────────────────────────────────────────────────────────────
function Payments() {
  const now = useNow(60_000);
  const refunds = useHq((s) => s.refunds);
  const complete = useHq((s) => s.completeRefund);
  const inScope = useInScope();
  const [confirming, setConfirming] = useState<string | null>(null);
  const list = payments.filter((p) => inScope(p.campus));
  const sum = (s: PaymentStatus) => list.filter((p) => p.status === s).reduce((n, p) => n + p.amount, 0);
  const refund = refunds.find((r) => r.id === confirming);

  return (
    <>
      <KpiGrid minItemWidth={210}>
        <KpiTile label="Held in escrow" value={naira(sum('held'))} delta="until the student confirms" icon="lock-closed-outline" />
        <KpiTile label="Released" value={naira(sum('released'))} delta="to stores and runners" icon="checkmark-done-outline" />
        <KpiTile label="Refunded" value={naira(sum('refunded'))} delta="broken seals, cancellations" icon="return-down-back-outline" good={false} />
        <KpiTile label="Failed" value={naira(sum('failed'))} delta="card declines, timeouts" icon="close-circle-outline" good={false} />
      </KpiGrid>
      <Cols ratio={[3, 2]}>
        <Panel title="Latest payments">
          <Table
            columns={[{ label: 'Payment', flex: 3 }, { label: 'Method', width: 80 }, { label: 'Amount', width: 90, align: 'right' }, { label: 'Status', width: 90 }]}
            rows={list.map((p) => ({
              key: p.id,
              cells: [
                <View key="p" style={{ gap: 2 }}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {p.what}
                  </Text>
                  <View style={styles.inline}>
                    <Mono muted>{p.id}</Mono>
                    <CampusTag id={p.campus} />
                    <Text variant="small" color="textFaint">
                      {timeAgo(p.at, now)}
                    </Text>
                  </View>
                </View>,
                <Text key="m" variant="small">
                  {p.method}
                </Text>,
                <Text key="a" variant="smallStrong">
                  {naira(p.amount)}
                </Text>,
                <Status key="s" label={PAY_LABEL[p.status]} tone={PAY_TONE[p.status]} />,
              ],
            }))}
          />
        </Panel>
        <Panel title="Refunds">
          {refunds
            .filter((r) => inScope(r.campus))
            .map((r) => (
              <View key={r.id} style={[styles.version, { borderColor: 'transparent' }]}>
                <View style={styles.inline}>
                  <Text variant="bodyStrong" style={{ flex: 1 }}>
                    {r.who} · {naira(r.amount)}
                  </Text>
                  {r.status === 'done' ? <Status label="Refunded" tone="success" /> : <Button title="Approve" size="sm" variant="primary" onPress={() => setConfirming(r.id)} />}
                </View>
                <Text variant="small" color="textMuted">
                  {r.reason}
                </Text>
                <View style={styles.inline}>
                  <CampusTag id={r.campus} />
                  <Text variant="small" color="textFaint">
                    {timeAgo(r.at, now)}
                  </Text>
                </View>
              </View>
            ))}
        </Panel>
      </Cols>
      {refund && (
        <ConfirmSheet
          title={`Refund ${naira(refund.amount)} to ${refund.who}?`}
          body="Every naira goes back to how they paid. Nobody is paid out for this order."
          consequences={[refund.reason]}
          confirmLabel="Approve refund"
          danger={false}
          needReason={false}
          onConfirm={() => {
            complete(refund.id);
            toast(`${naira(refund.amount)} refunded to ${refund.who}`, '↩️');
          }}
          onClose={() => setConfirming(null)}
        />
      )}
    </>
  );
}

// ── Payouts ──────────────────────────────────────────────────────────────────────────────────
function Payouts() {
  const now = useNow(60_000);
  const chapters = useHq((s) => s.chapters);
  const payouts = useHq((s) => s.payouts);
  const retry = useHq((s) => s.retryPayout);
  const inScope = useInScope();
  const list = payouts.filter((p) => inScope(p.campus));
  const gmvTotal = chapters.reduce((n, c) => n + (metrics[c.id] ?? emptyMetrics).gmv7d, 0) || 1;

  return (
    <Cols ratio={[3, 2]}>
      <Panel title="Payout batches">
        <Table
          columns={[{ label: 'Batch', flex: 2 }, { label: 'Vendors', width: 90, align: 'right' }, { label: 'Runners', width: 90, align: 'right' }, { label: 'Payees', width: 70, align: 'right' }, { label: 'Status', width: 120, align: 'right' }]}
          rows={list.map((p) => ({
            key: p.id,
            cells: [
              <View key="b" style={{ gap: 2 }}>
                <Text variant="bodyStrong">{p.batch}</Text>
                <View style={styles.inline}>
                  <CampusTag id={p.campus} />
                  {p.status === 'sent' && (
                    <Text variant="small" color="textFaint">
                      sent {timeAgo(p.at, now)}
                    </Text>
                  )}
                </View>
              </View>,
              <Text key="v" variant="smallStrong">
                {money(p.vendors)}
              </Text>,
              <Text key="r" variant="smallStrong">
                {money(p.runners)}
              </Text>,
              <Text key="c" variant="small">
                {p.count}
              </Text>,
              p.status === 'failed' ? (
                <Button
                  key="s"
                  title="Retry"
                  icon="refresh"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    retry(p.id);
                    toast('Added to the next batch', '🔁');
                  }}
                />
              ) : (
                <Status key="s" label={p.status === 'sent' ? 'Sent' : 'Scheduled'} tone={p.status === 'sent' ? 'success' : 'violet'} />
              ),
            ],
          }))}
        />
      </Panel>
      <Panel title="Payments by campus, 7 days">
        <ShareBars data={chapters.filter((c) => (metrics[c.id] ?? emptyMetrics).gmv7d > 0).map((c) => ({ label: c.short, share: (metrics[c.id] ?? emptyMetrics).gmv7d / gmvTotal }))} />
        <Text variant="small" color="textMuted">
          Vendors are paid daily at 6 PM for confirmed orders. Runners are paid by Campus Hub at the same time, their badge share of each delivery fee.
        </Text>
      </Panel>
    </Cols>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  band: { flexDirection: 'row', gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end' },
  version: { gap: 6, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  vTag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  fixed: { height: 52, borderRadius: radius.lg, borderWidth: 1.5, paddingHorizontal: 14, justifyContent: 'center' },
  change: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
});
