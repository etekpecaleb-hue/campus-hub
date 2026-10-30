import { zonedDate } from '@/lib/clock';

/**
 * Weekly opening hours. Times are minutes after midnight.
 * A closing time at or before the opening time means the vendor closes after midnight (overnight).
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


/** JS Date#getDay() order. */
const JS_DAY: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const todayKey = (date = zonedDate()) => JS_DAY[date.getDay()];

export const h = (hours: number, minutes = 0) => hours * 60 + minutes;

export function fmtTime(min: number) {
  const m = ((min % 1440) + 1440) % 1440;
  if (m === 0) return 'Midnight';
  const hours = Math.floor(m / 60);
  const mins = m % 60;
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 || 12;
  return `${h12}:${mins.toString().padStart(2, '0')} ${ampm}`;
}

export const isOvernight = (d: DayHours) => !d.allDay && d.to <= d.from;

export function dayLabel(d: DayHours) {
  if (!d.open) return 'Closed';
  if (d.allDay) return 'Open 24 hours';
  return `${fmtTime(d.from)} – ${fmtTime(d.to)}${isOvernight(d) && d.to !== 0 ? ' (next day)' : ''}`;
}

/** Same hours on the given days. */
export function week(days: DayKey[], from: number, to: number, allDay = false): WeeklyHours {
  const out = {} as WeeklyHours;
  for (const { key } of WEEK) out[key] = { open: days.includes(key), from, to, allDay };
  return out;
}

export const ALL_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const WEEKDAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export type OpenStatus = {
  open: boolean;
  /** "Open · closes 9:00 PM", "Closing soon · 9:00 PM", "Opens tomorrow 8:00 AM"… */
  text: string;
  /** Short "when it opens" label for badges, e.g. "4:00 PM" or "Tomorrow 8:00 AM". */
  opensAt?: string;
  closingSoon?: boolean;
};

export function openStatus(hours: WeeklyHours, date = zonedDate()): OpenStatus {
  const now = date.getHours() * 60 + date.getMinutes();
  const dayIndex = date.getDay();
  const today = hours[JS_DAY[dayIndex]];
  const yesterday = hours[JS_DAY[(dayIndex + 6) % 7]];

  const openUntil = (close: number): OpenStatus => {
    const left = (close - now + 1440) % 1440;
    const soon = left > 0 && left <= 60;
    return { open: true, closingSoon: soon, text: soon ? `Closing soon · ${fmtTime(close)}` : `Open · closes ${fmtTime(close)}` };
  };

  // Still inside last night's overnight window?
  if (yesterday.open && isOvernight(yesterday) && now < yesterday.to) return openUntil(yesterday.to);

  if (today.open) {
    if (today.allDay) return { open: true, text: 'Open 24 hours' };
    if (isOvernight(today) ? now >= today.from : now >= today.from && now < today.to) return openUntil(today.to);
    if (now < today.from) return { open: false, text: `Opens ${fmtTime(today.from)}`, opensAt: fmtTime(today.from) };
  }

  for (let i = 1; i <= 7; i++) {
    const key = JS_DAY[(dayIndex + i) % 7];
    const d = hours[key];
    if (!d.open) continue;
    const when = i === 1 ? 'tomorrow' : WEEK.find((w) => w.key === key)!.short;
    const time = d.allDay ? '12:00 AM' : fmtTime(d.from);
    return { open: false, text: `Opens ${when} ${time}`, opensAt: `${when === 'tomorrow' ? 'Tomorrow' : when} ${time}` };
  }
  return { open: false, text: 'Temporarily closed', opensAt: 'soon' };
}

/** Every 30 minutes, 5:00 AM through 4:30 AM the next day — covers late-night vendors. */
export const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => (h(5) + i * 30) % 1440);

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
