/**
 * records-sync: brings the university's student records into Campus Hub.
 *
 * Every call needs the shared secret in `x-records-sync-secret` (RECORDS_SYNC_SECRET). Ways in:
 *
 *   POST  text/csv                      the nightly export itself      ?campus=rsu (default DEFAULT_CAMPUS)
 *   POST  { campus, rows: [...] }       the ICTC pushes rows as JSON
 *   POST  { campus, pull: 'api' }       fetch RECORDS_API_URL (Bearer RECORDS_API_TOKEN): JSON rows or CSV
 *   POST  { campus, pull: 'storage', path? }
 *                                       read a CSV the ICTC dropped in the private `records-imports`
 *                                       bucket (the newest file under `<campus>/` if no path)
 *   POST  { campus, pull: 'auto' }      'api' when RECORDS_API_URL is set, otherwise 'storage'
 *                                       (what the nightly schedule sends)
 *
 * Rows are checked against the contract (../_shared/records.ts); bad rows are reported, not
 * imported. The rest go to the database in batches (records_upsert), and records_sync_finish then
 * re-checks students waiting for verification.
 *
 * No Deno APIs here: index.ts wires the real Supabase client, and the Node tests pass fakes.
 */

import { batches, normalizeRecords, recordsFromCsv, type Parsed, type RecordError } from '../_shared/records.ts';
import { sameSecret } from '../_shared/webhook.ts';

export type RpcResult = { data: unknown; error: { message: string } | null };

export type SyncDeps = {
  env: (name: string) => string | undefined;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
  fetch: typeof fetch;
  /** Text of a file in storage, or null if missing. */
  readFile: (bucket: string, path: string) => Promise<string | null>;
  /** The newest file's path under a folder, or null if the folder is empty. */
  newestFile: (bucket: string, folder: string) => Promise<string | null>;
};

export const BUCKET = 'records-imports';
const BATCH = 500;
/** How many bad rows to echo back (all of them are kept on the run). */
const ECHO_ERRORS = 50;

type Source = 'api' | 'csv';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function call<T>(deps: SyncDeps, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await deps.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

/** Rows from the ICTC's API: a JSON array, `{ data: [...] }`, `{ students: [...] }`, or CSV text. */
async function pullApi(deps: SyncDeps): Promise<Parsed> {
  const url = deps.env('RECORDS_API_URL');
  if (!url) throw new Error('RECORDS_API_URL is not set');
  const token = deps.env('RECORDS_API_TOKEN');
  const res = await deps.fetch(url, { headers: { accept: 'application/json, text/csv', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  if (!res.ok) throw new Error(`records API answered ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('csv')) return recordsFromCsv(await res.text());
  const body = (await res.json()) as unknown;
  const list = Array.isArray(body) ? body : ((body as { data?: unknown; students?: unknown })?.data ?? (body as { students?: unknown })?.students);
  if (!Array.isArray(list)) throw new Error('records API did not return a list of students');
  return normalizeRecords(list as Record<string, unknown>[]);
}

async function pullStorage(deps: SyncDeps, campus: string, path?: string): Promise<{ parsed: Parsed; path: string }> {
  const file = path ?? (await deps.newestFile(BUCKET, campus));
  if (!file) throw new Error(`no export found in ${BUCKET}/${campus}/`);
  const text = await deps.readFile(BUCKET, file);
  if (text === null) throw new Error(`${BUCKET}/${file} not found`);
  return { parsed: recordsFromCsv(text), path: file };
}

export async function handleRecordsSync(req: Request, deps: SyncDeps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  if (!sameSecret(req.headers.get('x-records-sync-secret'), deps.env('RECORDS_SYNC_SECRET'))) return json(401, { error: 'unauthorised' });

  const url = new URL(req.url);
  const type = req.headers.get('content-type') ?? '';
  let campus = url.searchParams.get('campus') ?? deps.env('DEFAULT_CAMPUS') ?? 'rsu';
  let parsed: Parsed;
  let source: Source;
  let triggeredBy = req.headers.get('x-triggered-by') ?? 'push';
  let file: string | undefined;

  try {
    if (type.includes('csv')) {
      parsed = recordsFromCsv(await req.text());
      source = 'csv';
    } else {
      const body = ((await req.json().catch(() => ({}))) ?? {}) as { campus?: string; rows?: unknown; pull?: string; path?: string };
      if (body.campus) campus = body.campus;
      if (Array.isArray(body.rows)) {
        parsed = normalizeRecords(body.rows as Record<string, unknown>[]);
        source = 'api';
      } else {
        const pull = body.pull === 'auto' || !body.pull ? (deps.env('RECORDS_API_URL') ? 'api' : 'storage') : body.pull;
        if (!req.headers.get('x-triggered-by')) triggeredBy = 'schedule';
        if (pull === 'api') {
          parsed = await pullApi(deps);
          source = 'api';
        } else if (pull === 'storage') {
          const got = await pullStorage(deps, campus, body.path);
          parsed = got.parsed;
          file = got.path;
          source = 'csv';
        } else {
          return json(400, { error: `unknown pull "${body.pull}"` });
        }
      }
    }
  } catch (e) {
    return json(502, { error: e instanceof Error ? e.message : String(e) });
  }

  if (!/^[a-z0-9-]{2,32}$/.test(campus)) return json(400, { error: 'bad campus id' });
  // A file that couldn't be read at all (no header, missing columns) isn't an import.
  if (parsed.records.length === 0 && parsed.errors.length > 0) return json(422, { campus, errors: parsed.errors.slice(0, ECHO_ERRORS) });

  let runId: string | undefined;
  try {
    runId = await call<string>(deps, 'records_sync_start', { p_campus: campus, p_source: source, p_triggered_by: file ? `${triggeredBy} · ${file}` : triggeredBy });
    const totals = { received: 0, added: 0, updated: 0, faculties_added: 0, departments_added: 0, revoked: 0, restored: 0 };
    const rejected: RecordError[] = [...parsed.errors];
    for (const batch of batches(parsed.records, BATCH)) {
      const r = await call<typeof totals & { rejected: RecordError[] }>(deps, 'records_upsert', { p_run: runId, p_rows: batch });
      for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += Number(r[k] ?? 0);
      rejected.push(...(r.rejected ?? []));
    }
    const run = await call<{ matched: number; queued: number; status: string }>(deps, 'records_sync_finish', { p_run: runId, p_error: null, p_rejected: parsed.errors });
    return json(200, {
      run_id: runId,
      campus,
      source,
      file,
      ...totals,
      received: totals.received + parsed.errors.length,
      matched: run.matched,
      queued: run.queued,
      rejected_count: rejected.length,
      rejected: rejected.slice(0, ECHO_ERRORS),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (runId) await deps.rpc('records_sync_finish', { p_run: runId, p_error: message, p_rejected: parsed.errors }).catch(() => undefined);
    return json(500, { run_id: runId, error: message });
  }
}
