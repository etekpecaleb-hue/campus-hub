import { campus } from '@/data/campus';
import type { CampusEvent } from '@/data/events';
import { useClock, zonedDate } from '@/lib/clock';
import { fmtTime } from '@/lib/hours';
import { buyerFee, type BuyerFee } from '@/lib/pricing';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Next start of a weekly event as a campus wall-clock Date (same convention as `zonedDate`).
 * An event that is still running counts as today's; one that has finished moves to next week.
 */
export function nextStart(e: CampusEvent, now = zonedDate()) {
  // Live events have a date of their own (the database's starts_at), not a weekly slot.
  if (e.startsAt != null) return zonedDate(e.startsAt);
  const weekday = e.weekday === 'today' ? now.getDay() : e.weekday;
  const start = new Date(now);
  start.setHours(Math.floor(e.start / 60), e.start % 60, 0, 0);
  let add = (weekday - now.getDay() + 7) % 7;
  if (add === 0 && start.getTime() + e.durationMin * 60_000 <= now.getTime()) add = 7;
  start.setDate(start.getDate() + add);
  return start;
}

export type EventTiming = {
  start: Date;
  /** "Today", "Tomorrow" or "Fri" */
  day: string;
  /** "Fri 31 Oct" */
  date: string;
  /** "7:00 PM" */
  time: string;
  /** "31" and "OCT" for date blocks */
  dayNum: string;
  month: string;
  live: boolean;
  /** "in 2d 4h", "in 45 min", "Happening now" */
  startsIn: string;
  /** Minutes until start (negative while live) — handy for sorting. */
  minutes: number;
};

export function eventTiming(e: CampusEvent, now = zonedDate()): EventTiming {
  const start = nextStart(e, now);
  const minutes = Math.round((start.getTime() - now.getTime()) / 60_000);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(start) - midnight(now)) / 86_400_000);
  const live = minutes <= 0;
  let startsIn: string;
  if (live) startsIn = 'Happening now';
  else if (minutes < 60) startsIn = `in ${minutes} min`;
  else if (minutes < 24 * 60) startsIn = `in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  else startsIn = `in ${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  return {
    start,
    day: days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : DAYS[start.getDay()],
    date: `${DAYS[start.getDay()]} ${start.getDate()} ${MONTHS[start.getMonth()]}`,
    time: fmtTime(e.start),
    dayNum: `${start.getDate()}`,
    month: MONTHS[start.getMonth()].toUpperCase(),
    live,
    startsIn,
    minutes,
  };
}

/**
 * A Google Calendar "add event" link — opens the Calendar app on phones and the site on the web.
 * `start` comes from eventTiming(), whose local getters read campus wall-clock time, so the
 * times go out as campus local time with the campus time zone.
 */
export function calendarLink(e: CampusEvent, start: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const end = new Date(start.getTime() + e.durationMin * 60_000);
  const params: Record<string, string> = {
    action: 'TEMPLATE',
    text: e.title,
    dates: `${stamp(start)}/${stamp(end)}`,
    ctz: useClock.getState().timeZone,
    location: `${e.venue}, ${campus.name}, ${campus.city}`,
    details: e.about,
  };
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `https://calendar.google.com/calendar/render?${query}`;
}

export const MAX_TICKETS_PER_ORDER = 4;

/**
 * Same buyer fee as the marketplace (and the same Plus/Max waivers). Free tickets are always free.
 * Organisers pay the 6% commission out of their payout, never the student.
 */
export function quoteTickets(price: number, qty: number): BuyerFee {
  return buyerFee(price * qty);
}
