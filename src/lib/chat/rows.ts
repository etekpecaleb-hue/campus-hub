/**
 * Live mode: what the database sends, in the shapes the screens already use (lib/chat/types), and
 * the other way round for sending. Pure functions: the unit tests run them in plain Node.
 *
 * People are ids as in the prototype: 'me' for you, a profile id (uuid) for everyone else. A
 * direct chat keeps the prototype's `dm-<person>` id; groups use their database id.
 */
import type { Community } from '../../data/chat';
import type { Author } from '../../data/feed';
import { reactionsOf } from './state';
import type {
  AttachmentRow,
  Chat,
  ChatRow,
  CommunityRow,
  GroupSettings,
  MemberRow,
  Message,
  MessageRow,
  MessageStatus,
  NewMessage,
  PersonRow,
  ReceiptRow,
} from './types';

export type Mapper = {
  /** Your profile id. */
  me: string;
  /** Server ms → the device-clock ms the app stores (lib/clock fromServer). */
  toDevice: (serverMs: number) => number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A real account (live), not a sample person like 'amaka' or 'support'. */
export const isProfileId = (id: string | undefined | null): id is string => !!id && UUID.test(id);

/** The app's id for a direct chat with this person. */
export const dmKey = (personId: string) => `dm-${personId}`;

const who = (id: string | null | undefined, m: Mapper) => (!id ? 'system' : id === m.me ? 'me' : id);
const time = (iso: string | null | undefined, m: Mapper) => (iso ? m.toDevice(Date.parse(iso)) : undefined);
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// ── People ──────────────────────────────────────────────────────────────────────────────────

export function personName(p: PersonRow) {
  return [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || 'Campus Hub user';
}

/** A profile as the chat screens show people (the same shape as the sample people). */
export function toAuthor(p: PersonRow): Author {
  const name = personName(p);
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return {
    id: p.id,
    name,
    handle: p.handle ? `@${p.handle.replace(/^@/, '')}` : '',
    initials: initials || '?',
    avatar: p.avatar ?? undefined,
    // Staff carry the official mark, as lecturers do in the prototype.
    badge: p.staff ? 'official' : undefined,
    meta: p.staff ? 'Staff' : p.verified ? 'Verified student' : 'Not verified',
  };
}

// ── Messages ────────────────────────────────────────────────────────────────────────────────

const KIND_SUMMARY: Record<Message['kind'], string> = {
  text: 'Message',
  image: '📷 Photo',
  voice: '🎤 Voice message',
  doc: '📄 Document',
  order: '🛵 Order',
  system: '',
  poll: '📊 Poll',
  file: '📎 File',
  location: '📍 Location',
};

function minutes(ms: number | undefined) {
  if (!ms) return undefined;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Notices the server writes are in its words; the ones about you read "You …", as the prototype's do. */
function systemText(row: MessageRow, m: Mapper): string {
  const p = row.payload ?? {};
  const body = row.body ?? '';
  if (row.sender_id !== m.me || p.actor !== m.me) return body;
  const title = str(p.title);
  switch (p.event) {
    case 'created':
      return title ? `You created “${title}”` : body;
    case 'community_created':
      return title ? `You created “${title}”. Post updates here — only admins can.` : body;
    case 'left':
      return 'You left this group';
    case 'joined':
      return 'You joined';
    case 'title':
      return title ? `You changed the name to “${title}”` : body;
    default: {
      // "Femi added …", "Femi removed …", "Femi changed …": the first word is your name.
      const space = body.indexOf(' ');
      return space > 0 && /^(added|removed|changed|turned)\b/.test(body.slice(space + 1)) ? `You${body.slice(space)}` : body;
    }
  }
}

/** One message from the database, as the conversation shows it. */
export function toMessage(row: MessageRow, m: Mapper): Message {
  const p = row.payload ?? {};
  const atts = (Array.isArray(p.attachments) ? p.attachments : []) as AttachmentRow[];
  const attachment = (kind: AttachmentRow['kind']) => atts.find((a) => a && a.kind === kind);
  const from = row.kind === 'system' ? 'system' : who(row.sender_id, m);
  const msg: Message = { id: row.id, from, kind: row.kind, at: time(row.created_at, m) ?? 0 };
  if (row.body) msg.text = row.kind === 'system' ? systemText(row, m) : row.body;

  switch (row.kind) {
    case 'image': {
      msg.photo = attachment('image')?.ref;
      const filter = str(p.filter);
      if (filter) msg.filter = filter as Message['filter'];
      break;
    }
    case 'voice': {
      const voice = attachment('voice');
      msg.audio = voice?.ref;
      msg.duration = str(p.duration) ?? minutes(voice?.duration_ms) ?? '0:00';
      break;
    }
    case 'doc':
      msg.docId = str(p.docId);
      break;
    case 'order':
      msg.orderId = str(p.orderId);
      break;
    case 'file': {
      const file = (p.file ?? {}) as { name?: string; size?: number; mime?: string };
      const att = attachment('file');
      msg.file = { name: file.name ?? att?.name ?? 'File', size: num(file.size) ?? num(att?.bytes) ?? 0, mime: file.mime ?? att?.mime, ref: att?.ref };
      break;
    }
    case 'location': {
      const loc = (p.location ?? {}) as { placeId?: string; name?: string; detail?: string; liveUntil?: number; stopped?: boolean };
      if (loc.placeId) {
        msg.location = { placeId: loc.placeId, name: loc.name ?? '', detail: loc.detail, liveUntil: num(loc.liveUntil) !== undefined ? m.toDevice(loc.liveUntil!) : undefined, stopped: loc.stopped };
      }
      break;
    }
    case 'poll': {
      const poll = (p.poll ?? {}) as { question?: string; options?: { id: string; text: string }[]; multi?: boolean };
      msg.poll = {
        question: poll.question ?? '',
        multi: !!poll.multi,
        options: (poll.options ?? []).map((o) => ({ id: o.id, text: o.text, votes: (row.votes?.[o.id] ?? []).map((u) => who(u, m)) })),
      };
      break;
    }
  }

  if (row.mentions?.length) msg.mentions = row.mentions.map((u) => who(u, m));
  if (row.reactions && Object.keys(row.reactions).length) {
    msg.reactors = Object.fromEntries(Object.entries(row.reactions).map(([u, e]) => [who(u, m), e]));
    msg.reactions = reactionsOf(msg.reactors);
  }
  if (row.reply) {
    msg.replyTo = {
      id: row.reply.id,
      from: who(row.reply.sender_id, m),
      text: row.reply.deleted ? 'This message was deleted' : row.reply.body || KIND_SUMMARY[row.reply.kind] || 'Message',
    };
  }
  if (row.starred) msg.starred = true;
  if (row.edited_at) msg.edited = true;
  if (row.forwarded) msg.forwarded = true;
  if (row.deleted_at) {
    msg.deleted = true;
    delete msg.text;
    delete msg.photo;
    delete msg.reactions;
    delete msg.reactors;
  }
  if (from === 'me' && row.kind !== 'system') msg.status = 'sent';
  return msg;
}

/** What `send_message` takes for a message whose files are already uploaded (refs in place of local uris). */
export function toSend(msg: NewMessage, toServer: (deviceMs: number) => number): { kind: Message['kind']; body: string | null; payload: Record<string, unknown> | null } {
  const body = msg.text?.trim() ? msg.text : null;
  let payload: Record<string, unknown> | null = null;
  switch (msg.kind) {
    case 'image':
      payload = { filter: msg.filter, attachments: msg.photo ? [{ ref: msg.photo, kind: 'image', mime: 'image/jpeg' }] : [] };
      break;
    case 'voice':
      payload = { duration: msg.duration, attachments: msg.audio ? [{ ref: msg.audio, kind: 'voice' }] : [] };
      break;
    case 'doc':
      payload = { docId: msg.docId };
      break;
    case 'order':
      payload = { orderId: msg.orderId };
      break;
    case 'file':
      payload = {
        file: { name: msg.file?.name, size: msg.file?.size, mime: msg.file?.mime },
        attachments: msg.file?.ref ? [{ ref: msg.file.ref, kind: 'file', mime: msg.file.mime, name: msg.file.name, bytes: msg.file.size }] : [],
      };
      break;
    case 'location':
      if (msg.location) {
        const { placeId, name, detail, liveUntil, stopped } = msg.location;
        payload = { location: { placeId, name, detail, liveUntil: liveUntil ? toServer(liveUntil) : undefined, stopped } };
      }
      break;
    case 'poll':
      if (msg.poll) payload = { poll: { question: msg.poll.question, multi: msg.poll.multi, options: msg.poll.options.map(({ id, text }) => ({ id, text })) } };
      break;
  }
  return { kind: msg.kind === 'system' ? 'text' : msg.kind, body, payload };
}

/** Files a message still has to upload before it can be sent (local picks, not refs yet). */
export function localFiles(msg: NewMessage, isRef: (value: string) => boolean): { photo?: string; file?: string; audio?: string } {
  const local = (v: string | undefined) => (v && !isRef(v) ? v : undefined);
  const fileSent = !!msg.file?.ref && isRef(msg.file.ref);
  return {
    photo: msg.kind === 'image' ? local(msg.photo) : undefined,
    file: msg.kind === 'file' && !fileSent ? local(msg.file?.uri) : undefined,
    audio: msg.kind === 'voice' ? local(msg.audio) : undefined,
  };
}

/** A new id for a message or group (uuid v4), made on the phone so a resend can't make two. */
export function uuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ── Chats ───────────────────────────────────────────────────────────────────────────────────

/** One chat as your list shows it (null for chats you've deleted, until someone writes again). */
export function toChat(row: ChatRow, m: Mapper): Chat | null {
  if (row.hidden) return null;
  const dm = row.kind === 'dm';
  if (dm && !row.other) return null;
  const chat: Chat = {
    id: dm ? dmKey(row.other!.id) : row.id,
    serverId: row.id,
    kind: row.kind,
    title: dm ? personName(row.other!) : row.title || 'Group',
    unread: row.unread ?? 0,
  };
  const photo = dm ? row.other!.avatar : row.photo;
  if (photo) chat.photo = photo;
  if (row.emoji) chat.emoji = row.emoji;
  if (dm) chat.personId = row.other!.id;
  if (row.community_id) chat.communityId = row.community_id;
  if (!dm && row.member_count !== undefined) chat.members = row.member_count;
  if (row.pinned) chat.pinned = true;
  if (row.muted) chat.muted = true;
  if (row.favorite) chat.favorite = true;
  if (row.archived) chat.archived = true;
  if (row.marked_unread) chat.markedUnread = true;
  if (row.request) chat.request = true;
  if (row.left) chat.left = true;
  if (row.disappearing) chat.disappearing = row.disappearing;
  if (row.pinned_message_id) chat.pinnedMessageId = row.pinned_message_id;
  if (row.space) chat.space = true;
  return chat;
}

/** A group's rules from its settings. */
export function toSettings(row: Pick<ChatRow, 'settings'>): Partial<GroupSettings> {
  const s = row.settings ?? {};
  const out: Partial<GroupSettings> = {};
  if (s.send === 'all' || s.send === 'admins') out.send = s.send;
  if (s.editInfo === 'all' || s.editInfo === 'admins') out.editInfo = s.editInfo;
  if (s.addMembers === 'all' || s.addMembers === 'admins') out.addMembers = s.addMembers;
  if (typeof s.approveJoins === 'boolean') out.approveJoins = s.approveJoins;
  return out;
}

export type LiveMember = { personId: string; admin?: boolean; role?: 'admin' | 'moderator' };

export function toMembers(rows: MemberRow[], m: Mapper): LiveMember[] {
  return rows.map((r) => {
    const member: LiveMember = { personId: who(r.user_id, m) };
    if (r.role === 'admin') {
      member.admin = true;
      member.role = 'admin';
    } else if (r.role === 'moderator') member.role = 'moderator';
    return member;
  });
}

/**
 * The ticks on your message: read once everyone else has read past it, delivered once everyone's
 * phone has it, otherwise sent. Chats too big for receipts (none come back) stay at sent.
 */
export function statusFor(sentAt: number, receipts: ReceiptRow[], m: Mapper): MessageStatus {
  if (!receipts.length) return 'sent';
  const past = (iso: string | null | undefined) => {
    const t = time(iso, m);
    return t !== undefined && t >= sentAt;
  };
  if (receipts.every((r) => past(r.read_at))) return 'read';
  if (receipts.every((r) => past(r.delivered_at) || past(r.read_at))) return 'delivered';
  return 'sent';
}

// ── Communities ─────────────────────────────────────────────────────────────────────────────

/** A community in the shape data/chat's sample communities have; `photo` falls back to a sample picture. */
export function toCommunity(row: CommunityRow, m: Mapper, fallbackPhoto: string): Community {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    photo: row.photo ?? fallbackPhoto,
    emoji: row.emoji ?? '👥',
    members: row.members,
    description: row.description ?? '',
    autoJoined: row.auto || undefined,
    admins: (row.admins ?? []).map((u) => who(u, m)),
    groups: (row.groups ?? []).map((g) => ({
      chatId: g.chat_id,
      name: g.name ?? (g.announcements ? 'Announcements' : 'Group'),
      members: g.members ?? 0,
      emoji: g.emoji ?? (g.announcements ? '📣' : '💬'),
      announcements: g.announcements || undefined,
    })),
  };
}
