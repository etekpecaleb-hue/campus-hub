/**
 * The chat functions in the database (supabase/migrations/20261207100001–03), over plain HTTP
 * (PostgREST), as the signed-in account. Every write is a function: row-level security and the
 * functions' own checks decide (members, roles, blocks, requests, rate limits).
 *
 * No supabase-js here; relative imports only: the unit tests run this file in plain Node.
 */
import { ChatError, type ChatRole, type ChatRow, type CommunityRow, type GroupSettings, type InboxPage, type MemberRow, type MessageRow, type PresenceRow, type ReceiptRow } from './types';

type ApiConfig = {
  url: string;
  anonKey: string;
  fetch: typeof fetch;
  token: () => Promise<string | null>;
};

export type SendInput = {
  chat: string;
  id: string;
  kind: MessageRow['kind'];
  body: string | null;
  payload: Record<string, unknown> | null;
  replyTo?: string | null;
  mentions?: string[];
  forwarded?: boolean;
};

export type PrivacyPatch = {
  lastSeen?: 'everyone' | 'contacts' | 'nobody';
  online?: 'everyone' | 'same';
  readReceipts?: boolean;
  addToGroups?: 'everyone' | 'contacts';
  requestsFrom?: 'everyone' | 'verified' | 'nobody';
};

export type ChatPrefs = { pinned?: boolean; muted?: boolean; favorite?: boolean; archived?: boolean; markedUnread?: boolean };
export type ChatInfoPatch = { title?: string; emoji?: string; photo?: string; description?: string; disappearing?: 'off' | '24h' | '7d' | '90d' };

