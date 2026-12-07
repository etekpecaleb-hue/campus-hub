/**
 * The mock provider: the prototype's call, unchanged. It rings after 1.2 s; someone online answers
 * at 4.2 s (anyone else: "No answer" at 9 s); group calls fill up one person at a time; the clock
 * ticks once connected. The call screen shows the stand-in feeds (data/call-feeds) as before.
 *
 * No React Native here: the unit tests run this file in plain Node with fake timers.
 */
import { mockTimeline } from './machine';
import { initialSession, type CallSession, type SessionState } from './types';

type Timers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
};

const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
};

export function createMockSession(call: { willAnswer: boolean; members?: string[] }, timers: Timers = realTimers): CallSession {
  let state: SessionState = { ...initialSession };
  const listeners = new Set<(s: SessionState) => void>();
  let pending: unknown[] = [];
  let clock: unknown = null;

  const set = (patch: Partial<SessionState>) => {
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state);
  };

  const stop = () => {
    for (const h of pending) timers.clearTimeout(h);
    pending = [];
    if (clock !== null) timers.clearInterval(clock);
    clock = null;
  };

  const run = () => {
    for (const step of mockTimeline(call.willAnswer, call.members?.length ?? 0)) {
      pending.push(
        timers.setTimeout(() => {
          if (step.phase) set({ phase: step.phase });
          if (step.joined !== undefined) set({ joined: step.joined });
          if (step.phase === 'connected' && clock === null) clock = timers.setInterval(() => set({ seconds: state.seconds + 1 }), 1000);
        }, step.at),
      );
    }
  };
  run();

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // The prototype keeps these on the screen only.
    setMuted: () => undefined,
    setCamera: () => undefined,
    setFacing: () => undefined,
    setSpeaker: () => undefined,
    retry() {
      stop();
      set({ phase: 'calling' });
      run();
    },
    hangUp: stop,
    dispose: stop,
  };
}
