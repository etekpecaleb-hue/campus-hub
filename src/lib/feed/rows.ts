/**
 * Turns the database's feed rows into the posts, clips, comments and stories the screens already
 * show, so live mode reuses every card. Pure (no React Native): relative, type-only imports, so the
 * unit tests run it in plain Node.
 */
import type { FilterId } from '../../components/ui/photo-filters';
import type { ClipTopic } from '../../data/clips';
import type { Author, Story } from '../../data/feed';
import type { AuthorRow, ClipRow, CommentRow, FeedClip, FeedComment, FeedPost, PollRow, PostRow, StoryGroupRow, TagRow, TrendingTag } from './types';

export type RowContext = {
  /** A server timestamp (ms) as the device time every stored time uses (lib/clock `fromServer`). */
  toDeviceMs: (serverMs: number) => number;
  /** Now, in network time (ms): poll countdowns. */
  now: number;
  /** An event's start for the event card, e.g. "Sat · 9:00 AM" (at the campus, in network time). */
  when: (serverMs: number) => string;
};

const TOPICS: readonly ClipTopic[] = ['food', 'sports', 'music', 'study', 'campus'];

const ms = (iso: string | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** "AO" for Amaka Obi; one letter for one name. */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase() || '?';
}

export function toAuthor(row: AuthorRow): Author {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle ?? '',
    initials: initials(row.name),
    ...(row.avatar ? { avatar: row.avatar } : {}),
    ...(row.badge ? { badge: row.badge } : {}),
    meta: row.meta ?? '',
  };
}

/** "3 days left", "5 hours left", "20 min left", or "Final results" once it closes. */
export function pollEndsIn(endsAt: string | undefined, now: number, closed?: boolean) {
  const left = ms(endsAt) - now;
  if (closed || !endsAt || left <= 0) return 'Final results';
  const mins = Math.ceil(left / 60_000);
  if (mins < 60) return `${mins} min left`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour left' : `${hours} hours left`;
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day left' : `${days} days left`;
}

export function toPoll(row: PollRow, now: number): NonNullable<FeedPost['poll']> {
  return {
    ...(row.question ? { question: row.question } : {}),
    options: row.options.map((o) => ({ label: o.label, votes: o.votes })),
    endsIn: pollEndsIn(row.ends_at, now, row.closed),
    ...(row.mine != null ? { mine: row.mine } : {}),
    ...(row.closed || ms(row.ends_at) <= now ? { closed: true } : {}),
  };
}

const REASONS: Record<string, string> = {
  following: 'You follow them',
  space: 'From a space you’re in',
  department: 'From your department',
  level: 'From your level',
  official: 'An official campus account',
  self: 'Your own post',
  promoted: 'Promoted',
  engagement: 'Popular on campus',
  recency: 'Posted recently',
};

/** For you's score terms (`reasons`) in words, strongest first, at most three. */
export function explain(reasons: Record<string, number> | undefined): string[] {
  return Object.entries(reasons ?? {})
    .filter(([key, points]) => REASONS[key] && points > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key]) => REASONS[key]);
}

/** Money comes from the database in kobo; the cards show naira. */
const naira = (kobo: number) => Math.round(kobo) / 100;

export function toPost(row: PostRow, ctx: RowContext): FeedPost {
  const m = row.media;
  const media: FeedPost['media'] | undefined = m
    ? {
        kind: m.kind,
        // A video post shows its clip's poster and opens the clip in Trends.
        photos: m.kind === 'video' ? (m.poster ? [m.poster] : []) : (m.photos ?? []),
        ...(m.filter ? { filter: m.filter as FilterId } : {}),
        ...(m.clipId ? { clipId: m.clipId } : {}),
      }
    : undefined;
  return {
    id: row.id,
    authorId: row.author.id,
    time: '',
    at: ctx.toDeviceMs(ms(row.created_at)),
    ...(row.space ? { space: row.space } : {}),
    ...(row.kind === 'announcement' ? { kind: 'announcement' as const } : {}),
    text: row.body ?? '',
    ...(media ? { media } : {}),
    ...(row.poll ? { poll: toPoll(row.poll, ctx.now) } : {}),
    ...(row.event
      ? {
          event: {
            id: row.event.id,
            title: row.event.title,
            when: ctx.when(ms(row.event.starts_at)),
            where: row.event.venue ?? '',
            price: naira(row.event.price_kobo),
            going: row.event.going,
          },
        }
      : {}),
    ...(row.listing ? { listing: { id: row.listing.id, title: row.listing.title, price: naira(row.listing.price_kobo), condition: row.listing.condition ?? '' } } : {}),
    ...(row.vendor_id ? { vendorId: row.vendor_id } : {}),
    ...(row.promoted ? { promoted: true } : {}),
    likes: row.likes,
    comments: row.comments,
    reposts: row.reposts,
    ...(m?.kind === 'video' && m.views != null ? { views: m.views } : {}),
    ...(row.trending_rank ? { trendingRank: row.trending_rank } : {}),
    ...(row.top_comment ? { topComment: { authorId: row.top_comment.author.id, text: row.top_comment.body } } : {}),
    liked: !!row.liked,
    saved: !!row.saved,
    reposted: !!row.reposted,
    mine: !!row.mine,
    ...(row.under_review ? { underReview: true } : {}),
    ...(row.reasons && explain(row.reasons).length ? { why: explain(row.reasons) } : {}),
  };
}

