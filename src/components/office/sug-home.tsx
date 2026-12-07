import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnnouncementCard } from '@/components/announcements/announcement-card';
import { BizPage, KpiGrid, KpiTile, Panel } from '@/components/business/ui';
import { Composer } from '@/components/office/composer';
import { OfficeConsole, type ConsoleSection } from '@/components/office/console';
import { OrganiserEvents } from '@/components/organise/organiser-events';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Segmented } from '@/components/ui/segmented';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { PageHeader } from '@/components/web/page';
import { SENDERS } from '@/data/announcements';
import { events, fromPrice, type CampusEvent } from '@/data/events';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { isLive } from '@/lib/backend';
import { naira } from '@/lib/format';
import { useAnnouncements } from '@/store/announcements';
import { useOffice } from '@/store/office';
import { chapter } from '@/theme/chapter';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Section = 'overview' | 'announce' | 'events';
type Union = 'sug-ug' | 'sug-pg';

const isSection = (s?: string): s is Section => s === 'overview' || s === 'announce' || s === 'events';

/**
 * The students' union portal, for the undergraduate SUG and the postgraduate SUG. Each union only
 * reaches its own students (the composer locks the programme), and runs its events and tickets.
 * The switch at the top stands in for logging in as the other union.
 */
export function SugHome() {
  const params = useLocalSearchParams<{ s?: string }>();
  const [section, setSection] = useState<Section>(isSection(params.s) ? params.s : 'overview');
  const [union, setUnion] = useState<Union>('sug-ug');
  useOnChange(params.s, (s) => {
    if (isSection(s)) setSection(s);
  });
  const go = (s: Section) => {
    setSection(s);
    router.setParams({ s });
  };
  const drafts = useOffice((s) => s.drafts).filter((d) => d.union === union).length;

  const sections: ConsoleSection<Section>[] = [
    { key: 'overview', label: 'Overview', icon: ['speedometer', 'speedometer-outline'] },
    { key: 'announce', label: 'Announcements', icon: ['megaphone', 'megaphone-outline'] },
    { key: 'events', label: 'Events', icon: ['calendar', 'calendar-outline'], badge: drafts || undefined },
  ];

  return (
    <OfficeConsole
      portal="sug"
      office="SUG portal"
      sections={sections}
      section={section}
      go={go}
      person={{ name: union === 'sug-ug' ? 'Undergraduate SUG' : 'Postgraduate SUG', role: `Students’ Union · ${chapter.short}`, initials: union === 'sug-ug' ? 'UG' : 'PG' }}
      topRight={
        <View style={{ width: 300, maxWidth: '100%' }}>
          <Segmented
            options={[
              { key: 'sug-ug', label: 'Undergraduate' },
              { key: 'sug-pg', label: 'Postgraduate' },
            ]}
            value={union}
            onChange={setUnion}
          />
        </View>
      }>
      {section === 'overview' && <Overview union={union} go={go} />}
      {section === 'announce' && <Announce union={union} />}
      {section === 'events' && (isLive ? <LiveEvents union={union} /> : <Events union={union} />)}
    </OfficeConsole>
  );
}

const programmeOf = (u: Union) => (u === 'sug-ug' ? 'undergraduate' : 'postgraduate');

