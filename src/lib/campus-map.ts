import { placeAt, places, type Point } from '@/data/campus';
import { AREAS, BUILDINGS, GEO, OUTLINE, OUTSIDE_ROADS, ROAD_NAMES, type GeoArea } from '@/data/campus-geo';
import { walkNetwork } from '@/lib/walk';

/** What the map shows: the map point at the centre, and the zoom in screen pixels per metre. */
export type MapView = { cx: number; cy: number; k: number };

/** Closest zoom: a 30 m hall fills about 180 px. */
export const K_MAX = 6;

/** Furthest zoom: the whole campus with a little room round it. */
export const kMin = (w: number, h: number) => Math.min(w / GEO.width, h / GEO.height) * 0.92;

export function clampView(v: MapView, w: number, h: number): MapView {
  return {
    k: Math.min(K_MAX, Math.max(kMin(w, h), v.k)),
    cx: Math.min(GEO.width, Math.max(0, v.cx)),
    cy: Math.min(GEO.height, Math.max(0, v.cy)),
  };
}

/** A view that fits all the points, `pad` screen pixels in from the edges, no closer than `maxK`. */
export function fitView(points: Point[], w: number, h: number, pad = 44, maxK = 2.4): MapView {
  if (!points.length) return clampView({ cx: GEO.width / 2, cy: GEO.height / 2, k: 0 }, w, h);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const k = Math.min(maxK, (w - 2 * pad) / Math.max(x1 - x0, 40), (h - 2 * pad) / Math.max(y1 - y0, 40));
  return clampView({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k }, w, h);
}

/** Map metres → screen pixels inside a box of w × h showing `v`. */
export const toScreen = (p: Point, v: MapView, w: number, h: number) => ({ x: (p.x - v.cx) * v.k + w / 2, y: (p.y - v.cy) * v.k + h / 2 });

// ── Static layers ────────────────────────────────────────────────────────────

export type MapLayers = {
  outline: string;
  /** Everything outside the boundary, to fade what's off campus. */
  mask: string;
  areas: Record<GeoArea['kind'], string>;
  /** Buildings with a name (in OSM or ours) and the rest. */
  known: string;
  plain: string;
  /** Inside the boundary, by kind: road, street, path, covered walkway, link. */
  roads: string[];
  /** Outside the boundary (context only): road, street, path, covered. */
  outside: string[];
};

let layers: MapLayers | undefined;

/** The map's fixed shapes joined into a few long paths — a dozen SVG elements however many buildings. */
export function mapLayers(): MapLayers {
  if (layers) return layers;
  const areas: Record<GeoArea['kind'], string> = { wetland: '', green: '', water: '', parking: '', pitch: '' };
  for (const a of AREAS) areas[a.kind] += a.d;
  let known = '';
  let plain = '';
  for (const b of BUILDINGS) {
    if (!b.off && (b.name || placeAt(b.id))) known += b.d;
    else plain += b.d;
  }
  const roads = ['', '', '', '', ''];
  const { edges } = walkNetwork();
  for (const e of edges) roads[e.kind] += `M${e.pts.map((p) => `${p.x} ${p.y}`).join('L')}`;
  layers = { outline: OUTLINE, mask: `M0 0H${GEO.width}V${GEO.height}H0Z${OUTLINE}`, areas, known, plain, roads, outside: OUTSIDE_ROADS };
  return layers;
}

/** Road widths in metres, and the narrowest they're drawn in pixels when zoomed out. */
export const ROAD_STYLE = [
  { metres: 9, minPx: 3.2 },
  { metres: 6, minPx: 2.4 },
  { metres: 2.2, minPx: 1.3 },
  { metres: 3, minPx: 1.6 },
  { metres: 1.4, minPx: 1 },
];

// ── Labels ───────────────────────────────────────────────────────────────────

export type BuildingName = { key: string; name: string; x: number; y: number; area: number };

let buildingNames: BuildingName[] | undefined;

/**
 * OSM names for buildings that no curated place covers — one label per name and neighbourhood
 * (EDC is ten buildings in a ring; it gets one label).
 */
export function osmBuildingNames(): BuildingName[] {
  if (buildingNames) return buildingNames;
  const curatedNames = new Set(places.map((p) => p.name.toLowerCase()));
  const out: BuildingName[] = [];
  for (const b of [...BUILDINGS].sort((m, n) => n.area - m.area)) {
    if (b.off || !b.name || placeAt(b.id)) continue;
    const name = b.name;
    if (curatedNames.has(name.toLowerCase())) continue;
    if (out.some((o) => o.name.toLowerCase() === name.toLowerCase() && Math.hypot(o.x - b.x, o.y - b.y) < 160)) continue;
    out.push({ key: b.id, name, x: b.x, y: b.y, area: b.area });
  }
  buildingNames = out;
  return out;
}

export const roadNames = () => ROAD_NAMES;

/** Something that wants room on screen; `x`/`y` is its centre in screen pixels. */
export type Placeable = { key: string; x: number; y: number; w: number; h: number; priority: number };

/** Greedy placement: highest priority first, skipping anything that would overlap. */
export function placeWithoutOverlap<T extends Placeable>(items: T[], bounds: { x0: number; y0: number; x1: number; y1: number }): Set<string> {
  const placed: Placeable[] = [];
  const shown = new Set<string>();
  for (const it of [...items].sort((a, b) => b.priority - a.priority)) {
    if (it.x + it.w / 2 < bounds.x0 || it.x - it.w / 2 > bounds.x1 || it.y + it.h / 2 < bounds.y0 || it.y - it.h / 2 > bounds.y1) continue;
    const hit = placed.some((p) => Math.abs(p.x - it.x) * 2 < p.w + it.w && Math.abs(p.y - it.y) * 2 < p.h + it.h);
    if (hit) continue;
    placed.push(it);
    shown.add(it.key);
  }
  return shown;
}

/** Rough width of a label in pixels (good enough to keep labels apart). */
export const textWidth = (text: string, size: number) => text.length * size * 0.56 + 4;
