/**
 * call-webhook: LiveKit says someone joined or left a call's room, or the room closed.
 *
 * The Authorization header's JWT is checked first (signed with the API secret, issued by our API
 * key, and hashing this exact body). Then call_room_event records it: a callee joining has
 * answered, someone leaving may end the call (a one-to-one call always, a group call when fewer
 * than two are left), the room closing ends it. Durations and missed calls come from these, not
 * from what phones report. Events may repeat or arrive late; the database takes each once.
 *
 * Answers: 200 (done, or not about a call), 401 bad signature, 503 not configured, 500 try again
 * (LiveKit retries a few times).
 */

import type { Rpc } from '../_shared/db.ts';
import { callsConfig, roomEvent, verifyWebhook } from '../_shared/livekit.ts';
import type { Log } from '../_shared/log.ts';
import { json } from '../_shared/video.ts';

export type CallWebhookDeps = {
  env: (name: string) => string | undefined;
  rpc: Rpc;
  nowSeconds?: () => number;
  log?: Log;
};

export async function handleCallWebhook(req: Request, deps: CallWebhookDeps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const cfg = callsConfig(deps.env);
  if (!cfg.apiKey || !cfg.apiSecret) return json(503, { error: 'calls_not_configured' });

  const raw = new Uint8Array(await req.arrayBuffer());
  const now = deps.nowSeconds?.() ?? Math.floor(Date.now() / 1000);
  if (!(await verifyWebhook(raw, req.headers.get('authorization'), cfg, now))) {
    deps.log?.('warn', 'bad webhook signature');
    return json(401, { error: 'bad_signature' });
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const event = roomEvent(body, now);
  if (!event) return json(200, { ignored: 'not about a call' });

  try {
    const result = await deps.rpc<string>('call_room_event', { p_room: event.room, p_event: event.event, p_identity: event.identity, p_at: event.at });
    deps.log?.('info', 'call event', { event: event.event, room: event.room, result });
    return json(200, { result });
  } catch (e) {
    deps.log?.('error', 'call event failed', { event: event.event, room: event.room, message: e instanceof Error ? e.message : String(e) });
    return json(500, { error: 'try_again' });
  }
}
