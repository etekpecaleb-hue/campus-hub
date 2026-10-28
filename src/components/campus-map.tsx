import { useMemo, useState } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, G, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { PulseDot } from '@/components/ui/pulse-dot';
import { places, ROAD_Y, type Place } from '@/data/campus';
import { fonts } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const W = 360;
const H = 300;

const TREES: [number, number, number][] = [
  [18, 30, 9], [34, 22, 7], [92, 28, 8], [110, 40, 6], [290, 28, 9], [312, 40, 7], [340, 24, 6],
  [100, 140, 5], [190, 140, 6], [280, 142, 5], [100, 192, 5], [190, 190, 6], [275, 192, 5],
  [20, 285, 7], [92, 280, 8], [196, 284, 7], [268, 282, 8], [345, 280, 7],
];

type Props = {
  route: { x: number; y: number }[];
  from: Place;
  to: Place;
  /** 0 → 1 along the route; drives the moving marker. */
  progress: SharedValue<number>;
  marker: string;
  showMarker: boolean;
};

/**
 * Illustrated campus map: an SVG that weighs a few KB instead of map tiles,
 * labelled with the landmarks students actually use.
 */
export function CampusMap({ route, from, to, progress, marker, showMarker }: Props) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const scale = width / W;

  const segments = useMemo(() => {
    const lens = route.slice(1).map((p, i) => Math.hypot(p.x - route[i].x, p.y - route[i].y));
    return { lens, total: lens.reduce((a, b) => a + b, 0) };
  }, [route]);

  const markerStyle = useAnimatedStyle(() => {
    let d = progress.value * segments.total;
    let x = route[route.length - 1].x;
    let y = route[route.length - 1].y;
    for (let i = 0; i < segments.lens.length; i++) {
      const len = segments.lens[i];
      if (d <= len) {
        const f = len === 0 ? 0 : d / len;
        x = route[i].x + (route[i + 1].x - route[i].x) * f;
        y = route[i].y + (route[i + 1].y - route[i].y) * f;
        break;
      }
      d -= len;
    }
    return { transform: [{ translateX: x * scale - 19 }, { translateY: y * scale - 19 }] };
  });

  const points = route.map((p) => `${p.x},${p.y}`).join(' ');
  const end = route[route.length - 1];

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
        <Rect x={0} y={0} width={W} height={H} fill={t.mapLand} />
        <Rect x={150} y={14} width={120} height={36} rx={18} fill={t.mapWater} />
        <SvgText x={210} y={37} fontSize={9} fontFamily={fonts.bold} fill={t.textMuted} textAnchor="middle">
          Crest Lake
        </SvgText>
        {TREES.map(([x, y, r], i) => (
          <Circle key={i} cx={x} cy={y} r={r} fill={t.primary} opacity={0.16} />
        ))}

        {/* Lanes from each building to the main road */}
        {places.map((p) => (
          <Line key={`lane-${p.id}`} x1={p.x} y1={p.y} x2={p.x} y2={ROAD_Y} stroke={t.mapRoad} strokeWidth={8} strokeLinecap="round" />
        ))}
        {/* Main road */}
        <Line x1={12} y1={ROAD_Y} x2={W - 12} y2={ROAD_Y} stroke={t.mapRoad} strokeWidth={16} strokeLinecap="round" />
        <Line x1={20} y1={ROAD_Y} x2={W - 20} y2={ROAD_Y} stroke={t.border} strokeWidth={1.5} strokeDasharray="6 7" />

        {/* Route */}
        <Polyline points={points} fill="none" stroke={t.primary} strokeOpacity={0.25} strokeWidth={10} strokeLinejoin="round" strokeLinecap="round" />
        <Polyline points={points} fill="none" stroke={t.primary} strokeWidth={3.5} strokeDasharray="2 7" strokeLinejoin="round" strokeLinecap="round" />

        {/* Buildings */}
        {places.map((p) => {
          const highlight = p.id === from.id ? t.primary : p.id === to.id ? t.violet : null;
          const below = p.y > ROAD_Y;
          return (
            <G key={p.id}>
              <Rect
                x={p.x - 32}
                y={p.y - 19}
                width={64}
                height={38}
                rx={11}
                fill={highlight ?? t.mapBuilding}
                stroke={highlight ? '#fff' : 'none'}
                strokeWidth={highlight ? 2 : 0}
              />
              <SvgText x={p.x} y={p.y + 6} fontSize={17} textAnchor="middle">
                {p.emoji}
              </SvgText>
              <SvgText
                x={p.x}
                y={below ? p.y + 33 : p.y - 26}
                fontSize={9}
                fontFamily={fonts.bold}
                fill={highlight ?? t.textMuted}
                textAnchor="middle">
                {p.name}
              </SvgText>
            </G>
          );
        })}
      </Svg>

      {width > 0 && (
        <>
          <View style={[styles.pin, { left: end.x * scale - 6, top: end.y * scale - 6 }]}>
            <PulseDot color={t.violet} size={12} />
          </View>
          {showMarker && (
            <Animated.View style={[styles.marker, { backgroundColor: t.surface, borderColor: t.primary }, markerStyle]}>
              <RNText style={{ fontSize: 19 }}>{marker}</RNText>
            </Animated.View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', aspectRatio: W / H },
  pin: { position: 'absolute' },
  marker: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
