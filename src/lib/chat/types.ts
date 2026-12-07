/**
 * The shapes chats take in the app (store/chats re-exports them for screens), and what the chat
 * functions in the database send back (supabase/migrations/20261207100001–05).
 *
 * No React Native imports: the unit tests run lib/chat in plain Node.
 */
import type { FilterId } from '../../components/ui/photo-filters';
import type { CommunityKind } from '../../data/chat';

// ── In the app ──────────────────────────────────────────────────────────────────────────────

export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read';

export type PollOption = { id: string; text: string; /** Who picked it ('me' is you). */ votes: string[] };
export type Poll = { question: string; options: PollOption[]; /** Allow more than one answer. */ multi: boolean };
/**
 * A file from the phone (an E-Library document is `docId` instead). Seeded files have no `uri`.
 * Live: `ref` is where it's stored (a media ref in the private chats bucket), opened by a signed link.
 */
export type SharedFile = { name: string; size: number; mime?: string; uri?: string; ref?: string };
/** A spot on campus, or your live location until `liveUntil` (device ms). */
export type SharedLocation = { placeId: string; name: string; detail?: string; liveUntil?: number; stopped?: boolean };

export type Message = {
  id: string;
  /** 'me', a person id, or 'system'. */
  from: string;
  kind: 'text' | 'image' | 'voice' | 'doc' | 'order' | 'system' | 'poll' | 'file' | 'location';
  text?: string;
  /** A sample photo id, a picked file's local uri (until it's uploaded), or a media ref. */
  photo?: string;
  /** Camera filter drawn over `photo`. */
  filter?: FilterId;
  duration?: string;
  /** Live: a voice note's recording (media ref). */
  audio?: string;
  docId?: string;
  orderId?: string;
  poll?: Poll;
  file?: SharedFile;
  location?: SharedLocation;
  /** People @mentioned in the text ('me' when it's you). */
  mentions?: string[];
  at: number;
  status?: MessageStatus;
  reactions?: string[];
  /** Live: who reacted with what ('me' is you), one each; `reactions` lists the emojis in it. */
  reactors?: Record<string, string>;
  /** `id` lets a tap on the quote jump to the original. */
  replyTo?: { id?: string; from: string; text: string };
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
  /** Someone you don't know messaged first: it waits in Message requests until you accept. */
  request?: boolean;
  /**
   * Live: the chat's id in the database. Groups use it as their `id` too; a direct chat keeps the
   * app's `dm-<person>` id (as in the prototype), and a new one has none until its first message.
   */
  serverId?: string;
  /** Live: a space (class, department, faculty, hostel) that follows your records. */
  space?: boolean;
};

/** A chat list of your own (WhatsApp calls them lists): its chip sits next to All, Unread and Groups. */
export type ChatFolder = {
  id: string;
  name: string;
  emoji: string;
  chatIds: string[];
  /** Business also picks up chats with vendors, runners and support on its own. */
  auto?: 'business';
  /** Chats you took out of an automatic list. */
  hidden?: string[];
};

/** A message as a screen hands it to `send` (the store adds the id, time, sender and status). */
export type NewMessage = Omit<Message, 'id' | 'at' | 'from' | 'status'>;

/**
 * Live mode: what happens on the server after each store action (lib/chat/live). The store makes
 * the change on screen first, exactly as the prototype does, then hands it here. Never set in mock
 * mode, where the store alone is the whole story.
 */
export interface ChatServer {
  /** A new message id (a uuid, so a resend can't make two). */
  newId(): string;
  /** Chats the server keeps. False for sample chats (Campus Hub Support), which stay the prototype's. */
  handles(chatId: string): boolean;
  send(chatId: string, message: Message): void;
  markRead(chatId: string): void;
  setOnline(online: boolean): void;
  openDm(personId: string): void;
  react(chatId: string, messageId: string, emoji: string | null): void;
  star(chatId: string, messageId: string, starred: boolean): void;
  pin(chatId: string, messageId: string | undefined): void;
  edit(chatId: string, messageId: string, text: string): void;
  /** `pending`: it never left the phone ("Not sent"). */
  remove(chatId: string, messageId: string, forEveryone: boolean, pending: boolean): void;
  restore(chatId: string, messageId: string): void;
  vote(chatId: string, messageId: string, options: string[]): void;
  updateChat(chatId: string, patch: Partial<Chat>): void;
  block(personId: string, blocked: boolean): void;
  clear(chatId: string): void;
  hide(chatId: string): void;
  unhide(chatId: string): void;
  accept(chatId: string): void;
  createGroup(chatId: string, name: string, emoji: string, personIds: string[]): void;
  addMembers(chatId: string, personIds: string[]): void;
  groupSettings(chatId: string, patch: Partial<GroupSettings>): void;
  createCommunity(ids: { id: string; announcements: string; general: string }, input: { name: string; description: string; emoji: string; kind: CommunityKind }): void;
  joinGroup(chatId: string): void;
  joinCommunity(communityId: string): void;
  leave(chatId: string): void;
  leaveCommunity(communityId: string): void;
  muteCommunity(communityId: string, muted: boolean): void;
  loadOlder(chatId: string): void;
}

// ── From the database ───────────────────────────────────────────────────────────────────────
// Times are ISO strings on the server's clock (convert with fromServer before storing).

export type ChatRole = 'admin' | 'moderator' | 'member';

/** chat_person_json */
export type PersonRow = {
  id: string;
  first_name?: string;
  last_name?: string;
  handle?: string;
  /** A media ref in the public avatars bucket. */
  avatar?: string;
  /** A verified student or staff member of the campus. */
  verified?: boolean;
  staff?: boolean;
};

