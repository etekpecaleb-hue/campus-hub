import { create } from 'zustand';

import { addCommunity, communityById, firstName, groupMembers, people, type CommunityGroup, type CommunityKind, type GroupMember } from '@/data/chat';
import { photos } from '@/data/photos';
import { isLive } from '@/lib/backend/config';
import { mid, scriptedReplies, seedChats, seedFolders, seedJoined, seedMessages } from '@/lib/chat/mock';
import {
  appended,
  deleted,
  edited,
  forwardCopy,
  isUnread,
  movedToTop,
  myReaction,
  myVotes,
  readChat,
  restored,
  savedFolder,
  setReaction,
  starred,
  stoppedLocation,
  toggledInFolder,
  toggledReaction,
  voted,
  withStatus,
} from '@/lib/chat/state';
import type { Chat, ChatFolder, ChatServer, GroupSettings, Message, MessageStatus, NewMessage } from '@/lib/chat/types';
import { useProfile } from '@/store/profile';

export type { Chat, ChatFolder, ChatKind, GroupSettings, Message, MessageStatus, Poll, PollOption, SharedFile, SharedLocation } from '@/lib/chat/types';
export { inFolder, isBusinessChat, isUnread, lastMessage } from '@/lib/chat/state';

const DEFAULT_SETTINGS: GroupSettings = { send: 'all', editInfo: 'admins', addMembers: 'all', approveJoins: false };
/** Official class groups keep tighter rules. */
const SEEDED_SETTINGS: Record<string, Partial<GroupSettings>> = { 'grp-csc300l': { addMembers: 'admins', approveJoins: true } };

/**
 * Live mode only: the chat engine (lib/chat/live) connects here when the app starts, and each
 * action below hands its change to it after showing it. Mock mode never connects: the store is the
 * prototype, exactly as before.
 */
let server: ChatServer | null = null;
export function connectChats(next: ChatServer | null) {
  server = next;
}
/** The server keeps this chat (live mode, and not a sample chat like Campus Hub Support). */
const live = (chatId: string) => (server?.handles(chatId) ? server : null);
/** Live: the server keeps this chat, so its reports and removals go there. Always false in mock mode. */
export const chatOnServer = (chatId: string) => !!live(chatId);

/** Live: the database chooses the ids; the prototype's look like these. */
const newId = (prototype: () => string) => (server ? server.newId() : prototype());

type ChatState = {
  chats: Chat[];
  messages: Record<string, Message[]>;
  /** Prototype network switch — offline messages wait with a clock icon. Live: the phone's connection. */
  online: boolean;
  typing: Record<string, string | undefined>;
  contactsAllowed: boolean;
  joined: Record<string, boolean>;
  /** Live: older messages wait on the server ('more'), or are on their way ('loading'). */
  history: Record<string, 'more' | 'loading' | undefined>;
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
  /** A message from someone else arriving in a chat — e.g. a lecturer posting to a class from the staff portal. */
  postAs: (chatId: string, from: string, text: string) => void;
  deleteChat: (chatId: string) => void;
  /** Undo for deleteChat: puts the chat back where it was. */
  restoreChat: (chat: Chat, index: number) => void;
  leaveGroup: (chatId: string) => void;
  /** Leaves every group in the community; DMs with its members stay. */
  leaveCommunity: (communityId: string) => void;
  /** Mutes (or unmutes) every chat in the community at once. */
  muteCommunity: (communityId: string, muted: boolean) => void;
  /** Photos and files you downloaded while Data Saver was on (message ids). */
  downloaded: Record<string, boolean>;
  download: (messageId: string) => void;
  /** One answer replaces your last unless the poll allows several; tapping your answer again takes it back. */
  votePoll: (chatId: string, messageId: string, optionId: string) => void;
  stopLiveLocation: (chatId: string, messageId: string) => void;
  /** Moves a message request into your chats. */
  acceptRequest: (chatId: string) => void;
  /** Live: the next page of older messages. */
  loadOlder: (chatId: string) => void;
  folders: ChatFolder[];
  /** Creates a list, or updates the one with this id. Returns its id. `hidden` keeps chats out of an automatic list. */
  saveFolder: (folder: { id?: string; name: string; emoji: string; chatIds: string[]; hidden?: string[] }) => string;
  deleteFolder: (id: string) => void;
  /** Puts the chat in the list, or takes it out. */
  toggleInFolder: (folderId: string, chatId: string) => void;
};

