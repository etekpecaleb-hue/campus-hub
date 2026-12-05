import { StyleSheet, View } from 'react-native';

import { BarChart, BizPage, KpiGrid, KpiTile, Panel } from '@/components/business/ui';
import { CampusTag, HqBand, Meter, money, pct, fmt, useInScope } from '@/components/hq/ui';
import { AttentionRow, Cols, Link, Status, Table, type Tone } from '@/components/office/ictc/ui';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { FEATURES } from '@/data/features';
import { DAY_LABELS, emptyMetrics, hqMe, metrics, STATUS_LABEL, weeklyRevenue, type ChapterStatus, type HqAudit, type HqSection } from '@/data/hq';
import { useNow } from '@/hooks/use-now';
import { greeting, timeAgo } from '@/lib/format';
import { useHq } from '@/store/hq';
import { usePlatform } from '@/store/platform';
import { useTheme } from '@/theme/use-theme';

export const STATUS_TONE: Record<ChapterStatus, Tone> = { live: 'success', pilot: 'violet', draft: 'neutral', paused: 'danger' };

export function Overview({ go, counts }: { go: (s: HqSection) => void; counts: Partial<Record<HqSection, number>> }) {
  const now = useNow(60_000);
  const chapters = useHq((s) => s.chapters);
  const scope = useHq((s) => s.scope);
  const services = useHq((s) => s.services);
  const refunds = useHq((s) => s.refunds);
  const payouts = useHq((s) => s.payouts);
  const moderation = useHq((s) => s.moderation);
  const flags = usePlatform((s) => s.flags);
  const inScope = useInScope();

  const shown = chapters.filter((c) => inScope(c.id));
  const m = shown.map((c) => metrics[c.id] ?? emptyMetrics);
  const sum = (k: 'students' | 'weeklyActive' | 'orders7d' | 'gmv7d' | 'revenue7d' | 'incidents') => m.reduce((n, x) => n + x[k], 0);
  const running = shown.filter((c) => c.status === 'live' || c.status === 'pilot');
  const uptime = running.length ? running.reduce((n, c) => n + (metrics[c.id] ?? emptyMetrics).uptime, 0) / running.length : 1;
  const daily = DAY_LABELS.map((label, i) => ({ label, value: m.reduce((n, x) => n + x.daily[i], 0) }));
  const unhealthy = services.filter((s) => s.status === 'degraded' || s.status === 'down');
  const live = chapters.filter((c) => c.status === 'live').length;
  const scopeName = scope === 'all' ? 'every campus' : (chapters.find((c) => c.id === scope)?.short ?? scope);

  return (
    <BizPage>
      <HqBand
        eyebrow="CaChi Cloud · Campus Hub platform"
        title={`${greeting()}, ${hqMe.name.split(' ')[0]}. ${live} ${live === 1 ? 'campus is' : 'campuses are'} live.`}
        subtitle={`Showing ${scopeName}. Every figure is sample data until the backend is live.`}
        right={<Button title="Add a chapter" icon="add" variant="brand" onPress={() => go('chapters')} />}>
        <View style={styles.health}>
          <Icon name={unhealthy.length ? 'warning' : 'checkmark-circle'} size={16} tint={unhealthy.length ? '#FDB022' : '#32D583'} />
          <Text variant="smallStrong" style={{ color: '#fff' }}>
            {unhealthy.length ? `${services.length - unhealthy.length} of ${services.length} services healthy · ${unhealthy.map((s) => s.name).join(', ')} degraded` : `All ${services.length} services healthy`}
          </Text>
          <Tap onPress={() => go('system')} accessibilityRole="link" hitSlop={8}>
            <Text variant="smallStrong" style={{ color: '#9DBDFF' }}>
              System →
            </Text>
          </Tap>
        </View>
      </HqBand>

      <KpiGrid minItemWidth={210}>
        <KpiTile label="Students" value={fmt(sum('students'))} delta={`${fmt(sum('weeklyActive'))} active this week`} icon="school-outline" />
        <KpiTile label="Orders, 7 days" value={fmt(sum('orders7d'))} delta="+8% on last week" icon="bag-handle-outline" />
        <KpiTile label="Paid through us, 7 days" value={money(sum('gmv7d'))} delta="cards, transfers, USSD" icon="card-outline" />
        <KpiTile label="Platform revenue, 7 days" value={money(sum('revenue7d'))} delta="commission, fees, delivery margin" icon="cash-outline" />
        <KpiTile label="Uptime, 30 days" value={pct(uptime, 2)} delta="campuses that are running" icon="speedometer-outline" />
        <KpiTile label="Open incidents" value={String(sum('incidents'))} delta="broken seals, wrong items" icon="alert-circle-outline" good={sum('incidents') === 0} />
      </KpiGrid>

      <Panel title="Campuses" action={<Link label="Chapters" onPress={() => go('chapters')} />}>
        <Table
          columns={[
            { label: 'Campus', flex: 3 },
            { label: 'Status', width: 90 },
            { label: 'Students', width: 90, align: 'right' },
            { label: 'Orders 7d', width: 90, align: 'right' },
            { label: 'Revenue 7d', width: 100, align: 'right' },
            { label: 'Uptime', width: 110 },
            { label: 'Incidents', width: 80, align: 'right' },
            { label: 'Features on', width: 100, align: 'right' },
          ]}
          rows={shown.map((c) => {
            const x = metrics[c.id] ?? emptyMetrics;
            const on = FEATURES.filter((f) => flags[c.id]?.[f.key]?.enabled).length;
            const running = c.status === 'live' || c.status === 'pilot';
            return {
              key: c.id,
              cells: [
                <View key="c" style={{ gap: 3 }}>
                  <CampusTag id={c.id} size="md" />
                  <Text variant="small" color="textMuted" numberOfLines={1}>
                    {c.name}
                  </Text>
                </View>,
                <Status key="s" label={STATUS_LABEL[c.status]} tone={STATUS_TONE[c.status]} />,
                <Text key="st" variant="smallStrong">
                  {fmt(x.students)}
                </Text>,
                <Text key="o" variant="smallStrong">
                  {fmt(x.orders7d)}
                </Text>,
                <Text key="r" variant="smallStrong">
                  {money(x.revenue7d)}
                </Text>,
                running ? (
                  <View key="u" style={{ gap: 4, alignSelf: 'stretch' }}>
                    <Text variant="smallStrong" color={x.uptime >= 0.999 ? 'success' : 'warning'}>
                      {pct(x.uptime, 2)}
                    </Text>
                    <Meter value={(x.uptime - 0.99) / 0.01} tone={x.uptime >= 0.999 ? 'success' : 'warning'} />
                  </View>
                ) : (
                  <Text key="u" variant="small" color="textFaint">
                    —
                  </Text>
                ),
                <Text key="i" variant="smallStrong" color={x.incidents ? 'danger' : 'textMuted'}>
                  {x.incidents}
                </Text>,
                <Text key="f" variant="smallStrong" color="textMuted">
                  {on}/{FEATURES.length}
                </Text>,
              ],
            };
          })}
        />
      </Panel>

      <Cols>
        <>
          <Panel title="Orders per day" action={<Text variant="small" color="textMuted">Last 7 days · {scopeName}</Text>}>
            <BarChart data={daily} format={(n) => fmt(n)} />
          </Panel>
          <Panel title="Platform revenue by week" action={<Text variant="small" color="textMuted">All campuses</Text>}>
            <BarChart data={weeklyRevenue} format={money} height={150} />
          </Panel>
        </>
        <>
          <Panel title="Needs HQ">
            <AttentionRow icon="person-add" text="Vendors and runners to approve" count={counts.partners ?? 0} tone="warning" onPress={() => go('partners')} />
            <AttentionRow icon="flag" text="Reports to review" count={moderation.filter((x) => x.status === 'open').length} tone="danger" onPress={() => go('safety')} />
            <AttentionRow icon="hand-left" text="Appeals waiting" count={moderation.filter((x) => x.appeal?.status === 'open').length} tone="violet" onPress={() => go('safety')} />
            <AttentionRow icon="return-down-back" text="Refunds to approve" count={refunds.filter((r) => r.status === 'pending').length} tone="warning" onPress={() => go('money')} />
            <AttentionRow icon="alert-circle" text="Failed payouts" count={payouts.filter((p) => p.status === 'failed').length} tone="danger" onPress={() => go('money')} />
            <AttentionRow icon="pulse" text="Services degraded" count={unhealthy.length} tone="danger" onPress={() => go('system')} />
            <AttentionRow icon="school" text="Chapters in draft" count={chapters.filter((c) => c.status === 'draft').length} tone="neutral" onPress={() => go('chapters')} />
          </Panel>
          <Panel title="Recent admin activity" action={<Link label="Audit log" onPress={() => go('system')} />}>
            <AuditList limit={6} now={now} />
          </Panel>
        </>
      </Cols>
    </BizPage>
  );
}

/** The newest audit entries (who did what, where, when). */
export function AuditList({ limit, now, items }: { limit?: number; now: number; items?: HqAudit[] }) {
  const t = useTheme();
  const audit = useHq((s) => s.audit);
  const list = (items ?? audit).slice(0, limit ?? undefined);
  if (!list.length) return <Text color="textMuted">Nothing recorded yet.</Text>;
  return (
    <View>
      {list.map((e) => (
        <View key={e.id} style={[styles.activity, { borderColor: t.border }]}>
          <View style={[styles.activityIcon, { backgroundColor: t.primarySoft }]}>
            <Icon name={e.icon} size={14} color="primary" />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="small">
              <Text variant="smallStrong">{e.who}</Text> · {e.action.toLowerCase()}
            </Text>
            <Text variant="small" color="textMuted" numberOfLines={2}>
              {e.target}
              {e.detail ? ` — ${e.detail}` : ''}
            </Text>
            {e.campus && !e.campus.includes(',') && <CampusTag id={e.campus} />}
          </View>
          <Text variant="small" color="textFaint">
            {timeAgo(e.at, now)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  health: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  activity: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  activityIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
