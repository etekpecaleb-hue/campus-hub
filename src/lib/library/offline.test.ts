import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createOfflineManager, OFFLINE_LIMITS, sizeLabel, type OfflineDoc, type OfflineFiles } from './offline';
import { LibraryError } from './types';

const MB = 1_048_576;
const ME = 'user-me';
const OTHER = 'user-other';

const doc = (id: string, sizeMB: number | null = 4): OfflineDoc => ({
  id,
  title: `Doc ${id}`,
  course: 'CSC 301',
  filePath: `rsu/uploader/${id}.pdf`,
  sizeBytes: sizeMB === null ? null : Math.round(sizeMB * MB),
});

/** A phone in memory: files by uri, free space, and a key-value store for the index. */
function phone(opts: { free?: number | null; supported?: boolean; failSave?: boolean } = {}) {
  const disk = new Map<string, number>();
  const kv = new Map<string, string>();
  const calls = { record: [] as string[], forget: [] as string[], saves: [] as string[], links: [] as string[] };
  let owner: string | null = ME;
  let clock = 1_000;
  const files: OfflineFiles = {
    supported: opts.supported ?? true,
    async save(name, url) {
      calls.saves.push(name);
      if (opts.failSave) throw new Error('UnableToDownload: 403');
      const bytes = Number(new URL(url).searchParams.get('bytes'));
      const uri = `file:///docs/library/${name}`;
      disk.set(uri, bytes);
      return { uri, bytes };
    },
    async remove(uri) {
      disk.delete(uri);
    },
    exists: (uri) => disk.has(uri),
    freeBytes: () => (opts.free === undefined ? 4096 * MB : opts.free),
  };
  const make = () =>
    createOfflineManager({
      files,
      index: { read: () => kv.get('index') ?? null, write: (v) => void kv.set('index', v) },
      link: async (d) => {
        calls.links.push(d.id);
        return `https://cdn.example/sign/${d.id}?bytes=${d.sizeBytes ?? 3 * MB}`;
      },
      owner: () => owner,
      record: async (id) => void calls.record.push(id),
      forget: async (id) => void calls.forget.push(id),
      now: () => clock++,
    });
  return { files, disk, kv, calls, make, signIn: (id: string | null) => (owner = id) };
}

test('a download is saved, remembered and counted', async () => {
  const p = phone();
  const offline = p.make();
  const r = await offline.download(doc('a'), { dataSaver: false });
  assert.equal(r.kind, 'done');
  assert.ok(offline.has('a'));
  assert.equal(offline.list().length, 1);
  assert.equal(offline.list()[0].bytes, 4 * MB);
  assert.deepEqual(p.calls.record, ['a'], 'the server counts it and marks it on this phone');
  assert.equal(p.calls.saves[0], `${ME}-a.pdf`, 'each account keeps its own copy');
  assert.equal((await offline.download(doc('a'), { dataSaver: false })).kind, 'saved');
  assert.equal(p.calls.saves.length, 1, 'already on the phone: nothing downloads again');
});

test('the index survives a restart; a broken index starts empty instead of crashing', async () => {
  const p = phone();
  await p.make().download(doc('a'), { dataSaver: false });
  assert.ok(p.make().has('a'));
  p.kv.set('index', '{not json');
  assert.equal(p.make().list().length, 0);
  p.kv.set('index', JSON.stringify([{ id: 'x' }, 42, null]));
  assert.equal(p.make().list().length, 0);
});

test('the library never keeps more than its cap on a phone', async () => {
  const p = phone();
  const offline = p.make();
  const big = (id: string) => doc(id, 24);
  let done = 0;
  for (let i = 0; i < 30; i++) {
    const r = await offline.download(big(`b${i}`), { dataSaver: false });
    if (r.kind === 'done') done++;
    else {
      assert.equal(r.kind, 'over_cap');
      assert.ok(r.kind === 'over_cap' && r.needBytes > 0 && r.capBytes === OFFLINE_LIMITS.capBytes);
      break;
    }
  }
  assert.equal(done, Math.floor(OFFLINE_LIMITS.capBytes / (24 * MB)));
  assert.ok(offline.usage().bytes <= OFFLINE_LIMITS.capBytes);
  await offline.remove('b0');
  assert.equal((await offline.download(big('again'), { dataSaver: false })).kind, 'done', 'removing one makes room');
});

test('it leaves room on the phone', async () => {
  const offline = phone({ free: 210 * MB }).make();
  const r = await offline.download(doc('a', 20), { dataSaver: false });
  assert.deepEqual(r, { kind: 'low_space', freeBytes: 210 * MB });
  assert.equal((await phone({ free: null }).make().download(doc('a', 20), { dataSaver: false })).kind, 'done', 'unknown free space does not block');
});

