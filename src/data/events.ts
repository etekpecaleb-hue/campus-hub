import type { GradientName } from '@/theme/tokens';

import { photos } from './photos';

export type EventCategory = 'Social' | 'Tech' | 'Sports' | 'Culture' | 'Careers';

export type TicketTier = {
  id: string;
  name: string;
  price: number;
  perks: string;
  /** Tickets left in this tier; omitted when there are plenty. */
  left?: number;
};

export type CampusEvent = {
  id: string;
  title: string;
  /** Person/organisation id from `people` — the organiser. */
  hostId: string;
  communityId?: string;
  category: EventCategory;
  photo: string;
  emoji: string;
  gradient: GradientName;
  /** Weekly slot (0 = Sunday, or 'today'); the next date is worked out from network time. */
  weekday: number | 'today';
  /** Minutes after midnight, campus time. */
  start: number;
  /** Live mode: the exact start (ms, network time) from the database; it overrides the weekly slot. */
  startsAt?: number;
  durationMin: number;
  venue: string;
  /** The spot on the campus map, when the venue is on it (for walking directions). */
  placeId?: string;
  going: number;
  capacity: number;
  /** Friends who are going — the strongest reason students show up. */
  friends: string[];
  about: string;
  highlights: string[];
  dressCode?: string;
  tiers: TicketTier[];
};

export const EVENT_CATEGORIES: { key: EventCategory | 'All'; emoji: string }[] = [
  { key: 'All', emoji: '✨' },
  { key: 'Social', emoji: '🎉' },
  { key: 'Tech', emoji: '💻' },
  { key: 'Sports', emoji: '⚽' },
  { key: 'Culture', emoji: '🎭' },
  { key: 'Careers', emoji: '💼' },
];

