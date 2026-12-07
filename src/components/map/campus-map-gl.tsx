/**
 * The campus map on the web: maplibre-gl drawing the offline basemap (public/map, fetched once and
 * read from memory through the pmtiles protocol, so no range requests) with the campus overlay on
 * top. Pins, "you" and the travelling marker are ordinary views laid over the canvas and moved with
 * the map, so they keep the app's look and theme. CampusMapView loads this lazily: maplibre-gl stays
 * out of the main bundle. Phones use campus-map-gl.native.tsx with the same props.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { addProtocol, Map as GLMap, setWorkerUrl, type GeoJSONSource, type LngLatBoundsLike } from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Tap } from '@/components/ui/tap';
import type { Point } from '@/data/campus';
import { MAP_TILES } from '@/data/map-tiles';
import { boundsAround, campusBounds, fromLngLat, toLngLat, type LngLatBounds, type Padding } from '@/lib/map/geo';
import { pointAlong } from '@/lib/map/live';
import { campusOverlay, endsData, highlightData, routeData } from '@/lib/map/overlay';
import { campusStyle, DYNAMIC_SOURCES, MAX_ZOOM, PLACE_LABELS, placeLabelFilter, type DynamicData, type MapTheme } from '@/lib/map/style';
import { useTheme } from '@/theme/use-theme';

import { MapButton, MapControls, MapCredit } from './map-controls';
import { MARKER, PinBadge, pinSize, RouteMarker, visiblePins, YOU_SIZE, YouDot } from './map-pin';
import type { GLMapProps, MapCamera } from './types';

const BASE = process.env.EXPO_BASE_URL ?? '';
const EASE_MS = 400;

let tilesReady: Promise<void> | undefined;

/** The basemap archive (a third of a megabyte), fetched once and served to maplibre from memory. */
function loadTiles(): Promise<void> {
  if (!tilesReady) {
    const loading = (async () => {
      const res = await fetch(`${BASE}/map/${MAP_TILES.file}`);
      if (!res.ok) throw new Error(`Map tiles: ${res.status}`);
      const bytes = await res.arrayBuffer();
      // maplibre-gl's worker sits beside the tiles (scripts/copy-map-worker.mjs): Metro can't serve it.
      setWorkerUrl(`${window.location.origin}${BASE}/map/maplibre-gl-worker.mjs`);
      const protocol = new Protocol();
      protocol.add(new PMTiles({ getKey: () => 'campus', getBytes: async (offset: number, length: number) => ({ data: bytes.slice(offset, offset + length) }) }));
      addProtocol('pmtiles', protocol.tile);
    })();
    tilesReady = loading;
    loading.catch(() => {
      if (tilesReady === loading) tilesReady = undefined; // try again next time
    });
  }
  return tilesReady;
}

/** How far the map pans: the tiles and a little more, so the edge of the data never fills the screen. */
const PAN_LIMIT: LngLatBounds = [MAP_TILES.bounds[0] - 0.006, MAP_TILES.bounds[1] - 0.006, MAP_TILES.bounds[2] + 0.006, MAP_TILES.bounds[3] + 0.006];

function dynamicData(p: GLMapProps): DynamicData {
  const pts = p.route?.points;
  // Without a route the destination is its (selected) pin, so there are no ends to draw.
  const ends = pts && pts.length > 1 ? endsData(pts[0], pts[pts.length - 1], { start: p.fromLabel, end: p.toLabel }) : endsData();
  return { route: routeData(p.route), ends, highlight: highlightData(p.from, p.to) };
}

/** Places the route's ends already name. */
function namedEnds(p: GLMapProps): string[] {
  if (!p.route || p.route.points.length < 2) return [];
  return [p.fromLabel ? p.from?.id : undefined, p.toLabel ? p.to?.id : undefined].filter((id): id is string => !!id);
}

function styleFor(theme: MapTheme, p: GLMapProps) {
  return campusStyle({
    theme,
    tilesUrl: 'pmtiles://campus',
    glyphsUrl: `${window.location.origin}${BASE}/map/fonts/{fontstack}/{range}.pbf`,
    overlay: campusOverlay(MAP_TILES.bounds),
    dynamic: dynamicData(p),
    hiddenPlaceLabels: namedEnds(p),
  });
}

/** A camera as a box to fit (a single spot is a tiny box, held to its zoom). */
function cameraBox(camera: MapCamera): { bounds: LngLatBoundsLike; maxZoom: number } {
  if ('fit' in camera) return { bounds: (camera.fit.length ? boundsAround(camera.fit, 30) : campusBounds(40)) as LngLatBoundsLike, maxZoom: camera.maxZoom ?? 17.5 };
  return { bounds: boundsAround([camera.centre], 4) as LngLatBoundsLike, maxZoom: camera.zoom ?? 17 };
}

