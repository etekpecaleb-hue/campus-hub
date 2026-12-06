/**
 * video-upload-url: Trends uploads, for signed-in students and staff.
 *
 *   POST { action: 'create', caption, topics? }
 *     → { id, provider, upload: { url, method: 'PUT' | 'POST', field? } }
 *     May this person post a clip (video_upload_start: verified, not suspended, campus not paused,
 *     10 an hour)? Then the provider (VIDEO_PROVIDER) makes a one-time direct-upload address with
 *     the server's key; the app sends the file straight there.
 *   POST { action: 'status', id }
 *     → { id, status: 'waiting' | 'processing' | 'ready' | 'failed', clipId? }
 *     Asks the provider and publishes the clip once its MP4s are ready (the webhook does the same).
 *
 * Errors: { error } with 401 sign_in_required, 403 verified_students_and_staff_only | suspended |
 * campus_paused, 404 not_found, 429 too_many_uploads, 503 video_not_configured, 502 video_unavailable.
 *
 * No Deno APIs here: index.ts wires the real things and the Node tests pass fakes.
 */

import { DbError, type Rpc } from '../_shared/db.ts';
import type { Log } from '../_shared/log.ts';
import { bearerOf, corsFor, isUuid, json, refresh, VideoProviderError, videoApiFor, videoConfig, type UploadRow, type VideoApi } from '../_shared/video.ts';

export type UploadUrlDeps = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  /** Server-only SQL functions, as the service role. */
  rpc: Rpc;
  /** The signed-in user behind an access token, or null. */
  getUser: (token: string) => Promise<{ id: string } | null>;
  /** Tests pass a fake provider; otherwise it's built from the environment. */
  api?: VideoApi | null;
  log?: Log;
};

class Refusal extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

/** Database refusals the app may see (raise exception text → HTTP status). */
const DB_REFUSALS: Record<string, number> = {
  verified_students_and_staff_only: 403,
  not_signed_in: 403,
  suspended: 403,
  campus_paused: 403,
  too_many_uploads: 429,
  bad_topic: 400,
};

const TOPICS = new Set(['food', 'sports', 'music', 'study', 'campus']);

export async function handleUploadUrl(req: Request, deps: UploadUrlDeps): Promise<Response> {
  const cfg = videoConfig(deps.env);
  const origin = req.headers.get('origin');
  const cors = corsFor(origin, cfg.allowedOrigins);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, cors);

  try {
    const token = bearerOf(req);
    const user = token ? await deps.getUser(token) : null;
    if (!user) throw new Refusal(401, 'sign_in_required');

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      throw new Refusal(400, 'bad_request');
    }

    const api = deps.api === undefined ? videoApiFor(cfg, deps.fetch) : deps.api;
    if (!api) {
      deps.log?.('warn', 'video provider not configured', { missing: cfg.missing });
      throw new Refusal(503, 'video_not_configured');
    }

    if (body.action === 'create') {
      const caption = typeof body.caption === 'string' ? body.caption.slice(0, 2200) : '';
      const topics = Array.isArray(body.topics) ? [...new Set(body.topics.filter((t): t is string => typeof t === 'string' && TOPICS.has(t)))] : [];
      const id = await deps.rpc<string>('video_upload_start', { p_user: user.id, p_provider: api.name, p_caption: caption, p_topics: topics });
      let upload;
      try {
        upload = await api.createUpload({ rowId: id, creator: user.id, origin: origin && (cfg.allowedOrigins.length === 0 || cfg.allowedOrigins.includes(origin)) ? origin : null });
      } catch (e) {
        await deps.rpc('video_upload_failed', { p_id: id, p_error: 'no upload address' }).catch(() => undefined);
        throw e;
      }
      await deps.rpc('video_upload_created', { p_id: id, p_upload_id: upload.uploadId });
      deps.log?.('info', 'upload address created', { upload: id, provider: api.name });
      return json(200, { id, provider: api.name, upload: { url: upload.url, method: upload.method, ...(upload.field ? { field: upload.field } : {}) } }, cors);
    }

    if (body.action === 'status') {
      if (!isUuid(body.id)) throw new Refusal(400, 'bad_request');
      const [row] = await deps.rpc<UploadRow[]>('video_upload_for', { p_user: user.id, p_id: body.id });
      if (!row) throw new Refusal(404, 'not_found');
      return json(200, await refresh(row, api, deps.rpc), cors);
    }

    throw new Refusal(400, 'bad_action');
  } catch (e) {
    if (e instanceof Refusal) return json(e.status, { error: e.message }, cors);
    if (e instanceof DbError) {
      const code = Object.keys(DB_REFUSALS).find((k) => e.message.startsWith(k));
      if (code) return json(DB_REFUSALS[code], { error: code }, cors);
    }
    if (e instanceof VideoProviderError) {
      deps.log?.('error', 'video provider error', { status: e.status, message: e.message });
      return json(502, { error: 'video_unavailable' }, cors);
    }
    deps.log?.('error', 'unexpected error', { message: e instanceof Error ? e.message : String(e) });
    return json(500, { error: 'server_error' }, cors);
  }
}
