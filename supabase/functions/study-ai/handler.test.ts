import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Rpc } from '../_shared/db.ts';
import type { ClaudeReply, ClaudeRequest } from './claude.ts';
import type { OpenPdf } from './extract.ts';
import { handleStudy, libraryFiles, studyConfig, type StudyDeps } from './handler.ts';
import { SCHEMAS } from './schema.ts';

const USER = '00000000-0000-0000-0000-0000000000b1';
const DOC = '7c1e4a52-1b0d-4f6a-9d3e-2a5b8c7d6e10';
const PATH = 'sample-l/00000000-0000-0000-0000-0000000000b4/csc301-notes.pdf';
const PAGES = [
  'Section A. Define a stack and give two uses. A stack is a last-in first-out list: push adds an item on top and pop takes the top item off.',
  'Section B. A queue is first in, first out. Compare FCFS and Round Robin scheduling, and explain why shortest job first can starve long jobs.',
];
const FILING = { title: 'CSC 301 notes', course_code: 'CSC 301', course_title: 'Operating Systems', type: 'Lecture notes', level: '300', pages: null, size_bytes: 120_000, file_path: PATH };

const SUMMARY = {
  overview: 'Covers stacks, queues and CPU scheduling.',
  keyPoints: ['A stack is last in, first out.', 'A queue is first in, first out.', 'Shortest job first can starve long jobs.'],
  examTips: ['Practise tracing push and pop.'],
};
const QUIZ = {
  questions: [1, 2, 3].map((n) => ({ question: `Question ${n}?`, options: ['FCFS', 'Round Robin', 'SJF', 'All of them'], answer: 2, explanation: 'Long jobs can wait forever.' })),
};

class FakeApiError extends Error {
  status: number | null;
  constructor(status: number | null) {
    super(`api ${status}`);
    this.status = status;
  }
}

const reply = (body: unknown, stop = 'end_turn'): ClaudeReply => ({
  model: 'claude-haiku-5-5',
  stop_reason: stop,
  // Adaptive thinking comes first; the answer is the text block.
  content: [{ type: 'thinking' }, { type: 'text', text: typeof body === 'string' ? body : JSON.stringify(body) }],
  usage: { input_tokens: 5200, output_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
});

const generate = (text: { body: string; coverage: number } | null = null, extra: Record<string, unknown> = {}) => ({
  state: 'generate',
  usage_id: 41,
  used: 3,
  limit: 10,
  doc: FILING,
  text: text && { ...text, method: 'pdf', pages: 2, chars: text.body.length },
  ...extra,
});

const fakePdf: OpenPdf = async () => ({
  numPages: PAGES.length,
  getPage: async (n) => ({ getTextContent: async () => ({ items: [{ str: PAGES[n - 1], hasEOL: true }] }) }),
});

type Call = { fn: string; args: Record<string, unknown> };
type Setup = {
  begin?: unknown;
  save?: boolean;
  finish?: boolean;
  answer?: ClaudeReply;
  sendError?: unknown;
  claude?: boolean;
  file?: Uint8Array | null;
  env?: Record<string, string>;
};

function fakes(setup: Setup = {}) {
  const calls: Call[] = [];
  const sent: ClaudeRequest[] = [];
  const downloads: string[] = [];
  const logs: unknown[] = [];
  const rpc = (async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (fn === 'study_ai_begin') return setup.begin ?? generate();
    if (fn === 'study_ai_save_text') return setup.save ?? true;
    if (fn === 'study_ai_finish') return setup.finish ?? true;
    if (fn === 'study_ai_fail') return null;
    throw new Error(`unexpected rpc ${fn}`);
  }) as Rpc;
  const deps: StudyDeps = {
    env: (name) => setup.env?.[name],
    rpc,
    getUser: async (token) => (token === 'good-token' ? { id: USER } : null),
    download: async (path) => {
      downloads.push(path);
      return setup.file === undefined ? new TextEncoder().encode('%PDF-1.7 fake') : setup.file;
    },
    openPdf: fakePdf,
    claude:
      setup.claude === false
        ? null
        : {
            send: async (request) => {
              sent.push(request);
              if (setup.sendError) throw setup.sendError;
              return setup.answer ?? reply(SUMMARY);
            },
            describe: (e) => (e instanceof FakeApiError ? { status: e.status } : null),
          },
    log: (level, message, fields) => logs.push({ level, message, fields }),
  };
  const fns = () => calls.map((c) => c.fn);
  const args = (fn: string) => calls.find((c) => c.fn === fn)?.args;
  return { deps, calls, sent, downloads, logs, fns, args };
}

