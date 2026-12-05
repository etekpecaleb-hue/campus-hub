import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';

import { usePhotoSource } from '@/lib/media';
import { useSettings } from '@/store/settings';
import { gradients, type GradientName } from '@/theme/tokens';

import { FilterLayers, type FilterId } from './photo-filters';

type Props = {
  id: string;
  /** Pixel width to request from the CDN (display size, not the original). `id`: a sample photo id, a local file or a media ref. */
  requestWidth: number;
  requestHeight?: number;
  width?: DimensionValue;
  height?: DimensionValue;
  aspectRatio?: number;
  radius?: number;
  faces?: boolean;
  /** A camera filter the student picked; drawn over the photo. */
  filter?: FilterId;
  /** Shown while loading and if the photo can't be fetched. */
  fallbackEmoji?: string;
  fallbackGradient?: GradientName;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

/**
 * A real photo with a branded gradient underneath: it fades in over the gradient,
 * and the gradient + emoji remain if the network fails — never a broken image box.
 */
export function Photo({
  id,
  requestWidth,
  requestHeight,
  width,
  height,
  aspectRatio,
  radius = 0,
  faces,
  filter,
  fallbackEmoji,
  fallbackGradient = 'ember',
  style,
  children,
}: Props) {
  const saver = useSettings((s) => s.dataSaver);
  const g = gradients[fallbackGradient];
  // Sample photos and local files as before; uploaded ones through the CDN or a signed link (lib/media).
  const { uri, cacheKey } = usePhotoSource(id, { width: requestWidth, height: requestHeight, faces, saver });

  return (
    <View style={[{ width, height, aspectRatio, borderRadius: radius, overflow: 'hidden' }, filter && { isolation: 'isolate' }, style]}>
      <LinearGradient colors={[g[0], g[1]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {fallbackEmoji && (
        <View style={styles.center}>
          <Text style={{ fontSize: 34 }}>{fallbackEmoji}</Text>
        </View>
      )}
      <Image
        source={uri ? (cacheKey ? { uri, cacheKey } : { uri }) : null}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        // On web the fade waits for a repaint that background tabs never get; paint immediately there.
        transition={Platform.OS === 'web' ? undefined : 280}
        cachePolicy="memory-disk"
      />
      <FilterLayers id={filter} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
