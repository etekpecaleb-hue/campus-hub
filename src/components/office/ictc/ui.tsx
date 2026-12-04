import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import type { Service } from '@/data/ictc';
import { useLayout } from '@/hooks/use-layout';
import { chapter } from '@/theme/chapter';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** A navy band at the top of a section: title, one line, and an action or status on the right. */
export function Band({ eyebrow, title, subtitle, right, children }: { eyebrow: string; title: string; subtitle?: string; right?: ReactNode; children?: ReactNode }) {
  const { isDesktop } = useLayout();
  return (
    <View style={styles.band}>
      <LinearGradient colors={['#0B1430', chapter.colors.navy, '#2A1F5E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.bandRule} />
      <View style={[styles.bandTop, !isDesktop && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flex: isDesktop ? 1 : undefined, gap: 4 }}>
          <Text variant="caption" style={{ color: chapter.colors.goldSoft }}>
            {eyebrow}
          </Text>
          <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 30 : 24, lineHeight: isDesktop ? 34 : 28, color: '#fff' }}>{title}</Text>
          {subtitle && (
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)' }}>
              {subtitle}
            </Text>
          )}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** Service health pills for the status band. */
export function ServicePills({ services }: { services: Service[] }) {
  return (
    <View style={styles.pills}>
      {services.map((s) => {
        const color = s.status === 'ok' ? '#3DDC84' : s.status === 'pending' ? chapter.colors.gold : '#FF8A7A';
        return (
          <View key={s.name} style={styles.pill}>
            <View style={[styles.dot, { backgroundColor: color }]} />
            <Text variant="smallStrong" style={{ color: '#fff', fontSize: 12 }}>
              {s.name}
            </Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12 }}>
              {s.note}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export type Column = { label: string; width?: DimensionValue; flex?: number; align?: 'left' | 'right' };

/**
 * A clean table on desktop (header row, hairline rows). On phones each row becomes a stacked card,
 * with the first cell as the title and the rest labelled underneath.
 */
export function Table({ columns, rows, empty = 'Nothing here yet.' }: { columns: Column[]; rows: { key: string; cells: ReactNode[] }[]; empty?: string }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  if (!rows.length) return <Text color="textMuted">{empty}</Text>;
  if (!isDesktop) {
    return (
      <View style={{ gap: 10 }}>
        {rows.map((r) => (
          <View key={r.key} style={[styles.card, { borderColor: t.border, backgroundColor: t.surfaceSolid }]}>
            <View>{r.cells[0]}</View>
            {r.cells.slice(1).map((c, i) => (
              <View key={i} style={styles.cardRow}>
                <Text variant="small" color="textFaint" style={{ width: 92 }}>
                  {columns[i + 1]?.label}
                </Text>
                <View style={{ flex: 1, alignItems: 'flex-start' }}>{c}</View>
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  }
  return (
    <View>
      <View style={[styles.tr, styles.th, { borderColor: t.border }]}>
        {columns.map((c) => (
          <Text key={c.label} variant="caption" color="textFaint" style={[cell(c), { textAlign: c.align === 'right' ? 'right' : 'left' }]}>
            {c.label}
          </Text>
        ))}
      </View>
      {rows.map((r) => (
        <View key={r.key} style={[styles.tr, { borderColor: t.border }]}>
          {r.cells.map((c, i) => (
            <View key={i} style={[cell(columns[i]), { minWidth: 0, overflow: 'hidden', alignItems: columns[i]?.align === 'right' ? 'flex-end' : 'stretch' }]}>
              {c}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const cell = (c?: Column) => (c?.width ? { width: c.width } : { flex: c?.flex ?? 1 });

export type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'violet';

/** A small coloured status label. */
export function Status({ label, tone }: { label: string; tone: Tone }) {
  const t = useTheme();
  const bg = tone === 'success' ? t.successSoft : tone === 'warning' ? t.warningSoft : tone === 'danger' ? t.dangerSoft : tone === 'violet' ? t.violetSoft : t.surfaceAlt;
  const fg = tone === 'neutral' ? 'textMuted' : tone;
  return (
    <View style={[styles.status, { backgroundColor: bg }]}>
      <Text variant="smallStrong" color={fg} style={{ fontSize: 11 }}>
        {label}
      </Text>
    </View>
  );
}

/** A row in "Needs your attention": icon, text, count, chevron. */
export function AttentionRow({ icon, text, count, tone, onPress }: { icon: IconName; text: string; count: number; tone: Tone; onPress: () => void }) {
  const t = useTheme();
  const color = count ? (tone === 'neutral' ? 'textMuted' : tone) : 'textFaint';
  return (
    <Tap scaleTo={0.99} onPress={onPress} accessibilityRole="button" style={[styles.attention, { borderColor: t.border }]}>
      <Icon name={icon} size={18} color={color} />
      <Text variant="bodyStrong" style={{ flex: 1 }} color={count ? 'text' : 'textMuted'}>
        {text}
      </Text>
      <Text variant="h3" color={color}>
        {count}
      </Text>
      <Icon name="chevron-forward" size={16} color="textFaint" />
    </Tap>
  );
}

export function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} accessibilityRole="link" hitSlop={8}>
      <Text variant="smallStrong" color="primary">
        {label} →
      </Text>
    </Tap>
  );
}

export function Cols({ children, ratio = [3, 2] }: { children: [ReactNode, ReactNode]; ratio?: [number, number] }) {
  const { isDesktop } = useLayout();
  if (!isDesktop) return <View style={{ gap: 18 }}>{children}</View>;
  return (
    <View style={{ flexDirection: 'row', gap: 18, alignItems: 'flex-start' }}>
      <View style={{ flex: ratio[0], gap: 18, minWidth: 0 }}>{children[0]}</View>
      <View style={{ flex: ratio[1], gap: 18, minWidth: 0 }}>{children[1]}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { borderRadius: radius.xxl, overflow: 'hidden', padding: 22, gap: 18 },
  bandRule: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: chapter.colors.gold },
  bandTop: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  th: { paddingVertical: 8 },
  card: { gap: 8, padding: 12, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  attention: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
});
