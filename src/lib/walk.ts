import { placeById, type Point } from '@/data/campus';
import { WALK_EDGES, WALK_NODES } from '@/data/campus-geo';

/**
 * Walking routes on the campus paths (OpenStreetMap's roads and footpaths inside the RSU boundary):
 * door → nearest path → shortest way along the network (Dijkstra) → nearest path → door.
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
type Network = { nodes: Point[]; edges: Edge[]; adj: number[][] };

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
  network = { nodes, edges, adj };
  return network;
}

type Snap = { edge: number; q: Point; d: number; along: number };

/** The nearest point on any path. */
function snap(p: Point): Snap | undefined {
  const { edges } = walkNetwork();
  let best: Snap | undefined;
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    for (let i = 1; i < e.pts.length; i++) {
      const a = e.pts[i - 1];
      const b = e.pts[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      const q = { x: a.x + dx * t, y: a.y + dy * t };
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (!best || d < best.d) best = { edge: ei, q, d, along: e.cum[i - 1] + (e.cum[i] - e.cum[i - 1]) * t };
    }
  }
  return best;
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

/** Shortest walk between two points on the map (each joins the nearest path in a straight line). */
export function walkBetween(from: Point, to: Point): Walk {
  const straight = (): Walk => {
    const metres = Math.hypot(to.x - from.x, to.y - from.y) * 1.3;
    return { points: [from, to], metres, minutes: walkMinutes(metres) };
  };
  const { nodes, edges, adj } = walkNetwork();
  const s = snap(from);
  const t = snap(to);
  if (!s || !t) return straight();
  const e1 = edges[s.edge];
  const e2 = edges[t.edge];

  // Dijkstra from the start's stretch; a few hundred junctions, so a plain scan beats a heap.
  const n = nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prevNode = new Int32Array(n).fill(-1);
  const prevEdge = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  dist[e1.a] = Math.min(dist[e1.a], s.along);
  dist[e1.b] = Math.min(dist[e1.b], e1.len - s.along);
  let best = s.edge === t.edge ? Math.abs(s.along - t.along) : Infinity;
  let last = -1; // the junction the route leaves for the destination's stretch (-1: straight along one stretch)
  for (;;) {
    let u = -1;
    let du = Infinity;
    for (let i = 0; i < n; i++) {
      if (!done[i] && dist[i] < du) {
        du = dist[i];
        u = i;
      }
    }
    if (u < 0 || du >= best) break;
    done[u] = 1;
    if (u === e2.a && du + t.along < best) {
      best = du + t.along;
      last = u;
    }
    if (u === e2.b && du + e2.len - t.along < best) {
      best = du + e2.len - t.along;
      last = u;
    }
    for (const ei of adj[u]) {
      const e = edges[ei];
      const v = e.a === u ? e.b : e.a;
      if (du + e.len < dist[v]) {
        dist[v] = du + e.len;
        prevNode[v] = u;
        prevEdge[v] = ei;
      }
    }
  }
  if (!Number.isFinite(best)) return straight();

  const pts: Point[] = [from, s.q];
  if (last < 0) {
    pts.push(...piece(e1, s.along, t.along));
  } else {
    const chain: number[] = [];
    for (let u = last; u >= 0; u = prevNode[u]) chain.unshift(u);
    const first = chain[0];
    // Out along the start's stretch to the first junction (towards a or b, whichever was cheaper).
    const toA = first === e1.a && (e1.a !== e1.b || s.along <= e1.len - s.along);
    pts.push(...piece(e1, s.along, toA ? 0 : e1.len));
    for (let i = 1; i < chain.length; i++) {
      const e = edges[prevEdge[chain[i]]];
      const forward = e.a === chain[i - 1];
      pts.push(...(forward ? e.pts : [...e.pts].reverse()));
    }
    const fromA = last === e2.a && (e2.a !== e2.b || t.along <= e2.len - t.along);
    pts.push(...piece(e2, fromA ? 0 : e2.len, t.along));
  }
  pts.push(t.q, to);

  const points = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.5);
  const metres = s.d + best + t.d;
  return { points, metres, minutes: walkMinutes(metres) };
}

const cache = new Map<string, Walk>();

/** Walking route between two places (door to door), remembered once worked out. */
export function walkRoute(fromId: string, toId: string): Walk {
  const key = `${fromId}>${toId}`;
  let walk = cache.get(key);
  if (!walk) {
    const a = placeById(fromId);
    const b = placeById(toId);
    walk = a.id === b.id ? { points: [a.door], metres: 0, minutes: 0 } : walkBetween(a.door, b.door);
    cache.set(key, walk);
  }
  return walk;
}

/** Total length of a route's line, for moving a marker along it. */
export function routeLengths(points: Point[]) {
  const lens = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  return { lens, total: lens.reduce((a, b) => a + b, 0) };
}
