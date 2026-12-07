import assert from 'node:assert/strict';
import { test } from 'node:test';

import { docs } from '../../data/library';
import { createLibraryApi, toStudyAnswer, toStudyContent } from './api';
import { coverFor, courseCode, megabytes, toLiveDoc } from './map';
import { CANNED_STUDY, createMockLibrary, searchSample } from './mock';
import { LibraryError, isLiveDoc, libraryMessage, type ShelfRow, type StudyContent } from './types';

const USER = '00000000-0000-0000-0000-0000000000b1';
const jwt = (sub: string) => `x.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.y`;

const row = (over: Partial<ShelfRow> = {}): ShelfRow => ({
  id: '7a1d0c0d-0000-4000-8000-000000000001',
  campus_id: 'rsu',
  title: 'Data Structures — complete notes',
  course_code: 'CSC 301',
  course_title: 'Data Structures',
  type: 'Lecture notes',
  level: '300L',
  department_id: '20000000-0000-0000-0000-000000000001',
  department: 'Computer Science',
  faculty_id: '10000000-0000-0000-0000-000000000001',
  faculty: 'Faculty of Science',
  uploader_id: USER,
  uploader_name: 'Tobi Test',
  uploader_role: 'Student',
  session: '2025/2026',
  pages: 120,
  size_bytes: 6_082_000,
  file_path: `rsu/${USER}/notes.pdf`,
  summary: 'Stacks, queues and trees.',
  contents: ['Stacks', 'Queues'],
  status: 'live',
  verified: true,
  downloads: 14,
  review_note: null,
  reviewed_at: '2026-12-06T10:00:00Z',
  created_at: '2026-12-01T10:00:00Z',
  ...over,
});

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

