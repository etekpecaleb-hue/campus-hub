/**
 * Live mode's feed for screens. Each hook loads what it shows the first time it's asked (pass
 * `null` or `false` to ask for nothing, as mock mode does) and hands back the pages already loaded.
 */
import { useEffect, useMemo } from 'react';

import { authors as sampleAuthors, trending as sampleTrending, type Author } from '@/data/feed';
import { isLive } from '@/lib/backend';

import * as live from './live';
import { EMPTY_LIST, useLiveFeed } from './live';
import type { FeedClip, FeedComment, FeedPost, TrendingTag, TrendsTopic } from './types';

const NOBODY: Author = { id: '', name: 'Campus Hub member', handle: '', initials: 'CH', meta: '' };

/** A person on a card: someone the database told us about, else one of the prototype's sample people. */
export function useAuthor(id: string | undefined): Author {
  const found = useLiveFeed((s) => (id ? s.authors[id] : undefined));
  return found ?? (id ? sampleAuthors[id] : undefined) ?? NOBODY;
}

/** The same, outside render (event handlers, list rows built in a loop). */
export function authorOf(id: string): Author {
  return useLiveFeed.getState().authors[id] ?? sampleAuthors[id] ?? NOBODY;
}

/** A feed list (`listKey`): its posts so far, whether more are coming, and how to get them. */
export function useLivePosts(key: string | null) {
  const list = useLiveFeed((s) => (key ? s.lists[key] : undefined)) ?? EMPTY_LIST;
  const posts = useLiveFeed((s) => s.posts);
  useEffect(() => {
    if (isLive && key) void live.loadList(key);
  }, [key]);
  const items = useMemo(() => list.ids.map((id) => posts[id]).filter((p): p is FeedPost => !!p), [list.ids, posts]);
  return {
    items,
    list,
    more: () => {
      if (key) void live.loadList(key, 'more');
    },
    refresh: () => {
      if (key) void live.loadList(key, 'fresh');
    },
  };
}

/** A Trends reel for a topic. */
export function useLiveReel(topic: TrendsTopic | null) {
  const list = useLiveFeed((s) => (topic ? s.reels[topic] : undefined)) ?? EMPTY_LIST;
  const clips = useLiveFeed((s) => s.clips);
  useEffect(() => {
    if (isLive && topic) void live.loadReel(topic);
  }, [topic]);
  const items = useMemo(() => list.ids.map((id) => clips[id]).filter((c): c is FeedClip => !!c), [list.ids, clips]);
  return {
    items,
    list,
    more: () => {
      if (topic) void live.loadReel(topic, 'more');
    },
  };
}

/** A post's or clip's comments, replies included (each names its parent). */
export function useLiveComments(kind: 'post' | 'clip', id: string | null) {
  const thread = useLiveFeed((s) => (id ? s.threads[id] : undefined)) ?? EMPTY_LIST;
  const comments = useLiveFeed((s) => s.comments);
  useEffect(() => {
    if (isLive && id) void live.loadComments(kind === 'post' ? { post: id } : { clip: id });
  }, [kind, id]);
  const items = useMemo(() => thread.ids.map((c) => comments[c]).filter((c): c is FeedComment => !!c), [thread.ids, comments]);
  return { items, list: thread };
}

/** The stories row, loaded once. */
export function useLiveStories(enabled: boolean) {
  const stories = useLiveFeed((s) => s.stories);
  useEffect(() => {
    if (isLive && enabled && !useLiveFeed.getState().stories) void live.loadStories();
  }, [enabled]);
  return stories;
}

/** "Trending at RSU" hashtags, loaded once. */
export function useLiveTags(enabled: boolean) {
  const tags = useLiveFeed((s) => s.tags);
  useEffect(() => {
    if (isLive && enabled && !useLiveFeed.getState().tags) void live.loadTags();
  }, [enabled]);
  return tags;
}

/** Trending hashtags for the cards: the database's in live mode (counts that fade with age), the samples in mock. */
export function useTrendingTags(): TrendingTag[] {
  const live = useLiveTags(isLive);
  return isLive ? (live ?? []) : sampleTrending;
}

/** "Who to follow", loaded once. */
export function useLiveSuggestions(enabled: boolean) {
  const ids = useLiveFeed((s) => s.suggestions);
  useEffect(() => {
    if (isLive && enabled && !useLiveFeed.getState().suggestions) void live.loadSuggestions();
  }, [enabled]);
  return ids;
}

/** The people you follow, loaded once. */
export function useLiveFollows(enabled: boolean) {
  const follows = useLiveFeed((s) => s.follows);
  useEffect(() => {
    if (isLive && enabled && !useLiveFeed.getState().follows) void live.loadFollows();
  }, [enabled]);
  return follows;
}
