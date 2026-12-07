/**
 * The feed and Trends over plain HTTP (PostgREST), as the account the shared student/staff app is
 * showing. Every write is a database function (row-level security refuses direct inserts), so the
 * rules — campus, blocks, rate limits, reports — live in one place.
 *
 * No supabase-js here: lib/backend registers how to get the access token with `setFeedAuth` (live
 * mode only), beside payments, media and notifications. Relative imports only: the unit tests run
 * this file in plain Node.
 */
import { backend } from '../backend/config';
import { userIdOf } from '../media/auth';
import type {
  AuthorRow,
  ClipRow,
  CommentRow,
  FeedMode,
  NewPost,
  Page,
  PollRow,
  PostRow,
  ReportTarget,
  StoryGroupRow,
  TagRow,
  TrendsTopic,
} from './types';

export type FeedTokenGetter = () => Promise<string | null | undefined> | string | null | undefined;

let getToken: FeedTokenGetter | null = null;

/** Tell the feed how to get the signed-in account's access token. Registered once by lib/backend in live mode. */
export function setFeedAuth(getter: FeedTokenGetter | null) {
  getToken = getter;
}

export class FeedError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 0) {
    super(code);
    this.name = 'FeedError';
    this.code = code;
    this.status = status;
  }
}

type ApiConfig = {
  url: string;
  anonKey: string;
  fetch: typeof fetch;
  token: FeedTokenGetter;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createFeedApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');

  async function token(): Promise<string> {
    if (!base || !cfg.anonKey) throw new FeedError('not_configured');
    const t = await cfg.token();
    if (!t) throw new FeedError('sign_in_required', 401);
    return t;
  }

  async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { apikey: cfg.anonKey, Authorization: `Bearer ${await token()}`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await cfg.fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new FeedError('offline');
    }
    const text = await res.text().catch(() => '');
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const message = data && typeof data === 'object' && 'message' in data ? String((data as { message: unknown }).message) : '';
      throw new FeedError(/^[a-z_]+$/.test(message) ? message : `failed_${res.status}`, res.status);
    }
    return data as T;
  }

  const rpc = <T>(fn: string, args: Record<string, unknown> = {}) => call<T>('POST', `/rest/v1/rpc/${fn}`, args);

  /** Ids go into URLs only when they are ids. */
  function id(value: string) {
    if (!uuid.test(value)) throw new FeedError('not_found', 404);
    return value;
  }

  const page = <T>(p: Page<T> | null): Page<T> => ({ items: p?.items ?? [], next: p?.next ?? null, ...(p?.off ? { off: true } : {}) });

  return {
    // ── Reading ──────────────────────────────────────────────────────────────────────────────
    /** For you: ranked for you, a page at a time, never the same post twice. */
    forYou: (cursor?: string | null, limit = 20) => rpc<Page<PostRow>>('feed_for', { p_cursor: cursor ?? null, p_limit: limit }).then(page),
    /** The simple orders: latest, following, spaces, a hashtag, your saved posts, and trending (one page). */
    list: (mode: FeedMode, cursor?: string | null, tag?: string, limit = 20) =>
      rpc<Page<PostRow>>('feed_list', { p_mode: mode, p_cursor: cursor ?? null, p_limit: limit, p_tag: tag ?? null }).then(page),
    post: (postId: string) => rpc<PostRow>('post_get', { p_post: postId }),
    /** Trends: campus-first, by how much of each clip people watch and how new it is. */
    trends: (topic: TrendsTopic, cursor?: string | null, limit = 10) =>
      rpc<Page<ClipRow>>('trends_for', { p_cursor: cursor ?? null, p_limit: limit, p_topic: topic }).then(page),
    clip: (clipId: string) => rpc<ClipRow>('clip_get', { p_clip: clipId }),
    comments: (on: { post: string } | { clip: string }, limit = 100) =>
      rpc<CommentRow[]>('comments_for', { p_post: 'post' in on ? on.post : null, p_clip: 'clip' in on ? on.clip : null, p_limit: limit }).then((r) => r ?? []),
    stories: () => rpc<StoryGroupRow[]>('stories_for').then((r) => r ?? []),
    trendingTags: (limit = 6) => rpc<TagRow[]>('trending_hashtags', { p_limit: limit }).then((r) => r ?? []),
    suggestions: (limit = 4) => rpc<AuthorRow[]>('follow_suggestions', { p_limit: limit }).then((r) => r ?? []),
    /** The people you follow. */
    async following(): Promise<string[]> {
      const me = userIdOf(await token());
      if (!me) throw new FeedError('sign_in_required', 401);
      const rows = await call<{ followee_id: string }[]>('GET', `/rest/v1/follows?select=followee_id&follower_id=eq.${id(me)}&limit=2000`);
      return (rows ?? []).map((r) => r.followee_id);
    },
    /** The people you muted. */
    muted: () => call<{ muted_id: string }[]>('GET', '/rest/v1/feed_mutes?select=muted_id&limit=2000').then((rows) => (rows ?? []).map((r) => r.muted_id)),

    // ── Posting ──────────────────────────────────────────────────────────────────────────────
    /** A new post; returns its id. Photos are your own uploads (media refs), never links. */
    createPost: (p: NewPost) =>
      rpc<string>('create_post', {
        p_body: p.text,
        p_media: p.clipId
          ? { kind: 'video', clipId: p.clipId }
          : p.photos?.length
            ? { kind: p.photos.length > 1 ? 'gallery' : 'photo', photos: p.photos, ...(p.filter && p.filter !== 'none' ? { filter: p.filter } : {}) }
            : null,
        p_poll: p.poll ? { question: p.poll.question ?? null, options: p.poll.options, ...(p.poll.hours ? { hours: p.poll.hours } : {}) } : null,
        p_community: p.communityId ?? null,
        p_event: p.eventId ?? null,
        p_listing: p.listingId ?? null,
        p_vendor: p.vendorId ?? null,
        p_announcement: p.announcement ?? false,
      }),
    deletePost: async (postId: string) => call<null>('DELETE', `/rest/v1/posts?id=eq.${id(postId)}`),
    likePost: (postId: string, on: boolean) => rpc<number>('set_post_like', { p_post: postId, p_on: on }),
    repost: (postId: string, on: boolean) => rpc<number>('set_post_repost', { p_post: postId, p_on: on }),
    savePost: (postId: string, on: boolean) => rpc<boolean>('set_post_save', { p_post: postId, p_on: on }),
    /** "Not interested": out of your feed (and back with `on: false`). */
    hidePost: (postId: string, on: boolean) => rpc<boolean>('set_post_hidden', { p_post: postId, p_on: on }),
    /** One vote per person; returns the poll with the new counts. */
    vote: (postId: string, option: number) => rpc<PollRow>('vote_post_poll', { p_post: postId, p_option: option }),

    // ── Comments ─────────────────────────────────────────────────────────────────────────────
    /** A comment, or a reply (one level: replying to a reply answers its parent). Returns its id. */
    comment: (on: { post: string } | { clip: string }, text: string, parentId?: string) =>
      rpc<string>('add_comment', { p_post: 'post' in on ? on.post : null, p_clip: 'clip' in on ? on.clip : null, p_body: text, p_parent: parentId ?? null }),
    likeComment: (commentId: string, on: boolean) => rpc<number>('set_comment_like', { p_comment: commentId, p_on: on }),
    deleteComment: async (commentId: string) => call<null>('DELETE', `/rest/v1/comments?id=eq.${id(commentId)}`),

    // ── People ───────────────────────────────────────────────────────────────────────────────
    follow: (userId: string, on: boolean) => rpc<boolean>('set_follow', { p_user: userId, p_on: on }),
    mute: (userId: string, on: boolean) => rpc<boolean>('set_mute', { p_user: userId, p_on: on }),

    // ── Stories ──────────────────────────────────────────────────────────────────────────────
    /** A story from one of your photo uploads, live for 24 hours. */
    postStory: (photoRef: string, label?: string) => rpc<string>('post_story', { p_photo: photoRef, p_label: label ?? null }),
    viewStory: (storyId: string) => rpc<null>('view_story', { p_story: storyId }),

    // ── Trends ───────────────────────────────────────────────────────────────────────────────
    likeClip: (clipId: string, on: boolean) => rpc<number>('set_clip_like', { p_clip: clipId, p_on: on }),
    saveClip: (clipId: string, on: boolean) => rpc<boolean>('set_clip_save', { p_clip: clipId, p_on: on }),
    hideClip: (clipId: string, on: boolean) => rpc<boolean>('set_clip_hidden', { p_clip: clipId, p_on: on }),
    /** How long you watched (ranking uses how much of each clip people finish). */
    viewClip: (clipId: string, watchedMs: number, durationMs?: number) =>
      rpc<null>('record_clip_view', { p_clip: clipId, p_watched_ms: Math.max(0, Math.round(watchedMs)), p_duration_ms: durationMs ? Math.round(durationMs) : null }),
    shareClip: (clipId: string) => rpc<number>('record_clip_share', { p_clip: clipId }),

    // ── Safety ───────────────────────────────────────────────────────────────────────────────
    /** Goes to the campus team's review queue and out of your feed at once. */
    report: (type: ReportTarget, targetId: string, reason: string, details?: string) =>
      rpc<null>('report_content', { p_type: type, p_id: targetId, p_reason: reason, p_details: details ?? null }),
  };
}

