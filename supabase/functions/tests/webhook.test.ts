// The webhook end to end with fixtures: valid, tampered, duplicate, wrong amount, refunds and
// transfers, a database outage, and the event log keeping no card tokens or emails.

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { PAYSTACK_WEBHOOK_IPS } from '../_shared/config.ts';
import { handleEvent, receiveWebhook, redactEvent } from '../_shared/events.ts';
import { signWithSecretKey, signWithSigningSecret } from '../_shared/signature.ts';
import { fakeDb, fakeLog, fakePaystack, fixture, fixtureJson } from './fakes.ts';

const SK = 'sk_test_0123456789abcdef0123456789abcdef01234567';
const REF = 'CH-ORD-MIZ1K2-0A1B2C3D4E5F';
const cfg = { secretKey: SK, webhookSecrets: [] as string[], requireSigningSecret: false, enforceWebhookIps: false, webhookIps: PAYSTACK_WEBHOOK_IPS };

async function post(raw: Uint8Array, headers: Record<string, string> = {}) {
  return new Request('https://example.supabase.co/functions/v1/paystack-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-paystack-signature': await signWithSecretKey(raw, SK), ...headers },
    body: raw,
  });
}

function setup(amount = 510000) {
  const db = fakeDb({ payments: [{ reference: REF, payer: 'ada', purpose: 'order', purposeId: 'o1', amount, status: 'pending' }] });
  const paystack = fakePaystack({ charges: { [REF]: { amountKobo: 510000 } } });
  const log = fakeLog();
  const work: Promise<unknown>[] = [];
  const run = async (req: Request, c = cfg) => {
    const res = await receiveWebhook(req, { db, paystack, log }, c, (p) => work.push(p));
    await Promise.all(work.splice(0));
    return res;
  };
  return { db, paystack, log, run };
}

