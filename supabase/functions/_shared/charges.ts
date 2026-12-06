// Starting a charge (paystack-initialize) and checking on it (paystack-verify).
// The phone sends only what it wants to pay for; the amount always comes from the database.

import type { AuthUser, PaymentsDb, Purpose } from './db.ts';
import { HttpError } from './http.ts';
import type { Log } from './log.ts';
import { CHANNELS, type PaymentMethod, type PaystackApi } from './paystack.ts';

export type ChargeDeps = { db: PaymentsDb; paystack: PaystackApi; log: Log; callbackUrl?: string; emailDomain?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REFERENCE_PREFIX: Record<Purpose, string> = { order: 'ORD', ticket: 'TKT', dues: 'DUE' };
const isPurpose = (v: unknown): v is Purpose => typeof v === 'string' && Object.hasOwn(REFERENCE_PREFIX, v);

/** A unique Paystack reference: CH-ORD-…, CH-TKT-… or CH-DUE-… (Paystack allows letters, digits, - . =). */
export function newReference(purpose: Purpose, now = Date.now()): string {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `CH-${REFERENCE_PREFIX[purpose]}-${now.toString(36)}-${rand}`.toUpperCase();
}

/** Paystack needs an email. Phone sign-ins get a stable address on our own domain instead. */
export function payerEmail(user: AuthUser, domain?: string): string {
  if (user.email) return user.email;
  if (domain) return `${user.id}@${domain}`;
  throw new HttpError(400, 'email_required', 'Add an email address to your account to pay online');
}

/** Only what's needed to reconcile; never the card's reusable authorization code. */
export function slimCharge(raw: Record<string, unknown>): Record<string, unknown> {
  const auth = (raw.authorization ?? {}) as Record<string, unknown>;
  return {
    id: raw.id,
    reference: raw.reference,
    status: raw.status,
    amount: raw.amount,
    currency: raw.currency,
    channel: raw.channel,
    paid_at: raw.paid_at ?? raw.paidAt,
    gateway_response: raw.gateway_response,
    card: auth.last4 ? { brand: auth.brand ?? auth.card_type, last4: auth.last4, bank: auth.bank } : undefined,
  };
}

export async function initializePayment(user: AuthUser, body: Record<string, unknown>, deps: ChargeDeps) {
  const purpose = body.purpose;
  const id = body.id;
  if (!isPurpose(purpose)) throw new HttpError(400, 'bad_purpose', 'purpose must be "order", "ticket" or "dues"');
  if (typeof id !== 'string' || !UUID.test(id)) throw new HttpError(400, 'bad_id', 'id must be the order, ticket or dues charge id');
  const method = typeof body.method === 'string' && body.method in CHANNELS ? (body.method as PaymentMethod) : undefined;
  const email = payerEmail(user, deps.emailDomain);

  const reference = newReference(purpose);
  const { payment_id, amount_kobo } = await deps.db.startPayment(user.id, purpose, id, reference);
  try {
    const started = await deps.paystack.initialize({
      email,
      amountKobo: amount_kobo,
      reference,
      // The method picked in the app opens first; card, transfer and USSD otherwise.
      channels: method ? [CHANNELS[method]] : Object.values(CHANNELS),
      callbackUrl: deps.callbackUrl,
      metadata: {
        purpose,
        purpose_id: id,
        payment_id,
        ...(deps.callbackUrl ? { cancel_action: deps.callbackUrl } : {}),
      },
    });
    deps.log('info', 'payment started', { reference, purpose, amount_kobo });
    return { reference, accessCode: started.accessCode, authorizationUrl: started.authorizationUrl, amountKobo: amount_kobo };
  } catch (e) {
    await deps.db.abandonPayment(reference).catch(() => undefined);
    throw e;
  }
}

/**
 * The app polls this after the Paystack window closes. A payment still pending here is checked
 * with Paystack directly, so a late webhook never leaves the student waiting.
 */
export async function verifyPayment(user: AuthUser, body: Record<string, unknown>, deps: ChargeDeps) {
  const reference = typeof body.reference === 'string' ? body.reference : '';
  if (!/^[A-Za-z0-9.=-]{6,100}$/.test(reference)) throw new HttpError(400, 'bad_reference');
  let row = await deps.db.paymentFor(user.id, reference);
  if (!row) throw new HttpError(404, 'not_found');
  if (row.status === 'pending') {
    const charge = await deps.paystack.verify(reference);
    if (charge.status === 'success' && charge.currency === 'NGN') {
      const outcome = await deps.db.chargeSucceeded(reference, charge.amountKobo, slimCharge(charge.raw));
      deps.log('info', 'payment verified on poll', { reference, outcome });
      row = (await deps.db.paymentFor(user.id, reference)) ?? row;
    } else if (charge.status === 'failed') {
      return { status: 'failed', purpose: row.purpose, id: row.purpose_id };
    }
  }
  return { status: row.status, purpose: row.purpose, id: row.purpose_id };
}
