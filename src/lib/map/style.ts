/**
 * The GL maps' style, built from the theme's map tokens (light and dark, the campus chapter's
 * colours): the Protomaps basemap (OpenStreetMap, shipped in public/map) faded back around the
 * campus, the campus overlay from our own OSM data on top, then labels. Nothing here hard-codes a
 * colour. The same layer list feeds maplibre-gl on the web and MapLibre Native on phones.
 * Relative imports only (tested with node).
 */
import type { ExpressionSpecification, FilterSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';

import { GEO } from '../../data/campus-geo';
import { MAP_TILES } from '../../data/map-tiles';
import { metresPerPixel } from './geo';
import { EMPTY, type CampusOverlay } from './overlay';

/** The theme tokens the map is drawn with (useTheme() has them all). */
export type MapTheme = Record<
  | 'mapLand'
  | 'mapOutside'
  | 'mapRoad'
  | 'mapRoadEdge'
  | 'mapCovered'
  | 'mapBuilding'
  | 'mapBuildingEdge'
  | 'mapBuildingKnown'
  | 'mapGreen'
  | 'mapPitch'
  | 'mapWater'
  | 'mapParking'
  | 'mapZoneAcademic'
  | 'mapZoneHostel'
  | 'mapZoneOffice'
  | 'mapZoneFood'
  | 'text'
  | 'textMuted'
  | 'textFaint'
  | 'primary'
  | 'violet'
  | 'surfaceSolid',
  string
>;

/** The closest the maps zoom: a 30 m hall fills a phone. */
export const MAX_ZOOM = 19;

/** Sources the screens change as they go (the route, its ends, the buildings it joins). */
export const DYNAMIC_SOURCES = ['highlight', 'route', 'ends'] as const;
export type DynamicSource = (typeof DYNAMIC_SOURCES)[number];
export type DynamicData = Partial<Record<DynamicSource, GeoJSON.GeoJSON>>;

/** Changing layers sit under every label; this is the first label layer. */
export const LABELS_FROM = 'labels-roads';

const font = (weight: 'regular' | 'medium') => [MAP_TILES.fonts[weight]];

/** Width in metres at every zoom, but never thinner than `minPx` pixels on screen. */
export function metresWide(metres: number, minPx: number, extraPx = 0): ExpressionSpecification {
  const stops: number[] = [];
  for (let z = 12; z <= 20; z++) stops.push(z, Math.max(minPx, metres / metresPerPixel(z, GEO.origin.lat)) + extraPx);
  return ['interpolate', ['exponential', 2], ['zoom'], ...stops] as ExpressionSpecification;
}

/** The campus paths, as the drawn map has them: metres wide, never thinner than a few pixels. */
const PATHS = {
  road: { metres: 9, minPx: 3.2 },
  street: { metres: 6, minPx: 2.4 },
  path: { metres: 2.2, minPx: 1.3 },
  covered: { metres: 3, minPx: 1.6 },
  link: { metres: 1.4, minPx: 1 },
} as const;

const kindIs = (...kinds: string[]): FilterSpecification => ['in', ['get', 'kind'], ['literal', kinds]];

const ROUND = { 'line-cap': 'round', 'line-join': 'round' } as const;

/** OSM land uses that read as green, as pitches, as parking. */
const GREEN = ['park', 'grass', 'garden', 'forest', 'wood', 'meadow', 'nature_reserve', 'recreation_ground', 'village_green', 'cemetery', 'golf_course', 'allotments', 'orchard', 'scrub', 'wetland', 'farmland', 'grassland'];
const PITCH = ['pitch', 'sports_centre', 'stadium', 'playground', 'track'];

/** Roads off campus (the campus's own paths come from our data): pixel widths by zoom. */
const roadWidth = (major: number, minor: number, extra = 0): ExpressionSpecification =>
  [
    'interpolate',
    ['exponential', 1.6],
    ['zoom'],
    12,
    ['match', ['get', 'kind'], ['highway', 'major_road'], major * 0.35 + extra, minor * 0.2 + extra],
    15,
    ['match', ['get', 'kind'], ['highway', 'major_road'], major + extra, minor + extra],
    19,
    ['match', ['get', 'kind'], ['highway', 'major_road'], major * 4.5 + extra, minor * 4.5 + extra],
  ] as ExpressionSpecification;

/** Basemap and campus layers, bottom to top, then labels. */
function layers(t: MapTheme, overlay: CampusOverlay, dynamic: boolean, hidden: string[]): LayerSpecification[] {
  const base = { source: 'basemap' } as const;
  const pathLayer = (kind: keyof typeof PATHS, color: string, dash?: number[]): LayerSpecification => ({
    id: `campus-paths-${kind}`,
    type: 'line',
    source: 'campus-paths',
    filter: kindIs(kind),
    layout: ROUND,
    paint: { 'line-color': color, 'line-width': metresWide(PATHS[kind].metres, PATHS[kind].minPx), ...(dash && { 'line-dasharray': dash }) },
  });
  return [
    { id: 'background', type: 'background', paint: { 'background-color': t.mapOutside } },
    { id: 'earth', type: 'fill', ...base, 'source-layer': 'earth', paint: { 'fill-color': t.mapOutside } },
    { id: 'landcover', type: 'fill', ...base, 'source-layer': 'landcover', filter: kindIs('forest', 'grassland', 'scrub', 'farmland'), paint: { 'fill-color': t.mapGreen, 'fill-opacity': 0.6 } },
    { id: 'landuse-green', type: 'fill', ...base, 'source-layer': 'landuse', filter: kindIs(...GREEN), paint: { 'fill-color': t.mapGreen } },
    { id: 'landuse-pitch', type: 'fill', ...base, 'source-layer': 'landuse', filter: kindIs(...PITCH), paint: { 'fill-color': t.mapPitch } },
    { id: 'landuse-parking', type: 'fill', ...base, 'source-layer': 'landuse', filter: kindIs('parking'), paint: { 'fill-color': t.mapParking } },
    { id: 'water', type: 'fill', ...base, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': t.mapWater } },
    {
      id: 'waterways',
      type: 'line',
      ...base,
      'source-layer': 'water',
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: ROUND,
      paint: { 'line-color': t.mapWater, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 3, 19, 8] },
    },
    { id: 'buildings', type: 'fill', ...base, 'source-layer': 'buildings', minzoom: 14, paint: { 'fill-color': t.mapBuilding, 'fill-outline-color': t.mapBuildingEdge, 'fill-opacity': 0.85 } },
    {
      id: 'roads-paths',
      type: 'line',
      ...base,
      'source-layer': 'roads',
      minzoom: 15,
      filter: kindIs('path'),
      layout: ROUND,
      paint: { 'line-color': t.mapRoad, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.6, 19, 3], 'line-dasharray': [2, 1.5] },
    },
    { id: 'roads-casing', type: 'line', ...base, 'source-layer': 'roads', filter: kindIs('highway', 'major_road', 'minor_road'), layout: ROUND, paint: { 'line-color': t.mapRoadEdge, 'line-width': roadWidth(4, 2.2, 1.6) } },
    { id: 'roads', type: 'line', ...base, 'source-layer': 'roads', filter: kindIs('highway', 'major_road', 'minor_road'), layout: ROUND, paint: { 'line-color': t.mapRoad, 'line-width': roadWidth(4, 2.2) } },

    // The campus: everything around it fades back, then our own OSM layers on top.
    { id: 'campus-mask', type: 'fill', source: 'campus-mask', paint: { 'fill-color': t.mapOutside, 'fill-opacity': 0.55 } },
    { id: 'campus-land', type: 'fill', source: 'campus-land', paint: { 'fill-color': t.mapLand } },
    {
      id: 'campus-areas',
      type: 'fill',
      source: 'campus-areas',
      paint: {
        'fill-color': ['match', ['get', 'kind'], 'parking', t.mapParking, 'pitch', t.mapPitch, 'water', t.mapWater, t.mapGreen],
        'fill-opacity': ['match', ['get', 'kind'], 'wetland', 0.6, 1],
      },
    },
    // A zoom curve can't sit inside a `match`, so each road kind gets its own casing.
    ...(['street', 'road'] as const).map(
      (kind): LayerSpecification => ({
        id: `campus-paths-casing-${kind}`,
        type: 'line',
        source: 'campus-paths',
        filter: kindIs(kind),
        layout: ROUND,
        paint: { 'line-color': t.mapRoadEdge, 'line-width': metresWide(PATHS[kind].metres, PATHS[kind].minPx, 1.6) },
      }),
    ),
    pathLayer('path', t.mapRoad),
    pathLayer('street', t.mapRoad),
    pathLayer('road', t.mapRoad),
    pathLayer('covered', t.mapCovered),
    pathLayer('link', t.mapRoad, [1.5, 1.5]),
    {
      id: 'campus-buildings',
      type: 'fill',
      source: 'campus-buildings',
      paint: {
        'fill-color': [
          'match',
          ['get', 'zone'],
          'academic',
          t.mapZoneAcademic,
          'hostel',
          t.mapZoneHostel,
          'office',
          t.mapZoneOffice,
          'food',
          t.mapZoneFood,
          ['case', ['get', 'known'], t.mapBuildingKnown, t.mapBuilding],
        ],
      },
    },
    { id: 'campus-buildings-edge', type: 'line', source: 'campus-buildings', paint: { 'line-color': t.mapBuildingEdge, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 18, 1.2] } },
    { id: 'campus-outline', type: 'line', source: 'campus-land', layout: { 'line-join': 'round' }, paint: { 'line-color': t.mapBuildingEdge, 'line-width': 1.4, 'line-dasharray': [4, 3] } },

    ...(dynamic ? dynamicLayers(t) : []),

    // Labels: roads, neighbourhoods, places off campus, then campus buildings and places.
    {
      id: LABELS_FROM,
      type: 'symbol',
      ...base,
      'source-layer': 'roads',
      minzoom: 14,
      filter: ['has', 'name'],
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': font('medium'), 'text-size': 11, 'text-max-angle': 30, 'symbol-spacing': 320 },
      paint: { 'text-color': t.textFaint, 'text-halo-color': t.mapLand, 'text-halo-width': 1.5 },
    },
    {
      id: 'labels-places',
      type: 'symbol',
      ...base,
      'source-layer': 'places',
      filter: kindIs('locality', 'neighbourhood', 'macrohood', 'suburb'),
      layout: { 'text-field': ['get', 'name'], 'text-font': font('medium'), 'text-size': 11, 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 8 },
      paint: { 'text-color': t.textFaint, 'text-halo-color': t.mapOutside, 'text-halo-width': 1.5 },
    },
    {
      // OSM's named places around campus (the motor park, markets, banks); inside, our pins speak.
      id: 'labels-pois',
      type: 'symbol',
      ...base,
      'source-layer': 'pois',
      minzoom: 15,
      filter: ['all', ['has', 'name'], ['!', ['within', overlay.land.features[0] as unknown as GeoJSON.Feature]]] as FilterSpecification,
      layout: { 'text-field': ['get', 'name'], 'text-font': font('regular'), 'text-size': 10.5, 'text-max-width': 8 },
      paint: { 'text-color': t.textMuted, 'text-halo-color': t.mapOutside, 'text-halo-width': 1.5 },
    },
    {
      id: 'labels-buildings',
      type: 'symbol',
      source: 'campus-building-labels',
      minzoom: 16,
      layout: { 'text-field': ['get', 'name'], 'text-font': font('regular'), 'text-size': 10.5, 'symbol-sort-key': ['get', 'rank'], 'text-max-width': 7, 'text-padding': 3 },
      paint: { 'text-color': t.textMuted, 'text-halo-color': t.mapLand, 'text-halo-width': 1.5 },
    },
    {
      // Under each place's pin (the pins are drawn by the app on top of the map).
      id: 'labels-campus-places',
      type: 'symbol',
      source: 'campus-place-labels',
      minzoom: 15.6,
      ...(hidden.length ? { filter: placeLabelFilter(hidden) } : {}),
      layout: {
        'text-field': ['get', 'name'],
        'text-font': font('medium'),
        'text-size': 11.5,
        'text-anchor': 'top',
        'text-offset': [0, 1.35],
        'symbol-sort-key': ['get', 'rank'],
        'text-max-width': 8,
        'text-padding': 2,
      },
      paint: { 'text-color': t.text, 'text-halo-color': t.mapLand, 'text-halo-width': 1.6 },
    },
    ...(dynamic ? [endLabelsLayer(t)] : []),
  ];
}

