/**
 * Where a runner is along their walk, and when they'll arrive. Pure functions on map metres
 * (data/campus `fromLatLng`); tested in dispatch.test.ts. Relative imports only.
 */
import type { Point } from '../../data/campus';

/** An unhurried campus pace, about 4.5 km/h (lib/walk uses the same). */
export const METRES_PER_MINUTE = 75;

/** A live position older than this is too old to place the runner by. */
export const STALE_MS = 2 * 60_000;

/**
 * The closest point of a route to a position: how far along it is (0–1, for the map marker) and
 * how many metres are left, counting the way back to the route if the runner is off it.
 */
export function alongRoute(points: Point[], p: Point): { fraction: number; remaining: number; offRoute: number } {
  if (points.length === 0) return { fraction: 1, remaining: 0, offRoute: 0 };
  if (points.length === 1) {
    const d = Math.hypot(p.x - points[0].x, p.y - points[0].y);
    return { fraction: 1, remaining: d, offRoute: d };
  }
  let total = 0;
  let best = { d: Infinity, along: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const len = Math.sqrt(l2);
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const d = Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
    if (d < best.d) best = { d, along: total + len * t };
    total += len;
  }
  if (total === 0) return { fraction: 1, remaining: best.d, offRoute: best.d };
  return { fraction: best.along / total, remaining: total - best.along + best.d, offRoute: best.d };
}

/** Whole minutes to walk this far; at least 1 while there's any way left. */
export const minutesFor = (metres: number) => (metres <= 15 ? 0 : Math.max(1, Math.round(metres / METRES_PER_MINUTE)));

/**
 * Minutes until the runner arrives. From their live position when there's a fresh one; otherwise
 * from the walk's length and how long ago they picked the bag up. Null when nothing is known.
 */
export function arrivalMinutes(opts: {
  routePoints: Point[];
  routeMinutes: number;
  /** The runner's last shared position (map metres) and when it arrived (device ms). */
  position?: { x: number; y: number; at: number } | null;
  /** When the bag was picked up (device ms). */
  pickedUpAt?: number | null;
  now: number;
}): number | null {
  const { position, now } = opts;
  if (position && now - position.at <= STALE_MS) return minutesFor(alongRoute(opts.routePoints, position).remaining);
  if (opts.pickedUpAt == null) return null;
  const walked = Math.max(0, (now - opts.pickedUpAt) / 60_000);
  return Math.max(1, Math.round(opts.routeMinutes - walked));
}

/** "Arriving in ~4 min", "Arriving now". */
export function arrivalLabel(minutes: number | null, fallback: string) {
  if (minutes == null) return fallback;
  return minutes <= 0 ? 'Arriving now' : `Arriving in ~${minutes} min`;
}
