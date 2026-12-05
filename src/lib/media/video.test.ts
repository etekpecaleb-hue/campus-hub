/// <reference types="node" />
// Unit tests for Trends uploads (npm test): the mock keeps today's behaviour; the stream client is
// checked against a fake video-upload-url function and a fake provider upload address.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Transport, TransportRequest } from './transfer';
import { MediaError, type LocalFile } from './types';
import { createMockVideo, createStreamVideo, MAX_VIDEO_BYTES, type StreamVideoDeps } from './video';

const clip: LocalFile = { uri: 'file:///cache/Camera/clip.mov', name: 'clip.mov', size: 8_000_000 };

describe('mock video (the prototype)', () => {
  test('a clip plays from the phone that recorded it; nothing is sent', async () => {
    const video = createMockVideo();
    const seen: number[] = [];
    const up = await video.upload(clip, { caption: 'Sunset at the field' }, { onProgress: (f) => seen.push(f) });
    assert.deepEqual(up, { id: clip.uri, status: 'ready', video: { low: clip.uri, high: clip.uri } });
    assert.deepEqual(seen, [1]);
    assert.equal(video.mode, 'mock');
  });
});

describe('stream video (against a fake function and provider)', () => {
  type Call = { url: string; body: Record<string, unknown>; auth: string | null };

  function fakes(answers: Record<string, () => Response>, over: Partial<StreamVideoDeps> = {}, uploadStatus = 200) {
    const calls: Call[] = [];
    const sent: TransportRequest[] = [];
    const transport: Transport = async (req) => {
      sent.push(req);
      req.onProgress?.(4, 8);
      return { status: uploadStatus, body: '' };
    };
    const deps: StreamVideoDeps = {
      url: 'https://x.supabase.co',
      anonKey: 'anon',
      token: async () => 'user-token',
      transport,
      fetch: (async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        calls.push({ url, body, auth: new Headers(init.headers).get('authorization') });
        return answers[String(body.action)]();
      }) as typeof fetch,
      sleep: async () => {},
      ...over,
    };
    return { video: createStreamVideo(deps), calls, sent };
  }

  const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 });
  const refuse = (status: number, error: string) => () => new Response(JSON.stringify({ error }), { status });

  test('Mux: asks the function for an address, then PUTs the file straight to the provider', async () => {
    const { video, calls, sent } = fakes({ create: ok({ id: 'up-1', provider: 'mux', upload: { url: 'https://storage.mux.test/abc', method: 'PUT' } }) });
    const progress: number[] = [];
    const up = await video.upload(clip, { caption: 'Sunset', topics: ['campus'] }, { onProgress: (f) => progress.push(f) });
    assert.equal(calls[0].url, 'https://x.supabase.co/functions/v1/video-upload-url');
    assert.deepEqual(calls[0].body, { action: 'create', caption: 'Sunset', topics: ['campus'] });
    assert.equal(calls[0].auth, 'Bearer user-token');
    assert.equal(sent[0].url, 'https://storage.mux.test/abc');
    assert.equal(sent[0].method, 'PUT');
    assert.equal(sent[0].body.kind, 'raw');
    assert.equal(sent[0].body.file.type, 'video/quicktime');
    assert.deepEqual(sent[0].headers, {}, 'the provider address needs no Campus Hub keys');
    assert.deepEqual(up, { id: 'up-1', status: 'processing' });
    assert.deepEqual(progress, [0, 0.5, 1]);
  });

  test('Cloudflare: one multipart POST with the file in `file`', async () => {
    const { video, sent } = fakes({ create: ok({ id: 'up-2', provider: 'cloudflare', upload: { url: 'https://upload.cf.test/xyz', method: 'POST', field: 'file' } }) });
    await video.upload({ uri: 'blob:https://app/1234' }, { caption: '' });
    assert.equal(sent[0].method, 'POST');
    assert.equal(sent[0].body.kind, 'form');
    assert.equal(sent[0].body.kind === 'form' && sent[0].body.fileField, 'file');
    assert.equal(sent[0].body.file.type, 'video/mp4', 'a recording with no type is sent as MP4');
  });

  test('photos, huge files and signed-out phones are refused before anything is asked', async () => {
    const { video, calls } = fakes({ create: ok({}) });
    await assert.rejects(video.upload({ uri: 'file:///a.jpg', name: 'a.jpg' }, { caption: '' }), (e: MediaError) => e.code === 'wrong_type');
    await assert.rejects(video.upload({ ...clip, size: MAX_VIDEO_BYTES + 1 }, { caption: '' }), (e: MediaError) => e.code === 'too_big');
    assert.equal(calls.length, 0);
    const signedOut = fakes({ create: ok({}) }, { token: async () => null });
    await assert.rejects(signedOut.video.upload(clip, { caption: '' }), (e: MediaError) => e.code === 'sign_in_required');
  });

  test('the function’s refusals read as plain messages', async () => {
    const cases: [number, string, RegExp][] = [
      [403, 'verified_students_and_staff_only', /verified students and staff/],
      [429, 'too_many_uploads', /a lot of clips this hour/],
      [503, 'video_not_configured', /aren’t switched on yet/],
      [403, 'campus_paused', /paused on your campus/],
    ];
    for (const [status, error, message] of cases) {
      const { video } = fakes({ create: refuse(status, error) });
      await assert.rejects(video.upload(clip, { caption: '' }), (e: MediaError) => message.test(e.message), error);
    }
  });

  test('a failed upload to the provider says so', async () => {
    const created = ok({ id: 'up-3', provider: 'mux', upload: { url: 'https://storage.mux.test/abc', method: 'PUT' } });
    await assert.rejects(fakes({ create: created }, {}, 0).video.upload(clip, { caption: '' }), (e: MediaError) => e.code === 'offline');
    await assert.rejects(fakes({ create: created }, {}, 400).video.upload(clip, { caption: '' }), (e: MediaError) => e.code === 'failed');
  });

  test('waiting asks until the clip is published, and shrugs off a dropped connection', async () => {
    const answers = [
      () => new Response(JSON.stringify({ id: 'up-1', status: 'processing' }), { status: 200 }),
      () => {
        throw new TypeError('network');
      },
      () => new Response(JSON.stringify({ id: 'up-1', status: 'ready', clipId: 'clip-9', video: { low: 'l.mp4', high: 'h.mp4' } }), { status: 200 }),
    ];
    let n = 0;
    const { video, calls } = fakes({ status: () => answers[n++]() });
    const done = await video.waitUntilReady('up-1', { tries: 5, everyMs: 1 });
    assert.equal(done.status, 'ready');
    assert.equal(done.clipId, 'clip-9');
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[0].body, { action: 'status', id: 'up-1' });
  });

  test('waiting stops when the tries run out', async () => {
    const { video, calls } = fakes({ status: ok({ id: 'up-1', status: 'processing' }) });
    assert.equal((await video.waitUntilReady('up-1', { tries: 3, everyMs: 1 })).status, 'processing');
    assert.equal(calls.length, 3);
  });
});
