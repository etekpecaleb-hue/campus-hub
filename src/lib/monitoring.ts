// Error monitoring (Sentry), off unless EXPO_PUBLIC_SENTRY_DSN is set (.env.example, docs/staging.md).
// With no DSN nothing is loaded or sent, and production builds leave the SDK out of the bundle: Expo
// writes the empty DSN into the code at build time and Metro drops the `require` below with it.
//
// Only errors are sent. Sentry Logs are switched off below; tracing and replays stay off because they
// have no sample rate. Turning one of them on needs its own scrubbing (logs already have it).
//
// Nothing personal is sent. Every error and breadcrumb goes through `scrubEvent` / `scrubBreadcrumb`
// first. They blank phone numbers, emails, pickup and handover codes, seal numbers, tokens, keys and
// push tokens, cut signed and upload links down to their host, and keep only the user's id. If
// scrubbing fails, the event is dropped rather than sent as it is. Keep logs and error messages free
// of personal details anyway.
import type { Breadcrumb, ErrorEvent, ReactNativeOptions } from '@sentry/react-native';

type Log = Parameters<NonNullable<ReactNativeOptions['beforeSendLog']>>[0];

let started = false;

/** Starts Sentry once, from the root layout. Returns whether monitoring is on. */
export function initMonitoring(): boolean {
  // The DSN check comes first so a build without one can drop this whole block, SDK included.
  if (process.env.EXPO_PUBLIC_SENTRY_DSN && !started) {
    started = true;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when there is a DSN
    const Sentry: typeof import('@sentry/react-native') = require('@sentry/react-native');
    const environment = process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT;
    Sentry.init({
      dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
      // Unset: "development" in dev, "production" in builds. Staging builds set it (docs/staging.md).
      ...(environment ? { environment } : {}),
      sendDefaultPii: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      // Errors only (this SDK turns Logs on unless told otherwise). If Logs are ever wanted, they're scrubbed too.
      enableLogs: false,
      beforeSend: (event) => failClosed(scrubEvent, event),
      beforeBreadcrumb: (breadcrumb) => failClosed(scrubBreadcrumb, breadcrumb),
      beforeSendLog: (log) => failClosed(scrubLog, log),
    });
  }
  return started;
}

function failClosed<T>(scrub: (value: T) => T, value: T): T | null {
  try {
    return scrub(value);
  } catch {
    return null;
  }
}

const FILTERED = '[Filtered]';

