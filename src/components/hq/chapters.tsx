import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { STATUS_TONE } from '@/components/hq/overview';
import { CampusTag, ConfirmSheet, fmt, HqBand, Kv, money } from '@/components/hq/ui';
import { Status } from '@/components/office/ictc/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Segmented } from '@/components/ui/segmented';
import { Sheet, SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Grid } from '@/components/web/grid';
import { FEATURES } from '@/data/features';
import { chapterColors, emptyMetrics, isHex, metrics, STATUS_LABEL, type ChapterStatus, type HqChapter } from '@/data/hq';
import { useNow } from '@/hooks/use-now';
import { timeAgo } from '@/lib/format';
import { useHq } from '@/store/hq';
import { usePlatform } from '@/store/platform';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Pending = { chapter: HqChapter; to: ChapterStatus };

/** What each move means, said to whoever makes it. */
const MOVE: Record<ChapterStatus, { label: string; body: string; consequences: string[] }> = {
  pilot: {
    label: 'Start the pilot',
    body: 'The campus opens to the students and stores in the pilot. Features follow their flags.',
    consequences: ['Students who sign up with this school can use Campus Hub', 'Payouts start for its vendors and runners'],
  },
  live: {
    label: 'Go live',
    body: 'The campus opens to every verified student at the school.',
    consequences: ['It appears on the website and in sign-up', 'Support and payouts run on the normal schedule'],
  },
  paused: {
    label: 'Pause the campus',
    body: 'New orders, sign-ups and payments stop on this campus until HQ resumes it. Orders already paid finish normally and refunds still go out.',
    consequences: ['Students see a notice with your reason', 'Runners stop getting new jobs', 'Vendors can’t take new orders'],
  },
  draft: { label: 'Back to draft', body: 'The campus closes and goes back to setup.', consequences: [] },
};

