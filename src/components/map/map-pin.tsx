import { StyleSheet, Text as RNText, View } from 'react-native';

import { PulseDot } from '@/components/ui/pulse-dot';
import { placeWithoutOverlap } from '@/lib/campus-map';
import { fonts } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import type { MapPin } from './types';

/** A pin's size on screen; selected pins are bigger. */
export const PIN = 28;
export const PIN_SELECTED = 36;
export const YOU_SIZE = 18;
export const MARKER = 38;

export const pinSize = (pin: MapPin) => (pin.selected ? PIN_SELECTED : PIN);

/** A round pin with the place's emoji, as on the drawn map: dashed when its spot isn't confirmed. */
export function PinBadge({ pin }: { pin: MapPin }) {
  const t = useTheme();
  const size = pinSize(pin);
  const ring = pin.selected ? t.violet : pin.tone === 'runner' ? t.primary : pin.unsure ? t.textFaint : t.mapBuildingEdge;
  return (
    <View
      style={[
        styles.pin,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: t.surfaceSolid,
          borderColor: ring,
          borderWidth: pin.selected || pin.tone === 'runner' ? 2.5 : 1.2,
          borderStyle: pin.unsure && !pin.selected ? 'dashed' : 'solid',
        },
      ]}>
      <RNText style={{ fontSize: size * 0.5, lineHeight: size * 0.62 }}>{pin.emoji}</RNText>
      {pin.dot && <View style={[styles.dot, { backgroundColor: t.primary, borderColor: t.surfaceSolid }]} />}
      {!!pin.count && pin.count > 1 && (
        <View style={[styles.count, { backgroundColor: t.primary, borderColor: t.surfaceSolid }]}>
          <RNText style={[styles.countText, { color: t.onPrimary }]}>{pin.count}</RNText>
        </View>
      )}
    </View>
  );
}

/** "You're here": a pulsing dot in a white ring, as on the drawn map. */
export function YouDot() {
  const t = useTheme();
  return (
    <View style={[styles.you, { backgroundColor: t.surfaceSolid }]}>
      <PulseDot color={t.info} size={YOU_SIZE - 6} />
    </View>
  );
}

/** The marker that travels along a route (a runner on their way). */
export function RouteMarker({ emoji }: { emoji: string }) {
  const t = useTheme();
  return (
    <View style={[styles.marker, { backgroundColor: t.surfaceSolid, borderColor: t.primary }]}>
      <RNText style={{ fontSize: 19 }}>{emoji}</RNText>
    </View>
  );
}

/** Which pins fit on screen without overlapping: selected first, then by priority. */
export function visiblePins(pins: MapPin[], screen: (pin: MapPin) => { x: number; y: number }, size: { w: number; h: number }): Set<string> {
  const items = pins.map((pin) => {
    const s = screen(pin);
    const box = pinSize(pin) + 4;
    return { key: pin.key, x: s.x, y: s.y, w: box, h: box, priority: pin.selected ? 1e6 : pin.priority };
  });
  return placeWithoutOverlap(items, { x0: -40, y0: -40, x1: size.w + 40, y1: size.h + 40 });
}

const styles = StyleSheet.create({
  pin: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  dot: { position: 'absolute', top: -1, right: -1, width: 9, height: 9, borderRadius: 4.5, borderWidth: 1.5 },
  count: { position: 'absolute', bottom: -4, right: -6, minWidth: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  countText: { fontFamily: fonts.bold, fontSize: 9.5 },
  you: { width: YOU_SIZE, height: YOU_SIZE, borderRadius: YOU_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  marker: {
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
});
