import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DbError, type Rpc } from '../_shared/db.ts';
import { handleUploadUrl, type UploadUrlDeps } from './handler.ts';

const USER = '00000000-0000-4000-8000-000000000061';
const ROW = '4b1d0f6e-2a7c-4c39-9a51-7d3e0c1f2a60';

type Call = { fn: string; args: Record<string, unknown> };
type Sent = { url: string; method: string; headers: Headers; body: Record<string, unknown> | null };

/** A provider API that answers by method and path, recording what it was asked. */
function provider(routes: Record<string, unknown | (() => unknown)>) {
  const sent: Sent[] = [];
  const doFetch = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    sent.push({ url, method, headers: new Headers(init.headers), body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    const route = routes[`${method} ${url}`];
    if (route === undefined) return new Response('{"error":"not found"}', { status: 404 });
    const answer = typeof route === 'function' ? (route as () => unknown)() : route;
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer), { status: 200 });
  }) as typeof fetch;
  return { sent, fetch: doFetch };
}

function fakes(env: Record<string, string>, fetchFn: typeof fetch, rows: Partial<Record<string, unknown>> = {}) {
  const calls: Call[] = [];
  const rpc = (async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const answer = rows[fn];
    if (answer instanceof Error) throw answer;
    if (fn === 'video_upload_start') return answer ?? ROW;
    if (fn === 'video_upload_ready') return answer ?? 'clip-1';
    return answer ?? null;
  }) as Rpc;
  const deps: UploadUrlDeps = {
    env: (name) => env[name],
    fetch: fetchFn,
    rpc,
    getUser: async (token) => (token === 'good-token' ? { id: USER } : null),
  };
  return { deps, calls };
}

const MUX_ENV = { VIDEO_PROVIDER: 'mux', MUX_TOKEN_ID: 'mux-id', MUX_TOKEN_SECRET: 'mux-secret', VIDEO_ALLOWED_ORIGINS: 'https://app.campushub.test' };
const CF_ENV = { VIDEO_PROVIDER: 'cloudflare', CLOUDFLARE_ACCOUNT_ID: 'acc1', CLOUDFLARE_STREAM_TOKEN: 'cf-token', CLOUDFLARE_STREAM_CUSTOMER_CODE: 'abc123' };
const CF = 'https://api.cloudflare.com/client/v4/accounts/acc1/stream';
const MUX = 'https://api.mux.com/video/v1';

const call = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x.supabase.co/functions/v1/video-upload-url', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { authorization: 'Bearer good-token', 'content-type': 'application/json', ...headers },
  });

describe('video-upload-url: who may ask', () => {
  test('signed-out callers are refused', async () => {
    const { deps, calls } = fakes(MUX_ENV, provider({}).fetch);
    const res = await handleUploadUrl(new Request('https://x/functions/v1/video-upload-url', { method: 'POST', body: '{}' }), deps);
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'sign_in_required' });
    const bad = await handleUploadUrl(call({ action: 'create' }, { authorization: 'Bearer stolen' }), deps);
    assert.equal(bad.status, 401);
    assert.equal(calls.length, 0);
  });

  test('without a provider and its keys, nothing is created', async () => {
    const envs: Record<string, string>[] = [{}, { VIDEO_PROVIDER: 'mux', MUX_TOKEN_ID: 'only-the-id' }];
    for (const env of envs) {
      const { deps, calls } = fakes(env, provider({}).fetch);
      const res = await handleUploadUrl(call({ action: 'create', caption: 'x' }), deps);
      assert.equal(res.status, 503);
      assert.deepEqual(await res.json(), { error: 'video_not_configured' });
      assert.equal(calls.length, 0);
    }
  });

  test('the database’s refusals come back as plain codes', async () => {
    const cases: [string, number][] = [
      ['verified_students_and_staff_only', 403],
      ['suspended', 403],
      ['campus_paused', 403],
      ['too_many_uploads', 429],
    ];
    for (const [code, status] of cases) {
      const { deps } = fakes(MUX_ENV, provider({}).fetch, { video_upload_start: new DbError(code, 400, 'P0001') });
      const res = await handleUploadUrl(call({ action: 'create', caption: '' }), deps);
      assert.equal(res.status, status, code);
      assert.deepEqual(await res.json(), { error: code });
    }
  });

  test('browsers get CORS answers', async () => {
    const { deps } = fakes(MUX_ENV, provider({}).fetch);
    const res = await handleUploadUrl(new Request('https://x/', { method: 'OPTIONS', headers: { origin: 'https://app.campushub.test' } }), deps);
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://app.campushub.test');
  });
});

