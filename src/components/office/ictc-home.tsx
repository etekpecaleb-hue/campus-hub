import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnnouncementCard } from '@/components/announcements/announcement-card';
import { BizPage, KpiGrid, KpiTile, Panel } from '@/components/business/ui';
import { Composer } from '@/components/office/composer';
import { OfficeConsole, type ConsoleSection } from '@/components/office/console';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { PageHeader } from '@/components/web/page';
import { SENDERS, type Sender } from '@/data/announcements';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { useAnnouncements } from '@/store/announcements';
import { useOffice, type OfficeInvite } from '@/store/office';
import { chapter } from '@/theme/chapter';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Section = 'overview' | 'announce' | 'integration' | 'offices';

/** What the ICTC and Campus Hub agree before launch. Honest status: nothing is agreed yet. */
const STEPS: { icon: IconName; title: string; detail: string; need: string }[] = [
  {
    icon: 'id-card',
    title: 'Student records',
    detail: 'Matric number, level, programme, faculty and department, so only real students get in and notices reach the right people.',
    need: 'A daily export or an API from the student records system.',
  },
  {
    icon: 'log-in',
    title: 'University sign-in',
    detail: 'Students log in with their school account instead of a new password.',
    need: 'Single sign-on details (or the school email domain for a one-time link).',
  },
  {
    icon: 'people',
    title: 'Office accounts',
    detail: 'Who may announce: university offices, faculties, departments and the two students’ unions.',
    need: 'The list of offices and one contact for each.',
  },
  {
    icon: 'server',
    title: 'Hosting and data',
    detail: 'Where student data lives (managed cloud or the university’s own servers) and who can see it.',
    need: 'A decision on hosting, and the data-protection terms from Legal.',
  },
];

/** How the platform treats student data. These are enforced by the database (supabase/README.md). */
const PROTECTIONS: { icon: IconName; text: string }[] = [
  { icon: 'eye-off', text: 'Phone numbers are visible only to their owner — never to other students, vendors or runners.' },
  { icon: 'megaphone', text: 'Each notice reaches only its chosen programme, levels, faculties or departments.' },
  { icon: 'lock-closed', text: 'Payments are held until the student confirms delivery; refunds go straight back.' },
  { icon: 'shield-checkmark', text: 'Only verified students and staff can order, chat or post.' },
];

const SECTIONS: ConsoleSection<Section>[] = [
  { key: 'overview', label: 'Overview', icon: ['speedometer', 'speedometer-outline'] },
  { key: 'announce', label: 'Announcements', icon: ['megaphone', 'megaphone-outline'] },
  { key: 'integration', label: 'Integration', icon: ['git-network', 'git-network-outline'], badge: STEPS.length },
  { key: 'offices', label: 'Offices', icon: ['business', 'business-outline'] },
];

const isSection = (s?: string): s is Section => SECTIONS.some((x) => x.key === s);
const OFFICIAL: Sender[] = ['university', 'ictc'];

/**
 * The ICTC portal: the university's IT centre announces to students for the university, follows
 * the integration with Campus Hub, and decides which offices may announce.
 */
export function IctcHome() {
  const params = useLocalSearchParams<{ s?: string }>();
  const [section, setSection] = useState<Section>(isSection(params.s) ? params.s : 'overview');
  useOnChange(params.s, (s) => {
    if (isSection(s)) setSection(s);
  });
  const go = (s: Section) => {
    setSection(s);
    router.setParams({ s });
  };

  return (
    <OfficeConsole
      portal="ictc"
      office="ICTC portal"
      sections={SECTIONS}
      section={section}
      go={go}
      person={{ name: 'ICTC administrator', role: `ICT Centre · ${chapter.short}`, initials: 'IC' }}>
      {section === 'overview' && <Overview go={go} />}
      {section === 'announce' && <Announce />}
      {section === 'integration' && <Integration />}
      {section === 'offices' && <Offices />}
    </OfficeConsole>
  );
}

