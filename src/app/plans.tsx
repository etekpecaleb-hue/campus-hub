import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PaymentOverlay, PaymentPicker, type PayStage } from '@/components/pay/payment';
import { PlanCard } from '@/components/plans/plan-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton, Divider, Header, Screen } from '@/components/ui/layout';
import { Segmented } from '@/components/ui/segmented';
import { Stepper } from '@/components/ui/stepper';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import { COMPARISON, FAQ, monthlyCost, planInfo, planPrice, PLANS, type Billing, type PlanInfo } from '@/data/plans';
import { useLayout } from '@/hooks/use-layout';
import { naira } from '@/lib/format';
import { useOrders, type PaymentMethod } from '@/store/orders';
import { usePayments } from '@/store/payments';
import { PLAN_LABEL, useSettings, type Plan } from '@/store/settings';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const TRUST: { icon: IconName; text: string }[] = [
  { icon: 'refresh-circle-outline', text: 'Cancel anytime' },
  { icon: 'cash-outline', text: 'Prices in naira — no FX surprises' },
  { icon: 'leaf-outline', text: 'Data Saver free forever' },
];

export default function PlansScreen() {
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ choose?: Plan }>();
  const plan = useSettings((s) => s.plan);
  const [billing, setBilling] = useState<Billing>('monthly');
  const [choosing, setChoosing] = useState<Plan | undefined>(params.choose && params.choose !== plan ? params.choose : undefined);

  const toggle = (
    <View style={{ width: isDesktop ? 360 : '100%', alignSelf: isDesktop ? 'flex-start' : 'stretch' }}>
      <Segmented<Billing>
        value={billing}
        onChange={setBilling}
        options={[
          { key: 'monthly', label: 'Monthly' },
          { key: 'semester', label: 'Semester', sub: '1 month free' },
        ]}
      />
    </View>
  );

  const cards = PLANS.map((p, i) => (
    <Animated.View key={p.key} entering={FadeInDown.delay(i * 70).duration(220)} style={{ flex: 1 }}>
      <PlanCard plan={p} billing={billing} current={p.key === plan} onChoose={() => setChoosing(p.key)} />
    </Animated.View>
  ));

  const trust = (
    <View style={styles.trust}>
      {TRUST.map((x) => (
        <View key={x.text} style={styles.inline}>
          <Icon name={x.icon} size={16} color="success" />
          <Text variant="smallStrong" color="textMuted">
            {x.text}
          </Text>
        </View>
      ))}
    </View>
  );

  const sheet = choosing ? <PlanCheckout target={planInfo(choosing)} billing={billing} onClose={() => setChoosing(undefined)} /> : null;

  if (isDesktop) {
    return (
      <View style={{ flex: 1 }}>
        <Page>
          <PageHeader eyebrow="Hub plans" title="Pick the plan that pays for itself" subtitle="Every plan gets the whole campus. Paid plans just remove the fees — and we’ll tell you honestly if Free is cheaper for you." />
          <View style={{ gap: 16 }}>
            {toggle}
            <Grid minItemWidth={300} maxColumns={3} gap={18}>
              {cards}
            </Grid>
            {trust}
          </View>
          <View style={styles.deskCols}>
            <View style={{ flex: 1, gap: 14 }}>
              <Text variant="h2">Will it pay for itself?</Text>
              <Calculator onChoose={setChoosing} />
            </View>
            <View style={{ flex: 1.2, gap: 14 }}>
              <Text variant="h2">Compare everything</Text>
              <Comparison />
            </View>
          </View>
          <View style={{ gap: 14, maxWidth: 820 }}>
            <Text variant="h2">Questions</Text>
            <Faq />
          </View>
        </Page>
        {sheet}
      </View>
    );
  }

  return (
    <Screen>
      <Header title="Hub plans" subtitle={`You’re on ${PLAN_LABEL[plan]}`} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 48 }}>
        {toggle}
        <View style={{ gap: 14 }}>{cards}</View>
        {trust}
        <Text variant="h2">Will it pay for itself?</Text>
        <Calculator onChoose={setChoosing} />
        <Text variant="h2">Compare everything</Text>
        <Comparison />
        <Text variant="h2">Questions</Text>
        <Faq />
      </ScrollView>
      {sheet}
    </Screen>
  );
}

const BASKETS = [
  { key: '1500', label: '₦1.5k' },
  { key: '3000', label: '₦3k' },
  { key: '5000', label: '₦5k+' },
];

