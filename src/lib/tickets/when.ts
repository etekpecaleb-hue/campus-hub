/**
 * Event times for organisers, in campus time. Events happen on campus, so their dates and times are
 * the campus's wall clock (campus.utcOffsetMin), whatever zone the organiser's phone is in. Server
 * timestamps are network time; "now" comes from lib/clock's trustedNow, never the phone.
 *
 * Pure: the caller passes now and the campus offset. Relative imports only (npm test).
 */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 86_400_000;

/** "7:00 PM" for minutes after midnight. */
export function timeLabel(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** A campus day the organiser can pick: its label and its midnight (campus time, as UTC-based ms). */
export type CampusDay = { key: string; label: string; short: string; midnight: number };

/** The next `count` campus days, starting today. */
export function campusDays(nowMs: number, offsetMin: number, count: number): CampusDay[] {
  const local = nowMs + offsetMin * 60_000;
  const today = local - (((local % DAY) + DAY) % DAY);
  return Array.from({ length: count }, (_, i) => {
    const midnight = today + i * DAY;
    const d = new Date(midnight);
    const short = `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
    return { key: d.toISOString().slice(0, 10), label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : short, short, midnight };
  });
}

/** The network-time instant of a campus day and time (minutes after midnight). */
export const campusInstant = (midnight: number, minutes: number, offsetMin: number) => midnight + minutes * 60_000 - offsetMin * 60_000;

/** "Fri 12 Dec" and "7:00 PM" for a network-time instant, on the campus clock. */
export function campusWhen(ms: number, offsetMin: number) {
  const d = new Date(ms + offsetMin * 60_000);
  return { date: `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`, time: timeLabel(d.getUTCHours() * 60 + d.getUTCMinutes()), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** The campus day key ("2026-12-12") of an instant. */
export const campusDayKey = (ms: number, offsetMin: number) => new Date(ms + offsetMin * 60_000).toISOString().slice(0, 10);
