import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { CampusCamera, type Capture } from '@/components/camera/campus-camera';
import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { authors, stories } from '@/data/feed';
import { photos } from '@/data/photos';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const STORY_MS = 5000;

/** Facebook-style story cards with Instagram-style gradient rings. */
export function StoriesRow({ onOpen, inset = 16 }: { onOpen: (index: number) => void; inset?: number }) {
  const t = useTheme();
  const [camera, setCamera] = useState(false);
  // Your latest story this session (24 hours in the real app).
  const [mine, setMine] = useState<Capture>();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: inset }}>
      <Tap hoverLift scaleTo={0.96} onPress={() => setCamera(true)} style={[styles.card, { backgroundColor: t.surface, borderColor: t.border }]} accessibilityLabel={mine ? 'Add to your story' : 'Add story'}>
        <Photo id={mine?.uri ?? photos.tobi} filter={mine?.filter} requestWidth={110} requestHeight={120} faces style={{ height: 118 }} fallbackGradient="ember" />
        <View style={[styles.addBtn, { borderColor: t.surface }]}>
          <LinearGradient colors={brandGlow} style={StyleSheet.absoluteFill} />
          <Icon name="add" size={20} tint="#fff" />
        </View>
        <Text variant="smallStrong" center style={{ marginTop: 18, fontSize: 12 }}>
          {mine ? 'Your story' : 'Add story'}
        </Text>
      </Tap>
      <CampusCamera
        visible={camera}
        purpose="story"
        onClose={() => setCamera(false)}
        onDone={(capture) => {
          setCamera(false);
          setMine(capture);
          toast('Your story is live for 24 hours', '✨');
        }}
      />
      {stories.map((s, i) => {
        const a = authors[s.authorId];
        return (
          <Tap key={s.id} hoverLift scaleTo={0.96} onPress={() => onOpen(i)} style={styles.card} accessibilityLabel={`${s.label}'s story`}>
            <Photo id={s.photo} requestWidth={110} requestHeight={180} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
            <LinearGradient colors={['rgba(13,12,29,0.05)', 'rgba(13,12,29,0.75)']} style={StyleSheet.absoluteFill} />
            <View style={styles.ring}>
              <Avatar photo={a.avatar} initials={a.initials} size={32} ring={!s.seen} seenRing={s.seen} />
            </View>
            <Text variant="smallStrong" numberOfLines={2} style={styles.label}>
              {s.label}
            </Text>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

/** Full-screen story player: auto-advances, tap left/right to move, progress bars on top. */
export function StoryViewer({ index, onIndex, onClose }: { index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const story = stories[index];
  const author = authors[story.authorId];
  const progress = useSharedValue(0);
  const cardW = Math.min(width, 420, (height - 40) * (9 / 16));
  const cardH = Math.min(height, cardW * (16 / 9));

  useEffect(() => {
    progress.set(0);
    progress.set(withTiming(1, { duration: STORY_MS, easing: Easing.linear }));
    const timer = setTimeout(() => (index < stories.length - 1 ? onIndex(index + 1) : onClose()), STORY_MS);
    return () => clearTimeout(timer);
  }, [index, onIndex, onClose, progress]);

  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={styles.viewer}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close story" />
      <Animated.View key={story.id} entering={FadeIn.duration(220)} style={[styles.storyCard, { width: cardW, height: cardH }]}>
        <Photo id={story.photo} requestWidth={Math.round(cardW)} requestHeight={Math.round(cardH)} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
        <LinearGradient colors={['rgba(0,0,0,0.55)', 'transparent', 'transparent', 'rgba(0,0,0,0.6)']} style={StyleSheet.absoluteFill} />

        <View style={styles.bars}>
          {stories.map((s, i) => (
            <View key={s.id} style={styles.barTrack}>
              {i < index && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#fff' }]} />}
              {i === index && <Animated.View style={[styles.barFill, bar]} />}
            </View>
          ))}
        </View>

        <View style={styles.storyHead}>
          <Avatar photo={author.avatar} initials={author.initials} size={36} />
          <View style={{ flex: 1 }}>
            <Text variant="smallStrong" style={{ color: '#fff' }}>
              {author.name}
            </Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>
              2h · {author.meta}
            </Text>
          </View>
          <Tap onPress={onClose} accessibilityLabel="Close story" hitSlop={10}>
            <Icon name="close" size={26} tint="#fff" />
          </Tap>
        </View>

        <View style={styles.taps}>
          <Pressable style={{ flex: 1 }} onPress={() => (index > 0 ? onIndex(index - 1) : null)} accessibilityLabel="Previous story" />
          <Pressable style={{ flex: 2 }} onPress={() => (index < stories.length - 1 ? onIndex(index + 1) : onClose())} accessibilityLabel="Next story" />
        </View>

        <View style={styles.reply}>
          <View style={styles.replyInput}>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)' }}>
              Reply to {author.name.split(' ')[0]}…
            </Text>
          </View>
          <Tap haptic onPress={() => toast(`You reacted to ${author.name.split(' ')[0]}'s story`, '🔥')} accessibilityLabel="React">
            <Text style={{ fontFamily: fonts.bold, fontSize: 26 }}>🔥</Text>
          </Tap>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { width: 104, height: 172, borderRadius: radius.xl, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' },
  addBtn: {
    position: 'absolute',
    top: 100,
    alignSelf: 'center',
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: { position: 'absolute', top: 8, left: 8 },
  label: { position: 'absolute', left: 10, right: 8, bottom: 10, color: '#fff', fontSize: 12 },
  viewer: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(8,6,12,0.94)', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  storyCard: { borderRadius: radius.xl, overflow: 'hidden' },
  bars: { position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', gap: 4 },
  barTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  barFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#fff' },
  storyHead: { position: 'absolute', top: 22, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 10, zIndex: 2 },
  taps: { ...StyleSheet.absoluteFill, top: 70, bottom: 70, flexDirection: 'row' },
  reply: { position: 'absolute', left: 12, right: 12, bottom: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  replyInput: {
    flex: 1,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
});
