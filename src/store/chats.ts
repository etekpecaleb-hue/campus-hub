import { create } from 'zustand';

import type { FilterId } from '@/components/ui/photo-filters';

import { addCommunity, communityById, firstName, groupMembers, people, type CommunityGroup, type CommunityKind, type GroupMember } from '@/data/chat';
import { runnerById } from '@/data/runners';
import { useProfile } from '@/store/profile';
import { photos } from '@/data/photos';

export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read';

export type Message = {
  id: string;
  /** 'me', a person id, or 'system'. */
  from: string;
  kind: 'text' | 'image' | 'voice' | 'doc' | 'order' | 'system';
  text?: string;
  photo?: string;
  /** Camera filter drawn over `photo`. */
  filter?: FilterId;
  duration?: string;
  docId?: string;
  orderId?: string;
  at: number;
  status?: MessageStatus;
  reactions?: string[];
  replyTo?: { from: string; text: string };
  /** Starred by you — kept in "Starred messages". */
  starred?: boolean;
  /** You changed the text after sending (within 15 minutes). */
  edited?: boolean;
  /** Deleted for everyone: the bubble stays as "This message was deleted". */
  deleted?: boolean;
  forwarded?: boolean;
};

export type ChatKind = 'dm' | 'group' | 'announcement';

/** What members may do in a group; admins can always do everything. */
export type GroupSettings = {
  send: 'all' | 'admins';
  editInfo: 'all' | 'admins';
  addMembers: 'all' | 'admins';
  /** New members wait for an admin to let them in. */
  approveJoins: boolean;
};

const DEFAULT_SETTINGS: GroupSettings = { send: 'all', editInfo: 'admins', addMembers: 'all', approveJoins: false };
/** Official class groups keep tighter rules. */
const SEEDED_SETTINGS: Record<string, Partial<GroupSettings>> = { 'grp-csc300l': { addMembers: 'admins', approveJoins: true } };

export type Chat = {
  id: string;
  kind: ChatKind;
  title: string;
  photo?: string;
  emoji?: string;
  personId?: string;
  communityId?: string;
  members?: number;
  pinned?: boolean;
  muted?: boolean;
  favorite?: boolean;
  locked?: boolean;
  /** Disappearing messages timer. */
  disappearing?: 'off' | '24h' | '7d' | '90d';
  unread: number;
  online?: boolean;
  lastSeen?: string;
  /** Hidden from the main list under "Archived" — it stays there when new messages arrive. */
  archived?: boolean;
  /** "Mark as unread": a dot with no count until you open the chat. */
  markedUnread?: boolean;
  /** You exited this group: old messages stay, but you can't send. */
  left?: boolean;
  /** Pinned to the top of the conversation. */
  pinnedMessageId?: string;
};

const now = Date.now();
const ago = (minutes: number) => now - minutes * 60_000;
let seq = 0;
const mid = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

const seedChats: Chat[] = [
  { id: 'dm-amaka', kind: 'dm', title: 'Amaka Obi', personId: 'amaka', photo: photos.amaka, pinned: true, unread: 2, online: true },
  { id: 'grp-csc300l', kind: 'group', title: 'CSC 300L Class', emoji: '💻', communityId: 'faculty-science', members: 142, pinned: true, unread: 12 },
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
];

const m = (from: string, at: number, rest: Partial<Message>): Message => ({ id: mid(), from, at, kind: 'text', ...rest });

