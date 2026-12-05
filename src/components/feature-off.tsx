import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { featureByKey, type FeatureKey } from '@/data/features';
import { me } from '@/data/user';
import { flagOn } from '@/hooks/use-feature';
import { usePlatform } from '@/store/platform';
import { chapter } from '@/theme/chapter';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Which feature a student route belongs to (screens a link can still reach when it's switched off). */
const ROUTES: { match: (p: string) => boolean; feature: FeatureKey }[] = [
  { match: (p) => p.startsWith('/trends'), feature: 'trends' },
  { match: (p) => p.startsWith('/feed'), feature: 'feed' },
  { match: (p) => p.startsWith('/sell') || p.startsWith('/listing'), feature: 'studentMarket' },
  { match: (p) => p.startsWith('/market') || p.startsWith('/vendor') || p.startsWith('/product') || p.startsWith('/checkout'), feature: 'market' },
  { match: (p) => p.startsWith('/chat') || p.startsWith('/community') || p.startsWith('/hub'), feature: 'chats' },
  { match: (p) => p.startsWith('/library'), feature: 'library' },
  { match: (p) => p.startsWith('/map'), feature: 'map' },
  { match: (p) => p.startsWith('/announcements'), feature: 'announcements' },
  // Tickets already bought keep opening.
  { match: (p) => p === '/events' || p.startsWith('/event/') || p.startsWith('/dues'), feature: 'events' },
  { match: (p) => p.startsWith('/guest'), feature: 'guest' },
  { match: (p) => p.startsWith('/ictc'), feature: 'ictcPortal' },
  { match: (p) => p.startsWith('/sug'), feature: 'sugPortal' },
];

/** The switched-off feature this route belongs to, if any (CaChi HQ → Feature flags). */
export function useFeatureOffFor(pathname: string): FeatureKey | undefined {
  const flags = usePlatform((s) => s.flags[chapter.id]);
  const feature = ROUTES.find((r) => r.match(pathname))?.feature;
  if (!feature) return undefined;
  return flagOn(flags?.[feature], me.id, feature) ? undefined : feature;
}

/**
 * Covers a screen whose feature Campus Hub has switched off on this campus: what's off, said
 * plainly, and the way back. Like `GuestLock`, it sits over the screen so navigation keeps its place.
 */
export function FeatureOff({ feature }: { feature: FeatureKey }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const f = featureByKey(feature);
  return (
    <Animated.View entering={FadeIn.duration(220)} aria-modal style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: t.background }]}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 24) + 24 }]}>
        <View style={[styles.card, { backgroundColor: t.surfaceSolid, borderColor: t.border }]}>
          <View style={[styles.icon, { backgroundColor: t.surfaceAlt }]}>
            <Icon name={f.icon} size={28} color="textMuted" />
          </View>
          <Text variant="h1" center>
            {f.label} is switched off
          </Text>
          <Text color="textMuted" center>
            Campus Hub has turned {f.label.toLowerCase()} off at {chapter.short} for now. Everything else works as usual, and it’ll be back here when it’s switched on again.
          </Text>
          <Button title="Go home" variant="brand" size="lg" full icon="home-outline" onPress={() => router.replace('/')} />
        </View>
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { zIndex: 100 },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16 },
  card: { width: '100%', maxWidth: 460, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 24, gap: 14, alignItems: 'center' },
  icon: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
