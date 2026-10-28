import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { campus } from '@/data/campus';
import { photos } from '@/data/photos';
import { useLayout } from '@/hooks/use-layout';
import { brandGlow, fonts, gradients, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const STEPS = 5;

/** The left-hand brand panel on desktop (and the welcome screen's backdrop on phones). */
export function BrandPanel({ compact }: { compact?: boolean }) {
  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.brand, compact && { padding: 24 }]}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 520, height: 520, right: -200, top: -200, opacity: 0.45 }]} />
      <View style={[styles.glow, { backgroundColor: palette.raspberry, width: 320, height: 320, left: -120, bottom: -140, opacity: 0.3 }]} />
      <Stripes color="rgba(255,255,255,0.04)" />
      <View style={styles.logoRow}>
        <LinearGradient colors={[...gradients.ember]} style={styles.logo}>
          <Icon name="planet" size={22} tint="#fff" />
        </LinearGradient>
        <Text style={{ fontFamily: fonts.display, fontSize: 22, color: '#fff' }}>campus hub</Text>
      </View>

      {compact ? (
        <View style={styles.collageCompact} pointerEvents="none">
          <Photo id={photos.sunset} requestWidth={150} requestHeight={190} width={118} height={150} radius={18} style={[styles.card, { transform: [{ rotate: '-8deg' }], left: 0, top: 26 }]} />
          <Photo id={photos.jollof} requestWidth={150} requestHeight={150} width={118} height={118} radius={18} style={[styles.card, { transform: [{ rotate: '6deg' }], left: 100, top: 0 }]} />
          <Photo id={photos.dance} requestWidth={150} requestHeight={180} width={118} height={140} radius={18} style={[styles.card, { transform: [{ rotate: '-2deg' }], left: 196, top: 36 }]} />
          <Photo id={photos.amaka} requestWidth={110} requestHeight={110} faces width={60} height={60} radius={30} style={[styles.card, { left: 112, top: 128, borderWidth: 3, borderColor: '#fff' }]} />
        </View>
      ) : (
        <View style={styles.collage} pointerEvents="none">
          <Photo id={photos.sunset} requestWidth={220} requestHeight={280} width={190} height={240} radius={22} style={[styles.card, { transform: [{ rotate: '-7deg' }], left: 0, top: 30 }]} />
          <Photo id={photos.jollof} requestWidth={220} requestHeight={220} width={180} height={180} radius={22} style={[styles.card, { transform: [{ rotate: '6deg' }], left: 170, top: 0 }]} />
          <Photo id={photos.dance} requestWidth={220} requestHeight={240} width={180} height={210} radius={22} style={[styles.card, { transform: [{ rotate: '-3deg' }], left: 150, top: 190 }]} />
          <Photo id={photos.amaka} requestWidth={120} requestHeight={120} faces width={86} height={86} radius={43} style={[styles.card, { left: 20, top: 250, borderWidth: 3, borderColor: '#fff' }]} />
        </View>
      )}

      <View style={{ gap: 12 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: compact ? 34 : 46, lineHeight: compact ? 38 : 50, color: '#fff' }}>
          Your whole campus.{'\n'}One app.
        </Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 16, lineHeight: 24, color: 'rgba(255,255,255,0.8)', maxWidth: 440 }}>
          Order food, join your department and hostel, chat with classmates and get every past question — built to work on any network.
        </Text>
        <View style={styles.stats}>
          {[
            ['4.8k', `students at ${campus.short}`, 'students'],
            ['62', 'campus vendors', 'vendors'],
            ['1.2k', 'past questions', 'past questions'],
          ].map(([n, label, short]) => (
            <View key={label} style={[styles.stat, compact && styles.statCompact]}>
              <Text style={{ fontFamily: fonts.display, fontSize: compact ? 18 : 22, color: palette.volt }}>{n}</Text>
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>
                {compact ? short : label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </LinearGradient>
  );
}

/** Shared layout for sign-up steps: progress, back, title, content, pinned footer. Omit `step` to hide the progress bar. */
export function OnboardingFrame({
  step,
  title,
  subtitle,
  children,
  footer,
  back = true,
}: {
  step?: number;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  back?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();

  const form = (
    <View style={isDesktop ? styles.formDesk : styles.form}>
      {(back || step !== undefined) && (
        <View style={styles.top}>
          {back && (
            <Tap onPress={() => (router.canGoBack() ? router.back() : router.replace('/onboarding'))} accessibilityLabel="Back" style={[styles.back, { backgroundColor: t.surfaceAlt }]}>
              <Icon name="chevron-back" size={20} />
            </Tap>
          )}
          {step !== undefined && (
            <>
              <View style={styles.progress}>
                {Array.from({ length: STEPS }, (_, i) => (
                  <View key={i} style={[styles.seg, { backgroundColor: t.surfaceAlt }]}>
                    {i < step && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />}
                  </View>
                ))}
              </View>
              <Text variant="smallStrong" color="textMuted">
                {step}/{STEPS}
              </Text>
            </>
          )}
        </View>
      )}
      <ScrollView
        // On desktop the column is centred, so the scroller sizes to its content and only shrinks when the window is short.
        style={isDesktop ? styles.scrollDesk : undefined}
        contentContainerStyle={{ gap: 18, paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        <Animated.View entering={FadeInDown.duration(350)} style={{ gap: 6 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: t.text }}>{title}</Text>
          {subtitle !== undefined && (typeof subtitle === 'string' ? <Text color="textMuted">{subtitle}</Text> : subtitle)}
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(80).duration(350)} style={{ gap: 14 }}>
          {children}
        </Animated.View>
      </ScrollView>
      {footer && <View style={{ gap: 10, paddingBottom: isDesktop ? 0 : Math.max(insets.bottom, 16) }}>{footer}</View>}
    </View>
  );

  if (isDesktop) {
    return (
      <View style={[styles.desk, { backgroundColor: t.background }]}>
        <BrandPanel />
        <View style={styles.deskRight}>{form}</View>
      </View>
    );
  }
  return <View style={{ flex: 1, backgroundColor: t.background, paddingTop: insets.top + 8, paddingHorizontal: 20 }}>{form}</View>;
}

/** A selectable card used for multiple-choice steps. */
export function ChoiceCard({ title, detail, icon, selected, onPress }: { title: string; detail: string; icon: Parameters<typeof Icon>[0]['name']; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap scaleTo={0.98} onPress={onPress} style={[styles.choice, { backgroundColor: selected ? t.primarySoft : t.surface, borderColor: selected ? t.primary : t.border }]}>
      <View style={[styles.choiceIcon, { backgroundColor: selected ? t.primary : t.surfaceAlt }]}>
        <Icon name={icon} size={20} tint={selected ? '#fff' : t.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="small" color="textMuted">
          {detail}
        </Text>
      </View>
      <View style={[styles.radio, { borderColor: selected ? t.primary : t.border }]}>{selected && <View style={[styles.radioDot, { backgroundColor: t.primary }]} />}</View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  brand: { flex: 1, padding: 48, justifyContent: 'space-between', overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  collage: { height: 400, width: 380, alignSelf: 'center' },
  collageCompact: { height: 196, width: 314, alignSelf: 'center' },
  card: { position: 'absolute', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } },
  stats: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 8 },
  stat: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.07)' },
  statCompact: { paddingHorizontal: 12, paddingVertical: 8 },
  desk: { flex: 1, flexDirection: 'row' },
  deskRight: { width: 520, padding: 40, justifyContent: 'center' },
  form: { flex: 1, gap: 18 },
  // RN-web turns `flex: 0` into a 0% basis, which collapses the column — spell the longhands out.
  formDesk: { gap: 18, flexGrow: 0, flexShrink: 1, flexBasis: 'auto', maxHeight: '100%' },
  scrollDesk: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  progress: { flex: 1, flexDirection: 'row', gap: 6 },
  seg: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xl, borderWidth: 1.5 },
  choiceIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 11, height: 11, borderRadius: 6 },
});