export function createChatApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');

  /** A function call (POST /rpc/<fn>), or a read of your own rows (GET) when `body` is undefined. */
  async function request<T>(path: string, body?: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new ChatError('not_configured');
    const token = await cfg.token();
    if (!token) throw new ChatError('sign_in_required', 401);
    let res: Response;
    try {
      res = await cfg.fetch(`${base}/rest/v1/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ChatError('offline');
    }
    const text = await res.text().catch(() => '');
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const message = data && typeof data === 'object' && 'message' in data ? String((data as { message: unknown }).message) : '';
      if (res.status === 401) throw new ChatError('sign_in_required', 401);
      throw new ChatError(/^[a-z_]+$/.test(message) ? message : `failed_${res.status}`, res.status);
    }
    return data as T;
  }

  const rpc = <T>(fn: string, body: Record<string, unknown> = {}) => request<T>(`rpc/${fn}`, body);

  return {
    // ── Your list and history ──
    myChats: (since?: string | null) => rpc<InboxPage>('my_chats', { p_since: since ?? null }),
    history: (chat: string, before?: { at: string; id: string } | null, limit = 50) =>
      rpc<MessageRow[]>('chat_history', { p_chat: chat, p_before: before?.at ?? null, p_before_id: before?.id ?? null, p_limit: limit }).then((r) => r ?? []),
    members: (chat: string) => rpc<MemberRow[]>('chat_members_of', { p_chat: chat }).then((r) => r ?? []),
    receipts: (chat: string) => rpc<ReceiptRow[]>('chat_receipts', { p_chat: chat }).then((r) => r ?? []),
    presence: (users: string[]) => rpc<PresenceRow[]>('chat_presence', { p_users: users }).then((r) => r ?? []),
    heartbeat: () => rpc<null>('chat_heartbeat'),

    // ── Messages ──
    send: (m: SendInput) =>
      rpc<MessageRow>('send_message', {
        p_chat: m.chat,
        p_id: m.id,
        p_kind: m.kind,
        p_body: m.body,
        p_payload: m.payload,
        p_reply_to: m.replyTo ?? null,
        p_mentions: m.mentions ?? [],
        p_forwarded: !!m.forwarded,
      }),
    edit: (message: string, body: string) => rpc<MessageRow>('edit_message', { p_message: message, p_body: body }),
    remove: (message: string) => rpc<MessageRow>('delete_message', { p_message: message }),
    hide: (message: string, hidden: boolean) => rpc<null>('hide_message', { p_message: message, p_hidden: hidden }),
    react: (message: string, emoji: string | null) => rpc<string | null>('react', { p_message: message, p_emoji: emoji }),
    star: (message: string, starred: boolean) => rpc<null>('star_message', { p_message: message, p_starred: starred }),
    vote: (message: string, options: string[]) => rpc<null>('vote_poll', { p_message: message, p_options: options }),
    pin: (chat: string, message: string | null) => rpc<null>('pin_message', { p_chat: chat, p_message: message }),
    markRead: (chat: string, viewing: boolean) => rpc<null>('mark_read', { p_chat: chat, p_viewing: viewing }),
    markDelivered: (chats: string[]) => rpc<null>('mark_delivered', { p_chats: chats }),

    // ── Your chats ──
    setPrefs: (chat: string, prefs: ChatPrefs) =>
      rpc<null>('set_chat_prefs', {
        p_chat: chat,
        p_pinned: prefs.pinned ?? null,
        p_muted: prefs.muted ?? null,
        p_favorite: prefs.favorite ?? null,
        p_archived: prefs.archived ?? null,
        p_marked_unread: prefs.markedUnread ?? null,
      }),
    clear: (chat: string) => rpc<null>('clear_chat', { p_chat: chat }),
    hideChat: (chat: string) => rpc<null>('hide_chat', { p_chat: chat }),
    accept: (chat: string) => rpc<null>('accept_request', { p_chat: chat }),
    setPrivacy: (p: PrivacyPatch) =>
      rpc<null>('set_chat_privacy', {
        p_last_seen: p.lastSeen ?? null,
        p_online: p.online ?? null,
        p_read_receipts: p.readReceipts ?? null,
        p_add_to_groups: p.addToGroups ?? null,
        p_requests_from: p.requestsFrom ?? null,
      }),

    // ── People, groups and communities ──
    startDm: (person: string) => rpc<ChatRow>('start_dm', { p_user: person }),
    createGroup: (input: { id: string; title: string; members: string[]; emoji?: string; community?: string; announcements?: boolean; description?: string }) =>
      rpc<{ chat: ChatRow; skipped: string[] }>('create_group', {
        p_title: input.title,
        p_members: input.members,
        p_emoji: input.emoji ?? null,
        p_photo: null,
        p_community: input.community ?? null,
        p_announcements: !!input.announcements,
        p_description: input.description ?? null,
        p_id: input.id,
      }),
    addMembers: (chat: string, users: string[]) => rpc<{ added: string[]; skipped: string[] }>('add_members', { p_chat: chat, p_users: users }),
    removeMember: (chat: string, user: string) => rpc<null>('remove_member', { p_chat: chat, p_user: user }),
    setRole: (chat: string, user: string, role: ChatRole) => rpc<null>('set_member_role', { p_chat: chat, p_user: user, p_role: role }),
    leave: (chat: string) => rpc<null>('leave_chat', { p_chat: chat }),
    join: (chat: string | null, code?: string) => rpc<{ status: 'joined' | 'requested' }>('join_group', { p_chat: chat, p_code: code ?? null }),
    inviteCode: (chat: string, reset = false) => rpc<string>('chat_invite_code', { p_chat: chat, p_reset: reset }),
    updateChat: (chat: string, p: ChatInfoPatch) =>
      rpc<null>('update_chat', {
        p_chat: chat,
        p_title: p.title ?? null,
        p_emoji: p.emoji ?? null,
        p_photo: p.photo ?? null,
        p_description: p.description ?? null,
        p_disappearing: p.disappearing ?? null,
      }),
    setGroupSettings: (chat: string, settings: Partial<GroupSettings>) => rpc<Partial<GroupSettings>>('set_group_settings', { p_chat: chat, p_settings: settings }),
    communities: () => rpc<CommunityRow[]>('community_directory').then((r) => r ?? []),
    createCommunity: (input: { id: string; announcements: string; general: string; name: string; kind: 'Interest' | 'Organization'; emoji?: string; description?: string }) =>
      rpc<{ id: string; announcements: string; general: string }>('create_community', {
        p_name: input.name,
        p_kind: input.kind,
        p_emoji: input.emoji ?? null,
        p_description: input.description ?? null,
        p_id: input.id,
        p_announcements_id: input.announcements,
        p_general_id: input.general,
      }),
    joinCommunity: (community: string) => rpc<null>('join_community', { p_community: community }),
    leaveCommunity: (community: string) => rpc<null>('leave_community', { p_community: community }),
    muteCommunity: (community: string, muted: boolean) => rpc<null>('set_community_muted', { p_community: community, p_muted: muted }),

    // ── Safety ──
    /** The people you've blocked (row-level security: only your own). */
    blocks: () => request<{ blocked_id: string }[]>('blocks?select=blocked_id').then((r) => (r ?? []).map((b) => b.blocked_id)),
    /** Your privacy choices for chats (null until you've changed one). */
    privacy: () =>
      request<{ last_seen: string; online: string; read_receipts: boolean; add_to_groups: string; requests_from: string }[]>(
        'chat_privacy?select=last_seen,online,read_receipts,add_to_groups,requests_from&limit=1',
      ).then((r) => r?.[0] ?? null),
    block: (person: string, blocked: boolean) => rpc<null>('set_block', { p_user: person, p_blocked: blocked }),
    reportMessage: (message: string, reason: string, details?: string) => rpc<string>('report_message', { p_message: message, p_reason: reason, p_details: details ?? null }),
    reportPerson: (person: string, reason: string, chat?: string | null, details?: string) =>
      rpc<string>('report_person', { p_user: person, p_reason: reason, p_details: details ?? null, p_chat: chat ?? null }),
    reportChat: (chat: string, reason: string, details?: string) => rpc<string>('report_chat', { p_chat: chat, p_reason: reason, p_details: details ?? null }),
  };
}

export type ChatApi = ReturnType<typeof createChatApi>;
