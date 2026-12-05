import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sign } from '../_shared/webhook.ts';
import { handleSendSms, smsText, termiiNumber, type SmsDeps } from './handler.ts';

const SECRET = `v1,whsec_${Buffer.from('campus-hub-test-secret-32-bytes!').toString('base64')}`;
const ENV: Record<string, string> = { SEND_SMS_HOOK_SECRET: SECRET, TERMII_API_KEY: 'test-key', TERMII_SENDER_ID: 'CampusHub' };

function fakes(env = ENV, status = 200) {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const deps: SmsDeps = {
    env: (name) => env[name],
    fetch: (async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response('{}', { status });
    }) as typeof fetch,
  };
  return { deps, sent };
}

async function hook(payload: unknown, secret = SECRET) {
  const body = JSON.stringify(payload);
  const id = 'msg_test';
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request('https://example.test/functions/v1/auth-send-sms', {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': await sign(secret, id, ts, body) },
  });
}

const PAYLOAD = { user: { id: 'u1', phone: '2348031234567' }, sms: { otp: '246810' } };

test('a signed hook sends the code through Termii on the DND route', async () => {
  const { deps, sent } = fakes();
  const res = await handleSendSms(await hook(PAYLOAD), deps);
  assert.equal(res.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://api.ng.termii.com/api/sms/send');
  assert.deepEqual(sent[0].body, { api_key: 'test-key', to: '2348031234567', from: 'CampusHub', sms: smsText('246810'), type: 'plain', channel: 'dnd' });
});

test('an unsigned or wrongly signed call sends nothing', async () => {
  const { deps, sent } = fakes();
  const other = `v1,whsec_${Buffer.from('a-different-secret-of-32-bytes!!').toString('base64')}`;
  assert.equal((await handleSendSms(await hook(PAYLOAD, other), deps)).status, 401);
  assert.equal((await handleSendSms(new Request('https://example.test/', { method: 'POST', body: JSON.stringify(PAYLOAD) }), deps)).status, 401);
  assert.equal(sent.length, 0);
});

test('a payload without a 6-digit code is refused', async () => {
  const { deps, sent } = fakes();
  const res = await handleSendSms(await hook({ user: { phone: '2348031234567' }, sms: { otp: '12' } }), deps);
  assert.equal(res.status, 400);
  assert.equal(sent.length, 0);
});

test('missing Termii settings fail loudly, before anything is sent', async () => {
  const { deps, sent } = fakes({ SEND_SMS_HOOK_SECRET: SECRET });
  const res = await handleSendSms(await hook(PAYLOAD), deps);
  assert.equal(res.status, 500);
  assert.equal(sent.length, 0);
});

test('a Termii failure is reported to Supabase without echoing the request', async () => {
  const { deps } = fakes(ENV, 400);
  const res = await handleSendSms(await hook(PAYLOAD), deps);
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.error.message, 'SMS provider answered 400');
  assert.doesNotMatch(JSON.stringify(body), /246810/);
});

test('the base URL and channel can be changed', async () => {
  const { deps, sent } = fakes({ ...ENV, TERMII_BASE_URL: 'https://v3.api.termii.com/', TERMII_CHANNEL: 'generic' });
  await handleSendSms(await hook(PAYLOAD), deps);
  assert.equal(sent[0].url, 'https://v3.api.termii.com/api/sms/send');
  assert.equal(sent[0].body.channel, 'generic');
});

test('numbers and text', () => {
  assert.equal(termiiNumber('+234 803 123 4567'), '2348031234567');
  assert.match(smsText('246810'), /^246810 is your Campus Hub code\./);
  assert.ok(smsText('246810').length <= 160, 'fits in one SMS');
});
