import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Divider, Header, Screen } from '@/components/ui/layout';
import { Segmented } from '@/components/ui/segmented';
import { Stepper } from '@/components/ui/stepper';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { dropSpots } from '@/data/campus';
import { me } from '@/data/user';
import { prepLabel, type Fulfillment } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { naira } from '@/lib/format';
import { quote } from '@/lib/pricing';
import { useCart, useCartDetails } from '@/store/cart';
import { useOrders, type PaymentMethod } from '@/store/orders';
import { PLAN_LABEL, useSettings } from '@/store/settings';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const PAYMENT_OPTIONS: { key: PaymentMethod; title: string; detail: string; icon: IconName }[] = [
  { key: 'card', title: 'Debit card', detail: 'Verve •••• 4821', icon: 'card-outline' },
  { key: 'transfer', title: 'Bank transfer', detail: 'Pay into a one-time account number', icon: 'swap-horizontal-outline' },
  { key: 'ussd', title: 'USSD', detail: 'Dial a code — works without internet', icon: 'keypad-outline' },
];

type Stage = 'idle' | 'processing' | 'success';

export default function CheckoutScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop, width } = useLayout();
  const params = useLocalSearchParams<{ preorder?: string }>();
  const { vendor, items, count, subtotal } = useCartDetails();
  const add = useCart((s) => s.add);
  const decrement = useCart((s) => s.decrement);
  const clear = useCart((s) => s.clear);
  const place = useOrders((s) => s.place);
  const plan = useSettings((s) => s.plan);
  const statusOf = useOpenNow();
  const live = vendor ? statusOf(vendor) : undefined;

  const smartSlot = `After ${me.nextClass.code} · ${me.nextClass.readyAt}`;
  const [fulfillment, setFulfillment] = useState<Fulfillment>(vendor?.fulfillment.includes('delivery') ? 'delivery' : 'pickup');
  const [dropSpot, setDropSpot] = useState(me.defaultDropSpot);
  const [slot, setSlot] = useState(params.preorder === '1' ? smartSlot : live && !live.open ? `When they open · ${live.opensAt}` : 'ASAP');
  const [payment, setPayment] = useState<PaymentMethod>('card');
  const [note, setNote] = useState('');
  const [stage, setStage] = useState<Stage>('idle');

  if (!vendor || count === 0) {
    if (stage !== 'idle') return <Screen />;
    return (
      <Screen>
        <Header title="Your cart" />
        <View style={styles.empty}>
          <Animated.Text entering={ZoomIn.springify()} style={{ fontSize: 72 }}>
            🛍️
          </Animated.Text>
          <Text variant="h2" center>
            Your cart is empty
          </Text>
          <Text color="textMuted" center>
            Jollof, printing, chargers — everything on campus is a few taps away.
          </Text>
          <Button title="Browse the market" icon="storefront-outline" onPress={() => router.replace('/market')} style={{ alignSelf: 'center', marginTop: 8 }} />
        </View>
      </Screen>
    );
  }

  const q = quote(vendor, subtotal, fulfillment, plan);
  const plusQuote = quote(vendor, subtotal, fulfillment, 'plus');
  const plusSaving = q.total - plusQuote.total;
  const slots = live?.open ? ['ASAP', smartSlot, '2:30 PM', '4:00 PM'] : [`When they open · ${live?.opensAt}`, smartSlot, '6:00 PM'];

  const pay = () => {
    setStage('processing');
    setTimeout(() => {
      const id = place({
        vendorId: vendor.id,
        lines: items.map((l) => ({ itemId: l.id, name: l.name, emoji: l.emoji, price: l.price, qty: l.qty })),
        fulfillment,
        dropSpotId: fulfillment === 'delivery' ? dropSpot : undefined,
        scheduleLabel: slot,
        payment,
        quote: q,
      });
      setStage('success');
      setTimeout(() => {
        clear();
        router.replace({ pathname: '/order/[id]', params: { id, fresh: '1' } });
      }, 1300);
    }, 1700);
  };

  const chipRow = (children: ReactNode) =>
    isDesktop ? (
      <View style={styles.wrap}>{children}</View>
    ) : (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {children}
      </ScrollView>
    );

  const itemsCard = (
    <Card padded={false}>
      {items.map((l, i) => (
        <View key={l.id}>
          {i > 0 && <Divider style={{ marginLeft: 72 }} />}
          <View style={styles.line}>
            <ArtTile emoji={l.emoji} gradient={vendor.gradient} size={44} radius={12} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {l.name}
              </Text>
              <Text variant="small" color="textMuted">
                {naira(l.price)} each
              </Text>
            </View>
            <Stepper size="sm" value={l.qty} onIncrement={() => add(vendor.id, l.id)} onDecrement={() => decrement(l.id)} />
          </View>
        </View>
      ))}
      <Divider />
      <Tap onPress={() => router.push(`/vendor/${vendor.id}`)} style={styles.addMore}>
        <Icon name="add-circle-outline" size={18} color="primary" />
        <Text variant="smallStrong" color="primary">
          Add more from {vendor.name}
        </Text>
      </Tap>
    </Card>
  );

  const fulfillmentSection = (
    <Section title="How do you want it?">
      {vendor.fulfillment.length > 1 ? (
        <Segmented<Fulfillment>
          value={fulfillment}
          onChange={setFulfillment}
          options={[
            { key: 'pickup', label: 'Pickup', sub: `Free · ${prepLabel(vendor)}`, icon: 'walk-outline' },
            { key: 'delivery', label: 'Delivery', sub: `${naira(vendor.deliveryFee)} · ~${vendor.deliveryMins} min`, icon: 'bicycle-outline' },
          ]}
        />
      ) : (
        <Badge label={fulfillment === 'pickup' ? 'Pickup / in-store only' : 'Delivery only'} tone="neutral" />
      )}

      {fulfillment === 'delivery' ? (
        <Animated.View key="delivery" entering={FadeIn} style={{ gap: 10 }}>
          {chipRow(
            dropSpots.map((d) => (
              <Chip key={d.id} label={d.label} icon="location-outline" selected={dropSpot === d.id} onPress={() => setDropSpot(d.id)} />
            )),
          )}
          <InfoRow
            icon="bicycle"
            tone="violet"
            text={`A Campus Runner drops it at ${dropSpots.find((d) => d.id === dropSpot)?.detail}. Give them your 4-digit code.`}
          />
        </Animated.View>
      ) : (
        <Animated.View key="pickup" entering={FadeIn}>
          <InfoRow icon="walk" tone="success" text={`Pick up at ${vendor.location}. Skip the queue — show your code at the counter.`} />
        </Animated.View>
      )}
    </Section>
  );

  const whenSection = (
    <Section title="When?">
      {chipRow(
        slots.map((s) => (
          <Chip key={s} label={s} emoji={s === smartSlot ? '✨' : undefined} selected={slot === s} onPress={() => setSlot(s)} />
        )),
      )}
      {slot === smartSlot && (
        <Animated.View entering={FadeIn}>
          <InfoRow icon="school" tone="violet" text={`Timed to your timetable: ${me.nextClass.code} ends ${me.nextClass.endsAt} at ${me.nextClass.venue}.`} />
        </Animated.View>
      )}
    </Section>
  );

  const noteSection = (
    <Section title="Note for the vendor">
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="e.g. extra pepper, no onions"
        placeholderTextColor={t.textFaint}
        style={[styles.note, { backgroundColor: t.surface, borderColor: t.border, color: t.text }]}
      />
    </Section>
  );

  const paySection = (
    <Section title="Pay with">
      <Card padded={false}>
        {PAYMENT_OPTIONS.map((p, i) => {
          const selected = p.key === payment;
          return (
            <View key={p.key}>
              {i > 0 && <Divider style={{ marginLeft: 64 }} />}
              <Tap onPress={() => setPayment(p.key)} scaleTo={0.99} style={styles.payRow} accessibilityRole="radio" accessibilityState={{ selected }}>
                <View style={[styles.payIcon, { backgroundColor: selected ? t.primarySoft : t.surfaceAlt }]}>
                  <Icon name={p.icon} size={20} color={selected ? 'primary' : 'textMuted'} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{p.title}</Text>
                  <Text variant="small" color="textMuted">
                    {p.detail}
                  </Text>
                </View>
                <View style={[styles.radio, { borderColor: selected ? t.primary : t.border }]}>
                  {selected && <Animated.View entering={ZoomIn.springify()} style={[styles.radioDot, { backgroundColor: t.primary }]} />}
                </View>
              </Tap>
            </View>
          );
        })}
      </Card>
    </Section>
  );

  const upsell =
    plan === 'free' && plusSaving > 0 ? (
      <Tap
        scaleTo={0.98}
        onPress={() => {
          useSettings.getState().setPlan('plus');
          toast('Hub Plus activated (prototype)', '⚡');
        }}
        style={[styles.upsell, { backgroundColor: t.inverse }]}>
        <View style={[styles.payIcon, { backgroundColor: t.accent }]}>
          <Icon name="flash" size={20} tint={t.onAccent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong" style={{ color: t.onInverse }}>
            Save {naira(plusSaving)} on this order
          </Text>
          <Text variant="small" style={{ color: t.onInverse, opacity: 0.7 }}>
            Hub Plus · ₦800/month · tap to try it
          </Text>
        </View>
        <Icon name="chevron-forward" size={18} tint={t.onInverse} />
      </Tap>
    ) : null;

  const summary = (
    <Card style={{ gap: 10 }}>
      <SummaryRow label="Subtotal" value={naira(q.subtotal)} />
      {fulfillment === 'delivery' && (
        <SummaryRow
          label="Delivery"
          value={q.delivery === 0 ? 'Free' : naira(q.delivery)}
          struck={q.delivery < q.deliveryBase ? naira(q.deliveryBase) : undefined}
          hint={q.promoFreeDelivery ? 'Vendor promo' : q.delivery < q.deliveryBase ? PLAN_LABEL[plan] : undefined}
        />
      )}
      <SummaryRow
        label="Service fee"
        value={q.serviceWaived ? 'Free' : naira(q.service)}
        struck={q.serviceWaived ? naira(q.service) : undefined}
        hint={q.serviceWaived ? PLAN_LABEL[plan] : undefined}
      />
      <Divider />
      <View style={styles.summaryRow}>
        <Text variant="h3">Total</Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 24, color: t.text }}>{naira(q.total)}</Text>
      </View>
      {q.savings > 0 && <Badge label={`You’re saving ${naira(q.savings)}`} tone="success" icon="sparkles" />}
    </Card>
  );

  const escrow = (
    <InfoRow icon="shield-checkmark" tone="success" text="Your money is held safely and only released to the vendor after you confirm with your code." />
  );

  const payButton = <Button title="Pay securely" trailing={naira(q.total)} icon="lock-closed" size="lg" full onPress={pay} />;

  const overlay =
    stage !== 'idle' ? (
      <Animated.View entering={FadeIn.duration(150)} style={[styles.overlay, { backgroundColor: t.overlay }]}>
        <Animated.View entering={ZoomIn.springify().damping(16)} style={[styles.payCard, { backgroundColor: t.surface }]}>
          {stage === 'processing' ? (
            <>
              <ActivityIndicator size="large" color={t.primary} />
              <Text variant="h3">Confirming payment…</Text>
              <Text variant="small" color="textMuted" center>
                {naira(q.total)} · {PAYMENT_OPTIONS.find((p) => p.key === payment)?.title}
              </Text>
            </>
          ) : (
            <>
              <Animated.View entering={ZoomIn.springify().damping(9)} style={[styles.check, { backgroundColor: t.success }]}>
                <Icon name="checkmark" size={44} tint="#fff" />
              </Animated.View>
              <Text variant="h2">Paid {naira(q.total)}</Text>
              <Text variant="small" color="textMuted" center>
                {vendor.name} has your order 🎉
              </Text>
            </>
          )}
        </Animated.View>
      </Animated.View>
    ) : null;

  if (isDesktop) {
    return (
      <Screen>
        <View style={styles.deskRow}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.deskScroll}>
            <View style={styles.deskMain}>
              <View style={{ gap: 6 }}>
                <Tap onPress={() => router.push(`/vendor/${vendor.id}`)} style={styles.backLink}>
                  <Icon name="arrow-back" size={16} color="textMuted" />
                  <Text variant="smallStrong" color="textMuted">
                    Back to {vendor.name}
                  </Text>
                </Tap>
                <Text variant="display">Checkout</Text>
                <Text color="textMuted">Choose how and when you want it, then pay securely.</Text>
              </View>
              {fulfillmentSection}
              {whenSection}
              {noteSection}
              {paySection}
            </View>
          </ScrollView>
          <View style={[styles.deskSide, { width: width >= 1280 ? 420 : 360, borderColor: t.border, backgroundColor: t.surface }]}>
            <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
              <View style={styles.inline}>
                <ArtTile emoji={vendor.emoji} gradient={vendor.gradient} size={44} radius={13} />
                <View style={{ flex: 1 }}>
                  <Text variant="h3" numberOfLines={1}>
                    {vendor.name}
                  </Text>
                  <Text variant="small" color="textMuted">
                    {count} item{count > 1 ? 's' : ''} · {slot}
                  </Text>
                </View>
              </View>
              {itemsCard}
              {upsell}
              {summary}
              {payButton}
              {escrow}
            </ScrollView>
          </View>
        </View>
        {overlay}
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Checkout" subtitle={`${vendor.name} · ${count} item${count > 1 ? 's' : ''}`} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 140 }} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.springify().damping(18)}>{itemsCard}</Animated.View>
        {fulfillmentSection}
        {whenSection}
        {noteSection}
        {paySection}
        {upsell}
        {summary}
        {escrow}
      </ScrollView>

      <View style={[styles.payBar, { paddingBottom: Math.max(insets.bottom, 14), backgroundColor: t.background, borderColor: t.border }]}>
        {payButton}
      </View>
      {overlay}
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text variant="h3">{title}</Text>
      {children}
    </View>
  );
}

