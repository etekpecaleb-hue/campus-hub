import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Linking, Platform, StyleSheet, Text as RNText, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, useExclusiveGestures, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, G, Path, Polyline, Text as SvgText } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon, type IconName } from '@/components/ui/icon';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { AREA, AREA_JUNCTIONS, AREA_PLACES, AREA_ROAD_NAMES, AREA_ROADS, type AreaPlaceKind } from '@/data/campus-area';
import { BUILDINGS, GEO } from '@/data/campus-geo';
import { campus, dropSpots, places, type Place, type Point } from '@/data/campus';
import {
  BLOCK_ZOOM,
  clampView,
  DRAWN_ROAD_STYLE,
  drawnLayers,
  fitView,
  K_MAX,
  kMin,
  mapLayers,
  neighbourhoodShows,
  osmBuildingNames,
  placeWithoutOverlap,
  ROAD_STYLE,
  roadNames,
  textWidth,
  toScreen,
  type MapVariant,
  type MapView,
  type Placeable,
} from '@/lib/campus-map';
import type { Walk } from '@/lib/walk';
import { fonts } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Props = {
  /** A walking route to draw (from `walkRoute`). */
  route?: Walk;
  /** Where the route starts and the place it leads to; both are highlighted, the destination most. */
  from?: Place;
  to?: Place;
  /** The "you're here" dot. */
  you?: Point;
  /** 0 → 1 along the route; moves `marker` (a runner on their way). */
  progress?: SharedValue<number>;
  marker?: string;
  showMarker?: boolean;
  /** Pan and zoom. Off for thumbnails such as chat cards. */
  interactive?: boolean;
  /** Centre on this spot instead of fitting the route. */
  focus?: Point;
  /** Width ÷ height. */
  aspectRatio?: number;
  /** What screen readers hear. */
  label?: string;
  /** Tap a place's marker to choose it (the location picker). `to` then shows the choice without moving the map. */
  onPlacePress?: (place: Place) => void;
  /** The simple drawn map (default) or every footprint as mapped; interactive maps can switch. */
  variant?: MapVariant;
};

const DESTINATION_SIZE = 16;
const MARKER = 38;
const isWeb = Platform.OS === 'web';
/** Phones scroll the page with one finger, so an inline map moves with two (pinch, or two-finger drag). */
const PAN_POINTERS = isWeb ? 1 : 2;
const EASE = { duration: 220, easing: Easing.out(Easing.quad) };

const DROP_PLACES = new Set(dropSpots.map((d) => d.placeId));

/**
 * The campus map: Rivers State University from OpenStreetMap, drawn in Campus Hub's colours.
 * It pans and zooms (pinch or two-finger drag on phones; drag, Ctrl + scroll and the buttons on the
 * web), names buildings as you zoom in, and draws walking routes with a marker that can travel along
 * them. While a gesture runs the drawing just moves and scales; when it ends the map redraws sharp
 * at the new zoom with labels to suit.
 */
