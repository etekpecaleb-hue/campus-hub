import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CallError, createCallApi } from './api';
import { MAX_TILES, MOCK_TIMING, mockTimeline, peopleOf, reduce, refusalText, statusLine, type LiveEvent } from './machine';
import { createMockSession } from './mock';
import { initialSession, type CallRow, type SessionState } from './types';

const ME = '00000000-0000-0000-0000-0000000000d0';
const BISI = '00000000-0000-0000-0000-0000000000d1';
const FOLA = '00000000-0000-0000-0000-0000000000d5';
const CALL = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** A fake clock for the mock provider's timers. */
function fakeTimers() {
  let now = 0;
  let next = 1;
  const jobs = new Map<number, { at: number; fn: () => void; every?: number }>();
  return {
    timers: {
      setTimeout: (fn: () => void, ms: number) => (jobs.set(next, { at: now + ms, fn }), next++),
      clearTimeout: (h: unknown) => void jobs.delete(h as number),
      setInterval: (fn: () => void, ms: number) => (jobs.set(next, { at: now + ms, fn, every: ms }), next++),
      clearInterval: (h: unknown) => void jobs.delete(h as number),
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, job] = due;
        now = job.at;
        if (job.every) job.at += job.every;
        else jobs.delete(id);
        job.fn();
      }
      now = end;
    },
    pending: () => jobs.size,
  };
}

const row = (patch: Partial<CallRow> = {}): CallRow => ({
  id: CALL,
  kind: 'voice',
  status: 'ringing',
  chat_id: '11111111-1111-4111-8111-111111111111',
  started_by: ME,
  started_at: '2026-12-07T10:00:00Z',
  ring_until: '2026-12-07T10:00:45Z',
  room: `call-${CALL}`,
  people: [
    { id: ME, first_name: 'Amara', joined_at: '2026-12-07T10:00:00Z' },
    { id: BISI, first_name: 'Bisi', avatar: 'media/bisi.jpg' },
  ],
  ...patch,
});

const run = (events: LiveEvent[], from: SessionState = initialSession) => events.reduce(reduce, from);

// ── The mock provider ───────────────────────────────────────────────────────────────────────

describe('mock calls keep the prototype’s timings', () => {
  test('the timeline: rings at 1.2 s, answered at 4.2 s, or no answer at 9 s', () => {
    assert.deepEqual(mockTimeline(true, 0), [
      { at: 1200, phase: 'ringing' },
      { at: 4200, phase: 'connected' },
    ]);
    assert.deepEqual(mockTimeline(false, 3), [
      { at: 1200, phase: 'ringing' },
      { at: 9000, phase: 'no-answer' },
    ]);
  });

  test('a group fills one person at a time, up to five tiles', () => {
    const joins = mockTimeline(true, 8).filter((s) => s.joined !== undefined);
    assert.equal(joins.length, MAX_TILES);
    assert.deepEqual(
      joins.map((s) => s.at),
      [4500, 6000, 7500, 9000, 10500],
    );
    assert.equal(mockTimeline(true, 2).filter((s) => s.joined !== undefined).length, 2);
  });

  test('phases in order, and the clock ticks once connected', () => {
    const t = fakeTimers();
    const session = createMockSession({ willAnswer: true }, t.timers);
    const seen: string[] = [];
    session.subscribe((s) => seen.push(s.phase));
    assert.equal(session.getState().phase, 'calling');
    t.advance(MOCK_TIMING.ring - 1);
    assert.equal(session.getState().phase, 'calling');
    t.advance(1);
    assert.equal(session.getState().phase, 'ringing');
    t.advance(MOCK_TIMING.answer - MOCK_TIMING.ring);
    assert.equal(session.getState().phase, 'connected');
    t.advance(134_000);
    assert.equal(session.getState().seconds, 134);
    assert.equal(clock(session.getState().seconds), '2:14');
    assert.deepEqual([...new Set(seen)], ['ringing', 'connected']);
    session.hangUp();
    assert.equal(t.pending(), 0, 'hanging up stops every timer');
  });

  test('nobody online: no answer, then Call again starts over', () => {
    const t = fakeTimers();
    const session = createMockSession({ willAnswer: false }, t.timers);
    t.advance(MOCK_TIMING.noAnswer);
    assert.equal(session.getState().phase, 'no-answer');
    session.retry();
    assert.equal(session.getState().phase, 'calling');
    t.advance(MOCK_TIMING.ring);
    assert.equal(session.getState().phase, 'ringing');
    t.advance(MOCK_TIMING.noAnswer);
    assert.equal(session.getState().phase, 'no-answer');
    assert.equal(session.getState().seconds, 0);
    session.dispose();
    assert.equal(t.pending(), 0);
  });

  test('group joins arrive after the answer', () => {
    const t = fakeTimers();
    const session = createMockSession({ willAnswer: true, members: ['a', 'b', 'c'] }, t.timers);
    t.advance(MOCK_TIMING.answer + MOCK_TIMING.firstJoin);
    assert.equal(session.getState().joined, 1);
    t.advance(MOCK_TIMING.nextJoin * 5);
    assert.equal(session.getState().joined, 3);
    session.dispose();
  });

  test('the status line reads as before', () => {
    const at = (s: Partial<SessionState>) => ({ ...initialSession, ...s });
    assert.equal(statusLine(at({}), { group: false, ringingCount: 1, clock }), 'Calling…');
    assert.equal(statusLine(at({}), { group: false, ringingCount: 1, masked: true, clock }), 'Calling through a masked number…');
    assert.equal(statusLine(at({ phase: 'ringing' }), { group: true, ringingCount: 4, clock }), 'Ringing 4 people…');
    assert.equal(statusLine(at({ phase: 'connected', seconds: 75, joined: 2 }), { group: true, ringingCount: 4, clock }), '1:15 · 3 in the call');
    assert.equal(statusLine(at({ phase: 'no-answer' }), { group: false, ringingCount: 1, clock }), 'No answer');
  });
});

