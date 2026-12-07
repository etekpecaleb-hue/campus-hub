import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { CampusCamera, type Capture } from '@/components/camera/campus-camera';
import { Icon } from '@/components/ui/icon';
import { Octagon } from '@/components/ui/octagon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { stories, type Story } from '@/data/feed';
import { isLive } from '@/lib/backend';
import { liveFeed, useAuthor, useLiveStories } from '@/lib/feed';
import { media, uploadError } from '@/lib/media';
import { useChats } from '@/store/chats';
import { useFeed } from '@/store/feed';
import { useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const STORY_MS = 5000;

/** Stands in while live stories load, so the viewer's hooks run the same every time. */
const EMPTY_STORY: Story = { id: '', authorId: '', label: '', photo: '' };

const TILE = 70;

/**
 * Stories as octagons — the shape of the CaChi Cloud mark — ringed by the mark's open orbit while
 * there's something new, grey once you've watched it. Our own look, not Instagram's circles.
 */
export function StoriesRow({ onOpen, inset = 16 }: { onOpen: (index: number) => void; inset?: number }) {
  const t = useTheme();
  const seen = useFeed((s) => s.seenStories);
  const myPhoto = useProfile((s) => s.photo);
  const saver = useSettings((s) => s.dataSaver);
  const [camera, setCamera] = useState(false);
  // Your latest story this session (24 hours in the real app).
  const [mine, setMine] = useState<Capture>();
  // Live: everyone's stories on campus from the database; yours sits on the Add tile.
  const live = useLiveStories(isLive);
  const row = isLive ? (live?.bubbles ?? []) : stories;
  const myStory = isLive ? live?.mine?.photo : mine?.uri;
  /** Live: the photo goes up to your post photos, then becomes a story for 24 hours. */
  const shareStory = async (capture: Capture) => {
    if (capture.kind === 'video') {
      toast('Stories are photos for now — share videos on Trends', '🎬');
      return;
    }
    try {
      const { ref } = await media.upload('post', { uri: capture.uri }, { saver });
      if (await liveFeed.postStory(ref, capture.caption)) toast('Your story is live for 24 hours', '✨');
    } catch (e) {
      toast(uploadError(e), '⚠️');
    }
  };
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: inset }}>
      <Tap scaleTo={0.94} onPress={() => setCamera(true)} style={styles.tile} accessibilityLabel={myStory ? 'Add to your story' : 'Add story'}>
        <View>
          <Octagon photo={myStory ?? myPhoto} initials="Me" size={TILE} ring={myStory ? 'new' : 'none'} />
          <View style={[styles.add, { borderColor: t.background }]}>
            <LinearGradient colors={brandGlow} style={StyleSheet.absoluteFill} />
            <Icon name="add" size={14} tint="#fff" />
          </View>
        </View>
        <Text variant="small" numberOfLines={1} style={styles.name}>
          {myStory ? 'Your story' : 'Add story'}
        </Text>
      </Tap>
      <CampusCamera
        visible={camera}
        purpose="story"
        onClose={() => setCamera(false)}
        onDone={(capture) => {
          setCamera(false);
          if (isLive) {
            void shareStory(capture);
            return;
          }
          setMine(capture);
          toast('Your story is live for 24 hours', '✨');
        }}
      />
      {row.map((s, i) => {
        const watched = !!s.seen || !!seen[s.id];
        // Live: a person's stories start in the viewer at the first one you haven't watched.
        return <StoryTile key={s.id} story={s} watched={watched} onPress={() => onOpen(isLive ? (live?.start[i] ?? 0) : i)} />;
      })}
    </ScrollView>
  );
}

function StoryTile({ story: s, watched, onPress }: { story: Story; watched: boolean; onPress: () => void }) {
  const t = useTheme();
  const a = useAuthor(s.authorId);
  return (
    <Tap scaleTo={0.94} onPress={onPress} style={styles.tile} accessibilityLabel={`${s.label}'s story${watched ? ', seen' : ''}`}>
      <Octagon photo={a.avatar} initials={a.initials} size={TILE} ring={watched ? 'seen' : 'new'} />
      <Text variant={watched ? 'small' : 'smallStrong'} numberOfLines={1} style={[styles.name, watched && { color: t.textMuted }]}>
        {s.label}
      </Text>
    </Tap>
  );
}

