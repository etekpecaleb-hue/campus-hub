// In-memory stand-ins for the database and Paystack, so the handlers can be tested in Node
// without a network. The SQL rules themselves are tested on real Postgres by `npm run db:test`;
// the fake database only mirrors their outcomes closely enough to drive the handlers.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ClaimedPayout, ClaimedRefund, PaymentsDb, UserDb } from '../_shared/db.ts';
import type { Log } from '../_shared/log.ts';
import { PaystackError, type PaystackApi, type VerifiedCharge } from '../_shared/paystack.ts';

const here = dirname(fileURLToPath(import.meta.url));

/** A fixture's exact bytes (signatures are over bytes, so never re-serialise). */
export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(here, 'fixtures', `${name}.json`)));
}
export function fixtureJson(name: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(fixture(name)));
}

export type Call = [string, ...unknown[]];

export function fakeLog(): Log & { lines: { level: string; message: string; fields?: Record<string, unknown> }[] } {
  const lines: { level: string; message: string; fields?: Record<string, unknown> }[] = [];
  const log = ((level, message, fields) => {
    lines.push({ level, message, fields });
  }) as Log & { lines: typeof lines };
  log.lines = lines;
  return log;
}

type Payment = { reference: string; payer: string; purpose: 'order' | 'ticket'; purposeId: string; amount: number; status: string };

export function fakeDb(seed: { payments?: Payment[]; refunds?: ClaimedRefund[]; payouts?: ClaimedPayout[]; managers?: string[] } = {}) {
  const calls: Call[] = [];
  const payments = new Map<string, Payment>((seed.payments ?? []).map((p) => [p.reference, { ...p }]));
  const events = new Map<string, { id: number; processed: boolean; outcome?: string | null; error?: string; payload: unknown; event: string }>();
  let nextId = 1;
  let failLog = false;

  const db: PaymentsDb & { calls: Call[]; payments: Map<string, Payment>; events: typeof events; failNextLog(): void } = {
    calls,
    payments,
    events,
    failNextLog() {
      failLog = true;
    },
    async startPayment(user, purpose, id, reference) {
      calls.push(['startPayment', user, purpose, id, reference]);
      if (id === '00000000-0000-0000-0000-0000000000ff') throw Object.assign(new Error('not_yours'), { name: 'DbError' });
      payments.set(reference, { reference, payer: user, purpose, purposeId: id, amount: 510000, status: 'pending' });
      return { payment_id: 'pay-1', amount_kobo: 510000 };
    },
    async abandonPayment(reference) {
      calls.push(['abandonPayment', reference]);
      const p = payments.get(reference);
      if (p && p.status === 'pending') p.status = 'failed';
    },
    async chargeSucceeded(reference, amount, raw) {
      calls.push(['chargeSucceeded', reference, amount, raw]);
      const p = payments.get(reference);
      if (!p) return 'unknown_reference';
      if (p.status === 'success' || p.status === 'refunded') return 'duplicate';
      if (p.amount !== amount) {
        p.status = 'failed';
        return 'amount_mismatch';
      }
      p.status = 'success';
      return 'recorded';
    },
    async paymentFor(user, reference) {
      calls.push(['paymentFor', user, reference]);
      const p = payments.get(reference);
      return p && p.payer === user ? { status: p.status, purpose: p.purpose, purpose_id: p.purposeId, amount_kobo: p.amount } : null;
    },
    async logEvent(event, reference, fingerprint, payload) {
      calls.push(['logEvent', event, reference, fingerprint, payload]);
      if (failLog) {
        failLog = false;
        throw new Error('database unavailable');
      }
      const existing = events.get(fingerprint);
      if (existing) return { id: existing.id, fresh: false, processed: existing.processed };
      const id = nextId++;
      events.set(fingerprint, { id, processed: false, payload, event });
      return { id, fresh: true, processed: false };
    },
    async finishEvent(id, outcome, error) {
      calls.push(['finishEvent', id, outcome, error]);
      for (const e of events.values()) if (e.id === id) Object.assign(e, { processed: !error, outcome, error });
    },
    async pendingEvents() {
      calls.push(['pendingEvents']);
      return [...events.values()].filter((e) => !e.processed).map((e) => ({ id: e.id, event: e.event, payload: e.payload as Record<string, unknown> }));
    },
    async claimRefunds() {
      calls.push(['claimRefunds']);
      return seed.refunds?.splice(0) ?? [];
    },
    async refundSent(id, providerId, status) {
      calls.push(['refundSent', id, providerId, status]);
    },
    async refundSendFailed(id, error, permanent) {
      calls.push(['refundSendFailed', id, error, permanent]);
    },
    async refundUpdate(transactionReference, refundReference, status, raw) {
      calls.push(['refundUpdate', transactionReference, refundReference, status, raw]);
      return status === 'processed' ? 'processed' : status;
    },
    async canManagePayouts(user, partyType, partyId) {
      calls.push(['canManagePayouts', user, partyType, partyId]);
      return (seed.managers ?? []).includes(`${user}:${partyType}:${partyId}`);
    },
    async savePayoutAccount(a) {
      calls.push(['savePayoutAccount', a]);
    },
    async claimPayouts(limit, only) {
      calls.push(['claimPayouts', limit, only]);
      const all = seed.payouts ?? [];
      const picked = only ? all.filter((p) => p.id === only) : all.slice(0, limit);
      seed.payouts = all.filter((p) => !picked.includes(p));
      return picked;
    },
    async payoutSent(id, transferCode, status) {
      calls.push(['payoutSent', id, transferCode, status]);
    },
    async payoutSendFailed(id, error, permanent) {
      calls.push(['payoutSendFailed', id, error, permanent]);
    },
    async payoutResult(reference, status, reason, raw) {
      calls.push(['payoutResult', reference, status, reason, raw]);
      return status === 'success' ? 'paid' : status;
    },
  };
  return db;
}

