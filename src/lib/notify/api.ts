/**
 * Notifications over plain HTTP (PostgREST), as the signed-in account of one portal: the inbox,
 * marking read, alert settings, and this phone's push registration.
 *
 * No supabase-js here. lib/backend registers how to get each portal's access token with
 * `setNotifyAuth` (live mode only), the way payments do with `setPaymentsAuth`, so screens never
 * touch the Supabase client. Relative imports only: the unit tests run this file in plain Node.
 */
import { backend } from '../backend/config';
import type { Portal } from '../backend/portals';

export type NotifyTokenGetter = (portal: Portal) => Promise<string | null | undefined> | string | null | undefined;

let getToken: NotifyTokenGetter | null = null;

/** Tell notifications how to get a portal's access token. Registered once by lib/backend in live mode. */
export function setNotifyAuth(getter: NotifyTokenGetter | null) {
  getToken = getter;
}

export class NotifyError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 0) {
    super(code);
    this.name = 'NotifyError';
    this.code = code;
    this.status = status;
  }
}

/** One inbox row as the app reads it (row-level security: only your own). */
export type InboxRow = {
  id: string;
  kind: string;
  icon: string | null;
  title: string;
  body: string | null;
  href: string | null;
  photo_url: string | null;
  read_at: string | null;
  created_at: string;
};

/** Alert settings in live mode. Account and security alerts are always on. `social`: the feed's likes, comments, follows and mentions; `calls`: ringing and missed calls. */
export type LivePrefs = { orders: boolean; announcements: boolean; chats: boolean; events: boolean; social: boolean; calls: boolean; quietHours: boolean };
export type LivePrefKey = keyof LivePrefs;

/** What the database starts everyone with (notification_prefs' column defaults). */
export const DEFAULT_PREFS: LivePrefs = { orders: true, announcements: true, chats: true, events: true, social: true, calls: true, quietHours: false };

const INBOX_COLUMNS = 'id,kind,icon,title,body,href,photo_url,read_at,created_at';

type ApiConfig = {
  url: string;
  anonKey: string;
  fetch: typeof fetch;
  token: NotifyTokenGetter;
};

export function createNotifyApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');

  async function call<T>(path: string, portal: Portal | null, body?: unknown): Promise<T> {
    if (!base || !cfg.anonKey) throw new NotifyError('not_configured');
    const headers: Record<string, string> = { apikey: cfg.anonKey, Accept: 'application/json' };
    if (portal) {
      const token = await cfg.token(portal);
      if (!token) throw new NotifyError('sign_in_required', 401);
      headers.Authorization = `Bearer ${token}`;
    } else if (!cfg.anonKey.startsWith('sb_')) {
      // Legacy anon keys are JWTs and go in both headers; new publishable keys (sb_…) only in apikey.
      headers.Authorization = `Bearer ${cfg.anonKey}`;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await cfg.fetch(`${base}${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new NotifyError('offline');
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
      throw new NotifyError(/^[a-z_]+$/.test(message) ? message : `failed_${res.status}`, res.status);
    }
    return data as T;
  }

  return {
    /** The newest notifications for this portal's account. */
    inbox: (portal: Portal, limit = 60) =>
      call<InboxRow[]>(`/rest/v1/notifications?select=${INBOX_COLUMNS}&portal=eq.${encodeURIComponent(portal)}&order=created_at.desc&limit=${limit}`, portal).then((rows) => rows ?? []),

    /** Marks these notifications read (all unread ones in the portal when `ids` is null), on the server's clock. */
    markRead: (portal: Portal, ids: string[] | null) => call<number>('/rest/v1/rpc/mark_notifications_read', portal, { p_ids: ids, p_portal: portal }),

    async prefs(portal: Portal): Promise<LivePrefs> {
      const rows = await call<{ orders: boolean; announcements: boolean; chats: boolean; events: boolean; social?: boolean; calls?: boolean; quiet_hours: boolean }[]>(
        '/rest/v1/notification_prefs?select=orders,announcements,chats,events,social,calls,quiet_hours&limit=1',
        portal,
      );
      const r = rows?.[0];
      return r
        ? { orders: r.orders, announcements: r.announcements, chats: r.chats, events: r.events, social: r.social ?? true, calls: r.calls ?? true, quietHours: r.quiet_hours }
        : { ...DEFAULT_PREFS };
    },

    /** Changes one or more settings; the others stay as they are. (The feed's and calls' switches have their own functions.) */
    async savePrefs(portal: Portal, patch: Partial<LivePrefs>) {
      const { social, calls, ...rest } = patch;
      if (social !== undefined) await call<unknown>('/rest/v1/rpc/set_social_alerts', portal, { p_on: social });
      if (calls !== undefined) await call<unknown>('/rest/v1/rpc/set_call_alerts', portal, { p_on: calls });
      if ((social !== undefined || calls !== undefined) && Object.keys(rest).length === 0) return null;
      return call<unknown>('/rest/v1/rpc/set_notification_prefs', portal, {
        p_orders: rest.orders ?? null,
        p_announcements: rest.announcements ?? null,
        p_chats: rest.chats ?? null,
        p_events: rest.events ?? null,
        p_quiet_hours: rest.quietHours ?? null,
      });
    },

    /** This phone gets the portal's pushes for the signed-in account. */
    registerDevice: (portal: Portal, platform: 'ios' | 'android', token: string, appVersion?: string | null) =>
      call<string>('/rest/v1/rpc/register_push_device', portal, { p_portal: portal, p_platform: platform, p_token: token, p_app_version: appVersion ?? null }),

    /** This phone stops getting the portal's pushes. Needs no sign-in, so it works as the sign-in ends. */
    forgetDevice: (portal: Portal, token: string) => call<null>('/rest/v1/rpc/forget_push_device', null, { p_token: token, p_portal: portal }),
  };
}

export type NotifyApi = ReturnType<typeof createNotifyApi>;

/** The app's instance: this build's Supabase project, and the tokens lib/backend hands out. */
export const notifyApi: NotifyApi = createNotifyApi({
  url: backend.url,
  anonKey: backend.anonKey,
  fetch: (input, init) => fetch(input, init),
  token: (portal) => (getToken ? getToken(portal) : null),
});
