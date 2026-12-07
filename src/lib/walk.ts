import { placeById, type Point } from '../data/campus';
import { WALK_EDGES, WALK_NODES } from '../data/campus-geo';

/**
 * Walking routes on the campus paths: OpenStreetMap's roads and footpaths inside the RSU boundary,
 * built into data/campus-geo by scripts/build-campus-map.mjs and shipped with the app, so routing
 * works offline. Door → nearest path → shortest way along the network (Dijkstra on a binary heap)
 * → nearest path → door. Every map, drop spot, event and guide page shares this one router.
 * Relative imports only: tested with node (lib/map/map.test.ts).
 */

export type Walk = {
  /** Door to door, in map metres. */
  points: Point[];
  metres: number;
  minutes: number;
};

/** An unhurried campus pace, about 4.5 km/h. */
const METRES_PER_MINUTE = 75;

export const walkMinutes = (metres: number) => Math.max(1, Math.round(metres / METRES_PER_MINUTE));

/** "8 min walk · 600 m" */
export function walkLabel(walk: Walk) {
  const distance = walk.metres < 950 ? `${Math.max(10, Math.round(walk.metres / 10) * 10)} m` : `${(walk.metres / 1000).toFixed(1)} km`;
  return `${walk.minutes} min walk · ${distance}`;
}

type Edge = { a: number; b: number; kind: number; pts: Point[]; cum: number[]; len: number };
/** Path segments bucketed by square cell, so snapping a point looks at its neighbourhood only. */
type Grid = { size: number; x0: number; y0: number; cols: number; rows: number; cells: number[][] };
type Network = { nodes: Point[]; edges: Edge[]; adj: number[][]; grid: Grid };

const CELL = 60;

let network: Network | undefined;

/** The graph, parsed on first use (a few hundred junctions). */
export function walkNetwork(): Network {
  if (network) return network;
  const nodes: Point[] = [];
  for (let i = 0; i + 1 < WALK_NODES.length; i += 2) nodes.push({ x: WALK_NODES[i], y: WALK_NODES[i + 1] });
  const edges: Edge[] = WALK_EDGES.map(([a, b, kind, ...shape]) => {
    const pts = [nodes[a]];
    for (let i = 0; i + 1 < shape.length; i += 2) pts.push({ x: shape[i], y: shape[i + 1] });
    pts.push(nodes[b]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    return { a, b, kind, pts, cum, len: cum[cum.length - 1] };
  });
  const adj: number[][] = nodes.map(() => []);
  edges.forEach((e, i) => {
    adj[e.a].push(i);
    if (e.b !== e.a) adj[e.b].push(i);
  });
  network = { nodes, edges, adj, grid: buildGrid(edges) };
  return network;
}

function buildGrid(edges: Edge[]): Grid {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const e of edges)
    for (const p of e.pts) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  if (!Number.isFinite(x0)) return { size: CELL, x0: 0, y0: 0, cols: 1, rows: 1, cells: [[]] };
  const cols = Math.max(1, Math.ceil((x1 - x0) / CELL) + 1);
  const rows = Math.max(1, Math.ceil((y1 - y0) / CELL) + 1);
  const cells: number[][] = Array.from({ length: cols * rows }, () => []);
  edges.forEach((e, ei) => {
    for (let i = 1; i < e.pts.length; i++) {
      const a = e.pts[i - 1];
      const b = e.pts[i];
      const c0 = Math.floor((Math.min(a.x, b.x) - x0) / CELL);
      const c1 = Math.floor((Math.max(a.x, b.x) - x0) / CELL);
      const r0 = Math.floor((Math.min(a.y, b.y) - y0) / CELL);
      const r1 = Math.floor((Math.max(a.y, b.y) - y0) / CELL);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells[r * cols + c].push(ei, i);
    }
  });
  return { size: CELL, x0, y0, cols, rows, cells };
}

type Snap = { edge: number; q: Point; d: number; along: number };