const seedMessages: Record<string, Message[]> = {
  'dm-amaka': [
    m('amaka', ago(190), { text: 'Tobiii 👋🏾' }),
    m('amaka', ago(188), { kind: 'image', photo: photos.sunset, text: 'Crest Lake yesterday 😍' }),
    m('me', ago(150), { text: 'I saw your post 😂 the lake is doing too much', status: 'read' }),
    m('amaka', ago(120), { kind: 'voice', duration: '0:18' }),
    m('me', ago(100), { text: 'Lol I’ll listen when I’m out of class', status: 'read', reactions: ['😂'] }),
    m('amaka', ago(4), { text: 'Send me the CSC 305 past questions abeg 🙏🏾' }),
    m('amaka', ago(3), { text: 'The one with the scheduling calculations' }),
  ],
  'grp-csc300l': [
    m('system', ago(60 * 24 * 40), { kind: 'system', text: 'Femi (Class Rep) created this group' }),
    m('femi', ago(25), { text: 'Good morning everyone 🙏🏾' }),
    m('femi', ago(24), { text: '📌 CSC 305 test has been moved to Friday, 10am in LT 2.' }),
    m('ngozi', ago(22), { text: 'Thank God 😭 I wasn’t ready at all', reactions: ['😂', '🙏🏾'] }),
    m('chidi', ago(21), { text: 'Who has the past questions?' }),
    m('femi', ago(19), { kind: 'doc', docId: 'csc305-pq', text: 'Here — 2019 to 2024. Repeated questions are marked 🔥' }),
    m('seyi', ago(18), { text: '🙌🏾🙌🏾 Rep of the year', reactions: ['❤️'] }),
    m('dayo', ago(12), { text: 'Abeg is it open book? 😅' }),
    m('femi', ago(11), { text: 'No o 😂 Read your book', replyTo: { from: 'dayo', text: 'Abeg is it open book? 😅' } }),
  ],
  'dm-dayo': [
    m('me', ago(60), { text: 'Guy are you back in the room?', status: 'read' }),
    m('dayo', ago(55), { text: 'Not yet, still at the library' }),
    m('dayo', ago(35), { text: 'Bro did you take my charger 😂' }),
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
    m('me', ago(190), { text: '😂😂 I’m in. I’ll handle the backend', status: 'read' }),
  ],
  'ann-tech': [
    m('kemi', ago(240), { text: '⏰ Hackathon registration closes TONIGHT. Teams of 2–4.' }),
    m('kemi', ago(239), { kind: 'image', photo: photos.hackathon, text: 'Venue: ICT Centre · Saturday 9am' }),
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
  ],
  'grp-dinner': [
    m('ada', ago(60 * 22), { text: 'Dress code is Black & Gold. No excuses 😤✨' }),
    m('femi', ago(60 * 21), { text: 'Tickets are live on Campus Hub — ₦5,000' }),
  ],
  'ann-science': [m('fos', ago(60 * 30), { text: 'Course registration closes Friday. Visit the portal or the faculty office.' })],
  'ann-amina': [m('amina-hall', ago(60 * 48), { text: 'Hall week starts Monday 🎉 Games, karaoke and a cooking contest.' })],
  'grp-csc-dept': [m('femi', ago(60 * 50), { text: 'Internships at Lagos startups — details in the Tech Society community.' })],
  'ann-nacoss': [m('femi', ago(60 * 52), { text: 'Departmental dues: ₦3,000, payable on Campus Hub before week 8.' })],
};

/** Scripted replies so DMs feel alive in the prototype. */
const REPLIES: Record<string, string[]> = {
  amaka: ['Omo thank you!! 🙏🏾😭', 'You’re a legend fr'],
  dayo: ['😂😂 I knew it was you', 'Bring it back before night o'],
  chidi: ['Bet. Jollof Stack is winning this 🚀'],
  zainab: ['I can drop it at Amina Hall by 5 😊'],
  emeka: ['On my way 🛵'],
  support: ['Thanks — I’m checking with the vendor and runner now. Hold on a moment 🙏🏾', 'Got it. I’ve flagged it and you’ll hear back within 10 minutes.'],
};
/** Any runner without lines of their own. */
const RUNNER_REPLIES = ['On my way 🛵', 'At the vendor now — your bag is being sealed', 'Almost there, 2 minutes!'];

type NewMessage = Omit<Message, 'id' | 'at' | 'from' | 'status'>;

