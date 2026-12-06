/**
 * What each chat action does to what's on screen: the prototype's own rules, used by the store in
 * both modes (mock: that's all that happens; live: shown at once, then confirmed by the server).
 *
 * No React Native imports: the unit tests run this in plain Node.
 */
import { people } from '../../data/chat';
import { placeById } from '../../data/campus';
import { authors } from '../../data/feed';
import { runnerById } from '../../data/runners';
import type { Chat, ChatFolder, Message, MessageStatus, NewMessage } from './types';

export type Messages = Record<string, Message[]>;
type Slice = { chats: Chat[]; messages: Messages };

const update = (messages: Messages, chatId: string, fn: (list: Message[]) => Message[]): Messages => ({ ...messages, [chatId]: fn(messages[chatId] ?? []) });
const edit = (messages: Messages, chatId: string, messageId: string, fn: (m: Message) => Message): Messages =>
  update(messages, chatId, (list) => list.map((m) => (m.id === messageId ? fn(m) : m)));

/** A message at the end of the chat; someone else's bumps the unread count. */
export function appended(s: Slice, chatId: string, message: Message, bumpUnread: boolean): Slice {
  return {
    messages: update(s.messages, chatId, (list) => [...list, message]),
    chats: s.chats.map((c) => (c.id === chatId && bumpUnread ? { ...c, unread: c.unread + 1 } : c)),
  };
}

export function withStatus(messages: Messages, chatId: string, ids: string[], status: MessageStatus): Messages {
  return update(messages, chatId, (list) => list.map((m) => (ids.includes(m.id) ? { ...m, status } : m)));
}

/** The chat moves to the top of the list (you just sent something). */
export function movedToTop(chats: Chat[], chatId: string): Chat[] {
  return [...chats.filter((c) => c.id === chatId), ...chats.filter((c) => c.id !== chatId)];
}

/** Opened: no unread count, no "marked unread" dot. Returns the same list when nothing changes. */
export function readChat(chats: Chat[], chatId: string): Chat[] {
  const chat = chats.find((c) => c.id === chatId);
  return chat && isUnread(chat) ? chats.map((c) => (c.id === chatId ? { ...c, unread: 0, markedUnread: false } : c)) : chats;
}

/** Mock: tapping an emoji adds it, tapping it again takes it away. */
export function toggledReaction(messages: Messages, chatId: string, messageId: string, emoji: string): Messages {
  return edit(messages, chatId, messageId, (msg) => ({
    ...msg,
    reactions: msg.reactions?.includes(emoji) ? msg.reactions.filter((e) => e !== emoji) : [...(msg.reactions ?? []), emoji],
  }));
}

/** The emojis to show for who reacted with what, most used first (ties: first used first). */
export function reactionsOf(reactors: Record<string, string>): string[] | undefined {
  const counts = new Map<string, number>();
  for (const emoji of Object.values(reactors)) counts.set(emoji, (counts.get(emoji) ?? 0) + 1);
  const list = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([emoji]) => emoji);
  return list.length ? list : undefined;
}

/** Live: one reaction each; the same emoji again (or null) takes yours away. Returns what you now have. */
export function myReaction(msg: Message, emoji: string): string | null {
  return msg.reactors?.me === emoji ? null : emoji;
}

export function setReaction(messages: Messages, chatId: string, messageId: string, user: string, emoji: string | null): Messages {
  return edit(messages, chatId, messageId, (msg) => {
    const reactors = { ...msg.reactors };
    if (emoji) reactors[user] = emoji;
    else delete reactors[user];
    return { ...msg, reactors, reactions: reactionsOf(reactors) };
  });
}

export const starred = (messages: Messages, chatId: string, messageId: string, value?: boolean): Messages =>
  edit(messages, chatId, messageId, (m) => ({ ...m, starred: value ?? !m.starred }));

export const edited = (messages: Messages, chatId: string, messageId: string, text: string): Messages =>
  edit(messages, chatId, messageId, (m) => ({ ...m, text, edited: true }));

/** For everyone: the bubble says it was deleted (and comes off the pin). Otherwise it's gone just for you. */
export function deleted(s: Slice, chatId: string, messageId: string, forEveryone: boolean): Slice {
  return {
    messages: update(s.messages, chatId, (list) =>
      forEveryone
        ? list.map((m) =>
            m.id === messageId ? { ...m, deleted: true, text: undefined, photo: undefined, reactions: undefined, reactors: undefined, starred: false } : m,
          )
        : list.filter((m) => m.id !== messageId),
    ),
    chats: s.chats.map((c) => (c.id === chatId && c.pinnedMessageId === messageId ? { ...c, pinnedMessageId: undefined } : c)),
  };
}

