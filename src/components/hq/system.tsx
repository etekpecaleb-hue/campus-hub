import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { CampusTag, FilterChips, HqBand, Meter, Mono, pct, SearchField, useInScope } from '@/components/hq/ui';
import { Cols, Status, Table, type Tone } from '@/components/office/ictc/ui';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { compareVersions, type AppVersion, type HqSection, type ServiceStatus } from '@/data/hq';
import { useNow } from '@/hooks/use-now';
import { clockTime, timeAgo } from '@/lib/format';
import { useHq } from '@/store/hq';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const SERVICE_TONE: Record<ServiceStatus, Tone> = { ok: 'success', degraded: 'warning', down: 'danger', pending: 'neutral' };
const SERVICE_LABEL: Record<ServiceStatus, string> = { ok: 'Healthy', degraded: 'Degraded', down: 'Down', pending: 'Not connected' };
const SECTION_LABEL: Record<HqSection, string> = {
  overview: 'Overview',
  chapters: 'Chapters',
  flags: 'Flags',
  people: 'People',
  money: 'Money',
  partners: 'Vendors & runners',
  safety: 'Safety',
  messaging: 'Messaging',
  system: 'System',
};

export function System() {
  const now = useNow(30_000);
  const services = useHq((s) => s.services);
  const checkedAt = useHq((s) => s.checkedAt);
  const versions = useHq((s) => s.versions);
  const runChecks = useHq((s) => s.runChecks);
  const [editing, setEditing] = useState<AppVersion | null>(null);
  const healthy = services.filter((s) => s.status === 'ok').length;

  return (
    <BizPage>
      <HqBand
        eyebrow="System & audit"
        title={`${healthy} of ${services.length} services healthy`}
        subtitle={`Checked ${timeAgo(checkedAt, now)}. Figures are samples until monitoring is connected to the live backend.`}
        right={
          <Button
            title="Run checks"
            icon="pulse-outline"
            variant="brand"
            onPress={() => {
              runChecks();
              toast('Health checks done', '🩺');
            }}
          />
        }>
        <View style={styles.pills}>
          {services.map((s) => (
            <View key={s.key} style={styles.pill}>
              <View style={[styles.dot, { backgroundColor: s.status === 'ok' ? '#32D583' : s.status === 'degraded' ? '#FDB022' : s.status === 'down' ? '#F97066' : 'rgba(255,255,255,0.4)' }]} />
              <Text variant="smallStrong" style={{ color: '#fff', fontSize: 12 }}>
                {s.name}
              </Text>
            </View>
          ))}
        </View>
      </HqBand>

      <Panel title="Services">
        <Table
          columns={[{ label: 'Service', flex: 3 }, { label: 'Status', width: 120 }, { label: 'Latency', width: 80, align: 'right' }, { label: 'Uptime, 30 days', width: 140 }, { label: 'Note', flex: 2 }]}
          rows={services.map((s) => ({
            key: s.key,
            cells: [
              <View key="n" style={{ gap: 2 }}>
                <Text variant="bodyStrong">{s.name}</Text>
                <Text variant="small" color="textMuted">
                  {s.detail}
                </Text>
              </View>,
              <Status key="s" label={SERVICE_LABEL[s.status]} tone={SERVICE_TONE[s.status]} />,
              <Mono key="l">{s.status === 'pending' ? '—' : s.latency >= 1000 ? `${(s.latency / 1000).toFixed(1)} s` : `${s.latency} ms`}</Mono>,
              s.status === 'pending' ? (
                <Text key="u" variant="small" color="textFaint">
                  —
                </Text>
              ) : (
                <View key="u" style={{ gap: 4, alignSelf: 'stretch' }}>
                  <Text variant="smallStrong" color={s.uptime >= 0.999 ? 'success' : 'warning'}>
                    {pct(s.uptime, 2)}
                  </Text>
                  <Meter value={(s.uptime - 0.99) / 0.01} tone={s.uptime >= 0.999 ? 'success' : 'warning'} />
                </View>
              ),
              <Text key="o" variant="small" color="textMuted">
                {s.note || '—'}
              </Text>,
            ],
          }))}
        />
      </Panel>

      <Cols ratio={[2, 3]}>
        <Panel title="App versions">
          {versions.map((v) => (
            <View key={v.platform} style={styles.version}>
              <View style={styles.inline}>
                <Icon name={v.platform === 'Web' ? 'globe-outline' : v.platform === 'iOS' ? 'logo-apple' : 'logo-android'} size={18} color="textMuted" />
                <Text variant="bodyStrong" style={{ flex: 1 }}>
                  {v.platform}
                </Text>
                {v.platform !== 'Web' && <Button title="Minimum" size="sm" variant="ghost" onPress={() => setEditing(v)} />}
              </View>
              <View style={styles.inline}>
                <Text variant="small" color="textMuted">
                  Latest <Mono>{v.latest}</Mono> · minimum <Mono>{v.min}</Mono>
                </Text>
              </View>
              <Meter value={v.onLatest} tone={v.onLatest >= 0.8 ? 'success' : 'warning'} />
              <Text variant="small" color="textFaint">
                {pct(v.onLatest)} on the latest{v.note ? ` · ${v.note}` : ''}
              </Text>
            </View>
          ))}
        </Panel>
        <AuditLog now={now} />
      </Cols>

      {editing && <MinVersionSheet version={editing} onClose={() => setEditing(null)} />}
    </BizPage>
  );
}

