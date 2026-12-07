import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DbError, type Rpc } from '../_shared/db.ts';
import { verifyJwt } from '../_shared/livekit.ts';
import { handleCallToken, type CallTokenDeps } from './handler.ts';

const USER = '00000000-0000-4000-8000-0000000000d0';
const CALL = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const NOW = 1_800_000_000;
const ENV = { LIVEKIT_URL: 'wss://campus-hub-test.livekit.cloud', LIVEKIT_API_KEY: 'APItest', LIVEKIT_API_SECRET: 'a-test-secret-that-is-long-enough-1234567890' };

type Sent = { url: string; headers: Headers; body: Record<string, unknown> };

function fakes(env: Record<string, string> = ENV, opts: { grant?: unknown; provider?: number } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const sent: Sent[] = [];
  const rpc = (async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (opts.grant instanceof Error) throw opts.grant;
    return opts.grant ?? { room: `call-${CALL}`, identity: USER, name: 'Amara', kind: 'voice', max_participants: 6, empty_timeout: 60 };
  }) as Rpc;
  const doFetch = (async (url: string, init: RequestInit = {}) => {
    sent.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return new Response(opts.provider && opts.provider >= 400 ? '{"code":"unavailable","msg":"down"}' : '{"name":"x"}', { status: opts.provider ?? 200 });
  }) as typeof fetch;
  const deps: CallTokenDeps = {
    env: (name) => env[name],
    fetch: doFetch,
    rpc,
    getUser: async (token) => (token === 'good-token' ? { id: USER } : null),
    nowSeconds: () => NOW,
  };
  return { deps, calls, sent };
}

const ask = (body: unknown, token = 'good-token') =>
  new Request('https://x.supabase.co/functions/v1/call-token', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });

describe('call-token', () => {
  test('signed-out callers are refused before anything else', async () => {
    const { deps, calls } = fakes();
    const res = await handleCallToken(ask({ call_id: CALL }, 'bad'), deps);
    assert.equal(res.status, 401);
    assert.equal(calls.length, 0);
  });

  test('a call id is required', async () => {
    const { deps } = fakes();
    assert.equal((await handleCallToken(ask({ call_id: 'nope' }), deps)).status, 400);
    assert.equal((await handleCallToken(ask('not json'), deps)).status, 400);
  });

  test('without the provider’s keys calls are off', async () => {
    const { deps, calls } = fakes({ LIVEKIT_URL: ENV.LIVEKIT_URL });
    const res = await handleCallToken(ask({ call_id: CALL }), deps);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'calls_not_configured' });
    assert.equal(calls.length, 0);
  });

  test('the database decides, for the signed-in user', async () => {
    const { deps, calls } = fakes();
    await handleCallToken(ask({ call_id: CALL }), deps);
    assert.deepEqual(calls, [{ fn: 'call_token_grant', args: { p_user: USER, p_call: CALL } }]);
  });

  test('its refusals reach the app as codes', async () => {
    for (const [message, status] of [['answer_first', 409], ['call_full', 409], ['blocked', 403], ['order_closed', 403], ['not_found', 404]] as const) {
      const { deps, sent } = fakes(ENV, { grant: new DbError(message, 400, 'P0001') });
      const res = await handleCallToken(ask({ call_id: CALL }), deps);
      assert.equal(res.status, status, message);
      assert.deepEqual(await res.json(), { error: message });
      assert.equal(sent.length, 0, 'no room is made for a refused call');
    }
  });

  test('makes sure of the room with the call’s size, then signs a token for that room alone', async () => {
    const { deps, sent } = fakes();
    const res = await handleCallToken(ask({ call_id: CALL }), deps);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { url: string; token: string; room: string; identity: string; expires_at: number };
    assert.equal(sent[0].url, 'https://campus-hub-test.livekit.cloud/twirp/livekit.RoomService/CreateRoom');
    assert.deepEqual(sent[0].body, { name: `call-${CALL}`, empty_timeout: 60, departure_timeout: 20, max_participants: 6 });
    const admin = await verifyJwt(sent[0].headers.get('authorization')!.replace('Bearer ', ''), ENV.LIVEKIT_API_SECRET, NOW);
    assert.deepEqual(admin?.video, { roomCreate: true });

    assert.equal(body.url, ENV.LIVEKIT_URL);
    assert.equal(body.room, `call-${CALL}`);
    assert.equal(body.expires_at, NOW + 600);
    const claims = await verifyJwt(body.token, ENV.LIVEKIT_API_SECRET, NOW);
    assert.ok(claims, 'signed with the API secret');
    assert.equal(claims.iss, 'APItest');
    assert.equal(claims.sub, USER);
    assert.equal(claims.name, 'Amara');
    const video = claims.video as Record<string, unknown>;
    assert.equal(video.room, `call-${CALL}`);
    assert.equal(video.roomJoin, true);
    assert.deepEqual(video.canPublishSources, ['microphone'], 'a voice call sends sound only');
    assert.equal(video.roomRecord, false, 'never recorded');
    assert.equal(video.roomAdmin, false);
    assert.equal(video.canPublishData, false);
    assert.equal(await verifyJwt(body.token, 'another-secret', NOW), null);
    assert.equal(await verifyJwt(body.token, ENV.LIVEKIT_API_SECRET, NOW + 3600), null, 'short-lived');
    assert.ok(!JSON.stringify(body).includes(ENV.LIVEKIT_API_SECRET));
  });

  test('a video call may send the camera too', async () => {
    const { deps } = fakes(ENV, { grant: { room: `call-${CALL}`, identity: USER, name: 'Amara', kind: 'video', max_participants: 6, empty_timeout: 60 } });
    const body = (await (await handleCallToken(ask({ call_id: CALL }), deps)).json()) as { token: string };
    const claims = await verifyJwt(body.token, ENV.LIVEKIT_API_SECRET, NOW);
    assert.deepEqual((claims?.video as Record<string, unknown>).canPublishSources, ['camera', 'microphone']);
  });

  test('a provider that is down is a 502, not a token', async () => {
    const { deps } = fakes(ENV, { provider: 503 });
    const res = await handleCallToken(ask({ call_id: CALL }), deps);
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'calls_unavailable' });
  });

  test('browsers get CORS answers', async () => {
    const { deps } = fakes({ ...ENV, CALLS_ALLOWED_ORIGINS: 'https://app.campushub.test' });
    const res = await handleCallToken(new Request('https://x/call-token', { method: 'OPTIONS', headers: { origin: 'https://app.campushub.test' } }), deps);
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.campushub.test');
  });
});
