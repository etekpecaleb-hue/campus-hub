// Trends videos at a video provider: Mux or Cloudflare Stream, chosen with VIDEO_PROVIDER.
//
// The app never sees a provider key. video-upload-url asks the provider for a one-time direct-upload
// address (the phone sends the file straight there) and answers status checks; video-webhook hears
// from the provider when a video is ready. Both end in `refresh`, which publishes the clip once
// the provider has made its two MP4s: a light one for Data Saver and a sharper one (expo-video
// plays MP4 on phones and in every browser; HLS would need a player library on the web).
//
// Web Crypto and fetch only, so this runs the same in Deno (edge functions) and Node (tests).

import type { Rpc } from './db.ts';
import { timingSafeEqual } from './signature.ts';

export type ProviderName = 'mux' | 'cloudflare';

export type VideoConfig = {
  provider: ProviderName | null;
  /** What's missing for the chosen provider (empty when it's ready to use). */
  missing: string[];
  /** Longest clip accepted, in seconds (the app records up to 30). */
  maxSeconds: number;
  /** Web origins that may upload from a browser (CORS); empty allows any. */
  allowedOrigins: string[];
  mux: { tokenId: string; tokenSecret: string; webhookSecrets: string[] };
  cloudflare: { accountId: string; token: string; customerCode: string; webhookSecret: string };
};

const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export function videoConfig(env: (name: string) => string | undefined): VideoConfig {
  const get = (name: string) => (env(name) ?? '').trim();
  const name = get('VIDEO_PROVIDER').toLowerCase();
  const provider = name === 'mux' || name === 'cloudflare' ? name : null;
  const mux = { tokenId: get('MUX_TOKEN_ID'), tokenSecret: get('MUX_TOKEN_SECRET'), webhookSecrets: list(env('MUX_WEBHOOK_SECRET')) };
  const cloudflare = {
    accountId: get('CLOUDFLARE_ACCOUNT_ID'),
    token: get('CLOUDFLARE_STREAM_TOKEN'),
    customerCode: get('CLOUDFLARE_STREAM_CUSTOMER_CODE'),
    webhookSecret: get('CLOUDFLARE_STREAM_WEBHOOK_SECRET'),
  };
  const needed: Record<ProviderName, Record<string, string>> = {
    mux: { MUX_TOKEN_ID: mux.tokenId, MUX_TOKEN_SECRET: mux.tokenSecret },
    cloudflare: { CLOUDFLARE_ACCOUNT_ID: cloudflare.accountId, CLOUDFLARE_STREAM_TOKEN: cloudflare.token, CLOUDFLARE_STREAM_CUSTOMER_CODE: cloudflare.customerCode },
  };
  const missing = provider ? Object.entries(needed[provider]).filter(([, v]) => !v).map(([k]) => k) : ['VIDEO_PROVIDER'];
  const seconds = Number(get('VIDEO_MAX_SECONDS'));
  return {
    provider,
    missing,
    maxSeconds: Number.isFinite(seconds) && seconds >= 5 && seconds <= 600 ? Math.round(seconds) : 60,
    allowedOrigins: list(env('VIDEO_ALLOWED_ORIGINS')),
    mux,
    cloudflare,
  };
}

// ── The provider, as the functions see it ─────────────────────────────────────────────────────
export type Playback = { low: string; high: string; poster: string };

export type ProviderState =
  | { state: 'waiting' }
  | { state: 'processing'; assetId?: string }
  | { state: 'ready'; assetId: string; playback: Playback }
  | { state: 'errored'; assetId?: string; error: string };

export type DirectUpload = { uploadId: string; url: string; method: 'PUT' | 'POST'; field?: string };

export interface VideoApi {
  readonly name: ProviderName;
  /** A one-time address the phone uploads to. `rowId` comes back in the provider's events. */
  createUpload(input: { rowId: string; creator: string; origin: string | null }): Promise<DirectUpload>;
  /** Where an upload has got to, from the provider's own records. */
  check(upload: { uploadId: string; assetId: string | null }): Promise<ProviderState>;
  verifyWebhook(raw: Uint8Array, headers: Headers, nowSeconds: number): Promise<boolean>;
  /** What an event is about: our upload id when the provider echoes it, and its own id. */
  webhookTarget(event: unknown): { rowId?: string; ref?: string } | null;
}

/** The provider refused or didn't answer. `status` is the provider's (0: no answer). */
export class VideoProviderError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'VideoProviderError';
    this.status = status;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