/** Full-screen story player: auto-advances, tap left/right to move, progress bars on top. */
export function StoryViewer({ index, onIndex, onClose }: { index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const live = useLiveStories(false);
  const list = isLive ? (live?.all ?? []) : stories;
  const story = list[Math.min(index, list.length - 1)] ?? EMPTY_STORY;
  const author = useAuthor(story.authorId);
  const progress = useSharedValue(0);
  const cardW = Math.min(width, 420, (height - 40) * (9 / 16));
  const cardH = Math.min(height, cardW * (16 / 9));
  const send = useChats((s) => s.send);
  const openDm = useChats((s) => s.openDm);
  const [reply, setReply] = useState('');
  // Typing a reply pauses the story, like Instagram; it carries on where it stopped.
  const [paused, setPaused] = useState(false);
  const shown = useRef(-1);
  const first = author.name.split(' ')[0];
  const seeStory = useFeed((s) => s.seeStory);

  // Watching a story greys its orbit in the row.
  useEffect(() => {
    if (!story.id) return;
    seeStory(story.id);
    if (isLive) liveFeed.viewStory(story.id);
  }, [story.id, seeStory]);

  useEffect(() => {
    if (shown.current !== index) {
      shown.current = index;
      progress.set(0);
    }
    if (paused) {
      cancelAnimation(progress);
      return;
    }
    const remaining = STORY_MS * (1 - progress.get());
    progress.set(withTiming(1, { duration: remaining, easing: Easing.linear }));
    const timer = setTimeout(() => (index < list.length - 1 ? onIndex(index + 1) : onClose()), remaining);
    return () => clearTimeout(timer);
  }, [index, paused, onIndex, onClose, progress, list.length]);

  /** Story replies and reactions land in the person's DM. */
  const sendToAuthor = (text: string, note: string) => {
    send(openDm(story.authorId), { kind: 'text', text });
    toast(note, '📨');
  };
  const submitReply = () => {
    const value = reply.trim();
    if (!value) return;
    sendToAuthor(`Replied to your story: “${value}”`, `Reply sent to ${first}`);
    setReply('');
    Keyboard.dismiss();
  };

  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={styles.viewer}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close story" />
      {/* Lifts the story so the reply box clears the keyboard on phones. */}
      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'position'} pointerEvents="box-none">
        <Animated.View key={story.id} entering={FadeIn.duration(220)} style={[styles.storyCard, { width: cardW, height: cardH }]}>
          <Photo id={story.photo} requestWidth={Math.round(cardW)} requestHeight={Math.round(cardH)} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
          <LinearGradient colors={['rgba(0,0,0,0.55)', 'transparent', 'transparent', 'rgba(0,0,0,0.6)']} style={StyleSheet.absoluteFill} />

          <View style={styles.bars}>
            {list.map((s, i) => (
              <View key={s.id} style={styles.barTrack}>
                {i < index && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#fff' }]} />}
                {i === index && <Animated.View style={[styles.barFill, bar]} />}
              </View>
            ))}
          </View>

          <View style={styles.storyHead}>
            <Octagon photo={author.avatar} initials={author.initials} size={38} />
            <View style={{ flex: 1 }}>
              <Text variant="smallStrong" style={{ color: '#fff' }}>
                {author.name}
              </Text>
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>
                {isLive ? author.meta : `2h · ${author.meta}`}
              </Text>
            </View>
            <Tap onPress={onClose} accessibilityLabel="Close story" hitSlop={10}>
              <Icon name="close" size={26} tint="#fff" />
            </Tap>
          </View>

          <View style={styles.taps}>
            <Pressable style={{ flex: 1 }} onPress={() => (index > 0 ? onIndex(index - 1) : null)} accessibilityLabel="Previous story" />
            <Pressable style={{ flex: 2 }} onPress={() => (index < list.length - 1 ? onIndex(index + 1) : onClose())} accessibilityLabel="Next story" />
          </View>

          {/* Replies go to the person's DMs, which live mode leaves to the chat engine for now. */}
          {!isLive && (
            <View style={styles.reply}>
              <TextInput
                value={reply}
                onChangeText={setReply}
                onFocus={() => setPaused(true)}
                onBlur={() => setPaused(false)}
                onSubmitEditing={submitReply}
                placeholder={`Reply to ${first}…`}
                placeholderTextColor="rgba(255,255,255,0.8)"
                returnKeyType="send"
                style={styles.replyInput}
              />
              {reply.trim() ? (
                <Tap haptic onPress={submitReply} accessibilityRole="button" accessibilityLabel="Send reply">
                  <Icon name="send" size={24} tint="#fff" />
                </Tap>
              ) : (
                <Tap haptic onPress={() => sendToAuthor('🔥 Reacted to your story', `You reacted to ${first}’s story`)} accessibilityRole="button" accessibilityLabel="React">
                  <Text style={{ fontFamily: fonts.bold, fontSize: 26 }}>🔥</Text>
                </Tap>
              )}
            </View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tile: { width: TILE + 6, alignItems: 'center', gap: 5 },
  add: { position: 'absolute', right: 2, bottom: 2, width: 22, height: 22, borderRadius: 11, borderWidth: 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 12, maxWidth: TILE + 6, textAlign: 'center' },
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
    minWidth: 0,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    paddingHorizontal: 16,
    color: '#fff',
    fontFamily: fonts.medium,
    fontSize: 14,
    outlineWidth: 0,
  },
});
