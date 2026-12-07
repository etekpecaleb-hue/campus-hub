/**
 * What a push and a fallback SMS say. Pure functions (no Deno, no network), so the Node tests in
 * payload.test.ts run them as they are.
 *
 * THE RULE: pushes and texts show on lock screens, so they never carry a pickup/handover code, a
 * seal number or a ticket code. The database already removes the codes of the order or ticket a
 * notification is about (prepare_notification in migration 20261206300001); redact() here is the
 * second guard, by pattern, for anything that got in some other way. Every builder runs it, and
 * payload.test.ts fails if any `build*` export lets a code through.
 */

/** `social`: likes, comments, follows and mentions from the feed (batched by the database, never urgent). */
export type Category = 'orders' | 'announcements' | 'chats' | 'events' | 'account' | 'social' | 'calls';
export type Priority = 'normal' | 'urgent' | 'critical';
export type Device = { id: string; token: string; platform: 'ios' | 'android' };

/** One row of claim_notifications(). */
export type Claimed = {
  id: number;
  user_id: string;
  portal: string;
  category: Category;
  priority: Priority;
  title: string;
  body: string | null;
  href: string | null;
  notification_id: string | null;
  attempts: number;
  /** ISO timestamp: the push is pointless after this (claim_notifications skips it). */
  expires_at: string;
  quiet_hours: boolean;
  time_zone: string;
  /** Unread notifications in this portal: the app icon's badge. */
  unread: number;
  /** Phones that don't have this push yet. */
  devices: Device[];
  /** Phones that already have it (an earlier, partly failed attempt). */
  sent_before: number;
  /** Set only for a critical order step, for the SMS fallback. Never logged. */
  sms_phone: string | null;
};

/** Android notification channels the app creates (src/lib/notify/push.native.ts). */
export type ChannelId = 'orders' | 'chats' | 'campus' | 'quiet' | 'calls';

/** One message for the Expo Push API (https://docs.expo.dev/push-notifications/sending-notifications/). */
export type PushMessage = {
  to: string;
  title: string;
  body?: string;
  data: { href: string | null; notificationId: string | null; portal: string; category: Category };
  ttl: number;
  priority: 'default' | 'high';
  sound?: 'default';
  badge: number;
  channelId: ChannelId;
  /** Same notification sent twice (a retry after a crash) replaces itself instead of stacking. */
  collapseId: string;
  tag: string;
  threadId: string;
  interruptionLevel: 'active' | 'passive';
};

const MASK = '••••';
export const TITLE_MAX = 120;
export const BODY_MAX = 240;
export const SMS_MAX = 160;
/** Expo keeps an undelivered push for at most 28 days. */
const TTL_MAX = 28 * 24 * 3600;

// ── The code guard ─────────────────────────────────────────────────────────────────────────────

/** The app's seal numbers (KXR-482), whatever dash they were typed with. */
const SEAL = /(?<![\p{L}\p{N}])\p{L}{3}[-‐‑‒–—]\d{3}(?![\p{L}\p{N}])/gu;
/** Ticket codes and other long hex secrets (letters and digits mixed). */
const LONG_HEX = /(?<![\p{L}\p{N}])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12,}(?![\p{L}\p{N}])/giu;
/** Words that put a code close by: "pickup code 4821", "4821 is your PIN", "seal SEAL-7070". */
const KEYWORD = /(?<!\p{L})(?:codes?|pins?|otps?|passcodes?|passwords?|handover|pick-?ups?|seals?|collection)(?!\p{L})/giu;
const TOKEN = /[\p{L}\p{N}](?:[\p{L}\p{N}‐‑‒–—-]*[\p{L}\p{N}])?/gu;
const BEFORE = 32;
const AFTER = 48;

function looksLikeCode(token: string): boolean {
  if (/^CH[-‐‑‒–—]\d+$/i.test(token)) return false; // order numbers are fine to show
  const digits = token.replace(/\D/g, '').length;
  if (/^\d+$/.test(token)) return digits >= 4 && digits <= 8;
  return digits >= 3 && token.length >= 5;
}

/**
 * Hides anything that looks like a pickup/handover code, seal number or ticket code. Errs on the
 * side of hiding: the inbox keeps the full text, the lock screen doesn't need it.
 */
export function redact(text: string, mask = MASK): string {
  let out = text.replace(SEAL, mask).replace(LONG_HEX, mask);
  const windows: [number, number][] = [];
  for (const m of out.matchAll(KEYWORD)) {
    const at = m.index ?? 0;
    windows.push([at - BEFORE, at + m[0].length + AFTER]);
  }
  if (windows.length) {
    out = out.replace(TOKEN, (token: string, at: number) =>
      looksLikeCode(token) && windows.some(([a, b]) => at + token.length > a && at < b) ? mask : token,
    );
  }
  return out;
}

