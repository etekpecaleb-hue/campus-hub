/**
 * The campus drawn over the basemap, as GeoJSON: the boundary, every OSM building coloured by zone,
 * green areas and pitches, the footpath network the router walks, and the names to print. All of it
 * comes from the OpenStreetMap campus data shipped with the app (data/campus-geo, data/campus), so the
 * GL maps show exactly the campus the drawn map and the router know. Relative imports only (tested).
 */
import type { Feature, FeatureCollection, Geometry, LineString, MultiPolygon, Point as GeoPoint } from 'geojson';

import { placeAt, places, type Place, type PlaceKind, type Point } from '../../data/campus';
import { AREAS, BUILDINGS, GEO, OUTLINE, WALK_KINDS, type GeoArea, type GeoBuilding } from '../../data/campus-geo';
import { walkNetwork, type Walk } from '../walk';
import { fromLngLat, parsePath, pointInRing, ringsToPolygons, toLngLat, type LngLat, type LngLatBounds } from './geo';

export type Zone = 'academic' | 'hostel' | 'office' | 'food' | 'plain';
export type WalkKind = (typeof WALK_KINDS)[number];

const ZONE_OF: Partial<Record<PlaceKind, Zone>> = { academic: 'academic', hostel: 'hostel', office: 'office', food: 'food' };

let zonedPlaces: Place[] | undefined;

/**
 * A building's zone: its curated place's kind, OSM's "university" buildings, or else the zone of the
 * nearest curated place within 70 m. Off-campus buildings stay plain.
 */
export function zoneOf(b: GeoBuilding): Zone {
  if (b.off) return 'plain';
  const own = placeAt(b.id);
  const zone = (own && ZONE_OF[own.kind]) || (b.kind === 'academic' ? 'academic' : 'plain');
  if (zone !== 'plain') return zone;
  let nearest = 70;
  let found: Zone = 'plain';
  for (const p of (zonedPlaces ??= places.filter((q) => ZONE_OF[q.kind]))) {
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    if (d < nearest) {
      nearest = d;
      found = ZONE_OF[p.kind] ?? 'plain';
    }
  }
  return found;
}

export type BuildingName = { key: string; name: string; x: number; y: number; area: number };

let buildingNames: BuildingName[] | undefined;

/**
 * OSM names for buildings that no curated place covers, biggest first — one label per name and
 * neighbourhood (EDC is ten buildings in a ring; it gets one label).
 */
export function namedBuildings(): BuildingName[] {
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

// ── GeoJSON ──────────────────────────────────────────────────────────────────

type Collection<G extends Geometry, P> = FeatureCollection<G, P>;

const collection = <G extends Geometry, P>(features: Feature<G, P>[]): Collection<G, P> => ({ type: 'FeatureCollection', features });

const multi = (polygons: LngLat[][][]): MultiPolygon => ({ type: 'MultiPolygon', coordinates: polygons });

const shape = (d: string) => multi(ringsToPolygons(parsePath(d).map((s) => s.points)));

const point = (p: Point): GeoPoint => ({ type: 'Point', coordinates: toLngLat(p) });

export const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Which of the curated places to label first when space is short (lower goes first). */
const PLACE_RANK: Partial<Record<PlaceKind, number>> = { hostel: 0, food: 0, academic: 1, landmark: 2, gate: 2 };

export type CampusOverlay = {
  /** The campus inside its boundary. */
  land: Collection<MultiPolygon, Record<string, never>>;
  /** Everything around the campus (to fade it back), out past the edge of the tiles. */
  mask: Collection<MultiPolygon, Record<string, never>>;
  areas: Collection<MultiPolygon, { kind: GeoArea['kind'] }>;
  buildings: Collection<MultiPolygon, { id: string; zone: Zone; known: boolean }>;
  paths: Collection<LineString, { kind: WalkKind }>;
  /** OSM building names no curated place covers; `rank` 0 is the biggest building. */
  buildingLabels: Collection<GeoPoint, { name: string; rank: number }>;
  /** The curated places, labelled under their pins. */
  placeLabels: Collection<GeoPoint, { id: string; name: string; rank: number }>;
};

let overlay: CampusOverlay | undefined;

/** The campus layers, built once (a few hundred features). */
export function campusOverlay(around: LngLatBounds): CampusOverlay {
  if (overlay) return overlay;
  const outline = parsePath(OUTLINE).map((s) => s.points);
  // The mask: a box well past the tiles, with the campus cut out of it.
  const [w, s, e, n] = around;
  const nw = fromLngLat([w - 0.05, n + 0.05]);
  const se = fromLngLat([e + 0.05, s - 0.05]);
  const box: Point[] = [nw, { x: se.x, y: nw.y }, se, { x: nw.x, y: se.y }];

  const { edges } = walkNetwork();
  overlay = {
    land: collection([{ type: 'Feature', geometry: multi(ringsToPolygons(outline)), properties: {} }]),
    mask: collection([{ type: 'Feature', geometry: multi(ringsToPolygons([box, ...outline])), properties: {} }]),
    areas: collection(AREAS.map((a) => ({ type: 'Feature' as const, geometry: shape(a.d), properties: { kind: a.kind } }))),
    buildings: collection(
      BUILDINGS.map((b) => ({
        type: 'Feature' as const,
        geometry: shape(b.d),
        properties: { id: b.id, zone: zoneOf(b), known: !b.off && (!!b.name || !!placeAt(b.id)) },
      })),
    ),
    paths: collection(edges.map((ed) => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: ed.pts.map(toLngLat) }, properties: { kind: WALK_KINDS[ed.kind] } }))),
    buildingLabels: collection(namedBuildings().map((b, i) => ({ type: 'Feature' as const, geometry: point(b), properties: { name: b.name, rank: i } }))),
    placeLabels: collection(places.map((p) => ({ type: 'Feature' as const, geometry: point(p), properties: { id: p.id, name: p.name, rank: PLACE_RANK[p.kind] ?? 3 } }))),
  };
  return overlay;
}