describe('video-upload-url: Mux', () => {
  test('creates a direct upload with the server’s key; the app gets only the address', async () => {
    const mux = provider({ [`POST ${MUX}/uploads`]: { data: { id: 'mux-up-1', url: 'https://storage.googleapis.test/mux-up-1?sig', status: 'waiting' } } });
    const { deps, calls } = fakes(MUX_ENV, mux.fetch);
    const res = await handleUploadUrl(call({ action: 'create', caption: 'Culture night', topics: ['music', 'politics', 'music'] }, { origin: 'https://app.campushub.test' }), deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { id: ROW, provider: 'mux', upload: { url: 'https://storage.googleapis.test/mux-up-1?sig', method: 'PUT' } });

    assert.deepEqual(calls[0], { fn: 'video_upload_start', args: { p_user: USER, p_provider: 'mux', p_caption: 'Culture night', p_topics: ['music'] } });
    assert.deepEqual(calls[1], { fn: 'video_upload_created', args: { p_id: ROW, p_upload_id: 'mux-up-1' } });
    assert.equal(mux.sent[0].headers.get('authorization'), `Basic ${btoa('mux-id:mux-secret')}`);
    assert.deepEqual(mux.sent[0].body, {
      cors_origin: 'https://app.campushub.test',
      timeout: 3600,
      new_asset_settings: {
        playback_policies: ['public'],
        video_quality: 'basic',
        max_resolution_tier: '1080p',
        passthrough: ROW,
        static_renditions: [{ resolution: '360p' }, { resolution: '720p' }],
      },
    });
  });

  test('when Mux doesn’t answer, the upload is marked failed and the app told to try later', async () => {
    const mux = provider({ [`POST ${MUX}/uploads`]: () => new Response('{}', { status: 500 }) });
    const { deps, calls } = fakes(MUX_ENV, mux.fetch);
    const res = await handleUploadUrl(call({ action: 'create', caption: '' }), deps);
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'video_unavailable' });
    assert.equal(calls.at(-1)?.fn, 'video_upload_failed');
  });

  const waitingRow = { id: ROW, provider: 'mux', upload_id: 'mux-up-1', asset_id: null, status: 'waiting', clip_id: null };
  const asset = (over: Record<string, unknown>) => ({ data: { id: 'asset-1', status: 'ready', duration: 14.2, playback_ids: [{ id: 'pb1', policy: 'public' }], ...over } });

  test('status: still waiting for the file', async () => {
    const mux = provider({ [`GET ${MUX}/uploads/mux-up-1`]: { data: { id: 'mux-up-1', status: 'waiting' } } });
    const { deps } = fakes(MUX_ENV, mux.fetch, { video_upload_for: [waitingRow] });
    const res = await handleUploadUrl(call({ action: 'status', id: ROW }), deps);
    assert.deepEqual(await res.json(), { id: ROW, status: 'waiting' });
  });

  test('status: the file arrived and Mux is preparing it', async () => {
    const mux = provider({
      [`GET ${MUX}/uploads/mux-up-1`]: { data: { status: 'asset_created', asset_id: 'asset-1' } },
      [`GET ${MUX}/assets/asset-1`]: asset({ status: 'preparing' }),
    });
    const { deps, calls } = fakes(MUX_ENV, mux.fetch, { video_upload_for: [waitingRow] });
    const res = await handleUploadUrl(call({ action: 'status', id: ROW }), deps);
    assert.deepEqual(await res.json(), { id: ROW, status: 'processing' });
    assert.deepEqual(calls.at(-1), { fn: 'video_upload_processing', args: { p_id: ROW, p_asset_id: 'asset-1' } });
  });

  test('status: ready, but the MP4s aren’t yet', async () => {
    const mux = provider({ [`GET ${MUX}/assets/asset-1`]: asset({ static_renditions: { files: [{ resolution: '360p', name: '360p.mp4', status: 'ready' }, { resolution: '720p', status: 'preparing' }] } }) });
    const { deps } = fakes(MUX_ENV, mux.fetch, { video_upload_for: [{ ...waitingRow, asset_id: 'asset-1', status: 'processing' }] });
    assert.equal((await (await handleUploadUrl(call({ action: 'status', id: ROW }), deps)).json()).status, 'processing');
  });

  test('status: both MP4s ready → the clip is published with them and a poster', async () => {
    const files = [
      { resolution: '360p', name: '360p.mp4', status: 'ready' },
      { resolution: '720p', name: '720p.mp4', status: 'ready' },
    ];
    const mux = provider({ [`GET ${MUX}/assets/asset-1`]: asset({ static_renditions: { files } }) });
    const { deps, calls } = fakes(MUX_ENV, mux.fetch, { video_upload_for: [{ ...waitingRow, asset_id: 'asset-1', status: 'processing' }] });
    const body = await (await handleUploadUrl(call({ action: 'status', id: ROW }), deps)).json();
    assert.equal(body.status, 'ready');
    assert.equal(body.clipId, 'clip-1');
    assert.deepEqual(calls.at(-1), {
      fn: 'video_upload_ready',
      args: {
        p_id: ROW,
        p_asset_id: 'asset-1',
        p_low: 'https://stream.mux.com/pb1/360p.mp4',
        p_high: 'https://stream.mux.com/pb1/720p.mp4',
        p_poster: 'https://image.mux.com/pb1/thumbnail.jpg?width=720&time=1',
      },
    });
  });

  test('status: a video under 720p plays its 360p file at both sizes', async () => {
    const files = [
      { resolution: '360p', name: '360p.mp4', status: 'ready' },
      { resolution: '720p', status: 'skipped' },
    ];
    const mux = provider({ [`GET ${MUX}/assets/asset-1`]: asset({ static_renditions: { files } }) });
    const { deps, calls } = fakes(MUX_ENV, mux.fetch, { video_upload_for: [{ ...waitingRow, asset_id: 'asset-1', status: 'processing' }] });
    await handleUploadUrl(call({ action: 'status', id: ROW }), deps);
    assert.equal(calls.at(-1)?.args.p_high, 'https://stream.mux.com/pb1/360p.mp4');
  });

  test('status: too long for Trends → failed, and Mux stops keeping it', async () => {
    const mux = provider({ [`GET ${MUX}/assets/asset-1`]: asset({ duration: 300 }), [`DELETE ${MUX}/assets/asset-1`]: {} });
    const { deps, calls } = fakes(MUX_ENV, mux.fetch, { video_upload_for: [{ ...waitingRow, asset_id: 'asset-1', status: 'processing' }] });
    assert.equal((await (await handleUploadUrl(call({ action: 'status', id: ROW }), deps)).json()).status, 'failed');
    assert.deepEqual(calls.at(-1), { fn: 'video_upload_failed', args: { p_id: ROW, p_error: 'too_long' } });
    assert.equal(mux.sent.at(-1)?.method, 'DELETE');
  });

  test('status: someone else’s upload is not found; a published one needs no provider call', async () => {
    const none = fakes(MUX_ENV, provider({}).fetch, { video_upload_for: [] });
    assert.equal((await handleUploadUrl(call({ action: 'status', id: ROW }), none.deps)).status, 404);
    const mux = provider({});
    const done = fakes(MUX_ENV, mux.fetch, { video_upload_for: [{ ...waitingRow, status: 'ready', clip_id: 'clip-7' }] });
    assert.deepEqual(await (await handleUploadUrl(call({ action: 'status', id: ROW }), done.deps)).json(), { id: ROW, status: 'ready', clipId: 'clip-7' });
    assert.equal(mux.sent.length, 0);
    assert.equal((await handleUploadUrl(call({ action: 'status', id: 'not-a-uuid' }), done.deps)).status, 400);
  });
});

