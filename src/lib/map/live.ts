/**
 * The live campus layer as pins: stores open now, today's events, drop spots and your own runner.
 * Screens hand in what the catalogue hooks give them (samples in mock mode, Supabase in live mode)
 * and the runner's position from lib/dispatch/location (never stored); this only places the pins.
 * Relative imports only (tested).
 */
import { dropSpots, placeById, type Point } from '../../data/campus';

export type LiveLayer = 'stores' | 'events' | 'drops' | 'runner';

export type LivePin = {
  key: string;
  layer: LiveLayer;
  point: Point;
  emoji: string;
  title: string;
  detail: string;
  placeId?: string;
  /** Several stores or events at one place share a pin. */
  count: number;
  /** The live thing a single pin stands for (a store, an event, an order). */
  refId?: string;
};

export type LiveStore = { id: string; name: string; emoji: string; placeId: string };
export type LiveEvent = { id: string; title: string; emoji: string; placeId?: string };

function grouped<T extends { placeId?: string }>(items: T[], make: (placeId: string, group: T[]) => LivePin): LivePin[] {
  const byPlace = new Map<string, T[]>();
  for (const it of items) {
    if (!it.placeId) continue;
    const list = byPlace.get(it.placeId) ?? [];
    list.push(it);
    byPlace.set(it.placeId, list);
  }
  return [...byPlace].map(([placeId, group]) => make(placeId, group));
}

/** Stores open now, one pin per place (the Food Court holds several). */
export const storePins = (stores: LiveStore[]): LivePin[] =>
  grouped(stores, (placeId, group) => {
    const place = placeById(placeId);
    return {
      key: `stores:${placeId}`,
      layer: 'stores',
      point: { x: place.x, y: place.y },
      emoji: group[0].emoji,
      title: group.length > 1 ? `${group.length} stores open` : group[0].name,
      detail: group.length > 1 ? place.name : `Open now · ${place.name}`,
      placeId,
      count: group.length,
      refId: group.length === 1 ? group[0].id : undefined,
    };
  });

/** Today's events that have a spot on the map, one pin per place. */
export const eventPins = (events: LiveEvent[]): LivePin[] =>
  grouped(events, (placeId, group) => {
    const place = placeById(placeId);
    return {
      key: `events:${placeId}`,
      layer: 'events',
      point: { x: place.x, y: place.y },
      emoji: group[0].emoji,
      title: group.length > 1 ? `${group.length} events today` : group[0].title,
      detail: `Today · ${place.name}`,
      placeId,
      count: group.length,
      refId: group.length === 1 ? group[0].id : undefined,
    };
  });

/** Where runners hand deliveries over: at the door, not the middle of the building. */
export const dropPins = (): LivePin[] =>
  dropSpots.map((d) => {
    const place = placeById(d.placeId);
    return { key: `drops:${d.id}`, layer: 'drops', point: place.door, emoji: '📦', title: `${d.label} · ${d.detail}`, detail: 'Drop spot', placeId: place.id, count: 1, refId: d.id };
  });

/** Your runner, for your own delivery only. */
export const runnerPin = (at: Point, orderId: string, to: string): LivePin => ({
  key: `runner:${orderId}`,
  layer: 'runner',
  point: at,
  emoji: '🛵',
  title: 'Your runner',
  detail: `On the way to ${to}`,
  count: 1,
  refId: orderId,
});

/** The point a fraction (0–1) of the way along a line. */
export function pointAlong(points: Point[], fraction: number): Point {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 };
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  let d = Math.max(0, Math.min(1, fraction)) * lens.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i]) {
      const f = lens[i] ? d / lens[i] : 0;
      return { x: points[i].x + (points[i + 1].x - points[i].x) * f, y: points[i].y + (points[i + 1].y - points[i].y) * f };
    }
    d -= lens[i];
  }
  return points[points.length - 1];
}
