// The database, as the payment functions see it: the server-only SQL actions from
// migrations/20261205100001_payments_gateway.sql, called through PostgREST with plain fetch.
// The service role calls the server-only ones; a few run as the signed-in user so auth.uid()
// and the existing rules (request_payout) apply.

export class DbError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'DbError';
    this.status = status;
    this.code = code;
  }
}

type Rest = { url: string; apiKey: string; token?: string; fetch?: typeof fetch };

/** Calls a SQL function through PostgREST (`/rest/v1/rpc/<name>`). */
export function rpcClient({ url, apiKey, token, fetch: doFetch = fetch }: Rest) {
  const headers: Record<string, string> = { apikey: apiKey, 'Content-Type': 'application/json', Accept: 'application/json' };
  // New-style secret keys (sb_secret_…) are not JWTs and go only in `apikey`.
  const bearer = token ?? (apiKey.startsWith('sb_') ? undefined : apiKey);
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  return async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await doFetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const message = (body && typeof body === 'object' && 'message' in body && String(body.message)) || `database answered ${res.status}`;
      throw new DbError(message, res.status, (body && typeof body === 'object' && 'code' in body && String(body.code)) || '');
    }
    return body as T;
  };
}
export type Rpc = ReturnType<typeof rpcClient>;

export type AuthUser = { id: string; email?: string; phone?: string };

/** The signed-in user behind a request's access token (null when it's missing, expired or revoked). */
export async function getUser({ url, anonKey, token, fetch: doFetch = fetch }: { url: string; anonKey: string; token: string; fetch?: typeof fetch }): Promise<AuthUser | null> {
  const res = await doFetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = (await res.json()) as { id?: string; email?: string; phone?: string };
  return u.id ? { id: u.id, email: u.email || undefined, phone: u.phone || undefined } : null;
}

/** What a payment is for: an order, a ticket booking, or a dues charge (dues_checkout). */
export type Purpose = 'order' | 'ticket' | 'dues';
export type ClaimedRefund = { id: string; reference: string; transaction_reference: string; amount_kobo: number; attempts: number };
export type ClaimedPayout = { id: string; reference: string; amount_kobo: number; recipient_code: string; party_type: 'runner' | 'vendor'; party_id: string };
export type PendingEvent = { id: number; event: string; payload: Record<string, unknown> };

/** Server-only actions (service role). */
export type PaymentsDb = {
  startPayment(user: string, purpose: Purpose, id: string, reference: string): Promise<{ payment_id: string; amount_kobo: number }>;
  abandonPayment(reference: string): Promise<void>;
  chargeSucceeded(reference: string, amountKobo: number, raw: unknown): Promise<string>;
  paymentFor(user: string, reference: string): Promise<{ status: string; purpose: Purpose; purpose_id: string; amount_kobo: number } | null>;
  logEvent(event: string, reference: string | null, fingerprint: string, payload: unknown): Promise<{ id: number; fresh: boolean; processed: boolean }>;
  finishEvent(id: number, outcome: string | null, error?: string): Promise<void>;
  pendingEvents(limit: number): Promise<PendingEvent[]>;
  claimRefunds(limit: number): Promise<ClaimedRefund[]>;
  refundSent(id: string, providerRefundId: string, status: string): Promise<void>;
  refundSendFailed(id: string, error: string, permanent: boolean): Promise<void>;
  refundUpdate(transactionReference: string | null, refundReference: string | null, status: string, raw: unknown): Promise<string>;
  canManagePayouts(user: string, partyType: string, partyId: string): Promise<boolean>;
  savePayoutAccount(a: { user: string; partyType: string; partyId: string; bankCode: string; bankName: string; last4: string; accountName: string; recipientCode: string }): Promise<void>;
  claimPayouts(limit: number, only?: string): Promise<ClaimedPayout[]>;
  payoutSent(id: string, transferCode: string, status: string): Promise<void>;
  payoutSendFailed(id: string, error: string, permanent: boolean): Promise<void>;
  payoutResult(reference: string, status: string, reason: string | null, raw: unknown): Promise<string>;
};

const num = (v: unknown) => Number(v);

