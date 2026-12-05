import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BarChart, BizPage, KpiGrid, KpiTile, Panel, ShareBars } from '@/components/business/ui';
import { Composer } from '@/components/office/composer';
import { AttentionRow, Band, Cols, Link, ServicePills, Status, Table } from '@/components/office/ictc/ui';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { PhotoViewer } from '@/components/ui/photo-viewer';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { SENDERS, type Announcement, type Sender } from '@/data/announcements';
import {
  adoptionByFaculty,
  COMPLIANCE,
  dailyActive,
  dataRequests,
  milestones,
  PERMISSIONS,
  platform,
  ROLE_NAMES,
  services,
  SPEC,
} from '@/data/ictc';
import { useIctcStudents } from '@/hooks/use-ictc-students';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { audienceLabel, estimateReach } from '@/lib/announcements';
import { timeAgo } from '@/lib/format';
import { useAnnouncements } from '@/store/announcements';
import { useOffice, type OfficeInvite } from '@/store/office';
import { chapter } from '@/theme/chapter';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export type IctcSection = 'overview' | 'announce' | 'students' | 'access' | 'integration' | 'security';

const OFFICIAL: Sender[] = ['university', 'ictc'];
const pct = (n: number) => `${Math.round(n * 100)}%`;
const fmt = (n: number) => n.toLocaleString('en-NG');

/** Sample open rate for a notice (stable per notice) until delivery receipts are live. */
function openRate(a: Announcement) {
  let h = 0;
  for (const c of a.id) h = (h * 31 + c.charCodeAt(0)) % 997;
  return a.urgent ? 0.86 + (h % 8) / 100 : 0.58 + (h % 26) / 100;
}

function usePendingCounts() {
  const { pending } = useIctcStudents();
  const done = useOffice((s) => s.requestsDone);
  return {
    verify: pending,
    requests: dataRequests.filter((r) => !done[r.id]).length,
  };
}

// ── Overview ─────────────────────────────────────────────────────────────────────────────────
export function Overview({ go }: { go: (s: IctcSection) => void }) {
  const now = useNow(60_000);
  const pending = usePendingCounts();
  const hour = new Date(now).getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <BizPage>
      <Band
        eyebrow={`${chapter.name} · ICT Centre`}
        title={`${greeting}. Campus Hub is running.`}
        subtitle="Platform status, adoption, and what needs a decision from the ICTC."
        right={<Button title="New announcement" icon="megaphone" variant="brand" onPress={() => go('announce')} />}>
        <ServicePills services={services} />
      </Band>

      <KpiGrid>
        <KpiTile label="Verified students" value={fmt(platform.verified)} delta="on Campus Hub" icon="school-outline" />
        <KpiTile label="Active this week" value={fmt(platform.weeklyActive)} delta={`${pct(platform.weeklyActive / platform.verified)} of verified`} icon="pulse-outline" />
        <KpiTile label="Notice open rate" value={pct(platform.openRate)} delta="opened within 24 hours" icon="mail-open-outline" />
        <KpiTile label="Uptime, 30 days" value={`${(platform.uptime * 100).toFixed(2)}%`} delta="app and payments" icon="speedometer-outline" />
      </KpiGrid>

      <Cols>
        <>
          <Panel title="Daily active students" action={<Text variant="small" color="textMuted">This week</Text>}>
            <BarChart data={dailyActive} format={(n) => fmt(n)} />
          </Panel>
          <Panel title="Recent activity" action={<Link label="Audit log" onPress={() => go('security')} />}>
            <ActivityList limit={5} />
          </Panel>
        </>
        <>
          <Panel title="Needs your attention">
            <AttentionRow icon="person-circle" text="Students to verify" count={pending.verify} tone="warning" onPress={() => go('students')} />
            <AttentionRow icon="document-text" text="Data requests" count={pending.requests} tone="warning" onPress={() => go('security')} />
            <AttentionRow icon="git-network" text="Integration decisions" count={milestones.length} tone="violet" onPress={() => go('integration')} />
            <AttentionRow icon="shield-checkmark" text="Compliance items open" count={COMPLIANCE.filter((c) => c.status === 'todo').length} tone="neutral" onPress={() => go('security')} />
          </Panel>
          <Panel title="Adoption by faculty">
            <ShareBars data={adoptionByFaculty} />
          </Panel>
        </>
      </Cols>
    </BizPage>
  );
}