export function CampusMap({ route, from, to, you, progress, marker = '🚶🏾', showMarker = false, interactive = true, focus, aspectRatio = 1.2, label, onPlacePress, variant: initialVariant = 'drawn' }: Props) {
  const t = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { w, h } = size;
  const ready = w > 0 && h > 0;
  const pad = interactive ? Math.round(Math.max(w, h) * 0.5) : 0;
  const picking = !!onPlacePress;
  const [variant, setVariant] = useState<MapVariant>(initialVariant);
  // Interactive maps can zoom out to the 5 km neighbourhood; thumbnails stay on campus.
  const wide = interactive;
  const bounds = wide ? AREA.bounds : { x0: 0, y0: 0, x1: GEO.width, y1: GEO.height };

  // The view: fitted to the route (or the focus) until someone moves the map. When picking, choosing
  // a place mustn't move the map, so the choice isn't part of the key.
  const pts = route?.points;
  const first = pts?.[0];
  const last = pts?.[pts.length - 1];
  const fitKey = `${w}x${h}|${focus ? `${focus.x},${focus.y}` : ''}|${pts?.length ?? 0}:${first?.x},${first?.y}>${last?.x},${last?.y}|${picking ? '' : (to?.id ?? '')}`;
  const [moved, setMoved] = useState<{ key: string; view: MapView; seq: number } | null>(null);
  const home: MapView = !ready
    ? { cx: 0, cy: 0, k: 1 }
    : focus
      ? clampView({ cx: focus.x, cy: focus.y, k: 0.9 }, w, h, wide)
      : pts && pts.length > 1
        ? fitView(pts, w, h, 44, 2.4, wide)
        : to && !picking
          ? clampView({ cx: to.x, cy: to.y, k: 1.3 }, w, h, wide)
          : fitView([], w, h, 44, 2.4, wide);
  const view = moved && moved.key === fitKey ? moved.view : home;
  const seq = moved?.seq ?? 0;

  // Live gesture transform (screen pixels around the centre), and the drawn view for worklets.
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const sc = useSharedValue(1);
  const vx = useSharedValue(view.cx);
  const vy = useSharedValue(view.cy);
  const vk = useSharedValue(view.k);
  const panning = useSharedValue(false);
  const pinching = useSharedValue(false);

  // Once React has drawn the new view, drop the temporary transform in the same frame.
  useLayoutEffect(() => {
    vx.set(view.cx);
    vy.set(view.cy);
    vk.set(view.k);
    tx.set(0);
    ty.set(0);
    sc.set(1);
  }, [view.cx, view.cy, view.k, seq, vx, vy, vk, tx, ty, sc]);

  const commit = (cx: number, cy: number, k: number) => {
    setMoved((m) => ({ key: fitKey, view: clampView({ cx, cy, k }, w, h, wide), seq: (m?.seq ?? 0) + 1 }));
  };

  const lo = ready ? kMin(w, h, wide) : 0.01;
  const { x0: bx0, y0: by0, x1: bx1, y1: by1 } = bounds;

  /** Turns the gesture transform into a new view and hands it to React. */
  const settle = () => {
    'worklet';
    if (sc.get() === 1 && tx.get() === 0 && ty.get() === 0) return;
    const k = vk.get() * sc.get();
    scheduleOnRN(commit, vx.get() - tx.get() / k, vy.get() - ty.get() / k, k);
  };

  /** Keeps the middle of the screen over the map while moving (the centre stays within the map's extent). */
  const clampMove = (x: number, y: number, s: number) => {
    'worklet';
    const k = vk.get() * s;
    return [Math.min((vx.get() - bx0) * k, Math.max((vx.get() - bx1) * k, x)), Math.min((vy.get() - by0) * k, Math.max((vy.get() - by1) * k, y))] as const;
  };

  /** Scale by `factor` around a point (screen pixels from the centre), straight away. */
  const zoomAt = (factor: number, fx: number, fy: number) => {
    'worklet';
    const s0 = sc.get();
    const s1 = Math.min(K_MAX / vk.get(), Math.max(lo / vk.get(), s0 * factor));
    const f = s1 / s0;
    const [x, y] = clampMove(fx - f * (fx - tx.get()), fy - f * (fy - ty.get()), s1);
    tx.set(x);
    ty.set(y);
    sc.set(s1);
  };

  /** The same, eased over 220 ms, then settled. */
  const zoomSmooth = (factor: number, fx: number, fy: number) => {
    'worklet';
    const s0 = sc.get();
    const s1 = Math.min(K_MAX / vk.get(), Math.max(lo / vk.get(), s0 * factor));
    if (s1 === s0) return;
    const f = s1 / s0;
    const x = fx - f * (fx - tx.get());
    const y = fy - f * (fy - ty.get());
    const k = vk.get() * s1;
    const cx = vx.get() - x / k;
    const cy = vy.get() - y / k;
    tx.set(withTiming(x, EASE));
    ty.set(withTiming(y, EASE));
    sc.set(
      withTiming(s1, EASE, (done) => {
        if (done) scheduleOnRN(commit, cx, cy, k);
      }),
    );
  };

  const pan = usePanGesture({
    enabled: interactive,
    minPointers: PAN_POINTERS,
    onActivate: () => {
      'worklet';
      panning.set(true);
    },
    onUpdate: (e) => {
      'worklet';
      const [x, y] = clampMove(tx.get() + e.changeX, ty.get() + e.changeY, sc.get());
      tx.set(x);
      ty.set(y);
    },
    onFinalize: () => {
      'worklet';
      if (!panning.get()) return;
      panning.set(false);
      if (!pinching.get()) settle();
    },
  });
  const pinch = usePinchGesture({
    enabled: interactive,
    onActivate: () => {
      'worklet';
      pinching.set(true);
    },
    onUpdate: (e) => {
      'worklet';
      zoomAt(e.scaleChange, e.focalX - w / 2, e.focalY - h / 2);
    },
    onFinalize: () => {
      'worklet';
      if (!pinching.get()) return;
      pinching.set(false);
      if (!panning.get()) settle();
    },
  });
  const doubleTap = useTapGesture({
    enabled: interactive,
    numberOfTaps: 2,
    onActivate: (e) => {
      'worklet';
      zoomSmooth(2, e.x - w / 2, e.y - h / 2);
    },
  });

  /** A tap when picking: the place marker nearest the finger, within reach, is chosen. */
  const pickAt = (x: number, y: number, ttx: number, tty: number, s: number) => {
    let best: Place | undefined;
    let bestD = 28;
    for (const p of places) {
      const sp = toScreen(p, view, w, h);
      const d = Math.hypot((sp.x - w / 2) * s + ttx + w / 2 - x, (sp.y - h / 2) * s + tty + h / 2 - y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) onPlacePress?.(best);
  };
  const tap = useTapGesture({
    enabled: interactive && picking,
    numberOfTaps: 1,
    onActivate: (e) => {
      'worklet';
      scheduleOnRN(pickAt, e.x, e.y, tx.get(), ty.get(), sc.get());
    },
  });
  const taps = useExclusiveGestures(doubleTap, tap);
  const gesture = useSimultaneousGestures(pan, pinch, taps);

  // Web: Ctrl/⌘ + scroll (and trackpad pinches, which arrive as Ctrl + wheel) zoom; a plain scroll
  // still scrolls the page, with a hint. The listener is added once and calls the latest handlers.
  const hostRef = useRef<ComponentRef<typeof View>>(null);
  const wheel = useRef({ zoomAt, settle });
  useLayoutEffect(() => {
    wheel.current = { zoomAt, settle };
  });
  const [wheelHint, setWheelHint] = useState(false);
  useEffect(() => {
    if (!isWeb || !interactive) return;
    const el = hostRef.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        setWheelHint(true);
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => setWheelHint(false), 1400);
        return;
      }
      e.preventDefault();
      const r = el.getBoundingClientRect();
      wheel.current.zoomAt(Math.exp(-e.deltaY * 0.004), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => wheel.current.settle(), 160);
    };
    // The drawing is larger than the box (so a drag has map to reveal), which makes the box
    // scrollable by the browser itself — focus, find-in-page or a drag-select would shift it.
    const onScroll = () => {
      if (el.scrollLeft || el.scrollTop) {
        el.scrollLeft = 0;
        el.scrollTop = 0;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', onScroll);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', onScroll);
      clearTimeout(settleTimer);
      clearTimeout(hintTimer);
    };
  }, [interactive]);

  const layerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { translateY: ty.get() }, { scale: sc.get() }],
  }));

  // Overlays (runner, "you're here") ride the layer but keep their size while it scales.
  const lens = pts ? pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y)) : [];
  const total = lens.reduce((a, b) => a + b, 0);
  const markerStyle = useAnimatedStyle(() => {
    if (!pts || !pts.length) return { opacity: 0 };
    let d = (progress?.get() ?? 0) * total;
    let x = pts[pts.length - 1].x;
    let y = pts[pts.length - 1].y;
    for (let i = 0; i < lens.length; i++) {
      if (d <= lens[i]) {
        const f = lens[i] === 0 ? 0 : d / lens[i];
        x = pts[i].x + (pts[i + 1].x - pts[i].x) * f;
        y = pts[i].y + (pts[i + 1].y - pts[i].y) * f;
        break;
      }
      d -= lens[i];
    }
    return {
      transform: [{ translateX: (x - vx.get()) * vk.get() + w / 2 - MARKER / 2 }, { translateY: (y - vy.get()) * vk.get() + h / 2 - MARKER / 2 }, { scale: 1 / sc.get() }],
    };
  });
  const youStyle = useAnimatedStyle(() => {
    if (!you) return { opacity: 0 };
    return {
      transform: [{ translateX: (you.x - vx.get()) * vk.get() + w / 2 - DESTINATION_SIZE / 2 }, { translateY: (you.y - vy.get()) * vk.get() + h / 2 - DESTINATION_SIZE / 2 }, { scale: 1 / sc.get() }],
    };
  });

  const recentre = () => setMoved(null);
  const isMoved = !!moved && moved.key === fitKey;

  const a11y = { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label ?? (to ? `Campus map showing ${to.name}` : 'Campus map') };

  return (
    <View
      ref={hostRef}
      style={[styles.wrap, { aspectRatio, backgroundColor: t.mapOutside }]}
      onLayout={(e) => setSize({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })}>
      {ready &&
        (interactive ? (
          <GestureHandlerRootView style={StyleSheet.absoluteFill}>
            <GestureDetector gesture={gesture}>
              <Animated.View style={StyleSheet.absoluteFill} collapsable={false} {...a11y}>
                <Animated.View style={[StyleSheet.absoluteFill, layerStyle]}>
                  <MapDrawing view={view} w={w} h={h} pad={pad} route={route} from={from} to={to} you={you} markerAtEnd={showMarker} variant={variant} wide={wide} />
                  {you && (
                    <Animated.View pointerEvents="none" style={[styles.you, youStyle]}>
                      <YouDot color={t.info} ring={t.surfaceSolid} />
                    </Animated.View>
                  )}
                  {showMarker && pts && (
                    <Animated.View pointerEvents="none" style={[styles.marker, { backgroundColor: t.surfaceSolid, borderColor: t.primary }, markerStyle]}>
                      <RNText style={{ fontSize: 19 }}>{marker}</RNText>
                    </Animated.View>
                  )}
                </Animated.View>
              </Animated.View>
            </GestureDetector>
          </GestureHandlerRootView>
        ) : (
          <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11y}>
            <MapDrawing view={view} w={w} h={h} pad={0} route={route} from={from} to={to} you={you} variant={variant} wide={false} />
            {you && (
              <Animated.View style={[styles.you, youStyle]}>
                <YouDot color={t.info} ring={t.surfaceSolid} />
              </Animated.View>
            )}
          </View>
        ))}

      {interactive && ready && (
        <View style={styles.controls}>
          <MapButton icon="add" label="Zoom in" onPress={() => zoomSmooth(2, 0, 0)} />
          <MapButton icon="remove" label="Zoom out" onPress={() => zoomSmooth(0.5, 0, 0)} />
          {isMoved && <MapButton icon="scan" label={route ? 'Back to the route' : 'Back to the start'} onPress={recentre} />}
          <MapButton icon="map" label={variant === 'drawn' ? 'Show every building as mapped' : 'Show the simple map'} active={variant === 'detailed'} onPress={() => setVariant(variant === 'drawn' ? 'detailed' : 'drawn')} />
        </View>
      )}
      {wheelHint && (
        <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(220)} pointerEvents="none" style={[styles.hint, { backgroundColor: t.glassThick }]}>
          <RNText style={[styles.hintText, { color: t.text }]}>{isMac() ? '⌘' : 'Ctrl'} + scroll to zoom the map</RNText>
        </Animated.View>
      )}
      <Tap
        scaleTo={1}
        onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright')}
        accessibilityRole="link"
        accessibilityLabel="Map data © OpenStreetMap contributors"
        style={[styles.credit, { backgroundColor: t.glassThick }]}>
        <RNText style={[styles.creditText, { color: t.textMuted }]}>© OpenStreetMap contributors</RNText>
      </Tap>
    </View>
  );
}

