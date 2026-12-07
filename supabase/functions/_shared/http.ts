// Small HTTP helpers shared by the payment functions: JSON replies, CORS, and turning errors from
// the database or Paystack into answers the app can show.

import { DbError } from './db.ts';
import { PaystackError } from './paystack.ts';

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function corsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const allow = allowed.length === 0 ? '*' : origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

export function bearer(req: Request): string | null {
  const h = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : null;
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'bad_request', 'Send a JSON object');
}

/** Database exceptions (the `raise exception` text) the app may see, and their HTTP status. */
const DB_ERRORS: Record<string, number> = {
  not_yours: 403,
  owners_only: 403,
  nothing_to_pay: 409,
  order_expired: 409, // unpaid past the campus's hold time (dispatch migration: payments_refuse_expired)

  // A ticket booking whose seats went while it waited, or whose event was called off.
  sold_out: 409,
  event_cancelled: 409,
  not_supported_yet: 400,
  bad_party: 400,
  more_than_available: 400,
  add_a_verified_payout_account_first: 409,
  bad_recipient: 400,
};

/** Turns any error into a JSON answer. Unknown errors are logged and hidden from the caller. */
export function errorResponse(e: unknown, headers: Record<string, string>, log: (msg: string, fields: Record<string, unknown>) => void): Response {
  if (e instanceof HttpError) return json(e.status, { error: e.code, message: e.message }, headers);
  if (e instanceof DbError) {
    const code = Object.keys(DB_ERRORS).find((k) => e.message.startsWith(k));
    if (code) return json(DB_ERRORS[code], { error: code }, headers);
  }
  if (e instanceof PaystackError) {
    log('paystack error', { status: e.status, message: e.message });
    return json(502, { error: 'paystack_unavailable', message: e.permanent ? e.message : 'Paystack did not answer. Try again.' }, headers);
  }
  log('unexpected error', { message: e instanceof Error ? e.message : String(e) });
  return json(500, { error: 'server_error' }, headers);
}
