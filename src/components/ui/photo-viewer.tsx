import { Image } from 'expo-image';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePhotoSource, type MediaAs } from '@/lib/media';
import { useSettings } from '@/store/settings';

import { Icon } from './icon';
import { Tap } from './tap';
import { Text } from './text';

/**
 * A photo on its own, full screen and uncropped (profile photos, shared pictures, ID cards for the
 * ICTC). Tap anywhere to close. `as`: the signed-in account a private photo is fetched as; `note`: a
 * line under the title (who can see this).
 */
export function PhotoViewer({ photo, title, note, as, onClose }: { photo: string; title?: string; note?: string; as?: MediaAs; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const saver = useSettings((s) => s.dataSaver);
  const { uri, cacheKey } = usePhotoSource(photo, { width: 1080, saver, as });
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(150)} style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close photo">
          <Image source={uri ? (cacheKey ? { uri, cacheKey } : { uri }) : null} style={StyleSheet.absoluteFill} contentFit="contain" />
        </Pressable>
        <View style={[styles.bar, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="title" numberOfLines={1} style={{ color: '#fff' }}>
              {title}
            </Text>
            {note && (
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)' }}>
                {note}
              </Text>
            )}
          </View>
          <Tap onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close photo" style={styles.close}>
            <Icon name="close" size={22} tint="#fff" />
          </Tap>
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
});