/** A walk as a line to draw. */
export function routeData(walk?: Walk): FeatureCollection {
  if (!walk || walk.points.length < 2) return EMPTY;
  return collection([{ type: 'Feature', geometry: { type: 'LineString', coordinates: walk.points.map(toLngLat) }, properties: {} }]);
}

/** The ends of a route: a ring where it starts, a filled dot where it arrives, each with its name if given. */
export function endsData(start?: Point, end?: Point, names: { start?: string; end?: string } = {}): FeatureCollection {
  const features: Feature<GeoPoint, { end: 'start' | 'end'; name?: string }>[] = [];
  if (start) features.push({ type: 'Feature', geometry: point(start), properties: { end: 'start', ...(names.start && { name: names.start }) } });
  if (end) features.push({ type: 'Feature', geometry: point(end), properties: { end: 'end', ...(names.end && { name: names.end }) } });
  return collection(features);
}

const footprints = new Map<string, string>([...BUILDINGS.map((b) => [b.id, b.d] as const), ...AREAS.map((a) => [a.id, a.d] as const)]);

/** The buildings (or grounds) of the places a route joins: where it starts and where it leads. */
export function highlightData(from?: Place, to?: Place): FeatureCollection {
  const features: Feature<MultiPolygon, { role: 'from' | 'to' }>[] = [];
  for (const [place, role] of [
    [from, 'from'],
    [to, 'to'],
  ] as const) {
    const d = place && footprints.get(place.osm);
    if (d) features.push({ type: 'Feature', geometry: shape(d), properties: { role } });
  }
  return collection(features);
}

export type MapHit = { kind: 'place'; place: Place } | { kind: 'building'; id: string; name: string; point: Point };

const rings = new Map<string, Point[][]>();
const ringsOf = (id: string, d: string) => {
  let r = rings.get(id);
  if (!r) rings.set(id, (r = parsePath(d).map((s) => s.points)));
  return r;
};

/** What's under a tap: the smallest building (or else grounds) containing it, if it's a curated place or OSM names it. */
export function hitAt(p: Point): MapHit | undefined {
  const inside = (id: string, d: string) => ringsOf(id, d).filter((r) => pointInRing(p, r)).length % 2 === 1;
  let hit: { id: string; area: number } | undefined;
  for (const b of BUILDINGS) {
    if (b.off || Math.hypot(b.x - p.x, b.y - p.y) > Math.sqrt(b.area) * 1.5 + 40) continue;
    if ((!hit || b.area < hit.area) && inside(b.id, b.d)) hit = { id: b.id, area: b.area };
  }
  if (!hit) for (const a of AREAS) if (placeAt(a.id) && inside(a.id, a.d)) hit = { id: a.id, area: 0 };
  if (!hit) return undefined;
  const place = placeAt(hit.id);
  if (place) return { kind: 'place', place };
  const b = BUILDINGS.find((x) => x.id === hit.id);
  return b?.name ? { kind: 'building', id: b.id, name: b.name, point: { x: b.x, y: b.y } } : undefined;
}

/** Whether a spot is on campus or close enough to it that a campus map makes sense. */
export const nearCampus = (p: Point, margin = 1200) => p.x > -margin && p.y > -margin && p.x < GEO.width + margin && p.y < GEO.height + margin;