function Overview({ go }: { go: (s: Section) => void }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const items = useAnnouncements((s) => s.items);
  const invites = useOffice((s) => s.invites);
  const sent = items.filter((a) => OFFICIAL.includes(a.from));
  const urgent = sent.filter((a) => a.urgent).length;

  return (
    <BizPage>
      {isDesktop && (
        <PageHeader
          eyebrow={chapter.name}
          title="ICT Centre"
          subtitle={`Announce to students for the university, and manage how ${chapter.short} connects to Campus Hub.`}
          right={<Button title="New announcement" icon="megaphone" variant="brand" onPress={() => go('announce')} />}
        />
      )}
      {!isDesktop && <Button title="New announcement" icon="megaphone" variant="brand" full onPress={() => go('announce')} />}

      <KpiGrid>
        <KpiTile label="Notices sent" value={String(sent.length)} delta="university and ICTC" icon="megaphone-outline" />
        <KpiTile label="Marked important" value={String(urgent)} delta="pinned for students" icon="alert-circle-outline" />
        <KpiTile label="Offices that announce" value={String(4 + invites.length)} delta={invites.length ? `${invites.length} invited` : 'University, ICTC, 2 unions'} icon="business-outline" />
        <KpiTile label="Integration" value={`0 of ${STEPS.length}`} delta="steps agreed so far" icon="git-network-outline" good={false} />
      </KpiGrid>

      <View style={isDesktop ? styles.cols : styles.stack}>
        <Panel title="Recent notices" action={<Link label="All" onPress={() => go('announce')} />} style={isDesktop ? { flex: 3 } : undefined}>
          <View style={{ gap: 10 }}>
            {sent.slice(0, 3).map((a) => (
              <AnnouncementCard key={a.id} item={a} />
            ))}
          </View>
        </Panel>
        <Panel title="Integration" action={<Link label="Open" onPress={() => go('integration')} />} style={isDesktop ? { flex: 2 } : undefined}>
          <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
            <View style={[styles.trackFill, { width: '6%', backgroundColor: chapter.colors.gold }]} />
          </View>
          <Text variant="small" color="textMuted">
            Nothing is agreed yet. These are the four things to settle with the ICTC technical lead.
          </Text>
          {STEPS.map((s, i) => (
            <View key={s.title} style={styles.miniStep}>
              <View style={[styles.num, { borderColor: t.border }]}>
                <Text variant="smallStrong" color="textMuted">
                  {i + 1}
                </Text>
              </View>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {s.title}
              </Text>
              <Badge label="To agree" tone="warning" />
            </View>
          ))}
        </Panel>
      </View>
    </BizPage>
  );
}

function Announce() {
  const { isDesktop } = useLayout();
  const items = useAnnouncements((s) => s.items);
  const [filter, setFilter] = useState<'all' | Sender>('all');
  const sent = items.filter((a) => OFFICIAL.includes(a.from) && (filter === 'all' || a.from === filter));

  const list = (
    <Panel title="Sent" action={<Text color="textMuted">{sent.length}</Text>}>
      <View style={styles.wrap}>
        <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
        {OFFICIAL.map((s) => (
          <Chip key={s} label={SENDERS[s].short} icon={SENDERS[s].icon} selected={filter === s} onPress={() => setFilter(s)} />
        ))}
      </View>
      <View style={{ gap: 10 }}>
        {sent.map((a) => (
          <AnnouncementCard key={a.id} item={a} />
        ))}
        {!sent.length && <Text color="textMuted">Nothing sent yet.</Text>}
      </View>
    </Panel>
  );

  return (
    <BizPage>
      {isDesktop && <PageHeader eyebrow="Announcements" title="Reach the right students" subtitle="Write once; choose the programme, levels, faculties or departments. Students see it on their home screen and in notifications." />}
      <View style={isDesktop ? styles.cols : styles.stack}>
        <View style={isDesktop ? { flex: 5 } : undefined}>
          <Composer senders={OFFICIAL} />
        </View>
        <View style={isDesktop ? { flex: 4 } : undefined}>{list}</View>
      </View>
    </BizPage>
  );
}

