import { authors, type Author } from './feed';
import { photos } from './photos';
import { runners } from './runners';

/** Everyone you can chat with: feed authors plus a few people who don't post publicly. */
export const people: Record<string, Author> = {
  ...authors,
  // Runners you can message from an order — the chat stays in the app and numbers stay masked.
  ...Object.fromEntries(
    runners
      .filter((r) => !authors[r.id])
      .map((r): [string, Author] => [r.id, { id: r.id, name: r.name, handle: `@${r.id}.runs`, initials: r.initials, avatar: r.photo, meta: `Campus Runner · ${r.detail}` }]),
  ),
  dayo: { id: 'dayo', name: 'Dayo Bankole', handle: '@dayo.b', initials: 'DB', meta: 'Roommate · CSC 300L' },
  emeka: { id: 'emeka', name: 'Emeka O.', handle: '@emeka.runs', initials: 'EO', meta: 'Campus Runner · Mech. Eng 300L' },
  fos: { id: 'fos', name: 'Faculty of Science', handle: '@rsu.science', initials: 'FS', badge: 'official', meta: 'Faculty office' },
  support: { id: 'support', name: 'Campus Hub Support', handle: '@campushub', initials: 'CH', badge: 'official', meta: 'Usually replies in 2 minutes · 7am–11pm' },
  // A lecturer, from the staff portal: posts to her classes carry the official mark.
  'dr-amadi': { id: 'dr-amadi', name: 'Dr. Chinwe Amadi', handle: '@dr.amadi', initials: 'CA', badge: 'official', meta: 'Senior Lecturer · Computer Science' },
  // A scam account for the prototype: it borrows the Campus Hub name but has no badge and no verified student.
  'campus-rewards': { id: 'campus-rewards', name: 'Campus Hub Rewards 🎁', handle: '@campushub.reward', initials: 'CR', meta: 'Not verified · joined this week' },
};

/** Accounts that never passed student or business verification. */
export const unverifiedPeople = new Set(['campus-rewards']);

/** People in your phone's address book (by Campus Hub id). */
export const inContacts = (personId: string) => phoneContacts.some((c) => c.personId === personId);

