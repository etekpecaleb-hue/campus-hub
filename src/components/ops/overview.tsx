import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BarChart, BizPage, KpiTile, Panel, ShareBars } from '@/components/business/ui';
import type { Section } from '@/components/ops/console';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Toggle } from '@/components/ui/toggle';
import { Grid } from '@/components/web/grid';
import { PageHeader } from '@/components/web/page';
import { COMMISSION_RATE } from '@/data/business';
import { ordersByHall, ordersByHour, today } from '@/data/ops';
import { BADGES, TIER_ORDER } from '@/data/runners';
import { isLate, isLive, useCampusOrders } from '@/hooks/use-campus-orders';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { naira } from '@/lib/format';
import { serviceFeeFor } from '@/lib/pricing';
import { useOps } from '@/store/ops';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const PAUSE_REASONS = ['Heavy rain', 'Campus event', 'Security alert', 'System check'];

/** Today on campus at a glance, and the queues that need someone. */
export function Overview({ go, counts }: { go: (s: Section) => void; counts: Partial<Record<Section, number>> }) {
  const { isDesktop } = useLayout();
  const now = useNow(30_000);
  const orders = useCampusOrders();
  const live = orders.filter((o) => isLive(o.status));
  const late = live.filter((o) => isLate(o, now));
  const revenue = today.serviceFees + today.commission + today.ads;

  const attention: { icon: IconName; text: string; count?: number; section: Section; tone: 'danger' | 'warning' | 'primary' }[] = [
    { icon: 'time', text: 'Orders running late', count: late.length, section: 'orders', tone: 'danger' },
    { icon: 'alert-circle', text: 'Open incidents — broken seals, wrong items', count: counts.incidents, section: 'incidents', tone: 'danger' },
    { icon: 'flag', text: 'Reports to review', count: counts.reports, section: 'reports', tone: 'warning' },
    { icon: 'chatbubbles', text: 'Students waiting on support', count: counts.support, section: 'support', tone: 'warning' },
    { icon: 'shield-checkmark', text: 'Vendors, runners and staff to verify', count: counts.verify, section: 'verify', tone: 'primary' },
  ];

  return (
    <BizPage>
      {isDesktop && <PageHeader eyebrow="Rivers State University" title="Today on campus" subtitle={`${live.length} orders on the move · ${late.length} running late`} />}
      <PauseCard compact />
      <Grid minItemWidth={190} gap={14}>
        <KpiTile label="Orders today" value={String(today.orders + live.length)} delta="12% up on last Thursday" icon="receipt" />
        <KpiTile label="Sales today" value={naira(today.gmv)} delta="9% up" icon="cash" />
        <KpiTile label="Campus Hub revenue" value={naira(revenue)} delta="fees, commission and ads" icon="stats-chart" />
        <KpiTile label="On time" value={`${Math.round(today.onTime * 100)}%`} delta={`average ${today.avgMins} min`} icon="time" good={today.onTime >= 0.9} />
        <KpiTile label="Runners online" value={String(today.runnersOnline)} icon="bicycle" />
        <KpiTile label="New students" value={String(today.newStudents)} delta="verified today" icon="person-add" />
      </Grid>

      <Panel title="Needs attention">
        {attention.map((a) => (
          <Tap key={a.text} scaleTo={0.99} onPress={() => go(a.section)} accessibilityRole="button" style={styles.attention}>
            <Icon name={a.icon} size={18} color={a.count ? a.tone : 'textFaint'} />
            <Text variant="bodyStrong" style={{ flex: 1 }} color={a.count ? 'text' : 'textMuted'}>
              {a.text}
            </Text>
            <Text variant="h3" color={a.count ? a.tone : 'textFaint'}>
              {a.count ?? 0}
            </Text>
            <Icon name="chevron-forward" size={16} color="textFaint" />
          </Tap>
        ))}
      </Panel>

      <View style={isDesktop ? styles.cols : { gap: 18 }}>
        <Panel title="Orders by hour" style={isDesktop ? { flex: 3 } : undefined}>
          <BarChart data={ordersByHour} />
        </Panel>
        <Panel title="Where orders go" style={isDesktop ? { flex: 2 } : undefined}>
          <ShareBars data={ordersByHall} />
        </Panel>
      </View>
    </BizPage>
  );
}

