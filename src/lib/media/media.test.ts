/// <reference types="node" />
// Unit tests for the media service (npm test). Mock mode must leave everything on the phone, as the
// prototype does; live mode is checked against a fake uploader and a fake Supabase that record what
// they were asked.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { setMediaAuth, mediaToken, userIdOf } from './auth';
import { createLinkCache } from './links';
import { fitWithin, imageTarget, isMediaRef, MEDIA, objectPath, parseRef, randomId, toRef, typeOf } from './rules';
import { createLiveMedia, createMockMedia, type LiveMediaDeps } from './service';
import { retryable, sendWithRetry, type Transport, type TransportRequest } from './transfer';
import { MediaError, type LocalFile } from './types';
import { publicUrl, sizeFor } from './urls';

const USER = '7f3c2a10-0000-4000-8000-000000000001';
/** An unsigned token with the user's id in it (the server checks signatures; the app only reads `sub`). */
const token = (sub = USER) => `h.${Buffer.from(JSON.stringify({ sub, role: 'authenticated' })).toString('base64url')}.s`;
const photo: LocalFile = { uri: 'file:///cache/IMG_0001.HEIC', name: 'IMG_0001.HEIC', type: 'image/heic', width: 4032, height: 3024, size: 3_400_000 };
const pdf: LocalFile = { uri: 'file:///cache/csc305.pdf', name: 'CSC305 notes.pdf', type: 'application/pdf', size: 1_200_000 };

describe('mock media (the prototype)', () => {
  const media = createMockMedia();

  test('is not live', () => assert.equal(media.live, false));

  test('an upload keeps the local file: its uri is the ref, nothing is sent', async () => {
    const seen: number[] = [];
    const up = await media.upload('post', photo, { onProgress: (f) => seen.push(f) });
    assert.equal(up.ref, photo.uri);
    assert.equal(up.bucket, undefined);
    assert.deepEqual(seen, [1]);
  });

  test('links are the value itself, so sample photos and local files show as before', async () => {
    assert.equal(await media.link('photo-1665332195309-9d75071138f0'), 'photo-1665332195309-9d75071138f0');
    assert.equal(await media.link(photo.uri, { width: 200 }), photo.uri);
    assert.equal(media.peek(photo.uri), photo.uri);
  });

  test('profile and library writes do nothing', async () => {
    await media.setAvatar('file:///a.jpg');
    assert.equal(await media.submitLibraryDoc({ path: 'x', title: 'Notes', courseCode: 'CSC 305', type: 'Lecture notes', level: '300L', uploaderRole: 'Student' }), null);
    await media.remove('avatars/rsu/u/a.jpg');
  });
});

