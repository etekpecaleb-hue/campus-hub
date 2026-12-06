import { h, WEEK, type DayHours, type DayKey, type WeeklyHours } from '@/data/hours';
import { zonedDate } from '@/lib/clock';

/**
 * Weekly opening hours. Times are minutes after midnight.
 * A closing time at or before the opening time means the vendor closes after midnight (overnight).
 * The shapes and the sample schedules live in data/hours (plain data the catalogue seed reads).
 */
export { ALL_DAYS, DEFAULT_HOURS, FALLBACK_HOURS, h, week, WEEK, WEEKDAYS, type DayHours, type DayKey, type WeeklyHours } from '@/data/hours';

/** JS Date#getDay() order. */
const JS_DAY: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const todayKey = (date = zonedDate()) => JS_DAY[date.getDay()];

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