/** The campus-wide pause: no new deliveries (pickup still works); students see why. */
function PauseCard({ compact }: { compact?: boolean }) {
  const t = useTheme();
  const paused = useOps((s) => s.deliveriesPaused);
  const reason = useOps((s) => s.pauseReason);
  const setPaused = useOps((s) => s.setDeliveriesPaused);
  return (
    <View style={[styles.pause, { backgroundColor: paused ? t.dangerSoft : t.surface, borderColor: paused ? t.danger : t.border }]}>
      <View style={styles.inline}>
        <Icon name={paused ? 'pause-circle' : 'bicycle'} size={22} color={paused ? 'danger' : 'success'} />
        <View style={{ flex: 1 }}>
          <Text variant="title">{paused ? `Deliveries paused — ${reason.toLowerCase()}` : 'Deliveries are running'}</Text>
          <Text variant="small" color="textMuted">
            {paused ? 'Students see a banner and can still order for pickup. Bags already on the way finish their trip.' : 'Pause them in bad weather or an emergency; pickup keeps working.'}
          </Text>
        </View>
        <Toggle
          value={!paused}
          onValueChange={(on) => {
            setPaused(!on);
            toast(on ? 'Deliveries are back on across campus' : `Deliveries paused: ${reason.toLowerCase()}`, on ? '🚴🏾' : '⏸️');
          }}
        />
      </View>
      {!compact && (
        <View style={styles.wrap}>
          {PAUSE_REASONS.map((r) => (
            <Chip key={r} label={r} selected={reason === r} onPress={() => setPaused(paused, r)} />
          ))}
        </View>
      )}
    </View>
  );
}

/** Campus-wide levers and the rules the money follows (read-only: they come from the pricing code). */
export function CampusSettings() {
  const t = useTheme();
  const notice = useOps((s) => s.notice);
  const setNotice = useOps((s) => s.setNotice);
  const [draft, setDraft] = useState(notice);
  return (
    <BizPage>
      <Panel title="Pause deliveries">
        <PauseCard />
      </Panel>

      <Panel title="Notice for every student">
        <Text variant="small" color="textMuted">
          Shows at the top of every student’s home — water outages, exam weeks, a new store opening. Keep it short.
        </Text>
        <Field label="Notice" value={draft} onChangeText={setDraft} placeholder="e.g. Food Court closes early today for fumigation" maxLength={140} />
        <View style={styles.wrap}>
          <Button
            title={notice ? 'Update notice' : 'Publish notice'}
            icon="megaphone-outline"
            variant="brand"
            size="sm"
            disabled={!draft.trim() || draft.trim() === notice}
            onPress={() => {
              setNotice(draft.trim());
              toast('Published to every student’s home', '📣');
            }}
          />
          {!!notice && (
            <Button
              title="Take it down"
              variant="secondary"
              size="sm"
              onPress={() => {
                setNotice('');
                setDraft('');
                toast('Notice removed', '🧹');
              }}
            />
          )}
        </View>
      </Panel>

      <Panel title="Fees and shares">
        <Text variant="small" color="textMuted">
          Set in the pricing code so checkout, tickets and listings always agree. Changing them is a code change, reviewed like any other.
        </Text>
        <View style={[styles.table, { borderColor: t.border }]}>
          {[
            ['Service fee under ₦2,000', naira(serviceFeeFor(1500))],
            ['Service fee under ₦5,000', naira(serviceFeeFor(3000))],
            ['Service fee from ₦5,000', naira(serviceFeeFor(8000))],
            ['Vendor commission (from their payout)', `${Math.round(COMMISSION_RATE * 100)}%`],
            ...TIER_ORDER.map((tier) => [`Runner keeps — ${BADGES[tier].label}`, `${Math.round(BADGES[tier].share * 100)}% of the delivery fee`]),
          ].map(([label, value]) => (
            <View key={label} style={[styles.tableRow, { borderColor: t.border }]}>
              <Text style={{ flex: 1 }}>{label}</Text>
              <Text variant="bodyStrong">{value}</Text>
            </View>
          ))}
        </View>
      </Panel>
    </BizPage>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: 'row', gap: 18, alignItems: 'flex-start' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  attention: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  pause: { gap: 12, padding: 14, borderRadius: radius.lg, borderWidth: 1 },
  table: { borderTopWidth: StyleSheet.hairlineWidth },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
