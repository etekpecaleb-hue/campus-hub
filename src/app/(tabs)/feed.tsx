import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { Composer } from '@/components/feed/composer';
import { HiddenPostCard, PostCard } from '@/components/feed/post-card';
import { StoriesRow, StoryViewer } from '@/components/feed/stories';
import { FollowCard, HotNowCard, TrendingCard, TrendingChips } from '@/components/feed/trending';
import type { Capture } from '@/components/camera/campus-camera';
import { ProfileButton } from '@/components/profile-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { CircleButton, Screen } from '@/components/ui/layout';
import { Segmented } from '@/components/ui/segmented';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { following, posts } from '@/data/feed';
import { SideRail } from '@/components/web/side-rail';
import { useFeature } from '@/hooks/use-feature';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { isLive } from '@/lib/backend';
import { listKey, liveFeed, mockFeedList, useLivePosts, type FeedPost } from '@/lib/feed';
import { useFeed } from '@/store/feed';
import { useOps } from '@/store/ops';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Tab = 'foryou' | 'trending' | 'spaces' | 'following';


export default function FeedScreen() {
  const t = useTheme();
  const { isDesktop, isWide, bottomSpace } = useLayout();
  // CaChi HQ can switch Trends off per campus: its buttons go with it.
  const trends = useFeature('trends');
  const params = useLocalSearchParams<{ tag?: string; saved?: string }>();
  const [tab, setTab] = useState<Tab>('foryou');
  const [tag, setTag] = useState<string | undefined>(params.tag);
  // Saved posts reuse the feed: the profile links here with ?saved=1.
  const [savedOnly, setSavedOnly] = useState(params.saved === '1');
  const mine = useFeed((s) => s.mine);
  const savedIds = useFeed((s) => s.saved);
  const hidden = useFeed((s) => s.hidden);
  const muted = useFeed((s) => s.mutedAuthors);
  const unhide = useFeed((s) => s.unhide);
  // Taken down by Campus Hub's team (ops console → Reports).
  const removed = useOps((s) => s.removed);

  useOnChange(params.saved, (next) => {
    if (next === '1') setSavedOnly(true);
  });

  // Hashtags and search results link here with ?tag=.
  useOnChange(params.tag, (next) => {
    if (next) {
      setTag(next);
      setTab('foryou');
    }
  });
  const addPost = useFeed((s) => s.addPost);
  const [story, setStory] = useState<number | null>(null);
  const closeStory = useCallback(() => setStory(null), []);

  // Live: the database ranks and pages each list (lib/feed). Mock: the prototype's sample feed.
  const live = useLivePosts(isLive ? listKey({ tab, tag, savedOnly }) : null);
  const list: FeedPost[] = useMemo(
    () =>
      isLive
        ? live.items.filter((p) => !muted[p.authorId] && (!savedOnly || p.saved))
        : mockFeedList({ mine, posts, muted, removed, saved: savedIds, savedOnly, tab, tag, following }),
    [live.items, tab, tag, mine, muted, removed, savedOnly, savedIds],
  );
  // Live: what to show while a list loads, fails or is switched off by CaChi HQ.
  const liveNote = !isLive
    ? null
    : list.length === 0 && (live.list.loading || !live.list.loaded)
      ? 'loading'
      : list.length === 0 && live.list.off
        ? 'off'
        : list.length === 0 && live.list.error
          ? 'error'
          : list.length > 0 && live.list.next
            ? 'more'
            : null;
  // Live: the next page loads as you near the end (or with Show more).
  const onScroll = isLive
    ? (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
        if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 800) live.more();
      }
    : undefined;

  const onTag = (next: string) => setTag((prev) => (prev === next ? undefined : next));
  const onPost = (text: string, photo?: Capture) => {
    const tags = photo?.stickers.map((s) => s.label).join('  ');
    if (isLive) {
      // The photo is already uploaded (the composer hands over its media ref).
      const body = [text, tags].filter(Boolean).join('\n');
      return liveFeed.createPost({ text: body, photos: photo ? [photo.uri] : undefined, filter: photo?.filter }).then((made) => {
        if (!made) return false;
        setTab('foryou');
        setTag(undefined);
        toast('Posted to the campus feed', '🎉');
        return true;
      });
    }
    addPost({
      text: [text, tags].filter(Boolean).join('\n') || '📸',
      media: photo
        ? { kind: photo.kind === 'video' ? 'video' : 'photo', photos: [photo.uri], duration: photo.kind === 'video' ? '0:15' : undefined, filter: photo.filter }
        : undefined,
    });
    setTab('foryou');
    setTag(undefined);
    toast('Posted to the campus feed', '🎉');
  };

  const tabs = (
    <Segmented<Tab>
      value={tab}
      onChange={setTab}
      options={[
        { key: 'foryou', label: 'For you' },
        { key: 'trending', label: 'Trending', icon: 'flame' },
        { key: 'spaces', label: 'Spaces' },
        { key: 'following', label: 'Following' },
      ]}
    />
  );

  const tagBanner = tag ? (
    <Animated.View entering={FadeIn} style={[styles.tagBanner, { backgroundColor: t.primarySoft }]}>
      <Icon name="flame" size={16} color="primary" />
      <Text variant="smallStrong" style={{ flex: 1 }}>
        Showing posts with <Text variant="smallStrong" color="primary">{tag}</Text>
      </Text>
      <Tap onPress={() => setTag(undefined)} accessibilityLabel="Clear hashtag filter" hitSlop={8}>
        <Icon name="close-circle" size={20} color="primary" />
      </Tap>
    </Animated.View>
  ) : null;

  const savedBanner = (
    <Animated.View entering={FadeIn} style={[styles.tagBanner, { backgroundColor: t.primarySoft }]}>
      <Icon name="bookmark" size={16} color="primary" />
      <Text variant="smallStrong" style={{ flex: 1 }}>
        Your saved posts · {list.length}
      </Text>
      <Tap onPress={() => setSavedOnly(false)} accessibilityLabel="Back to the feed" hitSlop={8}>
        <Icon name="close-circle" size={20} color="primary" />
      </Tap>
    </Animated.View>
  );

  // Only the slim title stays fixed; in Saved, the tabs and hashtags step aside.
  const filters = savedOnly ? (
    savedBanner
  ) : (
    <>
      {tabs}
      {tagBanner}
    </>
  );

  const feed = (
    <>
      {list.map((p, i) => (
        <Animated.View key={`${savedOnly ? 'saved' : tab}-${tag}-${p.id}`} entering={FadeInDown.delay(Math.min(i, 5) * 60).duration(220)}>
          {hidden[p.id] ? (
            <HiddenPostCard
              reason={hidden[p.id]}
              onUndo={() => {
                unhide(p.id);
                if (isLive) void liveFeed.hidePost(p.id, false);
              }}
            />
          ) : (
            <PostCard post={p} onTag={onTag} />
          )}
        </Animated.View>
      ))}
      {liveNote === 'loading' || (liveNote === 'more' && live.list.loading) ? (
        <View style={styles.end}>
          <Text variant="small" color="textFaint">
            {liveNote === 'loading' ? 'Loading the feed…' : 'Loading more…'}
          </Text>
        </View>
      ) : liveNote === 'more' ? (
        <View style={styles.end}>
          <Button title="Show more" size="sm" variant="secondary" onPress={live.more} />
        </View>
      ) : liveNote === 'off' ? (
        <View style={styles.end}>
          <Text style={{ fontSize: 40 }}>🌙</Text>
          <Text variant="title">The feed is resting</Text>
          <Text variant="small" color="textMuted" center>
            It’s switched off on your campus for now.
          </Text>
        </View>
      ) : liveNote === 'error' ? (
        <View style={styles.end}>
          <Text style={{ fontSize: 40 }}>📡</Text>
          <Text variant="title">Couldn’t load the feed</Text>
          <Button title="Try again" size="sm" variant="secondary" onPress={live.refresh} />
        </View>
      ) : list.length === 0 && savedOnly ? (
        <View style={styles.end}>
          <Text style={{ fontSize: 40 }}>🔖</Text>
          <Text variant="title">Nothing saved yet</Text>
          <Text variant="small" color="textMuted" center>
            Tap the bookmark on a post, or long-press it, to keep it here.
          </Text>
        </View>
      ) : list.length === 0 ? (
        <View style={styles.end}>
          <Text style={{ fontSize: 40 }}>🌱</Text>
          <Text variant="title">Nothing here yet</Text>
          <Text variant="small" color="textMuted" center>
            Be the first to post about it.
          </Text>
        </View>
      ) : (
        <View style={styles.end}>
          <Text variant="small" color="textFaint">
            You’re all caught up ✨
          </Text>
        </View>
      )}
    </>
  );

  const viewer = story !== null ? <StoryViewer index={story} onIndex={setStory} onClose={closeStory} /> : null;

  if (isDesktop) {
    return (
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.deskScroll} onScroll={onScroll} scrollEventThrottle={isLive ? 200 : undefined}>
          <View style={styles.deskColumn}>
            <View style={styles.titleRow}>
              <View style={{ gap: 2 }}>
                <Text variant="caption" color="textMuted">
                  What’s happening at RSU
                </Text>
                <Text variant="display">Campus feed</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {trends && <Chip label="Trends" icon="film-outline" onPress={() => router.push('/trends')} />}
                <Chip label="Saved" icon={savedOnly ? 'bookmark' : 'bookmark-outline'} selected={savedOnly} onPress={() => setSavedOnly(!savedOnly)} />
                <Badge label="Live" tone="accent" icon="radio" />
              </View>
            </View>
            <StoriesRow onOpen={setStory} inset={0} />
            <Composer onPost={onPost} />
            {!isWide && !savedOnly && <TrendingChips onTag={onTag} active={tag} />}
            {filters}
            {feed}
          </View>
        </ScrollView>
        {isWide && (
          <SideRail id="feed" title="Trending at RSU" icon="flame">
            {/* A sample event: live mode leaves it out rather than show something that isn't on. */}
            {!isLive && <HotNowCard onPress={() => onTag('#CultureNight')} />}
            <TrendingCard onTag={onTag} />
            <FollowCard />
          </SideRail>
        )}
        {viewer}
      </View>
    );
  }

  return (
    <Screen>
      <View style={styles.mobileHead}>
        <ProfileButton />
        {/* Posts | Trends: the short-video feed opens full screen. */}
        <View style={styles.switch}>
          <Text variant="h2">Posts</Text>
          {trends && (
            <Tap onPress={() => router.push('/trends')} accessibilityRole="button" accessibilityLabel="Trends" hitSlop={8}>
              <Text variant="h2" color="textFaint">
                Trends
              </Text>
            </Tap>
          )}
        </View>
        <CircleButton icon="search" label="Search the feed" onPress={() => router.push('/search')} />
        <CircleButton icon={savedOnly ? 'bookmark' : 'bookmark-outline'} label="Saved posts" onPress={() => setSavedOnly(!savedOnly)} />
        <CircleButton icon="heart-outline" label="Activity" dot onPress={() => router.push('/notifications')} />
      </View>
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomSpace, gap: 14 }}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={isLive ? 200 : undefined}>
        {!savedOnly && <StoriesRow onOpen={setStory} />}
        {!savedOnly && <TrendingChips onTag={onTag} active={tag} />}
        <View style={{ paddingHorizontal: 12, gap: 14 }}>
          {!savedOnly && <Composer onPost={onPost} />}
          {filters}
          {feed}
        </View>
      </ScrollView>
      {viewer}
    </Screen>
  );
}

const styles = StyleSheet.create({
  deskScroll: { paddingHorizontal: 28, paddingTop: 24, paddingBottom: 56 },
  deskColumn: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 18 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  switch: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 14 },
  mobileHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 },
  tagBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.lg },
  end: { alignItems: 'center', gap: 6, paddingVertical: 28 },
});