function Integration() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <BizPage>
      {isDesktop && <PageHeader eyebrow="Integration" title={`Connecting ${chapter.short} to Campus Hub`} subtitle="Four decisions to make with the ICTC technical lead before launch. Each one lists what Campus Hub needs from the university." />}
      <View style={isDesktop ? styles.cols : styles.stack}>
        <View style={[{ gap: 12 }, isDesktop && { flex: 3 }]}>
          {STEPS.map((s, i) => (
            <View key={s.title} style={[styles.step, { backgroundColor: t.surface, borderColor: t.border }]}>
              <View style={[styles.stepIcon, { backgroundColor: t.primarySoft }]}>
                <Icon name={s.icon} size={20} color="primary" />
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <View style={styles.inline}>
                  <Text variant="caption" color="textFaint">
                    Step {i + 1}
                  </Text>
                  <Badge label="To agree" tone="warning" />
                </View>
                <Text variant="title">{s.title}</Text>
                <Text color="textMuted">{s.detail}</Text>
                <View style={[styles.need, { backgroundColor: t.surfaceAlt }]}>
                  <Icon name="arrow-forward-circle" size={16} color="violet" />
                  <Text variant="small" style={{ flex: 1 }}>
                    <Text variant="smallStrong">Needed from the ICTC: </Text>
                    {s.need}
                  </Text>
                </View>
              </View>
            </View>
          ))}
        </View>
        <View style={isDesktop ? { flex: 2 } : undefined}>
          <Panel title="How student data is protected">
            {PROTECTIONS.map((p) => (
              <View key={p.text} style={styles.protect}>
                <Icon name={p.icon} size={18} color="trust" />
                <Text variant="small" style={{ flex: 1 }}>
                  {p.text}
                </Text>
              </View>
            ))}
            <Text variant="small" color="textFaint">
              These rules are built into the database itself, not just the app, so they hold whoever builds on it.
            </Text>
          </Panel>
        </View>
      </View>
    </BizPage>
  );
}

const REACH: { key: OfficeInvite['reach']; label: string }[] = [
  { key: 'school', label: 'Whole school' },
  { key: 'faculty', label: 'A faculty' },
  { key: 'department', label: 'A department' },
];

function Offices() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const invites = useOffice((s) => s.invites);
  const invite = useOffice((s) => s.invite);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [reach, setReach] = useState<OfficeInvite['reach']>('faculty');
  const ready = name.trim().length >= 3 && contact.trim().length >= 5;

  const active: { sender: Sender; note: string }[] = [
    { sender: 'university', note: 'Sent from this portal' },
    { sender: 'ictc', note: 'Sent from this portal' },
    { sender: 'sug-ug', note: 'Undergraduates only' },
    { sender: 'sug-pg', note: 'Postgraduates only' },
  ];

  return (
    <BizPage>
      {isDesktop && <PageHeader eyebrow="Offices" title="Who can announce" subtitle="Every office announces under its own verified name, and only to the students it is responsible for." />}
      <View style={isDesktop ? styles.cols : styles.stack}>
        <Panel title="Active" style={isDesktop ? { flex: 3 } : undefined}>
          {active.map(({ sender, note }) => (
            <View key={sender} style={[styles.office, { borderColor: t.border }]}>
              <View style={[styles.stepIcon, { backgroundColor: sender.startsWith('sug') ? t.violetSoft : t.primarySoft }]}>
                <Icon name={SENDERS[sender].icon} size={18} color={sender.startsWith('sug') ? 'violet' : 'primary'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{SENDERS[sender].name}</Text>
                <Text variant="small" color="textMuted">
                  {note}
                </Text>
              </View>
              <Badge label="Can announce" tone="success" />
            </View>
          ))}
          {invites.map((o) => (
            <View key={o.id} style={[styles.office, { borderColor: t.border }]}>
              <View style={[styles.stepIcon, { backgroundColor: t.surfaceAlt }]}>
                <Icon name="mail-outline" size={18} color="textMuted" />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{o.name}</Text>
                <Text variant="small" color="textMuted">
                  {REACH.find((r) => r.key === o.reach)?.label} · {o.contact}
                </Text>
              </View>
              <Badge label="Invited" tone="warning" />
            </View>
          ))}
        </Panel>
        <Panel title="Invite an office" style={isDesktop ? { flex: 2 } : undefined}>
          <Field label="Office" value={name} onChangeText={setName} placeholder="e.g. Faculty of Engineering" maxLength={80} />
          <Field label="Contact (email or phone)" value={contact} onChangeText={setContact} placeholder="The person who will post" maxLength={80} />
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
      </View>
    </BizPage>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} accessibilityRole="link">
      <Text variant="smallStrong" color="primary">
        {label} →
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: 'row', gap: 18, alignItems: 'flex-start' },
  stack: { gap: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: 4 },
  miniStep: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  num: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: 14, padding: 16, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  stepIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  need: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: radius.md, marginTop: 2 },
  protect: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  office: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
