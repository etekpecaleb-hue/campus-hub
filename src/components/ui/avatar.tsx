import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { brandGlow, fonts, gradients, type GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Photo } from './photo';
import { Text } from './text';

type Props = {
  initials: string;
  size?: number;
  gradient?: GradientName;
  /** Photo id — when set, shows the person's photo instead of initials. */
  photo?: string;
  /** Brand-gradient story ring (unseen story / live). */
  ring?: boolean;
  /** Muted ring (already-seen story). */
  seenRing?: boolean;
};

export function Avatar({ initials, size = 44, gradient = 'dusk', photo, ring, seenRing }: Props) {
  const t = useTheme();
  const g = gradients[gradient];
  const inner = photo ? (
    <Photo id={photo} requestWidth={size} requestHeight={size} faces width={size} height={size} radius={size / 2} fallbackGradient={gradient}>
      {null}
    </Photo>
  ) : (
    <LinearGradient
      colors={[g[0], g[1]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={{ fontFamily: fonts.extrabold, fontSize: size * 0.36, color: '#fff' }}>{initials}</Text>
    </LinearGradient>
  );
  if (!ring && !seenRing) return inner;

  const pad = Math.max(2, Math.round(size * 0.05));
  const outer = size + pad * 4;
  return (
    <View style={{ width: outer, height: outer }}>
      {ring ? (
        <LinearGradient colors={[...brandGlow]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={[StyleSheet.absoluteFill, { borderRadius: outer / 2 }]} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { borderRadius: outer / 2, backgroundColor: t.border }]} />
      )}
      <View style={[styles.gap, { margin: pad, borderRadius: (outer - pad * 2) / 2, padding: pad, backgroundColor: t.background }]}>{inner}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
  gap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
