#!/usr/bin/env node
/**
 * Builds Campus Hub's map of Rivers State University (src/data/campus-geo.ts) and the neighbourhood
 * around it (src/data/campus-area.ts) from OpenStreetMap.
 *
 *   node scripts/build-campus-map.mjs --fetch            download fresh extracts, then build
 *   node scripts/build-campus-map.mjs --fetch-surroundings   refresh only the 5 km neighbourhood
 *   node scripts/build-campus-map.mjs --in <folder>      build from a saved extract (campus.json + area.json
 *                                                         [+ surroundings.json])
 *   add --preview <file.svg>                              also draw the campus as an SVG to check by eye
 *
 * What it does: joins the campus boundary (relation 10559059), projects everything to metres, keeps
 * buildings, green areas, water, pitches and parking around the campus, simplifies the shapes, turns
 * the roads and footpaths inside the boundary into a walking graph (with the small gaps in the map
 * data bridged), and finds where each building meets its nearest path — that's where walks start.
 * Each building also gets a "block" (its smallest enclosing rectangle) for the simple drawn map.
 * The neighbourhood layer keeps only main roads and named places within SURROUNDINGS_RADIUS — one
 * filtered Overpass query, so it stays small — in the same map space as the campus.
 *
 * The extract is untrusted input: it is only ever parsed as JSON and checked field by field, tag keys
 * are stored without prototypes, and names are cleaned and escaped with JSON.stringify on the way out.
 *
 * Map data © OpenStreetMap contributors, under the Open Database Licence (ODbL 1.0).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/data/campus-geo.ts');
const AREA_OUT = join(ROOT, 'src/data/campus-area.ts');
const CACHE = join(ROOT, 'node_modules/.cache/campus-map');

/** How far the neighbourhood layer reaches from the middle of campus, in metres. */
const SURROUNDINGS_RADIUS = 5500;
/** Public Overpass servers, tried in turn (the main ones are often busy). */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

/** Rivers State University, Port Harcourt (amenity=university). */
const RELATION = 10559059;
const API = 'https://api.openstreetmap.org/api/0.6';
/** Generic on purpose: no names or contact details leave this machine. */
const USER_AGENT = 'campus-map-build/1.0';

/** Context drawn around the campus boundary, in metres. */
const MARGIN = 90;
/** Douglas–Peucker tolerances, metres. */
const SIMPLIFY_BUILDING = 0.6;
const SIMPLIFY_AREA = 1.5;
const SIMPLIFY_ROAD = 1.2;
/** A footpath that stops this close to another path is treated as joined (a gap in the drawing). */
const JOIN_DEAD_END = 8;
/** A separate bit of network this close to the main one gets a short link. */
const JOIN_COMPONENT = 35;
/** How far a building's extra doors may reach across open ground to another path, in metres. */
const OPEN_GROUND = 75;

// ── Arguments ────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  let folder = option('--in');
  if (args.includes('--fetch')) folder = await fetchExtract();
  if (args.includes('--fetch') || args.includes('--fetch-surroundings')) {
    folder ??= CACHE;
    await fetchSurroundings(folder);
  }
  if (!folder) {
    console.log('Usage: node scripts/build-campus-map.mjs --fetch | --fetch-surroundings | --in <folder> [--preview out.svg]');
    process.exit(1);
  }
  const campusFile = join(folder, 'campus.json');
  const areaFile = join(folder, 'area.json');
  for (const f of [campusFile, areaFile]) if (!existsSync(f)) throw new Error(`Missing ${f}`);

  const osm = new Osm();
  osm.add(readElements(campusFile));
  osm.add(readElements(areaFile));
  const result = build(osm);
  writeFileSync(OUT, result.module);
  console.log(`Wrote ${OUT} (${(Buffer.byteLength(result.module) / 1024).toFixed(1)} KB)`);
  for (const line of result.report) console.log(line);
  const preview = option('--preview');
  if (preview) {
    writeFileSync(preview, result.preview);
    console.log(`Preview: ${preview}`);
  }

  const surroundingsFile = join(folder, 'surroundings.json');
  if (existsSync(surroundingsFile)) {
    const area = buildSurroundings(readElements(surroundingsFile), result.projection);
    writeFileSync(AREA_OUT, area.module);
    console.log(`Wrote ${AREA_OUT} (${(Buffer.byteLength(area.module) / 1024).toFixed(1)} KB)`);
    for (const line of area.report) console.log(line);
  } else {
    console.log(`No ${surroundingsFile} — run with --fetch-surroundings to build the neighbourhood layer.`);
  }
}

// ── Download ─────────────────────────────────────────────────────────────────

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > 40 * 1024 * 1024) throw new Error(`${url} → response too large`);
  JSON.parse(text); // must at least be JSON before it's saved
  return text;
}

/** The campus relation first (for its outline), then everything in its bounding box plus a margin. */
async function fetchExtract() {
  mkdirSync(CACHE, { recursive: true });
  console.log('Downloading the campus outline…');
  const campus = await download(`${API}/relation/${RELATION}/full.json`);
  writeFileSync(join(CACHE, 'campus.json'), campus);
  const osm = new Osm();
  osm.add(readElements(join(CACHE, 'campus.json')));
  const rings = osm.relationRings(RELATION).outer;
  if (!rings.length) throw new Error('The campus relation has no closed outline');
  const lats = rings.flat().map((p) => p.lat);
  const lons = rings.flat().map((p) => p.lon);
  const pad = (MARGIN + 40) / 111000;
  const bbox = [Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad].map((v) => v.toFixed(7));
  console.log(`Downloading the area ${bbox.join(',')}…`);
  writeFileSync(join(CACHE, 'area.json'), await download(`${API}/map.json?bbox=${bbox.join(',')}`));
  return CACHE;
}

/**
 * The neighbourhood: main roads and named places within SURROUNDINGS_RADIUS of the middle of campus.
 * One filtered Overpass query (a few hundred KB) instead of every building in a 10 km square from the
 * main API, which would mean dozens of tile requests.
 */
