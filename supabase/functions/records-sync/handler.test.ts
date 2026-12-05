import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { handleRecordsSync, type SyncDeps } from './handler.ts';

const sample = readFileSync(new URL('./sample.csv', import.meta.url), 'utf8');
const SECRET = 'test-sync-secret';

type Call = { fn: string; args: Record<string, unknown> };

/** Fake database and storage that record what the function asked for. */
function fakes(over: Partial<SyncDeps> = {}, env: Record<string, string> = {}) {
  const calls: Call[] = [];
  const deps: SyncDeps = {
    env: (name) => ({ RECORDS_SYNC_SECRET: SECRET, ...env })[name],
    fetch: async () => new Response('not used', { status: 500 }),
    readFile: async () => null,
    newestFile: async () => null,
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === 'records_sync_start') return { data: 'run-1', error: null };
      if (fn === 'records_upsert') {
        const rows = args.p_rows as unknown[];
        return { data: { received: rows.length, added: rows.length, updated: 0, faculties_added: 0, departments_added: 0, revoked: 0, restored: 0, rejected: [] }, error: null };
      }
      return { data: { status: 'done', matched: 2, queued: 1 }, error: null };
    },
    ...over,
  };
  return { deps, calls };
}

const post = (body: string, headers: Record<string, string>, query = '') =>
  new Request(`https://example.test/functions/v1/records-sync${query}`, { method: 'POST', body, headers: { 'x-records-sync-secret': SECRET, ...headers } });

test('refuses calls without the shared secret', async () => {
  const { deps, calls } = fakes();
  const res = await handleRecordsSync(new Request('https://example.test/', { method: 'POST', body: sample, headers: { 'content-type': 'text/csv' } }), deps);
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test('refuses anything but POST', async () => {
  const { deps } = fakes();
  assert.equal((await handleRecordsSync(new Request('https://example.test/'), deps)).status, 405);
});

test('a CSV export: start, upsert the good rows, finish with the bad ones', async () => {
  const { deps, calls } = fakes();
  const res = await handleRecordsSync(post(sample, { 'content-type': 'text/csv; charset=utf-8' }, '?campus=rsu'), deps);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(
    calls.map((c) => c.fn),
    ['records_sync_start', 'records_upsert', 'records_sync_finish'],
  );
  assert.deepEqual(calls[0].args, { p_campus: 'rsu', p_source: 'csv', p_triggered_by: 'push' });
  assert.equal((calls[1].args.p_rows as unknown[]).length, 5);
  assert.deepEqual(calls[2].args.p_rejected, [{ row: 7, matric_no: 'RSU/2022/LAW/0045', error: 'programme must be undergraduate or postgraduate (got "diploma")' }]);
  assert.equal(body.received, 6);
  assert.equal(body.added, 5);
  assert.equal(body.matched, 2);
  assert.equal(body.rejected_count, 1);
});

test('large imports go in batches of 500', async () => {
  const { deps, calls } = fakes();
  const rows = Array.from({ length: 1201 }, (_, i) => ({ matric_no: `RSU/${i}`, first_name: 'A', last_name: 'B', level: '100L', programme: 'UG', faculty: 'F', department: 'D' }));
  const res = await handleRecordsSync(post(JSON.stringify({ campus: 'rsu', rows }), { 'content-type': 'application/json' }), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(
    calls.filter((c) => c.fn === 'records_upsert').map((c) => (c.args.p_rows as unknown[]).length),
    [500, 500, 201],
  );
});

test('pull from the records API (JSON)', async () => {
  let asked: { url: string; auth: string | null } | undefined;
  const { deps, calls } = fakes(
    {
      fetch: (async (url: string, init?: RequestInit) => {
        asked = { url, auth: new Headers(init?.headers).get('authorization') };
        return Response.json({ data: [{ matric_no: 'RSU/9', first_name: 'A', last_name: 'B', level: '200', programme: 'undergraduate', faculty: 'F', department: 'D' }] });
      }) as typeof fetch,
    },
    { RECORDS_API_URL: 'https://records.example.test/students', RECORDS_API_TOKEN: 'tok' },
  );
  const res = await handleRecordsSync(post(JSON.stringify({ campus: 'rsu', pull: 'auto' }), { 'content-type': 'application/json' }), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(asked, { url: 'https://records.example.test/students', auth: 'Bearer tok' });
  assert.deepEqual(calls[0].args, { p_campus: 'rsu', p_source: 'api', p_triggered_by: 'schedule' });
  assert.equal((calls[1].args.p_rows as { level: string }[])[0].level, '200L');
});

test('pull the newest CSV the ICTC dropped in storage', async () => {
  const read: string[] = [];
  const { deps, calls } = fakes({
    newestFile: async (bucket, folder) => `${folder}/2026-12-05.csv`,
    readFile: async (bucket, path) => {
      read.push(`${bucket}/${path}`);
      return sample;
    },
  });
  const res = await handleRecordsSync(post(JSON.stringify({ campus: 'rsu', pull: 'auto' }), { 'content-type': 'application/json' }), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(read, ['records-imports/rsu/2026-12-05.csv']);
  assert.equal(calls[0].args.p_triggered_by, 'schedule · rsu/2026-12-05.csv');
});

test('nothing to import when the drop folder is empty', async () => {
  const { deps, calls } = fakes();
  const res = await handleRecordsSync(post('{"pull":"storage"}', { 'content-type': 'application/json' }), deps);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /no export found/);
  assert.equal(calls.length, 0);
});

test('a file with missing columns is refused before touching the database', async () => {
  const { deps, calls } = fakes();
  const res = await handleRecordsSync(post('Matric No,Name\nRSU/1,X\n', { 'content-type': 'text/csv' }), deps);
  assert.equal(res.status, 422);
  assert.equal(calls.length, 0);
});

test('a database error closes the run as failed', async () => {
  const { deps, calls } = fakes({
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === 'records_sync_start') return { data: 'run-2', error: null };
      if (fn === 'records_upsert') return { data: null, error: { message: 'connection reset' } };
      return { data: { status: 'failed' }, error: null };
    },
  });
  const res = await handleRecordsSync(post(sample, { 'content-type': 'text/csv' }), deps);
  assert.equal(res.status, 500);
  const finish = calls.at(-1);
  assert.equal(finish?.fn, 'records_sync_finish');
  assert.equal(finish?.args.p_error, 'records_upsert: connection reset');
});

test('a bad campus id is refused', async () => {
  const { deps } = fakes();
  const res = await handleRecordsSync(post(sample, { 'content-type': 'text/csv' }, '?campus=RSU;drop'), deps);
  assert.equal(res.status, 400);
});
