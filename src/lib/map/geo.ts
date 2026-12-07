/**
 * Map space ↔ longitude/latitude, SVG path data → rings, and the Web Mercator maths of the GL maps.
 * Map space is metres east (x) and south (y) of the campus origin in data/campus-geo, the same as
 * `toLatLng` / `fromLatLng` in data/campus. Relative imports only: tested with node (map.test.ts).
 */
import type { Point } from '../../data/campus';
import { GEO } from '../../data/campus-geo';

export type LngLat = [lng: number, lat: number];
/** [west, south, east, north] */
export type LngLatBounds = [west: number, south: number, east: number, north: number];

export const toLngLat = (p: Point): LngLat => [GEO.origin.lon + p.x / GEO.metresPerDegree.lon, GEO.origin.lat - p.y / GEO.metresPerDegree.lat];

export const fromLngLat = ([lng, lat]: LngLat): Point => ({ x: (lng - GEO.origin.lon) * GEO.metresPerDegree.lon, y: (GEO.origin.lat - lat) * GEO.metresPerDegree.lat });

/** A box around points (map metres), grown by `pad` metres on every side. */
export function boundsAround(points: Point[], pad = 0): LngLatBounds {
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
  if (!Number.isFinite(x0)) [x0, y0, x1, y1] = [0, 0, GEO.width, GEO.height];
  const [w, n] = toLngLat({ x: x0 - pad, y: y0 - pad });
  const [e, s] = toLngLat({ x: x1 + pad, y: y1 + pad });
  return [w, s, e, n];
}

/** The whole campus as [west, south, east, north]. */
export const campusBounds = (pad = 0) =>
  boundsAround(
    [
      { x: 0, y: 0 },
      { x: GEO.width, y: GEO.height },
    ],
    pad,
  );

export const insideBounds = ([lng, lat]: LngLat, [w, s, e, n]: LngLatBounds) => lng >= w && lng <= e && lat >= s && lat <= n;

// ── SVG path data ────────────────────────────────────────────────────────────

export type Subpath = { points: Point[]; closed: boolean };

const TOKEN = /[MmLlHhVvZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

/** SVG path data as written by the map build (M, L, H, V and Z, absolute or relative) → subpaths. */
export function parsePath(d: string): Subpath[] {
  const tokens = d.match(TOKEN) ?? [];
  const out: Subpath[] = [];
  let cur: Subpath | null = null;
  let cmd = '';
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const num = () => Number(tokens[i++]);
  const lineTo = () => {
    if (!cur) {
      cur = { points: [{ x: sx, y: sy }], closed: false };
      out.push(cur);
    }
    cur.points.push({ x: cx, y: cy });
  };
  while (i < tokens.length) {
    const token = tokens[i];
    if (/^[A-Za-z]$/.test(token)) {
      cmd = token;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        if (cur) (cur as Subpath).closed = true;
        cur = null;
        cx = sx;
        cy = sy;
      }
      continue;
    }
    switch (cmd) {
      case 'M':
      case 'm': {
        const x = num();
        const y = num();
        cx = cmd === 'm' ? cx + x : x;
        cy = cmd === 'm' ? cy + y : y;
        sx = cx;
        sy = cy;
        cur = { points: [{ x: cx, y: cy }], closed: false };
        out.push(cur);
        cmd = cmd === 'm' ? 'l' : 'L'; // more pairs after a move are lines
        break;
      }
      case 'L':
        cx = num();
        cy = num();
        lineTo();
        break;
      case 'l':
        cx += num();
        cy += num();
        lineTo();
        break;
      case 'H':
        cx = num();
        lineTo();
        break;
      case 'h':
        cx += num();
        lineTo();
        break;
      case 'V':
        cy = num();
        lineTo();
        break;
      case 'v':
        cy += num();
        lineTo();
        break;
      default:
        i++; // a number with no command before it: skip it
    }
  }
  return out;
}

/** Twice the signed area of a ring: positive when it runs counter-clockwise with y pointing up. */
export function signedArea(ring: { x: number; y: number }[]) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  return a;
}

