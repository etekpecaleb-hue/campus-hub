import type { Post } from './feed';
import { photos } from './photos';

/** What a clip is about — the filter chips on the Clips page. */
export type ClipTopic = 'food' | 'sports' | 'music' | 'study' | 'campus';

export type Clip = {
  id: string;
  authorId: string;
  caption: string;
  /** "Original sound — Amaka" */
  sound: string;
  /** A light file for phones and Data Saver, a sharper one for big screens. */
  video: { low: string; high: string };
  /** Shown until the first frame arrives. Your own clips have none. */
  poster?: string;
  topics: ClipTopic[];
  likes: number;
  comments: number;
  shares: number;
  views: number;
  /** A store's clip leads to its storefront. */
  vendorId?: string;
  topComment?: { authorId: string; text: string };
  /** Device ms, for your own clips. */
  at?: number;
};

/**
 * Sample clips from Mixkit (free stock licence) stand in until students upload their own. Mixkit
 * serves a 360p file (about 1 MB) and a 720p one per clip.
 */
const mixkit = (id: number) => ({ low: `https://assets.mixkit.co/videos/${id}/${id}-360.mp4`, high: `https://assets.mixkit.co/videos/${id}/${id}-720.mp4` });

export const clips: Clip[] = [
  {
    id: 'clip-dance',
    authorId: 'dance-club',
    caption: 'Culture Night rehearsals, day 3 🔥 Friday is going to be crazy. Who’s coming? #CultureNight #RSU',
    sound: 'Original sound — RSU Dance Crew',
    video: mixkit(51295),
    poster: photos.dance,
    topics: ['music', 'campus'],
    likes: 4200,
    comments: 318,
    shares: 640,
    views: 38100,
    topComment: { authorId: 'amaka', text: 'The third guy is HIM 😭🔥' },
  },
  {
    id: 'clip-8am',
    authorId: 'amaka',
    caption: 'POV: 8am lecture and the whole of Faculty of Science is late 😭 #CampusMoments',
    sound: 'Original sound — Amaka Obi',
    video: mixkit(4519),
    poster: photos.campusAerial,
    topics: ['campus'],
    likes: 1830,
    comments: 96,
    shares: 210,
    views: 12900,
    topComment: { authorId: 'chidi', text: 'Na me be the one running at the back 😂' },
  },
  {
    id: 'clip-suya',
    authorId: 'grill-masters',
    caption: 'Fresh suya straight off the fire 🔥 Order to your hostel on Campus Hub — ready in 20 minutes. #CampusFood',
    sound: 'Sizzle sounds — Grill Masters Suya',
    video: mixkit(32588),
    poster: photos.suya,
    topics: ['food'],
    likes: 960,
    comments: 74,
    shares: 120,
    views: 8400,
    vendorId: 'grill-masters',
    topComment: { authorId: 'ngozi', text: 'Ordering 2 sticks right now 🤤' },
  },
  {
    id: 'clip-library',
    authorId: 'zainab',
    caption: 'Library till 2am. Exam szn has entered 📚😩 #ExamSzn #CSC305',
    sound: 'Lo-fi study beats',
    video: mixkit(9011),
    poster: photos.studying,
    topics: ['study'],
    likes: 2400,
    comments: 188,
    shares: 302,
    views: 19700,
    topComment: { authorId: 'femi', text: 'Past questions are in the Library tab, don’t suffer 🙏🏾' },
  },
  {
    id: 'clip-goal',
    authorId: 'cvu-football',
    caption: 'WHAT A FINISH ⚽ Inter-faculty semis. Science vs Engineering final is Saturday at the Sports Complex. #RSUFootball',
    sound: 'Crowd noise — RSU Football',
    video: mixkit(43499),
    poster: photos.football,
    topics: ['sports'],
    likes: 3100,
    comments: 241,
    shares: 512,
    views: 27400,
    topComment: { authorId: 'tunde', text: 'Engineering will collect it on Saturday 😤' },
  },
  {
    id: 'clip-beat',
    authorId: 'seyi',
    caption: 'New beat drop 🎶 Tag the friend who can’t sit still when this plays #Afrobeats',
    sound: 'Original sound — Seyi Bakare',
    video: mixkit(40356),
    poster: photos.crowd,
    topics: ['music'],
    likes: 5200,
    comments: 402,
    shares: 890,
    views: 44800,
  },
  {
    id: 'clip-hackathon',
    authorId: 'tech-society',
    caption: 'Hackathon brainstorm at the Food Court 💻🍛 Sign-ups close tonight! #Hackathon',
    sound: 'Original sound — Tech Society RSU',
    video: mixkit(4794),
    poster: photos.hackathon,
    topics: ['study', 'campus'],
    likes: 740,
    comments: 58,
    shares: 96,
    views: 6100,
  },
  {
    id: 'clip-court',
    authorId: 'ngozi',
    caption: 'Night shift at the courts 🌙 #RSUDance',
    sound: 'Original sound — Ngozi Eze',
    video: mixkit(51314),
    poster: photos.dance,
    topics: ['music'],
    likes: 2900,
    comments: 133,
    shares: 274,
    views: 21300,
  },
  {
    id: 'clip-kickups',
    authorId: 'tunde',
    caption: '100 kick-ups or I buy everyone shawarma 😅 #RSUFootball',
    sound: 'Original sound — Tunde Ajayi',
    video: mixkit(42541),
    poster: photos.football,
    topics: ['sports'],
    likes: 1250,
    comments: 87,
    shares: 140,
    views: 9800,
  },
  {
    id: 'clip-project',
    authorId: 'femi',
    caption: 'CSC 300L group project grind — presentations are next week, no excuses 😤 #CSC300L',
    sound: 'Original sound — Femi Adebayo',
    video: mixkit(48166),
    poster: photos.studying,
    topics: ['study'],
    likes: 610,
    comments: 49,
    shares: 33,
    views: 4900,
  },
  {
    id: 'clip-walk',
    authorId: 'chidi',
    caption: 'Walking back to Bello Hall like it’s a music video 🎧 #CampusMoments',
    sound: 'Original sound — Chidi Okafor',
    video: mixkit(4855),
    poster: photos.campusAerial,
    topics: ['campus', 'music'],
    likes: 880,
    comments: 41,
    shares: 52,
    views: 7300,
  },
];

export const clipById = (id: string) => clips.find((c) => c.id === id);

/** Clips reuse the post comments sheet, saved list and links. */
export const clipAsPost = (clip: Clip): Post => ({
  id: clip.id,
  authorId: clip.authorId,
  time: '',
  text: clip.caption,
  likes: clip.likes,
  comments: clip.comments,
  reposts: clip.shares,
  topComment: clip.topComment,
});
