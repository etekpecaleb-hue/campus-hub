import * as Clipboard from 'expo-clipboard';
import { useEvent } from 'expo';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CampusCamera } from '@/components/camera/campus-camera';
import { ChatPickerModal } from '@/components/chat/chat-picker';
import { CommentsSheet } from '@/components/feed/comments-sheet';
import { ReportSheet } from '@/components/report-sheet';
import { ActionSheet, longPressHaptic } from '@/components/ui/action-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { clipAsPost, clips, type Clip, type ClipTopic } from '@/data/clips';
import { authors, following } from '@/data/feed';
import { vendorById } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { compact } from '@/lib/format';
import { postLink, snippet } from '@/lib/share';
import { useChats } from '@/store/chats';
import { useFeed } from '@/store/feed';
import { useSettings } from '@/store/settings';
import { fonts, palette, radius } from '@/theme/tokens';

type Topic = 'all' | 'following' | ClipTopic;

const TOPICS: { key: Topic; label: string }[] = [
  { key: 'all', label: 'For you' },
  { key: 'following', label: 'Following' },
  { key: 'food', label: 'Food' },
  { key: 'sports', label: 'Sports' },
  { key: 'music', label: 'Music & dance' },
  { key: 'study', label: 'Study' },
  { key: 'campus', label: 'Campus life' },
];

const backToFeed = () => (router.canGoBack() ? router.back() : router.replace('/feed'));

// expo-video's web player doesn't catch play()'s promise, so a clip scrolled away (or swapped for a
// sharper file) before it starts logs "play() request was interrupted". That's normal in a feed.
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (e) => {
    const reason: unknown = e.reason;
    if (reason instanceof DOMException && reason.name === 'AbortError' && reason.message.includes('play()')) e.preventDefault();
  });
}

/**
 * Clips: short campus videos, one per screen. Swipe up for the next; only the clip on screen plays
 * (the ones either side load ahead). Tap for sound, double-tap to like. Data Saver stops autoplay,
 * and phones get the light 360p file.
 */
