import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { ChatPicker } from '@/components/chat/chat-picker';
import { BookCover } from '@/components/library/book-cover';
import { BookTile } from '@/components/library/book-tile';
import { ReportSheet } from '@/components/library/report-sheet';
import { StudyHelp } from '@/components/library/study-help';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/web/page';
import { readerPages, type LibraryDoc } from '@/data/library';
import { useFeature } from '@/hooks/use-feature';
import { useLayout } from '@/hooks/use-layout';
import { useDownload, useLibraryDoc, useLibrarySync, useShelf, useToggleSave } from '@/hooks/use-library';
import { isLive } from '@/lib/backend/config';
import { compact } from '@/lib/format';
import { isLiveDoc } from '@/lib/library';
import { useChats } from '@/store/chats';
import { useLibrary } from '@/store/library';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function DocScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  useLibrarySync();
  // Mock: the prototype's sample. Live: from the shelf, or loaded by id (a link, a chat, an alert).
  const { doc, ready } = useLibraryDoc(id);
  const t = useTheme();
  const { isDesktop } = useLayout();
  const downloaded = useLibrary((s) => !!s.downloaded[id]);
  const saved = useLibrary((s) => !!s.saved[id]);
  const download = useLibrary((s) => s.download);
  const toggleSave = useToggleSave();
  const shelf = useShelf();
  const live = useDownload();
  // The prototype shows the study assistant to everyone; live mode follows HQ's switch for the campus.
  const aiStudy = useFeature('aiStudy');
  const send = useChats((s) => s.send);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);

  if (!doc) {
    return (
      <Screen>
        <Header title={ready ? 'Not found' : 'Loading…'} />
      </Screen>
    );
  }

  const liveDoc = isLiveDoc(doc) ? doc : null;
  const related = shelf.filter((d) => d.id !== doc.id && (d.course === doc.course || (!!doc.department && d.department === doc.department))).slice(0, 6);
  const pages = liveDoc ? [] : readerPages(doc);
  const mark = statusMark(doc);

  const onDownload = () => {
    if (liveDoc) return void live.download(liveDoc);
    if (downloaded) return toast('Already on your phone — read it anytime, no data needed', '✅');
    download(doc.id);
    toast(`Downloaded ${doc.sizeMB} MB — available offline`, '📥');
  };

  const info = (
    <View style={{ flex: 1, gap: 14, minWidth: 0 }}>
      <View style={[styles.inline, { flexWrap: 'wrap' }]}>
        <Badge label={doc.type} tone="primary" icon="document-text" />
        <Badge label={doc.level} tone="neutral" />
        <Badge label={mark.label} tone={mark.tone} icon={mark.icon} />
      </View>
      <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 34 : 26, lineHeight: isDesktop ? 38 : 30, color: t.text }}>{doc.title}</Text>
      <Text color="textMuted">{[doc.course, doc.courseTitle, doc.department].filter(Boolean).join(' · ')}</Text>
      <View style={styles.stats}>
        {/* Live documents have no ratings yet, and older uploads may not know their pages or size. */}
        {doc.rating > 0 && <Stat label="Rating" value={`★ ${doc.rating}`} />}
        <Stat label="Downloads" value={compact(doc.downloads)} />
        {doc.pages > 0 && <Stat label="Pages" value={`${doc.pages}`} />}
        {doc.sizeMB > 0 && <Stat label="Size" value={`${doc.sizeMB} MB`} />}
      </View>
      {liveDoc && liveDoc.status !== 'live' && (
        <View style={[styles.uploader, { backgroundColor: t.surface, borderColor: t.border }]}>
          <Icon name="information-circle-outline" size={18} color="textMuted" />
          <Text variant="small" style={{ flex: 1 }}>
            {liveDoc.status === 'review'
              ? 'Only you and the reviewers can see this until a lecturer or class rep approves it.'
              : liveDoc.reviewNote
                ? `${liveDoc.status === 'removed' ? 'Taken down' : 'Not approved'}: “${liveDoc.reviewNote}”`
                : liveDoc.status === 'removed'
                  ? 'This file was taken down and students can’t see it.'
                  : 'This file wasn’t approved. You can upload a cleaner copy.'}
          </Text>
        </View>
      )}
      <View style={[styles.inline, { gap: 10, flexWrap: 'wrap' }]}>
        <Button title="Read now" icon="book" variant="brand" onPress={() => router.push(`/library/read/${doc.id}`)} />
        <Button
          title={downloaded ? 'Downloaded ✓' : doc.sizeMB > 0 ? `Download · ${doc.sizeMB} MB` : 'Download'}
          icon={downloaded ? 'cloud-done' : 'cloud-download-outline'}
          variant={downloaded ? 'secondary' : 'inverse'}
          loading={live.busy}
          onPress={onDownload}
        />
        <Button title="Send to a chat" icon="paper-plane-outline" variant="secondary" onPress={() => setSharing(true)} />
        <Tap
          onPress={() => {
            toggleSave(doc.id);
            if (!saved) toast('Saved to your shelf', '🔖');
          }}
          accessibilityLabel="Save"
          style={[styles.save, { backgroundColor: saved ? t.primarySoft : t.surfaceAlt }]}>
          <Icon name={saved ? 'bookmark' : 'bookmark-outline'} size={20} color={saved ? 'primary' : 'text'} />
        </Tap>
      </View>
      <View style={[styles.uploader, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Icon name={doc.uploader.role === 'Lecturer' ? 'school' : doc.uploader.role === 'Library' ? 'library' : 'person'} size={18} color="primary" />
        <Text variant="small" style={{ flex: 1 }}>
          Uploaded by <Text variant="smallStrong">{doc.uploader.name}</Text> ({doc.uploader.role}){doc.session ? ` · ${doc.session}` : ''}
        </Text>
      </View>
      {liveDoc?.status === 'live' && (
        <Tap onPress={() => setReporting(true)} hitSlop={8} accessibilityRole="button" style={[styles.inline, { alignSelf: 'flex-start' }]}>
          <Icon name="flag-outline" size={14} color="textMuted" />
          <Text variant="small" color="textMuted">
            Report this file
          </Text>
        </Tap>
      )}
    </View>
  );

  const body = (
    <>
      <View style={[styles.top, !isDesktop && { flexDirection: 'column', alignItems: 'center' }]}>
        <Animated.View entering={FadeInDown.duration(220)}>
          <BookCover doc={doc} width={isDesktop ? 230 : 180} />
        </Animated.View>
        {info}
      </View>

      <View style={[styles.cols, !isDesktop && { flexDirection: 'column' }]}>
        <View style={{ flex: 1.3, gap: 14 }}>
          <Text variant="h2">About this {doc.type === 'Past questions' ? 'pack' : 'document'}</Text>
          <Text color="textMuted">{doc.summary || describe(doc)}</Text>
          {doc.contents.length > 0 && <Text variant="h3">Inside</Text>}
          {doc.contents.map((c, i) => (
            <View key={c} style={styles.inline}>
              <View style={[styles.num, { backgroundColor: t.primarySoft }]}>
                <Text variant="smallStrong" color="primary">
                  {i + 1}
                </Text>
              </View>
              <Text variant="bodyStrong">{c}</Text>
            </View>
          ))}
          {pages.length > 0 && (
            <Text variant="h3" style={{ marginTop: 6 }}>
              Preview
            </Text>
          )}
          {/* The prototype's sample pages; live files open in the reader instead. */}
          {pages.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {pages.map((p, i) => (
                <Tap key={i} hoverLift scaleTo={0.98} onPress={() => router.push(`/library/read/${doc.id}`)} style={styles.page}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 9, color: '#6E6672' }} numberOfLines={2}>
                    {p.heading}
                  </Text>
                  {p.lines.slice(0, 9).map((line, j) => (
                    <Text key={j} numberOfLines={2} style={{ fontFamily: fonts.medium, fontSize: 8, lineHeight: 11, color: '#3A3340' }}>
                      {line || ' '}
                    </Text>
                  ))}
                </Tap>
              ))}
            </ScrollView>
          )}
        </View>
        <View style={{ flex: 1, gap: 14 }}>
          {!isLive ? <StudyAssistant title={doc.title} /> : liveDoc?.status === 'live' && aiStudy ? <StudyHelp docId={doc.id} title={doc.title} /> : null}
        </View>
      </View>

      {related.length > 0 && (
        <View style={{ gap: 12 }}>
          <Text variant="h2">Related</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16 }}>
            {related.map((d) => (
              <BookTile key={d.id} doc={d} width={120} />
            ))}
          </ScrollView>
        </View>
      )}
    </>
  );

  const report = reporting ? <ReportSheet docId={doc.id} onClose={() => setReporting(false)} /> : null;

  const picker = sharing ? (
    <ChatPicker
      title="Send to a chat"
      onClose={() => setSharing(false)}
      onPick={(chatId) => {
        send(chatId, { kind: 'doc', docId: doc.id });
        setSharing(false);
        toast('Sent 📄', '✅');
        if (isDesktop) router.navigate({ pathname: '/chats', params: { c: chatId } });
        else router.push(`/chat/${chatId}`);
      }}
    />
  ) : null;

  if (isDesktop) {
    return (
      <View style={{ flex: 1 }}>
        <Page>
          <Tap onPress={() => router.navigate('/library')} style={styles.back}>
            <Icon name="arrow-back" size={16} color="textMuted" />
            <Text variant="smallStrong" color="textMuted">
              E-Library
            </Text>
          </Tap>
          {body}
        </Page>
        {picker}
        {report}
      </View>
    );
  }
  return (
    <Screen>
      <Header title={doc.course} subtitle={doc.type} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 26, paddingBottom: 48 }} showsVerticalScrollIndicator={false}>
        {body}
      </ScrollView>
      {picker}
      {report}
    </Screen>
  );
}

