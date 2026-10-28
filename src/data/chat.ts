import { authors, type Author } from './feed';
import { photos } from './photos';

/** Everyone you can chat with: feed authors plus a few people who don't post publicly. */
export const people: Record<string, Author> = {
  ...authors,
  dayo: { id: 'dayo', name: 'Dayo Bankole', handle: '@dayo.b', initials: 'DB', meta: 'Roommate · CSC 300L' },
  emeka: { id: 'emeka', name: 'Emeka O.', handle: '@emeka.runs', initials: 'EO', meta: 'Campus Runner · Mech. Eng 300L' },
  fos: { id: 'fos', name: 'Faculty of Science', handle: '@cvu.science', initials: 'FS', badge: 'official', meta: 'Faculty office' },
};

export const personName = (id: string) => (id === 'me' ? 'You' : (people[id]?.name ?? 'Someone'));
export const firstName = (id: string) => personName(id).split(' ')[0];

// ── Contacts ────────────────────────────────────────────────────────────────

export type PhoneContact = { id: string; name: string; phone: string; personId?: string };

/** The phone's address book, matched against Campus Hub accounts. */
export const phoneContacts: PhoneContact[] = [
  { id: 'c-amaka', name: 'Amaka 📸', phone: '+234 806 ••• 4410', personId: 'amaka' },
  { id: 'c-chidi', name: 'Chidi CSC', phone: '+234 813 ••• 9902', personId: 'chidi' },
  { id: 'c-dayo', name: 'Dayo (Roomie)', phone: '+234 902 ••• 1187', personId: 'dayo' },
  { id: 'c-zainab', name: 'Zainab', phone: '+234 701 ••• 5520', personId: 'zainab' },
  { id: 'c-tunde', name: 'Tunde FC', phone: '+234 815 ••• 3064', personId: 'tunde' },
  { id: 'c-kemi', name: 'Kemi Tech Soc', phone: '+234 903 ••• 7781', personId: 'kemi' },
  { id: 'c-emeka', name: 'Emeka (Runner)', phone: '+234 810 ••• 2296', personId: 'emeka' },
  { id: 'c-mum', name: 'Mum ❤️', phone: '+234 803 ••• 2291' },
  { id: 'c-bisi', name: 'Bisi', phone: '+234 812 ••• 0045' },
  { id: 'c-kunle', name: 'Uncle Kunle', phone: '+234 805 ••• 7710' },
  { id: 'c-ifeanyi', name: 'Ifeanyi (Sec. Sch.)', phone: '+234 909 ••• 3352' },
];

/** Same course or hostel, not in your phone — campus-native discovery. */
export const peopleYouMayKnow = [
  { personId: 'ngozi', reason: 'In 3 of your groups' },
  { personId: 'seyi', reason: 'Amina Hall · Block C' },
  { personId: 'ada', reason: 'Follows Tech Society' },
];

// ── Communities ─────────────────────────────────────────────────────────────

export type CommunityKind = 'Official' | 'Interest' | 'Organization';

export type CommunityGroup = {
  chatId: string;
  name: string;
  members: number;
  emoji: string;
  /** Only admins can post here. */
  announcements?: boolean;
};

export type Community = {
  id: string;
  name: string;
  kind: CommunityKind;
  photo: string;
  emoji: string;
  members: number;
  description: string;
  /** Joined automatically from the student's verified profile. */
  autoJoined?: boolean;
  admins: string[];
  groups: CommunityGroup[];
};

