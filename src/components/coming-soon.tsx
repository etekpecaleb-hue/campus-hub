import { LinearGradient } from 'expo-linear-gradient';
import { ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';

import { Badge } from '@/components/ui/badge';
import { Icon, type IconName } from '@/components/ui/icon';
import { Screen } from '@/components/ui/layout';
import { Stripes } from '@/components/ui/stripes';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { Page } from '@/components/web/page';
import { useLayout } from '@/hooks/use-layout';
import { fonts, inkGlow, palette, radius, type GradientName } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Props = {
  title: string;
  emoji: string;
  gradient: GradientName;
  pitch: string;
  build: string;
  features: { icon: IconName; title: string; detail: string }[];
};

/** Placeholder for areas that land in a later prototype build — shows what's coming. */
export function ComingSoon({ title, emoji, pitch, build, features }: Props) {
  const t = useTheme();
  const { isDesktop, bottomSpace } = useLayout();

  const hero = (
    <Animated.View entering={ZoomIn.springify().damping(16)}>
      <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, isDesktop && { padding: 36, minHeight: 260 }]}>
        <View style={[styles.glow, { backgroundColor: palette.ember, width: 320, height: 320, right: -100, top: -130, opacity: 0.5 }]} />
        <View style={[styles.glow, { backgroundColor: palette.raspberry, width: 180, height: 180, left: -60, bottom: -90, opacity: 0.3 }]} />
        <Stripes color="rgba(255,255,255,0.045)" />
        <RNText style={{ fontSize: isDesktop ? 84 : 64 }}>{emoji}</RNText>
        <Badge label={build} tone="accent" icon="construct-outline" />
        <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 32 : 22, lineHeight: isDesktop ? 36 : 27, color: '#fff', maxWidth: 640 }}>{pitch}</Text>
      </LinearGradient>
    </Animated.View>
  );

  const list = features.map((f, i) => (
    <Animated.View
      key={f.title}
      entering={FadeInDown.delay(120 + i * 70).springify().damping(18)}
      style={[styles.row, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={[styles.icon, { backgroundColor: t.primarySoft }]}>
        <Icon name={f.icon} size={20} color="primary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{f.title}</Text>
        <Text variant="small" color="textMuted">
          {f.detail}
        </Text>
      </View>
    </Animated.View>
  ));

  if (isDesktop) {
    return (
      <Page>
        <Text variant="display">{title}</Text>
        {hero}
        <Grid minItemWidth={340} maxColumns={2} gap={14}>
          {list}
        </Grid>
      </Page>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: bottomSpace }}>
        <Text variant="h1">{title}</Text>
        {hero}
        <View style={{ gap: 10 }}>{list}</View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.xxl, padding: 22, gap: 12, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  icon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
