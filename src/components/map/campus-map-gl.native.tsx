/**
 * The campus map on phones (development and store builds): MapLibre Native drawing the same style
 * as the web, from the offline files shipped in the app (copied out of the bundle once per map
 * build into the documents folder, because MapLibre reads files, not bundled assets). Pins, "you" and
 * the travelling marker are view annotations. Expo Go has no MapLibre: CampusMapView never loads
 * this there and keeps the drawn map.
 */
import { Camera, GeoJSONSource, Layer, Map as MLMap, ViewAnnotation, type CameraRef, type LayerProps, type MapProps } from '@maplibre/maplibre-react-native';
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { Point } from '@/data/campus';
import { MAP_TILES } from '@/data/map-tiles';
import { boundsAround, campusBounds, fitCamera, fromLngLat, projectInBounds, toLngLat, type LngLatBounds, type Padding } from '@/lib/map/geo';
import { pointAlong } from '@/lib/map/live';
import { campusOverlay, endsData, highlightData, routeData } from '@/lib/map/overlay';
import { campusStyle, dynamicLayers, endLabelsLayer, LABELS_FROM, MAX_ZOOM } from '@/lib/map/style';
import { useTheme } from '@/theme/use-theme';

import { MAP_ASSETS } from './map-assets';
import { MapButton, MapControls, MapCredit } from './map-controls';
import { PinBadge, RouteMarker, visiblePins, YouDot } from './map-pin';
import type { GLMapProps, MapCamera } from './types';

type MapFiles = { tilesUrl: string; glyphsUrl: string };

let prepared: Promise<MapFiles> | undefined;

/** Copies the map files out of the app bundle (about 1.3 MB, once per map build) and clears older copies. */
function mapFiles(): Promise<MapFiles> {
  if (!prepared) {
    const run = (async () => {
      const name = `map-${MAP_TILES.build}`;
      const dir = new Directory(Paths.document, name);
      const done = new File(dir, 'ready');
      if (!done.exists) {
        dir.create({ intermediates: true, idempotent: true });
        for (const [path, mod] of Object.entries(MAP_ASSETS)) {
          const asset = await Asset.fromModule(mod).downloadAsync();
          if (!asset.localUri) throw new Error('A map file is missing from the app');
          const target = new File(dir, ...path.split('/'));
          target.parentDirectory.create({ intermediates: true, idempotent: true });
          if (target.exists) target.delete();
          await new File(asset.localUri).copy(target);
        }
        done.create();
      }
      for (const old of new Directory(Paths.document).list()) if (old instanceof Directory && /^map-\d{8}$/.test(old.name) && old.name !== name) old.delete();
      const root = dir.uri.replace(/\/$/, '');
      return { tilesUrl: `pmtiles://${root}/${MAP_TILES.file}`, glyphsUrl: `${root}/fonts/{fontstack}/{range}.pbf` };
    })();
    prepared = run;
    run.catch(() => {
      if (prepared === run) prepared = undefined;
    });
  }
  return prepared;
}

const PAN_LIMIT: LngLatBounds = [MAP_TILES.bounds[0] - 0.006, MAP_TILES.bounds[1] - 0.006, MAP_TILES.bounds[2] + 0.006, MAP_TILES.bounds[3] + 0.006];
const EASE_MS = 400;

function cameraBox(camera: MapCamera): { bounds: LngLatBounds; maxZoom: number } {
  if ('fit' in camera) return { bounds: camera.fit.length ? boundsAround(camera.fit, 30) : campusBounds(40), maxZoom: camera.maxZoom ?? 17.5 };
  return { bounds: boundsAround([camera.centre], 4), maxZoom: camera.zoom ?? 17 };
}

function roomyPadding(p: Padding, w: number, h: number): Padding {
  const fit = (a: number, b: number, total: number) => (total - a - b >= 120 ? [a, b] : [Math.min(a, total * 0.3), Math.min(b, total * 0.3)]);
  const [left, right] = fit(p.left, p.right, w);
  const [top, bottom] = fit(p.top, p.bottom, h);
  return { top: top + 24, right: right + 24, bottom: bottom + 24, left: left + 24 };
}

/** A style-spec layer as the native Layer component takes it (the source comes from its parent). */
const layerProps = (layer: ReturnType<typeof dynamicLayers>[number]) => ({ ...layer, source: undefined }) as unknown as LayerProps;

