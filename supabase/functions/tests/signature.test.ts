// Webhook signature checks: both of Paystack's schemes, with valid, tampered, expired and
// rotated signatures.   npm run payments:test

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { signWithSecretKey, signWithSigningSecret, verifySecretKeySignature, verifySigningSecretHeader, verifyWebhookSignature } from '../_shared/signature.ts';
import { fixture } from './fakes.ts';

const SK = 'sk_test_0123456789abcdef0123456789abcdef01234567';
const WHSEC = 'whsec_test_signing_secret_one';
const WHSEC_NEW = 'whsec_test_signing_secret_two';
const NOW = 1_796_000_000;

const tamper = (raw: Uint8Array) => {
  const copy = raw.slice();
  const i = new TextDecoder().decode(copy).indexOf('510000');
  copy[i] = '9'.charCodeAt(0); // 510000 → 910000
  return copy;
};

describe('x-paystack-signature (secret key)', () => {
  const raw = fixture('charge.success');

  it('accepts the signature Paystack would send', async () => {
    assert.equal(await verifySecretKeySignature(raw, await signWithSecretKey(raw, SK), SK), true);
  });
  it('accepts it in upper case too', async () => {
    assert.equal(await verifySecretKeySignature(raw, (await signWithSecretKey(raw, SK)).toUpperCase(), SK), true);
  });
  it('refuses a body changed after signing', async () => {
    assert.equal(await verifySecretKeySignature(tamper(raw), await signWithSecretKey(raw, SK), SK), false);
  });
  it('refuses a signature made with another key', async () => {
    assert.equal(await verifySecretKeySignature(raw, await signWithSecretKey(raw, 'sk_test_someone_else'), SK), false);
  });
  it('refuses a missing or malformed header', async () => {
    assert.equal(await verifySecretKeySignature(raw, null, SK), false);
    assert.equal(await verifySecretKeySignature(raw, 'abc', SK), false);
  });
});

describe('Paystack-Signature (signing secret)', () => {
  const raw = fixture('charge.success');

  it('accepts a fresh signature and names the key that matched', async () => {
    const header = await signWithSigningSecret(raw, WHSEC, 'whk_one', NOW);
    assert.equal(await verifySigningSecretHeader(raw, header, [WHSEC], NOW + 30), 'whk_one');
  });
  it('refuses an event older than 5 minutes (a replay)', async () => {
    const header = await signWithSigningSecret(raw, WHSEC, 'whk_one', NOW);
    assert.equal(await verifySigningSecretHeader(raw, header, [WHSEC], NOW + 301), null);
  });
  it('refuses a timestamp from the future', async () => {
    const header = await signWithSigningSecret(raw, WHSEC, 'whk_one', NOW + 400);
    assert.equal(await verifySigningSecretHeader(raw, header, [WHSEC], NOW), null);
  });
  it('refuses a changed body', async () => {
    const header = await signWithSigningSecret(raw, WHSEC, 'whk_one', NOW);
    assert.equal(await verifySigningSecretHeader(tamper(raw), header, [WHSEC], NOW), null);
  });
  it('refuses a changed timestamp', async () => {
    const header = (await signWithSigningSecret(raw, WHSEC, 'whk_one', NOW)).replace(`t=${NOW}`, `t=${NOW + 1}`);
    assert.equal(await verifySigningSecretHeader(raw, header, [WHSEC], NOW), null);
  });
  it('accepts either signature while a secret is being rotated', async () => {
    const oldSig = await signWithSigningSecret(raw, WHSEC, 'whk_one', NOW);
    const newSig = await signWithSigningSecret(raw, WHSEC_NEW, 'whk_two', NOW);
    const header = `${oldSig},${newSig.split(',')[1]}`;
    assert.equal(await verifySigningSecretHeader(raw, header, [WHSEC_NEW], NOW), 'whk_two');
    assert.equal(await verifySigningSecretHeader(raw, header, [WHSEC], NOW), 'whk_one');
  });
  it('refuses malformed headers', async () => {
    for (const header of ['', 't=abc,v1=whk:00', `t=${NOW}`, `v1=whk:${'0'.repeat(128)}`, `t=${NOW},t=${NOW},v1=whk:${'0'.repeat(128)}`]) {
      assert.equal(await verifySigningSecretHeader(raw, header, [WHSEC], NOW), null, header);
    }
  });
});

describe('verifyWebhookSignature', () => {
  const raw = fixture('charge.success');
  const headers = (h: Record<string, string>) => new Headers(h);

  it('uses the secret key until a signing secret is set', async () => {
    const check = await verifyWebhookSignature(raw, headers({ 'x-paystack-signature': await signWithSecretKey(raw, SK) }), { secretKey: SK, webhookSecrets: [], requireSigningSecret: false }, NOW);
    assert.deepEqual(check, { ok: true, scheme: 'secret-key' });
  });
  it('prefers Paystack-Signature once a signing secret is set, and a bad one is not rescued by the old header', async () => {
    const h = headers({ 'paystack-signature': `t=${NOW},v1=whk_one:${'0'.repeat(128)}`, 'x-paystack-signature': await signWithSecretKey(raw, SK) });
    const check = await verifyWebhookSignature(raw, h, { secretKey: SK, webhookSecrets: [WHSEC], requireSigningSecret: false }, NOW);
    assert.equal(check.ok, false);
  });
  it('accepts the old header when events don’t carry Paystack-Signature yet', async () => {
    const check = await verifyWebhookSignature(raw, headers({ 'x-paystack-signature': await signWithSecretKey(raw, SK) }), { secretKey: SK, webhookSecrets: [WHSEC], requireSigningSecret: false }, NOW);
    assert.equal(check.ok, true);
  });
  it('can require the signing secret', async () => {
    const check = await verifyWebhookSignature(raw, headers({ 'x-paystack-signature': await signWithSecretKey(raw, SK) }), { secretKey: SK, webhookSecrets: [WHSEC], requireSigningSecret: true }, NOW);
    assert.equal(check.ok, false);
  });
  it('refuses an unsigned request', async () => {
    const check = await verifyWebhookSignature(raw, headers({}), { secretKey: SK, webhookSecrets: [], requireSigningSecret: false }, NOW);
    assert.deepEqual(check, { ok: false, reason: 'no signature' });
  });
});
