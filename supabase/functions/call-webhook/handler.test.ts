import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';

import type { Rpc } from '../_shared/db.ts';
import { signJwt } from '../_shared/livekit.ts';
import { handleCallWebhook, type CallWebhookDeps } from './handler.ts';

const NOW = 1_800_000_000;
const ENV = { LIVEKIT_URL: 'wss://campus-hub-test.livekit.cloud', LIVEKIT_API_KEY: 'APItest', LIVEKIT_API_SECRET: 'a-test-secret-that-is-long-enough-1234567890' };
const ROOM = 'call-7c9e6679-7425-40de-944b-e07fc1f90ae7';
const USER = '00000000-0000-4000-8000-0000000000d1';

function fakes(answer: unknown = 'joined') {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc = (async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (answer instanceof Error) throw answer;
    return answer;
  }) as Rpc;
  const deps: CallWebhookDeps = { env: (name) => (ENV as Record<string, string>)[name], rpc, nowSeconds: () => NOW };
  return { deps, calls };
}

async function signed(event: unknown, opts: { secret?: string; iss?: string; tamper?: boolean; exp?: number } = {}) {
  const body = JSON.stringify(event);
  const sha256 = createHash('sha256').update(body).digest('base64');
  const token = await signJwt({ iss: opts.iss ?? ENV.LIVEKIT_API_KEY, nbf: NOW - 5, exp: opts.exp ?? NOW + 300, sha256 }, opts.secret ?? ENV.LIVEKIT_API_SECRET);
  return new Request('https://x.supabase.co/functions/v1/call-webhook', {
    method: 'POST',
    body: opts.tamper ? body.replace('participant_', 'participant__') : body,
    headers: { authorization: token, 'content-type': 'application/webhook+json' },
  });
}

const joined = { id: 'EV_1', event: 'participant_joined', createdAt: String(NOW - 2), room: { name: ROOM, sid: 'RM_1' }, participant: { identity: USER, sid: 'PA_1', name: 'Bisi' } };

describe('call-webhook', () => {
  test('LiveKit’s signed events are recorded', async () => {
    const { deps, calls } = fakes('joined');
    const res = await handleCallWebhook(await signed(joined), deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { result: 'joined' });
    assert.deepEqual(calls, [{ fn: 'call_room_event', args: { p_room: ROOM, p_event: 'participant_joined', p_identity: USER, p_at: new Date((NOW - 2) * 1000).toISOString() } }]);
  });

  test('anything else is refused before it reaches the database', async () => {
    for (const opts of [{ secret: 'someone-elses-secret' }, { iss: 'APIother' }, { tamper: true }, { exp: NOW - 600 }]) {
      const { deps, calls } = fakes();
      assert.equal((await handleCallWebhook(await signed(joined, opts), deps)).status, 401, JSON.stringify(opts));
      assert.equal(calls.length, 0);
    }
    const { deps, calls } = fakes();
    assert.equal((await handleCallWebhook(new Request('https://x/call-webhook', { method: 'POST', body: JSON.stringify(joined) }), deps)).status, 401);
    assert.equal(calls.length, 0);
  });

  test('a dropped connection counts as leaving; the room closing ends the call', async () => {
    const { deps, calls } = fakes('left');
    await handleCallWebhook(await signed({ ...joined, event: 'participant_connection_aborted' }), deps);
    await handleCallWebhook(await signed({ id: 'EV_3', event: 'room_finished', createdAt: String(NOW), room: { name: ROOM } }), deps);
    assert.deepEqual(calls.map((c) => [c.args.p_event, c.args.p_identity]), [['participant_left', USER], ['room_finished', null]]);
  });

  test('events the calls don’t use, and rooms that aren’t calls, are let go', async () => {
    const { deps, calls } = fakes();
    for (const event of [{ ...joined, event: 'track_published' }, { ...joined, event: 'room_started' }, { ...joined, room: { name: 'lobby' } }]) {
      const res = await handleCallWebhook(await signed(event), deps);
      assert.equal(res.status, 200);
    }
    assert.equal(calls.length, 0);
  });

  test('times from the future are taken as now', async () => {
    const { deps, calls } = fakes();
    await handleCallWebhook(await signed({ ...joined, createdAt: String(NOW + 9999) }), deps);
    assert.equal(calls[0].args.p_at, new Date(NOW * 1000).toISOString());
  });

  test('a database hiccup asks LiveKit to try again', async () => {
    const { deps } = fakes(new Error('connection reset'));
    assert.equal((await handleCallWebhook(await signed(joined), deps)).status, 500);
  });

  test('without keys it says so', async () => {
    const { deps } = fakes();
    const res = await handleCallWebhook(await signed(joined), { ...deps, env: () => undefined });
    assert.equal(res.status, 503);
  });
});
