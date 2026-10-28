import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { gradients, type GradientName } from '@/theme/tokens';

type Props = {
  emoji: string;
  gradient: GradientName;
  size?: number;
  /** Width override for wide banners; height still uses `size`. */
  width?: number | '100%';
  radius?: number;
  emojiScale?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * Vendor & product artwork: gradient + emoji with soft "bubbles" for depth.
 * Weighs nothing over the network — real photos come later as compressed WebP.
 */
export function ArtTile({ emoji, gradient, size = 64, width, radius = 18, emojiScale = 0.5, style }: Props) {
  const colors = gradients[gradient];
  return (
    <View style={[{ width: width ?? size, height: size, borderRadius: radius, overflow: 'hidden' }, style]}>
      <LinearGradient
        colors={[colors[0], colors[1]]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.bubble, { width: size * 0.9, height: size * 0.9, top: -size * 0.35, right: -size * 0.3 }]} />
      <View style={[styles.bubble, { width: size * 0.5, height: size * 0.5, bottom: -size * 0.2, left: -size * 0.1 }]} />
      <View style={styles.center}>
        <Text style={{ fontSize: size * emojiScale, lineHeight: size * emojiScale * 1.2 }}>{emoji}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
