import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { useUnreadChats } from '@/store/chats';
import { useGuest } from '@/store/session';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type PillTabBarProps = BottomTabBarProps & {
  icons: Record<string, [IconName, IconName]>;
  badges?: Record<string, number>;
  hidden?: Set<string>;
  /** Tab names to show instead of the screen titles. */
  labels?: Record<string, string>;
};

/** Floating glass tab bar for phones; the active tab grows into a gradient pill with its label. */
export function PillTabBar({ state, descriptors, emitter, navigateToTab, icons, badges = {}, hidden, labels }: PillTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();

  // The desktop website navigates with a sidebar instead.
  if (isDesktop) return null;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 14) }]}>
      <Glass style={[styles.bar, { shadowColor: t.shadow }]}>
        {state.routes.map((route, index) => {
          if (hidden?.has(route.name)) return null;
          const focused = state.index === index;
          const label = labels?.[route.name] ?? descriptors[route.key].options.title ?? route.name;
          const [on, off] = icons[route.name] ?? ['ellipse', 'ellipse-outline'];
          const badge = badges[route.name];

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
              aria-selected={focused}
              accessibilityLabel={label}
              style={styles.item}>
              <Animated.View layout={LinearTransition.duration(220)} style={styles.pill}>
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
      </Glass>
    </View>
  );
}

const STUDENT_ICONS: Record<string, [IconName, IconName]> = {
  index: ['home', 'home-outline'],
  feed: ['flame', 'flame-outline'],
  market: ['storefront', 'storefront-outline'],
  library: ['library', 'library-outline'],
  chats: ['chatbubbles', 'chatbubbles-outline'],
  me: ['person-circle', 'person-circle-outline'],
};

/** Not in the phone tab bar: Hub opens from the feed, your profile from your photo (top-left of every tab). */
const STUDENT_HIDDEN = new Set(['hub', 'me']);

/** Guests: what's open without an account, and a Join tab where students have their profile. */
const GUEST_ICONS: Record<string, [IconName, IconName]> = {
  index: ['compass', 'compass-outline'],
  market: ['storefront', 'storefront-outline'],
  me: ['person-add', 'person-add-outline'],
};
const GUEST_HIDDEN = new Set(['feed', 'library', 'chats', 'hub']);
const GUEST_LABELS = { index: 'Explore', me: 'Join' };

export function HubTabBar(props: BottomTabBarProps) {
  const unreadChats = useUnreadChats();
  const guest = useGuest();
  if (guest) return <PillTabBar {...props} icons={GUEST_ICONS} hidden={GUEST_HIDDEN} labels={GUEST_LABELS} />;
  return <PillTabBar {...props} icons={STUDENT_ICONS} hidden={STUDENT_HIDDEN} badges={{ chats: unreadChats }} />;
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
    overflow: 'hidden',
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