function ActivityList({ limit }: { limit?: number }) {
  const t = useTheme();
  const now = useNow(60_000);
  const audit = useOffice((s) => s.audit);
  return (
    <View>
      {audit.slice(0, limit ?? audit.length).map((e) => (
        <View key={e.id} style={[styles.activity, { borderColor: t.border }]}>
          <View style={[styles.activityIcon, { backgroundColor: t.surfaceAlt }]}>
            <Icon name={e.icon} size={15} color="textMuted" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="small">
              <Text variant="smallStrong">{e.who}</Text> · {e.action.toLowerCase()}
            </Text>
            <Text variant="small" color="textMuted" numberOfLines={1}>
              {e.target}
            </Text>
          </View>
          <Text variant="small" color="textFaint">
            {timeAgo(e.at, now)}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ── Announcements ────────────────────────────────────────────────────────────────────────────
export function Announce() {
  const now = useNow(60_000);
  const items = useAnnouncements((s) => s.items);
  const log = useOffice((s) => s.log);
  const [filter, setFilter] = useState<'all' | Sender>('all');
  const sent = items.filter((a) => OFFICIAL.includes(a.from) && (filter === 'all' || a.from === filter));
  const reach = sent.reduce((n, a) => n + estimateReach(a.audience), 0);

  return (
    <BizPage>
      <Band eyebrow="Announcements" title="Reach the right students" subtitle="Choose the programme, levels, faculties or departments. Students see it on their home screen and in notifications." />
      <KpiGrid>
        <KpiTile label="Sent" value={String(sent.length)} delta="university and ICTC" icon="megaphone-outline" />
        <KpiTile label="Total reach" value={fmt(reach)} delta="students, all notices" icon="people-outline" />
        <KpiTile label="Average opened" value={pct(sent.length ? sent.reduce((n, a) => n + openRate(a), 0) / sent.length : 0)} delta="within 24 hours" icon="mail-open-outline" />
      </KpiGrid>
      <Cols ratio={[5, 6]}>
        <Composer senders={OFFICIAL} onSent={(title) => log({ who: 'ICTC administrator', action: 'Sent an announcement', target: title, icon: 'megaphone' })} />
        <Panel
          title="Performance"
          action={
            <View style={styles.wrap}>
              <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
              {OFFICIAL.map((s) => (
                <Chip key={s} label={SENDERS[s].short} selected={filter === s} onPress={() => setFilter(s)} />
              ))}
            </View>
          }>
          <Table
            columns={[{ label: 'Notice', flex: 3 }, { label: 'Audience', flex: 2 }, { label: 'Reach', width: 70, align: 'right' }, { label: 'Opened', width: 70, align: 'right' }]}
            rows={sent.map((a) => ({
              key: a.id,
              cells: [
                <View key="n" style={{ gap: 2 }}>
                  <View style={styles.inline}>
                    {a.urgent && <Icon name="alert-circle" size={14} color="danger" />}
                    <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {a.title}
                    </Text>
                  </View>
                  <Text variant="small" color="textMuted">
                    {SENDERS[a.from].short} · {timeAgo(a.at, now)}
                  </Text>
                </View>,
                <Text key="a" variant="small" numberOfLines={2}>
                  {audienceLabel(a.audience)}
                </Text>,
                <Text key="r" variant="smallStrong">
                  {fmt(estimateReach(a.audience))}
                </Text>,
                <Text key="o" variant="smallStrong" color="success">
                  {pct(openRate(a))}
                </Text>,
              ],
            }))}
          />
        </Panel>
      </Cols>
    </BizPage>
  );
}

// ── Students ─────────────────────────────────────────────────────────────────────────────────
export function Students() {
  const t = useTheme();
  const now = useNow(60_000);
  // Sample queue in mock mode; the database's verification queue once live (hooks/use-ictc-students).
  const { cases: queue, decisions, decide, pending, sync, error } = useIctcStudents();
  const [query, setQuery] = useState('');
  // Live: the ID card being looked at (fetched as the ICTC account through a short-lived link).
  const [card, setCard] = useState<{ name: string; ref: string } | null>(null);
  const q = query.trim().toLowerCase();
  const cases = queue.filter((v) => !q || v.name.toLowerCase().includes(q) || v.matric.toLowerCase().includes(q));
  const settle = async (v: (typeof queue)[number], d: 'approved' | 'rejected') => {
    const result = await decide(v, d);
    if (!result.ok) toast(result.message, '⚠️');
    else if (d === 'approved') toast(`${v.name} is verified`, '✅');
  };

  return (
    <BizPage>
      <Band eyebrow="Students" title="Records and verification" subtitle="Students are verified automatically against the university’s records. The few that don’t match come here for a decision." />
      <Cols ratio={[2, 1]}>
        <Panel title="Verification queue" action={<Status label={`${pending} waiting`} tone={pending ? 'warning' : 'success'} />}>
          <Field label="Find a student" value={query} onChangeText={setQuery} placeholder="Name or matric number" />
          <Table
            columns={[{ label: 'Student', flex: 2 }, { label: 'Why it’s here', flex: 3 }, { label: 'Decision', width: 190, align: 'right' }]}
            empty="No student matches that search."
            rows={cases.map((v) => {
              const d = decisions[v.id];
              return {
                key: v.id,
                cells: [
                  <View key="s" style={{ gap: 2 }}>
                    <Text variant="bodyStrong">{v.name}</Text>
                    <Text variant="small" color="textMuted">
                      {v.matric} · {v.level}
                    </Text>
                    <Text variant="small" color="textFaint">
                      {v.department} · {timeAgo(v.at, now)}
                    </Text>
                    {v.idCard && <Link label="ID card" onPress={() => setCard({ name: v.name, ref: v.idCard! })} />}
                  </View>,
                  <Text key="r" variant="small">
                    {v.reason}
                  </Text>,
                  d ? (
                    <Status key="d" label={d === 'approved' ? 'Approved' : 'Rejected'} tone={d === 'approved' ? 'success' : 'danger'} />
                  ) : (
                    <View key="d" style={styles.inline}>
                      <Button title="Reject" size="sm" variant="secondary" onPress={() => settle(v, 'rejected')} />
                      <Button title="Approve" size="sm" variant="brand" onPress={() => settle(v, 'approved')} />
                    </View>
                  ),
                ],
              };
            })}
          />
          {card && (
            <PhotoViewer
              photo={card.ref}
              as="ictc"
              title={`${card.name} · student ID`}
              note="Only the ICTC and Campus Hub’s team can open this. The link expires in 5 minutes."
              onClose={() => setCard(null)}
            />
          )}
        </Panel>
        <>
          <Panel title="Records sync">
            {sync.connected ? (
              <View style={[styles.sync, { backgroundColor: sync.lastStatus === 'failed' ? t.dangerSoft : t.successSoft }]}>
                <Icon name="sync" size={18} color={sync.lastStatus === 'failed' ? 'danger' : 'success'} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{sync.lastStatus === 'failed' ? 'Last import failed' : 'Connected'}</Text>
                  <Text variant="small" color="textMuted">
                    {sync.lastStatus === 'failed' ? 'Campus Hub has been told. The previous records stay in use.' : 'Students who match the records are verified automatically.'}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={[styles.sync, { backgroundColor: t.warningSoft }]}>
                <Icon name="sync" size={18} color="warning" />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">Not connected yet</Text>
                  <Text variant="small" color="textMuted">
                    {error ?? 'Verification is manual until the records link is set up.'}
                  </Text>
                </View>
              </View>
            )}
            {[
              ['Source', 'Student records system'],
              ['Refresh', 'Nightly, read-only'],
              ['Last sync', sync.lastSyncAt ? timeAgo(sync.lastSyncAt, now) : '—'],
              ['Records matched', sync.linked !== null && sync.roster ? `${fmt(sync.linked)} of ${fmt(sync.roster)}` : '—'],
            ].map(([k, v]) => (
              <View key={k} style={[styles.kv, { borderColor: t.border }]}>
                <Text color="textMuted">{k}</Text>
                <Text variant="bodyStrong">{v}</Text>
              </View>
            ))}
          </Panel>
          <Panel title="How verification works">
            {['A student signs up with their matric number.', 'Campus Hub checks it against the records the ICTC shares.', 'A match unlocks the student app; anything else lands in this queue.'].map((s, i) => (
              <View key={s} style={styles.step}>
                <View style={[styles.num, { backgroundColor: t.primarySoft }]}>
                  <Text variant="smallStrong" color="primary">
                    {i + 1}
                  </Text>
                </View>
                <Text variant="small" style={{ flex: 1 }}>
                  {s}
                </Text>
              </View>
            ))}
          </Panel>
        </>
      </Cols>
    </BizPage>
  );
}

// ── Access ───────────────────────────────────────────────────────────────────────────────────
const REACH: { key: OfficeInvite['reach']; label: string }[] = [
  { key: 'school', label: 'Whole school' },
  { key: 'faculty', label: 'A faculty' },
  { key: 'department', label: 'A department' },
];

export function Access() {
  const t = useTheme();
  const invites = useOffice((s) => s.invites);
  const invite = useOffice((s) => s.invite);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [reach, setReach] = useState<OfficeInvite['reach']>('faculty');
  const ready = name.trim().length >= 3 && contact.trim().length >= 5;

  const accounts: { name: string; detail: string; role: string; status: 'Active' | 'Invited' }[] = [
    { name: 'ICTC administrator', detail: 'You', role: 'ICTC', status: 'Active' },
    { name: SENDERS['sug-ug'].name, detail: 'Undergraduates only', role: 'Union', status: 'Active' },
    { name: SENDERS['sug-pg'].name, detail: 'Postgraduates only', role: 'Union', status: 'Active' },
    ...invites.map((o) => ({ name: o.name, detail: `${REACH.find((r) => r.key === o.reach)?.label} · ${o.contact}`, role: 'Office', status: 'Invited' as const })),
  ];

  return (
    <BizPage>
      <Band eyebrow="Access" title="Who can do what" subtitle="Every account acts under its own verified name and sees only what its role allows. These rules live in the database, not just the app." />
      <Panel title="Permissions">
        <Table
          columns={[{ label: 'Permission', flex: 3 }, ...ROLE_NAMES.map((r) => ({ label: r, width: 90, align: 'right' as const }))]}
          rows={PERMISSIONS.map((p) => ({
            key: p.label,
            cells: [
              <Text key="l" variant="bodyStrong">
                {p.label}
              </Text>,
              ...p.roles.map((on, i) => <Icon key={i} name={on ? 'checkmark-circle' : 'remove'} size={18} color={on ? 'success' : 'textFaint'} />),
            ],
          }))}
        />
      </Panel>
      <Cols>
        <Panel title="Accounts" action={<Text color="textMuted">{accounts.length}</Text>}>
          {accounts.map((a) => (
            <View key={a.name} style={[styles.account, { borderColor: t.border }]}>
              <Octagon initials={a.name.split(' ').map((w) => w[0]).join('').slice(0, 2)} size={36} />
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{a.name}</Text>
                <Text variant="small" color="textMuted">
                  {a.detail}
                </Text>
              </View>
              <Status label={a.role} tone="neutral" />
              <Status label={a.status} tone={a.status === 'Active' ? 'success' : 'warning'} />
            </View>
          ))}
        </Panel>
        <Panel title="Invite an office">
          <Field label="Office" value={name} onChangeText={setName} placeholder="e.g. Faculty of Engineering" maxLength={80} />
          <Field label="Accountable contact" value={contact} onChangeText={setContact} placeholder="Email or phone of the person who will post" maxLength={80} />
          <View style={{ gap: 8 }}>
            <Text variant="smallStrong">Who they can reach</Text>
            <View style={styles.wrap}>
              {REACH.map((r) => (
                <Chip key={r.key} label={r.label} selected={reach === r.key} onPress={() => setReach(r.key)} />
              ))}
            </View>
          </View>
          <Button
            title="Save invite"
            icon="person-add"
            variant="brand"
            full
            disabled={!ready}
            onPress={() => {
              invite({ name: name.trim(), contact: contact.trim(), reach });
              setName('');
              setContact('');
              toast('Invite saved. It goes out once office accounts are live', '✉️');
            }}
          />
        </Panel>
      </Cols>
    </BizPage>
  );
}

// ── Integration ──────────────────────────────────────────────────────────────────────────────
export function Integration() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <BizPage>
      <Band
        eyebrow="Integration"
        title={`Connecting ${chapter.short} to Campus Hub`}
        subtitle="Five things to settle with the ICTC technical lead, each with an owner and what’s needed."
        right={
          <View style={styles.progressBox}>
            <Text variant="caption" style={{ color: chapter.colors.goldSoft }}>
              Agreed
            </Text>
            <Text variant="h2" style={{ color: '#fff' }}>
              0 / {milestones.length}
            </Text>
          </View>
        }
      />
      <Cols>
        <Panel title="Plan">
          {milestones.map((m, i) => (
            <View key={m.title} style={styles.milestone}>
              <View style={{ alignItems: 'center' }}>
                <View style={[styles.mIcon, { backgroundColor: t.primarySoft }]}>
                  <Icon name={m.icon} size={18} color="primary" />
                </View>
                {i < milestones.length - 1 && <View style={[styles.mLine, { backgroundColor: t.border }]} />}
              </View>
              <View style={{ flex: 1, gap: 6, paddingBottom: 18 }}>
                <View style={[styles.inline, { flexWrap: 'wrap' }]}>
                  <Text variant="title" style={{ flexShrink: 1 }}>
                    {m.title}
                  </Text>
                  <Status label={`Owner: ${m.owner}`} tone="violet" />
                  <Status label="To agree" tone="warning" />
                </View>
                <Text color="textMuted">{m.detail}</Text>
                <View style={[styles.need, { backgroundColor: t.surfaceAlt }]}>
                  <Icon name="arrow-forward-circle" size={16} color="violet" />
                  <Text variant="small" style={{ flex: 1 }}>
                    <Text variant="smallStrong">Needed: </Text>
                    {m.need}
                  </Text>
                </View>
              </View>
            </View>
          ))}
        </Panel>
        <>
          <Panel title="Technical summary">
            {SPEC.map((s) => (
              <View key={s.label} style={[styles.kv, { borderColor: t.border, alignItems: 'flex-start' }, !isDesktop && { flexDirection: 'column', gap: 2 }]}>
                <Text color="textMuted" style={isDesktop ? { width: 120 } : undefined}>
                  {s.label}
                </Text>
                <Text variant="bodyStrong" style={{ flex: isDesktop ? 1 : undefined, textAlign: isDesktop ? 'right' : 'left' }}>
                  {s.value}
                </Text>
              </View>
            ))}
          </Panel>
          <Panel title="Environments">
            {[
              ['Test', 'For the ICTC to try with sample records', 'Ready to set up'],
              ['Production', 'Live for students', 'After sign-off'],
            ].map(([n, d, s]) => (
              <View key={n} style={[styles.account, { borderColor: t.border }]}>
                <View style={[styles.mIcon, { backgroundColor: t.surfaceAlt }]}>
                  <Icon name={n === 'Test' ? 'flask' : 'rocket'} size={16} color="textMuted" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{n}</Text>
                  <Text variant="small" color="textMuted">
                    {d}
                  </Text>
                </View>
                <Status label={s} tone="neutral" />
              </View>
            ))}
          </Panel>
        </>
      </Cols>
    </BizPage>
  );
}

// ── Security & data ──────────────────────────────────────────────────────────────────────────
export function Security() {
  const t = useTheme();
  const now = useNow(60_000);
  const done = useOffice((s) => s.requestsDone);
  const complete = useOffice((s) => s.completeRequest);
  const open = COMPLIANCE.filter((c) => c.status === 'todo').length;

  return (
    <BizPage>
      <Band eyebrow="Security & data" title="Student data, protected" subtitle="Data protection, requests from students, and a record of every admin action." />
      <Cols>
        <>
          <Panel title="Data protection" action={<Status label={`${COMPLIANCE.length - open} of ${COMPLIANCE.length} in place`} tone={open ? 'warning' : 'success'} />}>
            <Text variant="small" color="textMuted">
              Under the Nigeria Data Protection Act 2023. To agree with Legal; this list is a guide, not legal advice.
            </Text>
            {COMPLIANCE.map((c) => (
              <View key={c.title} style={[styles.account, { borderColor: t.border }]}>
                <Icon name={c.status === 'done' ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={c.status === 'done' ? 'success' : 'textFaint'} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{c.title}</Text>
                  <Text variant="small" color="textMuted">
                    {c.detail}
                  </Text>
                </View>
              </View>
            ))}
          </Panel>
          <Panel title="Audit log">
            <ActivityList />
          </Panel>
        </>
        <>
          <Panel title="Data requests">
            <Text variant="small" color="textMuted">
              Students can ask for a copy of their data, a correction or deletion.
            </Text>
            {dataRequests.map((r) => (
              <View key={r.id} style={[styles.account, { borderColor: t.border }]}>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{r.kind}</Text>
                  <Text variant="small" color="textMuted">
                    {r.who} · {timeAgo(r.at, now)} · due in {r.dueDays} days
                  </Text>
                </View>
                {done[r.id] ? (
                  <Status label="Done" tone="success" />
                ) : (
                  <Button
                    title="Mark done"
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      complete(r.id, `${r.kind} · ${r.who}`);
                      toast('Request completed and logged', '🗂️');
                    }}
                  />
                )}
              </View>
            ))}
          </Panel>
          <Panel title="Built-in protections">
            {[
              ['eye-off', 'Phone numbers are visible only to their owner.'],
              ['megaphone', 'Notices reach only their chosen audience.'],
              ['lock-closed', 'Payments are held until delivery is confirmed.'],
              ['shield-checkmark', 'Only verified students and staff can order, chat or post.'],
            ].map(([icon, text]) => (
              <View key={text} style={styles.protect}>
                <Icon name={icon as 'eye-off'} size={18} color="trust" />
                <Text variant="small" style={{ flex: 1 }}>
                  {text}
                </Text>
              </View>
            ))}
          </Panel>
        </>
      </Cols>
    </BizPage>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  activityIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sync: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  kv: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  num: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  account: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  milestone: { flexDirection: 'row', gap: 14 },
  mIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  mLine: { width: 2, flex: 1, marginTop: 6 },
  need: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: radius.md },
  progressBox: { alignItems: 'flex-end', paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.08)' },
  protect: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
});
