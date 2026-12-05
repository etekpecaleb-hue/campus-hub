// paystack-worker (refunds, transfers, event retries), payout-account and payout-request.

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { HttpError } from '../_shared/http.ts';
import { PaystackError } from '../_shared/paystack.ts';
import { clearBankCache, payoutAccount, requestPayout, sendPayout } from '../_shared/payouts.ts';
import { sendRefunds } from '../_shared/refunds.ts';
import { runWorker } from '../_shared/worker.ts';
import { fakeDb, fakeLog, fakePaystack, fakeUserDb, fixtureJson } from './fakes.ts';

const refund = (id: string) => ({ id, reference: `rf_${id.padStart(32, '0')}`, transaction_reference: `CH-ORD-${id}`, amount_kobo: 510000, attempts: 1 });
const payout = (id: string) => ({ id, reference: `po_${id.padStart(32, '0')}`, amount_kobo: 42500, recipient_code: 'RCP_emeka', party_type: 'runner' as const, party_id: 'emeka' });

describe('refunds', () => {
  it('each queued refund goes to Paystack with our own reference and the original charge', async () => {
    const db = fakeDb({ refunds: [refund('1'), refund('2')] });
    const paystack = fakePaystack();
    assert.deepEqual(await sendRefunds({ db, paystack, log: fakeLog() }), { sent: 2, retry: 0, failed: 0 });
    assert.deepEqual(paystack.calls[0], ['refund', { transaction: 'CH-ORD-1', amountKobo: 510000, reference: refund('1').reference }]);
    assert.deepEqual(db.calls.filter((c) => c[0] === 'refundSent')[0], ['refundSent', '1', '3018284', 'pending']);
  });

  it('a timeout is retried later; a refusal waits for the team', async () => {
    const db = fakeDb({ refunds: [refund('1'), refund('2')] });
    let n = 0;
    const paystack = fakePaystack({
      refund: async () => {
        throw n++ === 0 ? new PaystackError('Paystack unreachable', 0) : new PaystackError('Transaction has been fully reversed', 400);
      },
    });
    assert.deepEqual(await sendRefunds({ db, paystack, log: fakeLog() }), { sent: 0, retry: 1, failed: 1 });
    assert.deepEqual(db.calls.filter((c) => c[0] === 'refundSendFailed').map((c) => c[3]), [false, true]);
  });
});

describe('transfers', () => {
  it('a requested payout is sent with its fixed reference', async () => {
    const db = fakeDb();
    const paystack = fakePaystack();
    assert.equal(await sendPayout(payout('1'), { db, paystack, log: fakeLog() }), 'processing');
    assert.deepEqual(paystack.calls[0], ['transfer', { amountKobo: 42500, recipient: 'RCP_emeka', reference: payout('1').reference, reason: 'Campus Hub payout' }]);
    assert.deepEqual(db.calls.at(-1), ['payoutSent', '1', 'TRF_test123', 'pending']);
  });

  it('test-mode transfers that succeed at once are marked paid', async () => {
    const paystack = fakePaystack({ transfer: async () => ({ transferCode: 'TRF_1', status: 'success' }) });
    assert.equal(await sendPayout(payout('1'), { db: fakeDb(), paystack, log: fakeLog() }), 'paid');
  });

  it('if the answer was lost but the transfer exists, it is not paid twice or refunded', async () => {
    const db = fakeDb();
    const paystack = fakePaystack({
      transfer: async () => {
        throw new PaystackError('Duplicate Transfer Reference', 400);
      },
      verifyTransfer: async () => ({ transferCode: 'TRF_existing', status: 'pending' }),
    });
    assert.equal(await sendPayout(payout('1'), { db, paystack, log: fakeLog() }), 'processing');
    assert.deepEqual(db.calls.at(-1), ['payoutSent', '1', 'TRF_existing', 'pending']);
    assert.equal(db.calls.filter((c) => c[0] === 'payoutSendFailed').length, 0);
  });

  it('a low Campus Hub balance is retried, never charged to the runner', async () => {
    const db = fakeDb();
    const paystack = fakePaystack({
      transfer: async () => {
        throw new PaystackError('Your balance is not enough to fulfil this request', 400);
      },
    });
    assert.equal(await sendPayout(payout('1'), { db, paystack, log: fakeLog() }), 'requested');
    assert.equal(db.calls.at(-1)![3], false);
  });

  it('a refused recipient fails the payout (the database returns the money)', async () => {
    const db = fakeDb();
    const paystack = fakePaystack({
      transfer: async () => {
        throw new PaystackError('Invalid transfer recipient', 400);
      },
    });
    assert.equal(await sendPayout(payout('1'), { db, paystack, log: fakeLog() }), 'failed');
    assert.equal(db.calls.at(-1)![3], true);
  });

  it('a transfer waiting for an OTP is flagged for the team', async () => {
    const log = fakeLog();
    const paystack = fakePaystack({ transfer: async () => ({ transferCode: 'TRF_1', status: 'otp' }) });
    await sendPayout(payout('1'), { db: fakeDb(), paystack, log });
    assert.ok(log.lines.some((l) => l.level === 'error' && /OTP/.test(l.message)));
  });
});

