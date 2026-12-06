import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { fromServer } from '@/lib/clock';
import { dispatchApi, DispatchError } from '@/lib/dispatch/api';
import { boardJobFromRow, historyFromRow, jobFromRow, meFromRow, type LiveBoardJob, type LiveHistoryEntry, type LiveJob, type LiveRunnerMe } from '@/lib/dispatch/map';

/**
 * The runner app in live mode: everything comes from the database (lib/dispatch). The prototype's
 * simulation stays in store/runner for mock mode. Actions call the server and then reload; the
 * server decides who gets a job, so nothing here guesses ahead of it.
 */
type LiveRunnerState = {
  loaded: boolean;
  /** The last load failed with this code (offline, sign_in_required…); the previous data stays. */
  error: string | null;
  me: LiveRunnerMe | null;
  board: LiveBoardJob[];
  jobs: LiveJob[];
  history: LiveHistoryEntry[];
  /** What the runner can withdraw, in naira (the server works it out from the ledger). */
  balance: number;
  /** Reloads the runner, the board and their jobs; `full` also reloads history and balance. */
  refresh: (full?: boolean) => Promise<void>;
  reset: () => void;
};

const empty = { loaded: false, error: null, me: null, board: [], jobs: [], history: [], balance: 0 };

let running: Promise<void> | null = null;
/** A load asked for while one was running: it runs once more afterwards (full if any asked for full). */
let queued: { full: boolean } | null = null;

export const useLiveRunner = create<LiveRunnerState>((set, get) => ({
  ...empty,
  refresh: (full = false) => {
    if (running) {
      // One load at a time: what changed since this one started is picked up by the next.
      queued = { full: full || !!queued?.full };
      return running;
    }
    running = (async () => {
      try {
        const meRow = await dispatchApi.me();
        if (!meRow) {
          set({ ...empty, loaded: true });
          return;
        }
        const [boardRows, jobRows] = await Promise.all([dispatchApi.board(), dispatchApi.jobs()]);
        const jobs = jobRows.map((r) => jobFromRow(r, fromServer));
        // A delivery that just ended changes the balance and the history too.
        const ended = jobs.some((j) => j.closedAt && !get().jobs.find((old) => old.orderId === j.orderId && old.closedAt));
        const next: Partial<LiveRunnerState> = { loaded: true, error: null, me: meFromRow(meRow), board: boardRows.map(boardJobFromRow), jobs };
        if (full || ended || !get().loaded) {
          const [historyRows, balance] = await Promise.all([dispatchApi.history(7), dispatchApi.balance(meRow.user_id)]);
          next.history = historyRows.map((r) => historyFromRow(r, fromServer));
          next.balance = balance / 100;
        }
        set(next);
      } catch (e) {
        set({ loaded: true, error: e instanceof DispatchError ? e.code : 'failed' });
      } finally {
        running = null;
        const next = queued;
        queued = null;
        if (next) void get().refresh(next.full);
      }
    })();
    return running;
  },
  reset: () => set(empty),
}));

const REFRESH_MS = 10_000;

/**
 * Keeps the runner app current while it's on screen and the app is in front: every 10 seconds,
 * and at once when the app comes back. The board call is also the runner's check-in, so a phone
 * left closed goes offline on its own (dispatch_settings.idle_offline_minutes).
 */
export function useLiveRunnerSync(userId: string | null) {
  useEffect(() => {
    if (!userId) return;
    const store = useLiveRunner.getState();
    void store.refresh(true);
    let ticks = 0;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      ticks += 1;
      void useLiveRunner.getState().refresh(ticks % 6 === 0);
    }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void useLiveRunner.getState().refresh(true);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      useLiveRunner.getState().reset();
    };
  }, [userId]);
}