async function fetchSurroundings(folder) {
  const osm = new Osm();
  osm.add(readElements(join(folder, 'campus.json')));
  const ring = osm.relationRings(RELATION).outer.flat();
  if (!ring.length) throw new Error('The campus relation has no closed outline');
  const lat = ((Math.min(...ring.map((n) => n.lat)) + Math.max(...ring.map((n) => n.lat))) / 2).toFixed(6);
  const lon = ((Math.min(...ring.map((n) => n.lon)) + Math.max(...ring.map((n) => n.lon))) / 2).toFixed(6);
  const around = `(around:${SURROUNDINGS_RADIUS},${lat},${lon})`;
  const query = [
    '[out:json][timeout:90];',
    `way["highway"~"^(motorway|trunk|primary|secondary|tertiary)(_link)?$"]${around};`,
    'out geom qt;',
    '(',
    `  nwr["amenity"~"^(bus_station|taxi|marketplace|hospital|bank)$"]["name"]${around};`,
    `  nwr["healthcare"="hospital"]["name"]${around};`,
    `  nwr["shop"~"^(mall|supermarket)$"]["name"]${around};`,
    `  nwr["tourism"~"^(hostel|guest_house)$"]["name"]${around};`,
    `  nwr["building"="dormitory"]["name"]${around};`,
    `  node["place"~"^(suburb|neighbourhood|quarter|village|town)$"]["name"]${around};`,
    ');',
    'out center tags qt;',
  ].join('\n');
  for (const server of OVERPASS) {
    try {
      console.log(`Asking ${new URL(server).host} for the neighbourhood…`);
      const res = await fetch(server, {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (text.length > 40 * 1024 * 1024) throw new Error('response too large');
      const data = JSON.parse(text);
      if (!Array.isArray(data.elements) || !data.elements.length) throw new Error('empty answer');
      writeFileSync(join(folder, 'surroundings.json'), text);
      return;
    } catch (err) {
      console.log(`  ${err.message}`);
    }
  }
  console.log('No Overpass server answered; keeping the neighbourhood from the last download, if any.');
}

// ── Reading untrusted OSM JSON ───────────────────────────────────────────────

function readElements(file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (!data || typeof data !== 'object' || !Array.isArray(data.elements)) throw new Error(`${file} isn't an OpenStreetMap JSON extract`);
  return data.elements;
}

const isId = (v) => Number.isSafeInteger(v) && v > 0;

/** Tags as a prototype-less record of short strings (so a "__proto__" key is just a key). */
function cleanTags(tags) {
  const out = Object.create(null);
  if (!tags || typeof tags !== 'object' || Array.isArray(tags)) return out;
  for (const [k, v] of Object.entries(tags)) {
    if (typeof v === 'string' && k.length <= 64) out[k] = v.slice(0, 255);
  }
  return out;
}

/** A display name: printable text, single-spaced, no markup characters, at most 60 characters. */
function cleanName(v) {
  if (typeof v !== 'string') return undefined;
  const s = v
    .normalize('NFC')
    .replace(/[\p{C}<>{}[\]`\\$|]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return s.length >= 2 ? s : undefined;
}

class Osm {
  nodes = new Map();
  ways = new Map();
  relations = new Map();
  newest = '';

  add(elements) {
    for (const e of elements) {
      if (!e || typeof e !== 'object' || !isId(e.id)) continue;
      if (typeof e.timestamp === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(e.timestamp) && e.timestamp > this.newest) this.newest = e.timestamp.slice(0, 10);
      const tags = cleanTags(e.tags);
      if (e.type === 'node') {
        if (Number.isFinite(e.lat) && Number.isFinite(e.lon) && Math.abs(e.lat) <= 90 && Math.abs(e.lon) <= 180) this.nodes.set(e.id, { id: e.id, lat: e.lat, lon: e.lon, tags });
      } else if (e.type === 'way') {
        if (Array.isArray(e.nodes) && e.nodes.length >= 2 && e.nodes.length <= 2000 && e.nodes.every(isId)) this.ways.set(e.id, { id: e.id, nodes: e.nodes.slice(), tags });
      } else if (e.type === 'relation') {
        if (!Array.isArray(e.members) || e.members.length > 5000) continue;
        const members = e.members
          .filter((m) => m && typeof m === 'object' && isId(m.ref) && (m.type === 'node' || m.type === 'way' || m.type === 'relation'))
          .map((m) => ({ type: m.type, ref: m.ref, role: typeof m.role === 'string' ? m.role : '' }));
        this.relations.set(e.id, { id: e.id, members, tags });
      }
    }
  }

  /** A way's nodes, or null if any are missing from the extract. */
  wayNodes(way) {
    const out = [];
    for (const id of way.nodes) {
      const n = this.nodes.get(id);
      if (!n) return null;
      out.push(n);
    }
    return out;
  }

  /** Closed rings of a multipolygon, joining member ways end to end. Incomplete rings are dropped. */
  relationRings(id) {
    const rel = this.relations.get(id);
    const result = { outer: [], inner: [], complete: !!rel };
    if (!rel) return result;
    for (const role of ['outer', 'inner']) {
      const parts = [];
      for (const m of rel.members) {
        if (m.type !== 'way' || (m.role || 'outer') !== role) continue;
        const way = this.ways.get(m.ref);
        const nodes = way && this.wayNodes(way);
        if (!nodes) {
          result.complete = false;
          continue;
        }
        parts.push(nodes);
      }
      const rings = joinRings(parts);
      if (rings.open) result.complete = false;
      result[role] = rings.closed;
    }
    return result;
  }
}

/** Joins open node sequences into closed rings by matching end nodes. */
function joinRings(parts) {
  const pool = parts.map((p) => p.slice());
  const closed = [];
  let open = 0;
  while (pool.length) {
    let ring = pool.shift();
    for (let guard = 0; ring[0].id !== ring[ring.length - 1].id && guard < 10000; guard++) {
      const last = ring[ring.length - 1].id;
      const i = pool.findIndex((p) => p[0].id === last || p[p.length - 1].id === last);
      if (i < 0) break;
      const next = pool.splice(i, 1)[0];
      ring = ring.concat((next[0].id === last ? next : next.slice().reverse()).slice(1));
    }
    if (ring.length >= 4 && ring[0].id === ring[ring.length - 1].id) closed.push(ring.slice(0, -1));
    else open++;
  }
  return { closed, open };
}

// ── Geometry ─────────────────────────────────────────────────────────────────

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Even–odd point in polygon over every ring (outer rings and holes alike). */
function inside(p, rings) {
  let isIn = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) isIn = !isIn;
    }
  }
  return isIn;
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}

/** Closest point to p on segment a–b, with its parameter t. */
function project(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  const q = [a[0] + dx * t, a[1] + dy * t];
  return { q, t, d: dist(p, q) };
}

/** Where segment a–b crosses c–d, as a parameter along a–b (or null). */
function crossing(a, b, c, d) {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t > 1e-9 && t < 1 - 1e-9 && u >= 0 && u <= 1 ? t : null;
}

/** Douglas–Peucker for an open line; keeps both ends. */
function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let best = -1;
    let bestD = tol;
    for (let i = s + 1; i < e; i++) {
      const d = project(pts[i], pts[s], pts[e]).d;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Douglas–Peucker for a closed ring (given without the repeated first point). */
function simplifyRing(ring, tol) {
  if (ring.length <= 4) return ring.slice();
  let far = 1;
  for (let i = 1; i < ring.length; i++) if (dist(ring[i], ring[0]) > dist(ring[far], ring[0])) far = i;
  const a = simplifyLine(ring.slice(0, far + 1), tol);
  const b = simplifyLine(ring.slice(far).concat([ring[0]]), tol);
  const out = a.concat(b.slice(1, -1));
  return out.length >= 3 ? out : ring.slice();
}

/** Rounds to whole metres and drops repeated and straight-through points. */
function roundRing(ring) {
  const r = [];
  for (const p of ring) {
    const q = [Math.round(p[0]), Math.round(p[1])];
    const last = r[r.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) r.push(q);
  }
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
  for (let i = 0; r.length > 3 && i < r.length; ) {
    const a = r[(i - 1 + r.length) % r.length];
    const b = r[i];
    const c = r[(i + 1) % r.length];
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) === 0) r.splice(i, 1);
    else i++;
  }
  return r;
}

function roundLine(line) {
  const r = [];
  for (const p of line) {
    const q = [Math.round(p[0]), Math.round(p[1])];
    const last = r[r.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) r.push(q);
  }
  return r;
}

/** Distance from p to the nearest ring edge (for label placement). */
function edgeDistance(p, rings) {
  let best = Infinity;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) best = Math.min(best, project(p, r[j], r[i]).d);
  return best;
}

/** A point well inside the shape for its label (a grid search for the spot furthest from any edge). */
function labelPoint(rings) {
  const xs = rings[0].map((p) => p[0]);
  const ys = rings[0].map((p) => p[1]);
  let x0 = Math.min(...xs);
  let x1 = Math.max(...xs);
  let y0 = Math.min(...ys);
  let y1 = Math.max(...ys);
  let best = null;
  let bestD = -1;
  for (let pass = 0; pass < 3; pass++) {
    const n = 14;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n; j++) {
        const p = [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n];
        if (!inside(p, rings)) continue;
        const d = edgeDistance(p, rings);
        if (d > bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    if (!best) break;
    const w = (x1 - x0) / 7;
    const h = (y1 - y0) / 7;
    [x0, x1, y0, y1] = [best[0] - w, best[0] + w, best[1] - h, best[1] + h];
  }
  if (best) return best;
  const c = rings[0].reduce((s, p) => [s[0] + p[0] / rings[0].length, s[1] + p[1] / rings[0].length], [0, 0]);
  return c;
}

/** Convex hull (Andrew's monotone chain). */
function convexHull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return half(pts).concat(half(pts.slice().reverse()));
}

/** The smallest rectangle around a shape (rotating calipers over its hull), as four corners. */
function blockOf(ring) {
  const hull = convexHull(ring);
  if (hull.length < 3) return null;
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of hull) {
      const u = p[0] * cos + p[1] * sin;
      const v = -p[0] * sin + p[1] * cos;
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, v);
      y1 = Math.max(y1, v);
    }
    const area = (x1 - x0) * (y1 - y0);
    if (!best || area < best.area) best = { area, cos, sin, x0, x1, y0, y1 };
  }
  const { cos, sin, x0, x1, y0, y1 } = best;
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([u, v]) => [u * cos - v * sin, u * sin + v * cos]);
}

/** Cuts a polygon to a rectangle (Sutherland–Hodgman; the rectangle is convex, so it's exact). */
function clipRingToRect(ring, w, h) {
  const edges = [
    (p) => p[0] >= 0,
    (p) => p[0] <= w,
    (p) => p[1] >= 0,
    (p) => p[1] <= h,
  ];
  const cut = [
    (a, b) => [0, a[1] + ((b[1] - a[1]) * (0 - a[0])) / (b[0] - a[0])],
    (a, b) => [w, a[1] + ((b[1] - a[1]) * (w - a[0])) / (b[0] - a[0])],
    (a, b) => [a[0] + ((b[0] - a[0]) * (0 - a[1])) / (b[1] - a[1]), 0],
    (a, b) => [a[0] + ((b[0] - a[0]) * (h - a[1])) / (b[1] - a[1]), h],
  ];
  let out = ring;
  for (let k = 0; k < 4 && out.length; k++) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i - 1 + input.length) % input.length];
      const curIn = edges[k](cur);
      const prevIn = edges[k](prev);
      if (curIn) {
        if (!prevIn) out.push(cut[k](prev, cur));
        out.push(cur);
      } else if (prevIn) out.push(cut[k](prev, cur));
    }
  }
  return out;
}

/** Cuts a line to a rectangle; returns the pieces inside it. */
function clipLineToRect(line, w, h) {
  const pieces = [];
  let cur = [];
  const inRect = (p) => p[0] >= 0 && p[0] <= w && p[1] >= 0 && p[1] <= h;
  for (let i = 0; i < line.length - 1; i++) {
    let a = line[i];
    let b = line[i + 1];
    // Liang–Barsky
    let t0 = 0;
    let t1 = 1;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    let ok = true;
    for (const [pp, q] of [
      [-dx, a[0]],
      [dx, w - a[0]],
      [-dy, a[1]],
      [dy, h - a[1]],
    ]) {
      if (pp === 0) {
        if (q < 0) ok = false;
      } else {
        const r = q / pp;
        if (pp < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
    if (!ok || t0 > t1) {
      if (cur.length > 1) pieces.push(cur);
      cur = [];
      continue;
    }
    const pa = [a[0] + dx * t0, a[1] + dy * t0];
    const pb = [a[0] + dx * t1, a[1] + dy * t1];
    if (!cur.length || t0 > 0) {
      if (cur.length > 1) pieces.push(cur);
      cur = [pa];
    }
    cur.push(pb);
    if (t1 < 1 || !inRect(b)) {
      pieces.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) pieces.push(cur);
  return pieces;
}

// ── SVG path text ────────────────────────────────────────────────────────────

/** Joins numbers the short way: "12 3-4 20" (a minus sign is its own separator). */
function nums(list) {
  let s = '';
  for (const n of list) {
    const t = String(n);
    s += s && !t.startsWith('-') ? ` ${t}` : t;
  }
  return s;
}

/** Closed ring as relative path commands: "M10 20l5 0 0 5-5 0z". */
function ringPath(r) {
  const rel = [];
  for (let i = 1; i < r.length; i++) rel.push(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
  return `M${nums(r[0])}l${nums(rel)}z`;
}

function linePath(l) {
  const rel = [];
  for (let i = 1; i < l.length; i++) rel.push(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
  return `M${nums(l[0])}l${nums(rel)}`;
}

// ── Classification ───────────────────────────────────────────────────────────

/** How a highway is drawn and walked. 0 main road, 1 street, 2 footpath, 3 covered walkway. */
const ROAD = {
  primary: 0,
  primary_link: 0,
  secondary: 0,
  secondary_link: 0,
  tertiary: 0,
  tertiary_link: 0,
  unclassified: 0,
  residential: 1,
  living_street: 1,
  service: 1,
  road: 1,
  track: 1,
  footway: 2,
  path: 2,
  pedestrian: 2,
  steps: 2,
  cycleway: 2,
  bridleway: 2,
  corridor: 2,
};
const LINK = 4;

function roadClass(tags) {
  const c = ROAD[tags.highway];
  if (c === undefined) return undefined;
  if (c === 2 && (tags.covered === 'yes' || tags.covered === 'arcade')) return 3;
  return c;
}

const walkable = (tags) => tags.foot !== 'no' && tags.access !== 'no' && tags.access !== 'private' && tags.area !== 'yes';

function areaKind(tags) {
  if (tags.natural === 'water' || tags.waterway === 'riverbank' || tags.landuse === 'basin' || tags.landuse === 'reservoir') return 'water';
  if (tags.leisure === 'pitch' || tags.leisure === 'track' || tags.leisure === 'stadium' || tags.leisure === 'sports_centre') return 'pitch';
  if (tags.amenity === 'parking' || tags.amenity === 'taxi' || tags.amenity === 'bus_station' || tags.amenity === 'fuel') return 'parking';
  if (tags.natural === 'wetland' || tags.natural === 'mud') return 'wetland';
  if (['grass', 'meadow', 'farmland', 'village_green', 'forest', 'orchard', 'recreation_ground'].includes(tags.landuse)) return 'green';
  if (['grassland', 'scrub', 'wood', 'heath'].includes(tags.natural) || tags.leisure === 'park' || tags.leisure === 'garden') return 'green';
  return undefined;
}

function buildingKind(tags) {
  if (tags.amenity === 'library') return 'library';
  if (tags.amenity === 'place_of_worship' || ['church', 'chapel', 'mosque', 'cathedral'].includes(tags.building)) return 'worship';
  if (['university', 'school', 'college'].includes(tags.building)) return 'academic';
  if (['dormitory', 'residential', 'house', 'apartments', 'detached', 'semidetached_house', 'terrace'].includes(tags.building)) return 'residential';
  if (['sports_hall', 'stadium', 'grandstand'].includes(tags.building)) return 'sports';
  return undefined;
}

// ── Build ────────────────────────────────────────────────────────────────────

function build(osm) {
  const report = [];
  const campus = osm.relations.get(RELATION);
  if (!campus) throw new Error(`Relation ${RELATION} isn't in the extract`);
  const rel = osm.relationRings(RELATION);
  if (!rel.complete || !rel.outer.length) throw new Error('The campus outline is incomplete in this extract');

  // Projection: metres east and south of a top-left corner that leaves MARGIN all round.
  const all = rel.outer.flat();
  const minLat = Math.min(...all.map((n) => n.lat));
  const maxLat = Math.max(...all.map((n) => n.lat));
  const minLon = Math.min(...all.map((n) => n.lon));
  const maxLon = Math.max(...all.map((n) => n.lon));
  const phi = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const mLat = 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const mLon = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi);
  const lat0 = +(maxLat + MARGIN / mLat).toFixed(7);
  const lon0 = +(minLon - MARGIN / mLon).toFixed(7);
  const W = Math.ceil((maxLon - minLon) * mLon + 2 * MARGIN);
  const H = Math.ceil((maxLat - minLat) * mLat + 2 * MARGIN);
  const xy = (n) => [(n.lon - lon0) * mLon, (lat0 - n.lat) * mLat];

  const outline = [...rel.outer, ...rel.inner].map((r) => r.map(xy));
  const onCampus = (p) => inside(p, outline);
  const inExtent = (p) => p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H;
  const outlineRounded = outline.map((r) => roundRing(simplifyRing(r, 0.8)));

  // ── Buildings
  const buildings = [];
  const addBuilding = (id, rings, tags) => {
    if (!rings.length || rings[0].length < 3) return;
    const label = labelPoint(rings);
    if (!inExtent(label)) return;
    const simple = rings.map((r) => roundRing(simplifyRing(r, SIMPLIFY_BUILDING))).filter((r) => r.length >= 3);
    if (!simple.length) return;
    const area = ringArea(rings[0]) - rings.slice(1).reduce((s, r) => s + ringArea(r), 0);
    // For a 3D view later: OSM's building type, floors and height — only where mapped, never guessed.
    const type = /^[a-z_]{2,30}$/.test(tags.building) && tags.building !== 'yes' ? tags.building : undefined;
    const levels = /^\d{1,2}$/.test(tags['building:levels'] ?? '') ? Number(tags['building:levels']) : undefined;
    const height = /^\d{1,3}(\.\d+)?( ?m)?$/.test(tags.height ?? '') ? parseFloat(tags.height) : undefined;
    const block = blockOf(rings[0]);
    buildings.push({ id, rings: simple, raw: rings, block: block && roundRing(block), x: Math.round(label[0]), y: Math.round(label[1]), area: Math.round(area), name: cleanName(tags.name), kind: buildingKind(tags), type, levels: levels || undefined, height: height || undefined, off: !onCampus(label) });
  };
  for (const way of osm.ways.values()) {
    const t = way.tags;
    if (!t.building || t.building === 'no' || way.nodes[0] !== way.nodes[way.nodes.length - 1]) continue;
    const nodes = osm.wayNodes(way);
    if (!nodes) continue;
    addBuilding(`w${way.id}`, [nodes.slice(0, -1).map(xy)], t);
  }
  for (const r of osm.relations.values()) {
    if (!r.tags.building || r.tags.type !== 'multipolygon') continue;
    const rr = osm.relationRings(r.id);
    if (!rr.complete || !rr.outer.length) continue;
    // One entry per outer ring; holes go with the outer ring that contains them.
    for (const [i, outer] of rr.outer.entries()) {
      const o = outer.map(xy);
      const holes = rr.inner.map((h) => h.map(xy)).filter((h) => inside(h[0], [o]));
      addBuilding(rr.outer.length > 1 ? `r${r.id}-${i}` : `r${r.id}`, [o, ...holes], r.tags);
    }
  }
  // Ways that are only the outline of a building relation would be drawn twice.
  const relWays = new Set();
  for (const r of osm.relations.values()) if (r.tags.building) for (const m of r.members) if (m.type === 'way') relWays.add(`w${m.ref}`);
  const buildingsKept = buildings.filter((b) => !(relWays.has(b.id) && !osm.ways.get(Number(b.id.slice(1)))?.tags.name));
  buildingsKept.sort((a, b) => a.y - b.y || a.x - b.x);

  // ── Areas (green, water, pitches, parking)
  const areas = [];
  const addArea = (id, rings, tags) => {
    const kind = areaKind(tags);
    if (!kind) return;
    const clipped = rings.map((r) => clipRingToRect(r, W, H)).filter((r) => r.length >= 3);
    if (!clipped.length || ringArea(clipped[0]) < 20) return;
    const simple = clipped.map((r) => roundRing(simplifyRing(r, SIMPLIFY_AREA))).filter((r) => r.length >= 3);
    if (!simple.length) return;
    const sport = tags.sport && /^[a-z_;]+$/.test(tags.sport) ? tags.sport.split(';')[0] : undefined;
    const label = labelPoint(simple);
    areas.push({ id, kind, rings: simple, raw: clipped, name: cleanName(tags.name), sport, x: Math.round(label[0]), y: Math.round(label[1]), off: !onCampus(label) });
  };
  for (const way of osm.ways.values()) {
    if (way.tags.building || way.nodes[0] !== way.nodes[way.nodes.length - 1]) continue;
    if (!areaKind(way.tags)) continue;
    const nodes = osm.wayNodes(way);
    if (nodes) addArea(`w${way.id}`, [nodes.slice(0, -1).map(xy)], way.tags);
  }
  for (const r of osm.relations.values()) {
    if (r.tags.type !== 'multipolygon' || !areaKind(r.tags)) continue;
    const rr = osm.relationRings(r.id);
    if (!rr.complete) continue;
    for (const [i, outer] of rr.outer.entries()) {
      const o = outer.map(xy);
      addArea(rr.outer.length > 1 ? `r${r.id}-${i}` : `r${r.id}`, [o, ...rr.inner.map((h) => h.map(xy)).filter((h) => inside(h[0], [o]))], r.tags);
    }
  }
  const AREA_ORDER = { wetland: 0, green: 1, water: 2, parking: 3, pitch: 4 };
  areas.sort((a, b) => AREA_ORDER[a.kind] - AREA_ORDER[b.kind]);

  // ── Roads: pieces inside the boundary become the walking graph; the rest is drawn for context.
  const outsideRoads = [[], [], [], []];
  const pieces = []; // { pts: [[x, y, key]], kind, name, way }
  const crossings = []; // gate candidates
  let synthetic = 0;
  const roadNames = new Map();
  for (const way of osm.ways.values()) {
    const kind = roadClass(way.tags);
    if (kind === undefined) continue;
    const nodes = osm.wayNodes(way);
    if (!nodes) continue;
    const pts = nodes.map((n) => [...xy(n), n.id]);
    if (!pts.some(inExtent) && !pts.slice(1).some((p, i) => clipLineToRect([pts[i], p], W, H).length)) continue;
    const name = cleanName(way.tags.name);
    // Split each segment where it crosses the boundary.
    const run = []; // [x, y, key, isIn]
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i > 0) {
        const a = pts[i - 1];
        const ts = [];
        for (const r of outline)
          for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
            const t = crossing(a, p, r[j], r[k]);
            if (t !== null) ts.push(t);
          }
        ts.sort((m, n) => m - n);
        for (const t of ts) run.push([a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t, `x${++synthetic}`, 'edge']);
      }
      run.push([p[0], p[1], p[2], null]);
    }
    // Label each stretch between consecutive run points as inside or outside by its midpoint.
    let piece = null;
    let outsidePiece = null;
    const flushOutside = () => {
      if (outsidePiece && outsidePiece.length > 1) for (const c of clipLineToRect(outsidePiece, W, H)) outsideRoads[kind].push(c);
      outsidePiece = null;
    };
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i];
      const b = run[i + 1];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (onCampus(mid) && walkable(way.tags)) {
        flushOutside();
        if (!piece) {
          const t = way.tags;
          const ground = !(t.bridge && t.bridge !== 'no') && !(t.tunnel && t.tunnel !== 'no') && (!t.layer || t.layer === '0');
          piece = { pts: [a], kind, name, way: way.id, ground };
          pieces.push(piece);
        }
        piece.pts.push(b);
      } else {
        piece = null;
        if (!outsidePiece) outsidePiece = [[a[0], a[1]]];
        outsidePiece.push([b[0], b[1]]);
      }
    }
    flushOutside();
    for (const p of run) if (p[3] === 'edge' && walkable(way.tags)) crossings.push({ x: p[0], y: p[1], key: p[2], way: way.id, name, kind });
    if (name) {
      let len = 0;
      let best = null;
      for (let i = 1; i < pts.length; i++) {
        const l = dist(pts[i - 1], pts[i]);
        len += l;
        if (!best || l > best.l) best = { l, a: pts[i - 1], b: pts[i] };
      }
      const mid = [(best.a[0] + best.b[0]) / 2, (best.a[1] + best.b[1]) / 2];
      const prev = roadNames.get(name);
      if (inExtent(mid) && best.l > 25 && (!prev || prev.l < best.l)) {
        let angle = (Math.atan2(best.b[1] - best.a[1], best.b[0] - best.a[0]) * 180) / Math.PI;
        if (angle > 90) angle -= 180;
        if (angle < -90) angle += 180;
        roadNames.set(name, { name, x: Math.round(mid[0]), y: Math.round(mid[1]), angle: Math.round(angle), l: best.l, total: len });
      }
    }
  }

  // ── Walking graph
  const graph = makeGraph(pieces);
  const buildingRings = buildingsKept.filter((b) => !b.off).map((b) => b.rings[0]);
  /** Whether a straight line a–b runs through a building (other than `skip`, the one it starts from). */
  const linkCrossesBuilding = (a, b, skip) =>
    buildingRings.some((r) => {
      if (r === skip) return false;
      if (inside([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [r])) return true;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (crossing(a, b, r[j], r[i]) !== null) return true;
      return false;
    });
  const crossed = graph.splitCrossings();
  report.push(`Paths crossing without a junction in OSM, now joined: ${crossed}.`);
  const joined = joinGaps(graph, linkCrossesBuilding);
  // Bits that still don't join the campus network (a public road inside the fence, say) can't be
  // walked to from anywhere, so they're drawn for context but left out of the graph.
  const cut = graph.keepMain();
  for (const e of cut) if (e.kind !== LINK) outsideRoads[e.kind].push(e.pts);
  report.push(`Walking graph: ${graph.nodes.length} junctions, ${graph.edges.length} stretches; ${joined.deadEnds} dead ends and ${joined.components} separate bits joined; ${joined.left.length} bits left out${joined.left.length ? ` (${joined.left.map((c) => `${c.size} stretch${c.size > 1 ? 'es' : ''} near ${c.at.map(Math.round).join(',')}`).join('; ')})` : ''}.`);

  // Doors: where each on-campus building or area meets the network — its nearest path first, then
  // up to three more on other sides, so a route can come in from whichever side is shorter. A path
  // across open ground (up to OPEN_GROUND m, never through another building) counts: students cut
  // across from the food court to the hostel lane even where nobody mapped a footpath.
  const doorsFor = (ring, centre, own) => {
    // For every stretch within reach, the point on the outline that comes closest to it.
    const perEdge = new Map();
    let nearest = null;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const len = dist(ring[j], ring[i]);
      const steps = Math.max(1, Math.ceil(len / 2));
      for (let s = 0; s < steps; s++) {
        const p = [ring[j][0] + ((ring[i][0] - ring[j][0]) * s) / steps, ring[j][1] + ((ring[i][1] - ring[j][1]) * s) / steps];
        graph.edges.forEach((e, ei) => {
          let best = null;
          for (let k = 1; k < e.pts.length; k++) {
            const r = project(p, e.pts[k - 1], e.pts[k]);
            if (!best || r.d < best.d) best = r;
          }
          if (!nearest || best.d < nearest.d) nearest = { d: best.d, p, q: best.q };
          if (best.d > OPEN_GROUND) return;
          const cur = perEdge.get(ei);
          if (!cur || best.d < cur.d) perEdge.set(ei, { d: best.d, p, q: best.q });
        });
      }
    }
    if (!nearest) return [];
    // The nearest path, then the nearest reachable path on each other side (north, east, south, west).
    const sideOf = (c) => ((Math.round(Math.atan2(c.q[1] - centre[1], c.q[0] - centre[0]) / (Math.PI / 2)) % 4) + 4) % 4;
    const doors = [nearest];
    const sides = new Set([sideOf(nearest)]);
    for (const c of [...perEdge.values()].sort((a, b) => a.d - b.d)) {
      const side = sideOf(c);
      if (sides.has(side)) continue;
      const close = c.d <= Math.max(nearest.d + 15, 25);
      if (!close && linkCrossesBuilding(c.p, c.q, own)) continue;
      if (doors.some((d) => dist(d.p, c.p) < 12 || dist(d.q, c.q) < 12)) continue;
      doors.push(c);
      sides.add(side);
    }
    return doors;
  };
  for (const f of [...buildingsKept, ...areas]) {
    if (f.off) continue;
    const doors = doorsFor(f.raw[0], [f.x, f.y], f.rings[0]);
    if (doors.length) {
      f.doors = doors.map((d) => [d.p, d.q].flat().map(Math.round));
      f.walk = doors[0].d;
    }
  }

  // Gates: where the network crosses the boundary, merged when they're within 25 m of each other.
  const gates = [];
  for (const c of crossings) {
    if (!graph.keys.has(c.key)) continue;
    const near = gates.find((g) => dist([g.x, g.y], [c.x, c.y]) < 25);
    if (near) {
      if (c.kind < near.kind) Object.assign(near, { kind: c.kind, way: c.way, name: c.name ?? near.name });
      continue;
    }
    gates.push({ id: `gate-w${c.way}`, x: c.x, y: c.y, way: c.way, name: c.name, kind: c.kind });
  }
  for (const g of gates) {
    const ids = gates.filter((o) => o.id === g.id);
    if (ids.length > 1) ids.forEach((o, i) => (o.id = `gate-w${o.way}-${i + 1}`));
  }
  gates.sort((a, b) => a.kind - b.kind || a.y - b.y);

  const onCampusBuildings = buildingsKept.filter((b) => !b.off);
  report.push(`Buildings: ${buildingsKept.length} drawn (${onCampusBuildings.length} on campus, ${onCampusBuildings.filter((b) => b.name).length} named in OSM).`);
  report.push(`Areas: ${areas.length} (${Object.entries(areas.reduce((m, a) => ({ ...m, [a.kind]: (m[a.kind] ?? 0) + 1 }), {})).map(([k, v]) => `${v} ${k}`).join(', ')}).`);
  report.push(`Gates (roads and paths crossing the boundary): ${gates.length}`);
  for (const g of gates) report.push(`  ${g.id} at ${Math.round(g.x)},${Math.round(g.y)} — ${['main road', 'street', 'footpath', 'covered walkway'][g.kind]}${g.name ? ` (${g.name})` : ''}`);
  const farDoors = onCampusBuildings.filter((b) => b.walk > 40);
  if (farDoors.length) report.push(`Buildings more than 40 m from any mapped path: ${farDoors.length} (${farDoors.map((b) => `${b.name ?? b.id} ${Math.round(b.walk)} m`).join(', ')})`);
  report.push('Named on campus:');
  for (const b of onCampusBuildings.filter((x) => x.name)) report.push(`  ${b.id} ${b.name} @ ${b.x},${b.y} (${b.area} m²)`);
  report.push('Areas on campus:');
  for (const a of areas.filter((x) => !x.off && x.kind !== 'green')) report.push(`  ${a.id} ${a.kind}${a.sport ? `/${a.sport}` : ''}${a.name ? ` ${a.name}` : ''} @ ${a.x},${a.y}`);

  // The curated places in data/campus.ts point at these ids; say if OpenStreetMap dropped one.
  const curatedFile = join(ROOT, 'src/data/campus.ts');
  if (existsSync(curatedFile)) {
    const known = new Set([...buildingsKept.map((b) => b.id), ...areas.map((a) => a.id), ...gates.map((g) => g.id)]);
    const missing = [...readFileSync(curatedFile, 'utf8').matchAll(/\b(?:osm|gate): '([wr]\d+(?:-\d+)?|gate-[\w-]+)'/g)].map((m) => m[1]).filter((id) => !known.has(id));
    report.push(missing.length ? `⚠ data/campus.ts links to ids that aren't in this extract any more: ${missing.join(', ')}` : 'Every place in data/campus.ts is still on the map.');
  }

  const module = writeModule({ W, H, lat0, lon0, mLat, mLon, newest: osm.newest, outline: outlineRounded, buildings: buildingsKept, areas, graph, outsideRoads, roadNames: [...roadNames.values()], gates });
  const preview = writePreview({ W, H, outline: outlineRounded, buildings: buildingsKept, areas, graph, outsideRoads, gates });
  return { module, preview, report, projection: { xy, W, H, outline } };
}

