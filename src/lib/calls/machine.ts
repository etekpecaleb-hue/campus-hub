/**
 * The call state machine: what the call screen shows, from what happens to a live call (the
 * server's call row and its Broadcast events, the media connecting) and, in mock mode, from the
 * prototype's timeline. Pure functions; the unit tests drive them directly.
 *
 * No React Native or supabase-js here: the unit tests run this file in plain Node.
 */
import { initialSession, type CallPerson, type CallRow, type EndReason, type SessionState } from './types';

// ── The prototype's timeline (mock mode) ─────────────────────────────────────────────────────

/** A group call shows up to this many people besides you; the rest are in the people list. */
export const MAX_TILES = 5;

/** When the mock call rings and is answered (or isn't), in ms from the start: the prototype's timings. */
export const MOCK_TIMING = { ring: 1200, answer: 4200, noAnswer: 9000, firstJoin: 300, nextJoin: 1500 } as const;

export type MockStep = { at: number; phase?: 'ringing' | 'connected' | 'no-answer'; joined?: number };

/**
 * What a mock call does, in order: rings at 1.2 s; someone online answers at 4.2 s, anyone else
 * leaves it at "No answer" at 9 s; a group then fills one person at a time (0.3 s, then every 1.5 s)
 * up to five tiles. Times are from the start of this attempt.
 */
export function mockTimeline(willAnswer: boolean, members: number): MockStep[] {
  const steps: MockStep[] = [{ at: MOCK_TIMING.ring, phase: 'ringing' }];
  if (!willAnswer) return [...steps, { at: MOCK_TIMING.noAnswer, phase: 'no-answer' }];
  steps.push({ at: MOCK_TIMING.answer, phase: 'connected' });
  const joins = Math.min(members, MAX_TILES);
  let at = MOCK_TIMING.answer;
  for (let n = 1; n <= joins; n++) {
    at += n === 1 ? MOCK_TIMING.firstJoin : MOCK_TIMING.nextJoin;
    steps.push({ at, joined: n });
  }
  return steps;
}

// ── Live calls ───────────────────────────────────────────────────────────────────────────────

export type LiveEvent =
  /** The call as the server has it (start_call, answer_call, call_state, a ring). */
  | { type: 'row'; row: CallRow; me: string }
  /** Broadcast on call:<id>. */
  | { type: 'ringing' | 'answered' | 'joined' | 'left' | 'declined'; user: string }
  | { type: 'ended'; reason: EndReason }
  /** The audio and video joined up, or dropped. */
  | { type: 'media'; connected: boolean }
  /** Couldn't start, answer or join (offline, refused, no provider). */
  | { type: 'failed'; notice: string }
  | { type: 'audio-only'; on: boolean }
  | { type: 'tick' }
  | { type: 'retry' };

const has = (v: unknown) => typeof v === 'string' && v.length > 0;

export function peopleOf(row: CallRow, me: string): CallPerson[] {
  return (row.people ?? [])
    .filter((p) => p.id !== me)
    .map((p) => ({
      id: p.id,
      name: p.first_name ?? 'Someone',
      photo: p.avatar,
      here: has(p.joined_at) && !has(p.left_at),
      rang: has(p.rang_at),
      declined: has(p.declined_at),
      left: has(p.joined_at) && has(p.left_at),
    }));
}

function withPerson(state: SessionState, user: string, patch: Partial<CallPerson>): SessionState {
  if (!state.people.some((p) => p.id === user)) return state;
  const people = state.people.map((p) => (p.id === user ? { ...p, ...patch } : p));
  return { ...state, people, joined: people.filter((p) => p.here).length };
}

/** An ended call: closed when it was a real call; otherwise "No answer" (or declined) with Call again. */
function ended(state: SessionState, reason: EndReason): SessionState {
  if (state.phase === 'ended' || state.phase === 'no-answer') return state;
  const answered = state.phase === 'connected' || state.phase === 'connecting' || state.joined > 0;
  return answered && reason === 'completed' ? { ...state, phase: 'ended', outcome: reason } : { ...state, phase: 'no-answer', outcome: reason };
}

