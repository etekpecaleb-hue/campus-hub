import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { BookCover } from '@/components/library/book-cover';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Header, Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { readerPages } from '@/data/library';
import { useLayout } from '@/hooks/use-layout';
import { openLiveDoc, useLibraryDoc, useLibrarySync, useSetProgress } from '@/hooks/use-library';
import { isLiveDoc, type LiveDoc } from '@/lib/library';
import { useLibrary } from '@/store/library';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const SIZES = [14, 16, 18];

/** Distraction-free reader: paper pages, adjustable text size, progress saved as you scroll. */
export default function ReaderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  useLibrarySync();
  const { doc, ready } = useLibraryDoc(id);
  const t = useTheme();
  const { isDesktop } = useLayout();
  const offline = useLibrary((s) => !!s.downloaded[id]);
  const setProgress = useLibrary((s) => s.setProgress);
  const saveProgress = useSetProgress();
  const [size, setSize] = useState(1);
  const [page, setPage] = useState(1);

  useEffect(() => {
    // Live files open outside the app, so their progress starts when you open one.
    if (doc && !isLiveDoc(doc)) setProgress(doc.id, 0.05);
  }, [doc, setProgress]);

  if (!doc) {
    return (
      <Screen>
        <Header title={ready ? 'Not found' : 'Loading…'} />
      </Screen>
    );
  }

  if (isLiveDoc(doc)) return <LiveReader doc={doc} offline={offline} onOpen={() => saveProgress(doc.id, 0.05)} />;

  const pages = readerPages(doc);
  const fontSize = SIZES[size];

  return (
    <Screen>
      <Header
        title={doc.title}
        subtitle={`Page ${page} of ${doc.pages}`}
        right={
          <View style={styles.tools}>
            {offline && <Badge label="Offline" tone="success" icon="cloud-done" />}
            <Tap onPress={() => setSize((s) => (s + 1) % SIZES.length)} style={[styles.aa, { backgroundColor: t.surfaceAlt }]} accessibilityLabel="Text size">
              <Text variant="smallStrong">Aa</Text>
            </Tap>
          </View>
        }
      />
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 48, alignItems: 'center' }}
        scrollEventThrottle={64}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          const ratio = Math.min(1, (contentOffset.y + layoutMeasurement.height) / contentSize.height);
          setPage(Math.max(1, Math.round(ratio * doc.pages * 0.1)));
          setProgress(doc.id, ratio * 0.3);
        }}>
        {pages.map((p, i) => (
          <Animated.View key={i} entering={FadeInDown.delay(i * 80).duration(220)} style={[styles.paper, { maxWidth: isDesktop ? 760 : 560 }]}>
            <Text style={{ fontFamily: fonts.bold, fontSize: fontSize - 2, color: '#05632A', letterSpacing: 0.3 }}>{p.heading}</Text>
            {p.lines.map((line, j) =>
              line ? (
                <Text key={j} style={{ fontFamily: line.startsWith('🔥') || /^\d\./.test(line) ? fonts.semibold : fonts.medium, fontSize, lineHeight: fontSize * 1.6, color: '#241F2B' }}>
                  {line}
                </Text>
              ) : (
                <View key={j} style={{ height: fontSize * 0.6 }} />
              ),
            )}
            <Text style={{ alignSelf: 'flex-end', fontFamily: fonts.semibold, fontSize: 11, color: '#A49BA3' }}>{i + 1}</Text>
          </Animated.View>
        ))}
        <Text variant="small" color="textFaint" center>
          Prototype preview · the full {doc.pages}-page file opens here, cached for offline reading.
        </Text>
      </ScrollView>
    </Screen>
  );
}

/** Live: the file opens in the phone's viewer (its saved copy) or the browser; this page says how. */
function LiveReader({ doc, offline, onOpen }: { doc: LiveDoc; offline: boolean; onOpen: () => void }) {
  const t = useTheme();
  const [opening, setOpening] = useState(false);
  const open = async () => {
    onOpen();
    setOpening(true);
    try {
      await openLiveDoc(doc);
    } finally {
      setOpening(false);
    }
  };
  return (
    <Screen>
      <Header title={doc.title} subtitle={`${doc.type} · ${doc.course}`} right={offline ? <Badge label="Offline" tone="success" icon="cloud-done" /> : undefined} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48, alignItems: 'center' }} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(220)} style={[styles.live, { backgroundColor: t.surface, borderColor: t.border }]}>
          <BookCover doc={doc} width={150} />
          <Text variant="h3" center>
            {doc.title}
          </Text>
          <Text variant="small" color="textMuted" center>
            {offline
              ? 'Saved on this phone — it opens with no data.'
              : Platform.OS === 'web'
                ? 'Opens in a new tab.'
                : 'Opens in your browser. Download it on the document page to read it without data.'}
          </Text>
          <Button title="Open the file" icon="book" variant="brand" loading={opening} onPress={open} />
          {doc.pages > 0 && (
            <Text variant="small" color="textFaint" center>
              {doc.pages} pages{doc.sizeMB > 0 ? ` · ${doc.sizeMB} MB` : ''}
            </Text>
          )}
        </Animated.View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  live: { width: '100%', maxWidth: 480, alignItems: 'center', gap: 12, padding: 24, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  aa: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  paper: {
    width: '100%',
    backgroundColor: '#FBF7F0',
    borderRadius: radius.md,
    padding: 24,
    gap: 4,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
});