export function Chapters() {
  const chapters = useHq((s) => s.chapters);
  const setStatus = useHq((s) => s.setChapterStatus);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const counts = (s: ChapterStatus) => chapters.filter((c) => c.status === s).length;
  const resuming = pending?.chapter.status === 'paused' && pending.to !== 'paused';

  return (
    <BizPage>
      <HqBand
        eyebrow="Chapters"
        title="Every university on Campus Hub"
        subtitle="A chapter is a school’s own colours and crest beside CaChi’s mark. Same shape as theme/chapter.ts; another campus is a new entry."
        right={<Button title="Add a chapter" icon="add" variant="brand" onPress={() => setAdding(true)} />}>
        <View style={styles.pipeline}>
          {(['draft', 'pilot', 'live', 'paused'] as ChapterStatus[]).map((s, i) => (
            <View key={s} style={styles.inline}>
              {i > 0 && i < 3 && <Icon name="arrow-forward" size={14} tint="rgba(255,255,255,0.4)" />}
              {i === 3 && <View style={styles.sep} />}
              <View style={styles.stage}>
                <Text variant="smallStrong" style={{ color: '#fff' }}>
                  {STATUS_LABEL[s]}
                </Text>
                <Text variant="smallStrong" style={{ color: '#9DBDFF' }}>
                  {counts(s)}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </HqBand>

      <Grid minItemWidth={300} gap={18}>
        {chapters.map((c) => (
          <ChapterCard key={c.id} chapter={c} onMove={(to) => setPending({ chapter: c, to })} />
        ))}
      </Grid>

      <Panel title="How a chapter goes live">
        {[
          ['Draft', 'HQ adds the school: name, colours, crest. Every feature starts off.'],
          ['Pilot', 'The ICTC connects records; a few hostels and stores try it with HQ watching.'],
          ['Live', 'Open to every verified student. The school’s ICTC and union portals switch on.'],
          ['Paused', 'For emergencies only (a payment outage, a school directive). Students are told why.'],
        ].map(([k, v], i) => (
          <Kv key={k} k={k} v={<Text variant="small" style={{ flex: 1, textAlign: 'right' }}>{v}</Text>} last={i === 3} />
        ))}
      </Panel>

      {adding && <AddChapterSheet onClose={() => setAdding(false)} />}
      {pending && (
        <ConfirmSheet
          title={resuming ? `Resume ${pending.chapter.short}?` : `${MOVE[pending.to].label}: ${pending.chapter.short}`}
          body={resuming ? `The campus goes back to ${STATUS_LABEL[pending.to].toLowerCase()}: orders, sign-ups and payments open again, and the pause notice disappears.` : MOVE[pending.to].body}
          consequences={resuming ? [] : MOVE[pending.to].consequences}
          confirmLabel={resuming ? 'Resume' : MOVE[pending.to].label}
          danger={pending.to === 'paused' || pending.to === 'draft'}
          needReason={pending.to === 'paused' || pending.to === 'draft'}
          reasonLabel={pending.to === 'paused' ? 'Reason (students see this)' : undefined}
          reasonPlaceholder={pending.to === 'paused' ? 'e.g. Payment outage while our provider recovers' : undefined}
          typeToConfirm={pending.to === 'paused' && pending.chapter.status === 'live' ? pending.chapter.short : undefined}
          onConfirm={(reason) => {
            setStatus(pending.chapter.id, pending.to, reason);
            toast(resuming ? `${pending.chapter.short} is running again` : `${pending.chapter.short} is ${STATUS_LABEL[pending.to].toLowerCase()} now`, pending.to === 'paused' ? '⏸️' : '✅');
          }}
          onClose={() => setPending(null)}
        />
      )}
    </BizPage>
  );
}

function ChapterCard({ chapter: c, onMove }: { chapter: HqChapter; onMove: (to: ChapterStatus) => void }) {
  const t = useTheme();
  const now = useNow(60_000);
  const flags = usePlatform((s) => s.flags[c.id]);
  const m = metrics[c.id] ?? emptyMetrics;
  const on = FEATURES.filter((f) => flags?.[f.key]?.enabled).length;
  const swatches = [c.colors.green, c.colors.purple, c.colors.navy, c.colors.gold];

  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: c.status === 'paused' ? t.danger : t.border }]}>
      {/* The school's own colours, as the chapter will wear them. */}
      <View style={styles.strip}>
        <LinearGradient colors={[c.colors.navy, c.colors.purple, c.colors.green]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={[styles.stripEdge, { backgroundColor: c.colors.gold }]} />
        <View style={styles.crestTile}>
          {c.crest ? (
            <Image source={c.crest} style={{ width: 40, height: 40 }} contentFit="contain" />
          ) : (
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.display, fontSize: c.short.length > 4 ? 11 : 15, color: c.colors.navy, paddingHorizontal: 4 }}>
              {c.short}
            </Text>
          )}
        </View>
      </View>
      <View style={{ padding: 16, gap: 10 }}>
        <View style={styles.inline}>
          <Status label={STATUS_LABEL[c.status]} tone={STATUS_TONE[c.status]} />
          {c.sample && <Badge label="Sample pipeline" tone="neutral" />}
          <View style={{ flex: 1 }} />
          <CampusTag id={c.id} />
        </View>
        <View>
          <Text variant="title">{c.name}</Text>
          <Text variant="small" color="textMuted">
            {c.short} chapter · {c.city}
          </Text>
        </View>
        {c.status === 'paused' && !!c.pauseReason && (
          <View style={[styles.note, { backgroundColor: t.dangerSoft }]}>
            <Icon name="pause-circle" size={16} color="danger" />
            <Text variant="small" style={{ flex: 1 }}>
              <Text variant="smallStrong" color="danger">
                Paused:{' '}
              </Text>
              {c.pauseReason}
            </Text>
          </View>
        )}
        <View style={styles.inline}>
          {swatches.map((hex, i) => (
            <View key={i} style={[styles.swatch, { backgroundColor: hex, borderColor: t.border }]} />
          ))}
          <Text variant="small" color="textFaint" style={{ flex: 1 }}>
            {c.crest ? 'Official crest bundled' : 'Crest not received yet'}
          </Text>
        </View>
        <View>
          <Kv k="Students" v={fmt(m.students)} />
          <Kv k="Orders, 7 days" v={fmt(m.orders7d)} />
          <Kv k="Revenue, 7 days" v={money(m.revenue7d)} />
          <Kv k="Features on" v={`${on} of ${FEATURES.length}`} />
          <Kv k="Added" v={timeAgo(c.createdAt, now)} last />
        </View>
        <View style={styles.actions}>
          {c.status === 'draft' && <Button title="Start pilot" icon="rocket-outline" size="sm" variant="primary" onPress={() => onMove('pilot')} />}
          {c.status === 'pilot' && <Button title="Go live" icon="radio-outline" size="sm" variant="primary" onPress={() => onMove('live')} />}
          {c.status === 'paused' && <Button title={`Resume (${STATUS_LABEL[c.resumeTo ?? 'live'].toLowerCase()})`} icon="play" size="sm" variant="primary" onPress={() => onMove(c.resumeTo ?? 'live')} />}
          {(c.status === 'live' || c.status === 'pilot') && <Button title="Pause" icon="pause" size="sm" variant="secondary" onPress={() => onMove('paused')} />}
          {c.status === 'pilot' && <Button title="Back to draft" size="sm" variant="ghost" onPress={() => onMove('draft')} />}
        </View>
      </View>
    </View>
  );
}

function AddChapterSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const chapters = useHq((s) => s.chapters);
  const add = useHq((s) => s.addChapter);
  const [name, setName] = useState('');
  const [short, setShort] = useState('');
  const [city, setCity] = useState('');
  const [domain, setDomain] = useState('');
  const [status, setStatus] = useState<'draft' | 'pilot'>('draft');
  const [primary, setPrimary] = useState('#1F6FB2');
  const [secondary, setSecondary] = useState('#7A1F2B');
  const [navy, setNavy] = useState('#14213D');
  const [accent, setAccent] = useState('#D4A017');

  const id = short.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const taken = chapters.some((c) => c.id === id);
  const hexes = [primary, secondary, navy, accent];
  const badHex = hexes.some((h) => !isHex(h));
  const ready = name.trim().length >= 6 && id.length >= 2 && !taken && city.trim().length >= 2 && !badHex;

  const save = () => {
    if (!ready) return;
    add({ id, name: name.trim(), short: short.trim().toUpperCase(), city: city.trim(), emailDomain: domain.trim() || undefined, status, colors: chapterColors(primary.trim(), secondary.trim(), navy.trim(), accent.trim()) });
    toast(`${short.trim().toUpperCase()} added as a ${status} chapter — every feature starts off`, '🏫');
    onClose();
  };

  return (
    <Sheet title="Add a chapter" onClose={onClose} footer={<Button title="Add chapter" icon="add" variant="primary" full disabled={!ready} onPress={save} />}>
      <SheetSection title="The university">
        <Field label="Full name" value={name} onChangeText={setName} placeholder="e.g. Federal University Otuoke" maxLength={80} />
        <Field label="Short name" value={short} onChangeText={setShort} placeholder="e.g. FUO" maxLength={10} error={taken ? 'There’s already a chapter with that short name' : undefined} hint={id ? `Chapter id: ${id}` : undefined} />
        <Field label="City" value={city} onChangeText={setCity} placeholder="e.g. Otuoke, Bayelsa" maxLength={60} />
        <Field label="School email domain (optional)" value={domain} onChangeText={setDomain} placeholder="e.g. fuotuoke.edu.ng" maxLength={60} />
      </SheetSection>
      <SheetSection title="Starts as">
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { key: 'draft', label: 'Draft', sub: 'Setting up' },
            { key: 'pilot', label: 'Pilot', sub: 'A few hostels' },
          ]}
        />
      </SheetSection>
      <SheetSection title="The school’s colours">
        <Text variant="small" color="textMuted">
          From the school’s brand kit or crest. The app builds the lighter and darker shades.
        </Text>
        <View style={styles.colorGrid}>
          {(
            [
              ['Main (buttons)', primary, setPrimary],
              ['Secondary', secondary, setSecondary],
              ['Dark panels', navy, setNavy],
              ['Accent (edges)', accent, setAccent],
            ] as const
          ).map(([label, value, setter]) => (
            <View key={label} style={{ flexBasis: '46%', flexGrow: 1 }}>
              <Field label={label} value={value} onChangeText={setter} maxLength={7} error={isHex(value) ? undefined : 'Use #RRGGBB'} prefix={<View style={[styles.swatch, { backgroundColor: isHex(value) ? value : t.surfaceAlt, borderColor: t.border }]} />} />
            </View>
          ))}
        </View>
        {!badHex && (
          <View style={[styles.preview, { borderColor: t.border }]}>
            <LinearGradient colors={[navy, secondary, primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <View style={[styles.stripEdge, { backgroundColor: accent }]} />
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: '#fff' }}>campus hub</Text>
            <Text variant="smallStrong" style={{ color: '#fff' }}>
              {short.trim().toUpperCase() || 'NEW'} Chapter
            </Text>
          </View>
        )}
      </SheetSection>
      <SheetSection title="Crest">
        <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
          <Icon name="image-outline" size={16} color="trust" />
          <Text variant="small" style={{ flex: 1 }}>
            The school sends its official crest file. It’s bundled with the chapter entry in the app, never redrawn or recoloured.
          </Text>
        </View>
      </SheetSection>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  pipeline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  stage: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  sep: { width: 1, height: 20, backgroundColor: 'rgba(255,255,255,0.2)', marginHorizontal: 6 },
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  strip: { height: 74, justifyContent: 'flex-end', padding: 14 },
  stripEdge: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4 },
  crestTile: { position: 'absolute', left: 14, bottom: -0, width: 52, height: 52, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', top: 11 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.md },
  swatch: { width: 20, height: 20, borderRadius: 6, borderWidth: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  colorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  preview: { height: 86, borderRadius: radius.lg, overflow: 'hidden', padding: 14, justifyContent: 'flex-end', borderWidth: StyleSheet.hairlineWidth },
});
