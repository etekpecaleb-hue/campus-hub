// paystack-webhook: check the signature, store the event, answer 200 at once, then process it.
// Processing is idempotent (the SQL actions are), so a resend or a retry by the worker is harmless.

import { slimCharge } from './charges.ts';
import type { PaymentsDb } from './db.ts';
import type { Log } from './log.ts';
import type { PaystackApi } from './paystack.ts';
import { sha256Hex, verifyWebhookSignature, type SignatureConfig } from './signature.ts';

export type EventDeps = { db: PaymentsDb; paystack: PaystackApi; log: Log };

type PaystackEvent = { event?: unknown; data?: unknown };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null);

/** The reference an event is about: the charge, refund or transfer reference. */
export function eventReference(e: PaystackEvent): string | null {
  const d = obj(e.data);
  return str(d.reference) ?? str(d.transaction_reference) ?? str(obj(d.transaction).reference);
}

// Keys we never store from a webhook body: card tokens, contact details, account numbers.
const SECRET_KEYS = new Set(['authorization_code', 'signature', 'email', 'phone', 'account_number', 'bin', 'metadata', 'customer_code']);

/** A copy of the event without card tokens or personal details, for the event log. */
export function redactEvent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactEvent);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !SECRET_KEYS.has(k)).map(([k, v]) => [k, redactEvent(v)]));
  }
  return value;
}

/** Does what an event says. Returns a short outcome for the event log. */
export async function handleEvent(e: PaystackEvent, deps: EventDeps): Promise<string> {
  const name = typeof e.event === 'string' ? e.event : '';
  const d = obj(e.data);

  if (name === 'charge.success') {
    const reference = str(d.reference);
    if (!reference) return 'no_reference';
    // Never trust the webhook body for money: ask Paystack what was actually charged.
    const charge = await deps.paystack.verify(reference);
    if (charge.status !== 'success') return `not_successful:${charge.status || 'unknown'}`;
    if (charge.currency !== 'NGN') {
      deps.log('error', 'charge in an unexpected currency', { reference, currency: charge.currency });
      return 'wrong_currency';
    }
    const outcome = await deps.db.chargeSucceeded(reference, charge.amountKobo, slimCharge(charge.raw));
    if (outcome !== 'recorded' && outcome !== 'duplicate') deps.log('warn', 'charge needs a refund or a look', { reference, outcome });
    return outcome;
  }

  if (name.startsWith('refund.')) {
    const status = name.slice('refund.'.length); // pending, processing, needs-attention, processed, failed
    return deps.db.refundUpdate(str(d.transaction_reference) ?? str(obj(d.transaction).reference), str(d.refund_reference) ?? str(d.reference), status, {
      status: d.status,
      amount: d.amount,
      reason: d.reason ?? d.merchant_note ?? null,
    });
  }

  if (name === 'transfer.success' || name === 'transfer.failed' || name === 'transfer.reversed') {
    const reference = str(d.reference);
    if (!reference) return 'no_reference';
    const status = name.slice('transfer.'.length);
    // data.reason is the reason we sent ("Campus Hub payout"); why it failed is in gateway_response.
    const why = str(d.gateway_response) ?? (d.failures ? JSON.stringify(d.failures).slice(0, 300) : null);
    return deps.db.payoutResult(reference, status, why, {
      transfer_code: d.transfer_code,
      status: d.status,
      amount: d.amount,
    });
  }

  return 'ignored';
}

/** Processes a stored event and records the outcome (or the error, for the worker to retry). */
export async function processStoredEvent(id: number, e: PaystackEvent, deps: EventDeps): Promise<string | null> {
  try {
    const outcome = await handleEvent(e, deps);
    await deps.db.finishEvent(id, outcome);
    return outcome;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    deps.log('error', 'webhook event failed; the worker will retry it', { id, event: e.event, message });
    await deps.db.finishEvent(id, null, message).catch(() => undefined);
    return null;
  }
}

export type WebhookConfig = SignatureConfig & { enforceWebhookIps: boolean; webhookIps: string[] };

/**
 * The whole webhook request. `background` keeps work running after the 200 goes back
 * (EdgeRuntime.waitUntil on Supabase); tests pass a function that collects the promise.
 */
export async function receiveWebhook(
  req: Request,
  deps: EventDeps,
  cfg: WebhookConfig,
  background: (work: Promise<unknown>) => void,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<Response> {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  if (cfg.enforceWebhookIps && !cfg.webhookIps.includes(ip)) {
    deps.log('warn', 'webhook from an address Paystack does not use', { ip });
    return new Response('forbidden', { status: 403 });
  }
  const raw = new Uint8Array(await req.arrayBuffer());
  const check = await verifyWebhookSignature(raw, req.headers, cfg, nowSeconds);
  if (!check.ok) {
    deps.log('warn', 'webhook refused', { reason: check.reason, ip, bytes: raw.length });
    return new Response('invalid signature', { status: 401 });
  }
  let event: PaystackEvent;
  try {
    event = JSON.parse(new TextDecoder().decode(raw)) as PaystackEvent;
  } catch {
    deps.log('error', 'signed webhook was not JSON', { bytes: raw.length });
    return new Response('bad body', { status: 400 });
  }
  const name = typeof event.event === 'string' ? event.event : 'unknown';
  let stored: { id: number; fresh: boolean; processed: boolean };
  try {
    stored = await deps.db.logEvent(name, eventReference(event), await sha256Hex(raw), redactEvent(event));
  } catch (err) {
    // Not stored: answer an error so Paystack sends it again.
    deps.log('error', 'could not store webhook', { event: name, message: err instanceof Error ? err.message : String(err) });
    return new Response('try again', { status: 503 });
  }
  if (!stored.processed) background(processStoredEvent(stored.id, event, deps));
  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