/** The nearest point on any path: grid cells in growing rings until nothing nearer can be left. */
function snap(p: Point): Snap | undefined {
  const { edges, grid } = walkNetwork();
  const { size, x0, y0, cols, rows, cells } = grid;
  const col = Math.min(cols - 1, Math.max(0, Math.floor((p.x - x0) / size)));
  const row = Math.min(rows - 1, Math.max(0, Math.floor((p.y - y0) / size)));
  // How far outside the grid the point is. Anything in a cell `ring + 1` cells from the starting cell
  // is at least hypot(outside, ring × size) away (the grid is a box, so its projection holds).
  const outside = Math.hypot(Math.max(0, x0 - p.x, p.x - (x0 + cols * size)), Math.max(0, y0 - p.y, p.y - (y0 + rows * size)));
  let best: Snap | undefined;
  const look = (ei: number, i: number) => {
    const e = edges[ei];
    const a = e.pts[i - 1];
    const b = e.pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (!best || d < best.d) best = { edge: ei, q, d, along: e.cum[i - 1] + (e.cum[i] - e.cum[i - 1]) * t };
  };
  const maxRing = Math.max(cols, rows);
  for (let ring = 0; ring <= maxRing; ring++) {
    for (let r = row - ring; r <= row + ring; r++) {
      if (r < 0 || r >= rows) continue;
      for (let c = col - ring; c <= col + ring; c++) {
        if (c < 0 || c >= cols) continue;
        if (Math.max(Math.abs(r - row), Math.abs(c - col)) !== ring) continue;
        const list = cells[r * cols + c];
        for (let k = 0; k < list.length; k += 2) look(list[k], list[k + 1]);
      }
    }
    if (best && best.d <= Math.hypot(outside, ring * size)) break;
  }
  return best;
}

/** Where the nearest path is, and how far: for "you're off the paths" checks. */
export function nearestPath(p: Point): { point: Point; metres: number } | undefined {
  const s = snap(p);
  return s && { point: s.q, metres: s.d };
}

/** The point `s` metres along a stretch. */
function pointAt(e: Edge, s: number): Point {
  for (let i = 1; i < e.pts.length; i++) {
    if (s <= e.cum[i] || i === e.pts.length - 1) {
      const span = e.cum[i] - e.cum[i - 1];
      const f = span ? Math.max(0, Math.min(1, (s - e.cum[i - 1]) / span)) : 0;
      return { x: e.pts[i - 1].x + (e.pts[i].x - e.pts[i - 1].x) * f, y: e.pts[i - 1].y + (e.pts[i].y - e.pts[i - 1].y) * f };
    }
  }
  return e.pts[0];
}

/** The part of a stretch between two distances along it, in the direction of travel. */
function piece(e: Edge, s0: number, s1: number): Point[] {
  const out = [pointAt(e, s0)];
  if (s0 <= s1) {
    for (let i = 1; i < e.pts.length - 1; i++) if (e.cum[i] > s0 && e.cum[i] < s1) out.push(e.pts[i]);
  } else {
    for (let i = e.pts.length - 2; i >= 1; i--) if (e.cum[i] < s0 && e.cum[i] > s1) out.push(e.pts[i]);
  }
  out.push(pointAt(e, s1));
  return out;
}

type End = Snap & { door: Point };

/** A spot to walk from or to; a building door also says which path it joins. */
type Spot = Point & { path?: Point };

/** Where a spot meets the network: through its door's chosen path, or else the nearest one. */
function endFor(spot: Spot): End[] {
  const s = snap(spot.path ?? spot);
  if (!s) return [];
  const across = spot.path ? Math.hypot(spot.x - spot.path.x, spot.y - spot.path.y) : 0;
  return [{ ...s, d: s.d + across, door: { x: spot.x, y: spot.y } }];
}

/** A min-heap of (cost, junction); stale entries are skipped when popped. */
class Queue {
  private costs: number[] = [];
  private nodes: number[] = [];
  get size() {
    return this.costs.length;
  }
  push(cost: number, node: number) {
    const { costs, nodes } = this;
    let i = costs.length;
    costs.push(cost);
    nodes.push(node);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (costs[parent] <= cost) break;
      costs[i] = costs[parent];
      nodes[i] = nodes[parent];
      i = parent;
    }
    costs[i] = cost;
    nodes[i] = node;
  }
  pop(): [number, number] {
    const { costs, nodes } = this;
    const top: [number, number] = [costs[0], nodes[0]];
    const lastCost = costs.pop()!;
    const lastNode = nodes.pop()!;
    const n = costs.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && costs[r] < costs[l] ? r : l;
        if (costs[c] >= lastCost) break;
        costs[i] = costs[c];
        nodes[i] = nodes[c];
        i = c;
      }
      costs[i] = lastCost;
      nodes[i] = lastNode;
    }
    return top;
  }
}

/**
 * Shortest walk between two places on the map. Each end may have several doors; each joins the
 * paths in a straight line, and the route uses whichever pair of doors makes the shortest walk.
 * Either end may also be any point (your location): it joins the nearest path.
 */