function Calculator({ onChoose }: { onChoose: (plan: Plan) => void }) {
  const t = useTheme();
  const current = useSettings((s) => s.plan);
  const [orders, setOrders] = useState(4);
  const [deliveries, setDeliveries] = useState(2);
  const [basket, setBasket] = useState('3000');

  const costs = PLANS.map((p) => ({ plan: p, cost: monthlyCost(p.key, orders, deliveries, Number(basket)) }));
  const best = costs.reduce((a, b) => (b.cost.total < a.cost.total ? b : a));
  const free = costs[0].cost.total;
  const saving = free - best.cost.total;
  const max = Math.max(...costs.map((c) => c.cost.total), 1);

  return (
    <Card style={{ gap: 16 }}>
      <Row label="Orders a week" detail="Food, printing, laundry — anything">
        <Stepper
          removable={false}
          value={orders}
          onIncrement={() => setOrders((n) => Math.min(21, n + 1))}
          onDecrement={() => {
            // Deliveries can never outnumber orders.
            const next = Math.max(1, orders - 1);
            setOrders(next);
            setDeliveries((d) => Math.min(d, next));
          }}
        />
      </Row>
      <Row label="Of those, delivered" detail="The rest you pick up">
        <Stepper removable={false} min={0} value={deliveries} onIncrement={() => setDeliveries((n) => Math.min(orders, n + 1))} onDecrement={() => setDeliveries((n) => Math.max(0, n - 1))} />
      </Row>
      <View style={{ gap: 8 }}>
        <Text variant="bodyStrong">Typical order</Text>
        <Segmented value={basket} onChange={setBasket} options={BASKETS} />
      </View>
      <Divider />
      <View style={{ gap: 10 }}>
        {costs.map(({ plan: p, cost }) => {
          const isBest = p.key === best.plan.key;
          return (
            <View key={p.key} style={{ gap: 4 }}>
              <View style={styles.between}>
                <Text variant={isBest ? 'bodyStrong' : 'body'}>
                  Hub {p.name}
                  {isBest ? ' · best for you' : ''}
                </Text>
                <Text variant="price">{naira(cost.total)}/mo</Text>
              </View>
              <View style={[styles.bar, { backgroundColor: t.surfaceAlt }]}>
                <View style={[styles.barFill, { width: `${Math.max(4, (cost.total / max) * 100)}%`, backgroundColor: isBest ? t.success : t.textFaint }]} />
              </View>
              <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
                {naira(cost.fees)} in fees{cost.subscription ? ` + ${naira(cost.subscription)} plan` : ''}
              </Text>
            </View>
          );
        })}
      </View>
      <View style={[styles.verdict, { backgroundColor: best.plan.key === 'free' ? t.surfaceAlt : t.successSoft }]}>
        <Icon name={best.plan.key === 'free' ? 'thumbs-up' : 'sparkles'} size={18} color={best.plan.key === 'free' ? 'textMuted' : 'success'} />
        <Text variant="smallStrong" style={{ flex: 1, color: best.plan.key === 'free' ? t.textMuted : t.success }}>
          {best.plan.key === 'free'
            ? 'Stay on Free — at this pace a plan would cost you more than it saves.'
            : `Hub ${best.plan.name} saves you about ${naira(saving)} a month (${naira(saving * 5)} a semester).`}
        </Text>
      </View>
      {best.plan.key !== 'free' && best.plan.key !== current && <Button title={`Get Hub ${best.plan.name}`} variant="brand" full onPress={() => onChoose(best.plan.key)} />}
    </Card>
  );
}

function Row({ label, detail, children }: { label: string; detail: string; children: ReactNode }) {
  return (
    <View style={styles.between}>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        <Text variant="small" color="textMuted">
          {detail}
        </Text>
      </View>
      {children}
    </View>
  );
}

function Comparison() {
  const t = useTheme();
  const current = useSettings((s) => s.plan);
  return (
    <Card padded={false}>
      <View style={[styles.tableRow, { backgroundColor: t.surfaceAlt }]}>
        <Text variant="caption" color="textMuted" style={styles.featureCell}>
          Feature
        </Text>
        {PLANS.map((p) => (
          <Text key={p.key} variant="caption" color={p.key === current ? 'primary' : 'textMuted'} style={styles.valueCell}>
            {p.name}
          </Text>
        ))}
      </View>
      {COMPARISON.map((row, i) => (
        <View key={row.feature}>
          {i > 0 && <Divider />}
          <View style={styles.tableRow}>
            <Text variant="small" style={styles.featureCell}>
              {row.feature}
            </Text>
            {row.values.map((v, j) => (
              <View key={j} style={[styles.valueCell, PLANS[j].key === current && { backgroundColor: t.primarySoft }]}>
                {v === '✓' ? (
                  <Icon name="checkmark-circle" size={18} color="success" />
                ) : v === '—' ? (
                  <Text variant="small" color="textFaint">
                    —
                  </Text>
                ) : (
                  <Text variant="smallStrong" center style={{ fontSize: 12 }}>
                    {v}
                  </Text>
                )}
              </View>
            ))}
          </View>
        </View>
      ))}
    </Card>
  );
}

