import { Linking, StyleSheet, Text as RNText, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { fonts } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** A round map button, as on the drawn map. */
export function MapButton({ icon, label, onPress, active = false, busy = false }: { icon: IconName; label: string; onPress: () => void; active?: boolean; busy?: boolean }) {
  const t = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, busy }}
      aria-selected={active}
      hitSlop={4}
      style={[styles.button, { backgroundColor: active ? t.primarySoft : t.glassThick, borderColor: active ? t.primary : t.glassBorder, opacity: busy ? 0.6 : 1 }]}>
      <Icon name={icon} size={17} color={active ? 'primary' : 'text'} />
    </Tap>
  );
}

export function MapControls({ children, top = 10 }: { children: React.ReactNode; top?: number }) {
  return (
    <View style={[styles.controls, { top }]} pointerEvents="box-none">
      {children}
    </View>
  );
}

/** OpenStreetMap's credit (ODbL), always on the map, linking to its copyright page. */
export function MapCredit({ bottom = 0 }: { bottom?: number }) {
  const t = useTheme();
  return (
    <Tap
      scaleTo={1}
      onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright')}
      accessibilityRole="link"
      accessibilityLabel="Map data © OpenStreetMap contributors, basemap by Protomaps"
      style={[styles.credit, { backgroundColor: t.glassThick, bottom }]}>
      <RNText style={[styles.creditText, { color: t.textMuted }]}>© OpenStreetMap contributors · Protomaps</RNText>
    </Tap>
  );
}

const styles = StyleSheet.create({
  controls: { position: 'absolute', right: 10, gap: 6 },
  button: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  credit: { position: 'absolute', right: 0, paddingHorizontal: 6, paddingVertical: 2, borderTopLeftRadius: 6 },
  creditText: { fontFamily: fonts.medium, fontSize: 9.5 },
});