/** The review badge: the prototype's Verified / Awaiting review, plus live documents' other states. */
function statusMark(doc: LibraryDoc): { label: string; tone: Tone; icon: IconName } {
  const status = isLiveDoc(doc) ? doc.status : doc.verified ? 'live' : 'review';
  if (status === 'review') return { label: 'Awaiting review', tone: 'warning', icon: 'time' };
  if (status === 'declined') return { label: 'Not approved', tone: 'danger', icon: 'close-circle-outline' };
  if (status === 'removed') return { label: 'Taken down', tone: 'neutral', icon: 'flag-outline' };
  // Approved by staff (or the library team) is Verified; by a student rep, checked.
  return doc.verified ? { label: 'Verified', tone: 'trust', icon: 'shield-checkmark' } : { label: 'Checked by a class rep', tone: 'success', icon: 'checkmark-circle' };
}

/** Live uploads often have no summary: say what it is instead. */
function describe(doc: LibraryDoc) {
  const course = [doc.course, doc.courseTitle].filter(Boolean).join(' ');
  return `${doc.type} for ${course}${doc.level ? ` (${doc.level})` : ''}${doc.pages ? `, ${doc.pages} pages` : ''}.`;
}

function Stat({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Text style={{ fontFamily: fonts.display, fontSize: 18, color: t.text }}>{value}</Text>
      <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
        {label}
      </Text>
    </View>
  );
}

