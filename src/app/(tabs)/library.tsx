import * as DocumentPicker from 'expo-document-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { BookCover } from '@/components/library/book-cover';
import { BookTile } from '@/components/library/book-tile';
import { DownloadsSheet } from '@/components/library/downloads-sheet';
import { UploadSheet } from '@/components/library/upload-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { CampusCamera } from '@/components/camera/campus-camera';
import { ProfileButton } from '@/components/profile-button';
import { CircleButton, Screen } from '@/components/ui/layout';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { Page } from '@/components/web/page';
import { DOC_TYPES, myCourses, upcomingExams, type DocType, type LibraryDoc } from '@/data/library';
import { useLayout } from '@/hooks/use-layout';
import { useLibrarySearch, useLibrarySync, useShelf } from '@/hooks/use-library';
import { isLive } from '@/lib/backend/config';
import { compact } from '@/lib/format';
import { isLiveDoc, type DocStatus } from '@/lib/library';
import { fromDocument, media, type LocalFile } from '@/lib/media';
import { useLibrary } from '@/store/library';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function LibraryScreen() {
  const t = useTheme();
  const { isDesktop, bottomSpace } = useLayout();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<DocType | 'All'>('All');
  const [course, setCourse] = useState<string | null>(null);
  const progress = useLibrary((s) => s.progress);
  const downloaded = useLibrary((s) => s.downloaded);
  const liveCourses = useLibrary((s) => s.courses);
  const ready = useLibrary((s) => s.ready);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const filtering = !!query.trim() || type !== 'All' || !!course;
  useLibrarySync();
  // Mock: the prototype's samples. Live: approved documents on your campus (hooks/use-library).
  const docs = useShelf();
  const { results, searching, failed } = useLibrarySearch({ query, type, course });

  const mineCodes = new Set(myCourses.map((c) => c.code));
  // Live data has no class lists yet, so the shelf shows the newest approved files instead.
  const forYou = isLive ? newest(docs) : docs.filter((d) => mineCodes.has(d.course));
  const reading = docs.filter((d) => (progress[d.id] ?? 0) > 0).sort((a, b) => (progress[b.id] ?? 0) - (progress[a.id] ?? 0));
  const popular = (isLive ? docs.filter((d) => d.downloads > 0) : [...docs]).sort((a, b) => b.downloads - a.downloads).slice(0, 5);
  const offline = docs.filter((d) => downloaded[d.id]);
  const coverW = isDesktop ? 150 : 128;
  const courseTiles = isLive
    ? liveCourses.map((c) => ({ code: c.code, title: c.title, count: c.docs }))
    : myCourses.map((c) => ({ code: c.code, title: c.title, count: docs.filter((d) => d.course === c.code).length }));

  const content = (
    <>
      <Hero query={query} setQuery={setQuery} docs={docs} />

      <View style={{ gap: 12 }}>
        <View style={styles.wrapRow}>
          {(['All', ...DOC_TYPES] as const).map((ty) => (
            <Chip key={ty} label={ty} selected={type === ty} onPress={() => setType(ty)} />
          ))}
        </View>
      </View>

      {courseTiles.length > 0 && (
        <Block title={isLive ? 'Courses in the library' : 'Your courses this semester'} subtitle={isLive ? 'Tap a course to see its files' : 'CSC 300L · Second semester'}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {courseTiles.map((c) => {
              const on = course === c.code;
              return (
                <Tap key={c.code} haptic scaleTo={0.96} onPress={() => setCourse(on ? null : c.code)} style={[styles.course, { borderColor: on ? 'transparent' : t.border, backgroundColor: t.surface }]}>
                  {on && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
                  <Text style={{ fontFamily: fonts.display, fontSize: 18, color: on ? '#fff' : t.text }}>{c.code}</Text>
                  <Text variant="small" numberOfLines={1} style={{ color: on ? 'rgba(255,255,255,0.85)' : t.textMuted, fontSize: 12 }}>
                    {c.title}
                  </Text>
                  <Text variant="caption" style={{ color: on ? '#fff' : t.primary, fontSize: 10 }}>
                    {c.count} {c.count === 1 ? 'file' : 'files'}
                  </Text>
                </Tap>
              );
            })}
          </ScrollView>
        </Block>
      )}

      {!isLive && !filtering && (
        <Block title="Exams coming up" subtitle="Past questions for each, ready to read offline">
          <View style={{ gap: 10 }}>
            {upcomingExams.map((e) => {
              const pqs = docs.filter((d) => d.course === e.code && d.type === 'Past questions').length;
              return (
                <Tap key={e.code} scaleTo={0.98} onPress={() => setCourse(e.code)} style={[styles.exam, { backgroundColor: t.surface, borderColor: t.glassBorder }]}>
                  <View style={[styles.examDays, { backgroundColor: e.inDays <= 10 ? t.primarySoft : t.surfaceAlt }]}>
                    <Text style={{ fontFamily: fonts.display, fontSize: 20, color: e.inDays <= 10 ? t.primary : t.text }}>{e.inDays}</Text>
                    <Text variant="caption" color="textMuted" style={{ fontSize: 9 }}>
                      days
                    </Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong">
                      {e.code} · {e.title}
                    </Text>
                    <Text variant="small" color="textMuted">
                      {e.venue} · {pqs ? `${pqs} past question ${pqs === 1 ? 'pack' : 'packs'} ready` : 'No past questions yet — your class rep can upload them'}
                    </Text>
                  </View>
                  <Icon name="chevron-forward" size={16} color="textMuted" />
                </Tap>
              );
            })}
          </View>
        </Block>
      )}

      {filtering ? (
        <Block
          title={searching && !results.length ? 'Searching…' : `${results.length} result${results.length === 1 ? '' : 's'}`}
          subtitle={[course, type !== 'All' ? type : null, query ? `“${query}”` : null].filter(Boolean).join(' · ')}>
          {results.length ? (
            <Grid minItemWidth={coverW} gap={18} maxColumns={8}>
              {results.map((d) => (
                <BookTile key={d.id} doc={d} width={coverW} />
              ))}
            </Grid>
          ) : searching ? null : failed ? (
            <View style={styles.empty}>
              <Text style={{ fontSize: 40 }}>📡</Text>
              <Text variant="title">Couldn’t search just now</Text>
              <Text variant="small" color="textMuted" center>
                Check your connection and try again.
              </Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={{ fontSize: 40 }}>📭</Text>
              <Text variant="title">Nothing here yet</Text>
              <Text variant="small" color="textMuted" center>
                {isLive ? 'Ask your class rep to upload it — or share your own notes.' : 'Ask your class rep to upload it — or upload your own notes and earn.'}
              </Text>
            </View>
          )}
        </Block>
      ) : (
        <>
          {reading.length > 0 && (
            <Block title="Continue reading">
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                {reading.map((d) => (
                  <Tap key={d.id} hoverLift scaleTo={0.98} onPress={() => router.push(`/library/read/${d.id}`)} style={[styles.continue, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <BookCover doc={d} width={62} />
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text variant="smallStrong" numberOfLines={2}>
                        {d.title}
                      </Text>
                      <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
                        <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${Math.round((progress[d.id] ?? 0) * 100)}%` }]} />
                      </View>
                      <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                        {Math.round((progress[d.id] ?? 0) * 100)}% · {downloaded[d.id] ? 'offline ✓' : 'online'}
                      </Text>
                    </View>
                  </Tap>
                ))}
              </ScrollView>
            </Block>
          )}

          <Block title={isLive ? 'New in the library' : 'For your courses'} subtitle={isLive ? 'Checked by lecturers and class reps' : 'Verified by your department and class reps'}>
            {forYou.length ? (
              <Grid minItemWidth={coverW} gap={18} maxColumns={8}>
                {forYou.map((d) => (
                  <BookTile key={d.id} doc={d} width={coverW} />
                ))}
              </Grid>
            ) : (
              <Text variant="small" color="textMuted">
                {ready ? 'No files yet. Share your notes below — a lecturer or class rep checks them before they go live.' : 'Loading the library…'}
              </Text>
            )}
          </Block>

          <View style={[styles.twoCol, !isDesktop && { flexDirection: 'column' }]}>
            <View style={{ flex: 1, gap: 12 }}>
              <Text variant="h2">{isLive ? 'Most downloaded' : 'Most downloaded this week'}</Text>
              {!popular.length && (
                <Text variant="small" color="textMuted">
                  The files students download most show here.
                </Text>
              )}
              {popular.map((d, i) => (
                <Tap key={d.id} scaleTo={0.99} onPress={() => router.push(`/library/${d.id}`)} style={[styles.rankRow, { backgroundColor: t.surface, borderColor: t.border }]}>
                  <Text style={{ fontFamily: fonts.display, fontSize: 26, width: 26, color: i < 3 ? t.primary : t.textFaint }}>{i + 1}</Text>
                  <BookCover doc={d} width={40} />
                  <View style={{ flex: 1 }}>
                    <Text variant="smallStrong" numberOfLines={1}>
                      {d.title}
                    </Text>
                    <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                      {d.course} · {compact(d.downloads)} downloads
                    </Text>
                  </View>
                </Tap>
              ))}
            </View>
            <View style={{ flex: 1, gap: 12 }}>
              <Text variant="h2">Downloaded for offline</Text>
              {offline.length ? (
                offline.map((d) => (
                  <Tap key={d.id} scaleTo={0.99} onPress={() => router.push(`/library/read/${d.id}`)} style={[styles.rankRow, { backgroundColor: t.surface, borderColor: t.border }]}>
                    <BookCover doc={d} width={40} />
                    <View style={{ flex: 1 }}>
                      <Text variant="smallStrong" numberOfLines={1}>
                        {d.title}
                      </Text>
                      <Text variant="small" color="success" style={{ fontSize: 12 }}>
                        ✓ Available offline · {d.sizeMB} MB
                      </Text>
                    </View>
                    <Icon name="book-outline" size={18} color="primary" />
                  </Tap>
                ))
              ) : (
                <Text variant="small" color="textMuted">
                  {isLive && Platform.OS === 'web'
                    ? 'Files you download here save to this computer. On your phone, the Campus Hub app keeps copies you can read without data.'
                    : 'Download files to read them without data.'}
                </Text>
              )}
              <UploadCard />
            </View>
          </View>
        </>
      )}
    </>
  );

  if (isDesktop) return <Page>{content}</Page>;
  return (
    <Screen>
      <View style={styles.tabHead}>
        <ProfileButton />
        <View style={{ flex: 1 }}>
          <Text variant="h1">Library</Text>
          <Text variant="small" color="textMuted">
            Past questions, notes & textbooks
          </Text>
        </View>
        <CircleButton icon="cloud-download-outline" label="Your downloads" onPress={() => setDownloadsOpen(true)} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 26, paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {content}
      </ScrollView>
      {downloadsOpen && <DownloadsSheet onClose={() => setDownloadsOpen(false)} />}
    </Screen>
  );
}

function Hero({ query, setQuery, docs }: { query: string; setQuery: (q: string) => void; docs: LibraryDoc[] }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  // Three covers fanned out on desktop: the prototype's picks, or the top of the live shelf.
  const covers = docs.length >= 6 ? [docs[1], docs[0], docs[5]] : docs.length >= 3 ? [docs[1], docs[0], docs[2]] : null;
  return (
    <Animated.View entering={FadeInDown.duration(400)}>
      <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, isDesktop && { padding: 32 }]}>
        <View style={[styles.glow, { backgroundColor: palette.ember, width: 380, height: 380, right: -120, top: -170, opacity: 0.45 }]} />
        <View style={[styles.glow, { backgroundColor: palette.raspberry, width: 220, height: 220, left: -80, bottom: -130, opacity: 0.25 }]} />
        <Stripes color="rgba(255,255,255,0.045)" />
        {isDesktop && covers && (
          <View style={styles.heroBooks} pointerEvents="none">
            <BookCover doc={covers[0]} width={96} style={{ transform: [{ rotate: '-8deg' }], marginRight: -26 }} />
            <BookCover doc={covers[1]} width={116} style={{ zIndex: 2 }} />
            <BookCover doc={covers[2]} width={96} style={{ transform: [{ rotate: '8deg' }], marginLeft: -26 }} />
          </View>
        )}
        <View style={{ gap: 10, maxWidth: isDesktop ? '58%' : '100%' }}>
          <View style={styles.pill}>
            <Icon name="library" size={13} tint="#0D0C1D" />
            <Text variant="caption" style={{ color: '#0D0C1D', fontSize: 10 }}>
              E-Library
            </Text>
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 38 : 28, lineHeight: isDesktop ? 42 : 32, color: '#fff' }}>
            Every past question.{'\n'}Every course.
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 }}>
            Notes, textbooks and past questions verified by your department. Download once, read offline — no data needed.
          </Text>
          <View style={[styles.search, { backgroundColor: t.surface }]}>
            <Icon name="search" size={18} color="textMuted" />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search a course code or topic — e.g. CSC 305"
              placeholderTextColor={t.textFaint}
              style={[styles.searchInput, { color: t.text }]}
            />
          </View>
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>
            📥 Unlimited downloads, included by the university
          </Text>
        </View>
      </LinearGradient>
    </Animated.View>
  );
}

function UploadCard() {
  const t = useTheme();
  const [scanning, setScanning] = useState(false);
  // What's being shared: a picked file, or pages from the scanner.
  // Live mode also keeps the picked file itself (`local`), uploaded when it's sent for review.
  const [sharing, setSharing] = useState<{ file?: { name: string; sizeMB?: number }; local?: LocalFile; pages?: number; title?: string } | null>(null);
  const uploads = useLibrary((s) => s.uploads);

  const pickFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'image/*',
      ],
      copyToCacheDirectory: true,
    });
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return;
    const sizeMB = asset.size ? asset.size / 1_048_576 : undefined;
    if (sizeMB && sizeMB > MAX_UPLOAD_MB) {
      toast(`That file is over ${MAX_UPLOAD_MB} MB — compress it or split it first`, '📦');
      return;
    }
    setSharing({ file: { name: asset.name, sizeMB }, local: media.live ? fromDocument(asset) : undefined });
  };

  return (
    <View style={[styles.upload, { borderColor: t.primary, backgroundColor: t.primarySoft }]}>
      {isLive ? (
        // Live: no payouts for uploads yet, and scanned pages can't be sent until they're saved as one file.
        <>
          <Text variant="title">Share your notes with your course 📚</Text>
          <Text variant="small" color="textMuted">
            Upload clean notes or past questions — a PDF, Word or PowerPoint file, or a photo, up to {MAX_UPLOAD_MB} MB. A lecturer or your class rep checks each
            file before it goes live.
          </Text>
        </>
      ) : (
        <>
          <Text variant="title">Share your notes, earn on Campus Hub 💸</Text>
          <Text variant="small" color="textMuted">
            Upload clean notes or past questions — or scan a handout with your camera. Once your class rep or department verifies them, you earn credit every time
            they’re downloaded.
          </Text>
        </>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {!isLive && <Button title="Scan notes" icon="scan" variant="brand" size="sm" onPress={() => setScanning(true)} />}
        <Button title="Upload a document" icon="cloud-upload-outline" variant={isLive ? 'brand' : 'secondary'} size="sm" onPress={pickFile} />
      </View>
      {uploads.length > 0 && (
        <View style={{ gap: 10, marginTop: 4 }}>
          <Text variant="caption" color="textMuted">
            Your uploads
          </Text>
          {uploads.map((u) => {
            const row = (
              <>
                <Icon name={u.source === 'scan' ? 'scan' : 'document-text-outline'} size={20} color="primary" />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {u.title}
                  </Text>
                  <Text variant="small" color="textMuted" numberOfLines={1}>
                    {u.course} · {u.type}
                    {u.pages ? ` · ${u.pages} page${u.pages === 1 ? '' : 's'}` : ''}
                  </Text>
                  {!!u.note && (
                    <Text variant="small" color="textMuted" numberOfLines={2}>
                      “{u.note}”
                    </Text>
                  )}
                </View>
                <Badge label={UPLOAD_STATUS[u.status].label} tone={UPLOAD_STATUS[u.status].tone} />
              </>
            );
            // Live uploads are real documents: open them to see where they stand.
            return isLive ? (
              <Tap key={u.id} scaleTo={0.99} onPress={() => router.push(`/library/${u.id}`)} style={styles.uploadRow} accessibilityLabel={u.title}>
                {row}
              </Tap>
            ) : (
              <View key={u.id} style={styles.uploadRow}>
                {row}
              </View>
            );
          })}
        </View>
      )}
      <CampusCamera
        visible={scanning}
        purpose="scan"
        onClose={() => setScanning(false)}
        onDone={(capture) => {
          setScanning(false);
          setSharing({ pages: capture.pages?.length ?? 1, title: capture.caption });
        }}
      />
      {sharing && <UploadSheet file={sharing.file} local={sharing.local} pages={sharing.pages} initialTitle={sharing.title} onClose={() => setSharing(null)} />}
    </View>
  );
}

/** Bigger files are slow and costly to download on campus data. */
const MAX_UPLOAD_MB = 25;

/** The prototype only shows In review and Live; live uploads can also be declined or taken down. */
const UPLOAD_STATUS: Record<DocStatus, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  review: { label: 'In review', tone: 'warning' },
  live: { label: 'Live', tone: 'success' },
  declined: { label: 'Not approved', tone: 'danger' },
  removed: { label: 'Taken down', tone: 'neutral' },
};

/** Live: the newest approved files on the shelf. */
function newest(docs: LibraryDoc[]): LibraryDoc[] {
  return docs
    .filter(isLiveDoc)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 12);
}

function Block({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <View>
        <Text variant="h2">{title}</Text>
        {!!subtitle && (
          <Text variant="small" color="textMuted">
            {subtitle}
          </Text>
        )}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  tabHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 },
  exam: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  examDays: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: radius.xxl, padding: 22, overflow: 'hidden', minHeight: 260, justifyContent: 'center' },
  glow: { position: 'absolute', borderRadius: 999 },
  heroBooks: { position: 'absolute', right: 48, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', backgroundColor: '#F2C230', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, borderRadius: radius.pill, paddingHorizontal: 16, marginTop: 6 },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  course: { width: 150, padding: 14, gap: 2, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  continue: { width: 300, flexDirection: 'row', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  twoCol: { flexDirection: 'row', gap: 28 },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  upload: { borderRadius: radius.xl, borderWidth: 1, borderStyle: 'dashed', padding: 16, gap: 8, marginTop: 6 },
  uploadRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 32 },
});
