// Calls at the WebRTC provider: LiveKit (LiveKit Cloud or a self-hosted server).
//
// The app never sees the API secret. call-token signs a short-lived access token for one room
// (`call-<call id>`) after the database says the caller may be in it (call_token_grant), and makes
// sure the room exists with the call's size and empty timeout (RoomService.CreateRoom). call-webhook
// checks LiveKit's signed events and hands joined, left and finished to the database
// (call_room_event). Rooms are never recorded: tokens grant no recording, and nothing here starts
// an egress.
//
// Tokens: a JWT signed HS256 with the API secret; `iss` the API key, `sub` the identity (our user
// id, never a name or phone number: LiveKit logs identities and room names), `video` the grant.
// LiveKit grants publishing and subscribing when they're left out, so every permission is spelled
// out. Webhooks: the Authorization header is a bare JWT signed the same way, whose `sha256` claim is
// the base64 SHA-256 of the exact body.
//
// Web Crypto and fetch only, so this runs the same in Deno (edge functions) and Node (tests).

const enc = new TextEncoder();
const dec = new TextDecoder();

export type CallsConfig = {
  /** wss://<project>.livekit.cloud (what the app connects to). */
  url: string;
  apiKey: string;
  apiSecret: string;
  /** What's missing (empty when calls can run). */
  missing: string[];
  /** Access token lifetime in seconds. It only matters when joining; short limits a leaked token. */
  tokenTtl: number;
  /** Web origins that may ask for tokens from a browser (CORS); empty allows any. */
  allowedOrigins: string[];
};

const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export function callsConfig(env: (name: string) => string | undefined): CallsConfig {
  const get = (name: string) => (env(name) ?? '').trim();
  const needed: Record<string, string> = { LIVEKIT_URL: get('LIVEKIT_URL'), LIVEKIT_API_KEY: get('LIVEKIT_API_KEY'), LIVEKIT_API_SECRET: get('LIVEKIT_API_SECRET') };
  const missing = Object.entries(needed).filter(([, v]) => !v).map(([k]) => k);
  if (needed.LIVEKIT_URL && !/^wss?:\/\//.test(needed.LIVEKIT_URL)) missing.push('LIVEKIT_URL (wss://…)');
  const ttl = Number(get('CALLS_TOKEN_TTL_SECONDS'));
  return {
    url: needed.LIVEKIT_URL.replace(/\/+$/, ''),
    apiKey: needed.LIVEKIT_API_KEY,
    apiSecret: needed.LIVEKIT_API_SECRET,
    missing,
    tokenTtl: Number.isFinite(ttl) && ttl >= 60 && ttl <= 3600 ? Math.round(ttl) : 600,
    allowedOrigins: list(env('CALLS_ALLOWED_ORIGINS')),
  };
}

// ── JWT (HS256) ──────────────────────────────────────────────────────────────────────────────

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string, use: 'sign' | 'verify') {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
}

export async function signJwt(payload: Record<string, unknown>, secret: string): Promise<string> {
  const head = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), enc.encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/** The claims of an HS256 JWT signed with `secret` that is valid at `nowSeconds`, or null. */
export async function verifyJwt(token: string, secret: string, nowSeconds: number): Promise<Record<string, unknown> | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || !secret) return null;
  const [head, body, sig] = parts;
  const header = fromB64url(head);
  const claims = fromB64url(body);
  const signature = fromB64url(sig);
  if (!header || !claims || !signature) return null;
  try {
    if ((JSON.parse(dec.decode(header)) as { alg?: string }).alg !== 'HS256') return null;
  } catch {
    return null;
  }
  const good = await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), signature, enc.encode(`${head}.${body}`));
  if (!good) return null;
  let c: Record<string, unknown>;
  try {
    const parsed = JSON.parse(dec.decode(claims));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    c = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const leeway = 30;
  if (typeof c.exp === 'number' && nowSeconds > c.exp + leeway) return null;
  if (typeof c.nbf === 'number' && nowSeconds + leeway < c.nbf) return null;
  return c;
}

// ── Access tokens and rooms ──────────────────────────────────────────────────────────────────

export type CallKind = 'voice' | 'video';

/**
 * A token to join one room. Voice calls may publish the microphone only; video calls the camera
 * and microphone. Never screen sharing, recording or room admin.
 */
