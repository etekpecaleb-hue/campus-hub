/**
 * Mock mode: the prototype's sample chats, exactly as they have always been (moved here from
 * store/chats so the unit tests can check them), and the scripted replies that make DMs feel alive.
 *
 * No React Native imports: the unit tests run this in plain Node.
 */
import { photos } from '../../data/photos';
import { runnerById } from '../../data/runners';
import { eventLink, listingLink } from '../share';
import type { Chat, ChatFolder, Message } from './types';

let seq = 0;
/** A prototype message id. */
export const mid = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

export const seedFolders: ChatFolder[] = [
  { id: 'f-classes', name: 'Classes', emoji: '📚', chatIds: ['grp-csc300l', 'grp-csc-dept', 'ann-science'] },
  { id: 'f-hostel', name: 'Hostel', emoji: '🏠', chatIds: ['grp-block-c', 'ann-amina', 'dm-dayo'] },
  { id: 'f-clubs', name: 'Clubs', emoji: '🎉', chatIds: ['grp-hackathon', 'ann-tech', 'grp-dinner', 'ann-nacoss'] },
  { id: 'f-business', name: 'Business', emoji: '💼', chatIds: ['dm-zainab'], auto: 'business' },
];

const now = Date.now();
const ago = (minutes: number) => now - minutes * 60_000;

export const seedChats: Chat[] = [
  { id: 'dm-amaka', kind: 'dm', title: 'Amaka Obi', personId: 'amaka', photo: photos.amaka, pinned: true, unread: 2, online: true },
  { id: 'grp-csc300l', kind: 'group', title: 'CSC 300L Class', emoji: '💻', communityId: 'faculty-science', members: 142, pinned: true, unread: 12, pinnedMessageId: 'm-test-moved' },
  { id: 'dm-dayo', kind: 'dm', title: 'Dayo Bankole', personId: 'dayo', unread: 1, online: true },
  { id: 'grp-block-c', kind: 'group', title: 'Block C', emoji: '🚪', communityId: 'amina-hall', members: 96, unread: 4, muted: true },
  { id: 'grp-hackathon', kind: 'group', title: 'Hackathon Squad 🚀', photo: photos.hackathon, members: 4, unread: 0 },
  { id: 'ann-tech', kind: 'announcement', title: 'Announcements', emoji: '📣', communityId: 'tech-society', members: 1420, unread: 1 },
  { id: 'dm-chidi', kind: 'dm', title: 'Chidi Okafor', personId: 'chidi', photo: photos.chidi, unread: 0, lastSeen: 'last seen 20 min ago' },
  { id: 'dm-emeka', kind: 'dm', title: 'Emeka O.', personId: 'emeka', unread: 0, lastSeen: 'Campus Runner' },
  { id: 'dm-zainab', kind: 'dm', title: 'Zainab Bello', personId: 'zainab', photo: photos.zainab, unread: 0, online: true },
  { id: 'grp-dinner', kind: 'group', title: 'Dinner Committee 🎉', emoji: '🎉', communityId: 'nacoss', members: 18, unread: 0 },
  { id: 'ann-science', kind: 'announcement', title: 'Announcements', emoji: '📣', communityId: 'faculty-science', members: 4812, unread: 0 },
  { id: 'ann-amina', kind: 'announcement', title: 'Announcements', emoji: '📣', communityId: 'amina-hall', members: 1204, unread: 0 },
  { id: 'grp-csc-dept', kind: 'group', title: 'Computer Science Dept', emoji: '🖥️', communityId: 'faculty-science', members: 610, unread: 0, muted: true },
  { id: 'ann-nacoss', kind: 'announcement', title: 'Announcements', emoji: '📣', communityId: 'nacoss', members: 860, unread: 0 },
  // Message requests: people who aren't in your contacts and haven't chatted with you.
  { id: 'dm-ngozi', kind: 'dm', title: 'Ngozi Eze', personId: 'ngozi', photo: photos.ngozi, unread: 1, request: true, lastSeen: 'last seen today' },
  { id: 'dm-campus-rewards', kind: 'dm', title: 'Campus Hub Rewards 🎁', personId: 'campus-rewards', unread: 2, request: true },
];

const m = (from: string, at: number, rest: Partial<Message>): Message => ({ id: mid(), from, at, kind: 'text', ...rest });