function InfoRow({ icon, text, tone }: { icon: IconName; text: string; tone: 'violet' | 'success' }) {
  const t = useTheme();
  const bg = tone === 'violet' ? t.violetSoft : t.successSoft;
  return (
    <View style={[styles.info, { backgroundColor: bg }]}>
      <Icon name={icon} size={17} color={tone === 'violet' ? 'violet' : 'success'} />
      <Text variant="small" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

function SummaryRow({ label, value, struck, hint }: { label: string; value: string; struck?: string; hint?: string }) {
  return (
    <View style={styles.summaryRow}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text color="textMuted">{label}</Text>
        {hint && <Badge label={hint} tone="accent" />}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {struck && (
          <Text variant="small" color="textFaint" style={{ textDecorationLine: 'line-through' }}>
            {struck}
          </Text>
        )}
        <Text variant="bodyStrong">{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  addMore: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md },
  note: {
    height: 50,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    fontFamily: fonts.medium,
    fontSize: 15,
  },
  payRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  payIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 11, height: 11, borderRadius: 6 },
  upsell: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xl },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  deskRow: { flex: 1, flexDirection: 'row' },
  deskScroll: { paddingHorizontal: 32, paddingTop: 28, paddingBottom: 56 },
  deskMain: { width: '100%', maxWidth: 720, alignSelf: 'center', gap: 28 },
  deskSide: { borderLeftWidth: StyleSheet.hairlineWidth },
  backLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginBottom: 6 },
  payBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 32 },
  payCard: { width: '100%', maxWidth: 320, borderRadius: radius.xxl, padding: 28, alignItems: 'center', gap: 12 },
  check: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
});
