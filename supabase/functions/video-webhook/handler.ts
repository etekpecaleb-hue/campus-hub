/**
 * video-webhook: the video provider says something happened to an upload (Mux: asset ready, MP4
 * ready, errored…; Cloudflare Stream: processing finished).
 *
 * The signature is checked on the raw body first (Mux: `mux-signature`, Cloudflare:
 * `Webhook-Signature`; HMAC-SHA256, at most 5 minutes old). The event only says which upload to
 * look at: `refresh` asks the provider itself and publishes the clip once its MP4s are ready, so a
 * repeated, late or out-of-order event changes nothing.
 *
 * Cloudflare makes the MP4 after it reports the video ready, and sends no event for it: this
 * function waits for it a little (VIDEO_WEBHOOK_WAIT_SECONDS, default 20). If it takes longer, the
 * author's app publishes it with its next status check.
 *
 * Answers: 200 (done, or not ours: no retry), 401 bad signature, 503 not configured, 500 try again
 * (the provider retries: Mux for 24 hours).
 */

import type { Rpc } from '../_shared/db.ts';
import type { Log } from '../_shared/log.ts';
import { json, refresh, videoApiFor, videoConfig, type UploadRow, type VideoApi } from '../_shared/video.ts';

export type WebhookDeps = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  rpc: Rpc;
  api?: VideoApi | null;
  nowSeconds?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: Log;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function handleVideoWebhook(req: Request, deps: WebhookDeps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const cfg = videoConfig(deps.env);
  const api = deps.api === undefined ? videoApiFor(cfg, deps.fetch) : deps.api;
  if (!api) return json(503, { error: 'video_not_configured' });

  const raw = new Uint8Array(await req.arrayBuffer());
  const now = deps.nowSeconds?.() ?? Math.floor(Date.now() / 1000);
  if (!(await api.verifyWebhook(raw, req.headers, now))) {
    deps.log?.('warn', 'bad webhook signature', { provider: api.name });
    return json(401, { error: 'bad_signature' });
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const target = api.webhookTarget(event);
  if (!target) return json(200, { ignored: 'not about a video' });

  try {
    const [row] = await deps.rpc<UploadRow[]>('video_upload_find', { p_provider: api.name, p_id: target.rowId ?? null, p_ref: target.ref ?? null });
    if (!row) return json(200, { ignored: 'not one of ours' });

    let answer = await refresh(row, api, deps.rpc);
    if (api.name === 'cloudflare' && answer.status === 'processing') {
      const seconds = Math.min(60, Math.max(0, Number(deps.env('VIDEO_WEBHOOK_WAIT_SECONDS') ?? 20) || 0));
      for (let waited = 0; waited < seconds && answer.status === 'processing'; waited += 4) {
        await (deps.sleep ?? wait)(4000);
        answer = await refresh({ ...row, status: 'processing' }, api, deps.rpc);
      }
    }
    deps.log?.('info', 'video event', { provider: api.name, upload: row.id, status: answer.status });
    return json(200, { ok: true, status: answer.status });
  } catch (e) {
    deps.log?.('error', 'video event failed', { provider: api.name, message: e instanceof Error ? e.message : String(e) });
    return json(500, { error: 'try_again' });
  }
}
