import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/web/page';
import { useLayout } from '@/hooks/use-layout';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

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

/** Re-renders every `ms` so "3 min ago" timers stay honest. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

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

export function KpiTile({ label, value, delta, icon, good = true }: { label: string; value: string; delta?: string; icon: IconName; good?: boolean }) {
  const t = useTheme();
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
      <Text style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 32, color: t.text }}>{value}</Text>
      {delta && (
        <View style={styles.inline}>
          <Icon name={good ? 'trending-up' : 'trending-down'} size={14} color={good ? 'success' : 'danger'} />
          <Text variant="small" color={good ? 'success' : 'danger'} style={{ fontSize: 12 }}>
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
                {on && <LinearGradient colors={brandGlow} start={{ x: 0, y: 1 }} end={{ x: 0, y: 0 }} style={StyleSheet.absoluteFill} />}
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
              <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.fill, { width: `${d.share * 100}%` }]} />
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
