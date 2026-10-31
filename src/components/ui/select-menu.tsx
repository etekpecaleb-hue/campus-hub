import { useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Icon, type IconName } from './icon';
import { Tap } from './tap';
import { Text } from './text';

export type SelectOption<T extends string> = { value: T; label: string; icon?: IconName; detail?: string };

const MENU_W = 248;

/**
 * A dropdown: the trigger opens a small menu right next to it with every choice and a tick on the
 * current one — one tap to pick, instead of tapping through the options in turn.
 */
export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  title,
  trigger,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  /** Small heading at the top of the menu, e.g. "Appearance". */
  title?: string;
  /** Renders the button; call `open` from its onPress. */
  trigger: (open: () => void) => ReactNode;
}) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  // The trigger's wrapper, kept in state (not a ref) so the render-prop can safely receive \`open\`.
  const [anchor, setAnchor] = useState<ComponentRef<typeof View> | null>(null);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const open = () => anchor?.measureInWindow((x, y, w, h) => setRect({ x, y, w, h }));
  const close = () => setRect(null);

  // Drop down from the trigger, or open upwards when it sits low on the screen (like the sidebar's theme button).
  const below = !rect || rect.y + rect.h / 2 < height / 2;
  const left = rect ? Math.max(8, Math.min(rect.x, width - MENU_W - 8)) : 0;
  const place = rect ? (below ? { top: rect.y + rect.h + 6 } : { bottom: height - rect.y + 6 }) : null;

  return (
    <View ref={setAnchor} collapsable={false}>
      {trigger(open)}
      <Modal visible={!!rect} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
        <Tap style={StyleSheet.absoluteFill} onPress={close} scaleTo={1} accessibilityLabel="Close menu" />
        {place && (
          <Animated.View
            entering={FadeIn.duration(150)}
            style={[styles.menu, place, { left, width: Math.min(MENU_W, width - 16), backgroundColor: t.surfaceSolid, borderColor: t.glassBorder }]}>
            {title && (
              <Text variant="caption" color="textFaint" style={styles.title}>
                {title}
              </Text>
            )}
            {options.map((o) => {
              const selected = o.value === value;
              return (
                <Tap
                  key={o.value}
                  scaleTo={0.99}
                  onPress={() => {
                    close();
                    onChange(o.value);
                  }}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected }}
                  accessibilityLabel={o.label}
                  style={[styles.row, selected && { backgroundColor: t.primarySoft }]}>
                  {o.icon && <Icon name={o.icon} size={18} color={selected ? 'primary' : 'text'} />}
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong" color={selected ? 'primary' : 'text'} style={{ fontSize: 14 }}>
                      {o.label}
                    </Text>
                    {o.detail && (
                      <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                        {o.detail}
                      </Text>
                    )}
                  </View>
                  {selected && <Icon name="checkmark" size={18} color="primary" />}
                </Tap>
              );
            })}
          </Animated.View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: 'absolute',
    padding: 6,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  title: { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: radius.md },
});