// ── The neighbourhood (5 km layer) ──────────────────────────────────────────

/** Main road classes for the neighbourhood: 0 motorway/trunk, 1 primary, 2 secondary, 3 tertiary. */
const AREA_ROAD = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3 };

function surroundingsKind(tags) {
  if (tags.amenity === 'bus_station' || tags.amenity === 'taxi') return 'bus';
  if (tags.amenity === 'marketplace') return 'market';
  if (tags.shop === 'mall' || tags.shop === 'supermarket') return 'shop';
  if (tags.amenity === 'hospital' || tags.healthcare === 'hospital') return 'hospital';
  if (tags.amenity === 'bank') return 'bank';
  if (tags.tourism === 'hostel' || tags.tourism === 'guest_house' || tags.building === 'dormitory') return 'lodge';
  if (tags.place) return 'area';
  return undefined;
}

/**
 * Main roads (clipped to a square SURROUNDINGS_RADIUS from the middle of campus), one label per
 * named road, junctions where differently named main roads meet, and named places — all in the
 * campus's map space, so the two layers line up.
 */
function buildSurroundings(elements, { xy, W, H, outline }) {
  const report = [];
  let newest = '';
  const c = [W / 2, H / 2];
  const R = SURROUNDINGS_RADIUS;
  const clip = (line) => clipLineToRect(line.map((p) => [p[0] - c[0] + R, p[1] - c[1] + R]), 2 * R, 2 * R).map((l) => l.map((p) => [p[0] + c[0] - R, p[1] + c[1] - R]));
  const roads = [[], [], [], []];
  const names = new Map();
  const nodeRoads = new Map();
  for (const e of elements) {
    if (!e || typeof e !== 'object' || e.type !== 'way' || !Array.isArray(e.geometry) || e.geometry.length > 5000) continue;
    if (typeof e.timestamp === 'string' && e.timestamp.slice(0, 10) > newest) newest = e.timestamp.slice(0, 10);
    const tags = cleanTags(e.tags);
    const cls = AREA_ROAD[String(tags.highway ?? '').replace(/_link$/, '')];
    if (cls === undefined) continue;
    const pts = e.geometry.map((g) => (g && Number.isFinite(g.lat) && Number.isFinite(g.lon) ? xy(g) : null));
    if (pts.length < 2 || pts.some((p) => !p)) continue;
    for (const piece of clip(pts)) {
      const line = roundLine(simplifyLine(piece, 4));
      if (line.length > 1) roads[cls].push(line);
    }
    const name = cleanName(tags.name);
    if (name) {
      let best = null;
      for (let i = 1; i < pts.length; i++) {
        const l = dist(pts[i - 1], pts[i]);
        if (!best || l > best.l) best = { l, a: pts[i - 1], b: pts[i] };
      }
      const mid = [(best.a[0] + best.b[0]) / 2, (best.a[1] + best.b[1]) / 2];
      const prev = names.get(name);
      if (Math.abs(mid[0] - c[0]) < R && Math.abs(mid[1] - c[1]) < R && best.l > 60 && (!prev || cls < prev.rank || (cls === prev.rank && best.l > prev.l))) {
        let angle = (Math.atan2(best.b[1] - best.a[1], best.b[0] - best.a[0]) * 180) / Math.PI;
        if (angle > 90) angle -= 180;
        if (angle < -90) angle += 180;
        names.set(name, { name, x: Math.round(mid[0]), y: Math.round(mid[1]), angle: Math.round(angle), rank: cls, l: best.l });
      }
    }
    if (cls <= 2 && Array.isArray(e.nodes) && e.nodes.length === pts.length) {
      e.nodes.forEach((id, i) => {
        if (!isId(id)) return;
        const j = nodeRoads.get(id) ?? { roads: new Set(), p: pts[i] };
        j.roads.add(name ?? `way ${e.id}`);
        nodeRoads.set(id, j);
      });
    }
  }
  const junctions = [];
  for (const j of nodeRoads.values()) {
    if (j.roads.size < 2 || Math.abs(j.p[0] - c[0]) > R || Math.abs(j.p[1] - c[1]) > R) continue;
    if (junctions.some((p) => dist(p, j.p) < 80)) continue;
    junctions.push(j.p.map(Math.round));
  }
  const places = [];
  for (const e of elements) {
    if (!e || typeof e !== 'object' || !isId(e.id)) continue;
    const tags = cleanTags(e.tags);
    const name = cleanName(tags.name);
    const kind = name && surroundingsKind(tags);
    if (!kind) continue;
    const at = e.type === 'node' ? e : e.center;
    if (!at || !Number.isFinite(at.lat) || !Number.isFinite(at.lon)) continue;
    const p = xy(at);
    if (Math.abs(p[0] - c[0]) > R || Math.abs(p[1] - c[1]) > R || inside(p, outline)) continue;
    // The same place mapped twice (or one neighbourhood under three spellings) keeps its first entry.
    if (places.some((q) => q.kind === kind && (q.name === name || kind === 'area') && dist([q.x, q.y], p) < (kind === 'area' ? 150 : 200))) continue;
    places.push({ kind, name, x: Math.round(p[0]), y: Math.round(p[1]) });
  }
  const order = { area: 0, bus: 1, market: 2, hospital: 3, shop: 4, bank: 5, lodge: 6 };
  places.sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
  const roadNames = [...names.values()].sort((a, b) => a.rank - b.rank || b.l - a.l);

  const L = [];
  L.push('// Generated by scripts/build-campus-map.mjs from OpenStreetMap — do not edit by hand.');
  L.push('// Rebuild with `node scripts/build-campus-map.mjs --fetch-surroundings`.');
  L.push('// Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL 1.0):');
  L.push('// https://www.openstreetmap.org/copyright');
  L.push('');
  L.push('/**');
  L.push(' * The neighbourhood around RSU, in the same map space as GEO in campus-geo.ts (metres east and south');
  L.push(' * of its corner — negative is west or north of it), so the campus and its surroundings line up.');
  L.push(' */');
  L.push('export const AREA = {');
  L.push(`  radius: ${R},`);
  if (newest) L.push(`  dataAsOf: ${JSON.stringify(newest)},`);
  L.push(`  centre: { x: ${Math.round(c[0])}, y: ${Math.round(c[1])} },`);
  L.push(`  bounds: { x0: ${Math.round(c[0] - R)}, y0: ${Math.round(c[1] - R)}, x1: ${Math.round(c[0] + R)}, y1: ${Math.round(c[1] + R)} },`);
  L.push('};');
  L.push('');
  L.push('/** Main roads as SVG paths: [motorway and trunk, primary, secondary, tertiary]. */');
  L.push('export const AREA_ROADS: string[] = [');
  for (const list of roads) L.push(`  ${JSON.stringify(list.map(linePath).join(''))},`);
  L.push('];');
  L.push('');
  L.push('/** One label per named main road, on its longest straight stretch. rank: 0 trunk … 3 tertiary. */');
  L.push('export const AREA_ROAD_NAMES: { name: string; x: number; y: number; angle: number; rank: number }[] = [');
  for (const r of roadNames) L.push(`  { name: ${JSON.stringify(r.name)}, x: ${r.x}, y: ${r.y}, angle: ${r.angle}, rank: ${r.rank} },`);
  L.push('];');
  L.push('');
  L.push('/** Where differently named main roads meet: [x0, y0, x1, y1, …]. */');
  L.push(`export const AREA_JUNCTIONS: number[] = [${junctions.flat().join(',')}];`);
  L.push('');
  L.push("export type AreaPlaceKind = 'area' | 'bus' | 'market' | 'hospital' | 'shop' | 'bank' | 'lodge';");
  L.push('');
  L.push('/** Named places off campus, as OpenStreetMap names them. `area` is a neighbourhood name. */');
  L.push('export const AREA_PLACES: { kind: AreaPlaceKind; name: string; x: number; y: number }[] = [');
  for (const p of places) L.push(`  { kind: '${p.kind}', name: ${JSON.stringify(p.name)}, x: ${p.x}, y: ${p.y} },`);
  L.push('];');
  L.push('');
  const counts = places.reduce((m, p) => ({ ...m, [p.kind]: (m[p.kind] ?? 0) + 1 }), {});
  report.push(`Neighbourhood: ${roads.map((l, i) => `${l.length} ${['trunk', 'primary', 'secondary', 'tertiary'][i]}`).join(', ')} road pieces; ${roadNames.length} road names; ${junctions.length} junctions; places: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}.`);
  return { module: L.join('\n'), report };
}