describe('paystack-worker', () => {
  it('retries stored events, sends refunds and payouts, and one failing job doesn’t stop the rest', async () => {
    const db = fakeDb({
      payments: [{ reference: 'CH-ORD-MIZ1K2-0A1B2C3D4E5F', payer: 'ada', purpose: 'order', purposeId: 'o1', amount: 510000, status: 'pending' }],
      payouts: [payout('1')],
    });
    await db.logEvent('charge.success', 'CH-ORD-MIZ1K2-0A1B2C3D4E5F', 'fp', fixtureJson('charge.success'));
    db.claimRefunds = async () => {
      throw new Error('database unavailable');
    };
    const paystack = fakePaystack({ charges: { 'CH-ORD-MIZ1K2-0A1B2C3D4E5F': {} } });
    const summary = await runWorker({ db, paystack, log: fakeLog() });
    assert.deepEqual(summary.events, { retried: 1, done: 1 });
    assert.deepEqual(summary.refunds, { error: 'database unavailable' });
    assert.deepEqual(summary.payouts, { paid: 0, processing: 1, requested: 0, failed: 0 });
    assert.equal(db.payments.get('CH-ORD-MIZ1K2-0A1B2C3D4E5F')!.status, 'success');
  });
});

describe('payout-account', () => {
  const emeka = { id: 'emeka' };
  const STORE = '30000000-0000-0000-0000-000000000001';
  beforeEach(() => clearBankCache());

  it('lists banks', async () => {
    const res = (await payoutAccount(emeka, { action: 'banks' }, { db: fakeDb(), paystack: fakePaystack(), log: fakeLog() })) as { banks: unknown[] };
    assert.equal(res.banks.length, 2);
  });

  it('confirms the account name with Paystack', async () => {
    const res = await payoutAccount(emeka, { action: 'resolve', bankCode: '058', accountNumber: '0123 456 789' }, { db: fakeDb(), paystack: fakePaystack(), log: fakeLog() });
    assert.deepEqual(res, { accountName: 'EMEKA OKAFOR' });
  });

  it('saves only the recipient code and last 4 digits, with the name Paystack confirmed', async () => {
    const db = fakeDb({ managers: ['emeka:runner:emeka'] });
    const res = await payoutAccount(emeka, { action: 'save', partyType: 'runner', partyId: 'someone-else', bankCode: '058', accountNumber: '0123456789' }, { db, paystack: fakePaystack(), log: fakeLog() });
    assert.deepEqual(res, { bankName: 'Guaranty Trust Bank', last4: '6789', accountName: 'EMEKA OKAFOR' });
    const [, saved] = db.calls.find((c) => c[0] === 'savePayoutAccount') as [string, Record<string, unknown>];
    assert.deepEqual(saved, { user: 'emeka', partyType: 'runner', partyId: 'emeka', bankCode: '058', bankName: 'Guaranty Trust Bank', last4: '6789', accountName: 'EMEKA OKAFOR', recipientCode: 'RCP_test123' });
    assert.ok(!JSON.stringify(saved).includes('0123456789'));
  });

  it('checks the caller may change the account before creating anything at Paystack', async () => {
    const paystack = fakePaystack();
    await assert.rejects(
      payoutAccount(emeka, { action: 'save', partyType: 'vendor', partyId: STORE, bankCode: '058', accountNumber: '0123456789' }, { db: fakeDb(), paystack, log: fakeLog() }),
      (e: unknown) => e instanceof HttpError && e.status === 403,
    );
    assert.equal(paystack.calls.length, 0);
  });

  it('a wrong account number gets a clear answer', async () => {
    const paystack = fakePaystack({
      resolveAccount: async () => {
        throw new PaystackError('Could not resolve account name', 422);
      },
    });
    await assert.rejects(
      payoutAccount(emeka, { action: 'resolve', bankCode: '058', accountNumber: '0000000000' }, { db: fakeDb(), paystack, log: fakeLog() }),
      (e: unknown) => e instanceof HttpError && e.code === 'account_not_found',
    );
    await assert.rejects(payoutAccount(emeka, { action: 'resolve', bankCode: '058', accountNumber: '12345' }, { db: fakeDb(), paystack, log: fakeLog() }), (e: unknown) => e instanceof HttpError && e.code === 'bad_account_number');
  });
});

describe('payout-request', () => {
  const emeka = { id: 'emeka' };

  it('withdraws everything available when no amount is sent, and sends it at once', async () => {
    const db = fakeDb({ payouts: [payout('payout-1')] });
    const asUser = fakeUserDb(42500);
    const res = await requestPayout(emeka, { partyType: 'runner', partyId: 'someone-else' }, { db, paystack: fakePaystack(), log: fakeLog(), asUser });
    assert.deepEqual(res, { payoutId: 'payout-1', amountKobo: 42500, status: 'processing' });
    assert.deepEqual(asUser.calls.at(-1), ['requestPayout', 'runner', 'emeka', 42500]); // always the runner's own balance
  });

  it('a payout to a just-changed account waits', async () => {
    const res = await requestPayout(emeka, { partyType: 'runner' }, { db: fakeDb(), paystack: fakePaystack(), log: fakeLog(), asUser: fakeUserDb(42500) });
    assert.equal(res.status, 'requested');
  });

  it('nothing to withdraw', async () => {
    await assert.rejects(
      requestPayout(emeka, { partyType: 'runner' }, { db: fakeDb(), paystack: fakePaystack(), log: fakeLog(), asUser: fakeUserDb(0) }),
      (e: unknown) => e instanceof HttpError && e.code === 'nothing_to_withdraw',
    );
  });
});