export const seedMessages: Record<string, Message[]> = {
  'dm-amaka': [
    m('amaka', ago(190), { text: 'Tobiii 👋🏾' }),
    m('amaka', ago(188), { kind: 'image', photo: photos.sunset, text: 'Sunset at the sports field yesterday 😍' }),
    m('me', ago(150), { text: 'I saw your post 😂 the lake is doing too much', status: 'read' }),
    m('amaka', ago(120), { kind: 'voice', duration: '0:18' }),
    m('me', ago(100), { text: 'Lol I’ll listen when I’m out of class', status: 'read', reactions: ['😂'] }),
    m('amaka', ago(4), { text: 'Send me the CSC 305 past questions abeg 🙏🏾' }),
    m('amaka', ago(3), { text: 'The one with the scheduling calculations' }),
  ],
  'grp-csc300l': [
    m('system', ago(60 * 24 * 40), { kind: 'system', text: 'Femi (Class Rep) created this group' }),
    m('femi', ago(25), { text: 'Good morning everyone 🙏🏾' }),
    m('femi', ago(24), { id: 'm-test-moved', text: '📌 CSC 305 test has been moved to Friday, 10am in the lecture theatre.' }),
    m('ngozi', ago(22), { text: 'Thank God 😭 I wasn’t ready at all', reactions: ['😂', '🙏🏾'] }),
    m('chidi', ago(21), { text: 'Who has the past questions?' }),
    m('femi', ago(19), { kind: 'doc', docId: 'csc305-pq', text: 'Here — 2019 to 2024. Repeated questions are marked 🔥' }),
    m('seyi', ago(18), { text: '🙌🏾🙌🏾 Rep of the year', reactions: ['❤️'] }),
    m('dayo', ago(12), { id: 'm-open-book', text: 'Abeg is it open book? 😅' }),
    m('femi', ago(11), { text: 'No o 😂 Read your book', replyTo: { id: 'm-open-book', from: 'dayo', text: 'Abeg is it open book? 😅' } }),
    m('femi', ago(9), {
      kind: 'poll',
      poll: {
        question: 'Revision class before the test — which time works?',
        multi: false,
        options: [
          { id: 'o1', text: 'Wednesday 4pm', votes: ['chidi', 'ngozi', 'seyi'] },
          { id: 'o2', text: 'Thursday 6pm', votes: ['dayo', 'amaka'] },
          { id: 'o3', text: 'Saturday 10am', votes: [] },
        ],
      },
    }),
    m('femi', ago(6), { kind: 'file', file: { name: 'CSC305_Revision_Outline.pdf', size: 486_000, mime: 'application/pdf' }, text: 'Outline for the revision class 📄' }),
    m('femi', ago(5), { text: '@Tobi please bring the projector remote from the lab tomorrow 🙏🏾', mentions: ['me'] }),
  ],
  'dm-dayo': [
    m('me', ago(60), { text: 'Guy are you back in the room?', status: 'read' }),
    m('dayo', ago(55), { text: 'Not yet, still at the library' }),
    m('dayo', ago(54), { kind: 'location', location: { placeId: 'library', name: 'Library', detail: 'Ground floor, by the printers' } }),
    m('dayo', ago(35), { text: 'Bro did you take my charger 😂' }),
  ],
  'dm-ngozi': [
    m('ngozi', ago(40), { text: 'Hi Tobi 👋🏾 I’m Ngozi — I take CSC 305 as an elective. Please do you have the week 6 notes? I missed that class 🙏🏾' }),
  ],
  'dm-campus-rewards': [
    m('campus-rewards', ago(90), { text: '🎉 Congratulations! Your number won ₦50,000 in the Campus Hub semester giveaway.' }),
    m('campus-rewards', ago(89), {
      text: 'To claim, send us the 6-digit code we just texted you and pay a ₦2,000 processing fee to 8123456780 (OPay). Offer ends in 1 hour ⏰ https://campushub-rewards.example/claim',
    }),
  ],
  'grp-block-c': [
    m('amina-hall', ago(70), { text: '💧 Water will be off in Block C today from 2–4pm. Please fill your buckets.' }),
    m('seyi', ago(66), { text: 'Again?? 😭' }),
    m('dayo', ago(64), { text: 'Who has an extra bucket for room 214?' }),
    m('amina-hall', ago(8), { text: 'Repairs done ✅ Water is back on.' }),
  ],
  'grp-hackathon': [
    m('system', ago(300), { kind: 'system', text: 'Chidi created the group “Hackathon Squad 🚀”' }),
    m('chidi', ago(240), { text: 'We need a designer and a backend person' }),
    m('amaka', ago(235), { text: 'I can do the design!! 🎨' }),
    m('kemi', ago(200), { text: 'I’ve registered us. Team name: Jollof Stack 😂', reactions: ['😂', '🔥'] }),
    m('kemi', ago(199), { text: `Details and the schedule here 👇🏾\n${eventLink('hackathon')}` }),
    m('kemi', ago(198), {
      kind: 'file',
      file: { name: 'Jollof_Stack_pitch.pptx', size: 2_400_000, mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
      text: 'First draft of the pitch deck',
    }),
    m('me', ago(190), { text: '😂😂 I’m in. I’ll handle the backend', status: 'read' }),
  ],
  'ann-tech': [
    m('kemi', ago(240), { text: '⏰ Hackathon registration closes TONIGHT. Teams of 2–4.' }),
    m('kemi', ago(239), { kind: 'image', photo: photos.hackathon, text: 'Venue: Centre for Continuous Education · Saturday 9am' }),
  ],
  'dm-chidi': [
    m('chidi', ago(320), { text: 'Hackathon team? We need someone who can build APIs' }),
    m('me', ago(310), { text: 'Say less 🔥', status: 'read' }),
  ],
  'dm-emeka': [
    m('emeka', ago(60 * 26), { kind: 'order', orderId: 'CH-2291', text: 'Your order is at Block C gate 🛵' }),
    m('me', ago(60 * 26 - 2), { text: 'Coming down now, thanks!', status: 'read' }),
  ],
  'dm-zainab': [
    m('me', ago(60 * 20), { text: 'Hi! Is the charger + mouse still available?', status: 'read' }),
    m('zainab', ago(60 * 19), { text: 'Yes! ₦12k for both 😊' }),
    m('zainab', ago(60 * 19 - 1), { text: `Here’s the listing — Buy safely holds the money until we meet 👇🏾\n${listingLink('l-charger')}` }),
  ],
  'grp-dinner': [
    m('ada', ago(60 * 22), { text: 'Dress code is Black & Gold. No excuses 😤✨' }),
    m('femi', ago(60 * 21), { text: `Tickets are live on Campus Hub — ₦5,000\n${eventLink('nacoss-dinner')}` }),
  ],
  'ann-science': [m('fos', ago(60 * 30), { text: 'Course registration closes Friday. Visit the portal or the faculty office.' })],
  'ann-amina': [m('amina-hall', ago(60 * 48), { text: 'Hall week starts Monday 🎉 Games, karaoke and a cooking contest.' })],
  'grp-csc-dept': [m('femi', ago(60 * 50), { text: 'Internships at Lagos startups — details in the Tech Society community.' })],
  'ann-nacoss': [m('femi', ago(60 * 52), { text: 'Departmental dues: ₦3,000, payable on Campus Hub before week 8.' })],
};

/** Communities the sample student is in. */
export const seedJoined: Record<string, boolean> = { 'faculty-science': true, 'amina-hall': true, 'tech-society': true, nacoss: true };

/** Scripted replies so DMs feel alive in the prototype. */
const REPLIES: Record<string, string[]> = {
  amaka: ['Omo thank you!! 🙏🏾😭', 'You’re a legend fr'],
  dayo: ['😂😂 I knew it was you', 'Bring it back before night o'],
  chidi: ['Bet. Jollof Stack is winning this 🚀'],
  zainab: ['I can drop it at Hostel A by 5 😊'],
  emeka: ['On my way 🛵'],
  support: ['Thanks — I’m checking with the vendor and runner now. Hold on a moment 🙏🏾', 'Got it. I’ve flagged it and you’ll hear back within 10 minutes.'],
};
/** Any runner without lines of their own. */
const RUNNER_REPLIES = ['On my way 🛵', 'At the vendor now — your bag is being sealed', 'Almost there, 2 minutes!'];

/** The lines a sample person answers with (none for people who don't reply). */
export function scriptedReplies(personId: string): string[] | undefined {
  return REPLIES[personId] ?? (runnerById(personId) ? RUNNER_REPLIES : undefined);
}