/** Turns clipped road pieces into junctions and stretches between them. */
function makeGraph(pieces) {
  const uses = new Map();
  for (const p of pieces) {
    p.pts.forEach((pt, i) => {
      const key = pt[2];
      uses.set(key, (uses.get(key) ?? 0) + (i === 0 || i === p.pts.length - 1 ? 2 : 1));
    });
  }
  const nodes = []; // [x, y]
  const index = new Map();
  const nodeFor = (pt) => {
    let i = index.get(pt[2]);
    if (i === undefined) {
      i = nodes.length;
      nodes.push([pt[0], pt[1]]);
      index.set(pt[2], i);
    }
    return i;
  };
  const edges = []; // { a, b, kind, pts: [[x, y]] } — pts includes both ends
  for (const p of pieces) {
    let start = 0;
    for (let i = 1; i < p.pts.length; i++) {
      if (i === p.pts.length - 1 || uses.get(p.pts[i][2]) >= 2) {
        const seg = p.pts.slice(start, i + 1).map((q) => [q[0], q[1]]);
        const a = nodeFor(p.pts[start]);
        const b = nodeFor(p.pts[i]);
        if (a !== b || seg.length > 2) edges.push({ a, b, kind: p.kind, pts: seg, way: p.way, ground: p.ground });
        start = i;
      }
    }
  }
  return new Graph(nodes, edges, index);
}