export function toClip(row: ClipRow, ctx: Pick<RowContext, 'toDeviceMs'>): FeedClip {
  return {
    id: row.id,
    authorId: row.author.id,
    caption: row.caption ?? '',
    sound: row.sound || `Original sound — ${row.author.name}`,
    video: { low: row.video.low, high: row.video.high },
    ...(row.poster ? { poster: row.poster } : {}),
    topics: (row.topics ?? []).filter((t): t is ClipTopic => (TOPICS as readonly string[]).includes(t)),
    likes: row.likes,
    comments: row.comments,
    shares: row.shares,
    views: row.views,
    ...(row.vendor_id ? { vendorId: row.vendor_id } : {}),
    ...(row.top_comment ? { topComment: { authorId: row.top_comment.author.id, text: row.top_comment.body } } : {}),
    at: ctx.toDeviceMs(ms(row.created_at)),
    liked: !!row.liked,
    saved: !!row.saved,
    mine: !!row.mine,
  };
}

/** A comment on a post or a clip (`postId` is whichever it's on, as the sheet expects). */
export function toComment(row: CommentRow, targetId: string, ctx: Pick<RowContext, 'toDeviceMs'>): FeedComment {
  return {
    id: row.id,
    postId: targetId,
    authorId: row.author.id,
    text: row.body,
    at: ctx.toDeviceMs(ms(row.created_at)),
    likes: row.likes,
    ...(row.parent_id ? { parentId: row.parent_id } : {}),
    liked: !!row.liked,
    mine: !!row.mine,
  };
}

/**
 * The stories row shows one bubble per person; the viewer plays every story in order. Returns
 * `bubbles` (each person's latest story, grey once you've watched them all), `all` (every story,
 * grouped by person) with `start[i]`, where person i's stories begin in `all` (at their first one
 * you haven't seen), and `mine`, your own latest story, which sits on the "Add story" tile.
 */
export function toStories(groups: StoryGroupRow[]): { bubbles: Story[]; all: Story[]; start: number[]; mine?: Story } {
  const bubbles: Story[] = [];
  const all: Story[] = [];
  const start: number[] = [];
  let mine: Story | undefined;
  for (const g of groups) {
    const label = g.author.name.split(/\s+/)[0] || g.author.name;
    const items = g.stories.filter((s) => s.photo);
    if (items.length === 0) continue;
    const latest = items[items.length - 1];
    if (g.mine) {
      mine = { id: latest.id, authorId: g.author.id, label: 'Your story', photo: latest.photo! };
      continue;
    }
    const firstUnseen = items.findIndex((s) => !s.seen);
    start.push(all.length + (firstUnseen < 0 ? 0 : firstUnseen));
    for (const s of items) all.push({ id: s.id, authorId: g.author.id, label: s.label || label, photo: s.photo!, ...(s.seen ? { seen: true } : {}) });
    bubbles.push({ id: latest.id, authorId: g.author.id, label, photo: latest.photo!, ...(g.seen ? { seen: true } : {}) });
  }
  return { bubbles, all, start, ...(mine ? { mine } : {}) };
}

/** Every person a page of rows mentions (authors and top commenters), for the author registry. */
export function authorsIn(rows: (PostRow | ClipRow | CommentRow)[]): AuthorRow[] {
  const out: AuthorRow[] = [];
  for (const r of rows) {
    out.push(r.author);
    if ('top_comment' in r && r.top_comment) out.push(r.top_comment.author);
  }
  return out;
}

export function toTag(row: TagRow): TrendingTag {
  return { tag: row.tag, posts: row.posts, context: 'Trending on campus' };
}