export function pointInRing(p: Point, ring: Point[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** A ring in longitude/latitude, closed, wound counter-clockwise (outer) or clockwise (hole) as GeoJSON wants. */
function geoRing(ring: Point[], outer: boolean): LngLat[] {
  const ll = ring.map(toLngLat);
  const first = ll[0];
  const last = ll[ll.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ll.push([first[0], first[1]]);
  // Longitude/latitude has y pointing up (north), so a positive area is counter-clockwise.
  const counterClockwise = signedArea(ll.map(([x, y]) => ({ x, y }))) > 0;
  return counterClockwise === outer ? ll : ll.reverse();
}

/**
 * Closed rings (map metres) → GeoJSON polygons. A ring inside an odd number of others is a hole in
 * the smallest ring around it, the way SVG's even-odd fill draws it.
 */
export function ringsToPolygons(rings: Point[][]): LngLat[][][] {
  const valid = rings.filter((r) => r.length >= 3);
  const depth = valid.map((r, i) => valid.reduce((n, other, j) => n + (j !== i && pointInRing(r[0], other) ? 1 : 0), 0));
  const polygons: { outer: number; holes: number[] }[] = [];
  valid.forEach((_, i) => {
    if (depth[i] % 2 === 0) polygons.push({ outer: i, holes: [] });
  });
  valid.forEach((r, i) => {
    if (depth[i] % 2 === 0) return;
    let best = -1;
    let bestArea = Infinity;
    polygons.forEach((pg, k) => {
      const o = valid[pg.outer];
      if (depth[pg.outer] !== depth[i] - 1 || !pointInRing(r[0], o)) return;
      const area = Math.abs(signedArea(o));
      if (area < bestArea) {
        bestArea = area;
        best = k;
      }
    });
    if (best >= 0) polygons[best].holes.push(i);
  });
  return polygons.map((pg) => [geoRing(valid[pg.outer], true), ...pg.holes.map((h) => geoRing(valid[h], false))]);
}

// ── Web Mercator (MapLibre's zoom: a 512-pixel world at zoom 0) ─────────────

const WORLD = 512;

/** Web Mercator world position, 0–1 across and down. */
export function mercator([lng, lat]: LngLat) {
  const s = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
}

/** Metres one screen pixel covers at a zoom and latitude. */
export const metresPerPixel = (zoom: number, lat: number) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (WORLD * 2 ** zoom);

/**
 * Where a spot lands on screen, given the box the screen shows (north up, no tilt). Working from the
 * visible box keeps it right whatever padding the camera keeps.
 */
export function projectInBounds(ll: LngLat, [w, s, e, n]: LngLatBounds, size: { w: number; h: number }) {
  const p = mercator(ll);
  const nw = mercator([w, n]);
  const se = mercator([e, s]);
  return { x: ((p.x - nw.x) / (se.x - nw.x || 1)) * size.w, y: ((p.y - nw.y) / (se.y - nw.y || 1)) * size.h };
}

export type Padding = { top: number; right: number; bottom: number; left: number };

/** The camera that fits a box inside a viewport, leaving `padding` free (north up). */
export function fitCamera([w, s, e, n]: LngLatBounds, size: { w: number; h: number }, padding: Padding, maxZoom = 18) {
  const nw = mercator([w, n]);
  const se = mercator([e, s]);
  const freeW = Math.max(1, size.w - padding.left - padding.right);
  const freeH = Math.max(1, size.h - padding.top - padding.bottom);
  const zoom = Math.min(maxZoom, Math.log2(Math.min(freeW / (Math.max(1e-12, se.x - nw.x) * WORLD), freeH / (Math.max(1e-12, se.y - nw.y) * WORLD))));
  const scale = WORLD * 2 ** zoom;
  const mx = (nw.x + se.x) / 2 - (padding.left - padding.right) / 2 / scale;
  const my = (nw.y + se.y) / 2 - (padding.top - padding.bottom) / 2 / scale;
  const lng = mx * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI;
  return { center: [lng, lat] as LngLat, zoom };
}