/** The route, its ends and the buildings it joins: drawn over the campus, under the labels. */
export function dynamicLayers(t: MapTheme): LayerSpecification[] {
  const byRole = <T>(from: T, to: T) => ['match', ['get', 'role'], 'from', from, to] as unknown as ExpressionSpecification;
  const byEnd = <T>(start: T, end: T) => ['match', ['get', 'end'], 'start', start, end] as unknown as ExpressionSpecification;
  return [
    { id: 'highlight-fill', type: 'fill', source: 'highlight', paint: { 'fill-color': byRole(t.primary, t.violet), 'fill-opacity': 0.3 } },
    { id: 'highlight-line', type: 'line', source: 'highlight', layout: ROUND, paint: { 'line-color': byRole(t.primary, t.violet), 'line-width': 1.8 } },
    { id: 'route-glow', type: 'line', source: 'route', layout: ROUND, paint: { 'line-color': t.primary, 'line-opacity': 0.22, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 6, 17, 12] } },
    { id: 'route-dots', type: 'line', source: 'route', layout: ROUND, paint: { 'line-color': t.primary, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 3, 17, 5], 'line-dasharray': [0.1, 2] } },
    {
      id: 'ends',
      type: 'circle',
      source: 'ends',
      paint: { 'circle-radius': byEnd(5, 8), 'circle-color': byEnd(t.surfaceSolid, t.violet), 'circle-stroke-color': byEnd(t.primary, t.surfaceSolid), 'circle-stroke-width': 2.5 },
    },
    { id: 'ends-core', type: 'circle', source: 'ends', filter: ['==', ['get', 'end'], 'end'], paint: { 'circle-radius': 2.5, 'circle-color': t.surfaceSolid } },
  ];
}

