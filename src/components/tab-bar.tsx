import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { useUnreadChats } from '@/store/chats';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const ICONS: Record<string, [IconName, IconName]> = {
  index: ['home', 'home-outline'],
  feed: ['flame', 'flame-outline'],
  market: ['storefront', 'storefront-outline'],
  hub: ['planet', 'planet-outline'],
  chats: ['chatbubbles', 'chatbubbles-outline'],
  me: ['person-circle', 'person-circle-outline'],
};

/** Reached from the feed and the desktop sidebar instead of the phone tab bar. */
const HIDDEN = new Set(['hub']);


export function HubTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const unreadChats = useUnreadChats();

  // The desktop website navigates with the sidebar instead.
  if (isDesktop) return null;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 14) }]}>
      <View style={[styles.bar, { backgroundColor: t.surface, borderColor: t.border, shadowColor: t.shadow }]}>
        {state.routes.map((route, index) => {
          if (HIDDEN.has(route.name)) return null;
          const focused = state.index === index;
          const label = descriptors[route.key].options.title ?? route.name;
          const [on, off] = ICONS[route.name] ?? ['ellipse', 'ellipse-outline'];
          const badge = route.name === 'chats' ? unreadChats : 0;

          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigateToTab(route.key);
          };

          return (
            <Tap
              key={route.key}
              haptic
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              style={styles.item}>
              <Animated.View
                layout={LinearTransition.springify().damping(18).stiffness(180)}
                style={styles.pill}>
                {focused && (
                  <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.pill }]} />
                )}
                <Icon name={focused ? on : off} size={21} tint={focused ? '#fff' : t.textMuted} />
                {focused && (
                  <Animated.Text entering={FadeIn.duration(220)} numberOfLines={1} style={[styles.label, { color: '#fff' }]}>
                    {label}
                  </Animated.Text>
                )}
                {!!badge && !focused && (
                  <View style={[styles.badge, { backgroundColor: t.primary, borderColor: t.surface }]}>
                    <Text variant="caption" style={{ color: t.onPrimary, fontSize: 9, letterSpacing: 0 }}>
                      {badge}
                    </Text>
                  </View>
                )}
              </Animated.View>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 14, right: 14, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    maxWidth: 480,
    height: 66,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  item: { height: '100%', justifyContent: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
  },
  label: { fontFamily: fonts.bold, fontSize: 13 },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
});
