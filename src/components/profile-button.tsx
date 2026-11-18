import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { initialsOf, useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * Your photo, top-left on every phone tab: it opens your profile, orders, tickets, plans and settings
 * (Library took the profile's place in the tab bar). With `hint`, it says so once.
 */
export function ProfileButton({ size = 40, hint }: { size?: number; hint?: boolean }) {
  const t = useTheme();
  const seen = useSettings((s) => s.profileHintSeen);
  const seeHint = useSettings((s) => s.seeProfileHint);
  const photo = useProfile((s) => s.photo);
  const initials = useProfile((s) => initialsOf(s.firstName, s.lastName));
  const open = () => {
    seeHint();
    router.push('/me');
  };

  return (
    <View style={{ zIndex: 20 }}>
      <Tap onPress={open} accessibilityRole="button" accessibilityLabel="Your profile, orders and settings" hitSlop={6}>
        <Avatar photo={photo} initials={initials} size={size} ring />
      </Tap>
      {hint && !seen && (
        <Animated.View entering={FadeIn.delay(600).duration(220)} style={[styles.hint, { top: size + 10, backgroundColor: t.inverse }]}>
          <View style={[styles.arrow, { backgroundColor: t.inverse }]} />
          <Tap onPress={open} style={{ flex: 1 }} scaleTo={1}>
            <Text variant="smallStrong" style={{ color: t.onInverse }}>
              Your profile is here now
            </Text>
            <Text variant="small" style={{ color: t.onInverse, opacity: 0.75, fontSize: 12 }}>
              Orders, tickets, plans and settings. Library took its spot in the tabs.
            </Text>
          </Tap>
          <Tap onPress={seeHint} accessibilityLabel="Dismiss" hitSlop={8}>
            <Icon name="close" size={16} tint={t.onInverse} />
          </Tap>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { position: 'absolute', left: -4, width: 250, flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: radius.lg },
  arrow: { position: 'absolute', top: -5, left: 18, width: 12, height: 12, transform: [{ rotate: '45deg' }], borderRadius: 2 },
});
