/**
 * The campus map every screen uses: a real map (MapLibre on OpenStreetMap, offline tiles shipped in
 * the app) where it can run, and the drawn map everywhere else — thumbnails, Expo Go (no MapLibre),
 * browsers without WebGL, or a GL start that failed. Same props as CampusMap, plus the map tab's
 * extras (pins, camera, padding for panels, "centre on me").
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { lazy, Suspense, useState, type ComponentProps } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { CampusMap } from '@/components/campus-map';
import { dropSpots, places, type Point } from '@/data/campus';
import type { Padding } from '@/lib/map/geo';
import { chooseRenderer } from '@/lib/map/renderer';
import { useTheme } from '@/theme/use-theme';

import type { MapCamera, MapPin } from './types';

const CampusMapGL = lazy(() => import('./campus-map-gl'));

type DrawnProps = ComponentProps<typeof CampusMap>;

export type CampusMapViewProps = DrawnProps & {
  /** Pins on top of the places (the live layer, search results). */
  pins?: MapPin[];
  /** Pin the campus places (default on; the map tab draws its own). */
  placePins?: boolean;
  /** Where to look; by default the route, the focus, the destination or the whole campus. */
  camera?: MapCamera;
  /** Space covered by panels, so the camera keeps the selection clear of them. */
  padding?: Padding;
  /** Fill the parent instead of keeping `aspectRatio` (the full-screen map tab). */
  fill?: boolean;
  onMapPress?: (p: Point) => void;
  onLocate?: () => void;
  locating?: boolean;
  /** Names for the route's ends when they aren't places (your location, a building). */
  endLabels?: { from?: string; to?: string };
};

const NO_PADDING: Padding = { top: 0, right: 0, bottom: 0, left: 0 };
const DROP_PLACES = new Set(dropSpots.map((d) => d.placeId));
const expoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let webgl: boolean | undefined;
/** Whether this browser can make a WebGL context (asked once). */
function hasWebGL() {
  if (webgl === undefined) {
    try {
      const canvas = document.createElement('canvas');
      webgl = !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

const pointKey = (p?: Point) => (p ? `${Math.round(p.x)},${Math.round(p.y)}` : '');

export function CampusMapView(props: CampusMapViewProps) {
  const { pins = [], placePins = true, camera, padding = NO_PADDING, fill = false, onMapPress, onLocate, locating, endLabels, ...drawn } = props;
  const { route, from, to, you, progress, marker = '🚶🏾', showMarker = false, interactive = true, focus, aspectRatio = 1.2, label, onPlacePress } = drawn;
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const renderer = chooseRenderer({ platform: Platform.OS, expoGo, webgl: Platform.OS === 'web' ? hasWebGL() : false, interactive, failed });

  if (renderer === 'drawn') {
    if (!fill) return <CampusMap {...drawn} />;
    return <FilledDrawnMap {...drawn} />;
  }

  const pts = route?.points;
  const hasRoute = !!pts && pts.length > 1;
  const placeList: MapPin[] = placePins
    ? places
        .filter((p) => !(hasRoute && (p.id === to?.id || p.id === from?.id)))
        .map((p) => {
          const landmark = p.kind === 'landmark' || p.kind === 'gate';
          const base = p.kind === 'hostel' || p.kind === 'food' ? 60 : p.kind === 'academic' ? 50 : landmark ? 45 : 40;
          return {
            key: `place:${p.id}`,
            point: p,
            emoji: p.emoji,
            label: p.name,
            tone: 'place' as const,
            selected: p.id === to?.id,
            unsure: p.confirm === 'spot' || p.confirm === 'both',
            dot: DROP_PLACES.has(p.id),
            priority: base + (DROP_PLACES.has(p.id) ? 5 : 0),
            onPress: onPlacePress ? () => onPlacePress(p) : undefined,
          };
        })
    : [];

  // The drawn map's view rules: the focus, else the route, else the destination, else the campus.
  // When picking, choosing a place mustn't move the map, so the choice isn't part of the key.
  const first = pts?.[0];
  const last = pts?.[pts.length - 1];
  const view: MapCamera =
    camera ??
    (focus
      ? { key: `focus:${pointKey(focus)}`, centre: focus, zoom: 16.5 }
      : hasRoute
        ? { key: `route:${pts.length}:${pointKey(first)}>${pointKey(last)}`, fit: pts, maxZoom: 17.5 }
        : to && !onPlacePress
          ? { key: `to:${to.id}`, centre: to, zoom: 17 }
          : { key: 'campus', fit: [] });

  const map = (
    <Suspense fallback={null}>
      <CampusMapGL
        route={route}
        from={from}
        to={to}
        fromLabel={hasRoute ? (endLabels?.from ?? from?.name) : undefined}
        toLabel={hasRoute ? (endLabels?.to ?? to?.name) : undefined}
        you={you}
        progress={progress}
        marker={marker}
        showMarker={showMarker}
        pins={[...placeList, ...pins]}
        camera={view}
        padding={padding}
        label={label ?? 'Campus map'}
        cooperative={!fill}
        onMapPress={onMapPress}
        onLocate={onLocate}
        locating={locating}
        onFailed={() => setFailed(true)}
      />
    </Suspense>
  );

  return <View style={[fill ? StyleSheet.absoluteFill : [styles.wrap, { aspectRatio }], { backgroundColor: t.mapOutside }]}>{map}</View>;
}

/** The drawn map filling its parent: it keeps an aspect ratio, so give it the parent's. */
function FilledDrawnMap(props: DrawnProps) {
  const [ratio, setRatio] = useState<number | null>(null);
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) setRatio(width / height);
      }}>
      {ratio !== null && <CampusMap {...props} aspectRatio={ratio} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', overflow: 'hidden' },
});