export const useChats = create<ChatState>((set, get) => {
  const setStatus = (chatId: string, ids: string[], status: MessageStatus) => set((s) => ({ messages: withStatus(s.messages, chatId, ids, status) }));

  const push = (chatId: string, message: Message, bumpUnread: boolean) => set((s) => appended(s, chatId, message, bumpUnread));

  /** sent → delivered → read, then a scripted reply in DMs with someone online. */
  const deliver = (chatId: string, ids: string[]) => {
    const chat = get().chats.find((c) => c.id === chatId);
    setStatus(chatId, ids, 'sent');
    setTimeout(() => setStatus(chatId, ids, 'delivered'), 700);
    if (chat?.kind !== 'dm' || !chat.personId) return;
    const personId = chat.personId;
    setTimeout(() => setStatus(chatId, ids, 'read'), 1800);
    const replies = scriptedReplies(personId);
    if (!replies?.length) return;
    setTimeout(() => set((s) => ({ typing: { ...s.typing, [chatId]: personId } })), 2200);
    setTimeout(() => {
      const text = replies[Math.floor(Math.random() * replies.length)];
      set((s) => ({ typing: { ...s.typing, [chatId]: undefined } }));
      push(chatId, { id: mid(), from: personId, kind: 'text', text, at: Date.now() }, true);
    }, 4000);
  };

  return {
    // Live mode starts empty: the engine fills it from the database once the account is signed in.
    chats: isLive ? [] : seedChats,
    messages: isLive ? {} : seedMessages,
    online: true,
    typing: {},
    contactsAllowed: false,
    joined: isLive ? {} : seedJoined,
    history: {},

    send: (chatId, message) => {
      const msg: Message = { ...message, id: newId(mid), from: 'me', at: Date.now(), status: 'pending' };
      push(chatId, msg, false);
      // Move the chat to the top of the list.
      set((s) => ({ chats: movedToTop(s.chats, chatId) }));
      const srv = live(chatId);
      if (srv) return srv.send(chatId, msg);
      if (get().online) setTimeout(() => deliver(chatId, [msg.id]), 350);
    },

    markRead: (chatId) => {
      set((s) => {
        const chats = readChat(s.chats, chatId);
        return chats === s.chats ? s : { chats };
      });
      live(chatId)?.markRead(chatId);
    },

    setOnline: (online) => {
      set({ online });
      server?.setOnline(online);
      if (!online) return;
      // Back online: everything that was waiting goes out now (the server's chats go through its outbox).
      for (const [chatId, list] of Object.entries(get().messages)) {
        if (live(chatId)) continue;
        const pending = list.filter((msg) => msg.status === 'pending').map((msg) => msg.id);
        if (pending.length) setTimeout(() => deliver(chatId, pending), 400);
      }
    },

    openDm: (personId) => {
      const existing = get().chats.find((c) => c.kind === 'dm' && c.personId === personId);
      if (existing) {
        live(existing.id)?.openDm(personId);
        return existing.id;
      }
      const person = people[personId];
      const chat: Chat = { id: `dm-${personId}`, kind: 'dm', title: person?.name ?? 'Chat', personId, photo: person?.avatar, unread: 0, lastSeen: 'tap to say hi 👋🏾' };
      set((s) => ({
        chats: [chat, ...s.chats],
        messages: { ...s.messages, [chat.id]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: 'Messages queue offline and send when you’re back online.' }] },
      }));
      live(chat.id)?.openDm(personId);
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
        ...(server ? { serverId: group.chatId } : {}),
      };
      set((s) => ({
        chats: [chat, ...s.chats],
        joined: { ...s.joined, [communityId]: true },
        messages: {
          ...s.messages,
          [chat.id]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: `You joined “${group.name}” in ${communityById(communityId)?.name}` }],
        },
      }));
      server?.joinGroup(chat.id);
      return chat.id;
    },

    joinCommunity: (communityId) => {
      const community = communityById(communityId);
      const announcements = community?.groups.find((g) => g.announcements);
      set((s) => ({ joined: { ...s.joined, [communityId]: true } }));
      // Live: joining the community brings its announcements with it (the engine adds the chat).
      if (server) return server.joinCommunity(communityId);
      if (community && announcements) get().joinGroup(communityId, announcements);
    },

    react: (chatId, messageId, emoji) => {
      const srv = live(chatId);
      if (!srv) return set((s) => ({ messages: toggledReaction(s.messages, chatId, messageId, emoji) }));
      const msg = get().messages[chatId]?.find((m) => m.id === messageId);
      if (!msg) return;
      const mine = myReaction(msg, emoji);
      set((s) => ({ messages: setReaction(s.messages, chatId, messageId, 'me', mine) }));
      srv.react(chatId, messageId, mine);
    },

    allowContacts: () => set({ contactsAllowed: true }),

    blocked: {},
    updateChat: (chatId, patch) => {
      set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, ...patch } : c)) }));
      live(chatId)?.updateChat(chatId, patch);
    },
    starMessage: (chatId, messageId) => {
      set((s) => ({ messages: starred(s.messages, chatId, messageId) }));
      const now = get().messages[chatId]?.find((m) => m.id === messageId);
      if (now) live(chatId)?.star(chatId, messageId, !!now.starred);
    },
    pinMessage: (chatId, messageId) => {
      set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, pinnedMessageId: messageId } : c)) }));
      live(chatId)?.pin(chatId, messageId);
    },
    editMessage: (chatId, messageId, text) => {
      set((s) => ({ messages: edited(s.messages, chatId, messageId, text) }));
      live(chatId)?.edit(chatId, messageId, text);
    },
    deleteMessage: (chatId, messageId, forEveryone) => {
      const pending = get().messages[chatId]?.find((m) => m.id === messageId)?.status === 'pending';
      set((s) => deleted(s, chatId, messageId, forEveryone));
      live(chatId)?.remove(chatId, messageId, forEveryone, pending);
    },
    forward: (fromChatId, messageId, toChatId) => {
      const copy = forwardCopy(get().messages[fromChatId]?.find((x) => x.id === messageId));
      if (copy) get().send(toChatId, copy);
    },
    restoreMessage: (chatId, message, index) => {
      const messages = restored(get().messages, chatId, message, index);
      if (!messages) return;
      set({ messages });
      live(chatId)?.restore(chatId, message.id);
    },
    toggleBlock: (personId) => {
      const blocked = !get().blocked[personId];
      set((s) => ({ blocked: { ...s.blocked, [personId]: blocked } }));
      server?.block(personId, blocked);
    },
    members: {},
    groupSettings: {},
    createGroup: (name, emoji, personIds) => {
      const id = newId(() => `grp-${Date.now().toString(36)}`);
      const chat: Chat = { id, kind: 'group', title: name, emoji, members: personIds.length + 1, unread: 0, ...(server ? { serverId: id } : {}) };
      set((s) => ({
        chats: [chat, ...s.chats],
        members: { ...s.members, [id]: [{ personId: 'me', admin: true }, ...personIds.map((personId) => ({ personId }))] },
        messages: { ...s.messages, [id]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: `You created “${name}” and added ${personIds.map(firstName).join(', ')}` }] },
      }));
      server?.createGroup(id, name, emoji, personIds);
      return id;
    },
    addMembers: (chatId, personIds) => {
      const current = get().members[chatId] ?? groupMembers[chatId] ?? [];
      const fresh = personIds.filter((p) => !current.some((m) => m.personId === p));
      if (!fresh.length) return;
      set((s) => ({
        members: { ...s.members, [chatId]: [...current, ...fresh.map((personId) => ({ personId }))] },
        chats: s.chats.map((c) => (c.id === chatId ? { ...c, members: (c.members ?? current.length) + fresh.length } : c)),
        messages: { ...s.messages, [chatId]: [...(s.messages[chatId] ?? []), { id: mid(), from: 'system', kind: 'system', at: Date.now(), text: `You added ${fresh.map(firstName).join(', ')}` }] },
      }));
      live(chatId)?.addMembers(chatId, fresh);
    },
    updateGroupSettings: (chatId, patch) => {
      set((s) => ({ groupSettings: { ...s.groupSettings, [chatId]: { ...s.groupSettings[chatId], ...patch } } }));
      live(chatId)?.groupSettings(chatId, patch);
    },
    createCommunity: ({ name, description, emoji, kind }) => {
      const id = newId(() => `com-${Date.now().toString(36)}`);
      const announcements: CommunityGroup = { chatId: newId(() => `ann-${id}`), name: 'Announcements', members: 1, emoji: '📣', announcements: true };
      const general: CommunityGroup = { chatId: newId(() => `grp-${id}`), name: `${name} · General`, members: 1, emoji };
      addCommunity({ id, name, kind, photo: photos.crowd, emoji, members: 1, description, admins: ['me'], groups: [announcements, general] });
      const now = Date.now();
      const keep = server ? (chatId: string) => ({ serverId: chatId }) : () => ({});
      set((s) => ({
        chats: [
          { id: announcements.chatId, kind: 'announcement', title: 'Announcements', emoji: '📣', communityId: id, members: 1, unread: 0, ...keep(announcements.chatId) },
          { id: general.chatId, kind: 'group', title: general.name, emoji, communityId: id, members: 1, unread: 0, ...keep(general.chatId) },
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
      server?.createCommunity({ id, announcements: announcements.chatId, general: general.chatId }, { name, description, emoji, kind });
      return id;
    },
    searching: null,
    setSearching: (searching) => set({ searching }),
    logCall: (chatId, text) => push(chatId, { id: mid(), from: 'system', kind: 'system', text, at: Date.now() }, false),
    postAs: (chatId, from, text) => push(chatId, { id: mid(), from, kind: 'text', text, at: Date.now() }, true),
    clearChat: (chatId) => {
      set((s) => ({ messages: { ...s.messages, [chatId]: [{ id: mid(), from: 'system', kind: 'system', at: Date.now(), text: 'Chat cleared' }] } }));
      live(chatId)?.clear(chatId);
    },
    deleteChat: (chatId) => {
      const srv = live(chatId);
      set((s) => ({ chats: s.chats.filter((c) => c.id !== chatId) }));
      srv?.hide(chatId);
    },
    restoreChat: (chat, index) => {
      set((s) => (s.chats.some((c) => c.id === chat.id) ? s : { chats: [...s.chats.slice(0, index), chat, ...s.chats.slice(index)] }));
      if (server && (chat.serverId || server.handles(chat.id))) server.unhide(chat.id);
    },
    leaveGroup: (chatId) => {
      set((s) => ({
        messages: { ...s.messages, [chatId]: [...(s.messages[chatId] ?? []), { id: mid(), from: 'system', kind: 'system', at: Date.now(), text: 'You left this group' }] },
        chats: s.chats.map((c) => (c.id === chatId ? { ...c, muted: true, left: true } : c)),
      }));
      live(chatId)?.leave(chatId);
    },
    muteCommunity: (communityId, muted) => {
      set((s) => ({ chats: s.chats.map((c) => (c.communityId === communityId ? { ...c, muted } : c)) }));
      server?.muteCommunity(communityId, muted);
    },
    leaveCommunity: (communityId) => {
      set((s) => ({
        joined: { ...s.joined, [communityId]: false },
        chats: s.chats.filter((c) => c.communityId !== communityId),
      }));
      server?.leaveCommunity(communityId);
    },
    downloaded: {},
    download: (messageId) => set((s) => ({ downloaded: { ...s.downloaded, [messageId]: true } })),
    votePoll: (chatId, messageId, optionId) => {
      set((s) => ({ messages: voted(s.messages, chatId, messageId, optionId) }));
      const srv = live(chatId);
      if (srv) srv.vote(chatId, messageId, myVotes(get().messages[chatId]?.find((m) => m.id === messageId)));
    },
    stopLiveLocation: (chatId, messageId) => set((s) => ({ messages: stoppedLocation(s.messages, chatId, messageId) })),
    acceptRequest: (chatId) => {
      set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, request: false } : c)) }));
      push(chatId, { id: mid(), from: 'system', kind: 'system', text: 'You accepted this message request. You can now chat like any other contact.', at: Date.now() }, false);
      live(chatId)?.accept(chatId);
    },
    loadOlder: (chatId) => live(chatId)?.loadOlder(chatId),
    folders: isLive ? seedFolders.filter((f) => f.auto).map((f) => ({ ...f, chatIds: [] })) : seedFolders,
    saveFolder: ({ id, name, emoji, chatIds, hidden }) => {
      const folderId = id ?? `f-${Date.now().toString(36)}`;
      set((s) => ({ folders: savedFolder(s.folders, folderId, { name, emoji, chatIds, hidden }) }));
      return folderId;
    },
    deleteFolder: (id) => set((s) => ({ folders: s.folders.filter((f) => f.id !== id) })),
    toggleInFolder: (folderId, chatId) => set((s) => ({ folders: toggledInFolder(s.folders, s.chats, folderId, chatId) })),
  };
});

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

/** Chats with unread messages (the number on the Chats tab). Muted, archived and request chats don't count. */
export function useUnreadChats() {
  return useChats((s) => s.chats.filter((c) => isUnread(c) && !c.muted && !c.archived && !c.request).length);
}