function fakeApi(respond: (c: Call) => { status?: number; body?: unknown } | Promise<never>, token: string | null = jwt(USER)) {
  const calls: Call[] = [];
  const api = createLibraryApi({
    url: 'https://project.supabase.co/',
    anonKey: 'sb_publishable_test',
    token: () => token,
    fetch: (async (input: string, init: RequestInit) => {
      const c: Call = { url: String(input), method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const r = await respond(c);
      return new Response(r.body === undefined ? '' : JSON.stringify(r.body), { status: r.status ?? 200 });
    }) as typeof fetch,
  });
  return { api, calls };
}

// ── Rows → what screens show ─────────────────────────────────────────────────────────────────

test('a shelf row becomes a document the screens already know how to show', () => {
  const d = toLiveDoc(row());
  assert.equal(d.course, 'CSC 301');
  assert.equal(d.courseTitle, 'Data Structures');
  assert.deepEqual(d.uploader, { name: 'Tobi Test', role: 'Student' });
  assert.equal(d.sizeMB, 5.8);
  assert.equal(d.rating, 0);
  assert.equal(d.filePath, `rsu/${USER}/notes.pdf`);
  assert.ok(isLiveDoc(d));
  assert.ok(!isLiveDoc(docs[0]), 'the prototype’s samples are not live documents');
  const bare = toLiveDoc(row({ course_title: null, department: null, uploader_name: null, pages: null, size_bytes: null, contents: null, summary: null }));
  assert.equal(bare.courseTitle, '');
  assert.equal(bare.uploader.name, 'A student');
  assert.equal(bare.pages, 0);
  assert.equal(bare.sizeMB, 0);
  assert.deepEqual(bare.contents, []);
});

test('covers are generated from the id, always the same and always readable', () => {
  assert.equal(coverFor('abc'), coverFor('abc'));
  const seen = new Set(Array.from({ length: 200 }, (_, i) => coverFor(`doc-${i}`)));
  assert.ok(seen.size > 4);
  for (const c of seen) assert.ok(!['gold', 'peach', 'blush'].includes(c), `${c} is too light for white text`);
});

test('course codes are tidied the way the database does it', () => {
  assert.equal(courseCode('csc301'), 'CSC 301');
  assert.equal(courseCode(' CSC-301 '), 'CSC 301');
  assert.equal(courseCode('gst  301a'), 'GST 301A');
  assert.equal(courseCode('Entrepreneurship  studies'), 'ENTREPRENEURSHIP STUDIES');
});

test('sizes read like the prototype’s', () => {
  assert.equal(megabytes(3_355_443), 3.2);
  assert.equal(megabytes(20_000), 0.1);
  assert.equal(megabytes(null), 0);
});

// ── The HTTP calls ───────────────────────────────────────────────────────────────────────────

test('search calls search_library with the filters and maps the rows', async () => {
  const { api, calls } = fakeApi(() => ({ body: [row()] }));
  const found = await api.search({ query: '  data struct ', course: 'CSC 301', type: 'Lecture notes' });
  assert.equal(found.length, 1);
  assert.equal(found[0].title, 'Data Structures — complete notes');
  const c = calls[0];
  assert.equal(c.url, 'https://project.supabase.co/rest/v1/rpc/search_library');
  assert.equal(c.method, 'POST');
  assert.equal(c.headers.Authorization, `Bearer ${jwt(USER)}`);
  assert.equal(c.headers.apikey, 'sb_publishable_test');
  assert.deepEqual(c.body, { p_query: 'data struct', p_course: 'CSC 301', p_type: 'Lecture notes', p_level: null, p_department: null, p_faculty: null, p_limit: 30, p_offset: 0 });
});

test('the database’s error codes come through; anything else is a generic failure', async () => {
  const { api } = fakeApi(() => ({ status: 400, body: { code: 'P0001', message: 'doc_not_found' } }));
  await assert.rejects(api.recordDownload('x'), (e: unknown) => e instanceof LibraryError && e.code === 'doc_not_found' && e.status === 400);
  const { api: api2 } = fakeApi(() => ({ status: 500, body: { message: 'relation "x" does not exist' } }));
  await assert.rejects(api2.queue(), (e: unknown) => e instanceof LibraryError && e.code === 'failed_500');
  const { api: api3 } = fakeApi(() => Promise.reject(new TypeError('Network request failed')));
  await assert.rejects(api3.saved(), (e: unknown) => e instanceof LibraryError && e.code === 'offline');
  assert.equal(libraryMessage(new LibraryError('offline')), 'You’re offline — try again when you have signal.');
  assert.ok(!libraryMessage(new LibraryError('relation "x" does not exist')).includes('relation'), 'server text never reaches a toast');
});

test('nothing is sent without a sign-in', async () => {
  const { api, calls } = fakeApi(() => ({ body: [] }), null);
  await assert.rejects(api.shelf(), (e: unknown) => e instanceof LibraryError && e.code === 'sign_in_required');
  assert.equal(calls.length, 0);
});

test('bookmarks and progress write your own rows; progress is clamped', async () => {
  const { api, calls } = fakeApi(() => ({ status: 201 }));
  await api.setSaved('doc-1', true);
  await api.setSaved('doc-1', false);
  await api.setProgress('doc-1', 1.7);
  assert.equal(calls[0].url, 'https://project.supabase.co/rest/v1/library_saves?on_conflict=doc_id,user_id');
  assert.deepEqual(calls[0].body, { doc_id: 'doc-1', user_id: USER });
  assert.equal(calls[0].headers.Prefer, 'resolution=ignore-duplicates,return=minimal');
  assert.equal(calls[1].method, 'DELETE');
  assert.equal(calls[1].url, 'https://project.supabase.co/rest/v1/library_saves?doc_id=eq.doc-1');
  assert.deepEqual(calls[2].body, { doc_id: 'doc-1', user_id: USER, progress: 1 });
  assert.equal(calls[2].headers.Prefer, 'resolution=merge-duplicates,return=minimal');
});

test('your uploads are filtered by your own id; reviews go to the staff portal’s account', async () => {
  const seen: string[] = [];
  const { api, calls } = fakeApi((c) => {
    seen.push(c.url);
    return { body: c.url.includes('review_library_doc') ? 'declined' : [] };
  });
  await api.mine();
  assert.ok(seen[0].includes(`uploader_id=eq.${USER}`));
  assert.equal(await api.review('doc-1', false, 'Pages are missing'), 'declined');
  assert.deepEqual(calls[1].body, { p_doc: 'doc-1', p_approve: false, p_note: 'Pages are missing' });
});

test('study help goes to the study-ai function and comes back checked', async () => {
  const content = { overview: 'Trees and graphs', keyPoints: ['Know BFS vs DFS'], examTips: ['Draw the tree'] };
  const { api, calls } = fakeApi(() => ({ body: { state: 'ready', content, cached: true, coverage: 0.8, used: null, limit: 10 } }));
  const answer = await api.study('doc-1', 'summary');
  assert.equal(calls[0].url, 'https://project.supabase.co/functions/v1/study-ai');
  assert.deepEqual(calls[0].body, { doc_id: 'doc-1', kind: 'summary' });
  assert.equal(answer.state, 'ready');
  assert.ok(answer.state === 'ready' && answer.content.kind === 'summary' && answer.content.summary.keyPoints[0] === 'Know BFS vs DFS');
  assert.ok(answer.state === 'ready' && answer.cached && answer.coverage === 0.8 && answer.limit === 10);
});

test('limits, waits and refusals are answers, not errors', () => {
  assert.deepEqual(toStudyAnswer('quiz', { state: 'limit', used: 10, limit: 10 }), { state: 'limit', used: 10, limit: 10 });
  assert.deepEqual(toStudyAnswer('quiz', { state: 'pending' }), { state: 'pending' });
  assert.deepEqual(toStudyAnswer('quiz', { state: 'unavailable', reason: 'no_text' }), { state: 'unavailable', reason: 'no_text' });
  assert.deepEqual(toStudyAnswer('quiz', { state: 'unavailable', reason: 'whatever' }), { state: 'unavailable', reason: 'not_live' });
  assert.throws(() => toStudyAnswer('quiz', { state: 'nonsense' }), (e: unknown) => e instanceof LibraryError && e.code === 'bad_answer');
});

test('a malformed answer is refused; a usable one is trimmed to what the screen can show', () => {
  assert.throws(() => toStudyContent('summary', { overview: '', keyPoints: [] }), LibraryError);
  assert.throws(() => toStudyContent('flashcards', { cards: [{ front: 'only a front' }] }), LibraryError);
  const quiz = toStudyContent('quiz', {
    questions: [
      { question: 'Q1', options: ['a', 'b', 'c', 'd'], answer: 2, explanation: 'c' },
      { question: 'Q2', options: ['a', 'b'], answer: 5, explanation: 'out of range' },
      { question: '', options: ['a', 'b'], answer: 0, explanation: 'no question' },
    ],
  });
  assert.ok(quiz.kind === 'quiz' && quiz.questions.length === 1 && quiz.questions[0].answer === 2);
});

// ── Mock mode ────────────────────────────────────────────────────────────────────────────────

test('mock search is the prototype’s own filter over the sample documents', async () => {
  const mock = createMockLibrary();
  assert.equal((await mock.search()).length, docs.length);
  const pq = await mock.search({ type: 'Past questions' });
  assert.ok(pq.length > 0 && pq.every((d) => d.type === 'Past questions'));
  const csc305 = await mock.search({ course: 'CSC 305' });
  assert.ok(csc305.every((d) => d.course === 'CSC 305'));
  const q = searchSample({ query: 'operating' });
  assert.deepEqual(q, docs.filter((d) => `${d.title} ${d.course} ${d.courseTitle}`.toLowerCase().includes('operating')));
  assert.equal(await mock.doc('nope'), null);
  assert.equal((await mock.doc(docs[0].id))?.title, docs[0].title);
});

const raw = (c: StudyContent) => (c.kind === 'summary' ? c.summary : c);

test('mock study help returns the canned results, free and unlimited', async () => {
  const mock = createMockLibrary();
  for (const kind of ['summary', 'flashcards', 'quiz'] as const) {
    const a = await mock.study(docs[0].id, kind);
    assert.ok(a.state === 'ready' && a.content.kind === kind && a.used === null);
    // The canned results pass the same checks as the model's answers.
    assert.deepEqual(toStudyContent(kind, raw(CANNED_STUDY[kind])), CANNED_STUDY[kind]);
  }
  const quiz = CANNED_STUDY.quiz;
  assert.ok(quiz.kind === 'quiz' && quiz.questions[0].options[quiz.questions[0].answer] === 'SJF', 'the prototype’s answer: SJF');
});

test('mock courses are counted from the samples', async () => {
  const courses = await createMockLibrary().courses();
  const csc305 = courses.find((c) => c.code === 'CSC 305');
  assert.ok(csc305 && csc305.docs === docs.filter((d) => d.course === 'CSC 305').length);
  assert.deepEqual(courses.map((c) => c.code), [...courses.map((c) => c.code)].sort((a, b) => a.localeCompare(b)));
});
