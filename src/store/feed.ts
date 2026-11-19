import { create } from 'zustand';

import type { Clip } from '@/data/clips';
import type { Comment } from '@/data/comments';
import type { Post } from '@/data/feed';

type NewPost = Omit<Post, 'id' | 'authorId' | 'time' | 'likes' | 'comments' | 'reposts'>;

/** Why a post left your feed: you said "Not interested", or you reported it. */
export type HiddenReason = 'not-interested' | 'reported';

type FeedState = {
  /** The student's own posts this session, newest first (shown above the seeded feed). */
  mine: Post[];
  addPost: (post: NewPost) => void;
  deletePost: (id: string) => void;
  /** Bookmarked posts — the bookmark button and the long-press menu share this. */
  saved: Record<string, true>;
  toggleSave: (id: string) => void;
  /** Posts taken out of your feed, shown as a slim "hidden" card until you leave. */
  hidden: Record<string, HiddenReason>;
  hide: (id: string, reason: HiddenReason) => void;
  unhide: (id: string) => void;
  /** People whose posts you've muted — hidden without unfollowing them. */
  mutedAuthors: Record<string, true>;
  toggleMuteAuthor: (authorId: string) => void;
  /** Comments you wrote, by post. The ones a post starts with come from data/comments. */
  comments: Record<string, Comment[]>;
  addComment: (postId: string, text: string, parentId?: string) => void;
  deleteComment: (postId: string, commentId: string) => void;
  likedComments: Record<string, true>;
  toggleCommentLike: (commentId: string) => void;
  /** Comments you reported — hidden for you. */
  hiddenComments: Record<string, true>;
  hideComment: (commentId: string) => void;
  /** Clips you posted this session, newest first. Returns the new clip's id. */
  myClips: Clip[];
  addClip: (clip: Pick<Clip, 'caption' | 'video'>) => string;
  /** Hearts you gave clips. */
  liked: Record<string, true>;
  toggleLike: (id: string) => void;
  /** People you followed here (on top of the ones you already follow). */
  follows: Record<string, true>;
  follow: (authorId: string) => void;
  /** Stories you have watched: their orbit turns grey. */
  seenStories: Record<string, true>;
  seeStory: (id: string) => void;
};

/** Adds `key` to a set-like record, or removes it when it's already there. */
function flip(map: Record<string, true>, key: string) {
  const next = { ...map };
  if (next[key]) delete next[key];
  else next[key] = true;
  return next;
}

let seq = 0;

export const useFeed = create<FeedState>((set) => ({
  seenStories: {},
  seeStory: (id) => set((s) => (s.seenStories[id] ? s : { seenStories: { ...s.seenStories, [id]: true } })),
  mine: [],
  addPost: (post) =>
    set((s) => ({ mine: [{ ...post, id: `p-me-${Date.now()}`, authorId: 'me', time: 'now', likes: 0, comments: 0, reposts: 0 }, ...s.mine] })),
  deletePost: (id) => set((s) => ({ mine: s.mine.filter((p) => p.id !== id) })),
  saved: {},
  toggleSave: (id) => set((s) => ({ saved: flip(s.saved, id) })),
  hidden: {},
  hide: (id, reason) => set((s) => ({ hidden: { ...s.hidden, [id]: reason } })),
  unhide: (id) =>
    set((s) => {
      const hidden = { ...s.hidden };
      delete hidden[id];
      return { hidden };
    }),
  mutedAuthors: {},
  toggleMuteAuthor: (authorId) => set((s) => ({ mutedAuthors: flip(s.mutedAuthors, authorId) })),
  comments: {},
  addComment: (postId, text, parentId) =>
    set((s) => ({
      comments: {
        ...s.comments,
        [postId]: [...(s.comments[postId] ?? []), { id: `cm-${Date.now().toString(36)}${(seq++).toString(36)}`, postId, authorId: 'me', text, at: Date.now(), likes: 0, parentId }],
      },
    })),
  deleteComment: (postId, commentId) =>
    set((s) => ({ comments: { ...s.comments, [postId]: (s.comments[postId] ?? []).filter((c) => c.id !== commentId && c.parentId !== commentId) } })),
  likedComments: {},
  toggleCommentLike: (commentId) => set((s) => ({ likedComments: flip(s.likedComments, commentId) })),
  hiddenComments: {},
  hideComment: (commentId) => set((s) => ({ hiddenComments: { ...s.hiddenComments, [commentId]: true } })),
  myClips: [],
  addClip: ({ caption, video }) => {
    const id = `clip-me-${Date.now().toString(36)}`;
    set((s) => ({
      myClips: [{ id, authorId: 'me', caption, sound: 'Original sound — you', video, topics: ['campus'], likes: 0, comments: 0, shares: 0, views: 0, at: Date.now() }, ...s.myClips],
    }));
    return id;
  },
  liked: {},
  toggleLike: (id) => set((s) => ({ liked: flip(s.liked, id) })),
  follows: {},
  follow: (authorId) => set((s) => ({ follows: { ...s.follows, [authorId]: true } })),
}));
