import { Linking, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';

import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { palette } from '@/theme/tokens';
import { useScheme, useTheme } from '@/theme/use-theme';

/**
 * CaChi Cloud's small mark: the orbit ring, its satellite and the octagon, without "C3".
 * The brand guide (assets/brand/cachi-cloud/BRAND.md) uses this one under 40 px, where the letters
 * can't be read, and only ever in CaChi blue or white — never another colour.
 */
export function CaChiMark({ size = 18, white }: { size?: number; white?: boolean }) {
  const c = white ? '#FFFFFF' : palette.cachi;
  return (
    // Wrapped in a View so a sibling's absolute background can't paint over the bare <svg> on the web.
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="8 8 48 48">
        <Path d="M50 31a18 18 0 1 1-8-15" fill="none" stroke={c} strokeWidth={4} strokeLinecap="round" />
        <Circle cx={46} cy={18} r={4} fill={c} />
        <Polygon
          points="41.61,35.98 35.98,41.61 28.02,41.61 22.39,35.98 22.39,28.02 28.02,22.39 35.98,22.39 41.61,28.02"
          fill="none"
          stroke={c}
          strokeWidth={3.4}
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

const MONO = Platform.select({ web: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', ios: 'Menlo', default: 'monospace' });

/**
 * "by CaChi Cloud C3": who makes Campus Hub, shown where people sign in and at the foot of the website.
 * The small mark sits beside the written name, so the brand's separate "C3" tag goes next to it.
 * Taps through to cachicloud.com.
 */
export function ByCaChi({ onDark, size = 18 }: { onDark?: boolean; size?: number }) {
  const t = useTheme();
  const dark = useScheme() === 'dark' || onDark;
  const ink = onDark ? '#FFFFFF' : t.text;
  const muted = onDark ? 'rgba(255,255,255,0.7)' : t.textMuted;
  return (
    <Tap
      onPress={() => Linking.openURL('https://cachicloud.com')}
      accessibilityRole="link"
      accessibilityLabel="Campus Hub is made by CaChi Cloud (C3). Opens cachicloud.com"
      style={styles.row}>
      <Text variant="small" style={{ color: muted }}>
        by
      </Text>
      <CaChiMark size={size} white={dark} />
      <Text variant="smallStrong" style={{ color: ink }}>
        CaChi Cloud
      </Text>
      <View style={[styles.tag, { borderColor: onDark ? 'rgba(255,255,255,0.35)' : t.border }]}>
        <Text style={{ fontFamily: MONO, fontSize: 10, lineHeight: 12, color: muted }}>C3</Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  tag: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
});
