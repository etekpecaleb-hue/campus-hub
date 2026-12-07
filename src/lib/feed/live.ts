/**
 * Live mode's feed state: the pages the database served, and the actions on them. Taps show at once
 * (optimistic) and settle on the server's count; a refusal puts things back and says why. Mock mode
 * never loads this: the screens keep the prototype's own state (store/feed).
 */
import { create } from 'zustand';

import { toast } from '@/components/ui/toast';
import type { Author, Story } from '@/data/feed';
import { fromServer, trustedNow, zonedDate } from '@/lib/clock';

import { feedApi, feedErrorCode, feedErrorText } from './api';
import { authorsIn, toAuthor, toClip, toComment, toPoll, toPost, toStories, toTag, type RowContext } from './rows';
import type { AuthorRow, ClipRow, FeedClip, FeedComment, FeedMode, FeedPost, NewPost, Page, PostRow, ReportTarget, TrendingTag, TrendsTopic } from './types';

export type ListState = { ids: string[]; next: string | null; loading: boolean; loaded: boolean; off: boolean; error: string | null };
export const EMPTY_LIST: ListState = { ids: [], next: null, loading: false, loaded: false, off: false, error: null };

export type CommentTarget = { post: string } | { clip: string };
const targetId = (on: CommentTarget) => ('post' in on ? on.post : on.clip);

type LiveFeedState = {
  /** Everyone the pages mention (authors, commenters, suggestions), by id. */
  authors: Record<string, Author>;
  posts: Record<string, FeedPost>;
  /** Feed lists by key (see `listKey`). */
  lists: Record<string, ListState>;
  clips: Record<string, FeedClip>;
  /** Trends lists by topic. */
  reels: Record<string, ListState>;
  comments: Record<string, FeedComment>;
  /** Comment lists by the post or clip they're on. */
  threads: Record<string, ListState>;
  stories: (ReturnType<typeof toStories> & { loading: boolean }) | null;
  tags: TrendingTag[] | null;
  suggestions: string[] | null;
  /** The people you follow (null until loaded). */
  follows: Record<string, true> | null;
};

export const useLiveFeed = create<LiveFeedState>(() => ({
  authors: {},
  posts: {},
  lists: {},
  clips: {},
  reels: {},
  comments: {},
  threads: {},
  stories: null,
  tags: null,
  suggestions: null,
  follows: null,
}));

