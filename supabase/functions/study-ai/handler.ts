/**
 * study-ai: AI study help (summaries, flashcards, quizzes) from live library documents, for
 * signed-in students and staff on the document's campus.
 *
 *   POST { doc_id, kind: 'summary' | 'flashcards' | 'quiz' }
 *     → { state: 'ready', content, cached, coverage, used, limit }
 *       | { state: 'pending' }                     someone's request for the same result is running
 *       | { state: 'limit', used, limit }          today's generations are used up
 *       | { state: 'unavailable', reason }         not_live | no_text | not_allowed | refused
 *
 * How it goes (database side: supabase/migrations/20261207400002_study_ai.sql):
 *   1. study_ai_begin checks the person and the document, serves a cached result (free, not
 *      counted) or claims the slot and counts one generation toward the daily limit;
 *   2. the first time, the file is read from the private bucket and its text cached
 *      (study_ai_save_text): only approved, live documents ever reach the model;
 *   3. one Claude call (claude.ts) with the text and the document's filing — nothing about the
 *      student — and the checked answer is cached for everyone (study_ai_finish);
 *   4. if anything fails, study_ai_fail frees the slot and gives the generation back.
 *
 * Errors: { error } with 401 sign_in_required, 400 bad_request, 503 ai_not_configured | ai_busy,
 * 502 ai_unavailable, 500 server_error. The app shows its own words for these.
 *
 * No Deno APIs here: index.ts wires the real things and the Node tests pass fakes. Never log
 * document text, answers or who asked.
 */

import { DbError, type Rpc } from '../_shared/db.ts';
import type { Log } from '../_shared/log.ts';

import { PROMPT_VERSION, readReply, studyRequest, type Claude, type DocInfo, type Effort } from './claude.ts';
import { extractText, type OpenPdf } from './extract.ts';
import { isKind, type StudyKind } from './schema.ts';

export type StudyDeps = {
  env: (name: string) => string | undefined;
  /** Server-only SQL functions, as the service role. */
  rpc: Rpc;
  /** The signed-in user behind an access token, or null. */
  getUser: (token: string) => Promise<{ id: string } | null>;
  /** A file from the private `library` bucket, or null when it can't be read. */
  download: (filePath: string) => Promise<Uint8Array | null>;
  openPdf: OpenPdf;
  /** Null until ANTHROPIC_API_KEY is set: cached results are still served. */
  claude: Claude | null;
  log?: Log;
  now?: () => number;
};

export type StudyConfig = {
  model: string;
  effort: Effort;
  dailyLimit: number;
  maxChars: number;
  maxPages: number;
  allowedOrigins: string[];
};

export const DEFAULT_MODEL = 'claude-haiku-5-5';
/** Less text than this (a scan with no text layer, a title page) isn't worth a study aid. */
export const MIN_CHARS = 200;

