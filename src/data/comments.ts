import { authors, type Post } from './feed';

export type Comment = {
  id: string;
  postId: string;
  authorId: string;
  text: string;
  /** Device-clock ms; shown through timeAgo(). */
  at: number;
  likes: number;
  /** The comment this answers. Replies are one level deep, like Instagram. */
  parentId?: string;
};

const POOL = [
  'This is so true 😂',
  'Omo, I need this energy before exams',
  'Who else is going? 🙋🏾‍♀️',
  'Abeg drop the details',
  'The vibes were unmatched 🔥',
  'Saving this one 📌',
  'Congrats!! You deserve it 👏🏾',
  'See as e fine 😍',
  'Lmaooo I can’t with this campus',
  'We move 💪🏾',
  'Pls what time does it start?',
  'Tag your roommate 👀',
  'Where is this exactly? I need to go',
  'Na so e suppose be 🙌🏾',
  'Finally someone said it',
  'Are you people seeing this?? 😮',
];

const AUTHOR_REPLIES = ['Haha thank you 🙏🏾', 'Abi! You get am 😂', 'Exactly my point!', 'See you there 🔥'];

const now = Date.now();
const minsAgo = (m: number) => now - m * 60_000;

/** A small, stable number per post, so each post gets its own mix of comments. */
function seed(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/** The comments a post starts with: its top comment, a few from classmates, and the author answering. */
export function seedComments(post: Post): Comment[] {
  const h = seed(post.id);
  const others = Object.keys(authors).filter((id) => id !== post.authorId && id !== 'me');
  const list: Comment[] = [];
  if (post.topComment) {
    list.push({ id: `${post.id}-top`, postId: post.id, authorId: post.topComment.authorId, text: post.topComment.text, at: minsAgo(25), likes: 24 + (h % 40) });
  }
  const more = Math.max(0, Math.min(post.comments - list.length, 5));
  for (let i = 0; i < more; i++) {
    list.push({
      id: `${post.id}-c${i}`,
      postId: post.id,
      authorId: others[(h + i * 3) % others.length],
      text: POOL[(h + i * 7) % POOL.length],
      at: minsAgo(40 + i * 37),
      likes: (h >> i) % 18,
    });
  }
  if (post.topComment && post.comments > 3) {
    list.push({ id: `${post.id}-r0`, postId: post.id, authorId: post.authorId, text: AUTHOR_REPLIES[h % AUTHOR_REPLIES.length], at: minsAgo(18), likes: 3, parentId: `${post.id}-top` });
  }
  return list;
}
