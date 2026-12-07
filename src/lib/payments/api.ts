/**
 * Calls the payment edge functions (and two database actions) over plain HTTP with the signed-in
 * user's access token. No supabase-js here: the sign-in code registers how to get the token with
 * `setPaymentsAuth`, so payments don't depend on how sign-in is built.
 */
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

export class PaymentError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
  }
}

/** Who a payment call acts for: the buyer (student or staff at checkout), a store, or a runner. */
export type PayingAs = 'buyer' | 'vendor' | 'runner';
type TokenGetter = (as: PayingAs) => Promise<string | null | undefined> | string | null | undefined;
let getToken: TokenGetter | null = null;

/**
 * Tell payments how to get the signed-in user's Supabase access token for the account it acts as
 * (each portal has its own session). Registered once by lib/backend in live mode.
 */
export function setPaymentsAuth(getter: TokenGetter | null) {
  getToken = getter;
}

async function token(as: PayingAs): Promise<string> {
  const t = getToken ? await getToken(as) : null;
  if (!t) throw new PaymentError('sign_in_required', 'Sign in again to pay online.');
  return t;
}

function configured() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new PaymentError('not_configured', 'Online payments aren’t set up on this build.');
}

/** What the app shows for the errors the functions return. */
const MESSAGES: Record<string, string> = {
  sign_in_required: 'Sign in again to pay online.',
  nothing_to_pay: 'This has already been paid.',
  order_expired: 'This order waited too long for payment, so it was cancelled. Nothing was charged — place it again.',
  not_yours: 'You can’t pay for this from your account.',
  email_required: 'Add an email address to your account to pay online.',
  paystack_unavailable: 'Paystack didn’t answer. Nothing was charged — try again.',
  payments_not_configured: 'Online payments aren’t switched on yet.',
  nothing_to_withdraw: 'Nothing to withdraw yet.',
  add_a_verified_payout_account_first: 'Add your bank account first.',
  more_than_available: 'That’s more than your available balance.',
  account_not_found: 'That account number doesn’t match the bank.',
  bad_account_number: 'Account numbers have 10 digits.',
  // Tickets and dues (the events engine's reserve_tickets and dues_checkout).
  sold_out: 'That just sold out.',
  sales_not_started: 'Tickets for this aren’t on sale yet.',
  sales_ended: 'Ticket sales for this have closed.',
  bad_quantity: 'That’s more tickets than one booking allows.',
  event_cancelled: 'This event was cancelled.',
  event_over: 'This event has already ended.',
  already_paid: 'You’ve already paid these dues.',
  members_only: 'Only members of this association pay these dues.',
  dues_not_found: 'These dues have closed or moved.',
};

async function post<T>(url: string, body: unknown, as: PayingAs): Promise<T> {
  configured();
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${await token(as)}` },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e instanceof PaymentError) throw e;
    throw new PaymentError('offline', 'No connection. Nothing was charged — try again.');
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; message?: string; code?: string }) | null;
  if (!res.ok) {
    // Edge functions answer { error, message }; PostgREST answers { message } (the database's error).
    const code = data?.error ?? Object.keys(MESSAGES).find((k) => data?.message?.startsWith(k)) ?? 'failed';
    throw new PaymentError(code, MESSAGES[code] ?? data?.message ?? 'Something went wrong. Nothing was charged.');
  }
  return data as T;
}

/** POST to an edge function: `${SUPABASE_URL}/functions/v1/<name>`. */
export function callFunction<T>(name: string, body: Record<string, unknown>, as: PayingAs = 'buyer'): Promise<T> {
  return post<T>(`${SUPABASE_URL}/functions/v1/${name}`, body, as);
}

/** Call a database action as the signed-in user (row-level security and auth.uid() apply). */
export function rpc<T>(fn: string, args: Record<string, unknown>, as: PayingAs = 'buyer'): Promise<T> {
  return post<T>(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, args, as);
}

export function messageOf(e: unknown): string {
  return e instanceof PaymentError ? e.message : 'Something went wrong. Nothing was charged.';
}
