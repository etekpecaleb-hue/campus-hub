/**
 * ticket-pass: the signed QR code a ticket shows at the door, and the key door phones check it with.
 *
 *   POST { ticket }                  (the holder's access token)
 *     → { pass, ticketId, eventId, serial, publicKey }
 *     The database decides what goes in the pass (ticket_pass_claims, run as the holder: only their
 *     own valid or used ticket, for an event that is on). The first pass for an event records the
 *     event's public key (set_event_pass_key, service role).
 *   POST { action: 'key', event }    (an organiser's or door person's access token)
 *     → { eventId, publicKey }
 *     For a door phone opening an event before anyone has asked for a pass.
 *
 * Errors: { error } with 401 sign_in_required, 400 bad_request, 403 not_yours | door_only,
 * 409 not_valid | event_cancelled, 503 passes_not_configured, 500 pass_key_mismatch | server_error.
 *
 * Secret: TICKET_PASS_SECRET, at least 32 characters. Changing it changes every event's key, so it
 * is set once (supabase/README.md → Events and tickets). The pass format and keys are in
 * _shared/ticket-pass.ts. No Deno APIs here: index.ts wires the real things and the tests pass fakes.
 */

import { DbError, type Rpc } from '../_shared/db.ts';
import { corsHeaders, json } from '../_shared/http.ts';
import type { Log } from '../_shared/log.ts';
import { eventKey, isUuid, signPass, type EventKey } from '../_shared/ticket-pass.ts';

export type TicketPassDeps = {
  env: (name: string) => string | undefined;
  /** Server-only SQL functions, as the service role. */
  rpc: Rpc;
  /** SQL functions as the caller (their access token), so the database's own checks apply. */
  rpcAs: (token: string) => Rpc;
  /** The signed-in user behind an access token, or null. */
  getUser: (token: string) => Promise<{ id: string } | null>;
  log?: Log;
};

type ClaimsRow = { ticket_id: string; event_id: string; serial: number; qty: number; tier: string | null; holder: string | null; status: string; pass_key: string | null };

class Refusal extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

/** Database refusals the app may see (raise exception text → HTTP status). */
const DB_REFUSALS: Record<string, number> = {
  not_yours: 403,
  door_only: 403,
  not_valid: 409,
  event_cancelled: 409,
};

const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** The event's keys, after making sure the database holds the same public key. */
async function keyFor(secret: string, eventId: string, stored: string | null | undefined, deps: TicketPassDeps): Promise<EventKey> {
  const key = await eventKey(secret, eventId);
  if (stored && stored !== key.publicKey) {
    deps.log?.('error', 'pass key mismatch: TICKET_PASS_SECRET changed after passes were issued', { event: eventId });
    throw new Refusal(500, 'pass_key_mismatch');
  }
  if (!stored) {
    try {
      await deps.rpc('set_event_pass_key', { p_event: eventId, p_key: key.publicKey });
    } catch (e) {
      if (e instanceof DbError && e.message.startsWith('pass_key_mismatch')) {
        deps.log?.('error', 'pass key mismatch: TICKET_PASS_SECRET changed after passes were issued', { event: eventId });
        throw new Refusal(500, 'pass_key_mismatch');
      }
      throw e;
    }
  }
  return key;
}

export async function handleTicketPass(req: Request, deps: TicketPassDeps): Promise<Response> {
  const cors = corsHeaders(req.headers.get('origin'), list(deps.env('TICKETS_ALLOWED_ORIGINS') ?? deps.env('PAYMENTS_ALLOWED_ORIGINS')));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, cors);

  try {
    const auth = req.headers.get('authorization') ?? '';
    const token = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() ?? '';
    const user = token ? await deps.getUser(token) : null;
    if (!user) throw new Refusal(401, 'sign_in_required');

    const secret = deps.env('TICKET_PASS_SECRET') ?? '';
    if (secret.length < 32) {
      deps.log?.('warn', 'ticket passes are not configured (TICKET_PASS_SECRET)');
      throw new Refusal(503, 'passes_not_configured');
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      throw new Refusal(400, 'bad_request');
    }

    if (body.action === 'key') {
      if (!isUuid(body.event)) throw new Refusal(400, 'bad_request');
      const allowed = await deps.rpcAs(token)<boolean>('can_door_event', { p_event: body.event });
      if (allowed !== true) throw new Refusal(403, 'door_only');
      const key = await keyFor(secret, body.event, null, deps);
      return json(200, { eventId: body.event, publicKey: key.publicKey }, cors);
    }

    if (!isUuid(body.ticket)) throw new Refusal(400, 'bad_request');
    const [claims] = await deps.rpcAs(token)<ClaimsRow[]>('ticket_pass_claims', { p_ticket: body.ticket });
    if (!claims) throw new Refusal(403, 'not_yours');
    const key = await keyFor(secret, claims.event_id, claims.pass_key, deps);
    const pass = await signPass(key, claims.event_id, {
      ticketId: claims.ticket_id,
      serial: Number(claims.serial),
      qty: Number(claims.qty),
      holder: claims.holder ?? '',
      tier: claims.tier ?? '',
    });
    // (Never log the pass itself.)
    deps.log?.('info', 'pass issued', { event: claims.event_id, serial: Number(claims.serial) });
    return json(200, { pass, ticketId: claims.ticket_id, eventId: claims.event_id, serial: Number(claims.serial), publicKey: key.publicKey }, cors);
  } catch (e) {
    if (e instanceof Refusal) return json(e.status, { error: e.message }, cors);
    if (e instanceof DbError) {
      const code = Object.keys(DB_REFUSALS).find((k) => e.message.startsWith(k));
      if (code) return json(DB_REFUSALS[code], { error: code }, cors);
    }
    deps.log?.('error', 'unexpected error', { message: e instanceof Error ? e.message : String(e) });
    return json(500, { error: 'server_error' }, cors);
  }
}