function Overview({ union, go }: { union: Union; go: (s: Section) => void }) {
  const { isDesktop } = useLayout();
  const items = useAnnouncements((s) => s.items);
  const drafts = useOffice((s) => s.drafts).filter((d) => d.union === union);
  const sent = items.filter((a) => a.from === union);
  const going = events.reduce((n, e) => n + e.going, 0);

  return (
    <BizPage>
      {isDesktop && (
        <PageHeader
          eyebrow={chapter.name}
          title={SENDERS[union].name}
          subtitle={`Reach ${programmeOf(union)} students directly: notices, elections, events and welfare updates.`}
          right={<Button title="New announcement" icon="megaphone" variant="brand" onPress={() => go('announce')} />}
        />
      )}
      {!isDesktop && <Button title="New announcement" icon="megaphone" variant="brand" full onPress={() => go('announce')} />}

      <KpiGrid>
        <KpiTile label="Notices sent" value={String(sent.length)} delta={`to ${programmeOf(union)}s`} icon="megaphone-outline" />
        <KpiTile label="Campus events on sale" value={String(events.length)} delta="tickets in Campus Hub" icon="calendar-outline" />
        <KpiTile label="People going" value={going.toLocaleString('en-NG')} delta="across those events" icon="people-outline" />
        <KpiTile label="Your event drafts" value={String(drafts.length)} delta={drafts.length ? 'waiting for the team' : 'none yet'} icon="create-outline" />
      </KpiGrid>

      <View style={isDesktop ? styles.cols : styles.stack}>
        <Panel title="Recent notices" action={<Link label="All" onPress={() => go('announce')} />} style={isDesktop ? { flex: 3 } : undefined}>
          <View style={{ gap: 10 }}>
            {sent.slice(0, 3).map((a) => (
              <AnnouncementCard key={a.id} item={a} />
            ))}
            {!sent.length && <Text color="textMuted">Nothing sent yet. Your first notice reaches every {programmeOf(union)} student.</Text>}
          </View>
        </Panel>
        <Panel title="Ticket sales" action={<Link label="Events" onPress={() => go('events')} />} style={isDesktop ? { flex: 2 } : undefined}>
          {events.slice(0, 4).map((e) => (
            <EventRow key={e.id} e={e} compact />
          ))}
        </Panel>
      </View>
    </BizPage>
  );
}

function Announce({ union }: { union: Union }) {
  const { isDesktop } = useLayout();
  const items = useAnnouncements((s) => s.items);
  const sent = items.filter((a) => a.from === union);
  return (
    <BizPage>
      {isDesktop && <PageHeader eyebrow="Announcements" title={`Write to ${programmeOf(union)}s`} subtitle="Only students in your union receive these. Pick everyone, or narrow it to levels, faculties or departments." />}
      <View style={isDesktop ? styles.cols : styles.stack}>
        <View style={isDesktop ? { flex: 5 } : undefined}>
          <Composer key={union} senders={[union]} programme={programmeOf(union)} />
        </View>
        <Panel title="Sent" action={<Text color="textMuted">{sent.length}</Text>} style={isDesktop ? { flex: 4 } : undefined}>
          <View style={{ gap: 10 }}>
            {sent.map((a) => (
              <AnnouncementCard key={a.id} item={a} />
            ))}
            {!sent.length && <Text color="textMuted">Nothing sent yet.</Text>}
          </View>
        </Panel>
      </View>
    </BizPage>
  );
}