export function walkBetween(fromDoors: Spot | Spot[], toDoors: Spot | Spot[]): Walk {
  const fromList = Array.isArray(fromDoors) ? fromDoors : [fromDoors];
  const toList = Array.isArray(toDoors) ? toDoors : [toDoors];
  const straight = (): Walk => {
    const a = fromList[0];
    const b = toList[0];
    const metres = Math.hypot(b.x - a.x, b.y - a.y) * 1.3;
    return { points: [a, b], metres, minutes: walkMinutes(metres) };
  };
  const { nodes, edges, adj } = walkNetwork();
  const starts = fromList.flatMap(endFor);
  const ends = toList.flatMap(endFor);
  if (!starts.length || !ends.length) return straight();

  // Dijkstra from every start door at once.
  const n = nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prevNode = new Int32Array(n).fill(-1);
  const prevEdge = new Int32Array(n).fill(-1);
  const viaStart = new Int32Array(n).fill(-1); // which start door a first junction was reached from
  const done = new Uint8Array(n);
  const queue = new Queue();
  starts.forEach((s, i) => {
    const e = edges[s.edge];
    for (const [node, cost] of [
      [e.a, s.d + s.along],
      [e.b, s.d + e.len - s.along],
    ]) {
      if (cost < dist[node]) {
        dist[node] = cost;
        viaStart[node] = i;
        queue.push(cost, node);
      }
    }
  });
  // Best so far: { cost, the junction it leaves for the last stretch (-1: one stretch only), which doors }.
  let best = { cost: Infinity, last: -1, s: 0, t: 0 };
  starts.forEach((s, si) =>
    ends.forEach((t, ti) => {
      const cost = s.edge === t.edge ? s.d + Math.abs(s.along - t.along) + t.d : Infinity;
      if (cost < best.cost) best = { cost, last: -1, s: si, t: ti };
    }),
  );
  while (queue.size) {
    const [du, u] = queue.pop();
    if (done[u] || du > dist[u]) continue;
    if (du >= best.cost) break;
    done[u] = 1;
    ends.forEach((t, ti) => {
      const e = edges[t.edge];
      if (u === e.a && du + t.along + t.d < best.cost) best = { cost: du + t.along + t.d, last: u, s: -1, t: ti };
      if (u === e.b && du + e.len - t.along + t.d < best.cost) best = { cost: du + e.len - t.along + t.d, last: u, s: -1, t: ti };
    });
    for (const ei of adj[u]) {
      const e = edges[ei];
      const v = e.a === u ? e.b : e.a;
      if (!done[v] && du + e.len < dist[v]) {
        dist[v] = du + e.len;
        prevNode[v] = u;
        prevEdge[v] = ei;
        viaStart[v] = -1;
        queue.push(dist[v], v);
      }
    }
  }
  if (!Number.isFinite(best.cost)) return straight();

  const t = ends[best.t];
  const e2 = edges[t.edge];
  let pts: Point[];
  if (best.last < 0) {
    const s = starts[best.s];
    pts = [s.door, s.q, ...piece(edges[s.edge], s.along, t.along)];
  } else {
    const chain: number[] = [];
    for (let u = best.last; u >= 0; u = prevNode[u]) chain.unshift(u);
    const first = chain[0];
    const s = starts[viaStart[first]];
    const e1 = edges[s.edge];
    // Out along the start's stretch to the first junction (towards a or b, whichever was cheaper).
    const toA = first === e1.a && (e1.a !== e1.b || s.along <= e1.len - s.along);
    pts = [s.door, s.q, ...piece(e1, s.along, toA ? 0 : e1.len)];
    for (let i = 1; i < chain.length; i++) {
      const e = edges[prevEdge[chain[i]]];
      pts.push(...(e.a === chain[i - 1] ? e.pts : [...e.pts].reverse()));
    }
    const fromA = best.last === e2.a && (e2.a !== e2.b || t.along <= e2.len - t.along);
    pts.push(...piece(e2, fromA ? 0 : e2.len, t.along));
  }
  pts.push(t.q, t.door);

  const points = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.5);
  return { points, metres: best.cost, minutes: walkMinutes(best.cost) };
}

const cache = new Map<string, Walk>();

/** Walking route between two places (door to door), remembered once worked out. */
export function walkRoute(fromId: string, toId: string): Walk {
  const key = `${fromId}>${toId}`;
  let walk = cache.get(key);
  if (!walk) {
    const a = placeById(fromId);
    const b = placeById(toId);
    walk = a.id === b.id ? { points: [a.door], metres: 0, minutes: 0 } : walkBetween(a.doors, b.doors);
    cache.set(key, walk);
  }
  return walk;
}

/** Total length of a route's line, for moving a marker along it. */
export function routeLengths(points: Point[]) {
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  return { lens, total: lens.reduce((a, b) => a + b, 0) };
}