class Graph {
  /** `keys` maps OSM node ids (and boundary crossings) to junction numbers. */
  constructor(nodes, edges, keys) {
    this.nodes = nodes;
    this.edges = edges;
    this.keys = keys;
  }

  /**
   * Paths drawn across each other without a shared node aren't joined in OSM, though people walk
   * straight across. Where two ground-level stretches cross, add a junction. Returns how many.
   */
  splitCrossings() {
    const hits = this.edges.map(() => []);
    let count = 0;
    for (let i = 0; i < this.edges.length; i++) {
      const e = this.edges[i];
      if (!e.ground) continue;
      for (let j = i + 1; j < this.edges.length; j++) {
        const f = this.edges[j];
        if (!f.ground) continue;
        for (let s = 1; s < e.pts.length; s++) {
          for (let r = 1; r < f.pts.length; r++) {
            const t = crossing(e.pts[s - 1], e.pts[s], f.pts[r - 1], f.pts[r]);
            if (t === null) continue;
            const u = crossing(f.pts[r - 1], f.pts[r], e.pts[s - 1], e.pts[s]);
            if (u === null) continue;
            const p = [e.pts[s - 1][0] + (e.pts[s][0] - e.pts[s - 1][0]) * t, e.pts[s - 1][1] + (e.pts[s][1] - e.pts[s - 1][1]) * t];
            // Already a junction there (ends meeting) — nothing to add.
            if ([e.pts[s - 1], e.pts[s], f.pts[r - 1], f.pts[r]].some((q) => dist(q, p) < 0.5)) continue;
            const node = this.nodes.length;
            this.nodes.push(p);
            hits[i].push({ seg: s - 1, t, node, p });
            hits[j].push({ seg: r - 1, t: u, node, p });
            count++;
          }
        }
      }
    }
    const edges = [];
    this.edges.forEach((e, i) => {
      const cuts = hits[i].sort((m, n) => m.seg - n.seg || m.t - n.t);
      if (!cuts.length) return edges.push(e);
      let from = e.a;
      let pts = [e.pts[0]];
      let seg = 0;
      for (const c of cuts) {
        for (; seg < c.seg; seg++) pts.push(e.pts[seg + 1]);
        pts.push(c.p);
        edges.push({ ...e, a: from, b: c.node, pts });
        from = c.node;
        pts = [c.p];
      }
      for (; seg < e.pts.length - 1; seg++) pts.push(e.pts[seg + 1]);
      edges.push({ ...e, a: from, b: e.b, pts });
    });
    this.edges = edges;
    this.comp = undefined;
    return count;
  }