function Events({ union }: { union: Union }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const drafts = useOffice((s) => s.drafts).filter((d) => d.union === union);
  const draftEvent = useOffice((s) => s.draftEvent);
  const removeDraft = useOffice((s) => s.removeDraft);
  const [title, setTitle] = useState('');
  const [venue, setVenue] = useState('');
  const [when, setWhen] = useState('');
  const [capacity, setCapacity] = useState('');
  const [price, setPrice] = useState('');
  const cap = Number(capacity.replace(/\D/g, ''));
  const cost = Number(price.replace(/\D/g, '') || '0');
  const ready = title.trim().length >= 4 && venue.trim().length >= 3 && when.trim().length >= 3 && cap > 0;

  return (
    <BizPage>
      {isDesktop && <PageHeader eyebrow="Events" title="Events and tickets" subtitle="Students buy tickets in Campus Hub and get a QR code for the door. New events are checked by the Campus Hub team before they go on sale." />}
      <View style={isDesktop ? styles.cols : styles.stack}>
        <View style={[{ gap: 18 }, isDesktop && { flex: 3 }]}>
          <Panel title="On sale now">
            {events.map((e) => (
              <EventRow key={e.id} e={e} />
            ))}
          </Panel>
          {drafts.length > 0 && (
            <Panel title="Your drafts">
              {drafts.map((d) => (
                <View key={d.id} style={[styles.draft, { borderColor: t.border }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong">{d.title}</Text>
                    <Text variant="small" color="textMuted">
                      {d.when} · {d.venue} · {d.capacity.toLocaleString('en-NG')} seats · {d.price ? naira(d.price) : 'Free'}
                    </Text>
                  </View>
                  <Badge label="Waiting for the team" tone="warning" />
                  <Tap onPress={() => removeDraft(d.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Delete draft ${d.title}`}>
                    <Icon name="trash-outline" size={18} color="textFaint" />
                  </Tap>
                </View>
              ))}
            </Panel>
          )}
        </View>
        <Panel title="Draft an event" style={isDesktop ? { flex: 2 } : undefined}>
          <Field label="Name" value={title} onChangeText={setTitle} placeholder="e.g. Freshers’ Night" maxLength={70} />
          <Field label="Venue" value={venue} onChangeText={setVenue} placeholder="e.g. Convocation Arena" maxLength={60} />
          <Field label="Date and time" value={when} onChangeText={setWhen} placeholder="e.g. Fri 12 Dec · 6:00 PM" maxLength={40} />
          <View style={styles.pair}>
            <View style={{ flex: 1 }}>
              <Field label="Seats" value={capacity} onChangeText={setCapacity} placeholder="500" keyboardType="number-pad" maxLength={6} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Ticket (₦)" value={price} onChangeText={setPrice} placeholder="0 = free" keyboardType="number-pad" maxLength={7} />
            </View>
          </View>
          <Button
            title="Save draft"
            icon="checkmark-circle"
            variant="brand"
            full
            disabled={!ready}
            onPress={() => {
              draftEvent({ union, title: title.trim(), venue: venue.trim(), when: when.trim(), capacity: cap, price: cost });
              setTitle('');
              setVenue('');
              setWhen('');
              setCapacity('');
              setPrice('');
              toast('Draft saved. The Campus Hub team checks it before tickets go on sale', '🎟️');
            }}
          />
        </Panel>
      </View>
    </BizPage>
  );
}

/** Live mode: the union's own events from the database (drafts, sales, the door) and a new-event button. */
function LiveEvents({ union }: { union: Union }) {
  const { isDesktop } = useLayout();
  return (
    <BizPage>
      {isDesktop && (
        <PageHeader
          eyebrow="Events"
          title="Events and tickets"
          subtitle="Create an event as a draft, publish it to sell tickets, and check people in at the door with any phone, even with no signal."
        />
      )}
      <OrganiserEvents key={union} portal="sug" host={union} only={(e) => e.host_kind === union || e.host_kind === null || !e.can_manage} />
    </BizPage>
  );
}

function EventRow({ e, compact }: { e: CampusEvent; compact?: boolean }) {
  const t = useTheme();
  const pct = Math.min(100, Math.round((e.going / e.capacity) * 100));
  const price = fromPrice(e);
  return (
    <Tap scaleTo={0.99} onPress={() => router.push({ pathname: '/event/[id]', params: { id: e.id } })} accessibilityRole="link" style={[styles.event, { borderColor: t.border }]}>
      {!compact && <Photo id={e.photo} requestWidth={64} requestHeight={64} width={52} height={52} radius={12} />}
      <View style={{ flex: 1, gap: 6 }}>
        <View style={styles.inline}>
          <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {e.title}
          </Text>
          <Text variant="smallStrong" color="textMuted">
            {price ? `from ${naira(price)}` : 'Free'}
          </Text>
        </View>
        <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
          <View style={[styles.trackFill, { width: `${pct}%`, backgroundColor: pct >= 80 ? chapter.colors.gold : t.primary }]} />
        </View>
        <Text variant="small" color="textMuted">
          {e.going.toLocaleString('en-NG')} of {e.capacity.toLocaleString('en-NG')} going · {pct}%
        </Text>
      </View>
    </Tap>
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
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pair: { flexDirection: 'row', gap: 12 },
  event: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: 3 },
  draft: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm },
});