export function ClipsFeed({ start }: { start?: string }) {
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const saver = useSettings((s) => s.dataSaver);
  const mine = useFeed((s) => s.myClips);
  const hidden = useFeed((s) => s.hidden);
  const follows = useFeed((s) => s.follows);
  const addClip = useFeed((s) => s.addClip);
  const addPost = useFeed((s) => s.addPost);
  const [topic, setTopic] = useState<Topic>('all');
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  // Browsers only autoplay muted; phones start with sound.
  const [muted, setMuted] = useState(Platform.OS === 'web');
  const [recording, setRecording] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);

  const list = useMemo(
    () =>
      [...mine, ...clips].filter(
        (c) => !hidden[c.id] && (topic === 'all' || (topic === 'following' ? following.has(c.authorId) || !!follows[c.authorId] : c.topics.includes(topic))),
      ),
    [mine, hidden, follows, topic],
  );
  const startAt = Math.max(0, list.findIndex((c) => c.id === start));
  const [index, setIndex] = useState(startAt);
  const current = Math.min(index, Math.max(0, list.length - 1));
  const pageH = box?.h ?? 0;

  // Open at the clip you tapped (once the page knows its size).
  const placed = useRef(false);
  useEffect(() => {
    if (!box || placed.current) return;
    placed.current = true;
    if (startAt > 0) scroll.current?.scrollTo({ y: startAt * box.h, animated: false });
  }, [box, startAt]);

  const pickTopic = (next: Topic) => {
    setTopic(next);
    setIndex(0);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const frameW = box ? (isDesktop ? Math.min(box.w - 32, Math.round((box.h - 32) * (9 / 16))) : box.w) : 0;
  const frameH = box ? (isDesktop ? box.h - 32 : box.h) : 0;

  return (
    <View style={styles.root} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {box && (
        <ScrollView
          ref={scroll}
          pagingEnabled
          snapToInterval={pageH}
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={32}
          onScroll={(e) => {
            const i = Math.round(e.nativeEvent.contentOffset.y / pageH);
            if (i !== index) setIndex(i);
          }}>
          {list.map((clip, i) => (
            <View key={clip.id} style={{ height: pageH, alignItems: 'center', justifyContent: 'center' }}>
              <ClipPage
                clip={clip}
                active={i === current}
                near={Math.abs(i - current) <= 1}
                width={frameW}
                height={frameH}
                rounded={isDesktop}
                muted={muted}
                onMute={setMuted}
                autoplay={!saver}
                quality={isDesktop && !saver ? 'high' : 'low'}
                insetTop={isDesktop ? 0 : insets.top}
                insetBottom={isDesktop ? 0 : insets.bottom}
              />
            </View>
          ))}
          {list.length === 0 && (
            <View style={[styles.empty, { height: pageH }]}>
              <Text style={{ fontSize: 40 }}>🎬</Text>
              <Text variant="title" style={{ color: '#fff' }}>
                No clips here yet
              </Text>
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.7)' }}>
                Be the first — tap + to post one.
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      {/* Chrome over the clips: back to Posts, filters and a new clip. */}
      <View
        style={[
          styles.top,
          // On desktop the chrome sits inside the centred frame, not across the whole page.
          isDesktop && box ? { top: (box.h - frameH) / 2, left: (box.w - frameW) / 2, right: undefined, width: frameW, paddingTop: 12 } : { paddingTop: insets.top + 6 },
        ]}
        pointerEvents="box-none">
        <View style={styles.topRow} pointerEvents="box-none">
          <RoundButton icon="chevron-back" label="Back to the feed" onPress={backToFeed} />
          <View style={styles.switch}>
            <Tap onPress={backToFeed} accessibilityRole="button" accessibilityLabel="Posts" hitSlop={8}>
              <Text style={styles.switchOff}>Posts</Text>
            </Tap>
            <Text style={styles.switchOn}>Clips</Text>
          </View>
          <RoundButton icon="add" label="New clip" onPress={() => setRecording(true)} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topics} style={{ flexGrow: 0 }}>
          {TOPICS.map((tp) => {
            const on = topic === tp.key;
            return (
              <Tap key={tp.key} onPress={() => pickTopic(tp.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.topic, on && styles.topicOn]}>
                <Text variant="smallStrong" style={{ color: on ? '#0D0C1D' : '#fff', fontSize: 12 }}>
                  {tp.label}
                </Text>
              </Tap>
            );
          })}
        </ScrollView>
      </View>

      <CampusCamera
        visible={recording}
        purpose="clip"
        onClose={() => setRecording(false)}
        onDone={(capture) => {
          setRecording(false);
          if (capture.kind !== 'video') {
            addPost({ text: capture.caption || '📸', media: { kind: 'photo', photos: [capture.uri], filter: capture.filter } });
            toast('Photos go to Posts — switch the camera to Video for a clip', '📸');
            return;
          }
          addClip({ caption: capture.caption, video: { low: capture.uri, high: capture.uri } });
          pickTopic('all');
          toast('Your clip is live', '🎬');
        }}
      />
    </View>
  );
}

function ClipPage({
  clip,
  active,
  near,
  width,
  height,
  rounded,
  muted,
  onMute,
  autoplay,
  quality,
  insetTop,
  insetBottom,
}: {
  clip: Clip;
  active: boolean;
  /** The clip on screen and its neighbours load their video; the rest show a still. */
  near: boolean;
  width: number;
  height: number;
  rounded: boolean;
  muted: boolean;
  onMute: (muted: boolean) => void;
  autoplay: boolean;
  quality: 'low' | 'high';
  insetTop: number;
  insetBottom: number;
}) {
  const author = authors[clip.authorId];
  const vendor = clip.vendorId ? vendorById(clip.vendorId) : undefined;
  const saved = useFeed((s) => !!s.saved[clip.id]);
  const liked = useFeed((s) => !!s.liked[clip.id]);
  const followedHere = useFeed((s) => !!s.follows[clip.authorId]);
  const myComments = useFeed((s) => s.comments[clip.id]);
  const toggleSave = useFeed((s) => s.toggleSave);
  const toggleLike = useFeed((s) => s.toggleLike);
  const follow = useFeed((s) => s.follow);
  const hide = useFeed((s) => s.hide);
  const send = useChats((s) => s.send);
  // Data Saver: nothing downloads until you tap play.
  const [started, setStarted] = useState(autoplay);
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState<{ key: number; icon: IconName } | null>(null);
  const [sheet, setSheet] = useState<'comments' | 'share' | 'menu' | 'report' | null>(null);
  const lastTap = useRef(0);
  const followed = clip.authorId === 'me' || following.has(clip.authorId) || followedHere;
  const comments = clip.comments + (myComments?.length ?? 0);

  const uri = quality === 'high' ? clip.video.high : clip.video.low;

  // Scrolled far away: the video is dropped, so show the still again when it comes back.
  useOnChange(near, (isNear) => {
    if (!isNear) setReady(false);
  });
  // A different file (Data Saver or window size changed): the still covers until it's ready.
  useOnChange(uri, () => setReady(false));
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 700);
    return () => clearTimeout(timer);
  }, [flash]);

  const menu = [
    {
      icon: 'link-outline' as IconName,
      label: 'Copy link',
      onPress: () => {
        Clipboard.setStringAsync(postLink(clip.id));
        toast('Link copied', '🔗');
      },
    },
    ...(clip.authorId === 'me'
      ? []
      : [
          { icon: 'eye-off-outline' as IconName, label: 'Not interested', detail: 'You’ll see fewer clips like this', onPress: () => hide(clip.id, 'not-interested') },
          { icon: 'flag-outline' as IconName, label: 'Report', danger: true, onPress: () => setTimeout(() => setSheet('report'), 250) },
        ]),
  ];

  return (
    <View style={[styles.page, { width, height }, rounded && styles.rounded]}>
      {clip.poster ? (
        <Photo id={clip.poster} requestWidth={Math.round(width)} requestHeight={Math.round(height)} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#111' }]} />
      )}
      {/* Keyed by file: on the web a source swap (replace) would start every loaded clip playing. */}
      {near && started && <ClipVideo key={uri} uri={uri} active={active} muted={muted} onReady={() => setReady(true)} />}
      {/* The still covers the player until its first frame is ready. */}
      {near && started && !ready && clip.poster && (
        <Photo id={clip.poster} requestWidth={Math.round(width)} requestHeight={Math.round(height)} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
      )}

      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityLabel={muted ? 'Tap for sound' : 'Tap to mute'}
        onLongPress={() => {
          longPressHaptic();
          setSheet('menu');
        }}
        onPress={() => {
          if (!started) {
            setStarted(true);
            return;
          }
          const now = Date.now();
          const double = now - lastTap.current < 300;
          lastTap.current = double ? 0 : now;
          // A tap mutes or unmutes; a second tap straight after puts it back and likes instead.
          onMute(!muted);
          if (double) {
            if (!liked) toggleLike(clip.id);
            setFlash({ key: now, icon: 'heart' });
          } else setFlash({ key: now, icon: muted ? 'volume-high' : 'volume-mute' });
        }}
      />

      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.5)', 'transparent']} style={[styles.shade, { top: 0, height: 140 + insetTop }]} />
      <LinearGradient pointerEvents="none" colors={['transparent', 'rgba(0,0,0,0.7)']} style={[styles.shade, { bottom: 0, height: 260 + insetBottom }]} />

      {!started && (
        <View pointerEvents="none" style={styles.center}>
          <View style={styles.play}>
            <Icon name="play" size={34} tint="#fff" />
          </View>
          <Text variant="smallStrong" style={styles.saverNote}>
            Data Saver is on · tap to play (about 1 MB)
          </Text>
        </View>
      )}
      {flash && (
        <Animated.View key={flash.key} entering={FadeIn.duration(120)} exiting={FadeOut.duration(250)} pointerEvents="none" style={styles.center}>
          <View style={[styles.flash, flash.icon === 'heart' && { backgroundColor: 'transparent' }]}>
            <Icon name={flash.icon} size={flash.icon === 'heart' ? 96 : 30} tint={flash.icon === 'heart' ? '#FF3B5C' : '#fff'} />
          </View>
        </Animated.View>
      )}
      {muted && started && active && !flash && (
        <View pointerEvents="none" style={[styles.soundHint, { top: insetTop + 104 }]}>
          <Icon name="volume-mute" size={14} tint="#fff" />
          <Text variant="smallStrong" style={{ color: '#fff', fontSize: 12 }}>
            Tap for sound
          </Text>
        </View>
      )}

      {/* Right: like, comments, save, send, more. */}
      <View style={[styles.actions, { bottom: 96 + insetBottom }]}>
        <Action icon={liked ? 'heart' : 'heart-outline'} tint={liked ? '#FF3B5C' : '#fff'} label={compact(clip.likes + (liked ? 1 : 0))} a11y={liked ? 'Unlike' : 'Like'} onPress={() => toggleLike(clip.id)} />
        <Action icon="chatbubble-ellipses" label={compact(comments)} a11y="Comments" onPress={() => setSheet('comments')} />
        <Action
          icon={saved ? 'bookmark' : 'bookmark-outline'}
          tint={saved ? palette.volt : '#fff'}
          label={saved ? 'Saved' : 'Save'}
          a11y={saved ? 'Remove from saved' : 'Save'}
          onPress={() => {
            toggleSave(clip.id);
            if (!saved) toast('Saved — find it under Saved', '🔖');
          }}
        />
        <Action icon="paper-plane" label={compact(clip.shares)} a11y="Send in a chat" onPress={() => setSheet('share')} />
        <Action icon="ellipsis-horizontal" label="" a11y="More" onPress={() => setSheet('menu')} />
      </View>

      {/* Bottom: who, caption, sound, and the store for a vendor's clip. */}
      <View style={[styles.info, { bottom: 18 + insetBottom }]} pointerEvents="box-none">
        <View style={styles.inline}>
          <Avatar photo={author.avatar} initials={author.initials} size={36} gradient="flame" />
          <Text variant="title" numberOfLines={1} style={{ color: '#fff', flexShrink: 1 }}>
            {clip.authorId === 'me' ? 'You' : author.name}
          </Text>
          {!followed && (
            <Tap
              onPress={() => {
                follow(clip.authorId);
                toast(`Following ${author.name}`, '✨');
              }}
              accessibilityRole="button"
              style={styles.follow}>
              <Text variant="smallStrong" style={{ color: '#fff', fontSize: 12 }}>
                Follow
              </Text>
            </Tap>
          )}
        </View>
        {!!clip.caption && (
          <Text numberOfLines={3} style={styles.caption}>
            {clip.caption}
          </Text>
        )}
        <View style={styles.inline}>
          <Icon name="musical-notes" size={14} tint="#fff" />
          <Text variant="small" numberOfLines={1} style={{ color: 'rgba(255,255,255,0.9)', flexShrink: 1 }}>
            {clip.sound}
            {clip.views ? ` · ${compact(clip.views)} views` : ''}
          </Text>
        </View>
        {vendor && (
          <Tap onPress={() => router.push({ pathname: '/vendor/[id]', params: { id: vendor.id } })} accessibilityRole="button" style={styles.order}>
            <Icon name="bag-handle" size={16} tint="#0D0C1D" />
            <Text variant="smallStrong" style={{ color: '#0D0C1D' }}>
              Order from {vendor.name}
            </Text>
          </Tap>
        )}
      </View>

      {sheet === 'comments' && <CommentsSheet post={clipAsPost(clip)} onClose={() => setSheet(null)} />}
      {sheet === 'share' && (
        <ChatPickerModal
          title="Send to…"
          onClose={() => setSheet(null)}
          onPick={(chatId) => {
            send(chatId, { kind: 'text', text: `🎬 ${author.name}: “${snippet(clip.caption)}”\n${postLink(clip.id)}` });
            setSheet(null);
            toast('Sent', '📨');
          }}
        />
      )}
      <ActionSheet visible={sheet === 'menu'} onClose={() => setSheet(null)} actions={menu} />
      <ReportSheet
        visible={sheet === 'report'}
        onClose={() => setSheet(null)}
        who={author.name}
        onReport={() => {
          hide(clip.id, 'reported');
          toast('Thanks — campus safety reviews reports within 24 hours', '🛡️');
        }}
      />
    </View>
  );
}