export default function CampusMapGL(props: GLMapProps) {
  const { route, from, to, fromLabel, toLabel, you, progress, marker, showMarker, pins, camera, padding, cooperative, onMapPress, onLocate, locating } = props;
  const t = useTheme();
  const cameraRef = useRef<CameraRef>(null);
  const latest = useRef(props);
  const zoomNow = useRef(15);
  const applied = useRef<string | null>(null);
  const [files, setFiles] = useState<MapFiles | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [shown, setShown] = useState<Set<string> | null>(null);
  const [moved, setMoved] = useState(false);
  const [markerAt, setMarkerAt] = useState<Point | null>(null);

  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    let alive = true;
    mapFiles().then(
      (f) => {
        if (alive) setFiles(f);
      },
      () => {
        if (alive) latest.current.onFailed();
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const routed = !!route && route.points.length > 1;
  const hiddenKey = routed ? [fromLabel ? from?.id : undefined, toLabel ? to?.id : undefined].filter(Boolean).join(',') : '';
  const style = useMemo(
    () =>
      files
        ? (campusStyle({
            theme: t,
            tilesUrl: files.tilesUrl,
            glyphsUrl: files.glyphsUrl,
            overlay: campusOverlay(MAP_TILES.bounds),
            hiddenPlaceLabels: hiddenKey ? hiddenKey.split(',') : [],
          }) as unknown as MapProps['mapStyle'])
        : null,
    [files, t, hiddenKey],
  );
  const layers = useMemo(() => dynamicLayers(t), [t]);
  const endLabels = useMemo(() => endLabelsLayer(t), [t]);

  const pts = route?.points;
  const routeGeo = useMemo(() => routeData(route), [route]);
  const endsGeo = useMemo(
    () => (pts && pts.length > 1 ? endsData(pts[0], pts[pts.length - 1], { start: fromLabel, end: toLabel }) : endsData()),
    [pts, fromLabel, toLabel],
  );
  const highlightGeo = useMemo(() => highlightData(from, to), [from, to]);

  /** The camera for the screen's request, worked out here so a spot's zoom and the panels both hold. */
  const target = (cam: MapCamera, pad: Padding) => {
    const box = cameraBox(cam);
    return fitCamera(box.bounds, size, roomyPadding(pad, size.w, size.h), box.maxZoom);
  };

  const padKey = `${padding.top},${padding.right},${padding.bottom},${padding.left}`;
  const camKey = `${camera.key}|${padKey}`;
  useEffect(() => {
    if (!files || !size.w || applied.current === camKey) return;
    const first = applied.current === null;
    const sameCamera = applied.current?.split('|')[0] === camera.key;
    applied.current = camKey;
    if (first || (sameCamera && moved)) return;
    const cam = target(latest.current.camera, latest.current.padding);
    cameraRef.current?.easeTo({ center: cam.center, zoom: cam.zoom, duration: EASE_MS });
    // `target` reads the latest props; the keys say when to move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camKey, camera.key, files, size.w, moved]);

  const placeMarker = (v: number) => {
    const line = latest.current.route?.points;
    if (line?.length) setMarkerAt(pointAlong(line, v));
  };
  useAnimatedReaction(
    () => progress?.get() ?? 0,
    (v, prev) => {
      // A few hundred updates a ride is plenty for a marker the size of a thumb.
      if (prev === null || Math.abs(v - prev) > 0.002 || v === 0 || v === 1) scheduleOnRN(placeMarker, v);
    },
    [progress],
  );

  const recentre = () => {
    const cam = target(latest.current.camera, latest.current.padding);
    setMoved(false);
    cameraRef.current?.easeTo({ center: cam.center, zoom: cam.zoom, duration: EASE_MS });
  };
  const zoom = (by: 1 | -1) => {
    setMoved(true);
    cameraRef.current?.zoomTo(Math.max(MAP_TILES.minZoom, Math.min(MAX_ZOOM, zoomNow.current + by)), { duration: 220 });
  };

  const initial = files && size.w ? target(camera, padding) : null;
  const visible = (key: string) => !shown || shown.has(key);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: t.mapOutside }]} onLayout={(e) => setSize({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })}>
      {style && initial && (
        <MLMap
          style={StyleSheet.absoluteFill}
          mapStyle={style}
          attribution={false}
          logo={false}
          compass={false}
          touchRotate={false}
          touchPitch={false}
          dragPan={!cooperative}
          androidView={cooperative ? 'texture' : 'surface'}
          accessibilityLabel={props.label}
          onPress={(e) => onMapPress?.(fromLngLat(e.nativeEvent.lngLat))}
          onDidFailLoadingMap={() => latest.current.onFailed()}
          onRegionDidChange={(e) => {
            const { bounds, zoom: z, userInteraction } = e.nativeEvent;
            zoomNow.current = z;
            if (userInteraction) setMoved(true);
            setShown(visiblePins(latest.current.pins, (pin) => projectInBounds(toLngLat(pin.point), bounds, size), size));
          }}>
          <Camera ref={cameraRef} initialViewState={{ center: initial.center, zoom: initial.zoom }} minZoom={MAP_TILES.minZoom} maxZoom={MAX_ZOOM} maxBounds={PAN_LIMIT} />
          <GeoJSONSource id="highlight" data={highlightGeo}>
            {layers
              .filter((l) => 'source' in l && l.source === 'highlight')
              .map((l) => (
                <Layer key={l.id} {...layerProps(l)} beforeId={LABELS_FROM} />
              ))}
          </GeoJSONSource>
          <GeoJSONSource id="route" data={routeGeo}>
            {layers
              .filter((l) => 'source' in l && l.source === 'route')
              .map((l) => (
                <Layer key={l.id} {...layerProps(l)} beforeId={LABELS_FROM} />
              ))}
          </GeoJSONSource>
          <GeoJSONSource id="ends" data={endsGeo}>
            {[
              ...layers.filter((l) => 'source' in l && l.source === 'ends').map((l) => <Layer key={l.id} {...layerProps(l)} beforeId={LABELS_FROM} />),
              <Layer key={endLabels.id} {...layerProps(endLabels)} />,
            ]}
          </GeoJSONSource>
          {pins
            .filter((pin) => visible(pin.key))
            .map((pin) => (
              <ViewAnnotation key={pin.key} id={`pin-${pin.key}`} lngLat={toLngLat(pin.point)} anchor="center" onPress={pin.onPress}>
                <View accessible accessibilityRole={pin.onPress ? 'button' : 'image'} accessibilityLabel={pin.label}>
                  <PinBadge pin={pin} />
                </View>
              </ViewAnnotation>
            ))}
          {showMarker && !!route && markerAt && (
            <ViewAnnotation id="route-marker" lngLat={toLngLat(markerAt)} anchor="center">
              <RouteMarker emoji={marker} />
            </ViewAnnotation>
          )}
          {you && (
            <ViewAnnotation id="you" lngLat={toLngLat(you)} anchor="center">
              <View accessible accessibilityLabel="You are here">
                <YouDot />
              </View>
            </ViewAnnotation>
          )}
        </MLMap>
      )}
      {style && (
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