/** Padding that still leaves room to fit something (panels can cover most of a small window). */
function roomyPadding(p: Padding, w: number, h: number): Padding {
  const fit = (a: number, b: number, total: number) => (total - a - b >= 120 ? [a, b] : [Math.min(a, total * 0.3), Math.min(b, total * 0.3)]);
  const [left, right] = fit(p.left, p.right, w);
  const [top, bottom] = fit(p.top, p.bottom, h);
  return { top: top + 24, right: right + 24, bottom: bottom + 24, left: left + 24 };
}

export default function CampusMapGL(props: GLMapProps) {
  const { route, from, to, fromLabel, toLabel, you, progress, marker, showMarker, pins, camera, padding, onLocate, locating } = props;
  const t = useTheme();
  const host = useRef<ComponentRef<typeof View>>(null);
  const mapRef = useRef<GLMap | null>(null);
  const latest = useRef(props);
  const themeRef = useRef<MapTheme>(t);
  const applied = useRef<string | null>(null);
  const pinNodes = useRef(new Map<string, HTMLElement>());
  const youNode = useRef<HTMLElement | null>(null);
  const markerNode = useRef<HTMLElement | null>(null);
  const markerAt = useRef<Point | null>(null);
  const shown = useRef<Set<string> | null>(null);
  /** The app's own camera move is under way (not someone moving the map). */
  const fitting = useRef(false);
  const [ready, setReady] = useState(false);
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    latest.current = props;
  });

  /** Moves the overlaid views to where the map now draws their spots; `declutter` re-picks which pins fit. */
  const position = (declutter: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    const { pins: list, you: here } = latest.current;
    const canvas = map.getCanvas();
    const size = { w: canvas.clientWidth, h: canvas.clientHeight };
    const screen = (p: Point) => map.project(toLngLat(p));
    if (declutter || !shown.current) shown.current = visiblePins(list, (pin) => screen(pin.point), size);
    for (const pin of list) {
      const node = pinNodes.current.get(pin.key);
      if (!node) continue;
      const s = screen(pin.point);
      const half = pinSize(pin) / 2;
      const visible = shown.current.has(pin.key);
      node.style.transform = `translate(${s.x - half}px, ${s.y - half}px)`;
      node.style.opacity = visible ? '1' : '0';
      node.style.pointerEvents = visible ? 'auto' : 'none';
    }
    if (youNode.current && here) {
      const s = screen(here);
      youNode.current.style.transform = `translate(${s.x - YOU_SIZE / 2}px, ${s.y - YOU_SIZE / 2}px)`;
    }
    if (markerNode.current && markerAt.current) {
      const s = screen(markerAt.current);
      markerNode.current.style.transform = `translate(${s.x - MARKER / 2}px, ${s.y - MARKER / 2}px)`;
    }
  };

  /** Puts the camera where the screen asked for it, keeping clear of the panels. */
  const fit = (map: GLMap) => {
    const canvas = map.getCanvas();
    const box = cameraBox(latest.current.camera);
    fitting.current = true;
    map.fitBounds(box.bounds, { padding: roomyPadding(latest.current.padding, canvas.clientWidth, canvas.clientHeight), maxZoom: box.maxZoom, duration: EASE_MS });
  };

  const placeMarker = (v: number) => {
    const pts = latest.current.route?.points;
    if (!pts?.length) return;
    markerAt.current = pointAlong(pts, v);
    position(false);
  };

  // Start the map once: tiles first, then maplibre. Any failure hands over to the drawn map.
  useEffect(() => {
    const container = host.current as unknown as HTMLElement | null;
    if (!container) return;
    let cancelled = false;
    let map: GLMap | undefined;
    loadTiles().then(
      () => {
        if (cancelled) return;
        const p = latest.current;
        const w = container.clientWidth || 360;
        const h = container.clientHeight || 300;
        const box = cameraBox(p.camera);
        let created: GLMap;
        try {
          created = new GLMap({
            container,
            style: styleFor(themeRef.current, p),
            bounds: box.bounds,
            fitBoundsOptions: { padding: roomyPadding(p.padding, w, h), maxZoom: box.maxZoom },
            minZoom: MAP_TILES.minZoom,
            maxZoom: MAX_ZOOM,
            maxBounds: PAN_LIMIT as LngLatBoundsLike,
            dragRotate: false,
            pitchWithRotate: false,
            touchPitch: false,
            attributionControl: false,
            cooperativeGestures: p.cooperative,
            renderWorldCopies: false,
          });
        } catch {
          p.onFailed();
          return;
        }
        map = created;
        applied.current = `${p.camera.key}|${p.padding.top},${p.padding.right},${p.padding.bottom},${p.padding.left}`;
        mapRef.current = created;
        created.touchZoomRotate.disableRotation();
        created.keyboard.disableRotation();
        created.getCanvas().setAttribute('aria-label', p.label);
        created.on('load', () => {
          setReady(true);
          placeMarker(latest.current.progress?.get() ?? 0);
        });
        created.on('error', () => undefined); // a missing glyph or tile isn't worth a console error
        created.on('webglcontextlost', () => latest.current.onFailed());
        created.on('click', (e) => latest.current.onMapPress?.(fromLngLat([e.lngLat.lng, e.lngLat.lat])));
        created.on('move', () => position(false));
        created.on('moveend', () => {
          position(true);
          if (fitting.current) {
            fitting.current = false;
            setMoved(false);
          }
        });
        for (const type of ['dragstart', 'zoomstart'] as const)
          created.on(type, (e) => {
            if (e.originalEvent) setMoved(true);
          });
      },
      () => {
        if (!cancelled) latest.current.onFailed();
      },
    );
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
    // Once per mount: everything after the start goes through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The camera: a new key, or panels resizing, moves it (unless someone has moved the map since).
  const padKey = `${padding.top},${padding.right},${padding.bottom},${padding.left}`;
  const camKey = `${camera.key}|${padKey}`;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || applied.current === camKey) return;
    const sameCamera = applied.current?.split('|')[0] === camera.key;
    applied.current = camKey;
    if (sameCamera && moved) return;
    fit(map);
  }, [camKey, camera.key, ready, moved]);

  // What screen readers hear changes with the route.
  useEffect(() => {
    if (ready) mapRef.current?.getCanvas().setAttribute('aria-label', props.label);
  }, [ready, props.label]);

  // Light and dark: restyle in place (maplibre diffs the two styles).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || themeRef.current === t) return;
    themeRef.current = t;
    map.setStyle(styleFor(t, latest.current));
  }, [t, ready]);

  // The route, its ends and the buildings it joins.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const data = dynamicData(latest.current);
    for (const id of DYNAMIC_SOURCES) (map.getSource(id) as GeoJSONSource | undefined)?.setData(data[id] as GeoJSON.GeoJSON);
    const hidden = namedEnds(latest.current);
    if (map.getLayer(PLACE_LABELS)) map.setFilter(PLACE_LABELS, hidden.length ? placeLabelFilter(hidden) : null);
    placeMarker(latest.current.progress?.get() ?? 0);
    // placeMarker reads the latest props; these say when the data changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, route, from, to, fromLabel, toLabel]);

  // Pins, "you" and the marker follow every render (they may have changed).
  useEffect(() => {
    if (ready) position(true);
  });

  useAnimatedReaction(
    () => progress?.get() ?? 0,
    (v) => {
      scheduleOnRN(placeMarker, v);
    },
    [progress],
  );

  const recentre = () => {
    if (mapRef.current) fit(mapRef.current);
  };
  const zoom = (by: 1 | -1) => {
    setMoved(true);
    if (by > 0) mapRef.current?.zoomIn({ duration: 220 });
    else mapRef.current?.zoomOut({ duration: 220 });
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: t.mapOutside }]}>
      {/* maplibre makes its container position: relative, so it gets a box of its own to fill. */}
      <View style={StyleSheet.absoluteFill}>
        <View ref={host} style={styles.host} />
      </View>
      {ready && (
        <View style={styles.overlay} pointerEvents="box-none">
          {showMarker && !!route && (
            <View
              pointerEvents="none"
              style={styles.float}
              ref={(n) => {
                markerNode.current = n as unknown as HTMLElement | null;
              }}>
              <RouteMarker emoji={marker} />
            </View>
          )}
          {pins.map((pin) => (
            <View
              key={pin.key}
              style={[styles.float, styles.fade]}
              ref={(n) => {
                if (n) pinNodes.current.set(pin.key, n as unknown as HTMLElement);
                return () => {
                  pinNodes.current.delete(pin.key);
                };
              }}>
              <Tap onPress={pin.onPress} disabled={!pin.onPress} scaleTo={0.94} accessibilityRole={pin.onPress ? 'button' : 'image'} accessibilityLabel={pin.label}>
                <PinBadge pin={pin} />
              </Tap>
            </View>
          ))}
          {you && (
            <View
              pointerEvents="none"
              style={styles.float}
              accessibilityLabel="You are here"
              ref={(n) => {
                youNode.current = n as unknown as HTMLElement | null;
              }}>
              <YouDot />
            </View>
          )}
        </View>
      )}
      {ready && (
        <MapControls top={padding.top + 10}>
          <MapButton icon="add" label="Zoom in" onPress={() => zoom(1)} />
          <MapButton icon="remove" label="Zoom out" onPress={() => zoom(-1)} />
          {moved && <MapButton icon="scan" label={route ? 'Back to the route' : 'Back to the start'} onPress={recentre} />}
          {onLocate && <MapButton icon="locate" label="Centre on me" active={!!you} busy={locating} onPress={onLocate} />}
        </MapControls>
      )}
      <MapCredit bottom={padding.bottom} />
    </View>
  );
}

const styles = StyleSheet.create({
  host: { width: '100%', height: '100%' },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, overflow: 'hidden' },
  float: { position: 'absolute', left: 0, top: 0 },
  fade: { transitionProperty: 'opacity', transitionDuration: '220ms' } as object,
});