export function paymentsDb(rpc: Rpc): PaymentsDb {
  return {
    async startPayment(user, purpose, id, reference) {
      const [row] = await rpc<{ payment_id: string; amount_kobo: number }[]>('start_payment', { p_user: user, p_purpose: purpose, p_purpose_id: id, p_reference: reference });
      return { payment_id: row.payment_id, amount_kobo: num(row.amount_kobo) };
    },
    abandonPayment: (reference) => rpc('abandon_payment', { p_reference: reference }),
    chargeSucceeded: (reference, amountKobo, raw) => rpc('charge_succeeded', { p_reference: reference, p_amount_kobo: amountKobo, p_raw: raw }),
    async paymentFor(user, reference) {
      const [row] = await rpc<{ status: string; purpose: Purpose; purpose_id: string; amount_kobo: number }[]>('payment_for', { p_user: user, p_reference: reference });
      return row ? { ...row, amount_kobo: num(row.amount_kobo) } : null;
    },
    async logEvent(event, reference, fingerprint, payload) {
      const [row] = await rpc<{ id: number; fresh: boolean; processed: boolean }[]>('log_paystack_event', { p_event: event, p_reference: reference, p_fingerprint: fingerprint, p_payload: payload });
      return { id: num(row.id), fresh: row.fresh, processed: row.processed };
    },
    finishEvent: (id, outcome, error) => rpc('finish_paystack_event', { p_id: id, p_outcome: outcome, p_error: error ?? null }),
    pendingEvents: async (limit) => (await rpc<PendingEvent[]>('pending_paystack_events', { p_limit: limit })).map((e) => ({ ...e, id: num(e.id) })),
    claimRefunds: async (limit) => (await rpc<ClaimedRefund[]>('claim_refunds', { p_limit: limit })).map((r) => ({ ...r, amount_kobo: num(r.amount_kobo) })),
    refundSent: (id, providerRefundId, status) => rpc('refund_sent', { p_id: id, p_provider_refund_id: providerRefundId, p_status: status }),
    refundSendFailed: (id, error, permanent) => rpc('refund_send_failed', { p_id: id, p_error: error, p_permanent: permanent }),
    refundUpdate: (transactionReference, refundReference, status, raw) =>
      rpc('refund_update', { p_transaction_reference: transactionReference, p_refund_reference: refundReference, p_status: status, p_raw: raw }),
    canManagePayouts: (user, partyType, partyId) => rpc('can_manage_payouts', { p_user: user, p_party_type: partyType, p_party_id: partyId }),
    savePayoutAccount: (a) =>
      rpc('save_payout_account', {
        p_user: a.user,
        p_party_type: a.partyType,
        p_party_id: a.partyId,
        p_bank_code: a.bankCode,
        p_bank_name: a.bankName,
        p_account_last4: a.last4,
        p_account_name: a.accountName,
        p_recipient_code: a.recipientCode,
      }),
    claimPayouts: async (limit, only) => (await rpc<ClaimedPayout[]>('claim_payouts', { p_limit: limit, p_only: only ?? null })).map((p) => ({ ...p, amount_kobo: num(p.amount_kobo) })),
    payoutSent: (id, transferCode, status) => rpc('payout_sent', { p_id: id, p_transfer_code: transferCode, p_status: status }),
    payoutSendFailed: (id, error, permanent) => rpc('payout_send_failed', { p_id: id, p_error: error, p_permanent: permanent }),
    payoutResult: (reference, status, reason, raw) => rpc('payout_result', { p_reference: reference, p_status: status, p_reason: reason, p_raw: raw }),
  };
}

/** Actions that run as the signed-in user, so the database's own checks (auth.uid()) apply. */
export type UserDb = {
  availableBalance(partyType: string, partyId: string): Promise<number>;
  requestPayout(partyType: string, partyId: string, amountKobo: number): Promise<string>;
};

export function userDb(rpc: Rpc): UserDb {
  return {
    availableBalance: async (partyType, partyId) => num(await rpc('available_balance', { p_party_type: partyType, p_party_id: partyId })),
    requestPayout: (partyType, partyId, amountKobo) => rpc('request_payout', { p_party_type: partyType, p_party_id: partyId, p_amount_kobo: amountKobo }),
  };
}
