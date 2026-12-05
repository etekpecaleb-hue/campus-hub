import { LinearGradient } from 'expo-linear-gradient';
import { Children, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/web/page';
import { useLayout } from '@/hooks/use-layout';
import { fonts, radius } from '@/theme/tokens';
import { useGlow, useTheme } from '@/theme/use-theme';

/** Page wrapper for the business area: centred desktop page, padded scroll on phones. */
export function BizPage({ children }: { children: ReactNode }) {
  const { isDesktop, bottomSpace } = useLayout();
  if (isDesktop) return <Page>{children}</Page>;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

export { useNow } from '@/hooks/use-now';

export function Panel({ title, action, children, style }: { title?: string; action?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[styles.panel, { backgroundColor: t.surface, borderColor: t.border }, style]}>
      {(title || action) && (
        <View style={styles.panelHead}>
          {title && (
            <Text variant="h3" style={{ flex: 1 }}>
              {title}
            </Text>
          )}
          {action}
        </View>
      )}
      {children}
    </View>
  );
}

/**
 * KPI tiles in tidy rows: on desktop as many columns as fit, reduced to a count that divides the
 * tiles evenly (6 tiles → 3 × 2, never 5 + 1); on phones two columns, the last tile spanning both
 * when the count is odd.
 */
export function KpiGrid({ children, minItemWidth = 190, gap = 14 }: { children: ReactNode; minItemWidth?: number; gap?: number }) {
  const { isDesktop } = useLayout();
  const [width, setWidth] = useState(0);
  const items = Children.toArray(children);
  const n = items.length;
  let cols = isDesktop ? Math.max(1, Math.min(n, Math.floor((width + gap) / (minItemWidth + gap)))) : Math.min(2, n);
  while (isDesktop && cols > 2 && n % cols !== 0) cols--;
  const item = width > 0 ? Math.floor((width - 1 - gap * (cols - 1)) / cols) : 0;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {width > 0 &&
        items.map((child, i) => (
          <View key={i} style={{ width: !isDesktop && n % 2 === 1 && i === n - 1 ? width - 1 : item }}>
            {child}
          </View>
        ))}
    </View>
  );
}

export function KpiTile({ label, value, delta, icon, good = true }: { label: string; value: string; delta?: string; icon: IconName; good?: boolean }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <View style={[styles.kpi, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.kpiHead}>
        <View style={[styles.kpiIcon, { backgroundColor: t.primarySoft }]}>
          <Icon name={icon} size={18} color="primary" />
        </View>
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          {label}
        </Text>
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: fonts.display, fontSize: isDesktop ? 28 : 23, lineHeight: isDesktop ? 32 : 27, color: t.text }}>
        {value}
      </Text>
      {delta && (
        <View style={styles.inline}>
          <Icon name={good ? 'trending-up' : 'trending-down'} size={14} color={good ? 'success' : 'danger'} />
          <Text variant="small" color={good ? 'success' : 'danger'} numberOfLines={isDesktop ? undefined : 2} style={{ fontSize: 12, flexShrink: 1 }}>
            {delta}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Lightweight bar chart drawn with Views — no chart library to download. */
export function BarChart({
  data,
  height = 170,
  highlight,
  format = (n) => `${n}`,
}: {
  data: { label: string; value: number }[];
  height?: number;
  highlight?: number;
  format?: (n: number) => string;
}) {
  const t = useTheme();
  const glow = useGlow();
  const max = Math.max(...data.map((d) => d.value), 1);
  const hi = highlight ?? data.length - 1;
  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.bars, { height }]}>
        {data.map((d, i) => {
          const h = Math.max(6, (d.value / max) * (height - 26));
          const on = i === hi;
          return (
            <View key={`${d.label}-${i}`} style={styles.col}>
              {on && (
                <Text variant="caption" color="primary" style={{ fontSize: 10, letterSpacing: 0 }} numberOfLines={1}>
                  {format(d.value)}
                </Text>
              )}
              <Animated.View entering={FadeInUp.delay(i * 40).duration(350)} style={[styles.bar, { height: h, backgroundColor: on ? 'transparent' : t.primarySoft }]}>
                {on && <LinearGradient colors={glow} start={{ x: 0, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />}
              </Animated.View>
            </View>
          );
        })}
      </View>
      <View style={styles.labels}>
        {data.map((d, i) => (
          <Text key={`${d.label}-l${i}`} variant="small" color={i === hi ? 'text' : 'textFaint'} center style={{ flex: 1, fontSize: 11 }}>
            {d.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Horizontal share bars (e.g. orders by hostel). */
export function ShareBars({ data }: { data: { label: string; share: number }[] }) {
  const t = useTheme();
  const glow = useGlow();
  return (
    <View style={{ gap: 10 }}>
      {data.map((d, i) => (
        <View key={d.label} style={{ gap: 4 }}>
          <View style={styles.inline}>
            <Text variant="smallStrong" style={{ flex: 1 }}>
              {d.label}
            </Text>
            <Text variant="smallStrong" color="textMuted">
              {Math.round(d.share * 100)}%
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
            {i === 0 ? (
              <LinearGradient colors={glow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${d.share * 100}%` }]} />
            ) : (
              <View style={[styles.fill, { width: `${d.share * 100}%`, backgroundColor: t.primary, opacity: 0.35 + d.share }]} />
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 16 },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  kpi: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 8 },
  kpiHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  kpiIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  bar: { width: '100%', maxWidth: 44, borderRadius: 10, overflow: 'hidden' },
  labels: { flexDirection: 'row', gap: 8 },
  track: { height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 },
});
