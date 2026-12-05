import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { campus } from '@/data/campus';

/**
 * Trusted clock.
 *
 * Phone clocks are often set wrong, so anything that depends on "now" — opening hours,
 * order timers, chat times, greetings — reads network time instead of the device clock,
 * shown in the time zone of the user's location (falling back to the campus's zone).
 *
 * Sources, best first:
 *  1. Google's servers (native app): the `Date` header of a tiny Google request.
 *     Browsers can't read that header cross-origin, so the web build skips it.
 *  2. WorldTimeAPI by IP: accurate UTC *and* the time zone for the user's current location.
 *  3. timeapi.io: UTC fallback.
 * In production our own API returns server time (its servers sync to time.google.com over NTP).
 */

type Source = 'google' | 'worldtimeapi' | 'timeapi' | 'device';

type ClockState = {
  /** Network time minus device time, in ms. */
  offsetMs: number;
  /** Minutes ahead of UTC at the user's location (Lagos = +60). */
  utcOffsetMin: number;
  timeZone: string;
  source: Source;
  syncedAt?: number;
};

export const useClock = create<ClockState>(() => ({
  offsetMs: 0,
  utcOffsetMin: campus.utcOffsetMin,
  timeZone: campus.timeZone,
  source: 'device',
}));

/** Milliseconds since epoch, corrected to network time. */
export function trustedNow() {
  return Date.now() + useClock.getState().offsetMs;
}

/** Converts a timestamp recorded with the device clock to network time. */
export function toTrusted(deviceMs: number) {
  return deviceMs + useClock.getState().offsetMs;
}

/** Converts a server timestamp (true network time) to the device-clock ms the app stores. */
export function fromServer(serverMs: number) {
  return serverMs - useClock.getState().offsetMs;
}

/**
 * A Date whose local getters (getHours, getDay…) read the wall time at the user's location,
 * whatever time zone the phone itself is set to.
 */
export function zonedDate(ms = trustedNow()) {
  const deviceOffsetMin = -new Date(ms).getTimezoneOffset();
  return new Date(ms + (useClock.getState().utcOffsetMin - deviceOffsetMin) * 60_000);
}

async function timed(url: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const sentAt = Date.now();
    const res = await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' });
    const receivedAt = Date.now();
    if (!res.ok && res.status !== 204) throw new Error(`HTTP ${res.status}`);
    return { res, sentAt, receivedAt };
  } finally {
    clearTimeout(timer);
  }
}

/** Server time at the moment the response arrived, assuming symmetric latency. */
const midpoint = (serverMs: number, sentAt: number, receivedAt: number) => serverMs + (receivedAt - sentAt) / 2;

async function fromGoogle() {
  const { res, sentAt, receivedAt } = await timed('https://www.google.com/generate_204', { method: 'HEAD' });
  const header = res.headers.get('date');
  if (!header) throw new Error('no date header');
  // The header has 1-second resolution; add half a second on average.
  return { serverMs: midpoint(Date.parse(header) + 500, sentAt, receivedAt), receivedAt };
}

async function fromWorldTimeApi() {
  const { res, sentAt, receivedAt } = await timed('https://worldtimeapi.org/api/ip');
  const body = (await res.json()) as { unixtime: number; datetime: string; timezone?: string; raw_offset?: number; dst?: boolean; dst_offset?: number };
  const serverMs = Date.parse(body.datetime) || body.unixtime * 1000;
  const offsetMin = typeof body.raw_offset === 'number' ? Math.round((body.raw_offset + (body.dst ? (body.dst_offset ?? 0) : 0)) / 60) : undefined;
  return { serverMs: midpoint(serverMs, sentAt, receivedAt), receivedAt, timeZone: body.timezone, offsetMin };
}

async function fromTimeApi() {
  const { res, sentAt, receivedAt } = await timed('https://timeapi.io/api/time/current/zone?timeZone=UTC');
  const body = (await res.json()) as { dateTime: string };
  return { serverMs: midpoint(Date.parse(`${body.dateTime.slice(0, 23)}Z`), sentAt, receivedAt), receivedAt };
}

let syncing: Promise<void> | null = null;

/** Measures network time (and the location's time zone) and stores the correction. */
export function syncClock() {
  if (syncing) return syncing;
  syncing = (async () => {
    // Time zone for the user's current location (by IP), whichever source wins for the time itself.
    const location = fromWorldTimeApi().catch(() => null);
    const sources: [Source, () => Promise<{ serverMs: number; receivedAt: number }>][] = [];
    if (Platform.OS !== 'web') sources.push(['google', fromGoogle]);
    sources.push(
      [
        'worldtimeapi',
        async () => {
          const result = await location;
          if (!result) throw new Error('unavailable');
          return result;
        },
      ],
      ['timeapi', fromTimeApi],
    );
    for (const [source, read] of sources) {
      try {
        const { serverMs, receivedAt } = await read();
        if (!Number.isFinite(serverMs)) continue;
        const zone = await location;
        useClock.setState({
          offsetMs: Math.round(serverMs - receivedAt),
          source,
          syncedAt: serverMs,
          ...(zone?.timeZone ? { timeZone: zone.timeZone } : null),
          ...(typeof zone?.offsetMin === 'number' ? { utcOffsetMin: zone.offsetMin } : null),
        });
        return;
      } catch {
        // try the next source
      }
    }
    useClock.setState({ source: 'device' });
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

/** Sync on launch, whenever the app comes back to the foreground, and every 30 minutes. */
export function useClockSync(onFirstSync?: (state: ClockState) => void) {
  useEffect(() => {
    syncClock().then(() => onFirstSync?.(useClock.getState()));
    const timer = setInterval(syncClock, 30 * 60_000);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && syncClock());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
    // Runs once on mount; the callback is only for the first sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** "3 min fast", "2 h 5 min slow" — how far the phone's own clock is off. */
export function describeDrift(offsetMs: number) {
  const mins = Math.round(Math.abs(offsetMs) / 60_000);
  if (mins < 1) return 'correct';
  const text = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  // Positive offset = network is ahead = the phone is behind (slow).
  return `${text} ${offsetMs > 0 ? 'slow' : 'fast'}`;
}

export const SOURCE_LABEL: Record<Source, string> = {
  google: 'Google time',
  worldtimeapi: 'Network time',
  timeapi: 'Network time',
  device: 'Device time (offline)',
};

export function formatUtcOffset(min: number) {
  const sign = min >= 0 ? '+' : '−';
  const abs = Math.abs(min);
  return `UTC${sign}${Math.floor(abs / 60)}${abs % 60 ? `:${(abs % 60).toString().padStart(2, '0')}` : ''}`;
}
