/**
 * Live mode: the chat engine. The store (store/chats) shows every change at once, exactly as the
 * prototype does; this file does the rest against the database and Realtime:
 *
 *  · your chat list (my_chats, then only what changed), the people in it and communities;
 *  · a conversation's history, a page at a time, with older pages on request;
 *  · sending through the outbox (offline queue, retries, uploads first), receipts and ticks;
 *  · live channels: new messages, edits, reactions, votes, receipts and typing for the open chat
 *    and your most recent ones; your inbox channel for chats that reach you;
 *  · every other action (edit, delete, react, pin, groups, communities, blocks, privacy).
 *
 * Loaded and run by lib/chat/sync, only in live mode, for the account the shared app is showing.
 */
import { addPeople, communityById, groupDetails, setCommunities, setGroupDetails, unverifiedPeople } from '@/data/chat';
import { photos } from '@/data/photos';
import { backend } from '@/lib/backend/config';
import { fromServer, toTrusted, zonedDate } from '@/lib/clock';
import { timeAgo } from '@/lib/format';
import { isMediaRef, media, MediaError, type LocalFile, type MediaKind } from '@/lib/media';
import { connectChats, useChats } from '@/store/chats';
import { usePrivacy, type Audience, type RequestsFrom } from '@/store/privacy';
import { useSettings } from '@/store/settings';

import { createChatApi, type ChatInfoPatch, type ChatPrefs, type PrivacyPatch } from './api';
import { chatClient, chatToken } from './auth';
import { createOutbox, type Outbox, type OutboxItem, type OutboxStorage } from './outbox';
import { createChannels } from './realtime';
import { dmKey, isProfileId, localFiles, statusFor, toAuthor, toChat, toCommunity, toMembers, toMessage, toSend, toSettings, uuid, type Mapper } from './rows';
import { deleted, movedToTop, setReaction } from './state';
import { ChatError, chatMessage, type Chat, type ChatRow, type ChatServer, type GroupSettings, type Message, type MessageRow, type MessageStatus, type NewMessage, type PersonRow, type ReceiptRow } from './types';

/** Messages a page of history brings. */
const PAGE = 50;
/** Live channels kept open for the most recent chats (the rest catch up when the list refreshes). */
const CHANNELS = 30;
/** "Delete chat" can be undone for this long before the server forgets the chat. */
const HIDE_DELAY = 6_000;
/** While the app is open: heartbeat, "still viewing" for the open chat, and a look for changes. */
const TICK = 45_000;

export type ChatEngineDeps = {
  /** A short note on screen (never a code or a link). */
  say: (message: string, emoji?: string) => void;
  /** Where this account's waiting messages are kept between launches (null: memory only). */
  storage: (key: string) => OutboxStorage | null;
};

export type MessageReceipt = { personId: string; deliveredAt?: number; readAt?: number };

const RANK: Record<MessageStatus, number> = { pending: 0, sent: 1, delivered: 2, read: 3 };
/** Ticks only move forward. */
const higher = (a: MessageStatus | undefined, b: MessageStatus | undefined) => (RANK[a ?? 'pending'] >= RANK[b ?? 'pending'] ? a : b);
const codeOf = (e: unknown) => (e instanceof ChatError ? e.code : 'offline');
const noop = () => undefined;
const quiet = (p: Promise<unknown>) => void p.catch(noop);