export async function accessToken(
  cfg: Pick<CallsConfig, 'apiKey' | 'apiSecret' | 'tokenTtl'>,
  input: { room: string; identity: string; name: string; kind: CallKind; nowSeconds: number },
): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = input.nowSeconds + cfg.tokenTtl;
  const token = await signJwt(
    {
      iss: cfg.apiKey,
      sub: input.identity,
      nbf: input.nowSeconds - 10,
      exp: expiresAt,
      name: input.name,
      video: {
        room: input.room,
        roomJoin: true,
        roomCreate: false,
        roomList: false,
        roomAdmin: false,
        roomRecord: false,
        ingressAdmin: false,
        canPublish: true,
        canPublishData: false,
        canSubscribe: true,
        canUpdateOwnMetadata: false,
        canPublishSources: input.kind === 'video' ? ['camera', 'microphone'] : ['microphone'],
        hidden: false,
      },
    },
    cfg.apiSecret,
  );
  return { token, expiresAt };
}

/** The provider refused or didn't answer. `status` is the provider's (0: no answer). */
export class CallProviderError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'CallProviderError';
    this.status = status;
  }
}

/** The HTTP base of a wss:// project URL (RoomService lives there). */
export const httpBase = (url: string) => url.replace(/^ws(s?):\/\//, 'http$1://');

/**
 * Makes sure the call's room exists with its size and empty timeout. CreateRoom returns the room
 * if it's already there, so asking twice is fine.
 */
export async function ensureRoom(
  cfg: Pick<CallsConfig, 'url' | 'apiKey' | 'apiSecret'>,
  doFetch: typeof fetch,
  room: { name: string; maxParticipants: number; emptyTimeout: number },
  nowSeconds: number,
): Promise<void> {
  const admin = await signJwt({ iss: cfg.apiKey, sub: 'campus-hub-calls', nbf: nowSeconds - 10, exp: nowSeconds + 60, video: { roomCreate: true } }, cfg.apiSecret);
  let res: Response;
  try {
    res = await doFetch(`${httpBase(cfg.url)}/twirp/livekit.RoomService/CreateRoom`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: room.name, empty_timeout: room.emptyTimeout, departure_timeout: 20, max_participants: room.maxParticipants }),
    });
  } catch (e) {
    throw new CallProviderError(e instanceof Error ? e.message : 'no answer', 0);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let message = `CreateRoom answered ${res.status}`;
    try {
      const body = JSON.parse(text) as { msg?: string };
      if (body.msg) message = body.msg;
    } catch {
      // not JSON
    }
    throw new CallProviderError(message, res.status);
  }
}

// ── Webhooks ─────────────────────────────────────────────────────────────────────────────────

async function sha256Base64(raw: Uint8Array): Promise<string> {
  const copy = new Uint8Array(raw.length);
  copy.set(raw);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
  let s = '';
  for (const b of digest) s += String.fromCharCode(b);
  return btoa(s);
}

/** Is this LiveKit's event? The Authorization JWT is ours (iss = API key) and hashes this exact body. */
export async function verifyWebhook(raw: Uint8Array, authorization: string | null, cfg: Pick<CallsConfig, 'apiKey' | 'apiSecret'>, nowSeconds: number): Promise<boolean> {
  const token = (authorization ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token || !cfg.apiKey) return false;
  const claims = await verifyJwt(token, cfg.apiSecret, nowSeconds);
  if (!claims || claims.iss !== cfg.apiKey || typeof claims.sha256 !== 'string') return false;
  const want = await sha256Base64(raw);
  const got = claims.sha256;
  if (want.length !== got.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

export type RoomEvent = { id: string | null; event: 'participant_joined' | 'participant_left' | 'room_finished'; room: string; identity: string | null; at: string };

/**
 * What an event means for a call, or null for events the calls don't use (room_started,
 * track_published, egress…). A connection that dropped before it was set up counts as leaving.
 * Times: the event's createdAt (Unix seconds, sent as a string).
 */
export function roomEvent(body: unknown, nowSeconds: number): RoomEvent | null {
  if (!body || typeof body !== 'object') return null;
  const e = body as { id?: unknown; event?: unknown; createdAt?: unknown; room?: { name?: unknown }; participant?: { identity?: unknown } };
  const kind = e.event === 'participant_connection_aborted' ? 'participant_left' : e.event;
  if (kind !== 'participant_joined' && kind !== 'participant_left' && kind !== 'room_finished') return null;
  const room = typeof e.room?.name === 'string' ? e.room.name : '';
  if (!room.startsWith('call-')) return null;
  const created = Number(e.createdAt);
  const seconds = Number.isFinite(created) && created > 0 ? Math.min(created, nowSeconds) : nowSeconds;
  return {
    id: typeof e.id === 'string' ? e.id : null,
    event: kind,
    room,
    identity: typeof e.participant?.identity === 'string' ? e.participant.identity : null,
    at: new Date(seconds * 1000).toISOString(),
  };
}
