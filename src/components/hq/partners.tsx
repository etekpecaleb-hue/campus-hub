import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { BandStat, BandStats, CampusTag, ConfirmSheet, FilterChips, HqBand, useInScope } from '@/components/hq/ui';
import { Status, Table } from '@/components/office/ictc/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Grid } from '@/components/web/grid';
import { PARTNER_CHECKS, type Partner } from '@/data/hq';
import { BADGES, TIER_ORDER, type BadgeTier } from '@/data/runners';
import { useNow } from '@/hooks/use-now';
import { timeAgo } from '@/lib/format';
import { useCurrentSettings, useHq } from '@/store/hq';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Tab = 'pending' | 'vendor' | 'runner' | 'suspended';
type Pending = { kind: 'reject' | 'suspend' | 'reinstate'; partner: Partner };

export function Partners() {
  const partners = useHq((s) => s.partners);
  const inScope = useInScope();
  const [tab, setTab] = useState<Tab>('pending');
  const [pending, setPending] = useState<Pending | null>(null);
  const [badgeFor, setBadgeFor] = useState<Partner | null>(null);
  const reject = useHq((s) => s.rejectPartner);
  const suspend = useHq((s) => s.suspendPartner);
  const reinstate = useHq((s) => s.reinstatePartner);
  const scoped = partners.filter((p) => inScope(p.campus));
  const count = (tb: Tab) => scoped.filter((p) => (tb === 'pending' ? p.status === 'pending' : tb === 'suspended' ? p.status === 'suspended' : p.kind === tb && (p.status === 'active' || p.status === 'suspended'))).length;

  return (
    <BizPage>
      <HqBand eyebrow="Vendors & runners" title="Who sells, and who delivers" subtitle="Approve applications once every check is ticked. Badges are earned from drops and ratings; HQ can step in, and every change is recorded.">
        <BandStats>
          <BandStat label="Waiting for approval" value={String(count('pending'))} />
          <BandStat label="Active stores" value={String(scoped.filter((p) => p.kind === 'vendor' && p.status === 'active').length)} />
          <BandStat label="Active runners" value={String(scoped.filter((p) => p.kind === 'runner' && p.status === 'active').length)} />
          <BandStat label="Suspended" value={String(count('suspended'))} />
        </BandStats>
      </HqBand>

      <FilterChips
        value={tab}
        onChange={setTab}
        options={[
          { key: 'pending', label: 'Applications', count: count('pending'), icon: 'document-text-outline' },
          { key: 'vendor', label: 'Stores', icon: 'storefront-outline' },
          { key: 'runner', label: 'Runners', icon: 'bicycle-outline' },
          { key: 'suspended', label: 'Suspended', count: count('suspended'), icon: 'ban-outline' },
        ]}
      />

      {tab === 'pending' && <Applications list={scoped.filter((p) => p.status === 'pending' || p.status === 'rejected')} onReject={(p) => setPending({ kind: 'reject', partner: p })} />}
      {tab !== 'pending' && (
        <Panel>
          <Roster
            list={scoped.filter((p) => (tab === 'suspended' ? p.status === 'suspended' : p.kind === tab && (p.status === 'active' || p.status === 'suspended')))}
            onBadge={setBadgeFor}
            onSuspend={(p) => setPending({ kind: 'suspend', partner: p })}
            onReinstate={(p) => setPending({ kind: 'reinstate', partner: p })}
          />
        </Panel>
      )}

      <BadgeRules />

      {pending?.kind === 'reject' && (
        <ConfirmSheet
          title={`Turn down ${pending.partner.name}?`}
          body="They’re told why and can apply again once it’s fixed."
          confirmLabel="Turn down"
          reasonLabel="Reason (they see this)"
          reasonPlaceholder="e.g. The ID photo doesn’t match the selfie"
          onConfirm={(reason) => {
            reject(pending.partner.id, reason);
            toast(`${pending.partner.name} is told why`, '📨');
          }}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === 'suspend' && (
        <ConfirmSheet
          title={`Suspend ${pending.partner.name}?`}
          body={pending.partner.kind === 'vendor' ? 'The store closes on the Market. Paid orders finish; payouts for them are held until the review ends.' : 'They go offline and get no new jobs. Deliveries in progress are reassigned by the ops team.'}
          consequences={['They’re told why, and the campus ops team sees it in their console']}
          confirmLabel="Suspend"
          onConfirm={(reason) => {
            suspend(pending.partner.id, reason);
            toast(`${pending.partner.name} is suspended`, '🚫');
          }}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === 'reinstate' && (
        <ConfirmSheet
          title={`Reinstate ${pending.partner.name}?`}
          body={pending.partner.kind === 'vendor' ? 'The store opens on the Market again.' : 'They can go online and take jobs again at their badge.'}
          confirmLabel="Reinstate"
          danger={false}
          onConfirm={(reason) => {
            reinstate(pending.partner.id, reason);
            toast(`${pending.partner.name} is back`, '✅');
          }}
          onClose={() => setPending(null)}
        />
      )}
      {badgeFor && <BadgeSheet partner={badgeFor} onClose={() => setBadgeFor(null)} />}
    </BizPage>
  );
}

function Applications({ list, onReject }: { list: Partner[]; onReject: (p: Partner) => void }) {
  const t = useTheme();
  const now = useNow(60_000);
  const toggle = useHq((s) => s.togglePartnerCheck);
  const approve = useHq((s) => s.approvePartner);
  const sorted = [...list].sort((a, b) => Number(a.status !== 'pending') - Number(b.status !== 'pending') || b.appliedAt - a.appliedAt);
  if (!sorted.length) return <Text color="textMuted">No applications waiting on this campus.</Text>;

  return (
    <Grid minItemWidth={300} gap={14}>
      {sorted.map((p) => {
        const checks = PARTNER_CHECKS[p.kind];
        const ready = checks.every((c) => p.done.includes(c));
        const decided = p.status !== 'pending';
        return (
          <View key={p.id} style={[styles.card, { backgroundColor: t.surface, borderColor: t.border, opacity: decided ? 0.7 : 1 }]}>
            <View style={styles.inline}>
              <Badge label={p.kind === 'vendor' ? 'Store' : 'Runner'} tone={p.kind === 'vendor' ? 'primary' : 'violet'} icon={p.kind === 'vendor' ? 'storefront-outline' : 'bicycle-outline'} />
              <CampusTag id={p.campus} />
              <Text variant="small" color="textMuted" style={{ flex: 1 }}>
                Applied {timeAgo(p.appliedAt, now)}
              </Text>
              {decided && <Status label="Turned down" tone="danger" />}
            </View>
            <View>
              <Text variant="title">{p.name}</Text>
              <Text variant="small" color="textMuted">
                {p.detail}
              </Text>
            </View>
            {p.status === 'rejected' && !!p.note && (
              <Text variant="small" color="danger">
                {p.note}
              </Text>
            )}
            <View style={{ gap: 4 }}>
              {checks.map((c) => {
                const on = p.done.includes(c);
                return (
                  <Tap key={c} disabled={decided} onPress={() => toggle(p.id, c)} accessibilityRole="checkbox" aria-checked={on} style={styles.check}>
                    <Icon name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? 'success' : 'textFaint'} />
                    <Text variant="small" style={{ flex: 1 }} color={on ? 'text' : 'textMuted'}>
                      {c}
                    </Text>
                  </Tap>
                );
              })}
            </View>
            {!decided && (
              <View style={styles.inline}>
                <Button
                  title="Approve"
                  icon="checkmark"
                  size="sm"
                  variant="primary"
                  disabled={!ready}
                  onPress={() => {
                    approve(p.id);
                    toast(p.kind === 'vendor' ? `${p.name} is live once its menu is in` : `${p.name} can take jobs (New badge: no food or drinks yet)`, '✅');
                  }}
                />
                <Button title="Turn down" size="sm" variant="secondary" onPress={() => onReject(p)} />
                {!ready && (
                  <Text variant="small" color="textFaint">
                    {checks.length - p.done.length} check{checks.length - p.done.length === 1 ? '' : 's'} to go
                  </Text>
                )}
              </View>
            )}
          </View>
        );
      })}
    </Grid>
  );
}

function Roster({ list, onBadge, onSuspend, onReinstate }: { list: Partner[]; onBadge: (p: Partner) => void; onSuspend: (p: Partner) => void; onReinstate: (p: Partner) => void }) {
  return (
    <Table
      columns={[
        { label: 'Name', flex: 3 },
        { label: 'Badge / rating', width: 150 },
        { label: 'Volume', width: 80, align: 'right' },
        { label: 'Incidents', width: 80, align: 'right' },
        { label: 'Status', width: 100 },
        { label: '', width: 190, align: 'right' },
      ]}
      empty="Nobody here on this campus."
      rows={list.map((p) => ({
        key: p.id,
        cells: [
          <View key="n" style={{ gap: 2 }}>
            <Text variant="bodyStrong">{p.name}</Text>
            <Text variant="small" color="textMuted" numberOfLines={1}>
              {p.detail}
            </Text>
            <CampusTag id={p.campus} />
            {p.status === 'suspended' && !!p.note && (
              <Text variant="small" color="danger" numberOfLines={2}>
                {p.note}
              </Text>
            )}
          </View>,
          <View key="b" style={{ gap: 2 }}>
            {p.tier && <Text variant="smallStrong">{`${BADGES[p.tier].emoji} ${BADGES[p.tier].label}`}</Text>}
            {p.rating !== undefined && (
              <Text variant="small" color="textMuted">
                ★ {p.rating.toFixed(1)}
              </Text>
            )}
          </View>,
          <Text key="v" variant="smallStrong">
            {p.volume.toLocaleString('en-NG')}
          </Text>,
          <Text key="i" variant="smallStrong" color={p.incidents ? 'danger' : 'textMuted'}>
            {p.incidents}
          </Text>,
          <Status key="s" label={p.status === 'active' ? 'Active' : 'Suspended'} tone={p.status === 'active' ? 'success' : 'danger'} />,
          <View key="a" style={styles.inline}>
            {p.kind === 'runner' && <Button title="Badge" size="sm" variant="ghost" onPress={() => onBadge(p)} />}
            {p.status === 'active' ? <Button title="Suspend" size="sm" variant="secondary" onPress={() => onSuspend(p)} /> : <Button title="Reinstate" size="sm" variant="primary" onPress={() => onReinstate(p)} />}
          </View>,
        ],
      }))}
    />
  );
}

function BadgeSheet({ partner, onClose }: { partner: Partner; onClose: () => void }) {
  const setTier = useHq((s) => s.setRunnerTier);
  const [tier, setTierLocal] = useState<BadgeTier>(partner.tier ?? 'new');
  const [reason, setReason] = useState('');
  const ready = tier !== partner.tier && reason.trim().length >= 6;
  return (
    <Sheet
      title={`${partner.name}’s badge`}
      onClose={onClose}
      footer={
        <Button
          title="Save badge"
          variant="primary"
          full
          disabled={!ready}
          onPress={() => {
            setTier(partner.id, tier, reason.trim());
            toast(`${partner.name} is ${BADGES[tier].label} now`, BADGES[tier].emoji);
            onClose();
          }}
        />
      }>
      <Text variant="small" color="textMuted">
        Badges are earned automatically from drops and ratings. Change one by hand only for a reason (a review, a correction); it’s recorded.
      </Text>
      <SheetSection title="Badge">
        <View style={styles.inline}>
          {TIER_ORDER.map((tb) => (
            <Chip key={tb} label={`${BADGES[tb].emoji} ${BADGES[tb].label}`} selected={tier === tb} onPress={() => setTierLocal(tb)} />
          ))}
        </View>
        <Text variant="small" color="textMuted">
          {BADGES[tier].perk}
        </Text>
      </SheetSection>
      <Field label="Reason (goes in the audit log)" value={reason} onChangeText={setReason} placeholder="e.g. Incident review cleared; restoring Trusted" maxLength={200} />
    </Sheet>
  );
}

function BadgeRules() {
  const settings = useCurrentSettings();
  return (
    <Panel title="Runner badges" action={<Text variant="small" color="textMuted">Shares from Money settings v{settings.version}</Text>}>
      <Table
        columns={[{ label: 'Badge', flex: 2 }, { label: 'Keeps', width: 70, align: 'right' }, { label: 'Drops', width: 70, align: 'right' }, { label: 'Rating', width: 70, align: 'right' }, { label: 'What it allows', flex: 3 }]}
        rows={TIER_ORDER.map((tb) => ({
          key: tb,
          cells: [
            <Text key="b" variant="bodyStrong">{`${BADGES[tb].emoji} ${BADGES[tb].label}`}</Text>,
            <Text key="k" variant="smallStrong">
              {Math.round(settings.values.runnerShare[tb] * 100)}%
            </Text>,
            <Text key="d" variant="small">
              {BADGES[tb].minDrops}+
            </Text>,
            <Text key="r" variant="small">
              {BADGES[tb].minRating ? `${BADGES[tb].minRating}+` : '—'}
            </Text>,
            <Text key="p" variant="small" color="textMuted">
              {BADGES[tb].perk}
            </Text>,
          ],
        }))}
      />
    </Panel>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  card: { gap: 10, padding: 16, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
});