  /** Drops everything outside the biggest connected bit; returns the stretches it dropped. */
  keepMain() {
    const main = this.mainComponent();
    const comp = this.comp;
    const keep = this.edges.filter((e) => comp[e.a] === main);
    const cut = this.edges.filter((e) => comp[e.a] !== main);
    const renumber = new Map();
    const nodes = [];
    this.nodes.forEach((p, i) => {
      if (comp[i] !== main) return;
      renumber.set(i, nodes.length);
      nodes.push(p);
    });
    this.nodes = nodes;
    this.edges = keep.map((e) => ({ ...e, a: renumber.get(e.a), b: renumber.get(e.b) }));
    const keys = new Map();
    for (const [k, i] of this.keys) if (renumber.has(i)) keys.set(k, renumber.get(i));
    this.keys = keys;
    this.comp = undefined;
    return cut;
  }

  degree() {
    const d = new Array(this.nodes.length).fill(0);
    for (const e of this.edges) {
      d[e.a]++;
      d[e.b]++;
    }
    return d;
  }

  components() {
    const parent = this.nodes.map((_, i) => i);
    const find = (i) => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    for (const e of this.edges) parent[find(e.a)] = find(e.b);
    return this.nodes.map((_, i) => find(i));
  }

  /** The id of the biggest connected bit, by total length. */
  mainComponent() {
    const comp = this.components();
    const len = new Map();
    for (const e of this.edges) len.set(comp[e.a], (len.get(comp[e.a]) ?? 0) + lineLength(e.pts));
    let best = null;
    for (const [c, l] of len) if (best === null || l > len.get(best)) best = c;
    this.comp = comp;
    return best;
  }