/** Undo "Delete for me": back where it was. */
export function restored(messages: Messages, chatId: string, message: Message, index: number): Messages | null {
  const list = messages[chatId] ?? [];
  if (list.some((m) => m.id === message.id)) return null;
  return { ...messages, [chatId]: [...list.slice(0, index), message, ...list.slice(index)] };
}

/** One answer replaces your last unless the poll allows several; tapping your answer again takes it back. */
export function voted(messages: Messages, chatId: string, messageId: string, optionId: string): Messages {
  return edit(messages, chatId, messageId, (msg) => {
    if (!msg.poll) return msg;
    const poll = msg.poll;
    const had = !!poll.options.find((o) => o.id === optionId)?.votes.includes('me');
    const options = poll.options.map((o) => {
      const others = o.votes.filter((v) => v !== 'me');
      if (o.id === optionId) return { ...o, votes: had ? others : [...others, 'me'] };
      return poll.multi ? o : { ...o, votes: others };
    });
    return { ...msg, poll: { ...poll, options } };
  });
}

/** The options you've picked in a poll. */
export const myVotes = (msg: Message | undefined) => msg?.poll?.options.filter((o) => o.votes.includes('me')).map((o) => o.id) ?? [];

/**
 * What forwarding sends on: polls stay in their chat (the votes belong there), and a live location
 * goes on as the place itself. Null when it can't be forwarded.
 */
export function forwardCopy(m: Message | undefined): NewMessage | null {
  if (!m || m.deleted || m.kind === 'poll') return null;
  const location = m.location
    ? { placeId: m.location.placeId, name: m.location.liveUntil ? placeById(m.location.placeId).name : m.location.name, detail: m.location.detail }
    : undefined;
  return {
    kind: m.kind === 'system' ? 'text' : m.kind,
    text: m.text,
    photo: m.photo,
    filter: m.filter,
    duration: m.duration,
    audio: m.audio,
    docId: m.docId,
    orderId: m.orderId,
    file: m.file,
    location,
    forwarded: true,
  };
}

export const stoppedLocation = (messages: Messages, chatId: string, messageId: string): Messages =>
  edit(messages, chatId, messageId, (msg) => (msg.location ? { ...msg, location: { ...msg.location, stopped: true } } : msg));

// ── Lists ───────────────────────────────────────────────────────────────────────────────────

/** Creates a list, or updates the one with this id. */
export function savedFolder(folders: ChatFolder[], id: string, input: { name: string; emoji: string; chatIds: string[]; hidden?: string[] }): ChatFolder[] {
  const { name, emoji, chatIds, hidden } = input;
  return folders.some((f) => f.id === id)
    ? folders.map((f) => (f.id === id ? { ...f, name, emoji, chatIds, hidden } : f))
    : [...folders, { id, name, emoji, chatIds }];
}

/** Puts the chat in the list, or takes it out (and keeps it out of an automatic list). */
export function toggledInFolder(folders: ChatFolder[], chats: Chat[], folderId: string, chatId: string): ChatFolder[] {
  return folders.map((f) => {
    if (f.id !== folderId) return f;
    const chat = chats.find((c) => c.id === chatId);
    if (chat && inFolder(f, chat)) {
      return { ...f, chatIds: f.chatIds.filter((x) => x !== chatId), hidden: f.auto ? [...(f.hidden ?? []), chatId] : f.hidden };
    }
    return { ...f, chatIds: [...f.chatIds, chatId], hidden: f.hidden?.filter((x) => x !== chatId) };
  });
}

/**
 * Chats with a vendor, Campus Hub Support, or someone you only know as your runner. Classmates who
 * also run deliveries (they post in the feed) stay out: a DM with them isn't business.
 */
export function isBusinessChat(chat: Chat) {
  if (chat.kind !== 'dm' || !chat.personId) return false;
  const id = chat.personId;
  return id === 'support' || people[id]?.badge === 'vendor' || (!!runnerById(id) && !authors[id]);
}

export function inFolder(folder: ChatFolder, chat: Chat) {
  if (folder.hidden?.includes(chat.id)) return false;
  return folder.chatIds.includes(chat.id) || (folder.auto === 'business' && isBusinessChat(chat));
}

/** New messages, or marked unread by you. */
export function isUnread(chat: Chat) {
  return chat.unread > 0 || !!chat.markedUnread;
}

export function lastMessage(messages: Messages, chatId: string) {
  const list = messages[chatId];
  return list?.[list.length - 1];
}