type ChatState = {
  chats: Chat[];
  messages: Record<string, Message[]>;
  /** Prototype network switch — offline messages wait with a clock icon. */
  online: boolean;
  typing: Record<string, string | undefined>;
  contactsAllowed: boolean;
  joined: Record<string, boolean>;
  send: (chatId: string, message: NewMessage) => void;
  markRead: (chatId: string) => void;
  setOnline: (online: boolean) => void;
  openDm: (personId: string) => string;
  /** The Campus Hub Support chat; `about` ("order CH-2291", "a payment") starts it with context. */
  openSupport: (about?: string) => string;
  joinGroup: (communityId: string, group: CommunityGroup) => string;
  joinCommunity: (communityId: string) => void;
  react: (chatId: string, messageId: string, emoji: string) => void;
  /** Long-press actions on a message. */
  starMessage: (chatId: string, messageId: string) => void;
  pinMessage: (chatId: string, messageId: string | undefined) => void;
  editMessage: (chatId: string, messageId: string, text: string) => void;
  /** For everyone: the bubble says it was deleted. Otherwise it disappears just for you. */
  deleteMessage: (chatId: string, messageId: string, forEveryone: boolean) => void;
  forward: (fromChatId: string, messageId: string, toChatId: string) => void;
  /** Undo for "Delete for me". */
  restoreMessage: (chatId: string, message: Message, index: number) => void;
  allowContacts: () => void;
  /** People you've blocked — they can't message you or see your updates. */
  blocked: Record<string, boolean>;
  updateChat: (chatId: string, patch: Partial<Chat>) => void;
  toggleBlock: (personId: string) => void;
  clearChat: (chatId: string) => void;
  /** Group membership once it changes here (created groups, people added); otherwise data/chat's. */
  members: Record<string, GroupMember[]>;
  groupSettings: Record<string, Partial<GroupSettings>>;
  /** You're the admin of a group you create. Returns its chat id. */
  createGroup: (name: string, emoji: string, personIds: string[]) => string;
  addMembers: (chatId: string, personIds: string[]) => void;
  updateGroupSettings: (chatId: string, patch: Partial<GroupSettings>) => void;
  /** A new community you run, with an Announcements channel and a general group. Returns its id. */
  createCommunity: (input: { name: string; description: string; emoji: string; kind: CommunityKind }) => string;
  /** The chat whose in-chat search bar is open (opened from chat info). */
  searching: string | null;
  setSearching: (chatId: string | null) => void;
  /** Logs an ended call in the chat, like WhatsApp ("📞 Voice call · 2:14"). */
  logCall: (chatId: string, text: string) => void;
  deleteChat: (chatId: string) => void;
  /** Undo for deleteChat: puts the chat back where it was. */
  restoreChat: (chat: Chat, index: number) => void;
  leaveGroup: (chatId: string) => void;
  /** Leaves every group in the community; DMs with its members stay. */
  leaveCommunity: (communityId: string) => void;
  /** Mutes (or unmutes) every chat in the community at once. */
  muteCommunity: (communityId: string, muted: boolean) => void;
};