async function send(doFetch: typeof fetch, url: string, init: RequestInit): Promise<Json> {
  let res: Response;
  try {
    res = await doFetch(url, init);
  } catch (e) {
    throw new VideoProviderError(e instanceof Error ? e.message : 'no answer', 0);
  }
  const text = await res.text();
  let body: Json = {};
  try {
    body = obj(text ? JSON.parse(text) : {});
  } catch {
    // not JSON
  }
  if (!res.ok) throw new VideoProviderError(`answered ${res.status}`, res.status);
  return body;
}

// ── Webhook signatures: HMAC-SHA256 of `<time>.<raw body>`, hex ───────────────────────────────
const enc = new TextEncoder();
export const WEBHOOK_TOLERANCE_SECONDS = 300;

export async function hmacSha256Hex(key: string, data: Uint8Array): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = new Uint8Array(data.length);
  signed.set(data);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', k, signed)), (b) => b.toString(16).padStart(2, '0')).join('');
}

function withTime(t: string, raw: Uint8Array): Uint8Array {
  const head = enc.encode(`${t}.`);
  const out = new Uint8Array(head.length + raw.length);
  out.set(head, 0);
  out.set(raw, head.length);
  return out;
}

/** `t=…,v1=…` (Mux) or `time=…,sig1=…` (Cloudflare): true when a signature matches one of `secrets` in time. */
export async function verifyTimedSignature(
  raw: Uint8Array,
  header: string | null,
  secrets: string[],
  keys: { time: string; sig: string },
  nowSeconds: number,
): Promise<boolean> {
  if (!header || secrets.length === 0) return false;
  let t: string | null = null;
  const sigs: string[] = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === keys.time) t = /^[0-9]+$/.test(value) ? value : null;
    else if (key === keys.sig && /^[0-9a-f]{64}$/i.test(value)) sigs.push(value.toLowerCase());
  }
  if (t === null || sigs.length === 0 || Math.abs(nowSeconds - Number(t)) > WEBHOOK_TOLERANCE_SECONDS) return false;
  for (const secret of secrets) {
    const expected = await hmacSha256Hex(secret, withTime(t, raw));
    if (sigs.some((s) => timingSafeEqual(expected, s))) return true;
  }
  return false;
}

/** Signs as the providers do (tests and local webhook checks). */
export async function signTimed(raw: Uint8Array, secret: string, t: number, keys: { time: string; sig: string }) {
  return `${keys.time}=${t},${keys.sig}=${await hmacSha256Hex(secret, withTime(String(t), raw))}`;
}

// ── Mux ───────────────────────────────────────────────────────────────────────────────────────
/** The two MP4s asked for: 360p for Data Saver (about 1 MB for 15 s), 720p for everyone else. */
export const MUX_RENDITIONS = { low: '360p', high: '720p' } as const;
const MUX_KEYS = { time: 't', sig: 'v1' };

type MuxFile = { name?: string; resolution?: string; status?: string };

