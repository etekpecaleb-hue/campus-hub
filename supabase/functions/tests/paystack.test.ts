// The Paystack client against a fake fetch: request shapes, idempotent refunds, and which
// errors count as permanent.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadConfig } from '../_shared/config.ts';
import { paystackApi, PaystackError } from '../_shared/paystack.ts';

type Seen = { url: string; method: string; headers: Record<string, string>; body: unknown };

function fakeFetch(answer: (req: Seen) => { status: number; body?: unknown } | Promise<{ status: number; body?: unknown }>) {
  const seen: Seen[] = [];
  const doFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const req: Seen = { url: String(input), method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    seen.push(req);
    const { status, body } = await answer(req);
    return new Response(body === undefined ? '' : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { seen, doFetch };
}

const SK = 'sk_test_abc';

describe('Paystack client', () => {
  it('initializes in naira with the secret key, channels and metadata', async () => {
    const f = fakeFetch(() => ({ status: 200, body: { status: true, data: { authorization_url: 'https://checkout.paystack.com/x', access_code: 'x', reference: 'R1' } } }));
    const api = paystackApi({ secretKey: SK, fetch: f.doFetch });
    const res = await api.initialize({ email: 'a@b.c', amountKobo: 510000, reference: 'R1', channels: ['card', 'ussd'], metadata: { purpose: 'order' } });
    assert.deepEqual(res, { authorizationUrl: 'https://checkout.paystack.com/x', accessCode: 'x', reference: 'R1' });
    assert.equal(f.seen[0].url, 'https://api.paystack.co/transaction/initialize');
    assert.equal(f.seen[0].headers.Authorization, `Bearer ${SK}`);
    assert.deepEqual(f.seen[0].body, { email: 'a@b.c', amount: 510000, currency: 'NGN', reference: 'R1', channels: ['card', 'ussd'], metadata: { purpose: 'order' } });
  });

  it('a repeated refund reference returns the refund Paystack already has', async () => {
    const f = fakeFetch((req) =>
      req.method === 'POST'
        ? { status: 409, body: { status: false, message: 'A refund with reference rf_1 already exists' } }
        : { status: 200, body: { status: true, data: [{ id: 77, status: 'processed' }] } },
    );
    const res = await paystackApi({ secretKey: SK, fetch: f.doFetch }).refund({ transaction: 'T1', amountKobo: 100, reference: 'rf_1' });
    assert.deepEqual(res, { id: '77', status: 'processed' });
    assert.equal(f.seen[1].url, 'https://api.paystack.co/refund?reference=rf_1');
  });

  it('4xx answers are permanent; 5xx, 429 and network errors are not', async () => {
    for (const [status, permanent] of [[400, true], [401, true], [422, true], [429, false], [500, false], [502, false]] as const) {
      const f = fakeFetch(() => ({ status, body: { status: false, message: 'nope' } }));
      await assert.rejects(paystackApi({ secretKey: SK, fetch: f.doFetch }).verify('R1'), (e: unknown) => e instanceof PaystackError && e.permanent === permanent);
    }
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await assert.rejects(paystackApi({ secretKey: SK, fetch: down }).verify('R1'), (e: unknown) => e instanceof PaystackError && !e.permanent);
  });

  it('verifyTransfer returns null for an unknown reference', async () => {
    const f = fakeFetch(() => ({ status: 404, body: { status: false, message: 'Transfer not found' } }));
    assert.equal(await paystackApi({ secretKey: SK, fetch: f.doFetch }).verifyTransfer('po_x'), null);
  });

  it('lists every active bank across pages, once each', async () => {
    const f = fakeFetch((req) =>
      req.url.includes('next=')
        ? { status: 200, body: { status: true, data: [{ name: 'Zenith Bank', code: '057', active: true }, { name: 'Old Bank', code: '999', active: false }], meta: { next: null } } }
        : { status: 200, body: { status: true, data: [{ name: 'Access Bank', code: '044', active: true }, { name: 'Access Bank (Diamond)', code: '044', active: true }], meta: { next: 'cursor1' } } },
    );
    assert.deepEqual(await paystackApi({ secretKey: SK, fetch: f.doFetch }).listBanks(), [
      { name: 'Access Bank', code: '044' },
      { name: 'Zenith Bank', code: '057' },
    ]);
  });
});

describe('configuration', () => {
  const base: Record<string, string> = { SUPABASE_URL: 'https://x.supabase.co/', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', PAYSTACK_SECRET_KEY: 'sk_test_abc' };
  const load = (extra: Record<string, string> = {}) => loadConfig((k) => ({ ...base, ...extra })[k]);

  it('runs in test mode with a test key', () => {
    const cfg = load();
    assert.equal(cfg.mode, 'test');
    assert.equal(cfg.supabaseUrl, 'https://x.supabase.co');
  });
  it('a live key does nothing without PAYSTACK_LIVE=true', () => {
    assert.throws(() => load({ PAYSTACK_SECRET_KEY: 'sk_live_abc' }), /PAYSTACK_LIVE/);
    assert.equal(load({ PAYSTACK_SECRET_KEY: 'sk_live_abc', PAYSTACK_LIVE: 'true' }).mode, 'live');
  });
  it('refuses a public key or a missing secret', () => {
    assert.throws(() => load({ PAYSTACK_SECRET_KEY: 'pk_test_abc' }), /sk_test_/);
    assert.throws(() => loadConfig((k) => ({ ...base, SUPABASE_URL: '' })[k]), /SUPABASE_URL/);
  });
  it('reads signing secrets for rotation', () => {
    assert.deepEqual(load({ PAYSTACK_WEBHOOK_SECRET: 'whsec_a, whsec_b' }).webhookSecrets, ['whsec_a', 'whsec_b']);
    assert.throws(() => load({ PAYSTACK_WEBHOOK_SECRET: 'sk_test_oops' }), /whsec_/);
  });
});