// ── The live state machine ──────────────────────────────────────────────────────────────────

describe('live call state', () => {
  test('people show by first name and photo, without you', () => {
    const people = peopleOf(row(), ME);
    assert.deepEqual(people, [{ id: BISI, name: 'Bisi', photo: 'media/bisi.jpg', here: false, rang: false, declined: false, left: false }]);
  });

  test('calling → ringing → connecting → connected, and the clock', () => {
    let s = run([{ type: 'row', row: row(), me: ME }]);
    assert.equal(s.phase, 'calling');
    assert.equal(s.callId, CALL);
    s = run([{ type: 'ringing', user: BISI }], s);
    assert.equal(s.phase, 'ringing');
    s = run([{ type: 'answered', user: BISI }], s);
    assert.equal(s.phase, 'connecting');
    assert.equal(s.joined, 1);
    s = run([{ type: 'tick' }], s);
    assert.equal(s.seconds, 0, 'the clock waits for the audio');
    s = run([{ type: 'media', connected: true }, { type: 'tick' }, { type: 'tick' }], s);
    assert.equal(s.phase, 'connected');
    assert.equal(s.seconds, 2);
  });

  test('your own join (the provider reports everyone) doesn’t count as an answer', () => {
    const s = run([{ type: 'row', row: row(), me: ME }, { type: 'joined', user: ME }]);
    assert.equal(s.phase, 'calling');
  });

  test('a late event can’t take a call back to ringing', () => {
    const s = run([
      { type: 'row', row: row(), me: ME },
      { type: 'answered', user: BISI },
      { type: 'media', connected: true },
      { type: 'ringing', user: BISI },
      { type: 'row', row: row({ status: 'active' }), me: ME },
    ]);
    assert.equal(s.phase, 'connected');
  });

  test('ending: a finished call closes; an unanswered one shows why', () => {
    const talked = run([{ type: 'row', row: row(), me: ME }, { type: 'answered', user: BISI }, { type: 'media', connected: true }, { type: 'ended', reason: 'completed' }]);
    assert.equal(talked.phase, 'ended');
    const declined = run([{ type: 'row', row: row(), me: ME }, { type: 'declined', user: BISI }, { type: 'ended', reason: 'declined' }]);
    assert.equal(declined.phase, 'no-answer');
    assert.equal(statusLine(declined, { group: false, ringingCount: 1, clock }), 'Declined');
    const missed = run([{ type: 'row', row: row({ status: 'ended', end_reason: 'missed', ended_at: '2026-12-07T10:00:46Z' }), me: ME }]);
    assert.equal(missed.phase, 'no-answer');
    assert.equal(statusLine(missed, { group: false, ringingCount: 1, clock }), 'No answer');
  });

  test('group calls count who is in', () => {
    const group = row({ title: 'Study group', people: [...row().people!, { id: FOLA, first_name: 'Fola' }] });
    const s = run([{ type: 'row', row: group, me: ME }, { type: 'joined', user: BISI }, { type: 'media', connected: true }, { type: 'declined', user: FOLA }]);
    assert.equal(s.joined, 1);
    assert.equal(statusLine(s, { group: true, ringingCount: 2, clock }), '0:00 · 2 in the call');
    assert.equal(s.people.find((p) => p.id === FOLA)?.declined, true);
    const later = run([{ type: 'left', user: BISI }], s);
    assert.equal(later.joined, 0);
    assert.equal(later.people.find((p) => p.id === BISI)?.left, true);
  });

  test('failing to connect explains itself in words', () => {
    const s = run([{ type: 'failed', notice: 'needs_app_build' }]);
    assert.equal(s.phase, 'no-answer');
    assert.equal(statusLine(s, { group: false, ringingCount: 1, clock }), 'Calls need the Campus Hub app (not Expo Go)');
    assert.equal(refusalText('busy'), 'They’re on another call');
    assert.equal(refusalText('slow_down'), 'You’re calling too often. Try again in a few minutes');
  });

  test('a weak network switches to sound only; a retry starts over', () => {
    const s = run([{ type: 'row', row: row(), me: ME }, { type: 'audio-only', on: true }]);
    assert.equal(s.audioOnly, true);
    assert.deepEqual(run([{ type: 'retry' }], s), initialSession);
  });

  test('live runner calls never mention numbers', () => {
    assert.equal(statusLine(initialSession, { group: false, ringingCount: 1, masked: true, live: true, clock }), 'Calling…');
  });
});