const isMac = () => isWeb && typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

function MapButton({ icon, label, onPress, active = false }: { icon: IconName; label: string; onPress: () => void; active?: boolean }) {
  const t = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      aria-selected={active}
      hitSlop={4}
      style={[styles.button, { backgroundColor: active ? t.primarySoft : t.glassThick, borderColor: active ? t.primary : t.glassBorder }]}>
      <Icon name={icon} size={17} color={active ? 'primary' : 'text'} />
    </Tap>
  );
}

function YouDot({ color, ring }: { color: string; ring: string }) {
  return (
    <View style={[styles.youRing, { backgroundColor: ring }]}>
      <PulseDot color={color} size={DESTINATION_SIZE - 6} />
    </View>
  );
}

/** Neighbourhood places get an icon each; neighbourhood names (`area`) are labels only. */
const AREA_ICON: Record<Exclude<AreaPlaceKind, 'area'>, string> = { bus: '🚌', market: '🛒', shop: '🛍️', hospital: '🏥', bank: '🏦', lodge: '🛏️' };
const AREA_PRIORITY: Record<AreaPlaceKind, number> = { hospital: 34, bus: 33, market: 32, lodge: 31, bank: 30, shop: 29, area: 26 };
/** Neighbourhood road widths in screen pixels: trunk, primary, secondary, tertiary. */
const AREA_ROAD_PX = [4.5, 3.4, 2.4, 1.6];
const ZONES = ['plain', 'academic', 'hostel', 'office', 'food'] as const;