/** "last seen 5m ago", "last seen yesterday"… on the trusted clock (lib/format). */
export function lastSeenText(deviceMs: number) {
  const ago = timeAgo(deviceMs);
  if (ago === 'just now') return 'last seen just now';
  if (/^\d+[mh]$/.test(ago)) return `last seen ${ago} ago`;
  return ago === 'Yesterday' ? 'last seen yesterday' : `last seen ${ago}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
/** "2 Sept 2025" (a server time is already on the trusted clock). */
function dayText(iso: string) {
  const d = zonedDate(Date.parse(iso));
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** The server's copy of your own message, keeping what this phone already shows (the picked photo, the ticks). */
function keepLocal(local: Message, server: Message): Message {
  const next: Message = { ...server, status: higher(local.status === 'pending' ? 'sent' : local.status, server.status) };
  if (local.photo && !isMediaRef(local.photo) && server.photo) next.photo = local.photo;
  if (local.file?.uri && next.file) next.file = { ...next.file, uri: local.file.uri };
  if (local.starred && server.starred === undefined) next.starred = true;
  return next;
}

/** What the outbox keeps of a message: what it says, not how it's shown. */
function outgoing(msg: Message): NewMessage {
  const copy: Partial<Message> = { ...msg };
  for (const key of ['id', 'at', 'from', 'status', 'reactions', 'reactors', 'starred', 'edited', 'deleted'] as const) delete copy[key];
  return copy as NewMessage;
}

export function createChatEngine(deps: ChatEngineDeps) {
  const api = createChatApi({ url: backend.url, anonKey: backend.anonKey, fetch: (input, init) => fetch(input, init), token: chatToken });
  const channels = createChannels(chatClient);

  let me: string | null = null;
  let mapper: Mapper | null = null;
  let run = 0;
  let since: string | null = null;
  let outbox: Outbox | null = null;
  let viewing: string | null = null;
  let active = true;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let stopPrivacy: () => void = noop;
  let applyingPrivacy = false;
  let refreshing: Promise<void> | null = null;
  let refreshAgain: 'full' | 'delta' | null = null;
  let sessionStart = 0;
  let deliveredTimer: ReturnType<typeof setTimeout> | null = null;
  const keyOf = new Map<string, string>(); // database chat id → the app's chat id
  const serverOf = new Map<string, string>(); // the app's chat id → database chat id
  const loaded = new Set<string>();
  const membersLoaded = new Set<string>();
  const loadingMembers = new Set<string>();
  const subscribedOnce = new Set<string>();
  const leaving = new Set<string>(); // communities being left: their chats stay off the list
  const cursors = new Map<string, { at: string; id: string }>();
  const receipts = new Map<string, ReceiptRow[]>();
  const hides = new Map<string, ReturnType<typeof setTimeout>>();
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const readTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const lastTyping = new Map<string, number>();
  /** Groups being made or joined: messages to them wait for the server. */
  const settling = new Map<string, Promise<unknown>>();
  const dms = new Map<string, Promise<string>>();
  const deliveredSoon = new Set<string>();

  const get = () => useChats.getState();
  const set = useChats.setState;
  const chatOf = (key: string) => get().chats.find((c) => c.id === key);
  const serverIdOf = (key: string) => chatOf(key)?.serverId ?? serverOf.get(key);
  const who = (id: string | null | undefined) => (!id ? 'system' : id === me ? 'me' : id);
  const looking = (key: string) => viewing === key && active;
  const link = (key: string, id: string) => {
    keyOf.set(id, key);
    serverOf.set(key, id);
  };

  /** Something failed on the server: say why and put things back. */
  const fail = (e: unknown, undo?: () => void) => {
    undo?.();
    const code = codeOf(e);
    if (code === 'offline') deps.say('You’re offline — try again when you’re back online', '📴');
    else deps.say(chatMessage(code), '⚠️');
  };

  // ── People and chats ──────────────────────────────────────────────────────────────────────

  function registerPeople(rows: (PersonRow | null | undefined)[]) {
    const list = rows.filter((p): p is PersonRow => !!p && p.id !== me);
    if (!list.length) return;
    addPeople(list.map(toAuthor));
    for (const p of list) {
      if (p.verified || p.staff) unverifiedPeople.delete(p.id);
      else unverifiedPeople.add(p.id);
    }
  }

  /** Chats from the database into the list. `full`: this is the whole list (anything else is gone). */
  function applyRows(rows: ChatRow[], full: boolean) {
    const m = mapper;
    if (!m) return;
    registerPeople(rows.map((r) => r.other));
    const incoming: Chat[] = [];
    const gone = new Set<string>();
    const lasts: [string, Message][] = [];
    const settings: Record<string, Partial<GroupSettings>> = {};
    const roles: Record<string, NonNullable<ChatRow['role']>> = {};
    for (const row of rows) {
      const chat = toChat(row, m);
      const key = chat?.id ?? keyOf.get(row.id) ?? (row.kind === 'dm' && row.other ? dmKey(row.other.id) : row.id);
      link(key, row.id);
      if (!chat || hides.has(key) || (chat.communityId && leaving.has(chat.communityId))) {
        gone.add(key);
        continue;
      }
      if (looking(key)) chat.unread = 0;
      incoming.push(chat);
      if (row.kind !== 'dm') {
        settings[key] = toSettings(row);
        setGroupDetails(key, { description: row.description ?? '', createdBy: who(row.created_by), createdOn: dayText(row.created_at) });
        if (row.role) roles[key] = row.role;
      }
      if (row.last) lasts.push([key, toMessage(row.last, m)]);
    }

    set((s) => {
      const before = new Map(s.chats.map((c) => [c.id, c]));
      // What only this phone knows about a chat: its lock and the other person's presence.
      const keep = (c: Chat): Chat => {
        const prev = before.get(c.id);
        return prev ? { ...c, locked: prev.locked, online: prev.online, lastSeen: prev.lastSeen } : c;
      };
      const messages = { ...s.messages };
      const fresh = new Set<string>();
      for (const [key, last] of lasts) {
        const list = messages[key] ?? [];
        if (list.some((x) => x.id === last.id)) continue;
        fresh.add(key);
        // Until the conversation opens, the list only needs its latest message (and what's still on its way).
        messages[key] = loaded.has(key) ? [...list, last] : [last, ...list.filter((x) => x.status === 'pending')];
      }
      let chats: Chat[];
      if (full) {
        const ids = new Set(incoming.map((c) => c.id));
        // Sample chats (Support), new direct chats with no message yet, and groups still being made stay.
        const local = s.chats.filter((c) => !ids.has(c.id) && !gone.has(c.id) && (!c.serverId || settling.has(c.id)));
        chats = [...incoming.map(keep), ...local];
      } else {
        chats = s.chats.filter((c) => !gone.has(c.id));
        for (const c of incoming) {
          chats = before.has(c.id) ? chats.map((x) => (x.id === c.id ? keep(c) : x)) : [keep(c), ...chats];
          if (fresh.has(c.id)) chats = movedToTop(chats, c.id);
        }
      }
      const members = { ...s.members };
      for (const [key, role] of Object.entries(roles)) {
        // Your own role until the member list loads: who may post in a channel, pin or add people.
        if (!membersLoaded.has(key)) members[key] = [{ personId: 'me', admin: role === 'admin' || undefined, role: role === 'member' ? undefined : role }];
      }
      return { chats, messages, members, groupSettings: { ...s.groupSettings, ...settings } };
    });
  }

  async function refreshInbox(full = false): Promise<void> {
    if (!me) return;
    if (refreshing) {
      refreshAgain = full || refreshAgain === 'full' ? 'full' : 'delta';
      return refreshing;
    }
    refreshing = (async () => {
      let wantFull = full;
      do {
        refreshAgain = null;
        const mine = run;
        try {
          const whole = wantFull || !since;
          const page = await api.myChats(whole ? null : since);
          if (mine !== run) return;
          applyRows(page.chats, whole);
          since = page.at;
          openChannels();
          for (const row of page.chats) if ((row.unread ?? 0) > 0 && !row.hidden) markDeliveredSoon(row.id);
          if (whole) void refreshPresence();
          // A conversation that opened before its chat had loaded.
          if (viewing && !loaded.has(viewing)) afterOpen(viewing);
        } catch {
          // Offline: keep what's on screen; the next look catches up.
        }
        wantFull = refreshAgain === 'full';
      } while (refreshAgain && me);
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function loadCommunities() {
    const m = mapper;
    if (!m) return;
    try {
      const rows = await api.communities();
      if (m !== mapper) return;
      setCommunities(rows.map((r) => toCommunity(r, m, photos.campusAerial)));
      set({ joined: Object.fromEntries(rows.map((r) => [r.id, !!r.member])) });
    } catch {
      // Keep the last list.
    }
  }

  async function refreshPresence(only?: string[]) {
    const ids = only ?? get().chats.flatMap((c) => (c.kind === 'dm' && isProfileId(c.personId) ? [c.personId] : []));
    if (!ids.length) return;
    try {
      const rows = await api.presence(ids.slice(0, 200));
      set((s) => ({
        chats: s.chats.map((c) => {
          if (c.kind !== 'dm' || !c.personId || !ids.includes(c.personId)) return c;
          const r = rows.find((x) => x.user_id === c.personId);
          // Nothing back: they hide it (or you hide yours, so you don't see theirs).
          const lastSeen = r?.last_seen_at ? lastSeenText(fromServer(Date.parse(r.last_seen_at))) : undefined;
          return { ...c, online: !!r?.online, lastSeen };
        }),
      }));
    } catch {
      // Presence is a nicety.
    }
  }

  function markDeliveredSoon(serverId: string) {
    deliveredSoon.add(serverId);
    if (deliveredTimer) return;
    deliveredTimer = setTimeout(() => {
      deliveredTimer = null;
      const ids = [...deliveredSoon];
      deliveredSoon.clear();
      if (ids.length && me) quiet(api.markDelivered(ids));
    }, 1_500);
  }

  // ── Live channels ─────────────────────────────────────────────────────────────────────────

  function openChannels() {
    const want = new Set(
      get()
        .chats.filter((c) => c.serverId && !c.left)
        .slice(0, CHANNELS)
        .map((c) => c.serverId!),
    );
    const open = viewing ? serverIdOf(viewing) : undefined;
    if (open) want.add(open);
    for (const topic of channels.topics()) if (topic.startsWith('chat:') && !want.has(topic.slice(5))) channels.unsubscribe(topic);
    for (const id of want) listen(id);
  }

  function listen(serverId: string) {
    const topic = `chat:${serverId}`;
    if (channels.has(topic)) return;
    void channels.subscribe(
      topic,
      {
        message: (p) => onMessage(p as unknown as MessageRow),
        message_update: (p) => onUpdate(p as unknown as MessageRow),
        reaction: (p) => onReaction(serverId, p),
        vote: (p) => onVote(serverId, p),
        chat: (p) => onChatChange(serverId, p),
        receipt: (p) => onReceipt(serverId, p as unknown as ReceiptRow),
        member: (p) => onMember(serverId, p),
        typing: (p) => onTyping(serverId, p),
      },
      (ok) => {
        if (!ok) return;
        // Back after a dropped connection: what was said meanwhile in the open chat comes in.
        if (subscribedOnce.has(topic)) {
          const key = keyOf.get(serverId);
          if (key && viewing === key) void syncPage(key);
        }
        subscribedOnce.add(topic);
      },
    );
  }

  function onMessage(row: MessageRow) {
    const key = keyOf.get(row.chat_id);
    if (!key || !mapper) return void refreshInbox();
    const msg = toMessage(row, mapper);
    const mine = msg.from === 'me';
    set((s) => {
      const list = s.messages[key] ?? [];
      const i = list.findIndex((x) => x.id === msg.id);
      const next = i >= 0 ? list.map((x, j) => (j === i ? (mine ? keepLocal(x, msg) : msg) : x)) : [...list, msg];
      const bump = i < 0 && !mine && msg.kind !== 'system' && !looking(key);
      const chats = bump ? s.chats.map((c) => (c.id === key ? { ...c, unread: c.unread + 1 } : c)) : s.chats;
      return { messages: { ...s.messages, [key]: next }, chats: i >= 0 ? chats : movedToTop(chats, key) };
    });
    if (looking(key)) scheduleRead(key);
    else if (!mine) markDeliveredSoon(row.chat_id);
    if (mine) recomputeStatus(key);
  }

  function onUpdate(row: MessageRow) {
    const key = keyOf.get(row.chat_id);
    if (!key || !mapper) return;
    const msg = toMessage(row, mapper);
    set((s) => {
      const list = s.messages[key];
      if (!list?.some((x) => x.id === msg.id)) return s;
      return {
        messages: { ...s.messages, [key]: list.map((x) => (x.id === msg.id ? { ...msg, starred: msg.deleted ? undefined : x.starred, status: higher(x.status, msg.status) } : x)) },
        chats: msg.deleted ? s.chats.map((c) => (c.id === key && c.pinnedMessageId === msg.id ? { ...c, pinnedMessageId: undefined } : c)) : s.chats,
      };
    });
  }

  function onReaction(serverId: string, p: Record<string, unknown>) {
    const key = keyOf.get(serverId);
    if (!key || typeof p.message_id !== 'string' || typeof p.user_id !== 'string') return;
    const emoji = typeof p.emoji === 'string' ? p.emoji : null;
    set((s) => ({ messages: setReaction(s.messages, key, p.message_id as string, who(p.user_id as string), emoji) }));
  }

  function onVote(serverId: string, p: Record<string, unknown>) {
    const key = keyOf.get(serverId);
    if (!key || typeof p.message_id !== 'string' || typeof p.user_id !== 'string') return;
    const voter = who(p.user_id);
    const picked = Array.isArray(p.options) ? (p.options as string[]) : [];
    set((s) => ({
      messages: {
        ...s.messages,
        [key]: (s.messages[key] ?? []).map((msg) =>
          msg.id === p.message_id && msg.poll
            ? { ...msg, poll: { ...msg.poll, options: msg.poll.options.map((o) => ({ ...o, votes: [...o.votes.filter((v) => v !== voter), ...(picked.includes(o.id) ? [voter] : [])] })) } }
            : msg,
        ),
      },
    }));
  }

  function onChatChange(serverId: string, p: Record<string, unknown>) {
    const key = keyOf.get(serverId);
    if (!key) return;
    const dm = chatOf(key)?.kind === 'dm';
    const patch: Partial<Chat> = {};
    let settings: Partial<GroupSettings> | null = null;
    if ('pinned_message_id' in p) patch.pinnedMessageId = typeof p.pinned_message_id === 'string' ? p.pinned_message_id : undefined;
    else if (p.settings && typeof p.settings === 'object') settings = toSettings({ settings: p.settings as Partial<GroupSettings> });
    else {
      // The chat's info changed (update_chat sends all of it). A direct chat's name and photo are the other person's.
      if (!dm && typeof p.title === 'string') patch.title = p.title;
      if (!dm && typeof p.emoji === 'string') patch.emoji = p.emoji;
      if (!dm && typeof p.photo === 'string') patch.photo = p.photo;
      patch.disappearing = typeof p.disappearing === 'string' && p.disappearing !== 'off' ? (p.disappearing as Chat['disappearing']) : undefined;
      if (!dm && typeof p.description === 'string') {
        const d = groupDetails[key];
        setGroupDetails(key, { description: p.description, createdBy: d?.createdBy ?? 'system', createdOn: d?.createdOn ?? '' });
      }
    }
    set((s) => ({
      chats: s.chats.map((c) => (c.id === key ? { ...c, ...patch } : c)),
      groupSettings: settings ? { ...s.groupSettings, [key]: settings } : s.groupSettings,
    }));
  }

  function onReceipt(serverId: string, r: ReceiptRow) {
    const key = keyOf.get(serverId);
    if (!key || !r.user_id || r.user_id === me) return;
    const list = receipts.get(key) ?? [];
    const prev = list.find((x) => x.user_id === r.user_id);
    const merged: ReceiptRow = { user_id: r.user_id, delivered_at: r.delivered_at ?? prev?.delivered_at, read_at: r.read_at ?? prev?.read_at };
    receipts.set(key, [...list.filter((x) => x.user_id !== r.user_id), merged]);
    recomputeStatus(key);
  }

  function onMember(serverId: string, p: Record<string, unknown>) {
    const key = keyOf.get(serverId);
    if (!key) return;
    // You were removed, or your role changed: your list says what you can do now.
    if (p.user_id === me) void refreshInbox();
    if (membersLoaded.has(key)) void loadMembers(key);
  }

  function onTyping(serverId: string, p: Record<string, unknown>) {
    const key = keyOf.get(serverId);
    const user = typeof p.user_id === 'string' ? p.user_id : null;
    if (!key || !user || user === me) return;
    set((s) => ({ typing: { ...s.typing, [key]: user } }));
    const old = typingTimers.get(key);
    if (old) clearTimeout(old);
    typingTimers.set(
      key,
      setTimeout(() => {
        typingTimers.delete(key);
        set((s) => (s.typing[key] === user ? { typing: { ...s.typing, [key]: undefined } } : s));
      }, 4_000),
    );
  }

  // ── A conversation ────────────────────────────────────────────────────────────────────────

  /** Merges a page into what's on screen: the server's copy replaces ours, new ones join, older pages stay. */
  function merge(current: Message[], page: Message[]) {
    const byId = new Map(page.map((x) => [x.id, x]));
    const known = new Set(current.map((x) => x.id));
    const kept = current.map((x) => {
      const server = byId.get(x.id);
      if (!server) return x;
      return x.from === 'me' ? keepLocal(x, server) : { ...server, starred: server.starred ?? x.starred };
    });
    const fresh = page.filter((x) => !known.has(x.id));
    return fresh.length ? [...kept, ...fresh].sort((a, b) => a.at - b.at) : kept;
  }

  async function loadHistory(key: string) {
    const id = serverIdOf(key);
    const m = mapper;
    if (!id || !m || get().history[key] === 'loading') return;
    set((s) => ({ history: { ...s.history, [key]: 'loading' } }));
    try {
      const rows = await api.history(id, null, PAGE);
      if (m !== mapper) return;
      const page = rows.map((r) => toMessage(r, m)).reverse();
      loaded.add(key);
      const oldest = rows[rows.length - 1];
      if (oldest) cursors.set(key, { at: oldest.created_at, id: oldest.id });
      set((s) => {
        const current = s.messages[key] ?? [];
        const ids = new Set(page.map((x) => x.id));
        // What's still on its way from this phone stays at the bottom.
        const waiting = current.filter((x) => x.status === 'pending' && !ids.has(x.id));
        const shown = merge(current.filter((x) => ids.has(x.id)), page);
        return { messages: { ...s.messages, [key]: [...shown, ...waiting] }, history: { ...s.history, [key]: rows.length === PAGE ? 'more' : undefined } };
      });
      recomputeStatus(key);
    } catch {
      set((s) => ({ history: { ...s.history, [key]: undefined } }));
    }
  }

  /** The newest page again, merged in (after a reconnect, or to undo a change the server refused). */
  async function syncPage(key: string) {
    const id = serverIdOf(key);
    const m = mapper;
    if (!id || !m || !loaded.has(key)) return;
    try {
      const rows = await api.history(id, null, PAGE);
      if (m !== mapper) return;
      const page = rows.map((r) => toMessage(r, m));
      set((s) => ({ messages: { ...s.messages, [key]: merge(s.messages[key] ?? [], page) } }));
      recomputeStatus(key);
    } catch {
      // Next time.
    }
  }

  async function loadOlder(key: string) {
    const id = serverIdOf(key);
    const cursor = cursors.get(key);
    const m = mapper;
    if (!id || !cursor || !m || get().history[key] !== 'more') return;
    set((s) => ({ history: { ...s.history, [key]: 'loading' } }));
    try {
      const rows = await api.history(id, cursor, PAGE);
      if (m !== mapper) return;
      const page = rows.map((r) => toMessage(r, m)).reverse();
      const oldest = rows[rows.length - 1];
      if (oldest) cursors.set(key, { at: oldest.created_at, id: oldest.id });
      set((s) => {
        const current = s.messages[key] ?? [];
        const known = new Set(current.map((x) => x.id));
        return { messages: { ...s.messages, [key]: [...page.filter((x) => !known.has(x.id)), ...current] }, history: { ...s.history, [key]: rows.length === PAGE ? 'more' : undefined } };
      });
      recomputeStatus(key);
    } catch (e) {
      set((s) => ({ history: { ...s.history, [key]: 'more' } }));
      fail(e);
    }
  }

  async function loadMembers(key: string) {
    const id = serverIdOf(key);
    const m = mapper;
    if (!id || !m || loadingMembers.has(key)) return;
    loadingMembers.add(key);
    try {
      const rows = await api.members(id);
      if (m !== mapper) return;
      registerPeople(rows.map((r) => r.person));
      membersLoaded.add(key);
      set((s) => ({ members: { ...s.members, [key]: toMembers(rows, m) }, chats: s.chats.map((c) => (c.id === key ? { ...c, members: rows.length } : c)) }));
    } catch {
      // The list shows what it had.
    } finally {
      loadingMembers.delete(key);
    }
  }

  async function loadReceipts(key: string) {
    const id = serverIdOf(key);
    if (!id) return;
    try {
      receipts.set(key, await api.receipts(id));
      recomputeStatus(key);
    } catch {
      // Ticks stay as they are.
    }
  }

  /** Your messages' ticks from what the others have received and read. */
  function recomputeStatus(key: string) {
    const m = mapper;
    if (!m) return;
    const rs = receipts.get(key) ?? [];
    set((s) => {
      const list = s.messages[key];
      if (!list) return s;
      let changed = false;
      const next = list.map((msg) => {
        if (msg.from !== 'me' || msg.kind === 'system' || msg.status === 'pending' || msg.deleted) return msg;
        const status = higher(msg.status, statusFor(msg.at, rs, m));
        if (status === msg.status) return msg;
        changed = true;
        return { ...msg, status };
      });
      return changed ? { messages: { ...s.messages, [key]: next } } : s;
    });
  }

  /** Read state goes out a moment after the screen settles (and says whether the chat is open, for alerts). */
  function scheduleRead(key: string) {
    const old = readTimers.get(key);
    if (old) clearTimeout(old);
    readTimers.set(
      key,
      setTimeout(() => {
        readTimers.delete(key);
        const id = serverIdOf(key);
        if (id && me) quiet(api.markRead(id, looking(key)));
      }, 600),
    );
  }

  /** The open conversation: its channel, history, members, ticks and the other person's presence. */
  function afterOpen(key: string) {
    const chat = chatOf(key);
    if (!chat || viewing !== key) return;
    if (chat.kind === 'dm' && isProfileId(chat.personId)) void refreshPresence([chat.personId]);
    const id = serverIdOf(key);
    // A new direct chat starts on the server with its first message; a group being made, once it's made.
    if (!id || settling.has(key)) return;
    listen(id);
    if (!loaded.has(key)) void loadHistory(key);
    if (chat.kind !== 'dm' && !membersLoaded.has(key)) void loadMembers(key);
    void loadReceipts(key);
    scheduleRead(key);
  }

  /** The database chat for this app chat: a new direct chat starts on the server here. */
  async function serverChatFor(key: string): Promise<string> {
    const waiting = settling.get(key);
    if (waiting) await waiting;
    const id = serverIdOf(key);
    if (id) return id;
    const person = key.startsWith('dm-') ? key.slice(3) : undefined;
    if (person && isProfileId(person)) return resolveDm(person);
    throw new ChatError('chat_not_found');
  }

  function resolveDm(person: string): Promise<string> {
    let pending = dms.get(person);
    if (!pending) {
      pending = api
        .startDm(person)
        .then((row) => {
          applyRows([row], false);
          listen(row.id);
          const key = dmKey(person);
          if (viewing === key) afterOpen(key);
          return row.id;
        })
        .finally(() => dms.delete(person));
      dms.set(person, pending);
    }
    return pending;
  }

  /** A group being made or joined: messages to it wait, and it opens properly once it's settled. */
  function settle(keys: string[], work: Promise<unknown>) {
    const done = work.then(noop, noop);
    for (const key of keys) settling.set(key, done);
    void done.then(() => {
      for (const key of keys) {
        if (settling.get(key) === done) settling.delete(key);
        if (viewing === key) afterOpen(key);
      }
    });
  }

  // ── Sending ───────────────────────────────────────────────────────────────────────────────

  async function upload(kind: MediaKind, file: LocalFile) {
    try {
      return await media.upload(kind, file, { saver: useSettings.getState().dataSaver });
    } catch (e) {
      const code = e instanceof MediaError ? e.code : 'offline';
      throw new ChatError(code === 'offline' || code === 'sign_in_required' ? code : 'bad_attachment');
    }
  }

  async function deliver(item: OutboxItem, save: (patch: Partial<OutboxItem>) => void) {
    let message = item.message;
    const files = localFiles(message, isMediaRef);
    // A file picked on the web before a reload went with the page.
    if ([files.photo, files.file, files.audio].some((uri) => uri?.startsWith('blob:') && item.createdAt < sessionStart)) throw new ChatError('attachment_missing');
    if (files.photo) {
      const up = await upload('chat-photo', { uri: files.photo, name: 'photo.jpg', type: 'image/jpeg' });
      message = { ...message, photo: up.ref };
      save({ message });
    }
    if (files.file && message.file) {
      const up = await upload('chat-file', { uri: files.file, name: message.file.name, type: message.file.mime, size: message.file.size });
      message = { ...message, file: { ...message.file, ref: up.ref } };
      save({ message });
    }
    if (files.audio) {
      const up = await upload('chat-file', { uri: files.audio, name: 'voice.m4a', type: 'audio/mp4' });
      message = { ...message, audio: up.ref };
      save({ message });
    }
    const chat = await serverChatFor(item.chatKey);
    const { kind, body, payload } = toSend(message, toTrusted);
    return api.send({ chat, id: item.id, kind, body, payload, replyTo: item.replyTo, mentions: item.mentions, forwarded: message.forwarded });
  }

  function onSent(item: OutboxItem, result: unknown) {
    const m = mapper;
    if (!m) return;
    const row = result as MessageRow;
    const key = item.chatKey;
    const local = get().messages[key]?.find((x) => x.id === item.id);
    if (!local || local.deleted) {
      // Deleted while it was on its way: it goes for everyone.
      quiet(api.remove(row.id));
      return;
    }
    const msg = toMessage(row, m);
    set((s) => ({ messages: { ...s.messages, [key]: (s.messages[key] ?? []).map((x) => (x.id === item.id ? keepLocal(x, msg) : x)) } }));
    recomputeStatus(key);
  }

  function onFailed(item: OutboxItem, code: string) {
    set((s) => deleted(s, item.chatKey, item.id, false));
    deps.say(chatMessage(code), '⚠️');
    if (code === 'not_a_member' || code === 'blocked' || code === 'chat_not_found') void refreshInbox();
  }

  // ── Privacy and blocks ────────────────────────────────────────────────────────────────────

  async function loadMine() {
    try {
      const [blocked, privacy] = await Promise.all([api.blocks(), api.privacy()]);
      if (!me) return;
      set({ blocked: Object.fromEntries(blocked.map((id) => [id, true])) });
      if (privacy) {
        applyingPrivacy = true;
        usePrivacy.getState().set({
          lastSeen: privacy.last_seen as Audience,
          online: privacy.online === 'same' ? 'same' : 'everyone',
          readReceipts: privacy.read_receipts,
          addToGroups: privacy.add_to_groups === 'contacts' ? 'contacts' : 'everyone',
          requests: privacy.requests_from as RequestsFrom,
        });
      }
    } catch {
      // The defaults stand until the next sign-in.
    } finally {
      applyingPrivacy = false;
    }
  }

  /** Privacy choices made in Settings go to the server (they decide what others see of you). */
  function watchPrivacy() {
    return usePrivacy.subscribe((s, prev) => {
      if (applyingPrivacy || !me) return;
      const patch: PrivacyPatch = {};
      if (s.lastSeen !== prev.lastSeen) patch.lastSeen = s.lastSeen;
      if (s.online !== prev.online) patch.online = s.online;
      if (s.readReceipts !== prev.readReceipts) patch.readReceipts = s.readReceipts;
      if (s.addToGroups !== prev.addToGroups) patch.addToGroups = s.addToGroups;
      if (s.requests !== prev.requests) patch.requestsFrom = s.requests;
      if (Object.keys(patch).length) void api.setPrivacy(patch).catch((e) => fail(e));
    });
  }

  // ── What the store hands over ─────────────────────────────────────────────────────────────

  const withId = (key: string, fn: (id: string) => Promise<unknown>, undo?: () => void) => {
    const id = serverIdOf(key);
    if (id) void fn(id).catch((e) => fail(e, undo));
  };

  const dropChats = (ids: string[]) =>
    set((s) => ({ chats: s.chats.filter((c) => !ids.includes(c.id)), messages: Object.fromEntries(Object.entries(s.messages).filter(([k]) => !ids.includes(k))) }));

  const skippedNote = (n: number, why: string) => deps.say(`${n === 1 ? 'One person' : `${n} people`} couldn’t be added — ${why}`, '🔒');

  const server: ChatServer = {
    newId: uuid,

    handles(chatId) {
      if (!me) return false;
      if (chatOf(chatId)?.serverId || serverOf.has(chatId)) return true;
      return chatId.startsWith('dm-') && isProfileId(chatId.slice(3));
    },

    send(chatId, msg) {
      const replyTo = msg.replyTo?.id && isProfileId(msg.replyTo.id) ? msg.replyTo.id : null;
      const mentions = (msg.mentions ?? []).filter(isProfileId);
      void outbox?.enqueue({ id: msg.id, chatKey: chatId, message: outgoing(msg), replyTo, mentions, createdAt: msg.at });
    },

    markRead: scheduleRead,

    setOnline(online) {
      if (online) void outbox?.resume();
      else outbox?.pause();
    },

    // A new direct chat starts on the server with its first message (so looking at profiles doesn't
    // use up the day's new chats); until then the header only needs their presence.
    openDm(personId) {
      if (isProfileId(personId)) void refreshPresence([personId]);
    },

    react(chatId, messageId, emoji) {
      void api.react(messageId, emoji).catch((e) => fail(e, () => void syncPage(chatId)));
    },

    star(chatId, messageId, starred) {
      void api.star(messageId, starred).catch((e) =>
        fail(e, () => set((s) => ({ messages: { ...s.messages, [chatId]: (s.messages[chatId] ?? []).map((x) => (x.id === messageId ? { ...x, starred: !starred } : x)) } }))),
      );
    },

    pin(chatId, messageId) {
      withId(chatId, (id) => api.pin(id, messageId ?? null), () => void refreshInbox(true));
    },

    edit(chatId, messageId, text) {
      void api
        .edit(messageId, text)
        .then(onUpdate)
        .catch((e) => fail(e, () => void syncPage(chatId)));
    },

    remove(chatId, messageId, forEveryone, pending) {
      // Still waiting to go: it never will. Already on its way: onSent deletes it when it lands.
      if (pending) return void outbox?.remove(messageId);
      if (forEveryone) void api.remove(messageId).catch((e) => fail(e, () => void syncPage(chatId)));
      else void api.hide(messageId, true).catch((e) => fail(e));
    },

    restore(_chatId, messageId) {
      void api.hide(messageId, false).catch((e) => fail(e));
    },

    vote(chatId, messageId, options) {
      void api.vote(messageId, options).catch((e) => fail(e, () => void syncPage(chatId)));
    },

    updateChat(chatId, patch) {
      const prefs: ChatPrefs = {};
      if ('pinned' in patch) prefs.pinned = !!patch.pinned;
      if ('muted' in patch) prefs.muted = !!patch.muted;
      if ('favorite' in patch) prefs.favorite = !!patch.favorite;
      if ('archived' in patch) prefs.archived = !!patch.archived;
      if ('markedUnread' in patch) prefs.markedUnread = !!patch.markedUnread;
      if (Object.keys(prefs).length) {
        const undo = Object.fromEntries(Object.entries(prefs).map(([k, v]) => [k, !v])) as Partial<Chat>;
        withId(chatId, (id) => api.setPrefs(id, prefs), () => set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, ...undo } : c)) })));
      }
      const info: ChatInfoPatch = {};
      if (patch.title !== undefined) info.title = patch.title;
      if (patch.emoji !== undefined) info.emoji = patch.emoji;
      // Only an uploaded picture (a media ref) can be a group's photo; sample pictures stay on this phone.
      if (patch.photo && isMediaRef(patch.photo)) info.photo = patch.photo;
      if ('disappearing' in patch) info.disappearing = patch.disappearing ?? 'off';
      if (Object.keys(info).length) withId(chatId, (id) => api.updateChat(id, info), () => void refreshInbox(true));
    },

    block(personId, blocked) {
      if (!isProfileId(personId)) return;
      void api.block(personId, blocked).catch((e) => fail(e, () => set((s) => ({ blocked: { ...s.blocked, [personId]: !blocked } }))));
    },

    clear(chatId) {
      withId(chatId, (id) => api.clear(id));
    },

    hide(chatId) {
      const id = serverIdOf(chatId);
      if (!id) return;
      const old = hides.get(chatId);
      if (old) clearTimeout(old);
      // Undo has a few seconds; then the server clears the chat and takes it off your list.
      hides.set(
        chatId,
        setTimeout(() => {
          hides.delete(chatId);
          loaded.delete(chatId);
          void api.hideChat(id).catch((e) => fail(e, () => void refreshInbox(true)));
        }, HIDE_DELAY),
      );
    },

    unhide(chatId) {
      const timer = hides.get(chatId);
      if (timer) clearTimeout(timer);
      hides.delete(chatId);
    },

    accept(chatId) {
      withId(chatId, (id) => api.accept(id), () => void refreshInbox(true));
    },

    createGroup(chatId, name, emoji, personIds) {
      link(chatId, chatId);
      const work = api.createGroup({ id: chatId, title: name, members: personIds.filter(isProfileId), emoji }).then(({ chat, skipped }) => {
        applyRows([chat], false);
        listen(chat.id);
        if (skipped?.length) skippedNote(skipped.length, 'share the group’s invite link with them');
        membersLoaded.delete(chatId);
        void loadMembers(chatId);
      });
      settle([chatId], work);
      work.catch((e) => fail(e, () => dropChats([chatId])));
    },

    addMembers(chatId, personIds) {
      withId(
        chatId,
        (id) =>
          api.addMembers(id, personIds.filter(isProfileId)).then((r) => {
            if (r.skipped?.length) skippedNote(r.skipped.length, 'their privacy settings or a block');
            void loadMembers(chatId);
          }),
        () => void loadMembers(chatId),
      );
    },

    groupSettings(chatId, patch) {
      withId(chatId, (id) => api.setGroupSettings(id, patch), () => void refreshInbox(true));
    },

    createCommunity(ids, input) {
      link(ids.announcements, ids.announcements);
      link(ids.general, ids.general);
      const work = api
        .createCommunity({ ...ids, name: input.name, kind: input.kind === 'Organization' ? 'Organization' : 'Interest', emoji: input.emoji, description: input.description })
        .then(() => Promise.all([refreshInbox(), loadCommunities()]));
      settle([ids.announcements, ids.general], work);
      work.catch((e) =>
        fail(e, () => {
          dropChats([ids.announcements, ids.general]);
          void loadCommunities();
        }),
      );
    },

    joinGroup(chatId) {
      link(chatId, chatId);
      const work = api.join(chatId).then((r) => {
        if (r.status === 'requested') {
          dropChats([chatId]);
          deps.say('Request sent — an admin will let you in', '🙋🏾');
          return;
        }
        loaded.delete(chatId);
        return refreshInbox();
      });
      settle([chatId], work);
      work.catch((e) => fail(e, () => dropChats([chatId])));
    },

    joinCommunity(communityId) {
      void api
        .joinCommunity(communityId)
        .then(() => Promise.all([refreshInbox(), loadCommunities()]))
        .catch((e) => fail(e, () => void loadCommunities()));
    },

    leave(chatId) {
      withId(chatId, (id) => api.leave(id).then(() => refreshInbox()), () => void refreshInbox(true));
    },

    leaveCommunity(communityId) {
      // Its chats left your list on screen. On the server you leave them, then they're hidden so
      // they don't come back as "left" chats (the prototype takes them away).
      const chatIds = communityById(communityId)?.groups.map((g) => g.chatId) ?? [];
      leaving.add(communityId);
      void api
        .leaveCommunity(communityId)
        .then(() => Promise.all(chatIds.map((id) => api.hideChat(id).catch(noop))))
        .catch((e) => fail(e))
        .finally(() => {
          leaving.delete(communityId);
          void Promise.all([refreshInbox(true), loadCommunities()]);
        });
    },

    muteCommunity(communityId, muted) {
      quiet(api.muteCommunity(communityId, muted));
      // Each of its chats too, so your list keeps showing them muted.
      for (const c of get().chats) if (c.communityId === communityId && c.serverId) quiet(api.setPrefs(c.serverId, { muted }));
    },

    loadOlder: (chatId) => void loadOlder(chatId),
  };

  function tick() {
    if (!me || !active) return;
    quiet(api.heartbeat());
    void refreshInbox();
    const key = viewing;
    if (!key) return;
    const id = serverIdOf(key);
    if (id) quiet(api.markRead(id, true));
    const chat = chatOf(key);
    if (chat?.kind === 'dm' && isProfileId(chat.personId)) void refreshPresence([chat.personId]);
  }

  /** Signed out (or switching account): forgets this account's chats on screen; its waiting messages stay saved. */
  function stop() {
    run += 1;
    if (ticker) clearInterval(ticker);
    ticker = null;
    stopPrivacy();
    stopPrivacy = noop;
    outbox?.stop();
    outbox = null;
    channels.closeAll();
    for (const t of [...hides.values(), ...typingTimers.values(), ...readTimers.values()]) clearTimeout(t);
    if (deliveredTimer) clearTimeout(deliveredTimer);
    deliveredTimer = null;
    for (const map of [hides, typingTimers, readTimers, keyOf, serverOf, cursors, receipts, settling, dms, lastTyping]) map.clear();
    for (const list of [loaded, membersLoaded, loadingMembers, subscribedOnce, deliveredSoon, leaving]) list.clear();
    since = null;
    viewing = null;
    const wasSignedIn = me !== null;
    me = null;
    mapper = null;
    connectChats(null);
    if (wasSignedIn) {
      setCommunities([]);
      set({ chats: [], messages: {}, typing: {}, joined: {}, history: {}, members: {}, groupSettings: {}, blocked: {}, downloaded: {} });
    }
  }

  return {
    /** Signed in (or switched to another account): loads everything for it. */
    async start(userId: string) {
      if (me === userId) return;
      stop();
      const mine = run;
      me = userId;
      mapper = { me: userId, toDevice: fromServer };
      sessionStart = Date.now();
      connectChats(server);
      outbox = createOutbox({ storage: deps.storage(`campus-hub-chat-outbox-${userId}`), deliver, onSent, onFailed });
      const inbox = `chat-inbox:${userId}`;
      void channels.subscribe(inbox, { chat: () => void refreshInbox() }, (ok) => {
        if (ok && subscribedOnce.has(inbox)) void refreshInbox();
        if (ok) subscribedOnce.add(inbox);
      });
      stopPrivacy = watchPrivacy();
      ticker = setInterval(tick, TICK);
      quiet(api.heartbeat());
      await Promise.all([refreshInbox(true), loadCommunities(), loadMine()]);
      // Messages written offline last time go out now that the chats are known.
      if (mine === run) void outbox?.start();
    },

    stop,

    /** The app came to the front (or went to the back). */
    setActive(next: boolean) {
      if (active === next) return;
      active = next;
      if (!me) return;
      if (next) {
        tick();
        void outbox?.resume();
      }
      if (viewing) scheduleRead(viewing);
    },

    /** A conversation opened (true) or closed (false) on screen. */
    view(key: string, open: boolean) {
      if (!me) return;
      if (open) {
        viewing = key;
        afterOpen(key);
        openChannels();
      } else if (viewing === key) {
        viewing = null;
        const id = serverIdOf(key);
        if (id) quiet(api.markRead(id, false));
      }
    },

    /** You're typing in this chat: the others see "typing…" for a few seconds. */
    typing(key: string) {
      const id = serverIdOf(key);
      if (!me || !id) return;
      const now = Date.now();
      if (now - (lastTyping.get(key) ?? 0) < 2_500) return;
      lastTyping.set(key, now);
      channels.send(`chat:${id}`, 'typing', { user_id: me });
    },

    /** Who has received and read a message of yours (Message info). */
    async receiptsFor(key: string, messageId: string): Promise<MessageReceipt[]> {
      const id = serverIdOf(key);
      const msg = get().messages[key]?.find((x) => x.id === messageId);
      if (!id || !msg) return [];
      const rows = await api.receipts(id);
      receipts.set(key, rows);
      recomputeStatus(key);
      const at = (iso?: string | null) => {
        if (!iso) return undefined;
        const t = fromServer(Date.parse(iso));
        return t >= msg.at ? t : undefined;
      };
      return rows.map((r) => ({ personId: who(r.user_id), deliveredAt: at(r.delivered_at) ?? at(r.read_at), readAt: at(r.read_at) }));
    },

    /** Reports go to the campus moderators, with the message, person or chat they're about. */
    reportMessage: (messageId: string, reason: string) => api.reportMessage(messageId, reason),
    async reportPerson(personId: string, reason: string, key?: string) {
      if (!isProfileId(personId)) return null;
      return api.reportPerson(personId, reason, key ? (serverIdOf(key) ?? null) : null);
    },
    async reportChat(key: string, reason: string) {
      const id = serverIdOf(key);
      return id ? api.reportChat(id, reason) : null;
    },

    /** Removes someone from a group (admins; moderators for members). */
    async removeMember(key: string, personId: string) {
      const id = serverIdOf(key);
      if (!id || !isProfileId(personId)) return;
      await api.removeMember(id, personId);
      await loadMembers(key);
    },

    /** The group's invite code (admins), for its invite link. */
    async inviteCode(key: string, reset = false) {
      const id = serverIdOf(key);
      return id ? api.inviteCode(id, reset) : null;
    },

    refresh: () => Promise.all([refreshInbox(true), loadCommunities()]),
  };
}

export type ChatEngine = ReturnType<typeof createChatEngine>;