export const events: CampusEvent[] = [
  {
    id: 'games-night',
    title: 'Hostel A Games Night',
    hostId: 'amina-hall',
    communityId: 'amina-hall',
    category: 'Social',
    photo: photos.crowd,
    emoji: '🎮',
    gradient: 'coral',
    weekday: 'today',
    start: 20 * 60,
    durationMin: 180,
    venue: 'Hostel A common room',
    placeId: 'hostel-a',
    going: 85,
    capacity: 120,
    friends: ['dayo', 'seyi'],
    about: 'FIFA tournament, Ludo, Whot and Ayo with the whole hall. Winners of the FIFA bracket get free jollof for a week from Mama Put.',
    highlights: ['FIFA 26 knockout bracket — sign up at the door', 'Snacks and zobo on the house', 'Light-out friendly: we run on the hall generator'],
    tiers: [{ id: 'entry', name: 'Entry', price: 500, perks: 'All games, snacks & drinks' }],
  },
  {
    id: 'football-final',
    title: 'Inter-faculty Final: Science vs Engineering',
    hostId: 'cvu-football',
    communityId: 'cvu-football',
    category: 'Sports',
    photo: photos.football,
    emoji: '⚽',
    gradient: 'gold',
    weekday: 4,
    start: 16 * 60,
    durationMin: 120,
    venue: 'Sports field',
    placeId: 'sports',
    going: 1100,
    capacity: 3000,
    friends: ['tunde', 'dayo', 'chidi'],
    about: 'Two seasons, one trophy. Science are chasing a first title in six years; Engineering have not lost at home since 2024. Wear your faculty colours.',
    highlights: ['Live commentary on campus radio', 'Half-time penalty shoot-out for fans', 'Trophy presentation by the Dean of Students'],
    tiers: [
      { id: 'open', name: 'Open stand', price: 0, perks: 'First come, first seated' },
      { id: 'covered', name: 'Covered stand', price: 500, perks: 'Shade, reserved seat & free water', left: 40 },
    ],
  },
  {
    id: 'nacoss-dinner',
    title: 'NACOSS Departmental Dinner',
    hostId: 'nacoss',
    communityId: 'nacoss',
    category: 'Social',
    photo: photos.celebration,
    emoji: '🎉',
    gradient: 'raspberry',
    weekday: 5,
    start: 19 * 60,
    durationMin: 240,
    venue: 'Convocation Arena',
    placeId: 'convocation',
    going: 214,
    capacity: 400,
    friends: ['femi', 'chidi', 'ngozi'],
    about: 'The biggest night on the Computer Science calendar: dinner, awards and a dance floor that does not quit. Final-year students get a special send-forth.',
    highlights: ['Three-course dinner & mocktails', 'Awards: Most Likely to Build a Unicorn, Best Dressed & more', 'Live band, then DJ until 11 PM'],
    dressCode: 'Black & gold',
    tiers: [
      { id: 'regular', name: 'Regular', price: 5000, perks: 'Dinner, drinks & dance floor' },
      { id: 'duo', name: 'Duo', price: 9000, perks: 'Two regular seats — bring your plus-one' },
      { id: 'vip', name: 'VIP', price: 12000, perks: 'Front tables, souvenir & photo-booth priority', left: 14 },
    ],
  },
  {
    id: 'hackathon',
    title: 'RSU Hackathon 2026',
    hostId: 'tech-society',
    communityId: 'tech-society',
    category: 'Tech',
    photo: photos.hackathon,
    emoji: '🧑🏾‍💻',
    gradient: 'night',
    weekday: 6,
    start: 9 * 60,
    durationMin: 24 * 60,
    venue: 'Centre for Continuous Education',
    placeId: 'cce',
    going: 96,
    capacity: 150,
    friends: ['kemi', 'chidi'],
    about: '24 hours to build something students actually need. Teams of up to four; beginners welcome — mentors pair you up on the morning.',
    highlights: ['₦500,000 in prizes + internship interviews', 'Mentors from Lagos and Abuja startups', 'Meals, power & fast Wi-Fi through the night'],
    tiers: [
      { id: 'hacker', name: 'Hacker', price: 0, perks: 'Build in a team of up to 4', left: 54 },
      { id: 'demo', name: 'Demo-day seat', price: 0, perks: 'Watch the final demos & awards on Sunday' },
    ],
  },
  {
    id: 'culture-night',
    title: 'Culture Night: Roots',
    hostId: 'dance-club',
    communityId: 'dance-crew',
    category: 'Culture',
    photo: photos.festival,
    emoji: '💃🏾',
    gradient: 'flame',
    weekday: 6,
    start: 18 * 60,
    durationMin: 240,
    venue: 'Convocation Arena',
    placeId: 'convocation',
    going: 640,
    capacity: 900,
    friends: ['ada', 'amaka', 'zainab'],
    about: 'Every state, one stage. Dance, spoken word, fashion parade and food stalls from every corner of Nigeria.',
    highlights: ['Atilogwu, Bata and Swange performances', 'Fashion parade: best traditional attire wins ₦50k', 'Food stalls from 12 campus vendors'],
    dressCode: 'Traditional attire',
    tiers: [
      { id: 'regular', name: 'Regular', price: 2000, perks: 'All performances + food court' },
      { id: 'vip', name: 'VIP', price: 5000, perks: 'Front row & backstage meet-up', left: 22 },
    ],
  },
  {
    id: 'photo-walk',
    title: 'Golden Hour Photo Walk',
    hostId: 'amaka',
    communityId: 'photo-club',
    category: 'Culture',
    photo: photos.sunset,
    emoji: '📸',
    gradient: 'peach',
    weekday: 0,
    start: 17 * 60,
    durationMin: 90,
    venue: 'RSU Road gate',
    placeId: 'gate',
    going: 22,
    capacity: 30,
    friends: ['amaka'],
    about: 'A slow walk around the lake at sunset with the Photography Club. Learn composition and phone-editing tricks — any camera, phones welcome.',
    highlights: ['Composition basics in 15 minutes', 'Lightroom mobile presets to keep', 'Best shot gets featured on the campus feed'],
    tiers: [{ id: 'free', name: 'Free spot', price: 0, perks: 'Bring any camera — phones welcome', left: 8 }],
  },
  {
    id: 'careers-fair',
    title: 'Tech & Data Careers Fair',
    hostId: 'fos',
    communityId: 'faculty-science',
    category: 'Careers',
    photo: photos.graduation,
    emoji: '💼',
    gradient: 'dusk',
    weekday: 2,
    start: 10 * 60,
    durationMin: 360,
    venue: 'Faculty of Science',
    placeId: 'science',
    going: 430,
    capacity: 800,
    friends: ['chidi', 'kemi', 'femi'],
    about: 'Meet fintechs, banks and startups hiring interns and graduates. SIWES coordinators will be on hand to match 300L students with placements.',
    highlights: ['20+ employers including fintechs and banks', 'Free CV reviews from 10 AM to 12 noon', 'SIWES placement desk for 300L'],
    dressCode: 'Corporate',
    tiers: [{ id: 'free', name: 'Free pass', price: 0, perks: 'Bring 5 printed CVs — Print Hub is next door' }],
  },
];

export const eventById = (id: string) => events.find((e) => e.id === id);

export const fromPrice = (e: CampusEvent) => Math.min(...e.tiers.map((t) => t.price));