type DrawingProps = {
  view: MapView;
  w: number;
  h: number;
  pad: number;
  route?: Walk;
  from?: Place;
  to?: Place;
  you?: Point;
  markerAtEnd?: boolean;
  variant: MapVariant;
  /** Draw the 5 km neighbourhood when zoomed out far enough. */
  wide: boolean;
};

/** Everything on the map at one zoom: the ground, buildings, paths, the route, markers and labels. */
function MapDrawing({ view, w, h, pad, route, from, to, you, markerAtEnd = false, variant, wide }: DrawingProps) {
  const t = useTheme();
  const L = mapLayers();
  const D = drawnLayers();
  const { k } = view;
  const drawn = variant === 'drawn';
  const area = wide && neighbourhoodShows(k, w);
  // Far out, the campus is a few dozen pixels: just its name, not its places.
  const compact = area && GEO.width * k < 150;
  const px = (n: number) => n / k; // screen pixels → map metres
  const W = w + 2 * pad;
  const H = h + 2 * pad;
  const viewBox = `${view.cx - W / 2 / k} ${view.cy - H / 2 / k} ${W / k} ${H / k}`;
  const style = drawn ? DRAWN_ROAD_STYLE : ROAD_STYLE;
  const roadWidth = (i: number) => Math.max(style[i].metres, px(style[i].minPx));
  const zoneFill = { plain: t.mapBuilding, academic: t.mapZoneAcademic, hostel: t.mapZoneHostel, office: t.mapZoneOffice, food: t.mapZoneFood };
  const highlight = new Map<string, string>();
  if (from) highlight.set(from.osm, t.primary);
  if (to) highlight.set(to.osm, t.violet);

  // What gets a marker or a label at this zoom — the destination first, then the busiest places.
  const items: (Placeable & { kind: 'marker' | 'label'; draw: () => ReactNode })[] = [];
  const start = route?.points[0];
  const end = route?.points[route.points.length - 1] ?? (to ? to.door : undefined);
  const screen = (p: Point) => toScreen(p, view, w, h);
  const halo = t.mapLand;
  /** A label centred `dy` px below `p`; `keepInside` slides it back into the box if it would be cut off. */
  const labelAt = (key: string, p: Point, text: string, size: number, colour: string, priority: number, dy = 0, weight: string = fonts.bold, keepInside = false) => {
    const s = screen(p);
    const tw = textWidth(text, size);
    let sx = s.x;
    let sy = s.y + dy;
    if (keepInside) {
      // Inside the box, and above the OpenStreetMap credit along the bottom.
      sx = Math.min(w - tw / 2 - 6, Math.max(tw / 2 + 6, sx));
      sy = Math.min(h - size - 16, Math.max(size, sy));
    }
    const x = view.cx + (sx - w / 2) / k;
    const y = view.cy + (sy + size * 0.35 - h / 2) / k;
    items.push({
      key: `${key}:label`,
      kind: 'label',
      x: sx,
      y: sy,
      w: tw,
      h: size * 1.35,
      priority,
      draw: () => (
        <G key={`${key}:label`}>
          <SvgText x={x} y={y} fontSize={px(size)} fontFamily={weight} textAnchor="middle" stroke={halo} strokeWidth={px(3)} strokeLinejoin="round" fill={halo}>
            {text}
          </SvgText>
          <SvgText x={x} y={y} fontSize={px(size)} fontFamily={weight} textAnchor="middle" fill={colour}>
            {text}
          </SvgText>
        </G>
      ),
    });
  };
  /** A round icon marker; a dashed ring when its spot isn't confirmed. */
  const markerAt = (key: string, p: Point, emoji: string, r: number, priority: number, opts: { unsure?: boolean; drop?: boolean } = {}) => {
    const s = screen(p);
    items.push({
      key,
      kind: 'marker',
      x: s.x,
      y: s.y,
      w: r * 2 + 2,
      h: r * 2 + 2,
      priority,
      draw: () => (
        <G key={key}>
          <Circle cx={p.x} cy={p.y} r={px(r)} fill={t.surfaceSolid} stroke={opts.unsure ? t.textFaint : t.mapBuildingEdge} strokeWidth={px(1.2)} strokeDasharray={opts.unsure ? [px(2.5), px(2)] : undefined} />
          <SvgText x={p.x} y={p.y + px(r * 0.4)} fontSize={px(r * 1.1)} textAnchor="middle">
            {emoji}
          </SvgText>
          {opts.drop && <Circle cx={p.x + px(r * 0.75)} cy={p.y - px(r * 0.75)} r={px(3)} fill={t.primary} stroke={t.surfaceSolid} strokeWidth={px(1)} />}
        </G>
      ),
    });
  };

  // Campus places. The drawn map labels them sooner and larger, and always shows landmarks and gates.
  for (const p of compact ? [] : places) {
    const isTo = p.id === to?.id;
    const isFrom = p.id === from?.id;
    if (isTo || isFrom) {
      // Above the destination pin (clear of a runner arriving on it); below the start.
      const at = (isTo ? end : start) ?? p.door;
      const above = -((markerAtEnd ? MARKER : DESTINATION_SIZE) / 2 + 11);
      labelAt(p.id, at, p.name, 12, isTo ? t.violet : t.primary, isTo ? 1000 : 900, isTo ? above : 21, fonts.extrabold, true);
      continue;
    }
    const landmark = p.kind === 'landmark' || p.kind === 'gate';
    const base = p.kind === 'hostel' || p.kind === 'food' ? 60 : p.kind === 'academic' ? 50 : drawn && landmark ? 55 : 40;
    const r = drawn ? 11 : 10;
    markerAt(p.id, p, p.emoji, r, base + (DROP_PLACES.has(p.id) ? 5 : 0), { unsure: p.confirm === 'spot' || p.confirm === 'both', drop: DROP_PLACES.has(p.id) });
    if (k >= (drawn ? 0.45 : 0.85)) labelAt(p.id, p, p.name, drawn ? 11.5 : 10.5, drawn ? t.text : t.textMuted, base - 0.5, r + 9);
  }
  if (k >= 1.6) for (const b of osmBuildingNames()) labelAt(b.key, b, b.name, 9.5, t.textMuted, 20, 0, fonts.semibold);
  const roadLabel = (key: string, r: { name: string; x: number; y: number; angle: number }, size: number, priority: number) => {
    const s = screen(r);
    items.push({
      key,
      kind: 'label',
      x: s.x,
      y: s.y,
      w: textWidth(r.name, size),
      h: size + 3,
      priority,
      draw: () => (
        <G key={key} transform={`rotate(${r.angle} ${r.x} ${r.y})`}>
          <SvgText x={r.x} y={r.y + px(size * 0.35)} fontSize={px(size)} fontFamily={fonts.semibold} textAnchor="middle" fill={halo} stroke={halo} strokeWidth={px(2.5)} strokeLinejoin="round">
            {r.name}
          </SvgText>
          <SvgText x={r.x} y={r.y + px(size * 0.35)} fontSize={px(size)} fontFamily={fonts.semibold} textAnchor="middle" fill={t.textFaint}>
            {r.name}
          </SvgText>
        </G>
      ),
    });
  };
  if (k >= 1.9) for (const r of roadNames()) roadLabel(`road:${r.name}`, r, 9, 10);

  // The neighbourhood: main roads, junctions, named places and neighbourhood names.
  if (area) {
    // The campus's name along its bottom edge, so it never covers the places, the route or the pins.
    labelAt('campus', { x: GEO.width / 2, y: GEO.height }, campus.name, 12, t.primary, 1500, 4, fonts.extrabold, true);
    for (const r of AREA_ROAD_NAMES) if (r.rank <= 1 || k >= 0.1) roadLabel(`aroad:${r.name}`, r, r.rank <= 1 ? 10 : 9, 28 - r.rank * 3);
    for (const p of AREA_PLACES) {
      if (p.kind === 'area') {
        labelAt(`area:${p.name}`, p, p.name.toUpperCase(), 9.5, t.textFaint, AREA_PRIORITY.area, 0, fonts.bold);
        continue;
      }
      markerAt(`a:${p.kind}:${p.name}:${p.x}`, p, AREA_ICON[p.kind], 9, AREA_PRIORITY[p.kind]);
      if (k >= 0.12) labelAt(`a:${p.kind}:${p.name}:${p.x}`, p, p.name, 9.5, t.textMuted, AREA_PRIORITY[p.kind] - 0.5, 18);
    }
  }

  // The route's ends and "you" are always drawn, so nothing else may sit on them.
  const fixed: Placeable[] = [];
  const ends = route?.points.length ? [route.points[0], route.points[route.points.length - 1]] : [];
  for (const [i, e] of [...ends, ...(you ? [you] : [])].entries()) {
    const s = screen(e);
    fixed.push({ key: `fixed:${i}`, x: s.x, y: s.y, w: 18, h: 18, priority: 2000 });
  }
  const shown = placeWithoutOverlap([...fixed, ...items], { x0: -pad, y0: -pad, x1: w + pad, y1: h + pad });

  const routeLine = route && route.points.length > 1 ? route.points.map((p) => `${p.x},${p.y}`).join(' ') : undefined;
  const youAt = (p?: Point) => !!you && !!p && Math.hypot(you.x - p.x, you.y - p.y) < 1;

  return (
    <Svg width={W} height={H} viewBox={viewBox} style={{ position: 'absolute', left: -pad, top: -pad }}>
      {area && (
        <G>
          {[3, 2, 1, 0].map((i) => (AREA_ROADS[i] ? <Path key={`ac${i}`} d={AREA_ROADS[i]} fill="none" stroke={t.mapRoadEdge} strokeWidth={px(AREA_ROAD_PX[i] + 1.6)} strokeLinecap="round" strokeLinejoin="round" /> : null))}
          {[3, 2, 1, 0].map((i) => (AREA_ROADS[i] ? <Path key={`ar${i}`} d={AREA_ROADS[i]} fill="none" stroke={t.mapRoad} strokeWidth={px(AREA_ROAD_PX[i])} strokeLinecap="round" strokeLinejoin="round" /> : null))}
          {k >= 0.05 &&
            Array.from({ length: AREA_JUNCTIONS.length / 2 }, (_, i) => (
              <Circle key={`j${i}`} cx={AREA_JUNCTIONS[i * 2]} cy={AREA_JUNCTIONS[i * 2 + 1]} r={px(2.4)} fill={t.surfaceSolid} stroke={t.mapRoadEdge} strokeWidth={px(1.2)} />
            ))}
        </G>
      )}
      <Path d={L.outline} fill={t.mapLand} />
      <Path d={L.areas.wetland} fill={t.mapGreen} opacity={0.6} />
      <Path d={L.areas.green} fill={t.mapGreen} />
      <Path d={L.areas.parking} fill={t.mapParking} />
      <Path d={L.areas.pitch} fill={t.mapPitch} />
      <Path d={L.areas.water} fill={t.mapWater} />
      {L.outside.map((d, i) => (d ? <Path key={`o${i}`} d={d} fill="none" stroke={t.mapRoad} strokeWidth={roadWidth(i)} strokeLinecap="round" strokeLinejoin="round" /> : null))}
      {[0, 1].map((i) => (L.roads[i] ? <Path key={`c${i}`} d={L.roads[i]} fill="none" stroke={t.mapRoadEdge} strokeWidth={roadWidth(i) + px(1.6)} strokeLinecap="round" strokeLinejoin="round" /> : null))}
      {[2, 1, 0].map((i) => (L.roads[i] ? <Path key={`r${i}`} d={L.roads[i]} fill="none" stroke={t.mapRoad} strokeWidth={roadWidth(i)} strokeLinecap="round" strokeLinejoin="round" /> : null))}
      <Path d={L.roads[3]} fill="none" stroke={t.mapCovered} strokeWidth={roadWidth(3)} strokeLinecap="round" strokeLinejoin="round" />
      <Path d={L.roads[4]} fill="none" stroke={t.mapRoad} strokeWidth={roadWidth(4)} strokeDasharray={[px(3), px(3)]} strokeLinecap="round" />
      {drawn ? (
        ZONES.map((zone) =>
          D[zone].map((d, size) => (d && k >= BLOCK_ZOOM[size] ? <Path key={`${zone}${size}`} d={d} fill={zoneFill[zone]} stroke={t.mapBuildingEdge} strokeWidth={px(0.8)} strokeLinejoin="round" /> : null)),
        )
      ) : (
        <>
          <Path d={L.plain} fill={t.mapBuilding} fillRule="evenodd" stroke={t.mapBuildingEdge} strokeWidth={px(0.8)} />
          <Path d={L.known} fill={t.mapBuildingKnown} fillRule="evenodd" stroke={t.mapBuildingEdge} strokeWidth={px(0.8)} />
        </>
      )}
      {BUILDINGS.filter((b) => highlight.has(b.id)).map((b) => (
        <Path key={b.id} d={drawn ? (b.block ?? b.d) : b.d} fill={highlight.get(b.id)} fillOpacity={0.3} fillRule="evenodd" stroke={highlight.get(b.id)} strokeWidth={px(1.8)} strokeLinejoin="round" />
      ))}
      {area ? (
        // Zoomed out: the campus stands out against the neighbourhood.
        <Path d={L.outline} fill={t.primary} fillOpacity={0.08} stroke={t.primary} strokeWidth={px(2)} strokeLinejoin="round" />
      ) : (
        <>
          {/* Off campus fades back; the boundary is a soft line. */}
          <Path d={L.mask} fill={t.mapOutside} opacity={0.62} fillRule="evenodd" />
          <Path d={L.outline} fill="none" stroke={t.mapBuildingEdge} strokeWidth={px(1.2)} strokeDasharray={[px(5), px(4)]} />
        </>
      )}

      {routeLine && (
        <>
          <Polyline points={routeLine} fill="none" stroke={t.primary} strokeOpacity={0.22} strokeWidth={px(10)} strokeLinejoin="round" strokeLinecap="round" />
          <Polyline points={routeLine} fill="none" stroke={t.primary} strokeWidth={px(4)} strokeDasharray={[px(0.1), px(8)]} strokeLinejoin="round" strokeLinecap="round" />
        </>
      )}
      {start && !youAt(start) && <Circle cx={start.x} cy={start.y} r={px(5)} fill={t.surfaceSolid} stroke={t.primary} strokeWidth={px(2.5)} />}
      {end && !youAt(end) && to && (
        <G>
          <Circle cx={end.x} cy={end.y} r={px(DESTINATION_SIZE / 2)} fill={t.violet} stroke={t.surfaceSolid} strokeWidth={px(2.5)} />
          <Circle cx={end.x} cy={end.y} r={px(2.5)} fill={t.surfaceSolid} />
        </G>
      )}

      {items.filter((it) => shown.has(it.key)).map((it) => it.draw())}
    </Svg>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', overflow: 'hidden' },
  marker: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: MARKER,
    height: MARKER,
    borderRadius: MARKER / 2,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  you: { position: 'absolute', left: 0, top: 0, width: DESTINATION_SIZE, height: DESTINATION_SIZE },
  youRing: { width: DESTINATION_SIZE, height: DESTINATION_SIZE, borderRadius: DESTINATION_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  controls: { position: 'absolute', top: 10, right: 10, gap: 6 },
  button: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  credit: { position: 'absolute', right: 0, bottom: 0, paddingHorizontal: 6, paddingVertical: 2, borderTopLeftRadius: 6 },
  creditText: { fontFamily: fonts.medium, fontSize: 9.5 },
  hint: { position: 'absolute', alignSelf: 'center', top: '42%', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  hintText: { fontFamily: fonts.semibold, fontSize: 12.5 },
});