test('Data Saver asks before big or unknown-size files, and only then', async () => {
  const p = phone();
  const offline = p.make();
  assert.deepEqual(offline.plan(doc('big', 12), { dataSaver: true }), { kind: 'confirm', bytes: 12 * MB });
  assert.deepEqual(offline.plan(doc('unknown', null), { dataSaver: true }), { kind: 'confirm', bytes: null });
  assert.equal(offline.plan(doc('small', 1.5), { dataSaver: true }).kind, 'go');
  assert.equal(offline.plan(doc('big', 12), { dataSaver: false }).kind, 'go');
  assert.equal((await offline.download(doc('big', 12), { dataSaver: true })).kind, 'confirm');
  assert.equal(p.calls.links.length, 0, 'nothing is fetched before the person agrees');
  assert.equal((await offline.download(doc('big', 12), { dataSaver: true, confirmed: true })).kind, 'done');
});

test('an unknown size is planned as the largest file the library takes', () => {
  // 220 MB free, 200 MB kept free: a known 4 MB file fits, an unknown one (planned as 25 MB) doesn't.
  const offline = phone({ free: 220 * MB }).make();
  assert.equal(offline.plan(doc('k', 4), { dataSaver: false }).kind, 'go');
  assert.equal(offline.plan(doc('u', null), { dataSaver: false }).kind, 'low_space');
});

test('the web, and a signed-out phone, keep no offline copies', async () => {
  assert.equal((await phone({ supported: false }).make().download(doc('a'), { dataSaver: false })).kind, 'unsupported');
  const p = phone();
  p.signIn(null);
  assert.equal((await p.make().download(doc('a'), { dataSaver: false })).kind, 'signed_out');
});

test('a failed download leaves nothing behind and says so', async () => {
  const p = phone({ failSave: true });
  const offline = p.make();
  await assert.rejects(offline.download(doc('a'), { dataSaver: false }), (e: unknown) => e instanceof LibraryError && e.code === 'download_failed');
  assert.equal(offline.list().length, 0);
  assert.deepEqual(p.calls.record, [], 'not counted');
});

test('tapping download twice runs one download', async () => {
  const p = phone();
  const offline = p.make();
  const [a, b] = await Promise.all([offline.download(doc('a'), { dataSaver: false }), offline.download(doc('a'), { dataSaver: false })]);
  assert.equal(a, b);
  assert.equal(p.calls.saves.length, 1);
});

test('removing deletes the file and tells the server', async () => {
  const p = phone();
  const offline = p.make();
  await offline.download(doc('a'), { dataSaver: false });
  const uri = offline.fileFor('a');
  assert.ok(uri && p.disk.has(uri));
  await offline.remove('a');
  assert.ok(!p.disk.has(uri!));
  assert.equal(offline.has('a'), false);
  assert.deepEqual(p.calls.forget, ['a']);
  await offline.remove('a');
  assert.deepEqual(p.calls.forget, ['a'], 'removing again does nothing');
});

test('another account on the same phone sees only its own copies', async () => {
  const p = phone();
  const offline = p.make();
  await offline.download(doc('a'), { dataSaver: false });
  p.signIn(OTHER);
  assert.equal(offline.list().length, 0);
  assert.equal(offline.has('a'), false);
  await offline.download(doc('a'), { dataSaver: false });
  assert.equal(p.disk.size, 2, 'its own file');
  await offline.remove('a');
  p.signIn(ME);
  assert.ok(offline.fileFor('a'), 'removing theirs left mine alone');
  assert.ok(offline.usage().deviceBytes >= offline.usage().bytes);
});

test('copies whose files vanished are forgotten; taken-down documents are deleted', async () => {
  const p = phone();
  const offline = p.make();
  await offline.download(doc('a'), { dataSaver: false });
  await offline.download(doc('b'), { dataSaver: false });
  await offline.download(doc('c'), { dataSaver: false });
  p.disk.delete(offline.list().find((e) => e.id === 'a')!.uri);
  offline.verify();
  assert.deepEqual(offline.list().map((e) => e.id).sort(), ['b', 'c']);
  assert.equal(await offline.prune(new Set(['c'])), 1);
  assert.deepEqual(offline.list().map((e) => e.id), ['c']);
  assert.equal(p.disk.size, 1);
});

test('the list keeps its identity until something changes (safe for React)', async () => {
  const p = phone();
  const offline = p.make();
  let heard = 0;
  const stop = offline.subscribe(() => heard++);
  const first = offline.list();
  assert.equal(offline.list(), first);
  await offline.download(doc('a'), { dataSaver: false });
  assert.notEqual(offline.list(), first);
  assert.equal(heard, 1);
  stop();
  await offline.download(doc('b'), { dataSaver: false });
  assert.equal(heard, 1);
});

test('sizes are labelled for people', () => {
  assert.equal(sizeLabel(4 * MB), '4.0 MB');
  assert.equal(sizeLabel(300 * 1024), '300 KB');
  assert.equal(sizeLabel(1536 * MB), '1.5 GB');
});
