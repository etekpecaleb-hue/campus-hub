// paystack-initialize and paystack-verify.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { initializePayment, newReference, payerEmail, verifyPayment } from '../_shared/charges.ts';
import { HttpError } from '../_shared/http.ts';
import { PaystackError } from '../_shared/paystack.ts';
import { fakeDb, fakeLog, fakePaystack } from './fakes.ts';

const ORDER = '6f1c1d64-6a8b-4c33-9a43-5a2c1f0e9b10';
const ada = { id: '00000000-0000-0000-0000-00000000000a', phone: '+2348000000001' };
const deps = (over: Partial<Parameters<typeof initializePayment>[2]> = {}) => ({ db: fakeDb(), paystack: fakePaystack(), log: fakeLog(), emailDomain: 'pay.example.com', ...over });

const rejects = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: unknown) => e instanceof HttpError && e.code === code);

describe('paystack-initialize', () => {
  it('charges what the database says, with a fresh reference', async () => {
    const d = deps();
    const res = await initializePayment(ada, { purpose: 'order', id: ORDER, amount: 1 }, d);
    assert.equal(res.amountKobo, 510000);
    assert.equal(res.accessCode, 'abc123');
    const [, input] = d.paystack.calls.find((c) => c[0] === 'initialize') as [string, Record<string, unknown>];
    assert.equal(input.amountKobo, 510000); // the phone's "amount: 1" is ignored
    assert.match(String(input.reference), /^CH-ORD-[0-9A-Z]+-[0-9A-F]{12}$/);
    assert.deepEqual(input.channels, ['card', 'bank_transfer', 'ussd']);
    assert.deepEqual((input.metadata as Record<string, unknown>).purpose_id, ORDER);
  });

  it('opens on the method picked in the app', async () => {
    const d = deps();
    await initializePayment(ada, { purpose: 'ticket', id: ORDER, method: 'transfer' }, d);
    const [, input] = d.paystack.calls[0] as [string, Record<string, unknown>];
    assert.deepEqual(input.channels, ['bank_transfer']);
    assert.match(String(input.reference), /^CH-TKT-/);
  });

  it('passes the return address so the native browser comes back to the app', async () => {
    const d = deps({ callbackUrl: 'https://pay.example.com/return' });
    await initializePayment(ada, { purpose: 'order', id: ORDER }, d);
    const [, input] = d.paystack.calls[0] as [string, Record<string, unknown>];
    assert.equal(input.callbackUrl, 'https://pay.example.com/return');
    assert.equal((input.metadata as Record<string, unknown>).cancel_action, 'https://pay.example.com/return');
  });

  it('pays dues too, through the member’s dues charge', async () => {
    const d = deps();
    const res = await initializePayment(ada, { purpose: 'dues', id: ORDER }, d);
    assert.equal(res.amountKobo, 510000);
    assert.match(res.reference, /^CH-DUE-[0-9A-Z]+-[0-9A-F]{12}$/);
    const [, input] = d.paystack.calls[0] as [string, Record<string, unknown>];
    assert.equal((input.metadata as Record<string, unknown>).purpose, 'dues');
  });

  it('refuses anything but an order, ticket or dues charge id', async () => {
    await rejects(initializePayment(ada, { purpose: 'listing', id: ORDER }, deps()), 'bad_purpose');
    await rejects(initializePayment(ada, { purpose: 'toString', id: ORDER }, deps()), 'bad_purpose');
    await rejects(initializePayment(ada, { purpose: 'order', id: 'CH-2291' }, deps()), 'bad_id');
  });

  it('gives up cleanly when Paystack can’t start the transaction', async () => {
    const d = deps({
      paystack: fakePaystack({
        initialize: async () => {
          throw new PaystackError('Invalid key', 401);
        },
      }),
    });
    await assert.rejects(initializePayment(ada, { purpose: 'order', id: ORDER }, d), PaystackError);
    const ref = d.db.calls.find((c) => c[0] === 'startPayment')![4] as string;
    assert.equal(d.db.payments.get(ref)!.status, 'failed');
  });

  it('uses a stable address on our domain for phone sign-ins', () => {
    assert.equal(payerEmail({ id: 'u1', email: 'ada@example.com' }), 'ada@example.com');
    assert.equal(payerEmail({ id: 'u1' }, 'pay.example.com'), 'u1@pay.example.com');
    assert.throws(() => payerEmail({ id: 'u1' }), HttpError);
  });

  it('references are unique and use only characters Paystack allows', () => {
    const refs = new Set(Array.from({ length: 200 }, () => newReference('order')));
    assert.equal(refs.size, 200);
    for (const r of refs) assert.match(r, /^[A-Za-z0-9.=-]+$/);
  });
});

describe('paystack-verify', () => {
  const REF = 'CH-ORD-TEST-000000000001';
  const seeded = (status = 'pending') => fakeDb({ payments: [{ reference: REF, payer: ada.id, purpose: 'order', purposeId: ORDER, amount: 510000, status }] });

  it('a pending payment is checked with Paystack and recorded', async () => {
    const db = seeded();
    const paystack = fakePaystack({ charges: { [REF]: { amountKobo: 510000 } } });
    assert.deepEqual(await verifyPayment(ada, { reference: REF }, { db, paystack, log: fakeLog() }), { status: 'success', purpose: 'order', id: ORDER });
  });

  it('still pending while the student hasn’t finished', async () => {
    const paystack = fakePaystack({ charges: { [REF]: { status: 'ongoing' } } });
    assert.equal((await verifyPayment(ada, { reference: REF }, { db: seeded(), paystack, log: fakeLog() })).status, 'pending');
  });

  it('a recorded payment doesn’t call Paystack again', async () => {
    const paystack = fakePaystack();
    assert.equal((await verifyPayment(ada, { reference: REF }, { db: seeded('success'), paystack, log: fakeLog() })).status, 'success');
    assert.equal(paystack.calls.length, 0);
  });

  it('nobody can check someone else’s payment', async () => {
    await rejects(verifyPayment({ id: 'someone-else' }, { reference: REF }, { db: seeded(), paystack: fakePaystack(), log: fakeLog() }), 'not_found');
  });
});