describe('paystack-webhook', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });

  it('a valid charge.success is verified with Paystack and recorded', async () => {
    const res = await s.run(await post(fixture('charge.success')));
    assert.equal(res.status, 200);
    assert.deepEqual(s.paystack.calls.map((c) => c[0]), ['verify']);
    const charge = s.db.calls.find((c) => c[0] === 'chargeSucceeded')!;
    assert.equal(charge[1], REF);
    assert.equal(charge[2], 510000);
    assert.equal(s.db.payments.get(REF)!.status, 'success');
    assert.equal(s.db.calls.find((c) => c[0] === 'finishEvent')![2], 'recorded');
  });

  it('the stored event keeps no card token, email or phone', async () => {
    await s.run(await post(fixture('charge.success')));
    const stored = JSON.stringify(s.db.calls.find((c) => c[0] === 'logEvent')![4]);
    for (const secret of ['AUTH_8dfhjjdt', 'ada@example.com', '+2348000000001', 'SIG_', '408408']) assert.ok(!stored.includes(secret), secret);
    assert.ok(stored.includes(REF));
  });

  it('a tampered body is refused with 401 and nothing is stored', async () => {
    const raw = fixture('charge.success');
    const sig = await signWithSecretKey(raw, SK);
    const tampered = new TextEncoder().encode(new TextDecoder().decode(raw).replace('510000', '10000'));
    const res = await s.run(await post(tampered, { 'x-paystack-signature': sig }));
    assert.equal(res.status, 401);
    assert.equal(s.db.calls.length, 0);
    assert.equal(s.paystack.calls.length, 0);
    assert.equal(s.log.lines.at(-1)!.level, 'warn');
  });

  it('an unsigned request is refused', async () => {
    const res = await s.run(new Request('https://x/paystack-webhook', { method: 'POST', body: fixture('charge.success') }));
    assert.equal(res.status, 401);
  });

  it('a signing-secret signature works once configured', async () => {
    const raw = fixture('charge.success');
    const now = Math.floor(Date.now() / 1000);
    const req = await post(raw, { 'paystack-signature': await signWithSigningSecret(raw, 'whsec_abc', 'whk_1', now) });
    const res = await s.run(req, { ...cfg, webhookSecrets: ['whsec_abc'] });
    assert.equal(res.status, 200);
  });

  it('the same delivery twice is processed once', async () => {
    await s.run(await post(fixture('charge.success')));
    const res = await s.run(await post(fixture('charge.success')));
    assert.equal(res.status, 200);
    assert.equal(s.paystack.calls.filter((c) => c[0] === 'verify').length, 1);
    assert.equal(s.db.calls.filter((c) => c[0] === 'chargeSucceeded').length, 1);
  });

  it('a resent event with a new body is harmless (the charge is already recorded)', async () => {
    await s.run(await post(fixture('charge.success')));
    const resent = new TextEncoder().encode(new TextDecoder().decode(fixture('charge.success')).replace('"domain": "test"', '"domain": "test" '));
    await s.run(await post(resent));
    assert.equal(s.db.calls.filter((c) => c[0] === 'finishEvent').at(-1)![2], 'duplicate');
  });

  it('a charge for the wrong amount is not recorded as paid', async () => {
    s = setup(999999); // the order costs ₦9,999.99 but Paystack charged ₦5,100
    await s.run(await post(fixture('charge.success')));
    assert.equal(s.db.calls.find((c) => c[0] === 'finishEvent')![2], 'amount_mismatch');
    assert.equal(s.db.payments.get(REF)!.status, 'failed');
  });

  it('the amount comes from Verify Transaction, not the webhook body', async () => {
    const db = fakeDb({ payments: [{ reference: REF, payer: 'ada', purpose: 'order', purposeId: 'o1', amount: 510000, status: 'pending' }] });
    const paystack = fakePaystack({ charges: { [REF]: { amountKobo: 100 } } });
    const work: Promise<unknown>[] = [];
    await receiveWebhook(await post(fixture('charge.success')), { db, paystack, log: fakeLog() }, cfg, (p) => work.push(p));
    await Promise.all(work);
    assert.equal(db.calls.find((c) => c[0] === 'chargeSucceeded')![2], 100);
    assert.equal(db.payments.get(REF)!.status, 'failed');
  });

  it('a charge Paystack doesn’t confirm as successful is not recorded', async () => {
    const paystack = fakePaystack({ charges: { [REF]: { status: 'abandoned' } } });
    const outcome = await handleEvent(fixtureJson('charge.success'), { db: s.db, paystack, log: fakeLog() });
    assert.equal(outcome, 'not_successful:abandoned');
    assert.equal(s.db.calls.filter((c) => c[0] === 'chargeSucceeded').length, 0);
  });

  it('a charge in another currency is not recorded', async () => {
    const paystack = fakePaystack({ charges: { [REF]: { currency: 'USD' } } });
    assert.equal(await handleEvent(fixtureJson('charge.success'), { db: s.db, paystack, log: fakeLog() }), 'wrong_currency');
  });

  it('if the event can’t be stored, Paystack is asked to send it again', async () => {
    s.db.failNextLog();
    const res = await s.run(await post(fixture('charge.success')));
    assert.equal(res.status, 503);
  });

  it('if processing fails, the event stays for the worker to retry', async () => {
    const paystack = fakePaystack({
      verify: async () => {
        throw new Error('Paystack timeout');
      },
    });
    const work: Promise<unknown>[] = [];
    const res = await receiveWebhook(await post(fixture('charge.success')), { db: s.db, paystack, log: fakeLog() }, cfg, (p) => work.push(p));
    await Promise.all(work);
    assert.equal(res.status, 200);
    const finish = s.db.calls.find((c) => c[0] === 'finishEvent')!;
    assert.equal(finish[2], null);
    assert.match(String(finish[3]), /timeout/);
  });

  it('refund.processed marks the refund by its transaction and refund references', async () => {
    await s.run(await post(fixture('refund.processed')));
    const call = s.db.calls.find((c) => c[0] === 'refundUpdate')!;
    assert.deepEqual(call.slice(1, 4), [REF, 'rf_5b1f0c2e9d8a4b7c6e5f4a3b2c1d0e9f', 'processed']);
  });

  for (const status of ['success', 'failed', 'reversed']) {
    it(`transfer.${status} updates the payout`, async () => {
      await s.run(await post(fixture(`transfer.${status}`)));
      const call = s.db.calls.find((c) => c[0] === 'payoutResult')!;
      assert.equal(call[1], 'po_3a1e9c7b5d2f4e6a8b0c1d2e3f4a5b6c');
      assert.equal(call[2], status);
      if (status !== 'success') assert.equal(call[3], 'Account closed');
    });
  }

  it('other events are acknowledged and ignored', async () => {
    const raw = new TextEncoder().encode(JSON.stringify({ event: 'subscription.create', data: { id: 1 } }));
    const res = await s.run(await post(raw));
    assert.equal(res.status, 200);
    assert.equal(s.db.calls.find((c) => c[0] === 'finishEvent')![2], 'ignored');
  });

  it('can refuse addresses Paystack doesn’t send from', async () => {
    const strict = { ...cfg, enforceWebhookIps: true };
    assert.equal((await s.run(await post(fixture('charge.success'), { 'x-forwarded-for': '203.0.113.9' }), strict)).status, 403);
    assert.equal((await s.run(await post(fixture('charge.success'), { 'x-forwarded-for': `${PAYSTACK_WEBHOOK_IPS[0]}, 10.0.0.1` }), strict)).status, 200);
  });

  it('only POST is accepted', async () => {
    assert.equal((await s.run(new Request('https://x/paystack-webhook'))).status, 405);
  });
});

describe('redactEvent', () => {
  it('drops tokens and personal details at any depth', () => {
    assert.deepEqual(redactEvent({ a: { email: 'x', authorization_code: 'y', last4: '4081' }, b: [{ account_number: '0123456789', bank_code: '058' }] }), {
      a: { last4: '4081' },
      b: [{ bank_code: '058' }],
    });
  });
});
