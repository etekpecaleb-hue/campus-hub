import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Stripes } from '@/components/ui/stripes';
import { Text } from '@/components/ui/text';
import { semesterMonthly, type Billing, type PlanInfo } from '@/data/plans';
import { naira } from '@/lib/format';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Props = { plan: PlanInfo; billing: Billing; current: boolean; onChoose: () => void };

/** Free is a plain card; Plus is ink with an ember glow; Max is the full brand gradient. */
export function PlanCard({ plan: p, billing, current, onChoose }: Props) {
  const t = useTheme();
  const dark = p.key !== 'free';
  const fg = dark ? '#fff' : t.text;
  const muted = dark ? 'rgba(255,255,255,0.8)' : t.textMuted;

  const price =
    p.monthly === 0 ? '₦0' : billing === 'monthly' ? naira(p.monthly) : naira(p.semester);
  const per = p.monthly === 0 ? 'forever' : billing === 'monthly' ? '/month' : '/semester';
  const note = p.monthly > 0 && billing === 'semester' ? `${naira(semesterMonthly(p))}/mo · one month free` : undefined;

  const content: ReactNode = (
    <>
      {p.key === 'plus' && (
        <>
          <View style={[styles.glow, { backgroundColor: palette.ember, width: 220, height: 220, right: -80, top: -100, opacity: 0.5 }]} />
          <Stripes color="rgba(255,255,255,0.045)" />
        </>
      )}
      {p.key === 'max' && <Stripes color="rgba(255,255,255,0.08)" />}
      <View style={styles.between}>
        <Text variant="h3" style={{ color: fg }}>
          Hub {p.name}
        </Text>
        {current ? <Badge label="Current" tone="accent" /> : p.key === 'plus' ? <Badge label="Most popular" tone="accent" icon="flame" /> : null}
      </View>
      <View style={styles.priceRow}>
        <Text style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 38, color: fg }}>{price}</Text>
        <Text variant="smallStrong" style={{ color: muted, marginBottom: 5 }}>
          {per}
        </Text>
      </View>
      <Text variant="smallStrong" style={{ color: note ? (dark ? palette.volt : t.primary) : muted, marginTop: -6 }}>
        {note ?? p.tagline}
      </Text>
      <View style={{ gap: 7, flex: 1 }}>
        {p.perks.map((perk) => (
          <View key={perk} style={styles.inline}>
            <Icon name="checkmark-circle" size={16} tint={dark ? palette.volt : t.primary} />
            <Text variant="small" style={{ color: fg, flex: 1 }}>
              {perk}
            </Text>
          </View>
        ))}
      </View>
      <Button
        title={current ? 'Your current plan' : p.key === 'free' ? 'Switch to Free' : `Get ${p.name}`}
        variant={current ? 'secondary' : dark ? 'accent' : 'inverse'}
        disabled={current}
        full
        iconRight={current ? undefined : 'arrow-forward'}
        onPress={onChoose}
      />
    </>
  );

  if (!dark) {
    return <View style={[styles.plan, { backgroundColor: t.surface, borderColor: current ? t.primary : t.border }]}>{content}</View>;
  }
  return (
    <LinearGradient
      colors={p.key === 'plus' ? inkGlow : brandGlow}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.plan, { borderColor: current ? palette.volt : 'transparent' }]}>
      {content}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  plan: { borderRadius: radius.xxl, borderWidth: 2, padding: 20, gap: 12, overflow: 'hidden', minHeight: 330 },
  glow: { position: 'absolute', borderRadius: 999 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  priceRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