/** Live mode: people from the database join the sample ones (lib/chat registers them; screens look them up here). */
export function addPeople(list: Author[]) {
  for (const p of list) people[p.id] = { ...people[p.id], ...p };
}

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
  { personId: 'seyi', reason: 'Hostel A · Block C' },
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
    name: 'Hostel A',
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
      { chatId: 'grp-amina-market', name: 'Hostel A Market', members: 640, emoji: '🛍️' },
      { chatId: 'grp-amina-games', name: 'Games & Sports', members: 210, emoji: '🎮' },
    ],
  },
  {
    id: 'tech-society',
    name: 'Tech Society RSU',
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
    name: 'NACOSS RSU',
    kind: 'Organization',
    photo: photos.celebration,
    emoji: '🎓',
    members: 860,
    description: 'The Nigeria Association of Computing Students, RSU chapter — events, dues and welfare.',
    admins: ['femi'],
    groups: [
      { chatId: 'ann-nacoss', name: 'Announcements', members: 860, emoji: '📣', announcements: true },
      { chatId: 'grp-dinner', name: 'Dinner Committee 🎉', members: 18, emoji: '🎉' },
      { chatId: 'grp-dues', name: 'Dues & Finance', members: 860, emoji: '💳' },
    ],
  },
  {
    id: 'cvu-football',
    name: 'RSU Football',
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
    name: 'RSU Dance Crew',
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

/** A community a student just created joins the built-in ones; the chat store re-renders screens. */
export function addCommunity(community: Community) {
  communities.unshift(community);
}

/** Live mode: the campus's communities from the database take the samples' place. */
export function setCommunities(list: Community[]) {
  communities.splice(0, communities.length, ...list);
}

/** Which community a group chat belongs to (if any). */
export function communityForChat(chatId: string) {
  return communities.find((c) => c.groups.some((g) => g.chatId === chatId));
}

// ── Contact & group info ────────────────────────────────────────────────────

/** The "About" line people set on their profile. */
export const abouts: Record<string, { text: string; since: string }> = {
  amaka: { text: 'Golden-hour chaser 📸 · shoots for events, DM for bookings', since: '12 Sept' },
  chidi: { text: 'Building things that work on 2G 🚀', since: '3 Oct' },
  dayo: { text: 'Room 214 · don’t touch my charger 😤', since: '28 Aug' },
  zainab: { text: 'Thrift & gadgets — fair prices, fast delivery 🛍️', since: '19 Sept' },
  emeka: { text: 'Campus Runner · fast & careful 🛵', since: '2 Sept' },
  femi: { text: 'Class Rep, CSC 300L — announcements come first here', since: '1 Sept' },
  kemi: { text: 'Product designer in training · Tech Society lead', since: '14 Sept' },
  tunde: { text: 'Science FC captain ⚽', since: '9 Oct' },
  ngozi: { text: 'Painting, coffee, deadlines 🎨', since: '21 Sept' },
  seyi: { text: 'Producer · beats on request 🎧', since: '30 Aug' },
  ada: { text: 'Dance Crew captain 💃🏾', since: '5 Oct' },
};

export type GroupMember = { personId: string; admin?: boolean; /** Live: moderators post in announcement channels and keep groups tidy. */ role?: 'admin' | 'moderator' };

/** Who is in each group chat ('me' is the signed-in student). */
export const groupMembers: Record<string, GroupMember[]> = {
  'grp-csc300l': [{ personId: 'femi', admin: true }, { personId: 'me' }, { personId: 'chidi' }, { personId: 'ngozi' }, { personId: 'seyi' }, { personId: 'dayo' }, { personId: 'amaka' }],
  'grp-block-c': [{ personId: 'amina-hall', admin: true }, { personId: 'me' }, { personId: 'dayo' }, { personId: 'seyi' }],
  'grp-hackathon': [{ personId: 'chidi', admin: true }, { personId: 'kemi', admin: true }, { personId: 'me' }, { personId: 'amaka' }],
  'grp-dinner': [{ personId: 'ada', admin: true }, { personId: 'femi', admin: true }, { personId: 'me' }, { personId: 'ngozi' }],
  'grp-csc-dept': [{ personId: 'femi', admin: true }, { personId: 'me' }, { personId: 'chidi' }, { personId: 'kemi' }],
};

export const groupDetails: Record<string, { description: string; createdBy: string; createdOn: string }> = {
  'grp-csc300l': { description: 'Official class group for CSC 300L. Tests, assignments and lecture changes. No adverts please 🙏🏾', createdBy: 'femi', createdOn: '2 Sept 2025' },
  'grp-block-c': { description: 'Hostel A, Block C residents. Water, power and maintenance updates.', createdBy: 'amina-hall', createdOn: '28 Aug 2025' },
  'grp-hackathon': { description: 'Team Jollof Stack 🍛 — RSU Hackathon 2026. Build fast, sleep later.', createdBy: 'chidi', createdOn: 'Today' },
  'grp-dinner': { description: 'Planning the NACOSS departmental dinner: venue, tickets, dress code (Black & Gold ✨).', createdBy: 'ada', createdOn: '10 Oct 2026' },
  'grp-csc-dept': { description: 'All Computer Science students. Department news, internships and opportunities.', createdBy: 'femi', createdOn: '1 Sept 2024' },
};

/** Live mode: a group's description and who made it, from the database. */
export function setGroupDetails(chatId: string, details: { description: string; createdBy: string; createdOn: string }) {
  groupDetails[chatId] = details;
}

/** Groups both you and this person belong to. */
export function groupsInCommon(personId: string) {
  return Object.entries(groupMembers)
    .filter(([, members]) => members.some((m) => m.personId === personId) && members.some((m) => m.personId === 'me'))
    .map(([chatId]) => chatId);
}

export function phoneContactFor(personId: string) {
  return phoneContacts.find((c) => c.personId === personId);
}