  /** Nearest point on any stretch (optionally only within one component). */
  nearest(p, component, skip) {
    let best = null;
    const comp = component === undefined ? null : (this.comp ?? this.components());
    for (const [ei, e] of this.edges.entries()) {
      if (comp && comp[e.a] !== component) continue;
      if (skip && skip(e)) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const r = project(p, e.pts[i - 1], e.pts[i]);
        if (!best || r.d < best.d) best = { d: r.d, q: r.q, edge: ei, seg: i - 1, t: r.t };
      }
    }
    return best;
  }

  /** Splits a stretch at a point on it and returns the new junction. */
  split(hit) {
    const e = this.edges[hit.edge];
    if (hit.seg === 0 && hit.t < 1e-6) return e.a;
    if (hit.seg === e.pts.length - 2 && hit.t > 1 - 1e-6) return e.b;
    const n = this.nodes.length;
    this.nodes.push([hit.q[0], hit.q[1]]);
    const first = e.pts.slice(0, hit.seg + 1).concat([hit.q]);
    const second = [hit.q].concat(e.pts.slice(hit.seg + 1));
    this.edges[hit.edge] = { ...e, b: n, pts: first };
    this.edges.push({ ...e, a: n, pts: second });
    this.comp = undefined;
    return n;
  }
}

const lineLength = (pts) => pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0);

/** Bridges the small gaps in the drawing: paths that stop just short of another, and islands near the network. */
function joinGaps(graph, blocked) {
  let deadEnds = 0;
  let components = 0;
  const degree = graph.degree();
  const ends = degree.map((d, i) => (d === 1 ? i : -1)).filter((i) => i >= 0);
  for (const v of ends) {
    const p = graph.nodes[v];
    const hit = graph.nearest(p, undefined, (e) => e.a === v || e.b === v);
    if (!hit || hit.d > JOIN_DEAD_END || hit.d < 0.3 || blocked(p, hit.q)) continue;
    const n = graph.split(hit);
    graph.edges.push({ a: v, b: n, kind: LINK, pts: [p, hit.q] });
    deadEnds++;
  }
  // Islands: join each to the main network if it's close, nearest first.
  for (let guard = 0; guard < 200; guard++) {
    const main = graph.mainComponent();
    const comp = graph.comp;
    let best = null;
    for (let v = 0; v < graph.nodes.length; v++) {
      if (comp[v] === main) continue;
      const hit = graph.nearest(graph.nodes[v], main);
      if (hit && (!best || hit.d < best.hit.d)) best = { v, hit };
    }
    if (!best || best.hit.d > JOIN_COMPONENT || blocked(graph.nodes[best.v], best.hit.q)) break;
    const n = graph.split(best.hit);
    graph.edges.push({ a: best.v, b: n, kind: LINK, pts: [graph.nodes[best.v], best.hit.q] });
    components++;
  }
  const main = graph.mainComponent();
  const comp = graph.comp;
  const left = new Map();
  for (const e of graph.edges) {
    if (comp[e.a] === main) continue;
    const c = left.get(comp[e.a]) ?? { size: 0, at: e.pts[0] };
    c.size++;
    left.set(comp[e.a], c);
  }
  return { deadEnds, components, left: [...left.values()] };
}

// ── Output ───────────────────────────────────────────────────────────────────