/** AI study help: open to every verified student under the university agreement. */
function StudyAssistant({ title }: { title: string }) {
  const [mode, setMode] = useState<'summary' | 'quiz' | null>(null);

  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ai}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 240, height: 240, right: -90, top: -110, opacity: 0.45 }]} />
      <Stripes color="rgba(255,255,255,0.045)" />
      <View style={styles.inline}>
        <Badge label="AI study assistant" tone="accent" icon="sparkles" />
      </View>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: '#fff' }}>Study smarter with this file</Text>
      <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)' }}>
        Summaries, practice quizzes and step-by-step explanations based on “{title}”.
      </Text>
      <View style={[styles.inline, { flexWrap: 'wrap' }]}>
        <Chip label="Summarise" icon="list" selected={mode === 'summary'} onPress={() => setMode('summary')} />
        <Chip label="Quiz me" icon="help-circle" selected={mode === 'quiz'} onPress={() => setMode('quiz')} />
      </View>
      {mode === 'summary' && (
        <Animated.View entering={FadeIn} style={styles.aiOut}>
          {['CPU scheduling sums appear every year — practise FCFS, SJF and Round Robin.', 'Learn the 4 deadlock conditions by heart; Banker’s algorithm is usually 10+ marks.', 'Paging + TLB questions favour short definitions with a diagram.'].map((l) => (
            <Text key={l} variant="small" style={{ color: '#fff' }}>
              • {l}
            </Text>
          ))}
        </Animated.View>
      )}
      {mode === 'quiz' && (
        <Animated.View entering={FadeIn} style={styles.aiOut}>
          <Text variant="smallStrong" style={{ color: '#fff' }}>
            Q1. Which scheduling algorithm can cause starvation?
          </Text>
          {['A. FCFS', 'B. Round Robin', 'C. SJF', 'D. All of the above'].map((o) => (
            <Tap key={o} onPress={() => toast(o.startsWith('C') ? 'Correct! Long jobs can wait forever under SJF.' : 'Not quite — think about long jobs.', o.startsWith('C') ? '🎉' : '🤔')} style={styles.option}>
              <Text variant="small" style={{ color: '#fff' }}>
                {o}
              </Text>
            </Tap>
          ))}
        </Animated.View>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  top: { flexDirection: 'row', gap: 32, alignItems: 'flex-start' },
  stats: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  stat: { minWidth: 92, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  save: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  uploader: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  cols: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
  num: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  page: {
    width: 150,
    height: 200,
    backgroundColor: '#FBF7F0',
    borderRadius: 8,
    padding: 12,
    gap: 3,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  ai: { borderRadius: radius.xxl, padding: 20, gap: 12, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  aiOut: { gap: 8, backgroundColor: 'rgba(255,255,255,0.08)', padding: 12, borderRadius: radius.lg },
  option: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.08)' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
});
