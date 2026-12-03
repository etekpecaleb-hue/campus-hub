import { useEffect } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import Animated, { FadeOutUp, SlideInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { radius } from '@/theme/tokens';

import { Glass } from './glass';
import { Tap } from './tap';
import { Text } from './text';

/** A button on the toast — usually "Undo" for something people may regret. */
type ToastAction = { label: string; onPress: () => void };

type ToastState = {
  toast: { id: number; message: string; emoji?: string; action?: ToastAction } | null;
  show: (message: string, emoji?: string, action?: ToastAction) => void;
  hide: () => void;
};

export const useToast = create<ToastState>((set) => ({
  toast: null,
  show: (message, emoji, action) => set({ toast: { id: Date.now(), message, emoji, action } }),
  hide: () => set({ toast: null }),
}));

export function toast(message: string, emoji?: string, action?: ToastAction) {
  useToast.getState().show(message, emoji, action);
}

export function ToastHost() {
  const insets = useSafeAreaInsets();
  const current = useToast((s) => s.toast);
  const hide = useToast((s) => s.hide);

  useEffect(() => {
    if (!current) return;
    // Give people time to reach the Undo button.
    const timer = setTimeout(hide, current.action ? 4500 : 2200);
    return () => clearTimeout(timer);
  }, [current, hide]);

  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 8 }]}>
      {current && (
        <Animated.View
          key={current.id}
          entering={SlideInUp.duration(220)}
          exiting={FadeOutUp.duration(200)}
          pointerEvents={current.action ? 'auto' : 'none'}
          style={styles.toastWrap}>
          <Glass variant="ink" style={styles.toast}>
            {current.emoji && <RNText style={styles.emoji}>{current.emoji}</RNText>}
            <Text variant="smallStrong" style={{ color: '#fff', flexShrink: 1 }}>
              {current.message}
            </Text>
            {current.action && (
              <Tap
                onPress={() => {
                  current.action?.onPress();
                  hide();
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={current.action.label}
                style={styles.action}>
                <Text variant="smallStrong" style={{ color: '#F2C230' }}>
                  {current.action.label}
                </Text>
              </Tap>
            )}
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
  action: { marginLeft: 6, paddingLeft: 12, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: 'rgba(255,255,255,0.3)' },
});