describe('video-upload-url: Cloudflare Stream', () => {
  test('creates a one-time upload address limited to the clip length', async () => {
    const cf = provider({ [`POST ${CF}/direct_upload`]: { success: true, result: { uid: 'cf-uid-1', uploadURL: 'https://upload.videodelivery.test/cf-uid-1' } } });
    const { deps, calls } = fakes(CF_ENV, cf.fetch);
    const res = await handleUploadUrl(call({ action: 'create', caption: 'Match day' }), deps);
    assert.deepEqual(await res.json(), { id: ROW, provider: 'cloudflare', upload: { url: 'https://upload.videodelivery.test/cf-uid-1', method: 'POST', field: 'file' } });
    assert.equal(cf.sent[0].headers.get('authorization'), 'Bearer cf-token');
    assert.deepEqual(cf.sent[0].body, { maxDurationSeconds: 60, meta: { upload: ROW }, creator: USER, requireSignedURLs: false, allowedOrigins: [] });
    assert.deepEqual(calls[1], { fn: 'video_upload_created', args: { p_id: ROW, p_upload_id: 'cf-uid-1' } });
  });

  test('status: ready to stream, then its MP4 → published (one file for both sizes)', async () => {
    let downloads = 0;
    const cf = provider({
      [`GET ${CF}/cf-uid-1`]: { success: true, result: { uid: 'cf-uid-1', readyToStream: true, status: { state: 'ready' } } },
      [`GET ${CF}/cf-uid-1/downloads`]: () => ({ success: true, result: downloads++ === 0 ? {} : { default: { status: 'ready', url: 'https://customer-abc123.cloudflarestream.com/cf-uid-1/downloads/default.mp4' } } }),
      [`POST ${CF}/cf-uid-1/downloads`]: { success: true, result: { default: { status: 'inprogress', percentComplete: 40 } } },
    });
    const row = { id: ROW, provider: 'cloudflare', upload_id: 'cf-uid-1', asset_id: null, status: 'waiting', clip_id: null };
    const first = fakes(CF_ENV, cf.fetch, { video_upload_for: [row] });
    assert.equal((await (await handleUploadUrl(call({ action: 'status', id: ROW }), first.deps)).json()).status, 'processing');
    assert.ok(cf.sent.some((s) => s.method === 'POST' && s.url.endsWith('/downloads')), 'the MP4 is asked for');

    const second = fakes(CF_ENV, cf.fetch, { video_upload_for: [{ ...row, status: 'processing' }] });
    await handleUploadUrl(call({ action: 'status', id: ROW }), second.deps);
    const ready = second.calls.at(-1)!;
    assert.equal(ready.fn, 'video_upload_ready');
    assert.equal(ready.args.p_low, 'https://customer-abc123.cloudflarestream.com/cf-uid-1/downloads/default.mp4');
    assert.equal(ready.args.p_high, ready.args.p_low);
    assert.equal(ready.args.p_poster, 'https://customer-abc123.cloudflarestream.com/cf-uid-1/thumbnails/thumbnail.jpg?time=1s&height=720');
  });

  test('status: a video Stream couldn’t read fails', async () => {
    const cf = provider({ [`GET ${CF}/cf-uid-1`]: { success: true, result: { readyToStream: false, status: { state: 'error', errorReasonCode: 'ERR_NON_VIDEO' } } } });
    const { deps, calls } = fakes(CF_ENV, cf.fetch, { video_upload_for: [{ id: ROW, provider: 'cloudflare', upload_id: 'cf-uid-1', asset_id: null, status: 'waiting', clip_id: null }] });
    assert.equal((await (await handleUploadUrl(call({ action: 'status', id: ROW }), deps)).json()).status, 'failed');
    assert.deepEqual(calls.at(-1), { fn: 'video_upload_failed', args: { p_id: ROW, p_error: 'ERR_NON_VIDEO' } });
  });
});
