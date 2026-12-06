/**
 * Weekly opening hours: the shapes and the sample stores' schedules. Times are minutes after
 * midnight. A closing time at or before the opening time means the store closes after midnight
 * (overnight).
 *
 * Plain data with no app imports, so the catalogue seed (scripts/build-seed.mjs) reads the same
 * schedules the prototype shows. The clock-aware helpers (open now, labels) are in lib/hours.
 */

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export const WEEK: { key: DayKey; short: string; long: string }[] = [
  { key: 'mon', short: 'Mon', long: 'Monday' },
  { key: 'tue', short: 'Tue', long: 'Tuesday' },
  { key: 'wed', short: 'Wed', long: 'Wednesday' },
  { key: 'thu', short: 'Thu', long: 'Thursday' },
  { key: 'fri', short: 'Fri', long: 'Friday' },
  { key: 'sat', short: 'Sat', long: 'Saturday' },
  { key: 'sun', short: 'Sun', long: 'Sunday' },
];

export type DayHours = { open: boolean; from: number; to: number; allDay?: boolean };
export type WeeklyHours = Record<DayKey, DayHours>;

export const h = (hours: number, minutes = 0) => hours * 60 + minutes;

/** Same hours on the given days. */
export function week(days: DayKey[], from: number, to: number, allDay = false): WeeklyHours {
  const out = {} as WeeklyHours;
  for (const { key } of WEEK) out[key] = { open: days.includes(key), from, to, allDay };
  return out;
}

export const ALL_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const WEEKDAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

/** Default schedules for the demo vendors (Iya Basira's are edited in the vendor dashboard). */
export const DEFAULT_HOURS: Record<string, WeeklyHours> = {
  'iya-basira': {
    ...week(WEEKDAYS, h(8), h(21)),
    sat: { open: true, from: h(10), to: h(21) },
    sun: { open: true, from: h(13), to: h(20) },
  },
  'grill-masters': week(ALL_DAYS, h(16), h(2)),
  'campus-brew': week(ALL_DAYS, h(8), h(22)),
  'mama-t': week(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], h(16), h(22)),
  freshmart: week(ALL_DAYS, 0, 0, true),
  printpro: week(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], h(8), h(20)),
  freshfold: week(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], h(9), h(18)),
  'glow-studio': week(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], h(9), h(19)),
  'gadget-corner': week(ALL_DAYS, h(10), h(20)),
  bookworm: week(WEEKDAYS, h(8), h(18)),
  ampere: week(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], h(9), h(20)),
  'thrift-lane': week(ALL_DAYS, h(10), h(19)),
};

export const FALLBACK_HOURS = week(ALL_DAYS, h(8), h(21));