function writeModule({ W, H, lat0, lon0, mLat, mLon, newest, outline, buildings, areas, graph, outsideRoads, roadNames, gates }) {
  const L = [];
  L.push('// Generated by scripts/build-campus-map.mjs from OpenStreetMap — do not edit by hand.');
  L.push('// Rebuild with `node scripts/build-campus-map.mjs --fetch`. Curated names and places live in data/campus.ts.');
  L.push('// Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL 1.0):');
  L.push('// https://www.openstreetmap.org/copyright');
  L.push('');
  L.push('/**');
  L.push(' * Map space: metres east (x) and south (y) of the top-left corner, which sits a little outside the');
  L.push(' * campus boundary. `origin` and `metresPerDegree` convert to and from latitude/longitude.');
  L.push(' */');
  L.push('export const GEO = {');
  L.push(`  relation: ${RELATION},`);
  L.push(`  dataAsOf: ${JSON.stringify(newest)},`);
  L.push(`  width: ${W},`);
  L.push(`  height: ${H},`);
  L.push(`  origin: { lat: ${lat0}, lon: ${lon0} },`);
  L.push(`  metresPerDegree: { lat: ${mLat.toFixed(2)}, lon: ${mLon.toFixed(2)} },`);
  L.push('};');
  L.push('');
  L.push('/** The university boundary (OSM relation 10559059) as an SVG path. */');
  L.push(`export const OUTLINE = ${JSON.stringify(outline.map(ringPath).join(''))};`);
  L.push('');
  L.push('export type GeoBuildingKind = \'academic\' | \'library\' | \'residential\' | \'worship\' | \'sports\';');
  L.push('');
  L.push('export type GeoBuilding = {');
  L.push('  /** OpenStreetMap id: `w…` for a way, `r…` for a multipolygon relation. */');
  L.push('  id: string;');
  L.push('  /** Footprint as an SVG path (holes included; draw with fillRule="evenodd"). */');
  L.push('  d: string;');
  L.push('  /** A point well inside the footprint, for its label. */');
  L.push('  x: number;');
  L.push('  y: number;');
  L.push('  /** Footprint area in m². */');
  L.push('  area: number;');
  L.push('  /** Ways in: [x, y, then where that door joins the paths]. The nearest path first, then one on each other side within reach. */');
  L.push('  doors?: [number, number, number, number][];');
  L.push('  /** The name in OpenStreetMap, if it has one. */');
  L.push('  name?: string;');
  L.push('  kind?: GeoBuildingKind;');
  L.push('  /** OSM `building` value when it says more than "yes" (university, dormitory…). */');
  L.push('  type?: string;');
  L.push('  /** The smallest rectangle around the footprint, for the simple drawn map. */');
  L.push('  block?: string;');
  L.push('  /** Floors (`building:levels`) and height in metres, only where OSM has them. */');
  L.push('  levels?: number;');
  L.push('  height?: number;');
  L.push('  /** Outside the university boundary (drawn faded, never routed to). */');
  L.push('  off?: true;');
  L.push('};');
  L.push('');
  L.push('export const BUILDINGS: GeoBuilding[] = [');
  for (const b of buildings) {
    const parts = [`id: ${JSON.stringify(b.id)}`, `d: ${JSON.stringify(b.rings.map(ringPath).join(''))}`, `x: ${b.x}`, `y: ${b.y}`, `area: ${b.area}`];
    if (b.doors) parts.push(`doors: [${b.doors.map((d) => `[${d.join(', ')}]`).join(', ')}]`);
    if (b.name) parts.push(`name: ${JSON.stringify(b.name)}`);
    if (b.kind) parts.push(`kind: '${b.kind}'`);
    if (b.type) parts.push(`type: '${b.type}'`);
    if (b.block && b.block.length >= 3) parts.push(`block: ${JSON.stringify(ringPath(b.block))}`);
    if (b.levels) parts.push(`levels: ${b.levels}`);
    if (b.height) parts.push(`height: ${b.height}`);
    if (b.off) parts.push('off: true');
    L.push(`  { ${parts.join(', ')} },`);
  }
  L.push('];');
  L.push('');
  L.push('export type GeoArea = {');
  L.push('  /** OpenStreetMap id, as for buildings. */');
  L.push('  id: string;');
  L.push('  kind: \'green\' | \'water\' | \'pitch\' | \'parking\' | \'wetland\';');
  L.push('  d: string;');
  L.push('  x: number;');
  L.push('  y: number;');
  L.push('  doors?: [number, number, number, number][];');
  L.push('  name?: string;');
  L.push('  sport?: string;');
  L.push('  off?: true;');
  L.push('};');
  L.push('');
  L.push('export const AREAS: GeoArea[] = [');
  for (const a of areas) {
    const parts = [`id: ${JSON.stringify(a.id)}`, `kind: '${a.kind}'`, `d: ${JSON.stringify(a.rings.map(ringPath).join(''))}`, `x: ${a.x}`, `y: ${a.y}`];
    if (a.doors) parts.push(`doors: [${a.doors.map((d) => `[${d.join(', ')}]`).join(', ')}]`);
    if (a.name) parts.push(`name: ${JSON.stringify(a.name)}`);
    if (a.sport) parts.push(`sport: ${JSON.stringify(a.sport)}`);
    if (a.off) parts.push('off: true');
    L.push(`  { ${parts.join(', ')} },`);
  }
  L.push('];');
  L.push('');
  // Graph: round junctions first so stretch ends match them exactly.
  const nodes = graph.nodes.map((p) => [Math.round(p[0]), Math.round(p[1])]);
  L.push('/** Kinds of walkable stretch. `link` bridges a small gap in the map data. */');
  L.push('export const WALK_KINDS = [\'road\', \'street\', \'path\', \'covered\', \'link\'] as const;');
  L.push('');
  L.push('/** Junctions of the walking network inside the boundary, flat: [x0, y0, x1, y1, …]. */');
  L.push(`export const WALK_NODES: number[] = [${nodes.flat().join(',')}];`);
  L.push('');
  L.push('/** Stretches between junctions: [from, to, kind, …shape points between them as x, y]. */');
  L.push('export const WALK_EDGES: number[][] = [');
  const edgeLines = [];
  for (const e of graph.edges) {
    const shape = roundLine(simplifyLine(e.pts, SIMPLIFY_ROAD)).slice(1, -1);
    const inner = shape.filter((p) => !(p[0] === nodes[e.a][0] && p[1] === nodes[e.a][1]) && !(p[0] === nodes[e.b][0] && p[1] === nodes[e.b][1]));
    if (e.a === e.b && !inner.length) continue;
    edgeLines.push(`[${[e.a, e.b, e.kind, ...inner.flat()].join(',')}]`);
  }
  for (let i = 0; i < edgeLines.length; i += 8) L.push(`  ${edgeLines.slice(i, i + 8).join(', ')},`);
  L.push('];');
  L.push('');
  L.push('/** Roads and paths outside the boundary, drawn for context only: [road, street, path, covered]. */');
  L.push('export const OUTSIDE_ROADS: string[] = [');
  for (const list of outsideRoads) L.push(`  ${JSON.stringify(list.map((l) => roundLine(simplifyLine(l, SIMPLIFY_ROAD))).filter((l) => l.length > 1).map(linePath).join(''))},`);
  L.push('];');
  L.push('');
  L.push('/** Named roads: one label each, along its longest straight stretch. */');
  L.push('export const ROAD_NAMES: { name: string; x: number; y: number; angle: number }[] = [');
  for (const r of roadNames) L.push(`  { name: ${JSON.stringify(r.name)}, x: ${r.x}, y: ${r.y}, angle: ${r.angle} },`);
  L.push('];');
  L.push('');
  L.push('/** Where roads and paths cross the boundary — the ways in. Which is which is for data/campus.ts to say. */');
  L.push('export const GATES: { id: string; x: number; y: number; kind: (typeof WALK_KINDS)[number]; road?: string }[] = [');
  for (const g of gates) L.push(`  { id: ${JSON.stringify(g.id)}, x: ${Math.round(g.x)}, y: ${Math.round(g.y)}, kind: '${['road', 'street', 'path', 'covered'][g.kind]}'${g.name ? `, road: ${JSON.stringify(g.name)}` : ''} },`);
  L.push('];');
  L.push('');
  return L.join('\n');
}

function writePreview({ W, H, outline, buildings, areas, graph, outsideRoads, gates }) {
  const S = [];
  const comp = graph.comp ?? graph.components();
  const main = graph.mainComponent();
  S.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="sans-serif">`);
  S.push(`<rect width="${W}" height="${H}" fill="#e9e4dc"/>`);
  S.push(`<path d="${outline.map(ringPath).join('')}" fill="#f6efe3" stroke="#c9b9a2" stroke-width="2"/>`);
  const fills = { green: '#cfe6c0', water: '#b9d7ef', pitch: '#a9d99a', parking: '#ddd', wetland: '#d6e3d0' };
  for (const a of areas) S.push(`<path d="${a.rings.map(ringPath).join('')}" fill="${fills[a.kind]}" fill-rule="evenodd"/>`);
  const widths = [9, 6, 3, 3];
  outsideRoads.forEach((list, k) => {
    for (const l of list) S.push(`<path d="${linePath(roundLine(l))}" fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="${widths[k]}"/>`);
  });
  for (const e of graph.edges) {
    const colour = comp[e.a] !== main ? '#e33' : e.kind === LINK ? '#f0a' : e.kind === 3 ? '#fb0' : '#fff';
    S.push(`<path d="${linePath(roundLine(e.pts))}" fill="none" stroke="${colour}" stroke-width="${e.kind === LINK ? 2 : widths[e.kind]}" stroke-linecap="round"/>`);
  }
  for (const b of buildings) {
    S.push(`<path d="${b.rings.map(ringPath).join('')}" fill="${b.off ? '#d8d2c8' : b.name ? '#d9a77c' : '#d4c4ad'}" stroke="#a8977f" stroke-width="0.6" fill-rule="evenodd"/>`);
    for (const d of b.doors ?? []) S.push(`<circle cx="${d[0]}" cy="${d[1]}" r="1.6" fill="#36c"/><line x1="${d[0]}" y1="${d[1]}" x2="${d[2]}" y2="${d[3]}" stroke="#36c" stroke-width="0.8" stroke-dasharray="2 2"/>`);
  }
  for (const b of buildings) if (!b.off && b.area >= 150) S.push(`<text x="${b.x}" y="${b.y}" font-size="${b.name ? 9 : 6}" text-anchor="middle" fill="#333">${b.name ? escapeXml(b.name) : b.id}</text>`);
  for (const g of gates) S.push(`<circle cx="${g.x}" cy="${g.y}" r="6" fill="none" stroke="#c00" stroke-width="2"/><text x="${g.x + 8}" y="${g.y - 6}" font-size="9" fill="#c00">${g.id}</text>`);
  S.push('</svg>');
  return S.join('\n');
}

const escapeXml = (s) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]);

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