/** The names at a route's ends: above every other label, so they always win the space. */
export function endLabelsLayer(t: MapTheme): LayerSpecification {
  const byEnd = <T>(start: T, end: T) => ['match', ['get', 'end'], 'start', start, end] as unknown as ExpressionSpecification;
  return {
    id: 'ends-labels',
    type: 'symbol',
    source: 'ends',
    filter: ['has', 'name'],
    layout: {
      'text-field': ['get', 'name'],
      'text-font': font('medium'),
      'text-size': 12.5,
      'text-anchor': byEnd('top', 'bottom') as never,
      'text-offset': byEnd(['literal', [0, 0.9]], ['literal', [0, -1.15]]) as never,
      'text-max-width': 10,
      // The route's ends always say where they are; other labels make room.
      'text-allow-overlap': true,
    },
    paint: { 'text-color': byEnd(t.primary, t.violet), 'text-halo-color': t.mapLand, 'text-halo-width': 1.8 },
  };
}

export type StyleInput = {
  theme: MapTheme;
  /** The basemap archive: `pmtiles://campus` on the web, `pmtiles://file:///…` on phones. */
  tilesUrl: string;
  /** Glyph files with `{fontstack}` and `{range}` in place. */
  glyphsUrl: string;
  overlay: CampusOverlay;
  /** The web keeps the changing sources in the style itself (with their current data); phones add them as components. */
  dynamic?: DynamicData;
  /** Places whose name the route's ends already print (so it isn't printed twice). */
  hiddenPlaceLabels?: string[];
};

