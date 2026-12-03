import type { FilterId } from '@/components/ui/photo-filters';

import { photos } from './photos';

export type AuthorBadge = 'official' | 'vendor' | 'club';

export type Author = {
  id: string;
  name: string;
  handle: string;
  initials: string;
  avatar?: string;
  verified?: boolean;
  badge?: AuthorBadge;
  meta: string;
};

export const authors: Record<string, Author> = {
  me: { id: 'me', name: 'Tobi Adeyemi', handle: '@tobi.dev', initials: 'TA', avatar: photos.tobi, meta: 'Computer Science · 300L' },
  femi: { id: 'femi', name: 'Femi Adebayo', handle: '@femi.rep', initials: 'FA', avatar: photos.femi, badge: 'official', meta: 'Class Rep · CSC 300L' },
  amaka: { id: 'amaka', name: 'Amaka Obi', handle: '@amaka.shoots', initials: 'AO', avatar: photos.amaka, verified: true, meta: 'Mass Comm · 200L' },
  'cvu-football': { id: 'cvu-football', name: 'RSU Football', handle: '@rsufootball', initials: 'CF', avatar: photos.football, badge: 'club', meta: 'Sports club · 2.3k members' },
  'grill-masters': { id: 'grill-masters', name: 'Grill Masters Suya', handle: '@grillmasters', initials: 'GM', avatar: photos.suya, badge: 'vendor', meta: 'Vendor · Food Court' },
  chidi: { id: 'chidi', name: 'Chidi Okafor', handle: '@chidi_codes', initials: 'CO', avatar: photos.chidi, meta: 'Computer Science · 400L' },
  'tech-society': { id: 'tech-society', name: 'Tech Society RSU', handle: '@techsoc', initials: 'TS', avatar: photos.hackathon, badge: 'club', meta: 'Club · 1.4k members' },
  zainab: { id: 'zainab', name: 'Zainab Bello', handle: '@zee.thrift', initials: 'ZB', avatar: photos.zainab, meta: 'Economics · 300L' },
  'dance-club': { id: 'dance-club', name: 'RSU Dance Crew', handle: '@rsudance', initials: 'DC', avatar: photos.dance, badge: 'club', meta: 'Club · Culture & arts' },
  'amina-hall': { id: 'amina-hall', name: 'Hostel A', handle: '@hostel_a', initials: 'HA', badge: 'official', meta: 'Hostel · Official' },
  nacoss: { id: 'nacoss', name: 'NACOSS RSU', handle: '@nacoss_rsu', initials: 'NC', avatar: photos.celebration, badge: 'official', meta: 'Departmental association' },
  ngozi: { id: 'ngozi', name: 'Ngozi Eze', handle: '@ngozi.creates', initials: 'NE', avatar: photos.ngozi, meta: 'Fine Arts · 300L' },
  seyi: { id: 'seyi', name: 'Seyi Bakare', handle: '@seyibeats', initials: 'SB', avatar: photos.seyi, verified: true, meta: 'Music producer · 400L' },
  tunde: { id: 'tunde', name: 'Tunde Ajayi', handle: '@tunde.fc', initials: 'TA', avatar: photos.tunde, meta: 'Mech. Eng · 300L' },
  kemi: { id: 'kemi', name: 'Kemi Alade', handle: '@kemi.ux', initials: 'KA', avatar: photos.kemi, meta: 'Tech Society lead' },
  ada: { id: 'ada', name: 'Ada Nwosu', handle: '@ada.moves', initials: 'AN', avatar: photos.ada, meta: 'Dance Crew captain' },
};

export type Post = {
  id: string;
  authorId: string;
  time: string;
  space?: string;
  kind?: 'announcement';
  text: string;
  media?: {
    kind: 'photo' | 'video' | 'gallery';
    photos: string[];
    duration?: string;
    /** Photos in the album beyond the ones previewed. */
    more?: number;
    /** The camera filter the author picked. */
    filter?: FilterId;
    /** Videos open in Trends at this clip. */
    clipId?: string;
  };
  poll?: { question?: string; options: { label: string; votes: number }[]; endsIn: string };
  event?: { id: string; title: string; when: string; where: string; price: number; going: number };
  listing?: { id: string; title: string; price: number; condition: string };
  vendorId?: string;
  promoted?: boolean;
  likes: number;
  comments: number;
  reposts: number;
  views?: number;
  trendingRank?: number;
  topComment?: { authorId: string; text: string };
};

