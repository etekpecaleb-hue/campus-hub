/**
 * The campus feed and Trends. Mock mode keeps the prototype's rules (`mockFeedList`, `mockClipList`
 * over src/data and store/feed); live mode reads and writes through the database's feed functions
 * (`useLivePosts`, `liveFeed.*`). Screens branch on `isLive` and never touch supabase-js.
 */
export { feedApi, FeedError, feedErrorText, setFeedAuth } from './api';
export {
  authorOf,
  useAuthor,
  useLiveComments,
  useLiveFollows,
  useLivePosts,
  useLiveReel,
  useLiveStories,
  useLiveSuggestions,
  useLiveTags,
  useTrendingTags,
} from './hooks';
export * as liveFeed from './live';
export { listKey, useLiveFeed, type CommentTarget } from './live';
export { isMine, mockClipList, mockFeedList, pollTally, withMine, type ClipsTopic, type FeedTab } from './mock';
export type { FeedClip, FeedComment, FeedPost, NewPost, TrendingTag, TrendsTopic } from './types';
