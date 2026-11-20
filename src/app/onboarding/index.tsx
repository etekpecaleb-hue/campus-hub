import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandPanel } from '@/components/onboarding/frame';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const PROMISES: { icon: IconName; title: string; detail: string }[] = [
  { icon: 'fast-food-outline', title: 'Order anything on campus', detail: 'Food, printing, laundry — pickup or delivery, timed to your classes' },
  { icon: 'people-outline', title: 'Your people, already here', detail: 'Department, level and hostel spaces join you automatically' },
  { icon: 'library-outline', title: 'Every past question', detail: 'Notes and papers for your courses — readable offline' },
  { icon: 'cellular-outline', title: 'Light on data', detail: 'Built for slow networks: messages queue, images shrink' },
];

export default function Welcome() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();

  const actions = (
    <View style={{ gap: 10 }}>
      <Button title="Get started" variant="brand" size="lg" full iconRight="arrow-forward" onPress={() => router.push('/onboarding/phone')} />
      <Button title="I already have an account" variant={isDesktop ? 'secondary' : 'ghost'} size="lg" full onPress={() => router.push({ pathname: '/onboarding/phone', params: { mode: 'signin' } })} />
      <Button title="Just looking? Explore as a guest" variant="ghost" size="lg" full icon="compass-outline" onPress={() => router.push('/guest')} />
      <Text variant="small" color={isDesktop ? 'textFaint' : 'textFaint'} center style={{ fontSize: 12 }}>
        By continuing you agree to the Terms and Privacy Policy. Only verified students can join campus spaces.
      </Text>
    </View>
  );

  if (isDesktop) {
    return (
      <View style={[styles.desk, { backgroundColor: t.background }]}>
        <BrandPanel />
        <View style={styles.deskRight}>
          <View style={{ gap: 8 }}>
            <Text variant="caption" color="primary">
              Welcome
            </Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: t.text }}>Join your campus in about two minutes</Text>
          </View>
          <View style={{ gap: 12 }}>
            {PROMISES.map((p, i) => (
              <Animated.View key={p.title} entering={FadeInUp.delay(80 * i).duration(350)} style={styles.promise}>
                <View style={[styles.promiseIcon, { backgroundColor: t.primarySoft }]}>
                  <Icon name={p.icon} size={20} color="primary" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{p.title}</Text>
                  <Text variant="small" color="textMuted">
                    {p.detail}
                  </Text>
                </View>
              </Animated.View>
            ))}
          </View>
          {actions}
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <BrandPanel compact />
      <View style={[styles.sheet, { backgroundColor: t.background, paddingBottom: Math.max(insets.bottom, 18) }]}>{actions}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  desk: { flex: 1, flexDirection: 'row' },
  deskRight: { width: 520, padding: 40, justifyContent: 'center', gap: 28 },
  promise: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  promiseIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sheet: { padding: 20, gap: 10, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, marginTop: -24 },
});