export const posts: Post[] = [
  {
    id: 'p-chidi',
    authorId: 'chidi',
    time: '42m',
    text: 'Unpopular opinion: 8am lectures should be illegal. Nobody is learning anything at that hour, we are all just existing 😭 #8amLectures',
    likes: 3420,
    comments: 412,
    reposts: 290,
    views: 21400,
    trendingRank: 1,
    topComment: { authorId: 'amaka', text: 'Say it louder for the lecturers at the back 📢' },
  },
  {
    id: 'p-amaka',
    authorId: 'amaka',
    time: '1h',
    text: 'The sunset over the sports field really said: forget your 8am lecture, look at me 🌅 #CampusMoments',
    media: { kind: 'photo', photos: [photos.sunset] },
    likes: 1240,
    comments: 86,
    reposts: 132,
    views: 9800,
    trendingRank: 3,
    topComment: { authorId: 'chidi', text: 'This lake is the only thing in this school that never disappoints 😂' },
  },
  {
    id: 'p-femi',
    authorId: 'femi',
    time: '18m',
    space: 'CSC 300L',
    kind: 'announcement',
    text: '📌 CSC 305 test has been moved to Friday, 10am in the lecture theatre. Come with your calculators — phones stay outside the hall 🙏🏾',
    likes: 342,
    comments: 58,
    reposts: 41,
  },
  {
    id: 'p-grill',
    authorId: 'grill-masters',
    time: '2h',
    vendorId: 'grill-masters',
    promoted: true,
    text: '2-for-1 beef suya from 6pm tonight 🔥 Pull up to the Grill Corner or order straight from Campus Hub.',
    media: { kind: 'photo', photos: [photos.skewers] },
    likes: 389,
    comments: 44,
    reposts: 27,
  },
  {
    id: 'p-football',
    authorId: 'cvu-football',
    time: '3h',
    text: 'Inter-faculty final this Saturday ⚽ Who is lifting the cup? #ScienceVsEngineering',
    poll: {
      options: [
        { label: 'Faculty of Science 🔬', votes: 1241 },
        { label: 'Faculty of Engineering ⚙️', votes: 899 },
      ],
      endsIn: '1 day left',
    },
    likes: 512,
    comments: 230,
    reposts: 64,
  },
  {
    id: 'p-tech',
    authorId: 'tech-society',
    time: '4h',
    text: 'Registration closes TONIGHT ⏰ Teams of 2–4. Beginners welcome — mentors from Lagos startups will be on ground 🚀 #RSUHackathon',
    media: { kind: 'photo', photos: [photos.hackathon] },
    event: { id: 'hackathon', title: 'RSU Hackathon 2026', when: 'Sat · 9:00 AM', where: 'Centre for Continuous Education', price: 0, going: 96 },
    likes: 876,
    comments: 120,
    reposts: 188,
    trendingRank: 2,
  },
  {
    id: 'p-dance',
    authorId: 'dance-club',
    time: '5h',
    text: 'Rehearsals for Friday’s culture night are getting SERIOUS 🔥💃🏾 Who is coming? #CultureNight',
    media: { kind: 'video', photos: [photos.dance], duration: '0:42', clipId: 'clip-dance' },
    likes: 2100,
    comments: 167,
    reposts: 210,
    views: 8900,
    trendingRank: 4,
  },
  {
    id: 'p-zainab',
    authorId: 'zainab',
    time: '6h',
    text: 'Clearing out before exams 😅 Barely used laptop charger + wireless mouse. ₦12k for both, I can drop it at any hostel.',
    media: { kind: 'photo', photos: [photos.charger] },
    listing: { id: 'l-charger', title: 'Laptop charger (65W) + wireless mouse', price: 12000, condition: 'Used · like new' },
    likes: 54,
    comments: 19,
    reposts: 6,
  },
  {
    id: 'p-amina',
    authorId: 'amina-hall',
    time: '7h',
    space: 'Hostel A',
    kind: 'announcement',
    text: '💧 Water will be off in Block C today from 2–4pm for pipe repairs. Please fill your buckets before then. #HostelAWater',
    likes: 120,
    comments: 64,
    reposts: 33,
  },
  {
    id: 'p-nacoss',
    authorId: 'nacoss',
    time: '9h',
    space: 'CSC 300L',
    text: 'Departmental dinner is ON 🎉 Dress code: Black & Gold ✨ Tickets are ₦5,000 — grab yours on Campus Hub before they sell out.',
    media: { kind: 'gallery', photos: [photos.celebration, photos.crowd, photos.graduation], more: 12 },
    event: { id: 'nacoss-dinner', title: 'NACOSS Departmental Dinner', when: 'Fri · 7:00 PM', where: 'Convocation Arena', price: 5000, going: 214 },
    likes: 640,
    comments: 98,
    reposts: 75,
  },
];

/** Who you follow from the start: friends, your class rep and your clubs. */
export const following = new Set(['me', 'amaka', 'chidi', 'tech-society', 'femi', 'cvu-football']);

export type Story = { id: string; authorId: string; label: string; photo: string; seen?: boolean };

export const stories: Story[] = [
  { id: 's-amaka', authorId: 'amaka', label: 'Amaka', photo: photos.sunset },
  { id: 's-football', authorId: 'cvu-football', label: 'RSU Football', photo: photos.football },
  { id: 's-grill', authorId: 'grill-masters', label: 'Grill Masters', photo: photos.suya },
  { id: 's-dance', authorId: 'dance-club', label: 'Dance Crew', photo: photos.dance },
  { id: 's-chidi', authorId: 'chidi', label: 'Chidi', photo: photos.studying },
  { id: 's-ngozi', authorId: 'ngozi', label: 'Ngozi', photo: photos.festival },
  { id: 's-seyi', authorId: 'seyi', label: 'Seyi', photo: photos.crowd, seen: true },
  { id: 's-tunde', authorId: 'tunde', label: 'Tunde', photo: photos.football, seen: true },
];

export const trending = [
  { tag: '#8amLectures', posts: 3400, context: 'Trending on campus' },
  { tag: '#ScienceVsEngineering', posts: 2140, context: 'Sports · Live poll' },
  { tag: '#RSUHackathon', posts: 1200, context: 'Tech · Closes tonight' },
  { tag: '#CampusMoments', posts: 980, context: 'Photography' },
  { tag: '#CultureNight', posts: 760, context: 'Events · Friday' },
  { tag: '#HostelAWater', posts: 640, context: 'Hostel A' },
];

export const suggestions = ['tech-society', 'dance-club', 'ngozi', 'seyi'];