/** Internal links only, and without anything secret-looking in them (the push's data isn't shown, but it travels). */
export function safeHref(href: string | null | undefined): string | null {
  if (!href || href.length > 200 || !href.startsWith('/') || href.startsWith('//')) return null;
  if (!/^\/[\w\-.~/%]*(\?[\w\-.~%=&]*)?$/.test(href)) return null;
  const [path, query = ''] = href.split('?');
  if (path.split('/').some((seg) => /^\p{L}{3}-\d{3}$/u.test(seg) || /^\d{4,8}$/.test(seg))) return null;
  const kept = query.split('&').filter((kv) => kv && !/^(code|pin|otp|seal|secret|token|key|pass)/i.test(kv));
  return kept.length ? `${path}?${kept.join('&')}` : path;
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

function clip(text: string, max: number): string {
  const t = oneLine(text);
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/** Title and body are checked together: "Pickup code" over "4821 · show it at the counter" is one message. */
export function redactPair(title: string, body: string | null, mask = MASK): [string, string] {
  const t = oneLine(title);
  const b = oneLine(body ?? '');
  if (!b) return [redact(t, mask), ''];
  const joined = redact(`${t}\n${b}`, mask);
  const cut = joined.indexOf('\n');
  return [joined.slice(0, cut), joined.slice(cut + 1)];
}

// ── Quiet hours ────────────────────────────────────────────────────────────────────────────────

/** The hour (0–23) on the campus clock. */
export function localHour(nowMs: number, timeZone: string): number {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(nowMs)) % 24;
  } catch {
    return (new Date(nowMs).getUTCHours() + 1) % 24; // Africa/Lagos, if the zone is unknown
  }
}

/** Quiet hours (11 pm – 6 am, if the person turned them on) hush normal pushes; urgent and critical still ring. */
export function isQuiet(row: Pick<Claimed, 'quiet_hours' | 'priority' | 'time_zone'>, nowMs: number): boolean {
  if (!row.quiet_hours || row.priority !== 'normal') return false;
  const h = localHour(nowMs, row.time_zone);
  return h >= 23 || h < 6;
}

// ── Builders (every one runs redact; payload.test.ts checks them all) ──────────────────────────

/** The push for one phone. */
export function buildPush(row: Claimed, device: Device, nowMs: number): PushMessage {
  const quiet = isQuiet(row, nowMs);
  const [title, fullBody] = redactPair(row.title, row.body);
  const body = fullBody ? clip(fullBody, BODY_MAX) : '';
  const ttl = Math.floor((Date.parse(row.expires_at) - nowMs) / 1000);
  return {
    to: device.token,
    title: clip(title, TITLE_MAX),
    ...(body ? { body } : {}),
    data: { href: safeHref(row.href), notificationId: row.notification_id, portal: row.portal, category: row.category },
    ttl: Math.max(60, Math.min(TTL_MAX, Number.isFinite(ttl) ? ttl : 3600)),
    priority: !quiet && (row.priority !== 'normal' || row.category === 'orders' || row.category === 'chats' || row.category === 'calls') ? 'high' : 'default',
    ...(quiet ? {} : { sound: 'default' as const }),
    badge: Math.max(0, row.unread | 0),
    // Calls ring on their own channel (missed-call alerts too: they're normal priority, so quiet hours hush them).
    channelId: quiet ? 'quiet' : row.category === 'orders' ? 'orders' : row.category === 'chats' ? 'chats' : row.category === 'calls' ? 'calls' : 'campus',
    collapseId: `n${row.id}`,
    tag: `n${row.id}`,
    threadId: row.category,
    interruptionLevel: quiet ? 'passive' : 'active',
  };
}

/** Plain GSM-7 text, so an SMS stays one part (160 characters) and arrives readable. */
export function toGsm(text: string): string {
  return text
    .replace(/[‘’‚‛′ʼ`]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/[•·]/g, '*')
    .replace(/…/g, '...')
    .replace(/→/g, '->')
    .replace(/₦/g, 'N')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e\n]|[[\]{}\\^~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The fallback text for a critical order step when the person has no phone registered for pushes. */
export function buildSms(row: Pick<Claimed, 'title' | 'body'>): string {
  // GSM first: a seal typed with an en dash only becomes "KXR-482" here, and redact must see that.
  const text = redact(toGsm(row.body ? `${row.title}: ${row.body}` : row.title), '****');
  const message = `Campus Hub: ${text}`;
  return message.length <= SMS_MAX ? message : `${message.slice(0, SMS_MAX - 3).trimEnd()}...`;
}