export type AttachmentRow = {
  ref: string;
  kind: 'image' | 'file' | 'voice';
  mime?: string;
  name?: string;
  bytes?: number;
  width?: number;
  height?: number;
  duration_ms?: number;
};

/** chat_message_json */
export type MessageRow = {
  id: string;
  chat_id: string;
  sender_id: string | null;
  kind: Message['kind'];
  body?: string | null;
  payload?: Record<string, unknown> | null;
  reply_to?: string | null;
  reply?: { id: string; sender_id: string | null; kind: Message['kind']; body?: string | null; deleted?: boolean } | null;
  forwarded?: boolean;
  mentions?: string[];
  created_at: string;
  edited_at?: string | null;
  deleted_at?: string | null;
  expires_at?: string | null;
  /** user → emoji */
  reactions?: Record<string, string> | null;
  /** option id → users */
  votes?: Record<string, string[]> | null;
  starred?: boolean;
};

/** chat_summary: one chat as your list shows it. */
export type ChatRow = {
  id: string;
  kind: ChatKind;
  title?: string | null;
  photo?: string | null;
  emoji?: string | null;
  description?: string | null;
  community_id?: string | null;
  settings?: Partial<GroupSettings> | null;
  disappearing?: '24h' | '7d' | '90d' | null;
  pinned_message_id?: string | null;
  member_count?: number;
  space?: boolean;
  /** Who made a group (not for direct chats). */
  created_by?: string | null;
  created_at: string;
  last_message_at?: string | null;
  /** Your role (missing once you've left). */
  role?: ChatRole | null;
  pinned?: boolean;
  muted?: boolean;
  favorite?: boolean;
  archived?: boolean;
  marked_unread?: boolean;
  request?: boolean;
  hidden?: boolean;
  left?: 'left' | 'removed' | 'moved' | null;
  last_read_at?: string | null;
  cleared_at?: string | null;
  /** The other person, in a direct chat. */
  other?: PersonRow | null;
  last?: MessageRow | null;
  unread?: number;
};

export type InboxPage = { at: string; chats: ChatRow[] };

/** chat_members_of */
export type MemberRow = { user_id: string; role: ChatRole; joined_at: string; person: PersonRow };

/** chat_receipts: the others in a chat of up to 256. */
export type ReceiptRow = { user_id: string; delivered_at?: string | null; read_at?: string | null };

/** chat_presence */
export type PresenceRow = { user_id: string; online?: boolean; last_seen_at?: string | null };

/** community_directory */
export type CommunityRow = {
  id: string;
  name: string;
  kind: 'Official' | 'Interest' | 'Organization';
  emoji?: string | null;
  photo?: string | null;
  description?: string | null;
  space?: boolean;
  member?: boolean;
  admin?: boolean;
  muted?: boolean;
  auto?: boolean;
  members: number;
  admins?: string[] | null;
  groups?: { chat_id: string; name?: string | null; emoji?: string | null; members?: number; announcements?: boolean; joined?: boolean }[] | null;
};

// ── Errors ──────────────────────────────────────────────────────────────────────────────────

export class ChatError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 0) {
    super(code);
    this.name = 'ChatError';
    this.code = code;
    this.status = status;
  }
}

/** What the app says when the server refuses something (the database raises these codes). */
const MESSAGES: Record<string, string> = {
  offline: 'You’re offline — it’ll send when you’re back online',
  sign_in_required: 'Sign in again to keep chatting',
  not_configured: 'Chats aren’t connected yet',
  not_a_member: 'You’re no longer in this chat',
  chat_not_found: 'That chat isn’t available anymore',
  admins_only: 'Only admins can do that here',
  community_admins_only: 'Only the community’s admins can do that',
  blocked: 'You can’t message this person',
  wait_for_accept: 'Wait for them to accept your request before sending more',
  requests_closed: 'They aren’t taking message requests',
  slow_down: 'You’re sending messages too fast — try again in a minute',
  suspended: 'Your account is paused — contact Campus Hub support',
  too_late: 'It’s too late to change that message',
  not_your_message: 'You can only change your own messages',
  too_many_pins: 'You can only pin 3 chats',
  removed_by_admin: 'An admin removed you from this group',
  invite_only: 'This group is invite-only — ask an admin for the link',
  group_full: 'This group is full',
  auto_space: 'This space follows your student records',
  leave_the_community: 'Leave the community to leave its announcements',
  not_a_group: 'That only works in groups',
  last_admin: 'Make someone else an admin first',
  person_not_found: 'That person isn’t on Campus Hub',
  bad_person: 'That person isn’t on Campus Hub',
  verified_students_and_staff_only: 'Only verified students and staff can do that',
  message_not_found: 'That message isn’t available anymore',
  cannot_react: 'You can’t react to that message',
  attachment_required: 'That file couldn’t be sent',
  attachment_missing: 'That file couldn’t be sent — try attaching it again',
  attachment_not_yours: 'That file couldn’t be sent',
  bad_attachment: 'That file couldn’t be sent',
  too_many_attachments: 'That’s too many files for one message',
  empty_message: 'Type a message first',
  bad_poll: 'A poll needs a question and at least two options',
  bad_option: 'That option isn’t in the poll',
  one_option_only: 'This poll takes one answer',
  bad_title: 'Give it a name of up to 100 characters',
  bad_emoji: 'Pick an emoji',
  too_many_people: 'That’s too many people at once',
  id_taken: 'Something went wrong — try again',
};

export const chatMessage = (code: string) => MESSAGES[code] ?? 'Something went wrong — try again';

/** Worth trying again later (network, the server busy, the rate limit), rather than telling the person it failed. */
export function isRetryable(code: string) {
  return code === 'offline' || code === 'slow_down' || code === 'sign_in_required' || code === 'timeout' || /^failed_(0|408|429|5\d\d)$/.test(code);
}