/** Every HQ action, newest first: who, what, which campus, why. */
function AuditLog({ now }: { now: number }) {
  const t = useTheme();
  const audit = useHq((s) => s.audit);
  const inScope = useInScope();
  const [section, setSection] = useState<'all' | HqSection>('all');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const scoped = audit.filter((e) => !e.campus || e.campus.split(', ').some((c) => inScope(c)));
  const used = Array.from(new Set(scoped.map((e) => e.section)));
  const list = scoped.filter((e) => (section === 'all' || e.section === section) && (!q || `${e.who} ${e.action} ${e.target} ${e.detail ?? ''}`.toLowerCase().includes(q)));

  return (
    <Panel title="Audit log" action={<Text variant="small" color="textMuted">{audit.length} entries</Text>}>
      <View style={[styles.notice, { backgroundColor: t.trustSoft }]}>
        <Icon name="lock-closed" size={14} color="trust" />
        <Text variant="small" style={{ flex: 1 }}>
          Append-only. Nobody, HQ included, can edit or delete an entry; the database enforces it.
        </Text>
      </View>
      <SearchField value={query} onChange={setQuery} placeholder="Who, what or why" label="Search the log" />
      <FilterChips value={section} onChange={setSection} options={[{ key: 'all' as const, label: 'All' }, ...used.map((s) => ({ key: s, label: SECTION_LABEL[s], count: scoped.filter((e) => e.section === s).length }))]} />
      <Table
        columns={[{ label: 'When', width: 92 }, { label: 'Action', flex: 3 }, { label: 'Campus', width: 90 }]}
        empty="No entries match."
        rows={list.slice(0, 40).map((e) => ({
          key: e.id,
          cells: [
            <View key="w" style={{ gap: 1 }}>
              <Text variant="smallStrong">{timeAgo(e.at, now)}</Text>
              <Text variant="small" color="textFaint" style={{ fontSize: 11 }}>
                {clockTime(e.at)}
              </Text>
            </View>,
            <View key="a" style={{ gap: 2 }}>
              <Text variant="small">
                <Text variant="smallStrong">{e.who}</Text> · {e.action.toLowerCase()} · <Text variant="small" color="textMuted">{SECTION_LABEL[e.section]}</Text>
              </Text>
              <Text variant="small" color="textMuted" numberOfLines={3}>
                {e.target}
                {e.detail ? ` — ${e.detail}` : ''}
              </Text>
            </View>,
            e.campus && !e.campus.includes(',') ? <CampusTag key="c" id={e.campus} /> : <CampusTag key="c" />,
          ],
        }))}
      />
    </Panel>
  );
}

function MinVersionSheet({ version, onClose }: { version: AppVersion; onClose: () => void }) {
  const t = useTheme();
  const setMin = useHq((s) => s.setMinVersion);
  const [min, setMinLocal] = useState(version.min);
  const [reason, setReason] = useState('');
  const valid = /^\d+\.\d+\.\d+$/.test(min.trim());
  const tooNew = valid && compareVersions(min.trim(), version.latest) > 0;
  const raising = valid && compareVersions(min.trim(), version.min) > 0;
  const ready = valid && !tooNew && min.trim() !== version.min && reason.trim().length >= 6;

  return (
    <Sheet
      title={`${version.platform}: minimum version`}
      onClose={onClose}
      footer={
        <Button
          title="Save minimum"
          variant="primary"
          full
          disabled={!ready}
          onPress={() => {
            setMin(version.platform, min.trim(), reason.trim());
            toast(`${version.platform} minimum is ${min.trim()} now`, '📱');
            onClose();
          }}
        />
      }>
      <Text color="textMuted">
        Phones below the minimum are asked to update before they can order or pay. Latest is <Mono>{version.latest}</Mono>.
      </Text>
      <Field label="Minimum version" value={min} onChangeText={setMinLocal} placeholder="1.3.0" maxLength={12} error={!valid ? 'Use the form 1.4.2' : tooNew ? 'Can’t be newer than the latest release' : undefined} />
      {raising && (
        <View style={[styles.notice, { backgroundColor: t.warningSoft }]}>
          <Icon name="warning" size={16} color="warning" />
          <Text variant="small" style={{ flex: 1 }}>
            Up to {pct(1 - version.onLatest)} of {version.platform} users may have to update before they can order. Students on budget phones and slow data notice this most.
          </Text>
        </View>
      )}
      <Field label="Reason (goes in the audit log)" value={reason} onChangeText={setReason} placeholder="e.g. 1.2 can’t scan the new seal codes" maxLength={200} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  version: { gap: 6, paddingBottom: 14 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.md },
});
