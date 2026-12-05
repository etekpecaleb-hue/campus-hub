import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sameSecret, sign, verifyWebhook } from './webhook.ts';

// A made-up secret in the format the Supabase dashboard shows (base64 of 32 bytes).
const SECRET = `v1,whsec_${Buffer.from('campus-hub-test-secret-32-bytes!').toString('base64')}`;
const NOW = 1_796_000_000;

async function signed(body: string, at = NOW, secret = SECRET) {
  const id = 'msg_1';
  const signature = await sign(secret, id, String(at), body);
  return new Headers({ 'webhook-id': id, 'webhook-timestamp': String(at), 'webhook-signature': signature });
}

test('a correctly signed body passes', async () => {
  const body = '{"user":{"phone":"2348031234567"},"sms":{"otp":"246810"}}';
  assert.deepEqual(await verifyWebhook(SECRET, await signed(body), body, NOW), { ok: true });
});

test('the secret works with or without the v1, prefix', async () => {
  const body = '{}';
  assert.deepEqual(await verifyWebhook(SECRET.replace('v1,', ''), await signed(body), body, NOW), { ok: true });
});

test('a changed body fails', async () => {
  const headers = await signed('{"sms":{"otp":"246810"}}');
  assert.deepEqual(await verifyWebhook(SECRET, headers, '{"sms":{"otp":"000000"}}', NOW), { ok: false, reason: 'bad_signature' });
});

test('another secret fails', async () => {
  const other = `v1,whsec_${Buffer.from('a-different-secret-of-32-bytes!!').toString('base64')}`;
  const body = '{}';
  assert.deepEqual(await verifyWebhook(SECRET, await signed(body, NOW, other), body, NOW), { ok: false, reason: 'bad_signature' });
});

test('an old request fails (replay)', async () => {
  const body = '{}';
  assert.deepEqual(await verifyWebhook(SECRET, await signed(body, NOW - 600), body, NOW), { ok: false, reason: 'stale' });
});

test('missing headers fail', async () => {
  assert.deepEqual(await verifyWebhook(SECRET, new Headers(), '{}', NOW), { ok: false, reason: 'missing_headers' });
});

test('during a key rotation any listed signature may match', async () => {
  const body = '{}';
  const headers = await signed(body);
  headers.set('webhook-signature', `v1,c29tZXRoaW5nZWxzZQ== ${headers.get('webhook-signature')}`);
  assert.deepEqual(await verifyWebhook(SECRET, headers, body, NOW), { ok: true });
});

test('shared secrets compare exactly', () => {
  assert.equal(sameSecret('abc', 'abc'), true);
  assert.equal(sameSecret('abd', 'abc'), false);
  assert.equal(sameSecret('', 'abc'), false);
  assert.equal(sameSecret('abc', undefined), false);
});
