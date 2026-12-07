/**
 * call-token: the way into a call's room at the provider, for the call's people.
 *
 *   POST { call_id }
 *     → { url, token, room, identity, kind, expires_at }
 *
 * The database decides first (call_token_grant, as the service role, for the signed-in user): the
 * caller, or someone who answered (answer_call), still allowed to call (a block since it started
 * or a long-closed order stops it), and the call not full. Then the room is made sure of with the
 * call's size, and a short-lived token for that room alone is signed with the API secret, which
 * never leaves the server. Voice calls may send the microphone only; nothing is ever recorded.
 *
 * Errors: { error } with 401 sign_in_required, 400 bad_request, 404 not_found, 409 call_ended |
 * answer_first | call_full, 403 blocked | request_pending | not_a_member | order_closed |
 * not_your_order | suspended, 503 calls_not_configured, 502 calls_unavailable.
 *
 * No Deno APIs here: index.ts wires the real things and the Node tests pass fakes.
 */

import { DbError, type Rpc } from '../_shared/db.ts';
import { accessToken, CallProviderError, callsConfig, ensureRoom, type CallKind } from '../_shared/livekit.ts';
import type { Log } from '../_shared/log.ts';
import { bearerOf, corsFor, isUuid, json } from '../_shared/video.ts';

export type CallTokenDeps = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  /** Server-only SQL functions, as the service role. */
  rpc: Rpc;
  /** The signed-in user behind an access token, or null. */
  getUser: (token: string) => Promise<{ id: string } | null>;
  nowSeconds?: () => number;
  log?: Log;
};

type Grant = { room: string; identity: string; name: string | null; kind: CallKind; max_participants: number; empty_timeout: number };

class Refusal extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

/** Database refusals the app may see (raise exception text → HTTP status). */
const DB_REFUSALS: Record<string, number> = {
  not_found: 404,
  call_ended: 409,
  answer_first: 409,
  call_full: 409,
  blocked: 403,
  request_pending: 403,
  not_a_member: 403,
  order_closed: 403,
  not_your_order: 403,
  suspended: 403,
  announcements_dont_ring: 403,
  group_too_big: 403,
};

export async function handleCallToken(req: Request, deps: CallTokenDeps): Promise<Response> {
  const cfg = callsConfig(deps.env);
  const cors = corsFor(req.headers.get('origin'), cfg.allowedOrigins);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, cors);

  try {
    const token = bearerOf(req);
    const user = token ? await deps.getUser(token) : null;
    if (!user) throw new Refusal(401, 'sign_in_required');

    let callId: unknown;
    try {
      const body = (await req.json()) as { call_id?: unknown } | null;
      callId = body && typeof body === 'object' ? body.call_id : undefined;
    } catch {
      throw new Refusal(400, 'bad_request');
    }
    if (!isUuid(callId)) throw new Refusal(400, 'bad_request');

    if (cfg.missing.length) {
      deps.log?.('warn', 'calls provider not configured', { missing: cfg.missing });
      throw new Refusal(503, 'calls_not_configured');
    }

    const grant = await deps.rpc<Grant>('call_token_grant', { p_user: user.id, p_call: callId });
    const now = deps.nowSeconds?.() ?? Math.floor(Date.now() / 1000);
    await ensureRoom(cfg, deps.fetch, { name: grant.room, maxParticipants: grant.max_participants, emptyTimeout: grant.empty_timeout }, now);
    const { token: roomToken, expiresAt } = await accessToken(cfg, { room: grant.room, identity: grant.identity, name: grant.name ?? '', kind: grant.kind, nowSeconds: now });
    deps.log?.('info', 'call token issued', { call: callId, kind: grant.kind });
    return json(200, { url: cfg.url, token: roomToken, room: grant.room, identity: grant.identity, kind: grant.kind, expires_at: expiresAt }, cors);
  } catch (e) {
    if (e instanceof Refusal) return json(e.status, { error: e.message }, cors);
    if (e instanceof DbError) {
      const code = Object.keys(DB_REFUSALS).find((k) => e.message.startsWith(k));
      if (code) return json(DB_REFUSALS[code], { error: code }, cors);
    }
    if (e instanceof CallProviderError) {
      deps.log?.('error', 'calls provider error', { status: e.status, message: e.message });
      return json(502, { error: 'calls_unavailable' }, cors);
    }
    deps.log?.('error', 'unexpected error', { message: e instanceof Error ? e.message : String(e) });
    return json(500, { error: 'server_error' }, cors);
  }
}