/** Hides these places' labels (the route's end labels name them instead). */
export const placeLabelFilter = (ids: string[]): FilterSpecification => ['!', ['in', ['get', 'id'], ['literal', ids]]] as unknown as FilterSpecification;

/** The layer placeLabelFilter applies to. */
export const PLACE_LABELS = 'labels-campus-places';

export function campusStyle({ theme, tilesUrl, glyphsUrl, overlay, dynamic, hiddenPlaceLabels = [] }: StyleInput): StyleSpecification {
  const geojson = (data: GeoJSON.GeoJSON): SourceSpecification => ({ type: 'geojson', data: data as never });
  const sources: Record<string, SourceSpecification> = {
    basemap: { type: 'vector', url: tilesUrl, attribution: MAP_TILES.attribution },
    'campus-mask': geojson(overlay.mask),
    'campus-land': geojson(overlay.land),
    'campus-areas': geojson(overlay.areas),
    'campus-paths': geojson(overlay.paths),
    'campus-buildings': geojson(overlay.buildings),
    'campus-building-labels': geojson(overlay.buildingLabels),
    'campus-place-labels': geojson(overlay.placeLabels),
  };
  if (dynamic) for (const id of DYNAMIC_SOURCES) sources[id] = geojson(dynamic[id] ?? EMPTY);
  return { version: 8, name: 'Campus Hub', glyphs: glyphsUrl, sources, layers: layers(theme, overlay, !!dynamic, hiddenPlaceLabels) };
}