/**
 * The next screen state. Phases only move forward (calling → ringing → connecting → connected →
 * ended), so a late or repeated event can't take a call back to ringing.
 */
export function reduce(state: SessionState, event: LiveEvent): SessionState {
  switch (event.type) {
    case 'row': {
      const people = peopleOf(event.row, event.me);
      const next: SessionState = { ...state, callId: event.row.id, people, joined: people.filter((p) => p.here).length };
      if (event.row.status === 'ended') return ended(next, event.row.end_reason ?? 'completed');
      if (event.row.status === 'active' && (state.phase === 'calling' || state.phase === 'ringing')) return { ...next, phase: 'connecting' };
      if (state.phase === 'calling' && people.some((p) => p.rang)) return { ...next, phase: 'ringing' };
      return next;
    }
    case 'ringing': {
      const next = withPerson(state, event.user, { rang: true });
      return next.phase === 'calling' ? { ...next, phase: 'ringing' } : next;
    }
    case 'answered':
    case 'joined': {
      // Your own join (the provider reports everyone) changes nothing here.
      if (!state.people.some((p) => p.id === event.user)) return state;
      const next = withPerson(state, event.user, { here: true, rang: true, left: false });
      return next.phase === 'calling' || next.phase === 'ringing' ? { ...next, phase: 'connecting' } : next;
    }
    case 'left':
      return withPerson(state, event.user, { here: false, left: true });
    case 'declined':
      return withPerson(state, event.user, { declined: true });
    case 'ended':
      return ended(state, event.reason);
    case 'media':
      if (event.connected) return state.phase === 'connecting' ? { ...state, phase: 'connected' } : state;
      return state.phase === 'connected' ? { ...state, phase: 'connecting' } : state;
    case 'failed':
      return state.phase === 'ended' ? state : { ...state, phase: state.phase === 'connected' ? 'ended' : 'no-answer', outcome: 'failed', notice: event.notice };
    case 'audio-only':
      return { ...state, audioOnly: event.on };
    case 'tick':
      return state.phase === 'connected' ? { ...state, seconds: state.seconds + 1 } : state;
    case 'retry':
      return { ...initialSession };
  }
}

/** The line under the name, in the prototype's words. */
export function statusLine(s: SessionState, opts: { group: boolean; ringingCount: number; masked?: boolean; live?: boolean; clock: (seconds: number) => string }): string {
  switch (s.phase) {
    case 'connected':
      return opts.group ? `${opts.clock(s.seconds)} · ${s.joined + 1} in the call` : opts.clock(s.seconds);
    case 'connecting':
      return 'Connecting…';
    case 'no-answer':
      return s.outcome === 'declined' ? 'Declined' : s.outcome === 'failed' ? refusalText(s.notice ?? '') : 'No answer';
    case 'ended':
      return 'Call ended';
    case 'ringing':
      return opts.group ? `Ringing ${opts.ringingCount} people…` : 'Ringing…';
    default:
      // Live runner calls stay inside the app: no numbers at all, masked or not.
      return opts.masked && !opts.live ? 'Calling through a masked number…' : 'Calling…';
  }
}

/** What an error code from the server means to the person calling. */
export function refusalText(code: string): string {
  switch (code) {
    case 'blocked':
      return 'You can’t call this person';
    case 'request_pending':
      return 'You can call once they accept your message request';
    case 'busy':
      return 'They’re on another call';
    case 'slow_down':
      return 'You’re calling too often. Try again in a few minutes';
    case 'group_too_big':
      return 'This group is too big to ring everyone';
    case 'announcements_dont_ring':
      return 'Announcement channels don’t ring';
    case 'order_closed':
      return 'This delivery has ended';
    case 'call_full':
      return 'This call is full';
    case 'nobody_to_ring':
      return 'There’s nobody to ring';
    case 'offline':
      return 'You’re offline';
    case 'calls_not_configured':
    case 'calls_unavailable':
      return 'Calls aren’t available right now';
    case 'needs_app_build':
      return 'Calls need the Campus Hub app (not Expo Go)';
    case 'microphone_denied':
      return 'Allow the microphone to make calls';
    default:
      return 'Couldn’t connect';
  }
}