export const communities: Community[] = [
  {
    id: 'faculty-science',
    name: 'Faculty of Science',
    kind: 'Official',
    photo: photos.campusAerial,
    emoji: '🔬',
    members: 4812,
    autoJoined: true,
    description: 'Official community for every Science student — your department and level groups live here.',
    admins: ['femi'],
    groups: [
      { chatId: 'ann-science', name: 'Announcements', members: 4812, emoji: '📣', announcements: true },
      { chatId: 'grp-csc300l', name: 'CSC 300L Class', members: 142, emoji: '💻' },
      { chatId: 'grp-csc-dept', name: 'Computer Science Dept', members: 610, emoji: '🖥️' },
      { chatId: 'grp-lab', name: 'Lab Partners Finder', members: 380, emoji: '🧪' },
      { chatId: 'grp-lounge', name: 'Science Students’ Lounge', members: 1240, emoji: '☕' },
    ],
  },
  {
    id: 'amina-hall',
    name: 'Amina Hall',
    kind: 'Official',
    photo: photos.studying,
    emoji: '🏠',
    members: 1204,
    autoJoined: true,
    description: 'Your hostel: notices from the hall admin, your block, and the hall marketplace.',
    admins: ['amina-hall'],
    groups: [
      { chatId: 'ann-amina', name: 'Announcements', members: 1204, emoji: '📣', announcements: true },
      { chatId: 'grp-block-c', name: 'Block C', members: 96, emoji: '🚪' },
      { chatId: 'grp-amina-market', name: 'Amina Hall Market', members: 640, emoji: '🛍️' },
      { chatId: 'grp-amina-games', name: 'Games & Sports', members: 210, emoji: '🎮' },
    ],
  },
  {
    id: 'tech-society',
    name: 'Tech Society CVU',
    kind: 'Interest',
    photo: photos.hackathon,
    emoji: '🚀',
    members: 1420,
    description: 'Builders, designers and future founders. Hackathons, workshops and internships.',
    admins: ['kemi'],
    groups: [
      { chatId: 'ann-tech', name: 'Announcements', members: 1420, emoji: '📣', announcements: true },
      { chatId: 'grp-hack-2026', name: 'Hackathon 2026', members: 312, emoji: '🏆' },
      { chatId: 'grp-webdev', name: 'Web & Mobile Dev', members: 540, emoji: '📱' },
      { chatId: 'grp-ai', name: 'AI/ML Circle', members: 288, emoji: '🤖' },
    ],
  },
  {
    id: 'nacoss',
    name: 'NACOSS CVU',
    kind: 'Organization',
    photo: photos.celebration,
    emoji: '🎓',
    members: 860,
    description: 'The Nigeria Association of Computing Students, Crestview chapter — events, dues and welfare.',
    admins: ['femi'],
    groups: [
      { chatId: 'ann-nacoss', name: 'Announcements', members: 860, emoji: '📣', announcements: true },
      { chatId: 'grp-dinner', name: 'Dinner Committee 🎉', members: 18, emoji: '🎉' },
      { chatId: 'grp-dues', name: 'Dues & Finance', members: 860, emoji: '💳' },
    ],
  },
  {
    id: 'cvu-football',
    name: 'CVU Football',
    kind: 'Interest',
    photo: photos.football,
    emoji: '⚽',
    members: 2300,
    description: 'Fixtures, match-day banter and five-a-side squads.',
    admins: ['tunde'],
    groups: [
      { chatId: 'ann-football', name: 'Announcements', members: 2300, emoji: '📣', announcements: true },
      { chatId: 'grp-matchday', name: 'Match Day 🔥', members: 1100, emoji: '🔥' },
      { chatId: 'grp-fivea', name: 'Five-a-side', members: 140, emoji: '⚽' },
    ],
  },
  {
    id: 'photo-club',
    name: 'Photography Club',
    kind: 'Interest',
    photo: photos.sunset,
    emoji: '📸',
    members: 530,
    description: 'Golden-hour walks, editing tips and paid shoots for campus events.',
    admins: ['amaka'],
    groups: [
      { chatId: 'ann-photo', name: 'Announcements', members: 530, emoji: '📣', announcements: true },
      { chatId: 'grp-photo-walks', name: 'Photo Walks', members: 220, emoji: '🌅' },
    ],
  },
  {
    id: 'dance-crew',
    name: 'CVU Dance Crew',
    kind: 'Interest',
    photo: photos.dance,
    emoji: '💃🏾',
    members: 690,
    description: 'Rehearsals, auditions and culture-night performances.',
    admins: ['ada'],
    groups: [
      { chatId: 'ann-dance', name: 'Announcements', members: 690, emoji: '📣', announcements: true },
      { chatId: 'grp-rehearsals', name: 'Rehearsals', members: 64, emoji: '🎶' },
    ],
  },
];

export const communityById = (id: string) => communities.find((c) => c.id === id);

/** Which community a group chat belongs to (if any). */
export function communityForChat(chatId: string) {
  return communities.find((c) => c.groups.some((g) => g.chatId === chatId));
}