export function muxApi(cfg: VideoConfig['mux'], opts: { fetch: typeof fetch; maxSeconds: number }): VideoApi {
  const base = 'https://api.mux.com/video/v1';
  const headers = { Authorization: `Basic ${btoa(`${cfg.tokenId}:${cfg.tokenSecret}`)}`, 'Content-Type': 'application/json' };
  const api = async (path: string, init: RequestInit = {}) => obj((await send(opts.fetch, `${base}${path}`, { ...init, headers })).data);

  const fileFor = (files: MuxFile[], resolution: string) => files.find((f) => (f.resolution ?? f.name?.replace(/\.mp4$/, '')) === resolution);

  return {
    name: 'mux',

    async createUpload({ rowId, origin }) {
      const data = await api('/uploads', {
        method: 'POST',
        body: JSON.stringify({
          cors_origin: origin ?? '*',
          timeout: 3600,
          new_asset_settings: {
            playback_policies: ['public'],
            video_quality: 'basic',
            max_resolution_tier: '1080p',
            passthrough: rowId,
            static_renditions: [{ resolution: MUX_RENDITIONS.low }, { resolution: MUX_RENDITIONS.high }],
          },
        }),
      });
      const uploadId = str(data.id);
      const url = str(data.url);
      if (!uploadId || !url) throw new VideoProviderError('no upload address', 502);
      return { uploadId, url, method: 'PUT' };
    },

    async check({ uploadId, assetId }) {
      let asset = assetId;
      if (!asset) {
        const upload = await api(`/uploads/${encodeURIComponent(uploadId)}`);
        const status = str(upload.status) ?? 'waiting';
        if (['errored', 'cancelled', 'timed_out'].includes(status)) return { state: 'errored', error: str(obj(upload.error).message) ?? status };
        asset = str(upload.asset_id) ?? null;
        if (!asset) return { state: 'waiting' };
      }
      const a = await api(`/assets/${encodeURIComponent(asset)}`);
      if (a.status === 'errored') return { state: 'errored', assetId: asset, error: 'the provider couldn’t read the video' };
      if (typeof a.duration === 'number' && a.duration > opts.maxSeconds + 1) {
        // Too long for Trends: stop paying to keep it.
        await api(`/assets/${encodeURIComponent(asset)}`, { method: 'DELETE' }).catch(() => undefined);
        return { state: 'errored', assetId: asset, error: 'too_long' };
      }
      if (a.status !== 'ready') return { state: 'processing', assetId: asset };
      const playbackId = (Array.isArray(a.playback_ids) ? a.playback_ids : []).map(obj).find((p) => p.policy === 'public')?.id;
      if (typeof playbackId !== 'string') return { state: 'errored', assetId: asset, error: 'no public playback id' };

      // MP4s are made after the asset is ready. A size that would need enlarging comes back
      // `skipped`: a video under 720p plays its 360p file at both sizes.
      const files = (Array.isArray(obj(a.static_renditions).files) ? (obj(a.static_renditions).files as unknown[]) : []).map((f) => obj(f) as MuxFile);
      const low = fileFor(files, MUX_RENDITIONS.low);
      const high = fileFor(files, MUX_RENDITIONS.high);
      if ([low, high].some((f) => !f || f.status === 'preparing')) return { state: 'processing', assetId: asset };
      const lowFile = low?.status === 'ready' ? low : high?.status === 'ready' ? high : undefined;
      const highFile = high?.status === 'ready' ? high : lowFile;
      if (!lowFile || !highFile) return { state: 'errored', assetId: asset, error: 'no playable MP4 (video too small?)' };
      const mp4 = (f: MuxFile) => `https://stream.mux.com/${playbackId}/${f.name ?? `${f.resolution}.mp4`}`;
      return {
        state: 'ready',
        assetId: asset,
        playback: { low: mp4(lowFile), high: mp4(highFile), poster: `https://image.mux.com/${playbackId}/thumbnail.jpg?width=720&time=1` },
      };
    },

    verifyWebhook: (raw, h, now) => verifyTimedSignature(raw, h.get('mux-signature'), cfg.webhookSecrets, MUX_KEYS, now),

    webhookTarget(event) {
      const e = obj(event);
      if (typeof e.type !== 'string' || !e.type.startsWith('video.')) return null;
      const data = obj(e.data);
      const passthrough = data.passthrough ?? obj(data.new_asset_settings).passthrough;
      // Upload events are about the upload (its id is the one always kept); asset events name it too.
      const ref = e.type.startsWith('video.upload.') ? str(data.id) : (str(data.upload_id) ?? str(data.asset_id) ?? str(data.id));
      return { rowId: isUuid(passthrough) ? passthrough : undefined, ref };
    },
  };
}

// ── Cloudflare Stream ─────────────────────────────────────────────────────────────────────────
const CLOUDFLARE_KEYS = { time: 'time', sig: 'sig1' };