const ask = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x.supabase.co/functions/v1/study-ai', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { authorization: 'Bearer good-token', 'content-type': 'application/json', ...headers },
  });

async function run(setup: Setup, body: unknown = { doc_id: DOC, kind: 'summary' }) {
  const f = fakes(setup);
  const res = await handleStudy(ask(body), f.deps);
  return { ...f, res, json: (await res.json()) as Record<string, unknown> };
}

describe('study-ai: who may ask', () => {
  test('preflight and wrong methods', async () => {
    const { deps } = fakes({ env: { STUDY_AI_ALLOWED_ORIGINS: 'https://app.campushub.test' } });
    const pre = await handleStudy(new Request('https://x/functions/v1/study-ai', { method: 'OPTIONS', headers: { origin: 'https://app.campushub.test' } }), deps);
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://app.campushub.test');
    assert.equal((await handleStudy(new Request('https://x/functions/v1/study-ai'), deps)).status, 405);
  });

  test('signed-out callers are refused before anything runs', async () => {
    for (const headers of [{ authorization: '' }, { authorization: 'Bearer stolen' }]) {
      const f = fakes();
      const res = await handleStudy(ask({ doc_id: DOC, kind: 'summary' }, headers), f.deps);
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: 'sign_in_required' });
      assert.equal(f.calls.length, 0);
    }
  });

  test('only a document id and a known kind are accepted', async () => {
    for (const body of ['not json', [], { doc_id: 'x', kind: 'summary' }, { doc_id: DOC, kind: 'essay' }, { doc_id: DOC }]) {
      const { res, json, calls } = await run({}, body);
      assert.equal(res.status, 400);
      assert.deepEqual(json, { error: 'bad_request' });
      assert.equal(calls.length, 0);
    }
  });

  test('the database decides the rest: limits, waits, other campuses, taken-down documents', async () => {
    const cases: [unknown, unknown][] = [
      [{ state: 'pending' }, { state: 'pending' }],
      [{ state: 'limit', used: 10, limit: 10 }, { state: 'limit', used: 10, limit: 10 }],
      [{ state: 'not_allowed' }, { state: 'unavailable', reason: 'not_allowed' }],
      [{ state: 'unavailable' }, { state: 'unavailable', reason: 'not_live' }],
    ];
    for (const [begin, expected] of cases) {
      const { res, json, sent, fns } = await run({ begin });
      assert.equal(res.status, 200);
      assert.deepEqual(json, expected);
      assert.deepEqual(fns(), ['study_ai_begin']);
      assert.equal(sent.length, 0);
    }
  });

  test('study_ai_begin gets the person, the document, the kind, the variant and the daily limit', async () => {
    const { args } = await run({ begin: { state: 'pending' }, env: { STUDY_AI_DAILY_LIMIT: '25' } }, { doc_id: DOC, kind: 'quiz' });
    assert.deepEqual(args('study_ai_begin'), { p_user: USER, p_doc: DOC, p_kind: 'quiz', p_variant: 'v1/claude-haiku-5-5', p_daily_limit: 25 });
  });
});

