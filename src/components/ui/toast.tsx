import { useEffect } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import Animated, { FadeOutUp, SlideInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { radius } from '@/theme/tokens';

import { Glass } from './glass';
import { Text } from './text';

type ToastState = {
  toast: { id: number; message: string; emoji?: string } | null;
  show: (message: string, emoji?: string) => void;
  hide: () => void;
};

export const useToast = create<ToastState>((set) => ({
  toast: null,
  show: (message, emoji) => set({ toast: { id: Date.now(), message, emoji } }),
  hide: () => set({ toast: null }),
}));

export function toast(message: string, emoji?: string) {
  useToast.getState().show(message, emoji);
}

export function ToastHost() {
  const insets = useSafeAreaInsets();
  const current = useToast((s) => s.toast);
  const hide = useToast((s) => s.hide);

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(hide, 2200);
    return () => clearTimeout(timer);
  }, [current, hide]);

  return (
    <View pointerEvents="none" style={[styles.host, { top: insets.top + 8 }]}>
      {current && (
        <Animated.View
          key={current.id}
          entering={SlideInUp.springify().damping(16)}
          exiting={FadeOutUp.duration(200)}
          style={styles.toastWrap}>
          <Glass variant="ink" style={styles.toast}>
            {current.emoji && <RNText style={styles.emoji}>{current.emoji}</RNText>}
            <Text variant="smallStrong" style={{ color: '#fff', flexShrink: 1 }}>
              {current.message}
            </Text>
          </Glass>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 100 },
  toastWrap: { maxWidth: '90%' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radius.pill,
  },
  emoji: { fontSize: 16 },
});