// ── The API ─────────────────────────────────────────────────────────────────────────────────

describe('call api', () => {
  function api(answer: (url: string, body: Record<string, unknown>) => Response, token: string | null = 'tok') {
    const sent: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
    const client = createCallApi({
      url: 'https://x.supabase.co/',
      anonKey: 'anon',
      token: async () => token,
      fetch: (async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        sent.push({ url, body, auth: new Headers(init.headers).get('authorization') });
        return answer(url, body);
      }) as typeof fetch,
    });
    return { client, sent };
  }

  test('starting a call sends its id, kind and place', async () => {
    const { client, sent } = api(() => new Response(JSON.stringify(row())));
    const r = await client.start({ id: CALL, kind: 'video', order: 'order-1' });
    assert.equal(r.id, CALL);
    assert.deepEqual(sent[0], { url: 'https://x.supabase.co/rest/v1/rpc/start_call', body: { p_id: CALL, p_kind: 'video', p_chat: null, p_order: 'order-1' }, auth: 'Bearer tok' });
  });

  test('the room pass comes from call-token', async () => {
    const { client, sent } = api(() => new Response(JSON.stringify({ url: 'wss://x', token: 't', room: `call-${CALL}`, identity: ME, kind: 'voice', expires_at: 1 })));
    await client.roomPass(CALL);
    assert.equal(sent[0].url, 'https://x.supabase.co/functions/v1/call-token');
    assert.deepEqual(sent[0].body, { call_id: CALL });
  });

  test('refusals arrive as codes', async () => {
    const { client } = api(() => new Response(JSON.stringify({ message: 'busy', code: 'P0001' }), { status: 400 }));
    await assert.rejects(client.start({ id: CALL, kind: 'voice', chat: 'c' }), (e: unknown) => e instanceof CallError && e.code === 'busy');
    const fn = api(() => new Response(JSON.stringify({ error: 'answer_first' }), { status: 409 }));
    await assert.rejects(fn.client.roomPass(CALL), (e: unknown) => e instanceof CallError && e.code === 'answer_first');
  });

  test('signed out or offline', async () => {
    await assert.rejects(api(() => new Response('{}'), null).client.answer(CALL), (e: unknown) => e instanceof CallError && e.code === 'sign_in_required');
    const offline = createCallApi({ url: 'https://x', anonKey: 'a', token: async () => 't', fetch: (async () => Promise.reject(new Error('down'))) as typeof fetch });
    await assert.rejects(offline.end(CALL), (e: unknown) => e instanceof CallError && e.code === 'offline');
  });
});