export function cloudflareApi(cfg: VideoConfig['cloudflare'], opts: { fetch: typeof fetch; maxSeconds: number; allowedOrigins: string[] }): VideoApi {
  const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/stream`;
  const headers = { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' };
  const api = async (path: string, init: RequestInit = {}) => {
    const body = await send(opts.fetch, `${base}${path}`, { ...init, headers });
    if (body.success === false) throw new VideoProviderError('refused', 502);
    return obj(body.result);
  };
  const site = `https://customer-${cfg.customerCode}.cloudflarestream.com`;

  return {
    name: 'cloudflare',

    async createUpload({ rowId, creator }) {
      const result = await api('/direct_upload', {
        method: 'POST',
        body: JSON.stringify({
          maxDurationSeconds: opts.maxSeconds,
          meta: { upload: rowId },
          creator: creator.slice(0, 64),
          requireSignedURLs: false,
          // Domains, not origins; empty allows any.
          allowedOrigins: opts.allowedOrigins.map((o) => o.replace(/^https?:\/\//, '')),
        }),
      });
      const uploadId = str(result.uid);
      const url = str(result.uploadURL);
      if (!uploadId || !url) throw new VideoProviderError('no upload address', 502);
      return { uploadId, url, method: 'POST', field: 'file' };
    },

    async check({ uploadId }) {
      const uid = encodeURIComponent(uploadId);
      const v = await api(`/${uid}`);
      const state = str(obj(v.status).state);
      if (state === 'error') return { state: 'errored', assetId: uploadId, error: str(obj(v.status).errorReasonCode) ?? 'error' };
      if (state === 'pendingupload') return { state: 'waiting' };
      if (v.readyToStream !== true) return { state: 'processing', assetId: uploadId };

      // The MP4: asked for once, ready a little after the video is.
      let download = obj((await api(`/${uid}/downloads`)).default);
      if (!download.status) download = obj((await api(`/${uid}/downloads`, { method: 'POST' })).default);
      if (download.status === 'error') return { state: 'errored', assetId: uploadId, error: 'the MP4 couldn’t be made' };
      if (download.status !== 'ready') return { state: 'processing', assetId: uploadId };
      // One MP4 per video at Cloudflare: Data Saver gets the same file.
      const mp4 = str(download.url) ?? `${site}/${uid}/downloads/default.mp4`;
      return { state: 'ready', assetId: uploadId, playback: { low: mp4, high: mp4, poster: `${site}/${uid}/thumbnails/thumbnail.jpg?time=1s&height=720` } };
    },

    verifyWebhook: (raw, h, now) => verifyTimedSignature(raw, h.get('webhook-signature'), cfg.webhookSecret ? [cfg.webhookSecret] : [], CLOUDFLARE_KEYS, now),

    webhookTarget(event) {
      const e = obj(event);
      const uid = str(e.uid);
      if (!uid) return null;
      const row = obj(e.meta).upload;
      return { rowId: isUuid(row) ? row : undefined, ref: uid };
    },
  };
}

/** The configured provider, or null until VIDEO_PROVIDER and its keys are set. */
export function videoApiFor(cfg: VideoConfig, doFetch: typeof fetch): VideoApi | null {
  if (!cfg.provider || cfg.missing.length) return null;
  return cfg.provider === 'mux'
    ? muxApi(cfg.mux, { fetch: doFetch, maxSeconds: cfg.maxSeconds })
    : cloudflareApi(cfg.cloudflare, { fetch: doFetch, maxSeconds: cfg.maxSeconds, allowedOrigins: cfg.allowedOrigins });
}

// ── Publishing ────────────────────────────────────────────────────────────────────────────────
/** A clip_uploads row, as the server-only SQL functions return it. */
export type UploadRow = {
  id: string;
  provider: ProviderName;
  upload_id: string | null;
  asset_id: string | null;
  status: 'creating' | 'waiting' | 'processing' | 'ready' | 'errored';
  clip_id: string | null;
};

/** What the app is told (lib/media/video.ts → VideoUpload). */
export type UploadAnswer = { id: string; status: 'waiting' | 'processing' | 'ready' | 'failed'; clipId?: string; video?: { low: string; high: string }; poster?: string };

/**
 * Asks the provider how an upload is doing and records it: processing, failed, or ready, in
 * which case the clip is published (video_upload_ready does that once, however often it's called).
 */
export async function refresh(row: UploadRow, api: VideoApi, rpc: Rpc): Promise<UploadAnswer> {
  if (row.status === 'ready') return { id: row.id, status: 'ready', clipId: row.clip_id ?? undefined };
  if (row.status === 'errored') return { id: row.id, status: 'failed' };
  if (!row.upload_id || row.provider !== api.name) return { id: row.id, status: row.status === 'processing' ? 'processing' : 'waiting' };
  const now = await api.check({ uploadId: row.upload_id, assetId: row.asset_id });
  switch (now.state) {
    case 'waiting':
      return { id: row.id, status: 'waiting' };
    case 'processing':
      await rpc('video_upload_processing', { p_id: row.id, p_asset_id: now.assetId ?? null });
      return { id: row.id, status: 'processing' };
    case 'errored':
      await rpc('video_upload_failed', { p_id: row.id, p_error: now.error });
      return { id: row.id, status: 'failed' };
    case 'ready': {
      const { low, high, poster } = now.playback;
      const clipId = await rpc<string>('video_upload_ready', { p_id: row.id, p_asset_id: now.assetId, p_low: low, p_high: high, p_poster: poster });
      return { id: row.id, status: 'ready', clipId, video: { low, high }, poster };
    }
  }
}

// ── HTTP ──────────────────────────────────────────────────────────────────────────────────────
export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

export function corsFor(origin: string | null, allowed: string[]): Record<string, string> {
  const allow = allowed.length === 0 ? '*' : origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function bearerOf(req: Request): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '');
  return m ? m[1].trim() : null;
}
