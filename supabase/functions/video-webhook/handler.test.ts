import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DbError, type Rpc } from '../_shared/db.ts';
import { signTimed } from '../_shared/video.ts';
import { handleVideoWebhook, type WebhookDeps } from './handler.ts';

const ROW = '4b1d0f6e-2a7c-4c39-9a51-7d3e0c1f2a60';
const NOW = 1_796_000_000;
const MUX = 'https://api.mux.com/video/v1';
const CF = 'https://api.cloudflare.com/client/v4/accounts/acc1/stream';
const MUX_ENV = { VIDEO_PROVIDER: 'mux', MUX_TOKEN_ID: 'id', MUX_TOKEN_SECRET: 'secret', MUX_WEBHOOK_SECRET: 'mux-whsec' };
const CF_ENV = { VIDEO_PROVIDER: 'cloudflare', CLOUDFLARE_ACCOUNT_ID: 'acc1', CLOUDFLARE_STREAM_TOKEN: 't', CLOUDFLARE_STREAM_CUSTOMER_CODE: 'abc123', CLOUDFLARE_STREAM_WEBHOOK_SECRET: 'cf-whsec' };

type Call = { fn: string; args: Record<string, unknown> };

function fakes(env: Record<string, string>, routes: Record<string, unknown | (() => unknown)>, rows: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const asked: string[] = [];
  const deps: WebhookDeps = {
    env: (name) => env[name],
    fetch: (async (url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${url}`;
      asked.push(key);
      const route = routes[key];
      if (route === undefined) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(typeof route === 'function' ? (route as () => unknown)() : route), { status: 200 });
    }) as typeof fetch,
    rpc: (async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      const answer = rows[fn];
      if (answer instanceof Error) throw answer;
      return answer ?? (fn === 'video_upload_ready' ? 'clip-1' : null);
    }) as Rpc,
    nowSeconds: () => NOW,
    sleep: async () => {},
  };
  return { deps, calls, asked };
}

const enc = new TextEncoder();
async function muxEvent(body: unknown, { secret = 'mux-whsec', t = NOW } = {}) {
  const raw = JSON.stringify(body);
  return new Request('https://x/functions/v1/video-webhook', { method: 'POST', body: raw, headers: { 'mux-signature': await signTimed(enc.encode(raw), secret, t, { time: 't', sig: 'v1' }) } });
}
async function cfEvent(body: unknown) {
  const raw = JSON.stringify(body);
  return new Request('https://x/functions/v1/video-webhook', { method: 'POST', body: raw, headers: { 'webhook-signature': await signTimed(enc.encode(raw), 'cf-whsec', NOW, { time: 'time', sig: 'sig1' }) } });
}

const muxRow = { id: ROW, provider: 'mux', upload_id: 'mux-up-1', asset_id: 'asset-1', status: 'processing', clip_id: null };
const readyAsset = {
  data: {
    status: 'ready',
    duration: 12,
    playback_ids: [{ id: 'pb1', policy: 'public' }],
    static_renditions: {
      files: [
        { resolution: '360p', name: '360p.mp4', status: 'ready' },
        { resolution: '720p', name: '720p.mp4', status: 'ready' },
      ],
    },
  },
};

describe('video-webhook', () => {
  test('refuses events without a good, recent signature', async () => {
    const { deps, calls } = fakes(MUX_ENV, {});
    const event = { type: 'video.asset.ready', data: { id: 'asset-1', passthrough: ROW } };
    const unsigned = new Request('https://x/', { method: 'POST', body: JSON.stringify(event) });
    assert.equal((await handleVideoWebhook(unsigned, deps)).status, 401);
    assert.equal((await handleVideoWebhook(await muxEvent(event, { secret: 'guess' }), deps)).status, 401);
    assert.equal((await handleVideoWebhook(await muxEvent(event, { t: NOW - 600 }), deps)).status, 401, 'an old event can’t be replayed');
    assert.equal(calls.length, 0);
  });

  test('Mux: a ready asset with its MP4s publishes the clip', async () => {
    const { deps, calls } = fakes(MUX_ENV, { [`GET ${MUX}/assets/asset-1`]: readyAsset }, { video_upload_find: [muxRow] });
    const res = await handleVideoWebhook(await muxEvent({ type: 'video.asset.static_rendition.ready', data: { id: 'asset-1', passthrough: ROW } }), deps);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, status: 'ready' });
    assert.deepEqual(calls[0], { fn: 'video_upload_find', args: { p_provider: 'mux', p_id: ROW, p_ref: 'asset-1' } });
    assert.equal(calls.at(-1)?.fn, 'video_upload_ready');
  });

  test('Mux: events about uploads find the row by the upload id too', async () => {
    const { deps, calls } = fakes(MUX_ENV, { [`GET ${MUX}/assets/asset-1`]: readyAsset }, { video_upload_find: [muxRow] });
    await handleVideoWebhook(await muxEvent({ type: 'video.upload.asset_created', data: { id: 'mux-up-1', asset_id: 'asset-1', new_asset_settings: { passthrough: ROW } } }), deps);
    assert.deepEqual(calls[0].args, { p_provider: 'mux', p_id: ROW, p_ref: 'mux-up-1' });
  });

  test('an event about someone else’s video is acknowledged and dropped', async () => {
    const { deps, calls } = fakes(MUX_ENV, {}, { video_upload_find: [] });
    const res = await handleVideoWebhook(await muxEvent({ type: 'video.asset.ready', data: { id: 'other' } }), deps);
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
  });

  test('a database hiccup asks the provider to send it again', async () => {
    const { deps } = fakes(MUX_ENV, {}, { video_upload_find: new DbError('connection reset', 503, '') });
    assert.equal((await handleVideoWebhook(await muxEvent({ type: 'video.asset.ready', data: { id: 'asset-1', passthrough: ROW } }), deps)).status, 500);
  });

  test('Cloudflare: waits a little for the MP4, then publishes', async () => {
    let checks = 0;
    const { deps, calls } = fakes(
      CF_ENV,
      {
        [`GET ${CF}/cf-uid-1`]: { success: true, result: { readyToStream: true, status: { state: 'ready' } } },
        [`GET ${CF}/cf-uid-1/downloads`]: () => ({ success: true, result: { default: checks++ < 2 ? { status: 'inprogress' } : { status: 'ready' } } }),
      },
      { video_upload_find: [{ id: ROW, provider: 'cloudflare', upload_id: 'cf-uid-1', asset_id: null, status: 'waiting', clip_id: null }] },
    );
    const res = await handleVideoWebhook(await cfEvent({ uid: 'cf-uid-1', readyToStream: true, status: { state: 'ready' }, meta: { upload: ROW } }), deps);
    assert.deepEqual(await res.json(), { ok: true, status: 'ready' });
    assert.equal(calls.at(-1)?.args.p_low, 'https://customer-abc123.cloudflarestream.com/cf-uid-1/downloads/default.mp4');
  });

  test('without the provider configured it answers 503', async () => {
    const { deps } = fakes({}, {});
    assert.equal((await handleVideoWebhook(new Request('https://x/', { method: 'POST', body: '{}' }), deps)).status, 503);
  });
});
