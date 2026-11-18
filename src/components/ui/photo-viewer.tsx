import { Image } from 'expo-image';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { photoUrl } from '@/data/photos';
import { useSettings } from '@/store/settings';

import { Icon } from './icon';
import { Tap } from './tap';
import { Text } from './text';

/** A photo on its own, full screen and uncropped (profile photos, shared pictures). Tap anywhere to close. */
export function PhotoViewer({ photo, title, onClose }: { photo: string; title?: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const saver = useSettings((s) => s.dataSaver);
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(150)} style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close photo">
          <Image source={{ uri: photoUrl(photo, { width: 1080, saver }) }} style={StyleSheet.absoluteFill} contentFit="contain" />
        </Pressable>
        <View style={[styles.bar, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
          <Text variant="title" numberOfLines={1} style={{ color: '#fff', flex: 1 }}>
            {title}
          </Text>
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