type Overrides = Partial<{ [K in keyof PaystackApi]: PaystackApi[K] }>;

/** Paystack, answering as configured; every call is recorded. */
export function fakePaystack(over: Overrides & { charges?: Record<string, Partial<VerifiedCharge>> } = {}) {
  const calls: Call[] = [];
  const api: PaystackApi & { calls: Call[] } = {
    calls,
    async initialize(input) {
      calls.push(['initialize', input]);
      return over.initialize ? over.initialize(input) : { authorizationUrl: 'https://checkout.paystack.com/abc123', accessCode: 'abc123', reference: input.reference };
    },
    async verify(reference) {
      calls.push(['verify', reference]);
      if (over.verify) return over.verify(reference);
      const c = over.charges?.[reference];
      if (!c) throw new PaystackError('Transaction reference not found', 400);
      return { status: 'success', amountKobo: 510000, currency: 'NGN', reference, raw: { reference, status: 'success', amount: c.amountKobo ?? 510000 }, ...c };
    },
    async refund(input) {
      calls.push(['refund', input]);
      return over.refund ? over.refund(input) : { id: '3018284', status: 'pending' };
    },
    async listBanks() {
      calls.push(['listBanks']);
      return over.listBanks ? over.listBanks() : [{ name: 'Access Bank', code: '044' }, { name: 'Guaranty Trust Bank', code: '058' }];
    },
    async resolveAccount(accountNumber, bankCode) {
      calls.push(['resolveAccount', accountNumber, bankCode]);
      return over.resolveAccount ? over.resolveAccount(accountNumber, bankCode) : { accountName: 'EMEKA OKAFOR' };
    },
    async createRecipient(input) {
      calls.push(['createRecipient', input]);
      return over.createRecipient ? over.createRecipient(input) : { recipientCode: 'RCP_test123' };
    },
    async transfer(input) {
      calls.push(['transfer', input]);
      return over.transfer ? over.transfer(input) : { transferCode: 'TRF_test123', status: 'pending' };
    },
    async verifyTransfer(reference) {
      calls.push(['verifyTransfer', reference]);
      return over.verifyTransfer ? over.verifyTransfer(reference) : null;
    },
  };
  return api;
}

export function fakeUserDb(balance: number) {
  const calls: Call[] = [];
  const db: UserDb & { calls: Call[] } = {
    calls,
    async availableBalance(partyType, partyId) {
      calls.push(['availableBalance', partyType, partyId]);
      return balance;
    },
    async requestPayout(partyType, partyId, amount) {
      calls.push(['requestPayout', partyType, partyId, amount]);
      return 'payout-1';
    },
  };
  return db;
}
