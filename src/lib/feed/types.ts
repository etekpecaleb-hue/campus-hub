/**
 * The feed and Trends as the database returns them (supabase/migrations/20261207200002_feed_actions
 * and 20261207200003_feed_ranking), and the few fields live mode adds to the prototype's types.
 * Types only: the unit tests load this in plain Node.
 */
import type { Clip, ClipTopic } from '../../data/clips';
import type { Comment } from '../../data/comments';
import type { Post } from '../../data/feed';

/** A person as the feed shows them (`feed_author`). */
export type AuthorRow = {
  id: string;
  name: string;
  handle?: string;
  /** A media ref (`avatars/…`) or a link, shown with `Avatar photo=`. */
  avatar?: string;
  badge?: 'official' | 'vendor';
  meta?: string;
  /** Follow suggestions only: why they're suggested. */
  reason?: string;
};

export type PollRow = {
  question?: string;
  options: { label: string; votes: number }[];
  ends_at?: string;
  total?: number;
  /** Your vote (0-based), when you've voted. */
  mine?: number;
  closed?: boolean;
};

export type PostRow = {
  id: string;
  author: AuthorRow;
  created_at: string;
  space?: string;
  community_id?: string;
  kind?: string;
  body?: string;
  /** Photos are media refs (`posts/<campus>/<owner>/<file>`); a video names its Trends clip. */
  media?: { kind: 'photo' | 'gallery' | 'video'; photos?: string[]; filter?: string; clipId?: string; poster?: string; views?: number };
  poll?: PollRow;
  event?: { id: string; title: string; starts_at: string; venue?: string | null; price_kobo: number; going: number };
  listing?: { id: string; title: string; price_kobo: number; condition?: string | null };
  vendor_id?: string;
  promoted?: boolean;
  likes: number;
  comments: number;
  reposts: number;
  liked?: boolean;
  saved?: boolean;
  reposted?: boolean;
  mine?: boolean;
  /** Your own post while reports keep it out of everyone else's feed. */
  under_review?: boolean;
  top_comment?: { author: AuthorRow; body: string };
  /** For you: the post's score and what made it up (see supabase/README.md → Feed and Trends). */
  score?: number;
  reasons?: Record<string, number>;
  trending_rank?: number;
};

export type ClipRow = {
  id: string;
  author: AuthorRow;
  created_at: string;
  caption?: string;
  sound?: string;
  video: { low: string; high: string };
  poster?: string;
  topics?: string[];
  vendor_id?: string;
  likes: number;
  comments: number;
  shares: number;
  views: number;
  liked?: boolean;
  saved?: boolean;
  mine?: boolean;
  top_comment?: { author: AuthorRow; body: string };
  score?: number;
  reasons?: Record<string, number>;
};

export type CommentRow = {
  id: string;
  parent_id?: string;
  author: AuthorRow;
  body: string;
  created_at: string;
  likes: number;
  liked?: boolean;
  mine?: boolean;
};

export type StoryRow = { id: string; photo?: string; label?: string; created_at: string; expires_at: string; seen?: boolean };
export type StoryGroupRow = { author: AuthorRow; stories: StoryRow[]; seen: boolean; mine: boolean };

export type TagRow = { tag: string; posts: number; score: number };

/** One page of a list. `next` is the cursor for the page after it; `off` means HQ switched the feature off. */
export type Page<T> = { items: T[]; next: string | null; off?: boolean };

/** The simple orders `feed_list` serves (For you is `feed_for`). */
export type FeedMode = 'latest' | 'following' | 'spaces' | 'tag' | 'saved' | 'trending';
export type TrendsTopic = 'all' | 'following' | ClipTopic;

export type ReportTarget = 'post' | 'clip' | 'comment';

/** What the composer sends: text, your uploaded photos (media refs), a poll, and where it goes. */
export type NewPost = {
  text: string;
  photos?: string[];
  filter?: string;
  /** One of your published Trends clips, shared as a video post. */
  clipId?: string;
  poll?: { question?: string; options: string[]; hours?: number };
  communityId?: string;
  eventId?: string;
  listingId?: string;
  vendorId?: string;
  announcement?: boolean;
};

// ── The prototype's types, plus what live mode knows about you ──────────────────────────────────

type Poll = NonNullable<Post['poll']> & { mine?: number; closed?: boolean };

/** A post as the cards show it. Sample posts leave the live fields out; `at` (device ms) replaces `time`. */
export type FeedPost = Omit<Post, 'poll'> & {
  poll?: Poll;
  at?: number;
  liked?: boolean;
  saved?: boolean;
  reposted?: boolean;
  mine?: boolean;
  underReview?: boolean;
  /** For you: what put it in your feed, strongest first ("You follow them", "Popular on campus"). */
  why?: string[];
};

export type FeedClip = Clip & { liked?: boolean; saved?: boolean; mine?: boolean };
export type FeedComment = Comment & { liked?: boolean; mine?: boolean };

/** A trending hashtag, as the cards show it. */
export type TrendingTag = { tag: string; posts: number; context: string };
