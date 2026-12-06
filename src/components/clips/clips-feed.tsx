import * as Clipboard from 'expo-clipboard';
import { useEvent } from 'expo';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, SlideInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CampusCamera } from '@/components/camera/campus-camera';
import { ChatPickerModal } from '@/components/chat/chat-picker';
import { Comments } from '@/components/feed/comments-sheet';
import { ReportSheet } from '@/components/report-sheet';
import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { AuthorMark } from '@/components/ui/author-mark';
import { Avatar } from '@/components/ui/avatar';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { clipAsPost, clips, type ClipTopic } from '@/data/clips';
import { following } from '@/data/feed';
import { useVendor } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { isLive } from '@/lib/backend';
import { isMine, liveFeed, mockClipList, useAuthor, useLiveFeed, useLiveFollows, useLiveReel, withMine, type FeedClip } from '@/lib/feed';
import { compact } from '@/lib/format';
import { uploadError, video, VIDEO_MODE } from '@/lib/media';
import '@/lib/web-video';
import { postLink, snippet } from '@/lib/share';
import { useChats } from '@/store/chats';
import { useFeed } from '@/store/feed';
import { useOps } from '@/store/ops';
import { useSettings } from '@/store/settings';
import { fonts, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Topic = 'all' | 'following' | ClipTopic;

const TOPICS: { key: Topic; label: string }[] = [
  { key: 'all', label: 'For you' },
  { key: 'following', label: 'Following' },
  { key: 'food', label: 'Food' },
  { key: 'sports', label: 'Sports' },
  { key: 'music', label: 'Music' },
  { key: 'study', label: 'Study' },
  { key: 'campus', label: 'Campus' },
];

/** Desktop puts the actions beside the video, like TikTok on the web. */
const RAIL_W = 52;
const RAIL_GAP = 14;
/** Comments beside the clip on wide screens. */
const SIDE_W = 380;

const backToFeed = () => (router.canGoBack() ? router.back() : router.replace('/feed'));

/**
 * Stream mode (lib/media/video): sends a recorded clip to the video provider in the background and
 * says when it's live for everyone. The author already sees it, playing from this phone.
 */
async function shareClip(uri: string, caption: string) {
  try {
    const sent = await video.upload({ uri, name: uri.split('/').pop() }, { caption, topics: ['campus'] });
    const done = await video.waitUntilReady(sent.id);
    if (done.status === 'ready') {
      toast('Your clip is live for everyone', '🎬');
      // Live: the reel comes back from the database with your new clip at the top.
      if (isLive) void liveFeed.loadReel('all', 'fresh');
    }
    else if (done.status === 'failed') toast('Your clip couldn’t be processed. Try recording it again.', '⚠️');
  } catch (e) {
    toast(uploadError(e), '⚠️');
  }
}

/**
 * Trends: short campus videos, one per screen, laid out like TikTok — slim tabs on top, the actions
 * in a column, who and what in the corner. Swipe up for the next; only the clip on screen plays
 * (its neighbours load ahead). Comments never cover the video: they sit beside it on wide screens,
 * and on phones the video shrinks into the space above them. Data Saver stops autoplay.
 */
export function ClipsFeed({ start }: { start?: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const { width: windowW } = useWindowDimensions();
  const wide = windowW >= 760;
  const saver = useSettings((s) => s.dataSaver);
  const mine = useFeed((s) => s.myClips);
  const hidden = useFeed((s) => s.hidden);
  const removed = useOps((s) => s.removed);
  const follows = useFeed((s) => s.follows);
  const addClip = useFeed((s) => s.addClip);
  const addPost = useFeed((s) => s.addPost);
  const [topic, setTopic] = useState<Topic>('all');
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  // Browsers only autoplay muted; phones start with sound.
  const [muted, setMuted] = useState(Platform.OS === 'web');
  const [recording, setRecording] = useState(false);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  // Live: the database ranks the reel (campus first, by how much people watch); a shared link's
  // clip leads For you. Mock: the prototype's sample clips.
  const reel = useLiveReel(isLive ? topic : null);
  useLiveFollows(isLive);
  const startClip = useLiveFeed((s) => (isLive && start ? s.clips[start] : undefined));
  useEffect(() => {
    if (isLive && start) void liveFeed.loadClip(start);
  }, [start]);
  const list: FeedClip[] = useMemo(
    () =>
      isLive
        ? [...(startClip && topic === 'all' && !reel.items.some((c) => c.id === startClip.id) ? [startClip] : []), ...reel.items].filter((c) => !hidden[c.id])
        : mockClipList({ mine, clips, hidden, removed, follows, following, topic }),
    [reel.items, startClip, mine, hidden, removed, follows, topic],
  );
  const startAt = Math.max(0, list.findIndex((c) => c.id === start));
  const [index, setIndex] = useState(startAt);
  const current = Math.min(index, Math.max(0, list.length - 1));
  const pageH = box?.h ?? 0;
  const commentsClip = commentsFor ? list.find((c) => c.id === commentsFor) : undefined;
  // Phones: the comments take the lower part and the clip shrinks into the space above them.
  const under = !!commentsClip && !wide;
  const underH = box ? Math.round(box.h * 0.6) : 0;

  // Open at the clip you tapped (once the page knows its size).
  const placed = useRef(false);
  useEffect(() => {
    if (!box || placed.current || list.length === 0) return;
    placed.current = true;
    if (startAt > 0) scroll.current?.scrollTo({ y: startAt * box.h, animated: false });
  }, [box, startAt, list.length]);

  const pickTopic = (next: Topic) => {
    setTopic(next);
    setIndex(0);
    setCommentsFor(null);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const frameW = box ? (isDesktop ? Math.min(box.w - 32 - RAIL_W - RAIL_GAP, Math.round((box.h - 32) * (9 / 16))) : box.w) : 0;
  const frameH = box ? (isDesktop ? box.h - 32 : box.h) : 0;
  // Where the frame starts: the frame and its rail are centred together on desktop.
  const frameLeft = box ? (isDesktop ? (box.w - frameW - RAIL_W - RAIL_GAP) / 2 : 0) : 0;

  return (
    <View style={styles.root}>
      <View style={styles.stage} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {box && (
          <ScrollView
            ref={scroll}
            pagingEnabled
            snapToInterval={pageH}
            decelerationRate="fast"
            scrollEnabled={!under}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={32}
            onScroll={(e) => {
              const i = Math.round(e.nativeEvent.contentOffset.y / pageH);
              if (i !== index) setIndex(i);
              // Live: the next page loads a few clips before the end.
              if (isLive && i >= list.length - 3) reel.more();
            }}>
            {list.map((clip, i) => (
              <View key={clip.id} style={{ height: pageH, alignItems: 'center', justifyContent: 'center' }}>
                <ClipPage
                  clip={clip}
                  active={i === current}
                  near={Math.abs(i - current) <= 1}
                  width={frameW}
                  height={frameH}
                  desktop={isDesktop}
                  muted={muted}
                  onMute={setMuted}
                  autoplay={!saver}
                  quality={isDesktop && !saver ? 'high' : 'low'}
                  insetTop={isDesktop ? 0 : insets.top}
                  insetBottom={isDesktop ? 0 : insets.bottom}
                  commentsOpen={commentsFor === clip.id}
                  onComments={() => setCommentsFor(commentsFor === clip.id ? null : clip.id)}
                  shrinkTo={under && commentsFor === clip.id ? box.h - underH - insets.top - 8 : 0}
                />
              </View>
            ))}
            {list.length === 0 && isLive && (reel.list.loading || !reel.list.loaded) ? (
              <View style={[styles.empty, { height: pageH }]}>
                <Text variant="small" style={{ color: 'rgba(255,255,255,0.7)' }}>
                  Loading videos…
                </Text>
              </View>
            ) : list.length === 0 && (
              <View style={[styles.empty, { height: pageH }]}>
                <Text style={{ fontSize: 40 }}>🎬</Text>
                <Text variant="title" style={{ color: '#fff' }}>
                  No videos here yet
                </Text>
                <Text variant="small" style={{ color: 'rgba(255,255,255,0.7)' }}>
                  Be the first — tap + to post one.
                </Text>
              </View>
            )}
          </ScrollView>
        )}

        {/* TikTok-style chrome: a slim row of text tabs, with back and a new clip at the ends. */}
        {!under && (
          <View
            style={[styles.top, isDesktop && box ? { top: (box.h - frameH) / 2, left: frameLeft, right: undefined, width: frameW, paddingTop: 6 } : { paddingTop: insets.top + 2 }]}
            pointerEvents="box-none">
            <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.45)', 'transparent']} style={StyleSheet.absoluteFill} />
            <Tap onPress={backToFeed} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to the feed" style={styles.iconBtn}>
              <Icon name="chevron-back" size={22} tint="#fff" />
            </Tap>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} style={styles.tabsWrap}>
              {TOPICS.map((tp) => {
                const on = topic === tp.key;
                return (
                  <Tap key={tp.key} scaleTo={0.96} onPress={() => pickTopic(tp.key)} accessibilityRole="tab" aria-selected={on} style={styles.tab}>
                    <Text style={[styles.tabText, on && styles.tabOn]}>{tp.label}</Text>
                    <View style={[styles.tabLine, !on && { opacity: 0 }]} />
                  </Tap>
                );
              })}
            </ScrollView>
            <Tap onPress={() => setRecording(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="New clip" style={styles.iconBtn}>
              <Icon name="add-circle-outline" size={22} tint="#fff" />
            </Tap>
          </View>
        )}
      </View>

      {commentsClip && wide && (
        <Animated.View entering={FadeIn.duration(220)} style={[styles.side, { backgroundColor: t.surfaceSolid, borderLeftColor: t.border }]}>
          <Comments post={clipAsPost(commentsClip)} on="clip" onClose={() => setCommentsFor(null)} />
        </Animated.View>
      )}
      {commentsClip && under && (
        <Animated.View entering={SlideInDown.duration(220)} style={[styles.under, { height: underH, backgroundColor: t.surfaceSolid }]}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
            <Comments post={clipAsPost(commentsClip)} on="clip" onClose={() => setCommentsFor(null)} grabber />
          </KeyboardAvoidingView>
        </Animated.View>
      )}

      <CampusCamera
        visible={recording}
        purpose="clip"
        onClose={() => setRecording(false)}
        onDone={(capture) => {
          setRecording(false);
          if (capture.kind !== 'video') {
            // Live posts need the photo uploaded first, which the feed's composer does.
            if (!isLive) addPost({ text: capture.caption || '📸', media: { kind: 'photo', photos: [capture.uri], filter: capture.filter } });
            toast('Photos go to Posts — switch the camera to Video for a clip', '📸');
            return;
          }
          if (isLive) {
            // Live: the clip reaches everyone (you included) once the video provider has it ready.
            if (VIDEO_MODE !== 'stream') {
              toast('Video uploads aren’t switched on for your campus yet', '🎬');
              return;
            }
            toast('Uploading your clip — it goes live for everyone once it’s ready', '🎬');
            void shareClip(capture.uri, capture.caption);
            return;
          }
          addClip({ caption: capture.caption, video: { low: capture.uri, high: capture.uri } });
          pickTopic('all');
          if (VIDEO_MODE === 'stream') {
            toast('Uploading your clip — it goes live for everyone once it’s ready', '🎬');
            void shareClip(capture.uri, capture.caption);
          } else toast('Your clip is live', '🎬');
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
  desktop,
  muted,
  onMute,
  autoplay,
  quality,
  insetTop,
  insetBottom,
  commentsOpen,
  onComments,
  shrinkTo,
}: {
  clip: FeedClip;
  active: boolean;
  /** The clip on screen and its neighbours load their video; the rest show a still. */
  near: boolean;
  width: number;
  height: number;
  /** Rounded frame, actions beside it. */
  desktop: boolean;
  muted: boolean;
  onMute: (muted: boolean) => void;
  autoplay: boolean;
  quality: 'low' | 'high';
  insetTop: number;
  insetBottom: number;
  commentsOpen: boolean;
  onComments: () => void;
  /** Phones with the comments open: the height the clip shrinks into, above them (0 = full size). */
  shrinkTo: number;
}) {
  const author = useAuthor(clip.authorId);
  const vendor = useVendor(clip.vendorId);
  // Mock keeps your taps in store/feed; a live clip carries them, and liveFeed settles them.
  const savedHere = useFeed((s) => !!s.saved[clip.id]);
  const likedHere = useFeed((s) => !!s.liked[clip.id]);
  const saved = isLive ? !!clip.saved : savedHere;
  const liked = isLive ? !!clip.liked : likedHere;
  const followedHere = useFeed((s) => !!s.follows[clip.authorId]);
  const followedLive = useLiveFeed((s) => isLive && !!s.follows?.[clip.authorId]);
  const myComments = useFeed((s) => s.comments[clip.id]);
  const toggleSaveHere = useFeed((s) => s.toggleSave);
  const toggleLikeHere = useFeed((s) => s.toggleLike);
  const toggleSave = (id: string) => (isLive ? void liveFeed.saveClip(id, !saved) : toggleSaveHere(id));
  const toggleLike = (id: string) => (isLive ? void liveFeed.likeClip(id, !liked) : toggleLikeHere(id));
  const follow = useFeed((s) => s.follow);
  const hide = useFeed((s) => s.hide);
  const send = useChats((s) => s.send);
  // Data Saver: nothing downloads until you tap play.
  const [started, setStarted] = useState(autoplay);
  const [ready, setReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [flash, setFlash] = useState<{ key: number; icon: IconName } | null>(null);
  const [sheet, setSheet] = useState<'menu' | 'send' | 'report' | null>(null);
  const lastTap = useRef(0);
  const followed = isLive ? isMine(clip) || followedLive : clip.authorId === 'me' || following.has(clip.authorId) || followedHere;
  const comments = isLive ? clip.comments : clip.comments + (myComments?.length ?? 0);
  // Live: how long you watched, for Trends' ranking (sent when the clip leaves the screen).
  const durationMs = useRef(0);
  useEffect(() => {
    if (!isLive || !active || !started) return;
    const began = Date.now();
    return () => liveFeed.viewClip(clip.id, Date.now() - began, durationMs.current || undefined);
  }, [active, started, clip.id]);
  const uri = quality === 'high' ? clip.video.high : clip.video.low;
  const shrunk = shrinkTo > 0;

  // The shrink keeps its last size while it animates back to full.
  const [target, setTarget] = useState(shrinkTo || height);
  useOnChange(shrinkTo, (to) => {
    if (to) setTarget(to);
  });
  const k = useSharedValue(0);
  useEffect(() => {
    k.set(withTiming(shrunk ? 1 : 0, { duration: 220, easing: Easing.out(Easing.quad) }));
  }, [shrunk, k]);
  const scale = Math.min(1, target / Math.max(1, height));
  const lift = insetTop + 4 + target / 2 - height / 2;
  const shrinkStyle = useAnimatedStyle(() => ({ transform: [{ translateY: k.value * lift }, { scale: 1 - k.value * (1 - scale) }] }));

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

  // Share and more, in one sheet like TikTok's: send, copy, not interested, report.
  const menu: SheetAction[] = [
    { icon: 'paper-plane-outline', label: 'Send in a chat', onPress: () => setTimeout(() => setSheet('send'), 250) },
    {
      icon: 'link-outline',
      label: 'Copy link',
      onPress: () => {
        Clipboard.setStringAsync(postLink(clip.id));
        if (isLive) void liveFeed.shareClip(clip.id);
        toast('Link copied', '🔗');
      },
    },
    ...(isMine(clip)
      ? []
      : [
          {
            icon: 'eye-off-outline' as IconName,
            label: 'Not interested',
            detail: 'You’ll see fewer videos like this',
            onPress: () => {
              hide(clip.id, 'not-interested');
              if (isLive) void liveFeed.hideClip(clip.id);
            },
          },
          { icon: 'flag-outline' as IconName, label: 'Report', danger: true, onPress: () => setTimeout(() => setSheet('report'), 250) },
        ]),
  ];
  const openMenu = () => setSheet('menu');
  const followNow = () => {
    if (isLive) {
      void liveFeed.follow(clip.authorId, true).then((ok) => ok && toast(`Following ${author.name}`, '✨'));
      return;
    }
    follow(clip.authorId);
    toast(`Following ${author.name}`, '✨');
  };

  const rail = (
    <View style={desktop ? styles.railOut : [styles.rail, { bottom: 72 + insetBottom }]}>
      <View style={styles.avatarWrap}>
        <Avatar photo={author.avatar} initials={author.initials} size={desktop ? 46 : 42} gradient="flame" />
        {!followed && (
          <Tap onPress={followNow} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Follow ${author.name}`} style={styles.plus}>
            <Icon name="add" size={13} tint="#fff" />
          </Tap>
        )}
      </View>
      <Action boxed={desktop} icon="heart" tint={liked ? '#FF3B5C' : '#fff'} label={compact(withMine(clip.likes, clip.liked, liked))} a11y={liked ? 'Unlike' : 'Like'} onPress={() => toggleLike(clip.id)} />
      <Action boxed={desktop} on={commentsOpen} icon="chatbubble-ellipses" label={compact(comments)} a11y={commentsOpen ? 'Hide comments' : 'Comments'} onPress={onComments} />
      <Action
        boxed={desktop}
        icon="bookmark"
        tint={saved ? palette.volt : '#fff'}
        label={saved ? 'Saved' : 'Save'}
        a11y={saved ? 'Remove from saved' : 'Save'}
        onPress={() => {
          toggleSave(clip.id);
          if (!saved) toast('Saved — find it under Saved', '🔖');
        }}
      />
      <Action boxed={desktop} icon="arrow-redo" label={compact(clip.shares)} a11y="Share" onPress={openMenu} />
      {/* The sound, as a still record (no spinning: calm motion). */}
      <View style={styles.disc}>
        <Avatar photo={author.avatar} initials={author.initials} size={desktop ? 26 : 22} gradient="flame" />
      </View>
    </View>
  );

  return (
    <View style={[styles.group, desktop && { gap: RAIL_GAP }]}>
      <Animated.View style={[styles.page, { width, height }, (desktop || shrunk) && styles.rounded, shrinkStyle]}>
        {clip.poster ? (
          <Photo id={clip.poster} requestWidth={Math.round(width)} requestHeight={Math.round(height)} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: '#111' }]} />
        )}
        {/* Keyed by file: on the web a source swap (replace) would start every loaded clip playing. */}
        {near && started && (
          <ClipVideo
            key={uri}
            uri={uri}
            active={active}
            muted={muted}
            onReady={() => setReady(true)}
            onDuration={(ms) => {
              durationMs.current = ms;
            }}
          />
        )}
        {/* The still covers the player until its first frame is ready. */}
        {near && started && !ready && clip.poster && (
          <Photo id={clip.poster} requestWidth={Math.round(width)} requestHeight={Math.round(height)} style={StyleSheet.absoluteFill} fallbackGradient="ember" />
        )}

        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityLabel={shrunk ? 'Close comments' : muted ? 'Tap for sound' : 'Tap to mute'}
          delayLongPress={350}
          onLongPress={() => {
            longPressHaptic();
            openMenu();
          }}
          {...contextMenu(openMenu)}
          onPress={() => {
            // Shrunk above the comments: a tap on the clip closes them.
            if (shrunk) return onComments();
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

        {!shrunk && (
          <>
            <LinearGradient pointerEvents="none" colors={['transparent', 'rgba(0,0,0,0.55)']} style={[styles.shade, { bottom: 0, height: 220 + insetBottom }]} />
            {!started && (
              <View pointerEvents="none" style={styles.center}>
                <View style={styles.play}>
                  <Icon name="play" size={26} tint="#fff" />
                </View>
                <Text style={styles.saverNote}>Data Saver · tap to play (about 1 MB)</Text>
              </View>
            )}
            {flash && (
              <Animated.View key={flash.key} entering={FadeIn.duration(120)} exiting={FadeOut.duration(250)} pointerEvents="none" style={styles.center}>
                <View style={[styles.flash, flash.icon === 'heart' && { backgroundColor: 'transparent' }]}>
                  <Icon name={flash.icon} size={flash.icon === 'heart' ? 84 : 24} tint={flash.icon === 'heart' ? '#FF3B5C' : '#fff'} />
                </View>
              </Animated.View>
            )}
            {muted && started && active && !flash && (
              <View pointerEvents="none" style={[styles.soundHint, { top: insetTop + 52 }]}>
                <Icon name="volume-mute" size={12} tint="#fff" />
                <Text style={styles.hintText}>Tap for sound</Text>
              </View>
            )}

            {!desktop && rail}

            {/* Bottom left: who, what, the sound, and the store for a vendor's clip. */}
            <View style={[styles.info, { bottom: 14 + insetBottom, right: desktop ? 14 : 72 }]} pointerEvents="box-none">
              <View style={styles.inline}>
                <Text numberOfLines={1} style={styles.handle}>
                  {isMine(clip) ? 'You' : author.handle || author.name}
                </Text>
                <AuthorMark author={author} size={13} />
                {!followed && desktop && (
                  <Tap onPress={followNow} accessibilityRole="button" style={styles.follow}>
                    <Text style={styles.followText}>Follow</Text>
                  </Tap>
                )}
              </View>
              {!!clip.caption && (
                <Text onPress={() => setExpanded(!expanded)} numberOfLines={expanded ? 8 : 2} style={styles.caption}>
                  {clip.caption}
                </Text>
              )}
              <View style={styles.inline}>
                <Icon name="musical-notes" size={11} tint="#fff" />
                <Text numberOfLines={1} style={styles.sound}>
                  {clip.sound}
                </Text>
              </View>
              {vendor && (
                <Tap onPress={() => router.push({ pathname: '/vendor/[id]', params: { id: vendor.id } })} accessibilityRole="button" style={styles.order}>
                  <Icon name="bag-handle" size={12} tint="#0D0C1D" />
                  <Text style={styles.orderText} numberOfLines={1}>
                    Order · {vendor.name}
                  </Text>
                </Tap>
              )}
            </View>
          </>
        )}
      </Animated.View>

      {desktop && rail}

      {sheet === 'send' && (
        <ChatPickerModal
          title="Send to…"
          onClose={() => setSheet(null)}
          onPick={(chatId) => {
            send(chatId, { kind: 'text', text: `🎬 ${author.name}: “${snippet(clip.caption)}”\n${postLink(clip.id)}` });
            if (isLive) void liveFeed.shareClip(clip.id);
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
        target={{ kind: 'clip', targetId: clip.id, excerpt: `“${snippet(clip.caption)}”` }}
        onReport={(reason) => {
          hide(clip.id, 'reported');
          if (isLive) void liveFeed.reportClip(clip.id, reason);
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
function ClipVideo({ uri, active, muted, onReady, onDuration }: { uri: string; active: boolean; muted: boolean; onReady: () => void; onDuration?: (ms: number) => void }) {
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
  const known = time && player.duration > 0 ? Math.round(player.duration * 1000) : 0;
  useEffect(() => {
    if (known) onDuration?.(known);
  }, [known, onDuration]);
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

/** One button in the actions column: a plain icon over the video, or a round button beside it (desktop). */
function Action({ icon, label, a11y, onPress, tint = '#fff', boxed, on }: { icon: IconName; label: string; a11y: string; onPress: () => void; tint?: string; boxed?: boolean; on?: boolean }) {
  const t = useTheme();
  return (
    <Tap scaleTo={0.88} onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} aria-selected={on ? true : undefined} style={styles.action}>
      {boxed ? (
        <View style={[styles.boxed, { backgroundColor: on ? t.primary : 'rgba(255,255,255,0.12)' }]}>
          <Icon name={icon} size={21} tint={tint} />
        </View>
      ) : (
        <Icon name={icon} size={27} tint={on ? palette.volt : tint} />
      )}
      {!!label && <Text style={styles.actionText}>{label}</Text>}
    </Tap>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: '#000' },
  stage: { flex: 1 },
  group: { flexDirection: 'row', alignItems: 'flex-end' },
  page: { overflow: 'hidden', backgroundColor: '#000' },
  rounded: { borderRadius: radius.xl },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingBottom: 6 },
  iconBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  tabsWrap: { flex: 1, flexGrow: 1 },
  tabs: { flexGrow: 1, justifyContent: 'center', gap: 14, paddingHorizontal: 6 },
  tab: { alignItems: 'center', gap: 3, paddingTop: 4 },
  tabText: { color: 'rgba(255,255,255,0.68)', fontFamily: fonts.semibold, fontSize: 14, ...shadow },
  tabOn: { color: '#fff', fontFamily: fonts.bold },
  tabLine: { width: 18, height: 2, borderRadius: 1, backgroundColor: '#fff' },
  shade: { position: 'absolute', left: 0, right: 0 },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10 },
  play: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', paddingLeft: 4, backgroundColor: 'rgba(255,90,31,0.9)' },
  saverNote: { color: '#fff', fontFamily: fonts.semibold, fontSize: 12, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, overflow: 'hidden' },
  flash: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  soundHint: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.4)' },
  hintText: { color: '#fff', fontFamily: fonts.semibold, fontSize: 11 },
  rail: { position: 'absolute', right: 8, alignItems: 'center', gap: 14 },
  railOut: { width: RAIL_W, alignItems: 'center', gap: 14, paddingBottom: 4 },
  avatarWrap: { marginBottom: 6 },
  plus: { position: 'absolute', bottom: -8, alignSelf: 'center', width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.ember },
  action: { alignItems: 'center', gap: 2, minWidth: 44 },
  boxed: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  actionText: { color: '#fff', fontFamily: fonts.semibold, fontSize: 11, ...shadow },
  disc: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1D1B2A', borderWidth: 5, borderColor: '#2A2838', marginTop: 2 },
  info: { position: 'absolute', left: 12, gap: 5 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  handle: { color: '#fff', fontFamily: fonts.bold, fontSize: 15, flexShrink: 1, ...shadow },
  follow: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.8)' },
  followText: { color: '#fff', fontFamily: fonts.bold, fontSize: 11 },
  caption: { color: '#fff', fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, ...shadow },
  sound: { color: 'rgba(255,255,255,0.92)', fontFamily: fonts.medium, fontSize: 12, flexShrink: 1, ...shadow },
  order: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: palette.volt, marginTop: 2 },
  orderText: { color: '#0D0C1D', fontFamily: fonts.bold, fontSize: 12 },
  side: { width: SIDE_W, borderLeftWidth: StyleSheet.hairlineWidth },
  under: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, overflow: 'hidden' },
  // A web <video> keeps its own size unless it's given one: insets alone don't stretch it.
  video: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: 'rgba(255,255,255,0.25)' },
  bar: { height: '100%', backgroundColor: '#fff' },
});
