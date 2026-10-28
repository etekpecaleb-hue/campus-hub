import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useSettings } from '@/store/settings';
import { brandGlow, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const SLIM = 56;

/** Collapsed state of a named panel, remembered for the session. */
export function useRail(id: string) {
  const collapsed = useSettings((s) => !!s.collapsedRails[id]);
  const toggleRail = useSettings((s) => s.toggleRail);
  return { collapsed, toggle: () => toggleRail(id) };
}

type Props = {
  id: string;
  title: string;
  icon: IconName;
  width?: number;
  side?: 'left' | 'right';
  /** Count shown on the slim strip (cart items, unread chats…). */
  badge?: number;
  /** Panels own their scrolling; set false when the content scrolls itself. */
  scroll?: boolean;
  /** Hide the built-in title bar when the content has its own (use `useRail` for the toggle). */
  bare?: boolean;
  children: ReactNode;
};

/**
 * A desktop side panel that folds into a slim strip.
 * The width animates; the content swaps to the strip immediately so nothing squashes mid-animation.
 */
export function SideRail({ id, title, icon, width = 360, side = 'right', badge, scroll = true, bare, children }: Props) {
  const t = useTheme();
  const { collapsed, toggle } = useRail(id);
  const w = useSharedValue(collapsed ? SLIM : width);
  useEffect(() => {
    w.value = withTiming(collapsed ? SLIM : width, { duration: 220 });
  }, [collapsed, width, w]);
  const animated = useAnimatedStyle(() => ({ width: w.value }));
  const border = side === 'right' ? { borderLeftWidth: StyleSheet.hairlineWidth } : { borderRightWidth: StyleSheet.hairlineWidth };
  const openIcon: IconName = side === 'right' ? 'chevron-back' : 'chevron-forward';
  const closeIcon: IconName = side === 'right' ? 'chevron-forward' : 'chevron-back';

  return (
    <Animated.View style={[styles.rail, border, animated, { borderColor: t.border, backgroundColor: t.surface }]}>
      {collapsed ? (
        <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1 }}>
          <Tap scaleTo={0.97} onPress={toggle} style={styles.strip} accessibilityLabel={`Show ${title}`}>
            <View style={[styles.stripBtn, { backgroundColor: t.surfaceAlt }]}>
              <Icon name={openIcon} size={16} color="textMuted" />
            </View>
            <View style={[styles.stripIcon, { backgroundColor: t.primarySoft }]}>
              <Icon name={icon} size={18} color="primary" />
              {!!badge && (
                <View style={styles.badge}>
                  <LinearGradient colors={brandGlow} style={StyleSheet.absoluteFill} />
                  <Text variant="caption" style={{ color: '#fff', fontSize: 9, letterSpacing: 0 }}>
                    {badge}
                  </Text>
                </View>
              )}
            </View>
          </Tap>
        </Animated.View>
      ) : (
        <Animated.View entering={FadeIn.duration(220)} style={{ flex: 1 }}>
          {!bare && (
            <View style={[styles.head, { borderColor: t.border }]}>
              <Icon name={icon} size={16} color="primary" />
              <Text variant="caption" color="textMuted" style={{ flex: 1 }}>
                {title}
              </Text>
              <Tap onPress={toggle} accessibilityLabel={`Hide ${title}`} style={[styles.stripBtn, { backgroundColor: t.surfaceAlt }]}>
                <Icon name={closeIcon} size={16} color="textMuted" />
              </Tap>
            </View>
          )}
          {scroll ? (
            <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} showsVerticalScrollIndicator={false}>
              {children}
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>{children}</View>
          )}
        </Animated.View>
      )}
    </Animated.View>
  );
}

/** Small toggle button for panels that draw their own header (`bare`). */
export function RailToggle({ id, side = 'right', label }: { id: string; side?: 'left' | 'right'; label: string }) {
  const t = useTheme();
  const { collapsed, toggle } = useRail(id);
  const icon: IconName = (side === 'left') === collapsed ? 'chevron-forward' : 'chevron-back';
  return (
    <Tap onPress={toggle} accessibilityLabel={collapsed ? `Show ${label}` : `Hide ${label}`} style={[styles.toggle, { backgroundColor: t.surfaceAlt }]}>
      <Icon name={icon} size={18} color="textMuted" />
    </Tap>
  );
}

const styles = StyleSheet.create({
  rail: { overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  strip: { flex: 1, alignItems: 'center', paddingTop: 14, gap: 12 },
  stripBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  stripIcon: { width: 38, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  toggle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
