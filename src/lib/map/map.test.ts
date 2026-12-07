import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

import { dropSpots, placeById, places, toLatLng, type Point } from '../../data/campus';
import { BUILDINGS, GEO } from '../../data/campus-geo';
import { MAP_TILES } from '../../data/map-tiles';
import { nearestPath, walkBetween, walkLabel, walkNetwork, walkRoute } from '../walk';
import { boundsAround, fitCamera, fromLngLat, insideBounds, mercator, parsePath, pointInRing, projectInBounds, ringsToPolygons, signedArea, toLngLat } from './geo';
import { dropPins, eventPins, pointAlong, runnerPin, storePins } from './live';
import { campusOverlay, endsData, highlightData, hitAt, namedBuildings, routeData, zoneOf } from './overlay';
import { chooseRenderer, type RendererEnv } from './renderer';
import { campusSearchItems, editDistance, normalise, searchCampus, type SearchStore } from './search';
import { campusStyle, dynamicLayers, PLACE_LABELS, type MapTheme } from './style';

const near = (a: number, b: number, eps: number, what = '') => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} ≉ ${b} (±${eps})`);

// ── Coordinates ──────────────────────────────────────────────────────────────

test('map metres and longitude/latitude convert both ways, matching data/campus', () => {
  const [lng0, lat0] = toLngLat({ x: 0, y: 0 });
  near(lng0, GEO.origin.lon, 1e-12, 'origin lng');
  near(lat0, GEO.origin.lat, 1e-12, 'origin lat');
  for (const p of places) {
    const [lng, lat] = toLngLat(p);
    const old = toLatLng(p);
    near(lng, old.lng, 1e-12, `${p.id} lng`);
    near(lat, old.lat, 1e-12, `${p.id} lat`);
    const back = fromLngLat([lng, lat]);
    near(back.x, p.x, 1e-6, `${p.id} x`);
    near(back.y, p.y, 1e-6, `${p.id} y`);
  }
  // East is +x, south is +y.
  const east = toLngLat({ x: 100, y: 0 });
  const south = toLngLat({ x: 0, y: 100 });
  assert.ok(east[0] > lng0 && south[1] < lat0);
});

test('the shipped tiles cover the whole campus with room to spare', () => {
  const [w, s, e, n] = MAP_TILES.bounds;
  for (const corner of [
    { x: 0, y: 0 },
    { x: GEO.width, y: GEO.height },
    { x: -1000, y: -1000 },
    { x: GEO.width + 1000, y: GEO.height + 1000 },
  ])
    assert.ok(insideBounds(toLngLat(corner), MAP_TILES.bounds), `corner ${corner.x},${corner.y}`);
  assert.ok(w < e && s < n);
  assert.ok(MAP_TILES.minZoom <= 13 && MAP_TILES.maxZoom >= 15);
});

test('projecting into the visible box puts its corners at the screen corners and keeps straight lines straight', () => {
  const box = boundsAround(places, 50);
  const size = { w: 390, h: 700 };
  const nw = projectInBounds([box[0], box[3]], box, size);
  const se = projectInBounds([box[2], box[1]], box, size);
  near(nw.x, 0, 1e-9);
  near(nw.y, 0, 1e-9);
  near(se.x, size.w, 1e-9);
  near(se.y, size.h, 1e-9);
  const mid = projectInBounds([(box[0] + box[2]) / 2, box[3]], box, size);
  near(mid.x, size.w / 2, 1e-6);
});

test('fitting a box leaves the padding free and centres the box in what is left', () => {
  const box = boundsAround(places, 0);
  const size = { w: 375, h: 812 };
  const padding = { top: 120, right: 16, bottom: 300, left: 16 };
  const cam = fitCamera(box, size, padding);
  // Rebuild the visible box from the camera and project the corners.
  const scale = 512 * 2 ** cam.zoom;
  const c = mercator(cam.center);
  const toScreen = (lng: number, lat: number) => {
    const m = mercator([lng, lat]);
    return { x: (m.x - c.x) * scale + size.w / 2, y: (m.y - c.y) * scale + size.h / 2 };
  };
  const nw = toScreen(box[0], box[3]);
  const se = toScreen(box[2], box[1]);
  assert.ok(nw.x >= padding.left - 0.5 && se.x <= size.w - padding.right + 0.5, 'fits across');
  assert.ok(nw.y >= padding.top - 0.5 && se.y <= size.h - padding.bottom + 0.5, 'fits down');
  near((nw.x + se.x) / 2, padding.left + (size.w - padding.left - padding.right) / 2, 0.5, 'centred across');
  near((nw.y + se.y) / 2, padding.top + (size.h - padding.top - padding.bottom) / 2, 0.5, 'centred down');
});

// ── Paths and polygons ───────────────────────────────────────────────────────

test('SVG path data parses absolute and relative moves, lines and closes', () => {
  const [a, b] = parsePath('M10 10h20v20h-20zm40 0l10 0 0 10L50 20z');
  assert.deepEqual(a.points, [
    { x: 10, y: 10 },
    { x: 30, y: 10 },
    { x: 30, y: 30 },
    { x: 10, y: 30 },
  ]);
  assert.equal(a.closed, true);
  assert.deepEqual(b.points, [
    { x: 50, y: 10 },
    { x: 60, y: 10 },
    { x: 60, y: 20 },
    { x: 50, y: 20 },
  ]);
  assert.deepEqual(parsePath('M1.5-2.5L-3e1 4'), [
    {
      points: [
        { x: 1.5, y: -2.5 },
        { x: -30, y: 4 },
      ],
      closed: false,
    },
  ]);
});

test('rings become GeoJSON polygons: holes inside, outer rings counter-clockwise, holes clockwise', () => {
  const square = (x: number, y: number, s: number): Point[] => [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ];
  // A courtyard building and a separate block beside it.
  const polys = ringsToPolygons([square(0, 0, 100), square(25, 25, 50), square(200, 0, 30)]);
  assert.equal(polys.length, 2);
  const [courtyard, block] = polys;
  assert.equal(courtyard.length, 2, 'outer ring and one hole');
  assert.equal(block.length, 1);
  const area = (ring: [number, number][]) => signedArea(ring.map(([x, y]) => ({ x, y })));
  assert.ok(area(courtyard[0]) > 0, 'outer counter-clockwise');
  assert.ok(area(courtyard[1]) < 0, 'hole clockwise');
  for (const ring of [...courtyard, ...block]) assert.deepEqual(ring[0], ring[ring.length - 1], 'closed');
});

test('the campus overlay has every building, a boundary around the middle and a mask with the campus cut out', () => {
  const overlay = campusOverlay(MAP_TILES.bounds);
  assert.equal(overlay.buildings.features.length, BUILDINGS.length);
  for (const f of overlay.buildings.features) assert.ok(f.geometry.coordinates.length >= 1 && f.geometry.coordinates[0][0].length >= 4, f.properties.id);
  const outline = overlay.land.features[0].geometry.coordinates[0][0].map(([lng, lat]) => fromLngLat([lng, lat]));
  assert.ok(pointInRing({ x: GEO.width / 2, y: GEO.height / 2 }, outline), 'campus middle inside the boundary');
  const mask = overlay.mask.features[0].geometry.coordinates;
  assert.equal(mask.length, 1);
  assert.ok(mask[0].length >= 2, 'the mask has the campus as a hole');
  assert.equal(overlay.placeLabels.features.length, places.length);
  assert.equal(overlay.buildingLabels.features.length, namedBuildings().length);
  assert.ok(overlay.paths.features.length === walkNetwork().edges.length);
  // Zones follow the curated places: a hostel's own building is a hostel.
  const hostel = BUILDINGS.find((b) => b.id === placeById('hostel-a').osm);
  assert.ok(hostel && zoneOf(hostel) === 'hostel');
});

test('tapping a building finds its place, or the name OpenStreetMap gives it', () => {
  const library = placeById('library');
  const hit = hitAt({ x: library.x, y: library.y });
  assert.equal(hit?.kind, 'place');
  assert.equal(hit?.kind === 'place' && hit.place.id, 'library');
  const named = namedBuildings()[0];
  if (named) {
    const other = hitAt({ x: named.x, y: named.y });
    assert.ok(other, 'a named building answers a tap');
  }
  assert.equal(hitAt({ x: -800, y: -800 }), undefined);
});

test('route, ends and highlight data for the changing layers', () => {
  const walk = walkRoute('hostel-a', 'library');
  const route = routeData(walk);
  assert.equal(route.features.length, 1);
  assert.equal(routeData(undefined).features.length, 0);
  const ends = endsData(walk.points[0], walk.points[walk.points.length - 1], { end: 'Library' });
  assert.equal(ends.features.length, 2);
  assert.deepEqual(
    ends.features.map((f) => (f.properties as { name?: string }).name),
    [undefined, 'Library'],
  );
  const hl = highlightData(placeById('hostel-a'), placeById('library'));
  assert.deepEqual(
    hl.features.map((f) => (f.properties as { role: string }).role),
    ['from', 'to'],
  );
});

// ── The router ───────────────────────────────────────────────────────────────

test('every place reaches every other place along the paths', () => {
  for (const a of places)
    for (const b of places) {
      if (a.id === b.id) continue;
      const w = walkBetween(a.doors, b.doors);
      assert.ok(Number.isFinite(w.metres) && w.points.length > 2, `${a.id} → ${b.id} has a path route`);
    }
});

test('walking times are sensible: never shorter than a straight line, never absurdly longer, the same both ways', () => {
  for (const a of places)
    for (const b of places) {
      if (a.id >= b.id) continue;
      const there = walkBetween(a.doors, b.doors);
      const back = walkBetween(b.doors, a.doors);
      near(there.metres, back.metres, 0.01, `${a.id} ⇄ ${b.id}`);
      const straight = Math.min(...a.doors.flatMap((da) => b.doors.map((db) => Math.hypot(da.x - db.x, da.y - db.y))));
      assert.ok(there.metres >= straight - 0.5, `${a.id} → ${b.id} not shorter than a straight line`);
      assert.ok(there.metres <= straight * 3 + 250, `${a.id} → ${b.id}: ${Math.round(there.metres)} m for ${Math.round(straight)} m as the crow flies`);
      assert.equal(there.minutes, Math.max(1, Math.round(there.metres / 75)));
      // The whole campus is about 1.5 km across: no walk on it takes more than half an hour.
      assert.ok(there.minutes <= 30, `${a.id} → ${b.id} ${there.minutes} min`);
    }
  assert.match(walkLabel(walkRoute('hostel-a', 'library')), /^\d+ min walk · \d+ m$|^\d+ min walk · \d\.\d km$/);
});

test('routes stay on the paths between the doors', () => {
  const { edges } = walkNetwork();
  const offPath = (p: Point) => {
    let best = Infinity;
    for (const e of edges)
      for (let i = 1; i < e.pts.length; i++) {
        const a = e.pts[i - 1];
        const b = e.pts[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
        best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
      }
    return best;
  };
  for (const [from, to] of [
    ['hostel-a', 'library'],
    ['pg-hostel', 'engineering'],
    ['gate', 'food-court'],
    ['senate', 'sports'],
  ]) {
    const w = walkRoute(from, to);
    // The first and last two points are the doors and where they join the paths.
    for (const p of w.points.slice(1, -1)) assert.ok(offPath(p) < 0.75, `${from} → ${to}: ${p.x},${p.y} is ${offPath(p).toFixed(2)} m off the paths`);
  }
});

test('any spot (your location) routes from the nearest path', () => {
  const you = { x: placeById('library').x + 30, y: placeById('library').y + 25 };
  const w = walkBetween(you, placeById('food-court').doors);
  assert.deepEqual(w.points[0], you);
  assert.ok(w.points.length > 3 && w.metres > 0);
  const far = nearestPath({ x: -3000, y: -3000 });
  assert.ok(far && far.metres > 3000, 'far away is far from the paths');
  const close = nearestPath({ x: placeById('library').door.x, y: placeById('library').door.y });
  assert.ok(close && close.metres < 120);
});

// ── Search ───────────────────────────────────────────────────────────────────

const STORES: SearchStore[] = [
  { id: 'v-mama', name: 'Mama Ngozi Kitchen', emoji: '🍲', placeId: 'food-court', location: 'Food Court', category: 'food', tagline: 'Rice and stew' },
  { id: 'v-print', name: 'QuickPrint', emoji: '🖨️', placeId: 'library', location: 'Library', category: 'services' },
];
const ITEMS = campusSearchItems(STORES);
const top = (q: string) => searchCampus(ITEMS, q)[0];

test('search finds places by name, start of a word, initials and near misses', () => {
  assert.equal(top('library')?.key, 'place:library');
  assert.equal(top('Libr')?.key, 'place:library');
  assert.equal(top('fos')?.key, 'place:science');
  assert.equal(top('enginering')?.key, 'place:engineering');
  assert.equal(top('faculty of law')?.key, 'place:law');
  assert.equal(top('hostle a')?.key, 'place:hostel-a');
  assert.equal(top('atm')?.key, 'place:bank');
  assert.equal(top('church')?.key, 'place:chapel');
  assert.equal(top('PG')?.key, 'place:pg-hostel');
});

test('search covers stores, buildings OpenStreetMap names and drop spots', () => {
  assert.equal(top('mama ngozi')?.key, 'store:v-mama');
  assert.equal(top('quickprint')?.kind, 'store');
  assert.equal(top('quickprint')?.placeId, 'library');
  const drop = searchCampus(ITEMS, 'drop spot');
  assert.equal(drop.length, Math.min(8, dropSpots.length));
  assert.ok(drop.every((d) => d.kind === 'drop'));
  const named = namedBuildings()[0];
  if (named) assert.ok(searchCampus(ITEMS, named.name).some((r) => r.kind === 'building' && r.buildingId === named.key));
});

test('every typed word has to match, and unconfirmed names stay flagged in results', () => {
  assert.deepEqual(searchCampus(ITEMS, 'library zzzz'), []);
  assert.deepEqual(searchCampus(ITEMS, '   '), []);
  assert.equal(top('library')?.unconfirmed, 'Name to confirm');
  assert.equal(top('faculty of science')?.unconfirmed, undefined);
  assert.ok(searchCampus(ITEMS, 'hostel').length >= 4);
  assert.ok(searchCampus(ITEMS, 'a', 3).length <= 3);
});

test('normalising and edit distance', () => {
  assert.equal(normalise('  Ọ̀kọ́ Café — 24/7 '), 'oko cafe 24 7');
  assert.equal(editDistance('hostle', 'hostel'), 1);
  assert.equal(editDistance('library', 'library'), 0);
  assert.equal(editDistance('abc', 'xyz', 2), 3);
});

// ── Style ────────────────────────────────────────────────────────────────────

/** Every token a different, recognisable colour, so the test can tell where colours come from. */
const THEME = Object.fromEntries(
  [
    'mapLand',
    'mapOutside',
    'mapRoad',
    'mapRoadEdge',
    'mapCovered',
    'mapBuilding',
    'mapBuildingEdge',
    'mapBuildingKnown',
    'mapGreen',
    'mapPitch',
    'mapWater',
    'mapParking',
    'mapZoneAcademic',
    'mapZoneHostel',
    'mapZoneOffice',
    'mapZoneFood',
    'text',
    'textMuted',
    'textFaint',
    'primary',
    'violet',
    'surfaceSolid',
  ].map((k, i) => [k, `rgb(${i + 1}, ${i + 2}, ${i + 3})`]),
) as MapTheme;

const style = (dynamic: boolean) =>
  campusStyle({ theme: THEME, tilesUrl: 'pmtiles://campus', glyphsUrl: 'https://example.test/fonts/{fontstack}/{range}.pbf', overlay: campusOverlay(MAP_TILES.bounds), dynamic: dynamic ? {} : undefined });

test('the map style is valid MapLibre style, on the web (with the changing layers) and on phones', () => {
  for (const s of [style(true), style(false)]) {
    const errors = validateStyleMin(s as never);
    assert.deepEqual(
      errors.map((e) => e.message),
      [],
    );
  }
  const ids = style(true).layers.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length, 'layer ids are unique');
  for (const l of dynamicLayers(THEME)) assert.ok(ids.includes(l.id) && ids.indexOf(l.id) < ids.indexOf('labels-roads'), `${l.id} sits under the labels`);
  assert.ok(!style(false).layers.some((l) => l.id === 'route-dots' || l.id === 'ends-labels'), 'phones add the changing layers themselves');
  assert.equal(ids[ids.length - 1], 'ends-labels', 'the route’s names sit above every other label');
});

test('places the route already names lose their own label, and the style stays valid', () => {
  const s = campusStyle({ theme: THEME, tilesUrl: 'pmtiles://campus', glyphsUrl: 'https://example.test/{fontstack}/{range}.pbf', overlay: campusOverlay(MAP_TILES.bounds), hiddenPlaceLabels: ['library', 'hostel-a'] });
  assert.deepEqual(validateStyleMin(s as never).map((e) => e.message), []);
  const layer = s.layers.find((l) => l.id === PLACE_LABELS);
  assert.ok(layer && 'filter' in layer && JSON.stringify(layer.filter).includes('hostel-a'));
  const plain = style(false).layers.find((l) => l.id === PLACE_LABELS);
  assert.ok(plain && !('filter' in plain && plain.filter), 'no filter without a route');
});

test('the web map’s worker copy matches the installed maplibre-gl (run `npm run map:worker` after updating it)', () => {
  const require = createRequire(import.meta.url);
  // Line endings aside: Git on Windows may check the copy out with CRLF.
  const text = (file: string | URL) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const installed = text(join(dirname(require.resolve('maplibre-gl/package.json')), 'dist', 'maplibre-gl-worker.mjs'));
  const copy = text(new URL('../../../public/map/maplibre-gl-worker.mjs', import.meta.url));
  assert.ok(installed === copy, 'public/map/maplibre-gl-worker.mjs is out of date');
});

test('every colour in the style comes from the theme (no hard-coded colours)', () => {
  const allowed = new Set(Object.values(THEME));
  const colours: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string' && /^(#|rgb|hsl)/i.test(v)) colours.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const l of style(true).layers) walk('paint' in l ? l.paint : undefined);
  assert.ok(colours.length > 20);
  assert.deepEqual(
    colours.filter((c) => !allowed.has(c)),
    [],
  );
  // The fonts it asks for are the ones shipped.
  const fonts = new Set(style(true).layers.flatMap((l) => ('layout' in l && l.layout && 'text-font' in l.layout ? (l.layout['text-font'] as string[]) : [])));
  assert.deepEqual([...fonts].sort(), [MAP_TILES.fonts.medium, MAP_TILES.fonts.regular].sort());
});

// ── Renderer choice (the Expo Go fallback) ───────────────────────────────────

test('Expo Go, thumbnails, browsers without WebGL and failed starts get the drawn map', () => {
  const env = (o: Partial<RendererEnv>): RendererEnv => ({ platform: 'ios', expoGo: false, webgl: false, interactive: true, failed: false, ...o });
  assert.equal(chooseRenderer(env({ platform: 'ios' })), 'gl');
  assert.equal(chooseRenderer(env({ platform: 'android' })), 'gl');
  assert.equal(chooseRenderer(env({ platform: 'ios', expoGo: true })), 'drawn');
  assert.equal(chooseRenderer(env({ platform: 'android', expoGo: true })), 'drawn');
  assert.equal(chooseRenderer(env({ platform: 'web', webgl: true })), 'gl');
  assert.equal(chooseRenderer(env({ platform: 'web', webgl: false })), 'drawn');
  assert.equal(chooseRenderer(env({ platform: 'web', webgl: true, interactive: false })), 'drawn');
  assert.equal(chooseRenderer(env({ platform: 'android', failed: true })), 'drawn');
  assert.equal(chooseRenderer(env({ platform: 'windows' })), 'drawn');
});

// ── Live layer ───────────────────────────────────────────────────────────────

test('live pins: open stores and today’s events share one pin per place; drop spots sit at the door', () => {
  const pins = storePins([
    { id: 'a', name: 'A', emoji: '🍲', placeId: 'food-court' },
    { id: 'b', name: 'B', emoji: '🥤', placeId: 'food-court' },
    { id: 'c', name: 'C', emoji: '🖨️', placeId: 'library' },
  ]);
  assert.equal(pins.length, 2);
  const court = pins.find((p) => p.placeId === 'food-court')!;
  assert.equal(court.count, 2);
  assert.equal(court.title, '2 stores open');
  assert.equal(court.refId, undefined);
  assert.equal(pins.find((p) => p.placeId === 'library')!.refId, 'c');
  const events = eventPins([
    { id: 'e1', title: 'Fresher night', emoji: '🎉', placeId: 'convocation' },
    { id: 'e2', title: 'Off the map', emoji: '🎤' },
  ]);
  assert.equal(events.length, 1);
  const drops = dropPins();
  assert.equal(drops.length, dropSpots.length);
  assert.deepEqual(drops[0].point, placeById(dropSpots[0].placeId).door);
  assert.equal(runnerPin({ x: 1, y: 2 }, 'CH-1', 'Hostel A').emoji, '🛵');
});

test('a point along a route', () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];
  assert.deepEqual(pointAlong(line, 0), { x: 0, y: 0 });
  assert.deepEqual(pointAlong(line, 0.5), { x: 100, y: 0 });
  assert.deepEqual(pointAlong(line, 0.75), { x: 100, y: 50 });
  assert.deepEqual(pointAlong(line, 2), { x: 100, y: 100 });
});