export type FeedApi = ReturnType<typeof createFeedApi>;

/** The app's instance: this build's Supabase project, and the token lib/backend hands out. */
export const feedApi: FeedApi = createFeedApi({
  url: backend.url,
  anonKey: backend.anonKey,
  fetch: (input, init) => fetch(input, init),
  token: () => (getToken ? getToken() : null),
});

/** What to tell someone when a feed action fails (FeedError codes from the database). */
export function feedErrorText(code: string): string {
  switch (code) {
    case 'offline':
      return 'You’re offline. Try again when you’re connected.';
    case 'rate_limited':
      return 'Slow down a little — try again in a few minutes.';
    case 'too_long':
      return 'That’s too long for a post.';
    case 'empty_post':
      return 'Write something or add a photo first.';
    case 'bad_poll':
      return 'A poll needs 2 to 4 short options.';
    case 'poll_closed':
      return 'This poll has closed.';
    case 'photo_not_yours':
    case 'bad_media':
      return 'That photo couldn’t be attached. Try adding it again.';
    case 'video_needs_clip':
      return 'Share videos on Trends, then post them from there.';
    case 'feature_off':
      return 'This is switched off on your campus for now.';
    case 'verified_students_and_staff_only':
      return 'Only verified students and staff can post here.';
    case 'suspended':
      return 'Your account can’t post right now.';
    case 'cannot_follow_yourself':
      return 'That’s you!';
    case 'own_content':
      return 'You can’t report your own post.';
    case 'not_found':
      return 'This isn’t available any more.';
    case 'sign_in_required':
      return 'Sign in again to keep going.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** The error code of anything thrown by the feed API. */
export const feedErrorCode = (e: unknown) => (e instanceof FeedError ? e.code : 'failed');
