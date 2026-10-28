import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { ChatPicker } from '@/components/chat/chat-picker';
import { BookCover } from '@/components/library/book-cover';
import { BookTile } from '@/components/library/book-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Header, Screen } from '@/components/ui/layout';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/web/page';
import { docById, docs, FREE_DOWNLOADS_PER_MONTH, readerPages } from '@/data/library';
import { useLayout } from '@/hooks/use-layout';
import { compact } from '@/lib/format';
import { useChats } from '@/store/chats';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function DocScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = docById(id);
  const t = useTheme();
  const { isDesktop } = useLayout();
  const downloaded = useLibrary((s) => !!s.downloaded[id]);
  const saved = useLibrary((s) => !!s.saved[id]);
  const download = useLibrary((s) => s.download);
  const toggleSave = useLibrary((s) => s.toggleSave);
  const send = useChats((s) => s.send);
  const [sharing, setSharing] = useState(false);

  if (!doc) {
    return (
      <Screen>
        <Header title="Not found" />
      </Screen>
    );
  }

  const related = docs.filter((d) => d.id !== doc.id && (d.course === doc.course || d.department === doc.department)).slice(0, 6);
  const pages = readerPages(doc);

  const onDownload = () => {
    if (downloaded) return toast('Already on your phone — read it anytime, no data needed', '✅');
    const ok = download(doc.id);
    toast(
      ok ? `Downloaded ${doc.sizeMB} MB — available offline` : `You’ve used your ${FREE_DOWNLOADS_PER_MONTH} free downloads this month. Hub Plus = unlimited.`,
      ok ? '📥' : '⚡',
    );
  };

  const info = (
    <View style={{ flex: 1, gap: 14, minWidth: 0 }}>
      <View style={[styles.inline, { flexWrap: 'wrap' }]}>
        <Badge label={doc.type} tone="primary" icon="document-text" />
        <Badge label={doc.level} tone="neutral" />
        {doc.verified ? <Badge label="Verified" tone="success" icon="shield-checkmark" /> : <Badge label="Awaiting review" tone="warning" icon="time" />}
      </View>
      <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 34 : 26, lineHeight: isDesktop ? 38 : 30, color: t.text }}>{doc.title}</Text>
      <Text color="textMuted">
        {doc.course} · {doc.courseTitle} · {doc.department}
      </Text>
      <View style={styles.stats}>
        <Stat label="Rating" value={`★ ${doc.rating}`} />
        <Stat label="Downloads" value={compact(doc.downloads)} />
        <Stat label="Pages" value={`${doc.pages}`} />
        <Stat label="Size" value={`${doc.sizeMB} MB`} />
      </View>
      <View style={[styles.inline, { gap: 10, flexWrap: 'wrap' }]}>
        <Button title="Read now" icon="book" variant="brand" onPress={() => router.push(`/library/read/${doc.id}`)} />
        <Button
          title={downloaded ? 'Downloaded ✓' : `Download · ${doc.sizeMB} MB`}
          icon={downloaded ? 'cloud-done' : 'cloud-download-outline'}
          variant={downloaded ? 'secondary' : 'inverse'}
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
          Uploaded by <Text variant="smallStrong">{doc.uploader.name}</Text> ({doc.uploader.role}) · {doc.session}
        </Text>
      </View>
    </View>
  );

  const body = (
    <>
      <View style={[styles.top, !isDesktop && { flexDirection: 'column', alignItems: 'center' }]}>
        <Animated.View entering={FadeInDown.springify().damping(16)}>
          <BookCover doc={doc} width={isDesktop ? 230 : 180} />
        </Animated.View>
        {info}
      </View>

      <View style={[styles.cols, !isDesktop && { flexDirection: 'column' }]}>
        <View style={{ flex: 1.3, gap: 14 }}>
          <Text variant="h2">About this {doc.type === 'Past questions' ? 'pack' : 'document'}</Text>
          <Text color="textMuted">{doc.summary}</Text>
          <Text variant="h3">Inside</Text>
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
          <Text variant="h3" style={{ marginTop: 6 }}>
            Preview
          </Text>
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
        </View>
        <View style={{ flex: 1, gap: 14 }}>
          <StudyAssistant title={doc.title} />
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
    </Screen>
  );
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

/** AI study help is a Hub Max perk — locked preview on other plans. */
function StudyAssistant({ title }: { title: string }) {
  const plan = useSettings((s) => s.plan);
  const setPlan = useSettings((s) => s.setPlan);
  const [mode, setMode] = useState<'summary' | 'quiz' | null>(null);
  const unlocked = plan === 'max';

  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ai}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 240, height: 240, right: -90, top: -110, opacity: 0.45 }]} />
      <Stripes color="rgba(255,255,255,0.045)" />
      <View style={styles.inline}>
        <Badge label="AI study assistant" tone="accent" icon="sparkles" />
        {!unlocked && <Badge label="Hub Max" tone="inverse" icon="lock-closed" />}
      </View>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: '#fff' }}>Study smarter with this file</Text>
      <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)' }}>
        Summaries, practice quizzes and step-by-step explanations based on “{title}”.
      </Text>
      <View style={[styles.inline, { flexWrap: 'wrap' }]}>
        <Chip label="Summarise" icon="list" selected={mode === 'summary'} onPress={() => (unlocked ? setMode('summary') : toast('AI study help comes with Hub Max', '✨'))} />
        <Chip label="Quiz me" icon="help-circle" selected={mode === 'quiz'} onPress={() => (unlocked ? setMode('quiz') : toast('AI study help comes with Hub Max', '✨'))} />
      </View>
      {unlocked && mode === 'summary' && (
        <Animated.View entering={FadeIn} style={styles.aiOut}>
          {['CPU scheduling sums appear every year — practise FCFS, SJF and Round Robin.', 'Learn the 4 deadlock conditions by heart; Banker’s algorithm is usually 10+ marks.', 'Paging + TLB questions favour short definitions with a diagram.'].map((l) => (
            <Text key={l} variant="small" style={{ color: '#fff' }}>
              • {l}
            </Text>
          ))}
        </Animated.View>
      )}
      {unlocked && mode === 'quiz' && (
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
      {!unlocked && (
        <Button
          title="Try Hub Max"
          variant="accent"
          size="sm"
          iconRight="arrow-forward"
          onPress={() => {
            setPlan('max');
            toast('Hub Max activated (prototype)', '👑');
          }}
        />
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