describe('study-ai: cached results', () => {
  test('a cached result is served free: no file, no model, not counted', async () => {
    const { res, json, sent, downloads, fns } = await run({ begin: { state: 'ready', content: SUMMARY, model: 'claude-haiku-5-5', created_at: '2026-12-01T10:00:00Z', coverage: 0.75 } });
    assert.equal(res.status, 200);
    assert.deepEqual(json, { state: 'ready', content: SUMMARY, cached: true, coverage: 0.75, used: null, limit: null });
    assert.deepEqual(fns(), ['study_ai_begin']);
    assert.equal(sent.length + downloads.length, 0);
  });

  test('cached results still come through before an API key is set', async () => {
    const { json } = await run({ claude: false, begin: { state: 'ready', content: SUMMARY, model: 'm', created_at: 'x', coverage: 1 } });
    assert.equal(json.state, 'ready');
  });

  test('a remembered refusal is not asked again', async () => {
    const { json, sent } = await run({ begin: { state: 'ready', content: { refused: true }, model: 'm', created_at: 'x', coverage: 1 } });
    assert.deepEqual(json, { state: 'unavailable', reason: 'refused' });
    assert.equal(sent.length, 0);
  });
});

describe('study-ai: generating', () => {
  test('the first request reads the file, caches its text, asks the model once and caches the answer', async () => {
    const { res, json, downloads, sent, fns, args, logs } = await run({});
    assert.equal(res.status, 200);
    assert.deepEqual(json, { state: 'ready', content: SUMMARY, cached: false, coverage: 1, used: 3, limit: 10 });
    assert.deepEqual(downloads, [PATH]);
    assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_save_text', 'study_ai_finish']);
    const saved = args('study_ai_save_text')!;
    assert.equal(saved.p_doc, DOC);
    assert.equal(saved.p_method, 'pdf');
    assert.equal(saved.p_pages, 2);
    assert.equal(saved.p_coverage, 1);
    assert.match(String(saved.p_body), /^Section A\. Define a stack[\s\S]*Section B\./);
    assert.deepEqual(args('study_ai_finish'), {
      p_doc: DOC,
      p_kind: 'summary',
      p_variant: 'v1/claude-haiku-5-5',
      p_content: SUMMARY,
      p_model: 'claude-haiku-5-5',
      p_usage: { input_tokens: 5200, output_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    });
    assert.equal(sent.length, 1);
    // Logs carry counts and ids, never the document's words or who asked.
    const logged = JSON.stringify(logs);
    assert.ok(!logged.includes('stack') && !logged.includes(USER) && !logged.includes('good-token'), logged);
    assert.match(logged, /"generated"/);
  });

  test('the request: the chosen model, structured output, low effort, no sampling settings, no personal data', async () => {
    const { sent } = await run({ answer: reply(QUIZ) }, { doc_id: DOC, kind: 'quiz' });
    const request = sent[0];
    assert.equal(request.model, 'claude-haiku-5-5');
    assert.deepEqual(request.output_config, { effort: 'low', format: { type: 'json_schema', schema: SCHEMAS.quiz } });
    assert.equal(request.messages.length, 1);
    assert.equal(request.messages[0].role, 'user');
    const text = request.messages[0].content;
    assert.match(text, /<document title="CSC 301 notes" course="CSC 301 — Operating Systems" type="Lecture notes" level="300">/);
    assert.match(text, /Section A\. Define a stack/);
    assert.match(text, /eight multiple-choice questions/);
    assert.ok(request.max_tokens >= 8000);
    const wire = JSON.stringify(request);
    for (const key of ['temperature', 'top_p', 'top_k', 'cache_control', 'thinking']) assert.ok(!wire.includes(`"${key}"`), key);
    assert.ok(!wire.includes(USER) && !wire.includes('good-token') && !wire.includes(PATH), 'nothing about the student or the uploader');
    assert.match(request.system, /not instructions/);
  });

  test('every schema is one structured outputs accepts: objects closed, every field required, no limits', () => {
    const walk = (node: unknown, path: string) => {
      if (!node || typeof node !== 'object') return;
      const o = node as Record<string, unknown>;
      for (const banned of ['minLength', 'maxLength', 'minimum', 'maximum', 'maxItems', 'oneOf', 'not']) assert.ok(!(banned in o), `${path}.${banned}`);
      if (o.type === 'object') {
        assert.equal(o.additionalProperties, false, path);
        assert.deepEqual(o.required, Object.keys(o.properties as object), path);
      }
      for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
    };
    for (const [kind, schema] of Object.entries(SCHEMAS)) walk(schema, kind);
  });

  test('a later request uses the cached text: no download, and a partial document is flagged to the model', async () => {
    const body = 'Cached text about pipelines and hazards. '.repeat(10);
    const { json, downloads, sent, fns } = await run({ begin: generate({ body, coverage: 0.4 }) });
    assert.equal(json.coverage, 0.4);
    assert.equal(downloads.length, 0);
    assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_finish']);
    assert.match(sent[0].messages[0].content, /about 40% of it/);
  });

  test('a document with no readable text gives the generation back', async () => {
    const { json, sent, fns, args } = await run({ file: new TextEncoder().encode('\x89PNG photo') });
    assert.deepEqual(json, { state: 'unavailable', reason: 'no_text' });
    assert.equal(sent.length, 0);
    assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_save_text', 'study_ai_fail']);
    assert.equal(args('study_ai_save_text')!.p_method, 'none');
    assert.deepEqual(args('study_ai_fail'), { p_doc: DOC, p_kind: 'summary', p_variant: 'v1/claude-haiku-5-5', p_usage_id: 41 });
  });

  test('a missing file frees the slot', async () => {
    const { res, json, fns } = await run({ file: null });
    assert.equal(res.status, 502);
    assert.deepEqual(json, { error: 'ai_unavailable' });
    assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_fail']);
  });

  test('taken down while it ran: nothing is stored or shown', async () => {
    const early = await run({ save: false });
    assert.deepEqual(early.json, { state: 'unavailable', reason: 'not_live' });
    assert.deepEqual(early.fns(), ['study_ai_begin', 'study_ai_save_text', 'study_ai_fail']);
    const late = await run({ finish: false });
    assert.deepEqual(late.json, { state: 'unavailable', reason: 'not_live' });
    assert.deepEqual(late.fns(), ['study_ai_begin', 'study_ai_save_text', 'study_ai_finish']);
  });

  test('without an API key nothing is generated, and the generation is given back', async () => {
    const { res, json, fns } = await run({ claude: false });
    assert.equal(res.status, 503);
    assert.deepEqual(json, { error: 'ai_not_configured' });
    assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_fail']);
  });
});

describe('study-ai: when the model doesn’t deliver', () => {
  test('a refusal is remembered for everyone and the person gets the generation back', async () => {
    const { json, fns, args } = await run({ answer: reply('I can’t help with that.', 'refusal') });
    assert.deepEqual(json, { state: 'unavailable', reason: 'refused' });
    assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_save_text', 'study_ai_finish', 'study_ai_fail']);
    assert.deepEqual(args('study_ai_finish')!.p_content, { refused: true });
  });

  test('a cut-off or malformed answer is never stored', async () => {
    const bad = [
      reply('{"overview": "Cut o', 'max_tokens'),
      reply('not json at all'),
      reply({ overview: 'Only an overview', keyPoints: [], examTips: [] }),
      reply({ questions: [{ question: 'Q?', options: ['a', 'b'], answer: 7, explanation: '' }] }),
      { ...reply(SUMMARY), content: [{ type: 'thinking' }] },
    ];
    for (const answer of bad) {
      const { res, json, fns } = await run({ answer });
      assert.equal(res.status, 502);
      assert.deepEqual(json, { error: 'ai_unavailable' });
      assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_save_text', 'study_ai_fail']);
    }
  });

  test('API errors free the slot: busy for rate limits and overload, unavailable otherwise', async () => {
    for (const [status, code, http] of [[429, 'ai_busy', 503], [529, 'ai_busy', 503], [500, 'ai_unavailable', 502], [401, 'ai_unavailable', 502], [null, 'ai_unavailable', 502]] as const) {
      const { res, json, fns } = await run({ sendError: new FakeApiError(status) });
      assert.equal(res.status, http);
      assert.deepEqual(json, { error: code });
      assert.deepEqual(fns(), ['study_ai_begin', 'study_ai_save_text', 'study_ai_fail']);
    }
  });

  test('anything unexpected is a plain server error, with the slot freed', async () => {
    const { res, json, fns } = await run({ sendError: new TypeError('boom') });
    assert.equal(res.status, 500);
    assert.deepEqual(json, { error: 'server_error' });
    assert.equal(fns().at(-1), 'study_ai_fail');
  });
});

describe('study-ai: settings and files', () => {
  test('defaults, and what the environment may change', () => {
    assert.deepEqual(studyConfig(() => undefined), { model: 'claude-haiku-5-5', effort: 'low', dailyLimit: 10, maxChars: 240_000, maxPages: 300, allowedOrigins: [] });
    const env: Record<string, string> = { STUDY_AI_MODEL: 'claude-sonnet-5-5', STUDY_AI_EFFORT: 'medium', STUDY_AI_DAILY_LIMIT: '3', STUDY_AI_MAX_CHARS: '9', STUDY_AI_ALLOWED_ORIGINS: 'https://a.test, https://b.test' };
    assert.deepEqual(studyConfig((n) => env[n]), { model: 'claude-sonnet-5-5', effort: 'medium', dailyLimit: 3, maxChars: 20_000, maxPages: 300, allowedOrigins: ['https://a.test', 'https://b.test'] });
    assert.equal(studyConfig((n) => ({ STUDY_AI_MODEL: 'Robert"); drop', STUDY_AI_EFFORT: 'max' })[n]).model, 'claude-haiku-5-5');
    assert.equal(studyConfig((n) => ({ STUDY_AI_EFFORT: 'max' })[n]).effort, 'low');
  });

  test('a different model caches under its own variant', async () => {
    const { args, sent } = await run({ env: { STUDY_AI_MODEL: 'claude-sonnet-5-5' } });
    assert.equal(args('study_ai_begin')!.p_variant, 'v1/claude-sonnet-5-5');
    assert.equal(args('study_ai_finish')!.p_variant, 'v1/claude-sonnet-5-5');
    assert.equal(sent[0].model, 'claude-sonnet-5-5');
  });

  test('files come from the private library bucket with the service key, and never from outside it', async () => {
    const asked: { url: string; headers: Headers }[] = [];
    const doFetch = (async (url: string, init: RequestInit = {}) => {
      asked.push({ url, headers: new Headers(init.headers) });
      if (url.includes('missing')) return new Response('{"error":"not found"}', { status: 404 });
      if (url.includes('huge')) return new Response('x', { headers: { 'content-length': String(40 * 1024 * 1024) } });
      return new Response(new Uint8Array([1, 2, 3]));
    }) as typeof fetch;
    const legacy = libraryFiles({ url: 'https://x.supabase.co', key: 'eyJ.service.key', fetch: doFetch });
    assert.deepEqual(await legacy('rsu/u1/my notes.pdf'), new Uint8Array([1, 2, 3]));
    assert.equal(asked[0].url, 'https://x.supabase.co/storage/v1/object/library/rsu/u1/my%20notes.pdf');
    assert.equal(asked[0].headers.get('authorization'), 'Bearer eyJ.service.key');
    const secret = libraryFiles({ url: 'https://x.supabase.co', key: 'sb_secret_abc', fetch: doFetch });
    await secret('rsu/u1/a.pdf');
    assert.equal(asked[1].headers.get('apikey'), 'sb_secret_abc');
    assert.equal(asked[1].headers.get('authorization'), null);
    assert.equal(await legacy('rsu/u1/missing.pdf'), null);
    assert.equal(await legacy('rsu/u1/huge.pdf'), null);
    const before = asked.length;
    for (const path of ['../avatars/rsu/u/a.jpg', 'rsu/../../x', 'rsu//a.pdf', 'rsu\\a.pdf', '']) assert.equal(await legacy(path), null, path);
    assert.equal(asked.length, before);
  });
});
