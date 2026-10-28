import type { CampusEvent } from '@/data/events';
import { zonedDate } from '@/lib/clock';
import { fmtTime } from '@/lib/hours';
import { PLUS_SERVICE_WAIVER_FROM, serviceFeeFor } from '@/lib/pricing';
import type { Plan } from '@/store/settings';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Next start of a weekly event as a campus wall-clock Date (same convention as `zonedDate`).
 * An event that is still running counts as today's; one that has finished moves to next week.
 */
export function nextStart(e: CampusEvent, now = zonedDate()) {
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

export const MAX_TICKETS_PER_ORDER = 4;

export type TicketQuote = { subtotal: number; fee: number; feeWaived: boolean; total: number };

/**
 * Same buyer fee as the marketplace (and the same Plus/Max waivers). Free tickets are always free.
 * Organisers pay the 6% commission out of their payout, never the student.
 */
export function quoteTickets(price: number, qty: number, plan: Plan): TicketQuote {
  const subtotal = price * qty;
  const fee = subtotal > 0 ? serviceFeeFor(subtotal) : 0;
  const feeWaived = fee > 0 && (plan === 'max' || (plan === 'plus' && subtotal >= PLUS_SERVICE_WAIVER_FROM));
  return { subtotal, fee, feeWaived, total: subtotal + (feeWaived ? 0 : fee) };
}