const get = useLiveFeed.getState;
const set = useLiveFeed.setState;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Sat · 9:00 AM" at the campus, in network time. */
function eventWhen(serverMs: number) {
  const d = zonedDate(serverMs);
  const h = d.getHours();
  return `${WEEKDAYS[d.getDay()]} · ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

const ctx = (): RowContext => ({ toDeviceMs: fromServer, now: trustedNow(), when: eventWhen });

function fail(e: unknown) {
  toast(feedErrorText(feedErrorCode(e)), '⚠️');
}

function remember(rows: AuthorRow[]) {
  if (rows.length === 0) return;
  const authors = { ...get().authors };
  for (const r of rows) authors[r.id] = toAuthor(r);
  set({ authors });
}

/**
 * Only the newest tap on a thing gets to settle it: a quick like-unlike sends two requests, and
 * whichever answers last must not undo the other.
 */
const latest = new Map<string, number>();
let tick = 0;
const begin = (key: string) => {
  const n = ++tick;
  latest.set(key, n);
  return n;
};
const current = (key: string, n: number) => latest.get(key) === n;

const unique = (ids: string[]) => [...new Set(ids)];

// ── The feed ─────────────────────────────────────────────────────────────────────────────────

/** Which list a feed screen shows: Saved, a hashtag, or a tab. */
export function listKey(o: { tab: string; tag?: string; savedOnly?: boolean }) {
  if (o.savedOnly) return 'saved';
  if (o.tag) return `tag:${o.tag.replace(/^#/, '').toLowerCase()}`;
  return o.tab;
}

function fetchList(key: string, cursor: string | null): Promise<Page<PostRow>> {
  if (key === 'foryou') return feedApi.forYou(cursor);
  if (key.startsWith('tag:')) return feedApi.list('tag', cursor, key.slice(4));
  return feedApi.list(key as FeedMode, cursor);
}

function setList(key: string, patch: Partial<ListState>) {
  set((s) => ({ lists: { ...s.lists, [key]: { ...(s.lists[key] ?? EMPTY_LIST), ...patch } } }));
}

function storePosts(rows: PostRow[]) {
  remember(authorsIn(rows));
  const c = ctx();
  set((s) => {
    const posts = { ...s.posts };
    for (const r of rows) posts[r.id] = toPost(r, c);
    return { posts };
  });
}

/** Loads a list's first page (again, with `fresh`), or its next page (`more`). */
export async function loadList(key: string, how: 'first' | 'more' | 'fresh' = 'first') {
  const cur = get().lists[key] ?? EMPTY_LIST;
  if (cur.loading || (how === 'more' && !cur.next) || (how === 'first' && cur.loaded)) return;
  setList(key, { loading: true, error: null });
  try {
    let more = how === 'more';
    let page: Page<PostRow>;
    try {
      page = await fetchList(key, more ? cur.next : null);
    } catch (e) {
      // For you pages come from a snapshot that lasts a few hours; start a new one.
      if (!more || feedErrorCode(e) !== 'cursor_expired') throw e;
      more = false;
      page = await fetchList(key, null);
    }
    storePosts(page.items);
    const now = get().lists[key] ?? EMPTY_LIST;
    const ids = page.items.map((r) => r.id);
    setList(key, { ids: more ? unique([...now.ids, ...ids]) : ids, next: page.next, loading: false, loaded: true, off: !!page.off, error: null });
  } catch (e) {
    setList(key, { loading: false, loaded: true, error: feedErrorCode(e) });
  }
}

function patchPost(id: string, patch: Partial<FeedPost>) {
  set((s) => (s.posts[id] ? { posts: { ...s.posts, [id]: { ...s.posts[id], ...patch } } } : s));
}

/** Like, repost: shown at once, then the server's count. */
async function toggleCount(id: string, field: 'liked' | 'reposted', on: boolean, send: (id: string, on: boolean) => Promise<number>) {
  const before = get().posts[id];
  if (!before || !!before[field] === on) return;
  const count = field === 'liked' ? 'likes' : 'reposts';
  const n = begin(`${field}:${id}`);
  patchPost(id, { [field]: on, [count]: Math.max(0, before[count] + (on ? 1 : -1)) });
  try {
    const total = await send(id, on);
    if (current(`${field}:${id}`, n)) patchPost(id, { [count]: total });
  } catch (e) {
    if (current(`${field}:${id}`, n)) patchPost(id, { [field]: before[field], [count]: before[count] });
    fail(e);
  }
}

export const likePost = (id: string, on: boolean) => toggleCount(id, 'liked', on, feedApi.likePost);
export const repost = (id: string, on: boolean) => toggleCount(id, 'reposted', on, feedApi.repost);

export async function savePost(id: string, on: boolean) {
  const before = get().posts[id];
  if (!before || !!before.saved === on) return;
  const n = begin(`saved:${id}`);
  patchPost(id, { saved: on });
  try {
    await feedApi.savePost(id, on);
  } catch (e) {
    if (current(`saved:${id}`, n)) patchPost(id, { saved: before.saved });
    fail(e);
  }
}

/** Your vote, shown at once; the server's counts follow. Votes are final, as in the app. */
export async function vote(id: string, option: number) {
  const before = get().posts[id];
  const poll = before?.poll;
  if (!poll || poll.mine != null || poll.closed) return;
  patchPost(id, { poll: { ...poll, mine: option, options: poll.options.map((o, i) => (i === option ? { ...o, votes: o.votes + 1 } : o)) } });
  try {
    const row = await feedApi.vote(id, option);
    patchPost(id, { poll: toPoll(row, trustedNow()) });
  } catch (e) {
    patchPost(id, { poll });
    fail(e);
  }
}

/** "Not interested" (and Undo). False when the server refused, so the screen can put it back. */
export async function hidePost(id: string, on: boolean) {
  try {
    await feedApi.hidePost(id, on);
    return true;
  } catch (e) {
    fail(e);
    return false;
  }
}

export async function mute(userId: string, on: boolean) {
  try {
    await feedApi.mute(userId, on);
    return true;
  } catch (e) {
    fail(e);
    return false;
  }
}

/** Reports go to the campus team's queue (once per person); the post or clip leaves your feed at once. */
export async function report(type: ReportTarget, id: string, reason: string) {
  try {
    await feedApi.report(type, id, reason);
    return true;
  } catch (e) {
    fail(e);
    return false;
  }
}

/** Posts it, then puts it at the top of the lists that show your own posts. */
export async function createPost(input: NewPost): Promise<FeedPost | null> {
  try {
    const id = await feedApi.createPost(input);
    const row = await feedApi.post(id);
    storePosts([row]);
    set((s) => {
      const lists = { ...s.lists };
      for (const key of ['foryou', 'latest', 'following']) {
        if (lists[key]?.loaded) lists[key] = { ...lists[key], ids: unique([id, ...lists[key].ids]) };
      }
      return { lists };
    });
    return get().posts[id] ?? null;
  } catch (e) {
    fail(e);
    return null;
  }
}

export async function deletePost(id: string) {
  try {
    await feedApi.deletePost(id);
  } catch (e) {
    fail(e);
    return false;
  }
  set((s) => {
    const lists: Record<string, ListState> = {};
    for (const [key, l] of Object.entries(s.lists)) lists[key] = l.ids.includes(id) ? { ...l, ids: l.ids.filter((x) => x !== id) } : l;
    return { lists };
  });
  return true;
}

// ── Comments ─────────────────────────────────────────────────────────────────────────────────

function setThread(id: string, patch: Partial<ListState>) {
  set((s) => ({ threads: { ...s.threads, [id]: { ...(s.threads[id] ?? EMPTY_LIST), ...patch } } }));
}

export async function loadComments(on: CommentTarget, fresh = false) {
  const id = targetId(on);
  const cur = get().threads[id] ?? EMPTY_LIST;
  if (cur.loading || (cur.loaded && !fresh)) return;
  setThread(id, { loading: true, error: null });
  try {
    const rows = await feedApi.comments(on);
    remember(authorsIn(rows));
    const c = ctx();
    set((s) => {
      const comments = { ...s.comments };
      for (const r of rows) comments[r.id] = toComment(r, id, c);
      return { comments };
    });
    setThread(id, { ids: rows.map((r) => r.id), loading: false, loaded: true });
  } catch (e) {
    setThread(id, { loading: false, loaded: true, error: feedErrorCode(e) });
  }
}

function bumpComments(on: CommentTarget, by: number) {
  const id = targetId(on);
  set((s) => {
    if ('post' in on && s.posts[id]) return { posts: { ...s.posts, [id]: { ...s.posts[id], comments: Math.max(0, s.posts[id].comments + by) } } };
    if ('clip' in on && s.clips[id]) return { clips: { ...s.clips, [id]: { ...s.clips[id], comments: Math.max(0, s.clips[id].comments + by) } } };
    return s;
  });
}

/** A comment or a reply (replies stay one level: answering a reply answers its parent). */
export async function addComment(on: CommentTarget, text: string, parentId?: string) {
  try {
    await feedApi.comment(on, text, parentId);
  } catch (e) {
    fail(e);
    return false;
  }
  bumpComments(on, 1);
  await loadComments(on, true);
  return true;
}

export async function likeComment(id: string, on: boolean) {
  const before = get().comments[id];
  if (!before || !!before.liked === on) return;
  const n = begin(`comment:${id}`);
  const patch = (p: Partial<FeedComment>) => set((s) => (s.comments[id] ? { comments: { ...s.comments, [id]: { ...s.comments[id], ...p } } } : s));
  patch({ liked: on, likes: Math.max(0, before.likes + (on ? 1 : -1)) });
  try {
    const total = await feedApi.likeComment(id, on);
    if (current(`comment:${id}`, n)) patch({ likes: total });
  } catch (e) {
    if (current(`comment:${id}`, n)) patch({ liked: before.liked, likes: before.likes });
    fail(e);
  }
}

export async function deleteComment(on: CommentTarget, id: string) {
  try {
    await feedApi.deleteComment(id);
  } catch (e) {
    fail(e);
    return false;
  }
  const thread = targetId(on);
  const gone = new Set([id, ...Object.values(get().comments).filter((c) => c.parentId === id).map((c) => c.id)]);
  setThread(thread, { ids: (get().threads[thread]?.ids ?? []).filter((x) => !gone.has(x)) });
  bumpComments(on, -gone.size);
  return true;
}

export async function reportComment(id: string, reason: string) {
  const ok = await report('comment', id, reason);
  if (ok) {
    for (const [thread, l] of Object.entries(get().threads)) if (l.ids.includes(id)) setThread(thread, { ids: l.ids.filter((x) => x !== id) });
  }
  return ok;
}

// ── People ───────────────────────────────────────────────────────────────────────────────────

export async function loadFollows() {
  try {
    const ids = await feedApi.following();
    set({ follows: Object.fromEntries(ids.map((id) => [id, true as const])) });
  } catch {
    set({ follows: get().follows ?? {} });
  }
}

export async function follow(userId: string, on: boolean) {
  const before = get().follows ?? {};
  if (!!before[userId] === on) return true;
  const n = begin(`follow:${userId}`);
  const next = { ...before };
  if (on) next[userId] = true;
  else delete next[userId];
  set({ follows: next });
  try {
    await feedApi.follow(userId, on);
    return true;
  } catch (e) {
    if (current(`follow:${userId}`, n)) {
      const back = { ...(get().follows ?? {}) };
      if (on) delete back[userId];
      else back[userId] = true;
      set({ follows: back });
    }
    fail(e);
    return false;
  }
}

export async function loadSuggestions() {
  try {
    const rows = await feedApi.suggestions();
    remember(rows);
    set({ suggestions: rows.map((r) => r.id) });
  } catch {
    set({ suggestions: get().suggestions ?? [] });
  }
}

export async function loadTags() {
  try {
    set({ tags: (await feedApi.trendingTags()).map(toTag) });
  } catch {
    set({ tags: get().tags ?? [] });
  }
}

// ── Stories ──────────────────────────────────────────────────────────────────────────────────

export async function loadStories() {
  const cur = get().stories;
  if (cur?.loading) return;
  const was = cur ?? { bubbles: [], all: [], start: [] };
  set({ stories: { ...was, loading: true } });
  try {
    const groups = await feedApi.stories();
    remember(groups.map((g) => g.author));
    set({ stories: { ...toStories(groups), loading: false } });
  } catch {
    set({ stories: { ...was, loading: false } });
  }
}

/** Watching a story greys it (and its person's bubble, once you've seen them all). */
export function viewStory(id: string) {
  const s = get().stories;
  const story = s?.all.find((x) => x.id === id);
  if (!s || !story || story.seen) return;
  const all = s.all.map((x) => (x.id === id ? { ...x, seen: true } : x));
  const done = (authorId: string) => all.filter((x) => x.authorId === authorId).every((x) => x.seen);
  const bubbles = s.bubbles.map((b) => (b.authorId === story.authorId && done(b.authorId) ? { ...b, seen: true } : b));
  set({ stories: { ...s, all, bubbles } });
  feedApi.viewStory(id).catch(() => undefined);
}

/** A story from a photo you uploaded (a media ref), live for 24 hours. */
export async function postStory(photoRef: string, label?: string) {
  try {
    await feedApi.postStory(photoRef, label);
  } catch (e) {
    fail(e);
    return false;
  }
  await loadStories();
  return true;
}

// ── Trends ───────────────────────────────────────────────────────────────────────────────────

function setReel(topic: string, patch: Partial<ListState>) {
  set((s) => ({ reels: { ...s.reels, [topic]: { ...(s.reels[topic] ?? EMPTY_LIST), ...patch } } }));
}

function storeClips(rows: ClipRow[]) {
  remember(authorsIn(rows));
  const c = ctx();
  set((s) => {
    const clips = { ...s.clips };
    for (const r of rows) clips[r.id] = toClip(r, c);
    return { clips };
  });
}

export async function loadReel(topic: TrendsTopic, how: 'first' | 'more' | 'fresh' = 'first') {
  const cur = get().reels[topic] ?? EMPTY_LIST;
  if (cur.loading || (how === 'more' && !cur.next) || (how === 'first' && cur.loaded)) return;
  setReel(topic, { loading: true, error: null });
  try {
    let more = how === 'more';
    let page: Page<ClipRow>;
    try {
      page = await feedApi.trends(topic, more ? cur.next : null);
    } catch (e) {
      if (!more || feedErrorCode(e) !== 'cursor_expired') throw e;
      more = false;
      page = await feedApi.trends(topic, null);
    }
    storeClips(page.items);
    const now = get().reels[topic] ?? EMPTY_LIST;
    const ids = page.items.map((r) => r.id);
    setReel(topic, { ids: more ? unique([...now.ids, ...ids]) : ids, next: page.next, loading: false, loaded: true, off: !!page.off, error: null });
  } catch (e) {
    setReel(topic, { loading: false, loaded: true, error: feedErrorCode(e) });
  }
}

/** One clip (a shared link straight to it), put first in the For you reel. */
export async function loadClip(id: string) {
  if (get().clips[id]) return;
  try {
    storeClips([await feedApi.clip(id)]);
    const all = get().reels.all;
    if (all && !all.ids.includes(id)) setReel('all', { ids: [id, ...all.ids] });
  } catch {
    // Gone or not on your campus: the reel opens at the top.
  }
}

function patchClip(id: string, patch: Partial<FeedClip>) {
  set((s) => (s.clips[id] ? { clips: { ...s.clips, [id]: { ...s.clips[id], ...patch } } } : s));
}

export async function likeClip(id: string, on: boolean) {
  const before = get().clips[id];
  if (!before || !!before.liked === on) return;
  const n = begin(`clip-like:${id}`);
  patchClip(id, { liked: on, likes: Math.max(0, before.likes + (on ? 1 : -1)) });
  try {
    const total = await feedApi.likeClip(id, on);
    if (current(`clip-like:${id}`, n)) patchClip(id, { likes: total });
  } catch (e) {
    if (current(`clip-like:${id}`, n)) patchClip(id, { liked: before.liked, likes: before.likes });
    fail(e);
  }
}

export async function saveClip(id: string, on: boolean) {
  const before = get().clips[id];
  if (!before || !!before.saved === on) return;
  const n = begin(`clip-save:${id}`);
  patchClip(id, { saved: on });
  try {
    await feedApi.saveClip(id, on);
  } catch (e) {
    if (current(`clip-save:${id}`, n)) patchClip(id, { saved: before.saved });
    fail(e);
  }
}

/** "Not interested" or a report: the clip leaves every reel on this phone at once. */
function dropClip(id: string) {
  set((s) => {
    const reels: Record<string, ListState> = {};
    for (const [key, l] of Object.entries(s.reels)) reels[key] = l.ids.includes(id) ? { ...l, ids: l.ids.filter((x) => x !== id) } : l;
    return { reels };
  });
}

export async function hideClip(id: string) {
  try {
    await feedApi.hideClip(id, true);
  } catch (e) {
    fail(e);
    return false;
  }
  dropClip(id);
  return true;
}

export async function reportClip(id: string, reason: string) {
  const ok = await report('clip', id, reason);
  if (ok) dropClip(id);
  return ok;
}

export async function shareClip(id: string) {
  try {
    const total = await feedApi.shareClip(id);
    patchClip(id, { shares: total });
  } catch {
    // Counting a share is best effort; the share itself already happened.
  }
}

/** How long you watched a clip: Trends ranks by how much of each clip people finish. Best effort. */
export function viewClip(id: string, watchedMs: number, durationMs?: number) {
  if (!get().clips[id] || watchedMs < 500) return;
  feedApi.viewClip(id, watchedMs, durationMs).catch(() => undefined);
}

/** Who a live story bubble belongs to, for the ring on avatars. */
export const storyAuthors = (bubbles: Story[]) => new Set(bubbles.filter((b) => !b.seen).map((b) => b.authorId));