function Faq() {
  const [open, setOpen] = useState<number | undefined>(0);
  return (
    <Card padded={false}>
      {FAQ.map((f, i) => (
        <View key={f.q}>
          {i > 0 && <Divider />}
          <Tap scaleTo={0.99} onPress={() => setOpen(open === i ? undefined : i)} style={styles.faqQ} accessibilityRole="button" accessibilityState={{ expanded: open === i }}>
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              {f.q}
            </Text>
            <Icon name={open === i ? 'remove' : 'add'} size={18} color="textMuted" />
          </Tap>
          {open === i && (
            <Animated.View entering={FadeIn.duration(200)} style={styles.faqA}>
              <Text color="textMuted">
                {f.a}
              </Text>
            </Animated.View>
          )}
        </View>
      ))}
    </Card>
  );
}

/** Confirm + pay sheet. Moving down to Free needs no payment. */
function PlanCheckout({ target, billing, onClose }: { target: PlanInfo; billing: Billing; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const current = useSettings((s) => s.plan);
  const setPlan = useSettings((s) => s.setPlan);
  const savedSoFar = useOrders((s) => s.orders.reduce((n, o) => n + o.quote.savings, 0));
  // Starts on what you picked in Profile → Payment methods.
  const [payment, setPayment] = useState<PaymentMethod>(() => usePayments.getState().preferred);
  const [stage, setStage] = useState<PayStage>('idle');
  const amount = planPrice(target, billing);
  const downgrade = target.key === 'free';

  const confirm = () => {
    if (downgrade) {
      setPlan('free');
      toast(`You’re back on Free. ${PLAN_LABEL[current]} perks end with this billing period.`, '👋🏾');
      onClose();
      return;
    }
    setStage('processing');
    setTimeout(() => {
      setPlan(target.key);
      setStage('success');
      setTimeout(() => {
        setStage('idle');
        onClose();
        router.navigate('/me');
      }, 1300);
    }, 1500);
  };

  return (
    <Animated.View entering={FadeIn.duration(150)} style={[styles.scrim, { backgroundColor: t.overlay }, isDesktop && { justifyContent: 'center', alignItems: 'center' }]}>
      <Tap style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" scaleTo={1} />
      <Animated.View
        entering={SlideInDown.duration(220)}
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 4 }, isDesktop && styles.sheetDesk]}>
        <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
        <View style={styles.between}>
          <Text variant="h2">{downgrade ? 'Switch to Free?' : `Get Hub ${target.name}`}</Text>
          <CircleButton icon="close" label="Close" onPress={onClose} />
        </View>
        {downgrade ? (
          <Text color="textMuted">
            You keep {PLAN_LABEL[current]} until the end of the period you paid for, then fees come back.
            {savedSoFar > 0 ? ` So far it has saved you ${naira(savedSoFar)}.` : ''}
          </Text>
        ) : (
          <>
            <View style={[styles.summary, { backgroundColor: t.surfaceAlt }]}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">
                  Hub {target.name} · {billing === 'monthly' ? 'monthly' : 'one semester'}
                </Text>
                <Text variant="small" color="textMuted">
                  {billing === 'monthly' ? 'Renews monthly · cancel anytime' : 'About 5 months, priced as 4 · no auto-renew'}
                </Text>
              </View>
              <Text style={{ fontFamily: fonts.display, fontSize: 24, color: t.text }}>{naira(amount)}</Text>
            </View>
            <View style={{ gap: 6 }}>
              {target.perks.slice(0, 3).map((perk) => (
                <View key={perk} style={styles.inline}>
                  <Icon name="checkmark-circle" size={16} color="primary" />
                  <Text variant="small">{perk}</Text>
                </View>
              ))}
            </View>
            <PaymentPicker value={payment} onChange={setPayment} />
          </>
        )}
        <Button
          title={downgrade ? 'Switch to Free' : `Pay ${naira(amount)}`}
          icon={downgrade ? undefined : 'lock-closed'}
          variant={downgrade ? 'inverse' : 'brand'}
          size="lg"
          full
          onPress={confirm}
        />
        {!downgrade && (
          <Badge label="Starts immediately · prototype, no real charge" tone="neutral" icon="information-circle" style={{ alignSelf: 'center' }} />
        )}
      </Animated.View>
      <PaymentOverlay stage={stage} amount={amount} method={payment} done={`Welcome to Hub ${target.name} ${target.key === 'max' ? '👑' : '⚡'}`} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  trust: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, rowGap: 8 },
  deskCols: { flexDirection: 'row', gap: 24, alignItems: 'flex-start' },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  featureCell: { flex: 1.4, paddingHorizontal: 12, paddingVertical: 8 },
  valueCell: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, paddingVertical: 8 },
  faqQ: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  faqA: { paddingHorizontal: 16, paddingBottom: 16, marginTop: -6 },
  scrim: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', zIndex: 40 },
  sheet: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: 20, gap: 16, overflow: 'hidden' },
  sheetDesk: { width: 460, borderRadius: radius.xxl },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg },
});