const int = (v: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function studyConfig(env: (name: string) => string | undefined): StudyConfig {
  const model = (env('STUDY_AI_MODEL') ?? '').trim();
  const effort = (env('STUDY_AI_EFFORT') ?? '').trim();
  return {
    model: /^[a-z0-9][a-z0-9.-]{2,63}$/.test(model) ? model : DEFAULT_MODEL,
    effort: effort === 'medium' || effort === 'high' ? effort : 'low',
    dailyLimit: int(env('STUDY_AI_DAILY_LIMIT'), 10, 0, 500),
    // ~240k characters is roughly 60–80k tokens: under the 100k-token line where input prices rise.
    maxChars: int(env('STUDY_AI_MAX_CHARS'), 240_000, 20_000, 600_000),
    maxPages: int(env('STUDY_AI_MAX_PAGES'), 300, 1, 2000),
    allowedOrigins: (env('STUDY_AI_ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

type TextRow = { body: string; method: string; pages: number | null; chars: number; coverage: number | string };
type Begin =
  | { state: 'ready'; content: unknown; model: string | null; created_at: string; coverage: number | string | null }
  | { state: 'pending' }
  | { state: 'limit'; used: number; limit: number }
  | { state: 'unavailable' }
  | { state: 'not_allowed' }
  | {
      state: 'generate';
      usage_id: number;
      used: number;
      limit: number;
      doc: DocInfo & { pages: number | null; size_bytes: number | null; file_path: string };
      text: TextRow | null;
    };

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const coverageOf = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
};

function corsFor(origin: string | null, allowed: string[]): Record<string, string> {
  const allow = allowed.length === 0 ? '*' : origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function json(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

function bearerOf(req: Request): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '');
  return m ? m[1].trim() : null;
}

export async function handleStudy(req: Request, deps: StudyDeps): Promise<Response> {
  const cfg = studyConfig(deps.env);
  const cors = corsFor(req.headers.get('origin'), cfg.allowedOrigins);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' }, cors);

  const variant = `${PROMPT_VERSION}/${cfg.model}`;
  const now = deps.now ?? Date.now;
  const unavailable = (reason: 'not_live' | 'no_text' | 'not_allowed' | 'refused') => json(200, { state: 'unavailable', reason }, cors);
  // The slot this request claimed (and the generation it counted), until the result is stored.
  let slot: { doc: string; kind: StudyKind; usageId: number } | null = null;
  const release = async () => {
    const s = slot;
    slot = null;
    if (s) await deps.rpc('study_ai_fail', { p_doc: s.doc, p_kind: s.kind, p_variant: variant, p_usage_id: s.usageId });
  };

  try {
    const token = bearerOf(req);
    const user = token ? await deps.getUser(token) : null;
    if (!user) return json(401, { error: 'sign_in_required' }, cors);

    let body: Record<string, unknown> = {};
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      // answered below
    }
    const doc = body.doc_id;
    const kind = body.kind;
    if (!isUuid(doc) || !isKind(kind)) return json(400, { error: 'bad_request' }, cors);

    const begin = await deps.rpc<Begin>('study_ai_begin', { p_user: user.id, p_doc: doc, p_kind: kind, p_variant: variant, p_daily_limit: cfg.dailyLimit });
    switch (begin.state) {
      case 'ready': {
        const content = begin.content as Record<string, unknown> | null;
        if (content?.refused === true) return unavailable('refused');
        return json(200, { state: 'ready', content, cached: true, coverage: coverageOf(begin.coverage), used: null, limit: null }, cors);
      }
      case 'pending':
        return json(200, { state: 'pending' }, cors);
      case 'limit':
        return json(200, { state: 'limit', used: Number(begin.used) || 0, limit: Number(begin.limit) || 0 }, cors);
      case 'not_allowed':
        return unavailable('not_allowed');
      case 'generate':
        break;
      default:
        return unavailable('not_live');
    }

    slot = { doc, kind, usageId: begin.usage_id };
    const claude = deps.claude;
    if (!claude) {
      deps.log?.('warn', 'ANTHROPIC_API_KEY is not set');
      await release();
      return json(503, { error: 'ai_not_configured' }, cors);
    }

    // The document's text: cached after the first time anyone asks.
    let text = begin.text ? { body: begin.text.body, coverage: coverageOf(begin.text.coverage) } : null;
    if (!text) {
      const bytes = await deps.download(begin.doc.file_path);
      if (!bytes) {
        deps.log?.('error', 'library file unreadable', { doc });
        await release();
        return json(502, { error: 'ai_unavailable' }, cors);
      }
      const started = now();
      const got = await extractText(bytes, begin.doc.file_path, { openPdf: deps.openPdf, maxChars: cfg.maxChars, maxPages: cfg.maxPages });
      const kept = await deps.rpc<boolean>('study_ai_save_text', { p_doc: doc, p_method: got.method, p_pages: got.pages, p_body: got.body, p_coverage: got.coverage });
      deps.log?.('info', 'text extracted', { doc, method: got.method, pages: got.pages, chars: got.body.length, coverage: got.coverage, ms: now() - started });
      if (!kept) {
        await release();
        return unavailable('not_live');
      }
      text = { body: got.body, coverage: got.coverage };
    }
    if (text.body.trim().length < MIN_CHARS) {
      await release();
      return unavailable('no_text');
    }

    const started = now();
    let reply;
    try {
      reply = await claude.send(studyRequest(kind, begin.doc, text.body, text.coverage, cfg));
    } catch (e) {
      const api = claude.describe?.(e);
      if (!api) throw e;
      const busy = api.status === 429 || api.status === 529;
      deps.log?.('error', 'claude api error', { doc, kind, status: api.status });
      await release();
      return json(busy ? 503 : 502, { error: busy ? 'ai_busy' : 'ai_unavailable' }, cors);
    }

    const result = readReply(kind, reply);
    const tokens = { input_tokens: result.usage.input_tokens, output_tokens: result.usage.output_tokens };
    if (!result.ok) {
      deps.log?.('warn', 'answer not used', { doc, kind, reason: result.reason, model: reply.model, ...tokens });
      if (result.reason === 'refused') {
        // Remembered, so nobody pays for the same refusal again; the person gets the generation back.
        await deps.rpc('study_ai_finish', { p_doc: doc, p_kind: kind, p_variant: variant, p_content: { refused: true }, p_model: reply.model, p_usage: result.usage });
        await release();
        return unavailable('refused');
      }
      await release();
      return json(502, { error: 'ai_unavailable' }, cors);
    }

    const stored = await deps.rpc<boolean>('study_ai_finish', { p_doc: doc, p_kind: kind, p_variant: variant, p_content: result.content, p_model: result.model, p_usage: result.usage });
    slot = null;
    if (!stored) return unavailable('not_live');
    deps.log?.('info', 'generated', { doc, kind, model: result.model, ...tokens, ms: now() - started });
    return json(200, { state: 'ready', content: result.content, cached: false, coverage: text.coverage, used: Number(begin.used), limit: Number(begin.limit) }, cors);
  } catch (e) {
    await release().catch(() => undefined);
    if (e instanceof DbError && e.message.startsWith('bad_kind')) return json(400, { error: 'bad_request' }, cors);
    deps.log?.('error', 'unexpected error', { message: e instanceof Error ? e.message.slice(0, 200) : 'unknown' });
    return json(500, { error: 'server_error' }, cors);
  }
}

/** Biggest file read (the bucket takes 25 MB). */
const MAX_FILE_BYTES = 30 * 1024 * 1024;

/**
 * Reads files from the private `library` bucket with the service key. Paths come from
 * library_docs.file_path (`<campus>/<uploader>/<file>`); anything that could step outside the
 * bucket is refused.
 */
export function libraryFiles({ url, key, fetch: doFetch = fetch }: { url: string; key: string; fetch?: typeof fetch }) {
  return async (filePath: string): Promise<Uint8Array | null> => {
    const parts = filePath.split('/');
    if (!filePath || filePath.includes('\\') || parts.some((p) => !p || p === '.' || p === '..')) return null;
    const headers: Record<string, string> = { apikey: key };
    // New-style secret keys (sb_secret_…) are not JWTs and go only in `apikey`.
    if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;
    const res = await doFetch(`${url}/storage/v1/object/library/${parts.map(encodeURIComponent).join('/')}`, { headers });
    if (!res.ok) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_FILE_BYTES) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.byteLength > MAX_FILE_BYTES ? null : bytes;
  };
}