export const useChats = create<ChatState>((set, get) => {
  const setStatus = (chatId: string, ids: string[], status: MessageStatus) =>
    set((s) => ({
      messages: {
        ...s.messages,
        [chatId]: (s.messages[chatId] ?? []).map((msg) => (ids.includes(msg.id) ? { ...msg, status } : msg)),
      },
    }));

  const push = (chatId: string, message: Message, bumpUnread: boolean) =>
    set((s) => ({
      messages: { ...s.messages, [chatId]: [...(s.messages[chatId] ?? []), message] },
      chats: s.chats.map((c) => (c.id === chatId && bumpUnread ? { ...c, unread: c.unread + 1 } : c)),
    }));

  /** sent → delivered → read, then a scripted reply in DMs with someone online. */
  const deliver = (chatId: string, ids: string[]) => {
    const chat = get().chats.find((c) => c.id === chatId);
    setStatus(chatId, ids, 'sent');
    setTimeout(() => setStatus(chatId, ids, 'delivered'), 700);
    if (chat?.kind !== 'dm' || !chat.personId) return;
    const personId = chat.personId;
    setTimeout(() => setStatus(chatId, ids, 'read'), 1800);
    const replies = REPLIES[personId] ?? (runnerById(personId) ? RUNNER_REPLIES : undefined);
    if (!replies?.length) return;
    setTimeout(() => set((s) => ({ typing: { ...s.typing, [chatId]: personId } })), 2200);
    setTimeout(() => {
      const text = replies[Math.floor(Math.random() * replies.length)];
      set((s) => ({ typing: { ...s.typing, [chatId]: undefined } }));
      push(chatId, { id: mid(), from: personId, kind: 'text', text, at: Date.now() }, true);
    }, 4000);
  };

  return {
    chats: seedChats,
    messages: seedMessages,
    online: true,
    typing: {},
    contactsAllowed: false,
    joined: { 'faculty-science': true, 'amina-hall': true, 'tech-society': true, nacoss: true },

    send: (chatId, message) => {
      const msg: Message = { ...message, id: mid(), from: 'me', at: Date.now(), status: 'pending' };
      push(chatId, msg, false);
      // Move the chat to the top of the list.
      set((s) => ({ chats: [...s.chats.filter((c) => c.id === chatId), ...s.chats.filter((c) => c.id !== chatId)] }));
      if (get().online) setTimeout(() => deliver(chatId, [msg.id]), 350);
    },

    markRead: (chatId) =>
      set((s) => {
        const chat = s.chats.find((c) => c.id === chatId);
        return chat && isUnread(chat) ? { chats: s.chats.map((c) => (c.id === chatId ? { ...c, unread: 0, markedUnread: false } : c)) } : s;
      }),

    setOnline: (online) => {
      set({ online });
      if (!online) return;
      // Back online: everything that was waiting goes out now.
      for (const [chatId, list] of Object.entries(get().messages)) {
        const pending = list.filter((msg) => msg.status === 'pending').map((msg) => msg.id);
        if (pending.length) setTimeout(() => deliver(chatId, pending), 400);
      }
    },

    openDm: (personId) => {
      const existing = get().chats.find((c) => c.kind === 'dm' && c.personId === personId);
      if (existing) return existing.id;
      const person = people[personId];
      const chat: Chat = { id: `dm-${personId}`, kind: 'dm', title: person?.name ?? 'Chat', personId, photo: person?.avatar, unread: 0, lastSeen: 'tap to say hi 👋🏾' };
      set((s) => ({
        chats: [chat, ...s.chats],
        messages: { ...s.messages, [chat.id]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: 'Messages queue offline and send when you’re back online.' }] },
      }));
      return chat.id;
    },

    openSupport: (about) => {
      const chatId = get().openDm('support');
      const name = useProfile.getState().firstName;
      const greeting = about
        ? `Hi ${name} 👋🏾 I’m Ada from Campus Hub Support. What’s happening with ${about}?`
        : `Hi ${name} 👋🏾 I’m Ada from Campus Hub Support. How can we help today?`;
      // Greet once per topic: opening support again for the same order doesn't repeat it.
      if (!get().messages[chatId]?.some((m) => m.from === 'support' && m.text === greeting)) {
        push(chatId, { id: mid(), from: 'support', kind: 'text', text: greeting, at: Date.now() }, false);
      }
      return chatId;
    },

    joinGroup: (communityId, group) => {
      if (get().chats.some((c) => c.id === group.chatId)) return group.chatId;
      const chat: Chat = {
        id: group.chatId,
        kind: group.announcements ? 'announcement' : 'group',
        title: group.name,
        emoji: group.emoji,
        communityId,
        members: group.members + 1,
        unread: 0,
      };
      set((s) => ({
        chats: [chat, ...s.chats],
        joined: { ...s.joined, [communityId]: true },
        messages: {
          ...s.messages,
          [chat.id]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: `You joined “${group.name}” in ${communityById(communityId)?.name}` }],
        },
      }));
      return chat.id;
    },

    joinCommunity: (communityId) => {
      const community = communityById(communityId);
      const announcements = community?.groups.find((g) => g.announcements);
      set((s) => ({ joined: { ...s.joined, [communityId]: true } }));
      if (community && announcements) get().joinGroup(communityId, announcements);
    },

    react: (chatId, messageId, emoji) =>
      set((s) => ({
        messages: {
          ...s.messages,
          [chatId]: (s.messages[chatId] ?? []).map((msg) =>
            msg.id === messageId ? { ...msg, reactions: msg.reactions?.includes(emoji) ? msg.reactions.filter((e) => e !== emoji) : [...(msg.reactions ?? []), emoji] } : msg,
          ),
        },
      })),

    allowContacts: () => set({ contactsAllowed: true }),

    blocked: {},
    updateChat: (chatId, patch) => set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, ...patch } : c)) })),
    starMessage: (chatId, messageId) =>
      set((s) => ({ messages: { ...s.messages, [chatId]: (s.messages[chatId] ?? []).map((m) => (m.id === messageId ? { ...m, starred: !m.starred } : m)) } })),
    pinMessage: (chatId, messageId) => set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, pinnedMessageId: messageId } : c)) })),
    editMessage: (chatId, messageId, text) =>
      set((s) => ({ messages: { ...s.messages, [chatId]: (s.messages[chatId] ?? []).map((m) => (m.id === messageId ? { ...m, text, edited: true } : m)) } })),
    deleteMessage: (chatId, messageId, forEveryone) =>
      set((s) => ({
        messages: {
          ...s.messages,
          [chatId]: forEveryone
            ? (s.messages[chatId] ?? []).map((m) => (m.id === messageId ? { ...m, deleted: true, text: undefined, photo: undefined, reactions: undefined, starred: false } : m))
            : (s.messages[chatId] ?? []).filter((m) => m.id !== messageId),
        },
        chats: s.chats.map((c) => (c.id === chatId && c.pinnedMessageId === messageId ? { ...c, pinnedMessageId: undefined } : c)),
      })),
    forward: (fromChatId, messageId, toChatId) => {
      const m = get().messages[fromChatId]?.find((x) => x.id === messageId);
      if (!m || m.deleted) return;
      get().send(toChatId, { kind: m.kind === 'system' ? 'text' : m.kind, text: m.text, photo: m.photo, filter: m.filter, duration: m.duration, docId: m.docId, orderId: m.orderId, forwarded: true });
    },
    restoreMessage: (chatId, message, index) =>
      set((s) => {
        const list = s.messages[chatId] ?? [];
        if (list.some((m) => m.id === message.id)) return s;
        return { messages: { ...s.messages, [chatId]: [...list.slice(0, index), message, ...list.slice(index)] } };
      }),
    toggleBlock: (personId) => set((s) => ({ blocked: { ...s.blocked, [personId]: !s.blocked[personId] } })),
    members: {},
    groupSettings: {},
    createGroup: (name, emoji, personIds) => {
      const id = `grp-${Date.now().toString(36)}`;
      const chat: Chat = { id, kind: 'group', title: name, emoji, members: personIds.length + 1, unread: 0 };
      set((s) => ({
        chats: [chat, ...s.chats],
        members: { ...s.members, [id]: [{ personId: 'me', admin: true }, ...personIds.map((personId) => ({ personId }))] },
        messages: { ...s.messages, [id]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: `You created “${name}” and added ${personIds.map(firstName).join(', ')}` }] },
      }));
      return id;
    },
    addMembers: (chatId, personIds) =>
      set((s) => {
        const current = s.members[chatId] ?? groupMembers[chatId] ?? [];
        const fresh = personIds.filter((p) => !current.some((m) => m.personId === p));
        if (!fresh.length) return s;
        return {
          members: { ...s.members, [chatId]: [...current, ...fresh.map((personId) => ({ personId }))] },
          chats: s.chats.map((c) => (c.id === chatId ? { ...c, members: (c.members ?? current.length) + fresh.length } : c)),
          messages: { ...s.messages, [chatId]: [...(s.messages[chatId] ?? []), { id: mid(), from: 'system', kind: 'system', at: Date.now(), text: `You added ${fresh.map(firstName).join(', ')}` }] },
        };
      }),
    updateGroupSettings: (chatId, patch) => set((s) => ({ groupSettings: { ...s.groupSettings, [chatId]: { ...s.groupSettings[chatId], ...patch } } })),
    createCommunity: ({ name, description, emoji, kind }) => {
      const id = `com-${Date.now().toString(36)}`;
      const announcements: CommunityGroup = { chatId: `ann-${id}`, name: 'Announcements', members: 1, emoji: '📣', announcements: true };
      const general: CommunityGroup = { chatId: `grp-${id}`, name: `${name} · General`, members: 1, emoji };
      addCommunity({ id, name, kind, photo: photos.crowd, emoji, members: 1, description, admins: ['me'], groups: [announcements, general] });
      const now = Date.now();
      set((s) => ({
        chats: [
          { id: announcements.chatId, kind: 'announcement', title: 'Announcements', emoji: '📣', communityId: id, members: 1, unread: 0 },
          { id: general.chatId, kind: 'group', title: general.name, emoji, communityId: id, members: 1, unread: 0 },
          ...s.chats,
        ],
        joined: { ...s.joined, [id]: true },
        members: { ...s.members, [announcements.chatId]: [{ personId: 'me', admin: true }], [general.chatId]: [{ personId: 'me', admin: true }] },
        messages: {
          ...s.messages,
          [announcements.chatId]: [{ id: mid(), from: 'system', kind: 'system', at: now, text: `You created “${name}”. Post updates here — only admins can.` }],
          [general.chatId]: [{ id: mid(), from: 'system', kind: 'system', at: now, text: 'Say hi 👋🏾 Share the invite link from community info to bring people in.' }],
        },
      }));
      return id;
    },
    searching: null,
    setSearching: (searching) => set({ searching }),
    logCall: (chatId, text) => push(chatId, { id: mid(), from: 'system', kind: 'system', text, at: Date.now() }, false),
    clearChat: (chatId) =>
      set((s) => ({ messages: { ...s.messages, [chatId]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: 'Chat cleared' }] } })),
    deleteChat: (chatId) => set((s) => ({ chats: s.chats.filter((c) => c.id !== chatId) })),
    restoreChat: (chat, index) =>
      set((s) => (s.chats.some((c) => c.id === chat.id) ? s : { chats: [...s.chats.slice(0, index), chat, ...s.chats.slice(index)] })),
    leaveGroup: (chatId) =>
      set((s) => ({
        messages: { ...s.messages, [chatId]: [...(s.messages[chatId] ?? []), { id: mid(), from: 'system', kind: 'system', at: Date.now(), text: 'You left this group' }] },
        chats: s.chats.map((c) => (c.id === chatId ? { ...c, muted: true, left: true } : c)),
      })),
    muteCommunity: (communityId, muted) => set((s) => ({ chats: s.chats.map((c) => (c.communityId === communityId ? { ...c, muted } : c)) })),
    leaveCommunity: (communityId) =>
      set((s) => ({
        joined: { ...s.joined, [communityId]: false },
        chats: s.chats.filter((c) => c.communityId !== communityId),
      })),
  };
});

/** New messages, or marked unread by you. */
export function isUnread(chat: Chat) {
  return chat.unread > 0 || !!chat.markedUnread;
}

/** A group's members: changed here (created, people added), or as data/chat has them. */
export function useGroupMembers(chatId: string): GroupMember[] {
  const changed = useChats((s) => s.members[chatId]);
  return changed ?? groupMembers[chatId] ?? NO_MEMBERS;
}
const NO_MEMBERS: GroupMember[] = [];

/** A group's rules with the defaults filled in. */
export function useGroupSettings(chatId: string): GroupSettings {
  const changed = useChats((s) => s.groupSettings[chatId]);
  return { ...DEFAULT_SETTINGS, ...SEEDED_SETTINGS[chatId], ...changed };
}

/** Chats with unread messages (the number on the Chats tab). Muted and archived chats don't count. */
export function useUnreadChats() {
  return useChats((s) => s.chats.filter((c) => isUnread(c) && !c.muted && !c.archived).length);
}

export function lastMessage(messages: Record<string, Message[]>, chatId: string) {
  const list = messages[chatId];
  return list?.[list.length - 1];
}
