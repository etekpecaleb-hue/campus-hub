import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { BarChart, BizPage, Panel } from '@/components/business/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Stepper } from '@/components/ui/stepper';
import { Stripes } from '@/components/ui/stripes';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Grid } from '@/components/web/grid';
import { adPlans, adResults, BUSINESS_VENDOR_ID } from '@/data/business';
import { vendorById } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { compact, naira } from '@/lib/format';
import { useBusiness } from '@/store/business';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const BOOST_PER_DAY = 700;
const DAY_LABELS = ['1', '5', '9', '13', '17', '21', '25', '28'];

export default function BusinessAds() {
  const t = useTheme();
  const { isDesktop } = useLayout();
  const plan = useBusiness((s) => s.adPlan);
  const setAdPlan = useBusiness((s) => s.setAdPlan);
  const boosts = useBusiness((s) => s.boosts);
  const addBoost = useBusiness((s) => s.addBoost);
  const vendor = vendorById(BUSINESS_VENDOR_ID)!;
  const items = vendor.menu.flatMap((s) => s.items).filter((i) => !i.soldOut);
  const [boostItem, setBoostItem] = useState(items[0].name);
  const [days, setDays] = useState(3);
  const [targets, setTargets] = useState<Record<string, boolean>>({ 'Amina Hall': true, 'Lunch 12–2pm': true });
  const roi = Math.round(adResults.sales / adResults.spent);

  return (
    <BizPage>
      <Animated.View entering={FadeInDown.springify().damping(18)}>
        <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, isDesktop && { padding: 30 }]}>
          <View style={[styles.glow, { backgroundColor: palette.ember, width: 380, height: 380, right: -120, top: -170, opacity: 0.45 }]} />
          <Stripes color="rgba(255,255,255,0.045)" />
          <View style={styles.inline}>
            <Badge label="October results" tone="accent" icon="stats-chart" />
            <Badge label="Boost plan" tone="inverse" icon="megaphone" />
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: isDesktop ? 38 : 28, lineHeight: isDesktop ? 42 : 32, color: '#fff' }}>
            Your ad brought {adResults.orders} orders{'\n'}worth {naira(adResults.sales)}.
          </Text>
          <View style={[styles.stats, !isDesktop && { flexWrap: 'wrap' }]}>
            {(
              [
                ['Views', compact(adResults.views)],
                ['Taps', `${adResults.taps}`],
                ['Orders', `${adResults.orders}`],
                ['Return', `${roi}×`],
              ] as const
            ).map(([label, value]) => (
              <View key={label} style={styles.stat}>
                <Text style={{ fontFamily: fonts.display, fontSize: 28, color: label === 'Return' ? palette.volt : '#fff' }}>{value}</Text>
                <Text variant="small" style={{ color: 'rgba(255,255,255,0.75)' }}>
                  {label}
                </Text>
              </View>
            ))}
          </View>
          <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)' }}>
            You spent {naira(adResults.spent)} and earned {naira(adResults.sales)} — most orders came from {adResults.topHostel} between {adResults.bestSlot}. Ad fees come out of your payouts, so there’s nothing to transfer.
          </Text>
        </LinearGradient>
      </Animated.View>

      <Grid minItemWidth={380} maxColumns={2} gap={16}>
        <Panel title="Ad views this month">
          <BarChart data={adResults.daily.map((v, i) => ({ label: DAY_LABELS[i], value: v }))} format={(n) => compact(n)} height={150} />
        </Panel>
        <Panel title="Who sees your ads">
          <Text variant="small" color="textMuted">
            Pick where and when your sponsored spot appears.
          </Text>
          <View style={[styles.inline, { flexWrap: 'wrap' }]}>
            {['Amina Hall', 'Kuti Hall', 'Bello Hall', 'Faculty of Science', '100L freshers', 'Lunch 12–2pm', 'Evening 6–9pm'].map((x) => (
              <Chip key={x} label={x} selected={!!targets[x]} onPress={() => setTargets({ ...targets, [x]: !targets[x] })} />
            ))}
          </View>
          <View style={[styles.rule, { backgroundColor: t.successSoft }]}>
            <Icon name="shield-checkmark" size={16} color="success" />
            <Text variant="small" style={{ flex: 1 }}>
              Ads need a 3.5★+ rating — you’re at 4.8★. Students only ever see one sponsored spot in the top five results.
            </Text>
          </View>
        </Panel>
      </Grid>

      <View style={{ gap: 12 }}>
        <Text variant="h2">Monthly ad plans</Text>
        <Grid minItemWidth={260} maxColumns={3} gap={16}>
          {adPlans.map((p) => {
            const current = plan === p.id;
            const dark = p.id === 'headliner';
            const body = (
              <>
                {dark && <Stripes color="rgba(255,255,255,0.07)" />}
                <View style={styles.between}>
                  <Text variant="h3" style={{ color: dark ? '#fff' : t.text }}>
                    {p.name}
                  </Text>
                  {current && <Badge label="Current" tone="accent" />}
                </View>
                <Text style={{ fontFamily: fonts.display, fontSize: 30, color: dark ? '#fff' : t.text }}>
                  {naira(p.price)}
                  <Text variant="small" style={{ color: dark ? 'rgba(255,255,255,0.8)' : t.textMuted }}>
                    {' '}
                    / month
                  </Text>
                </Text>
                <View style={{ gap: 6, flex: 1 }}>
                  {p.perks.map((perk) => (
                    <View key={perk} style={styles.inline}>
                      <Icon name="checkmark-circle" size={16} tint={dark ? palette.volt : t.primary} />
                      <Text variant="small" style={{ color: dark ? '#fff' : t.text, flex: 1 }}>
                        {perk}
                      </Text>
                    </View>
                  ))}
                </View>
                <Button
                  title={current ? 'Cancel plan' : `Switch to ${p.name}`}
                  variant={current ? 'secondary' : dark ? 'accent' : 'inverse'}
                  full
                  onPress={() => {
                    setAdPlan(current ? null : p.id);
                    toast(current ? 'Plan cancelled at the end of this month' : `${p.name} starts today — paid from your payouts`, current ? '👋🏾' : '📣');
                  }}
                />
              </>
            );
            return dark ? (
              <LinearGradient key={p.id} colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.plan, { borderColor: current ? palette.volt : 'transparent' }]}>
                {body}
              </LinearGradient>
            ) : (
              <View key={p.id} style={[styles.plan, { backgroundColor: t.surface, borderColor: current ? t.primary : t.border }]}>
                {body}
              </View>
            );
          })}
        </Grid>
      </View>

      <Panel title="Boost one dish" action={<Badge label={`${naira(BOOST_PER_DAY)} / day`} tone="primary" />}>
        <Text variant="small" color="textMuted">
          No plan needed — push a single item to the top of Food for a few days. Great for a new dish or a weekend special.
        </Text>
        <View style={[styles.inline, { flexWrap: 'wrap' }]}>
          {items.slice(0, 6).map((i) => (
            <Chip key={i.id} label={i.name} emoji={i.emoji} selected={boostItem === i.name} onPress={() => setBoostItem(i.name)} />
          ))}
        </View>
        <View style={[styles.between, { flexWrap: 'wrap' }]}>
          <View style={styles.inline}>
            <Text variant="bodyStrong">Days</Text>
            <Stepper value={days} onIncrement={() => setDays(Math.min(14, days + 1))} onDecrement={() => setDays(Math.max(1, days - 1))} />
          </View>
          <Button
            title={`Boost for ${days} day${days > 1 ? 's' : ''} · ${naira(days * BOOST_PER_DAY)}`}
            variant="brand"
            icon="rocket"
            onPress={() => {
              addBoost(boostItem, days);
              toast(`${boostItem} is boosted for ${days} day${days > 1 ? 's' : ''}`, '🚀');
            }}
          />
        </View>
        {boosts.length > 0 && (
          <View style={{ gap: 6 }}>
            {boosts.map((b, i) => (
              <View key={`${b.itemName}-${i}`} style={styles.inline}>
                <Icon name="rocket" size={14} color="primary" />
                <Text variant="small">
                  {b.itemName} — boosted for {b.days} day{b.days > 1 ? 's' : ''}
                </Text>
              </View>
            ))}
          </View>
        )}
      </Panel>
    </BizPage>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.xxl, padding: 22, gap: 16, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flexGrow: 1, minWidth: 110, padding: 12, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.07)' },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.md },
  plan: { borderRadius: radius.xxl, borderWidth: 2, padding: 20, gap: 10, overflow: 'hidden', minHeight: 300 },
});
