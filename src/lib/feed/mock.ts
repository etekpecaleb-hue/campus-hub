/**
 * Mock mode: the prototype's feed rules, unchanged — which sample posts and clips each tab shows,
 * and how a like or a vote adds to the counts. The screens call these in mock mode (live mode asks
 * the database instead), so the prototype behaves exactly as it always has. Pure: the unit tests
 * run it in plain Node.
 */
import type { Clip, ClipTopic } from '../../data/clips';
import type { Post } from '../../data/feed';

export type FeedTab = 'foryou' | 'trending' | 'spaces' | 'following';
export type ClipsTopic = 'all' | 'following' | ClipTopic;

type Flags = Record<string, unknown>;

/**
 * The feed tab's posts: yours first, then the samples; muted people and posts the team took down
 * leave; Saved shows only bookmarks; then the tab and the hashtag narrow it.
 */
export function mockFeedList<P extends Post>(o: {
  mine: P[];
  posts: P[];
  muted: Flags;
  removed: Flags;
  saved: Flags;
  savedOnly: boolean;
  tab: FeedTab;
  tag?: string;
  following: ReadonlySet<string>;
}): P[] {
  let all = [...o.mine, ...o.posts].filter((p) => !o.muted[p.authorId] && !o.removed[p.id]);
  if (o.savedOnly) return all.filter((p) => o.saved[p.id]);
  if (o.tab === 'trending') all = all.filter((p) => p.trendingRank).sort((a, b) => a.trendingRank! - b.trendingRank!);
  if (o.tab === 'spaces') all = all.filter((p) => p.space);
  if (o.tab === 'following') all = all.filter((p) => o.following.has(p.authorId));
  const tag = o.tag;
  if (tag) all = all.filter((p) => p.text.toLowerCase().includes(tag.toLowerCase()));
  return all;
}

/** Trends' clips: yours first, then the samples, minus hidden and taken-down ones, for the topic. */
export function mockClipList<C extends Clip>(o: {
  mine: C[];
  clips: C[];
  hidden: Flags;
  removed: Flags;
  follows: Flags;
  following: ReadonlySet<string>;
  topic: ClipsTopic;
}): C[] {
  return [...o.mine, ...o.clips].filter(
    (c) =>
      !o.hidden[c.id] &&
      !o.removed[c.id] &&
      (o.topic === 'all' || (o.topic === 'following' ? o.following.has(c.authorId) || !!o.follows[c.authorId] : c.topics.includes(o.topic))),
  );
}

/** Yours: the prototype marks your posts and comments 'me'; live rows say `mine`. */
export const isMine = (x: { authorId: string; mine?: boolean }) => x.authorId === 'me' || !!x.mine;

/**
 * A count with your tap on it. `counted` says whether `count` already includes you (live posts
 * arrive counted; sample posts never do), so tapping on and off always lands back where it began.
 */
export function withMine(count: number, counted: boolean | undefined, on: boolean) {
  return Math.max(0, count - (counted ? 1 : 0)) + (on ? 1 : 0);
}

/**
 * A poll's votes with your vote on it: `counted` is the vote already in the counts (live polls
 * you voted in), `vote` the one on screen.
 */
export function pollTally(options: { votes: number }[], counted: number | null | undefined, vote: number | null) {
  const votes = options.map((o, i) => withMine(o.votes, counted === i, vote === i));
  return { votes, total: votes.reduce((n, v) => n + v, 0) };
}