// A link that works as a key on its own keeps only its host. Two kinds:
// - signed storage and playback links (?token=, &Signature=, X-Amz-Signature=, ?sig=). The Mux upload
//   link is one of these: a signed Google Storage link.
// - one-time upload links: Cloudflare's upload.videodelivery.net/<uid>, any host named upload(s), ?upload_id=.
// A path on its own (/storage/v1/object/sign/…?token=) is removed whole.
const LINK = /\b([a-z][\w+.-]{0,30}:\/\/)(?:[^\s/?#@"'<>\\`]*@)?([^\s/?#"'<>\\`]*)[^\s"'<>\\`]*|(^|[\s"'(=,])(\/[^\s"'<>\\`]+)/gi;
const SIGNED = /token=|signature=|[?&#;]sig=/i;
const UPLOAD_HOST = /(?:^|[.-])uploads?(?:[.-]|$)/i;
const UPLOAD_ID = /[?&#;]upload_?id=/i;

function scrubLinks(text: string): string {
  return text.replace(LINK, (link: string, scheme?: string, host?: string, lead?: string, path?: string) => {
    if (path !== undefined) return SIGNED.test(path) ? `${lead}[signed link]` : link;
    if (SIGNED.test(link)) return `${scheme}${host}/[signed link]`;
    if (UPLOAD_HOST.test(host ?? '') || UPLOAD_ID.test(link)) return `${scheme}${host}/[upload link]`;
    return link;
  });
}

/** What `scrubText` blanks in any text that leaves the phone: messages, URLs, breadcrumbs. */
const TEXT_RULES: [RegExp, string][] = [
  // Expo push tokens, which can send this phone notifications: ExponentPushToken[…], or %5B…%5D in a link.
  [/\bExpo(?:nent)?PushToken(?:\[|%5B)[^\]\s%]*(?:\]|%5D)?/gi, '[push token]'],
  // Tokens and keys: JWTs (Supabase sessions), bearer and basic auth, Paystack and Supabase keys, webhook secrets.
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]'],
  [/\b(Bearer|Basic)\s+[\w~+/.=-]+/gi, `$1 [token]`],
  [/\b(?:sk|pk)_(?:test|live)_\w+/g, '[key]'],
  [/\b(?:sb_secret_|sb_publishable_|whsec_)[\w+/=-]+/g, '[key]'],
  // Values in links whose name says they're private: ?code=, #access_token=, &phone=eq.234…, ?email=
  [/([?&#;][\w.-]*?(?:token|code|otp|pin|secret|password|key|phone|email|seal|signature)[\w.-]*=)[^&#;\s"'<>]*/gi, `$1${FILTERED}`],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, '[email]'],
  // Seal numbers as printed on the bag (KTR-418).
  [/\b[A-Z]{3}-\d{3}\b/g, '[seal]'],
  // A number named as a code: "code 4829", "pickup: 1173", "OTP 246810", "seal no. 0042".
  [/\b(code|otp|pin|passcode|handover|pickup|seal|token)\b([^\w\n]{0,4}(?:no\.?|number|#)?[^\w\n]{0,3})(?=[\w-]*\d)(?=[\w-]{4})[\w-]+/gi, `$1$2${FILTERED}`],
  // Long runs of mixed letters and digits: refresh tokens, API keys.
  [/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{40,}\b/gi, '[token]'],
  // IP addresses.
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]'],
  // Phone, bank account, card, BVN and NIN numbers: 10 to 19 digits, with or without spaces, dashes or
  // brackets (not dots, so version numbers like Chrome/146.0.7680.153 survive). No lookbehind: Safari
  // before 16.4 can't parse one, and this file is in every web bundle.
  [/(^|[^\w+-])\+?\(?\d(?:[\s()-]{0,2}\d){9,18}(?![\w-])/g, '$1[number]'],
];

// Long text is cut before scrubbing: some rules backtrack badly on long unbroken runs (a 50,000-character
// hex string took 3 s), and Sentry trims long values anyway.
const MAX_TEXT = 2000;

export function scrubText(text: string): string {
  const short = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
  return TEXT_RULES.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), scrubLinks(short));
}

// A field is private when a word of its name says so (camelCase, snake_case and kebab-case all split).
const SECRET_WORDS = new Set([
  'apikey', 'auth', 'authorization', 'bvn', 'cookie', 'credential', 'credentials', 'cvv', 'email', 'handover', 'jwt',
  'msisdn', 'nin', 'otp', 'passcode', 'passwd', 'password', 'phone', 'pin', 'seal', 'secret', 'session', 'signature', 'token',
]);
const SECRET_PAIRS = [
  ['api', 'key'], ['private', 'key'], ['access', 'code'], ['account', 'number'], ['card', 'number'],
  ['pickup', 'code'], ['meet', 'code'], ['runner', 'code'], ['service', 'role'],
  // Signed and upload links, and the upload id (Cloudflare's upload link ends in it).
  ['signed', 'url'], ['signed', 'link'], ['upload', 'url'], ['upload', 'link'], ['upload', 'id'],
];
// "code" alone is private only when it holds a code (4–8 digits or a seal), and never in these names.
const NOT_A_SECRET_CODE = new Set(['status', 'error', 'err', 'http', 'response', 'exit', 'country', 'currency', 'bank', 'transfer', 'recipient', 'reason', 'event', 'char', 'key']);
const CODE_VALUE = /^(?:\d{4,8}|[A-Z]{3}-\d{3})$/;

function isSecretField(key: string, value: unknown): boolean {
  if (value === null || value === undefined || typeof value === 'boolean') return false;
  const words = key.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
  if (words.some((word) => SECRET_WORDS.has(word))) return true;
  if (SECRET_PAIRS.some(([a, b]) => words.includes(a) && words.includes(b))) return true;
  if (words.includes('code') && !words.some((word) => NOT_A_SECRET_CODE.has(word))) {
    return (typeof value === 'string' || typeof value === 'number') && CODE_VALUE.test(String(value).trim());
  }
  return false;
}

const MAX_DEPTH = 6;

/** Copies `value`, blanking private fields and scrubbing every string in it. */
export function scrubValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH || seen.has(value)) return FILTERED;
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = isSecretField(key, item) ? FILTERED : scrubValue(item, depth + 1, seen);
  }
  return out;
}

export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const out = { ...breadcrumb };
  if (out.message) out.message = scrubText(out.message);
  if (out.data) {
    // Console breadcrumbs keep the logged values in `arguments` too; the scrubbed message is enough.
    const { arguments: _logged, ...data } = out.data;
    out.data = scrubValue(data) as Breadcrumb['data'];
  }
  return out;
}

/** Sentry Logs (off, see `initMonitoring`): the message and attributes are scrubbed like a breadcrumb's. */
export function scrubLog(log: Log): Log {
  const out: Log = { ...log, message: scrubText(String(log.message)) };
  if (log.attributes) out.attributes = scrubValue(log.attributes) as Log['attributes'];
  return out;
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.message) event.message = scrubText(event.message);
  if (event.logentry) event.logentry = scrubValue(event.logentry) as ErrorEvent['logentry'];
  if (event.transaction) event.transaction = scrubText(event.transaction);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = scrubText(exception.value);
  }
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  if (event.request) {
    const { cookies: _cookies, ...request } = event.request;
    event.request = scrubValue(request) as ErrorEvent['request'];
  }
  if (event.extra) event.extra = scrubValue(event.extra) as ErrorEvent['extra'];
  if (event.tags) event.tags = scrubValue(event.tags) as ErrorEvent['tags'];
  if (event.contexts) {
    // `trace` holds ids Sentry needs as they are; the rest (device, app, os…) is scrubbed like anything else.
    const { trace, ...contexts } = event.contexts;
    event.contexts = { ...(scrubValue(contexts) as ErrorEvent['contexts']), ...(trace ? { trace } : {}) };
  }
  if (event.user) {
    if (event.user.id === undefined) delete event.user;
    else event.user = { id: event.user.id };
  }
  return event;
}
