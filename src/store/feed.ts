import { create } from 'zustand';

import type { Post } from '@/data/feed';

type NewPost = Omit<Post, 'id' | 'authorId' | 'time' | 'likes' | 'comments' | 'reposts'>;

type FeedState = {
  /** The student's own posts this session, newest first (shown above the seeded feed). */
  mine: Post[];
  addPost: (post: NewPost) => void;
};

export const useFeed = create<FeedState>((set) => ({
  mine: [],
  addPost: (post) =>
    set((s) => ({ mine: [{ ...post, id: `p-me-${Date.now()}`, authorId: 'me', time: 'now', likes: 0, comments: 0, reposts: 0 }, ...s.mine] })),
}));