/** The player is a native object: its settings are written, not re-rendered. */
function setMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

/** The player itself, only mounted for clips on or next to the screen. */
function ClipVideo({ uri, active, muted, onReady }: { uri: string; active: boolean; muted: boolean; onReady: () => void }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
    p.timeUpdateEventInterval = 0.25;
  });
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);
  useEffect(() => setMuted(player, muted), [muted, player]);
  const time = useEvent(player, 'timeUpdate');
  const progress = time && player.duration > 0 ? Math.min(1, time.currentTime / player.duration) : 0;
  return (
    <>
      <VideoView player={player} style={styles.video} contentFit="cover" nativeControls={false} playsInline onFirstFrameRender={onReady} />
      {active && (
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.bar, { width: `${progress * 100}%` }]} />
        </View>
      )}
    </>
  );
}

function Action({ icon, label, a11y, onPress, tint = '#fff' }: { icon: IconName; label: string; a11y: string; onPress: () => void; tint?: string }) {
  return (
    <Tap scaleTo={0.88} onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} style={styles.action}>
      <Icon name={icon} size={30} tint={tint} />
      {!!label && (
        <Text variant="smallStrong" style={{ color: '#fff', fontSize: 12 }}>
          {label}
        </Text>
      )}
    </Tap>
  );
}

function RoundButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.round}>
      <Icon name={icon} size={22} tint="#fff" />
    </Tap>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  page: { overflow: 'hidden', backgroundColor: '#000' },
  rounded: { borderRadius: radius.xl },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, gap: 10 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  switchOff: { color: 'rgba(255,255,255,0.65)', fontFamily: fonts.bold, fontSize: 17 },
  switchOn: { color: '#fff', fontFamily: fonts.extrabold, fontSize: 17, borderBottomWidth: 2, borderBottomColor: '#fff', paddingBottom: 2 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  topics: { gap: 8, paddingHorizontal: 14 },
  topic: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.16)' },
  topicOn: { backgroundColor: '#fff' },
  shade: { position: 'absolute', left: 0, right: 0 },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12 },
  play: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', paddingLeft: 5, backgroundColor: 'rgba(255,90,31,0.9)' },
  saverNote: { color: '#fff', backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, overflow: 'hidden' },
  flash: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  soundHint: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.45)' },
  actions: { position: 'absolute', right: 10, alignItems: 'center', gap: 18 },
  action: { alignItems: 'center', gap: 3, minWidth: 48 },
  info: { position: 'absolute', left: 14, right: 84, gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  follow: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 1, borderColor: '#fff' },
  caption: { color: '#fff', fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  order: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: palette.volt },
  // A web <video> keeps its own size unless it's given one: insets alone don't stretch it.
  video: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  bar: { height: '100%', backgroundColor: '#fff' },
});