describe('rules and refs', () => {
  test('the buckets match the migration', () => {
    assert.deepEqual(Object.fromEntries(Object.entries(MEDIA).map(([k, r]) => [k, [r.bucket, r.public, r.maxBytes]])), {
      avatar: ['avatars', true, 2 * 1_048_576],
      product: ['products', true, 5 * 1_048_576],
      post: ['posts', false, 5 * 1_048_576],
      listing: ['listings', false, 5 * 1_048_576],
      library: ['library', false, 25 * 1_048_576],
      'id-card': ['id-cards', false, 5 * 1_048_576],
      'chat-photo': ['chats', false, 100 * 1_048_576],
      'chat-file': ['chats', false, 100 * 1_048_576],
    });
  });

  test('paths start with the campus and the owner', () => {
    assert.equal(objectPath('rsu', USER, 'abc', 'jpg'), `rsu/${USER}/abc.jpg`);
    assert.equal(objectPath('rsu', USER, 'a/../b', 'jpg'), `rsu/${USER}/a..b.jpg`);
    assert.throws(() => objectPath('', USER, 'a', 'jpg'));
  });

  test('a media ref names a known bucket and a full path; nothing else is one', () => {
    assert.deepEqual(parseRef(`avatars/rsu/${USER}/a.jpg`), { bucket: 'avatars', path: `rsu/${USER}/a.jpg` });
    assert.equal(toRef('id-cards', `rsu/${USER}/c.jpg`), `id-cards/rsu/${USER}/c.jpg`);
    for (const other of ['photo-1665332195309-9d75071138f0', 'file:///x.jpg', 'https://example.com/a/b/c.jpg', 'avatars/a.jpg', 'secrets/rsu/u/a.jpg', '', undefined]) {
      assert.equal(isMediaRef(other), false, String(other));
    }
  });

  test('photos shrink to the longest side, smaller with Data Saver, never for ID cards', () => {
    assert.deepEqual(fitWithin(4032, 3024, 1600), { width: 1600 });
    assert.deepEqual(fitWithin(3024, 4032, 1600), { height: 1600 });
    assert.equal(fitWithin(800, 600, 1600), null);
    assert.equal(fitWithin(undefined, 600, 1600), null, 'unknown size: left alone');
    assert.deepEqual(imageTarget('post', true), { maxEdge: 1080, quality: 0.6 });
    assert.deepEqual(imageTarget('id-card', true), imageTarget('id-card', false));
    assert.equal(imageTarget('library', false), null);
  });

  test('file types come from the picker, or from the name when it says nothing', () => {
    assert.equal(typeOf({ type: 'image/jpg' }), 'image/jpeg');
    assert.equal(typeOf({ type: 'application/octet-stream', name: 'notes.PDF' }), 'application/pdf');
    assert.equal(typeOf({ name: 'slides.pptx' }), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
    assert.equal(typeOf({ name: 'virus.exe' }), undefined);
    assert.equal(typeOf({ name: 'IMG_0420.MOV' }), 'video/quicktime');
    // Chat files and voice notes; webm and 3gp still mean video (Trends clips).
    assert.equal(typeOf({ name: 'voice.m4a' }), 'audio/mp4');
    assert.equal(typeOf({ name: 'results.xlsx' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(typeOf({ name: 'project.zip' }), 'application/zip');
    assert.equal(typeOf({ name: 'clip.webm' }), 'video/webm');
    assert.equal(typeOf({ name: 'clip.3gp' }), 'video/3gpp');
  });

  test('file names are random', () => {
    assert.notEqual(randomId(), randomId());
    assert.match(randomId(), /^[0-9a-f-]{32,36}$/);
  });

  test('a token’s user id', () => {
    assert.equal(userIdOf(token()), USER);
    assert.equal(userIdOf('not-a-token'), null);
  });
});

describe('sizes and links', () => {
  test('photos ask for twice their size, or their size and lower quality in Data Saver', () => {
    assert.deepEqual(sizeFor({ width: 180, height: 180 }), { width: 360, height: 360, resize: 'cover', quality: 65 });
    assert.deepEqual(sizeFor({ width: 180, height: 180, saver: true }), { width: 180, height: 180, resize: 'cover', quality: 35 });
    assert.equal(sizeFor({ width: 2000 })!.width, 2500);
    assert.equal(sizeFor({}), undefined);
  });

  test('public photos go through the image service, or as stored when it’s off', () => {
    const file = { bucket: 'avatars' as const, path: `rsu/${USER}/a b.jpg` };
    assert.equal(publicUrl('https://x.supabase.co', file, sizeFor({ width: 44, height: 44 })), `https://x.supabase.co/storage/v1/render/image/public/avatars/rsu/${USER}/a%20b.jpg?width=88&resize=cover&quality=65&height=88`);
    assert.equal(publicUrl('https://x.supabase.co', file, sizeFor({ width: 44 }), false), `https://x.supabase.co/storage/v1/object/public/avatars/rsu/${USER}/a%20b.jpg`);
  });

  test('the link cache asks once, shares requests, and renews before expiry', async () => {
    let clock = 0;
    let signed = 0;
    const cache = createLinkCache({ now: () => clock, refreshMs: 60_000 });
    const sign = async () => ({ url: `https://signed/${++signed}`, expiresAt: clock + 3_600_000 });
    const [a, b] = await Promise.all([cache.get('k', sign), cache.get('k', sign)]);
    assert.equal(a, 'https://signed/1');
    assert.equal(b, a);
    assert.equal(cache.peek('k'), a);
    clock = 3_600_000 - 30_000; // less than a minute left
    assert.equal(cache.peek('k'), a, 'still usable while it renews');
    assert.equal(await cache.get('k', sign), 'https://signed/2');
    clock = 10 * 3_600_000;
    assert.equal(cache.peek('k'), undefined, 'never an expired link');
  });

  test('a failed signing is not kept', async () => {
    const cache = createLinkCache({ now: () => 0 });
    await assert.rejects(cache.get('k', async () => Promise.reject(new Error('offline'))));
    assert.equal(await cache.get('k', async () => ({ url: 'u', expiresAt: 1e9 })), 'u');
  });
});

describe('sending with retries', () => {
  const req: TransportRequest = { url: 'https://x/upload', method: 'POST', headers: {}, body: { kind: 'raw', file: photo } };
  const noWait = async () => {};

  test('what is worth retrying', () => {
    assert.deepEqual([0, 408, 429, 500, 503].map(retryable), [true, true, true, true, true]);
    assert.deepEqual([200, 400, 401, 403, 409, 413].map(retryable), [false, false, false, false, false, false]);
  });

  test('a dropped connection is retried, a refusal is not', async () => {
    const answers = [0, 503, 200];
    let calls = 0;
    const transport: Transport = async () => ({ status: answers[calls++], body: '' });
    assert.equal((await sendWithRetry(transport, req, { sleep: noWait })).status, 200);
    assert.equal(calls, 3);

    calls = 0;
    const refuse: Transport = async () => {
      calls++;
      return { status: 403, body: '' };
    };
    assert.equal((await sendWithRetry(refuse, req, { sleep: noWait })).status, 403);
    assert.equal(calls, 1);
  });

  test('gives up after three tries', async () => {
    let calls = 0;
    const transport: Transport = async () => {
      calls++;
      throw new Error('network');
    };
    assert.equal((await sendWithRetry(transport, req, { sleep: noWait })).status, 0);
    assert.equal(calls, 3);
  });
});

describe('live media (against a fake Supabase)', () => {
  type Sent = { url: string; method: string; headers: Record<string, string>; fields?: [string, string][]; file?: LocalFile };

  function fakes(over: Partial<LiveMediaDeps> = {}, answers: number[] = [200]) {
    const sent: Sent[] = [];
    const calls: { url: string; init: RequestInit }[] = [];
    const prepared: { maxEdge: number; quality: number }[] = [];
    let n = 0;
    const deps: LiveMediaDeps = {
      url: 'https://x.supabase.co/',
      anonKey: 'anon',
      campus: 'rsu',
      transforms: true,
      token: async () => token(),
      transport: async (r) => {
        sent.push({ url: r.url, method: r.method, headers: r.headers, ...(r.body.kind === 'form' ? { fields: r.body.fields, file: r.body.file } : { file: r.body.file }) });
        r.onProgress?.(50, 100);
        const status = answers[Math.min(n++, answers.length - 1)];
        return { status, body: status === 200 ? '{"Key":"ok"}' : JSON.stringify({ statusCode: String(status), error: 'x', message: status === 403 ? 'new row violates row-level security policy' : 'nope' }) };
      },
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        if (url.includes('/object/sign/')) return new Response(JSON.stringify({ signedURL: '/object/sign/posts/rsu/u/a.jpg?token=t1' }), { status: 200 });
        if (url.includes('/rest/v1/library_docs')) return new Response(JSON.stringify([{ id: 'doc-1' }]), { status: 201 });
        return new Response(null, { status: 204 });
      }) as typeof fetch,
      prepareImage: async (file, maxEdge, quality) => {
        prepared.push({ maxEdge, quality });
        return { uri: 'file:///cache/shrunk.jpg', width: 1600, height: 1200, size: 280_000, name: file.name };
      },
      now: () => 0,
      sleep: async () => {},
      ...over,
    };
    return { media: createLiveMedia(deps), sent, calls, prepared };
  }

  test('a post photo is shrunk, re-encoded as JPEG and sent to the caller’s own folder on their campus', async () => {
    const { media, sent, prepared } = fakes();
    const progress: number[] = [];
    const up = await media.upload('post', photo, { onProgress: (f) => progress.push(f) });
    assert.deepEqual(prepared, [{ maxEdge: 1600, quality: 0.72 }]);
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, new RegExp(`^https://x\\.supabase\\.co/storage/v1/object/posts/rsu/${USER}/[0-9a-f-]+\\.jpg$`));
    assert.equal(sent[0].headers.Authorization, `Bearer ${token()}`);
    assert.equal(sent[0].headers.apikey, 'anon');
    assert.equal(sent[0].headers['x-upsert'], 'false');
    assert.deepEqual(sent[0].fields, [['cacheControl', '31536000']]);
    assert.equal(sent[0].file!.type, 'image/jpeg');
    assert.equal(up.ref, `posts/${up.path}`);
    assert.equal(up.bucket, 'posts');
    assert.deepEqual(progress, [0, 0.5, 1]);
  });

  test('Data Saver sends smaller photos', async () => {
    const { media, prepared } = fakes();
    await media.upload('listing', photo, { saver: true });
    assert.deepEqual(prepared[0], { maxEdge: 1080, quality: 0.62 });
  });

  test('product photos go in the store’s folder, as the store’s account', async () => {
    const asked: string[] = [];
    const { media, sent } = fakes({ token: async (as) => (asked.push(as), token()) });
    await media.upload('product', photo, { storeId: 'store-1' });
    assert.deepEqual(asked, ['vendor']);
    assert.match(sent[0].url, /\/object\/products\/rsu\/store-1\//);
    await assert.rejects(media.upload('product', photo), (e: MediaError) => e.code === 'not_allowed');
  });

  test('documents are sent as picked, if the library takes them', async () => {
    const { media, sent, prepared } = fakes();
    const up = await media.upload('library', pdf);
    assert.equal(prepared.length, 0);
    assert.equal(sent[0].file!.type, 'application/pdf');
    assert.match(up.path!, /\.pdf$/);
    await assert.rejects(media.upload('library', { uri: 'file:///x.exe', name: 'x.exe', size: 10 }), (e: MediaError) => e.code === 'wrong_type');
    await assert.rejects(media.upload('library', { ...pdf, size: 30 * 1_048_576 }), (e: MediaError) => e.code === 'too_big' && /25 MB/.test(e.message));
  });

  test('no sign-in, no upload', async () => {
    const { media, sent } = fakes({ token: async () => null });
    await assert.rejects(media.upload('avatar', photo), (e: MediaError) => e.code === 'sign_in_required');
    assert.equal(sent.length, 0);
  });

  test('a dropped connection is retried with the same name; a duplicate after a retry is the same file', async () => {
    const { media, sent } = fakes({}, [0, 409]);
    const up = await media.upload('avatar', photo);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].url, sent[1].url);
    assert.ok(up.ref.startsWith('avatars/rsu/'));
  });

  test('refusals become messages people understand', async () => {
    await assert.rejects(fakes({}, [403]).media.upload('avatar', photo), (e: MediaError) => e.code === 'not_allowed');
    await assert.rejects(fakes({}, [413]).media.upload('avatar', photo), (e: MediaError) => e.code === 'too_big');
    await assert.rejects(fakes({}, [0]).media.upload('avatar', photo), (e: MediaError) => e.code === 'offline');
  });

  test('a photo that can’t be read is refused before anything is sent', async () => {
    const { media, sent } = fakes({ prepareImage: async () => Promise.reject(new Error('decode')) });
    await assert.rejects(media.upload('post', photo), (e: MediaError) => e.code === 'wrong_type');
    assert.equal(sent.length, 0);
  });

  test('a cancelled upload says so', async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(fakes().media.upload('post', photo, { signal: controller.signal }), (e: MediaError) => e.code === 'cancelled');
  });

  test('public photos link straight to the CDN at the size shown; no request', async () => {
    const { media, calls } = fakes();
    assert.equal(await media.link(`avatars/rsu/${USER}/a.jpg`, { width: 44, height: 44, saver: true }), `https://x.supabase.co/storage/v1/render/image/public/avatars/rsu/${USER}/a.jpg?width=44&resize=cover&quality=35&height=44`);
    assert.equal(calls.length, 0);
  });

  test('private photos get one signed link per size, kept for the next ask', async () => {
    const { media, calls } = fakes();
    const ref = `posts/rsu/${USER}/a.jpg`;
    const url = await media.link(ref, { width: 300, height: 300 });
    assert.equal(url, 'https://x.supabase.co/storage/v1/object/sign/posts/rsu/u/a.jpg?token=t1');
    assert.equal(await media.link(ref, { width: 300, height: 300 }), url);
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { expiresIn: 3600, transform: { width: 600, height: 600, resize: 'cover', quality: 65 } });
    await media.link(ref, { width: 120, height: 120 });
    assert.equal(calls.length, 2, 'another size is another link');
  });

  test('library downloads are signed for ten minutes, with the file’s name', async () => {
    const { media, calls } = fakes();
    const url = await media.link(`library/rsu/${USER}/n.pdf`, { download: 'CSC 305 notes.pdf' });
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { expiresIn: 600 });
    assert.ok(url.endsWith('&download=CSC%20305%20notes.pdf'));
  });

  test('with image transformations off, private photos are signed as stored', async () => {
    const { media, calls } = fakes({ transforms: false });
    await media.link(`listings/rsu/${USER}/a.jpg`, { width: 300 });
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { expiresIn: 3600 });
  });

  test('peek knows public and cached links at once, and says when a signed link arrives', async () => {
    const { media } = fakes();
    const ref = `posts/rsu/${USER}/a.jpg`;
    assert.equal(media.peek('photo-1665332195309-9d75071138f0'), 'photo-1665332195309-9d75071138f0');
    assert.match(media.peek(`avatars/rsu/${USER}/a.jpg`, { width: 44 })!, /\/render\/image\/public\/avatars\//);
    assert.equal(media.peek(ref, { width: 300 }), undefined, 'not signed yet');
    let told = 0;
    const stop = media.subscribe(() => told++);
    const url = await media.link(ref, { width: 300 });
    assert.equal(told, 1);
    assert.equal(media.peek(ref, { width: 300 }), url);
    stop();
  });

  test('ID cards are always shown as uploaded, for five minutes', async () => {
    const { media, calls } = fakes();
    await media.link(`id-cards/rsu/${USER}/c.jpg`, { width: 300, height: 200, saver: true, as: 'ictc' });
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { expiresIn: 300 });
  });

  test('anything else is shown as it is', async () => {
    const { media, calls } = fakes();
    assert.equal(await media.link('photo-1665332195309-9d75071138f0', { width: 10 }), 'photo-1665332195309-9d75071138f0');
    assert.equal(calls.length, 0);
  });

  test('a new avatar is saved on the profile; a library file is sent for review', async () => {
    const { media, calls } = fakes();
    await media.setAvatar(`avatars/rsu/${USER}/a.jpg`);
    assert.equal(calls[0].url, `https://x.supabase.co/rest/v1/profiles?id=eq.${USER}`);
    assert.equal(calls[0].init.method, 'PATCH');
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { avatar_url: `avatars/rsu/${USER}/a.jpg` });

    const doc = await media.submitLibraryDoc({ path: `rsu/${USER}/n.pdf`, title: 'Scheduling', courseCode: 'CSC 305', type: 'Lecture notes', level: '300L', uploaderRole: 'Student', sizeBytes: 1200 });
    assert.deepEqual(doc, { id: 'doc-1' });
    const body = JSON.parse(String(calls[1].init.body));
    assert.equal(body.file_path, `rsu/${USER}/n.pdf`);
    assert.equal(body.uploader_id, USER);
    assert.equal(body.campus_id, 'rsu');
  });

  test('removing a replaced file never throws', async () => {
    const { media, calls } = fakes({ fetch: (async () => Promise.reject(new Error('offline'))) as typeof fetch });
    await media.remove(`avatars/rsu/${USER}/old.jpg`);
    assert.equal(calls.length, 0);
  });
});

describe('the token hook', () => {
  test('asks the registered getter for the account an upload acts for', async () => {
    setMediaAuth((as) => (as === 'vendor' ? 'store-token' : null));
    assert.equal(await mediaToken('vendor'), 'store-token');
    assert.equal(await mediaToken('app'), null);
    setMediaAuth(null);
    assert.equal(await mediaToken('vendor'), null);
  });
});
