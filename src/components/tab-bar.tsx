import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useUnreadAnnouncements } from '@/hooks/use-announcements';
import { useFeature } from '@/hooks/use-feature';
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
  const { isDesktop, width } = useLayout();

  // The desktop website navigates with a sidebar instead.
  if (isDesktop) return null;

  // Seven tabs fit a 375px phone only with tighter pills; on narrower phones (360px Androids) the
  // selected tab keeps its gradient pill but drops the word.
  const shown = state.routes.filter((r) => !hidden?.has(r.name)).length;
  const compact = shown >= 6;
  const iconOnly = compact && width < 390;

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
              <Animated.View layout={LinearTransition.duration(220)} style={[styles.pill, compact && { paddingHorizontal: focused && iconOnly ? 16 : 10, gap: 4 }]}>
                {focused && (
                  <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.pill }]} />
                )}
                <Icon name={focused ? on : off} size={21} tint={focused ? '#fff' : t.textMuted} />
                {focused && !iconOnly && (
                  <Animated.Text entering={FadeIn.duration(220)} numberOfLines={1} style={[styles.label, compact && { fontSize: 12 }, { color: '#fff' }]}>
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
  announcements: ['megaphone', 'megaphone-outline'],
  feed: ['flame', 'flame-outline'],
  market: ['storefront', 'storefront-outline'],
  map: ['map', 'map-outline'],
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
  map: ['map', 'map-outline'],
  me: ['person-add', 'person-add-outline'],
};
const GUEST_HIDDEN = new Set(['announcements', 'feed', 'library', 'chats', 'hub']);
const GUEST_LABELS = { index: 'Explore', me: 'Join' };

/** Tabs CaChi HQ has switched off for this campus (Feature flags), by route name. */
function useSwitchedOff() {
  const on: Record<string, boolean> = {
    announcements: useFeature('announcements'),
    feed: useFeature('feed'),
    market: useFeature('market'),
    map: useFeature('map'),
    library: useFeature('library'),
    chats: useFeature('chats'),
  };
  return Object.keys(on).filter((k) => !on[k]);
}

export function HubTabBar(props: BottomTabBarProps) {
  const unreadChats = useUnreadChats();
  const notices = useUnreadAnnouncements();
  const guest = useGuest();
  const off = useSwitchedOff();
  if (guest) return <PillTabBar {...props} icons={GUEST_ICONS} hidden={new Set([...GUEST_HIDDEN, ...off])} labels={GUEST_LABELS} />;
  return <PillTabBar {...props} icons={STUDENT_ICONS} hidden={new Set([...STUDENT_HIDDEN, ...off])} badges={{ chats: unreadChats, announcements: notices }} />;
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
