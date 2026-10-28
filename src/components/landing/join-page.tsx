import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Props = {
  eyebrow: string;
  title: string;
  subtitle: string;
  photo: string;
  /** The pitch beside the form: earnings, pricing, rules. */
  aside: ReactNode;
  /** The application form. */
  children: ReactNode;
};

/** Public application pages (vendor, runner): pitch on the left, form on the right. */
export function JoinPage({ eyebrow, title, subtitle, photo, aside, children }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/welcome'));

  const banner = (
    <View style={[styles.banner, isDesktop && { borderRadius: radius.xxl }]}>
      <Photo id={photo} requestWidth={1000} requestHeight={480} style={StyleSheet.absoluteFill} fallbackGradient="dusk" />
      <LinearGradient colors={['rgba(13,12,29,0.15)', 'rgba(13,12,29,0.88)']} style={StyleSheet.absoluteFill} />
      <Stripes color="rgba(255,255,255,0.04)" />
      {!isDesktop && (
        <View style={{ position: 'absolute', top: insets.top + 10, left: 14 }}>
          <CircleButton icon="chevron-back" label="Back" variant="glass" onPress={back} />
        </View>
      )}
      <View style={styles.bannerBody}>
        <Text variant="caption" style={{ color: '#FFB547' }}>
          {eyebrow}
        </Text>
        <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 40 : 30, lineHeight: isDesktop ? 44 : 34, color: '#fff' }}>{title}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 16, lineHeight: 24, color: 'rgba(255,255,255,0.85)' }}>{subtitle}</Text>
      </View>
    </View>
  );

  if (isDesktop) {
    return (
      <View style={{ flex: 1, backgroundColor: t.background }}>
        <View style={[styles.top, { borderBottomColor: t.border }]}>
          <Tap onPress={() => router.push('/welcome')} style={styles.inline}>
            <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.logo}>
              <Icon name="planet" size={18} tint="#fff" />
            </LinearGradient>
            <Text style={{ fontFamily: fonts.display, fontSize: 19, color: t.text }}>campus hub</Text>
          </Tap>
          <View style={{ flex: 1 }} />
          <Button title="Back to home" icon="arrow-back" size="sm" variant="ghost" onPress={back} />
        </View>
        <ScrollView contentContainerStyle={styles.deskScroll}>
          <View style={styles.desk}>
            <View style={{ flex: 1, gap: 24 }}>
              {banner}
              {aside}
            </View>
            <Animated.View entering={FadeInDown.springify().damping(18)} style={[styles.form, { backgroundColor: t.surface, borderColor: t.border }]}>
              {children}
            </Animated.View>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.background }} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) }} keyboardShouldPersistTaps="handled">
      {banner}
      <View style={{ padding: 16, gap: 20 }}>
        {aside}
        <View style={[styles.form, { backgroundColor: t.surface, borderColor: t.border }]}>{children}</View>
      </View>
    </ScrollView>
  );
}

/** Shown in place of the form once an application is sent. */
export function Submitted({ title, body, steps, primary, secondary }: { title: string; body: string; steps: string[]; primary: { label: string; onPress: () => void }; secondary?: { label: string; onPress: () => void } }) {
  const t = useTheme();
  return (
    <View style={{ gap: 18 }}>
      <Animated.View entering={ZoomIn.springify().damping(10)} style={[styles.check, { backgroundColor: t.success }]}>
        <Icon name="checkmark" size={38} tint="#fff" />
      </Animated.View>
      <View style={{ gap: 6 }}>
        <Text variant="h2">{title}</Text>
        <Text color="textMuted">{body}</Text>
      </View>
      <View style={{ gap: 12 }}>
        {steps.map((s, i) => (
          <View key={s} style={styles.step}>
            <View style={[styles.stepNum, { backgroundColor: t.primarySoft }]}>
              <Text variant="smallStrong" color="primary">
                {i + 1}
              </Text>
            </View>
            <Text style={{ flex: 1 }}>{s}</Text>
          </View>
        ))}
      </View>
      <Button title={primary.label} variant="brand" full iconRight="arrow-forward" onPress={primary.onPress} />
      {secondary && <Button title={secondary.label} variant="secondary" full onPress={secondary.onPress} />}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', height: 64, paddingHorizontal: 28, borderBottomWidth: StyleSheet.hairlineWidth },
  banner: { minHeight: 300, justifyContent: 'flex-end', overflow: 'hidden' },
  bannerBody: { padding: 24, gap: 8 },
  deskScroll: { paddingHorizontal: 28, paddingTop: 28, paddingBottom: 56 },
  desk: { flexDirection: 'row', gap: 32, alignItems: 'flex-start', width: '100%', maxWidth: 1180, alignSelf: 'center' },
  form: { width: '100%', maxWidth: 480, padding: 22, gap: 18, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth },
  check: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNum: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
