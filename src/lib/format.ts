import { toTrusted, trustedNow, zonedDate } from '@/lib/clock';

/** ₦12,500 — avoids Intl so it behaves the same on every JS engine. */
export function naira(amount: number) {
  const sign = amount < 0 ? '-' : '';
  const digits = Math.round(Math.abs(amount))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}₦${digits}`;
}

/** 1.2k, 18k, 2.4M */
export function compact(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${n}`;
}

export function greeting(date = zonedDate()) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Wall-clock time for a device timestamp, shown in network time at the user's location. */
export function clockTime(ts: number) {
  const d = zonedDate(toTrusted(ts));
  let h = d.getHours();
  const m = d.getMinutes().toString().padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "just now", "12m", "3h", "Yesterday", "Mon" — for a device timestamp, against network time. */
export function timeAgo(ts: number, now = trustedNow()) {
  const mins = Math.floor((now - toTrusted(ts)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const then = zonedDate(toTrusted(ts));
  const today = zonedDate(now);
  if (then.toDateString() === today.toDateString()) return `${Math.floor(mins / 60)}h`;
  if (mins < 48 * 60 && new Date(today.getTime() - 86_400_000).toDateString() === then.toDateString()) return 'Yesterday';
  if (mins < 7 * 24 * 60) return WEEKDAYS[then.getDay()];
  return `${then.getDate()}/${then.getMonth() + 1}`;
}
