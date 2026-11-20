import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CampusMap } from '@/components/campus-map';
import { PaymentOverlay, PaymentPicker, type PayStage } from '@/components/pay/payment';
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
import { placeById, spotById } from '@/data/campus';
import { isEdible } from '@/data/runners';
import { me } from '@/data/user';
import { prepLabel, type Fulfillment } from '@/data/vendors';
import { useAccount } from '@/hooks/use-account';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { naira } from '@/lib/format';
import { MAX_FREE_DELIVERIES, PLUS_DELIVERY_DISCOUNT, quote } from '@/lib/pricing';
import { walkLabel, walkRoute } from '@/lib/walk';
import { useCart, useCartDetails, useCarts } from '@/store/cart';
import { useOps } from '@/store/ops';
import { useOrders, type PaymentMethod, type RunnerChoice } from '@/store/orders';
import { usePayments } from '@/store/payments';
import { PLAN_LABEL, useSettings } from '@/store/settings';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export default function CheckoutScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop, width } = useLayout();
  // ?vendor= picks which store's cart to check out; without it, the cart last added to.
  const params = useLocalSearchParams<{ preorder?: string; vendor?: string }>();
  const { vendor, items, count, subtotal } = useCartDetails(params.vendor);
  const carts = useCarts();
  const add = useCart((s) => s.add);
  const decrement = useCart((s) => s.decrement);
  const clear = useCart((s) => s.clear);
  const place = useOrders((s) => s.place);
  const studentPlan = useSettings((s) => s.plan);
  // Lecturers and staff (staff portal) order to their office and pay the standard fees: student plans don't apply.
  const account = useAccount();
  const staff = account.role === 'staff';
  const plan = staff ? ('free' as const) : studentPlan;
  const maxUsed = useSettings((s) => s.maxDeliveriesUsed);
  const statusOf = useOpenNow();
  const live = vendor ? statusOf(vendor) : undefined;

  const smartSlot = staff ? 'Lunch break · 1:00 PM' : `After ${me.nextClass.code} · ${me.nextClass.readyAt}`;
  // Deliveries paused campus-wide (ops console): pickup where the store offers it.
  const deliveriesPaused = useOps((s) => s.deliveriesPaused);
  const pauseReason = useOps((s) => s.pauseReason);
  const canPickUp = !!vendor?.fulfillment.includes('pickup');
  const [fulfillment, setFulfillment] = useState<Fulfillment>(vendor?.fulfillment.includes('delivery') && !(deliveriesPaused && canPickUp) ? 'delivery' : 'pickup');
  useOnChange(deliveriesPaused, (paused) => {
    if (paused && canPickUp) setFulfillment('pickup');
  });
  const [dropSpot, setDropSpot] = useState(account.defaultSpot);
  const [slot, setSlot] = useState(params.preorder === '1' ? smartSlot : live && !live.open ? `When they open · ${live.opensAt}` : 'ASAP');
  // Starts on what you picked in Profile → Payment methods.
  const [payment, setPayment] = useState<PaymentMethod>(() => usePayments.getState().preferred);
  const [runnerChoice, setRunnerChoice] = useState<RunnerChoice>('auto');
  const [note, setNote] = useState('');
  const [stage, setStage] = useState<PayStage>('idle');

  if (!vendor || count === 0) {
    if (stage !== 'idle') return <Screen />;
    return (
      <Screen>
        <Header title="Your cart" />
        <View style={styles.empty}>
          <Animated.Text entering={FadeIn.duration(220)} style={{ fontSize: 72 }}>
            🛍️
          </Animated.Text>
          <Text variant="h2" center>
            Your cart is empty
          </Text>
          <Text color="textMuted" center>
            {carts.list.length ? 'Nothing in this cart — but you have items waiting at:' : 'Jollof, printing, chargers — everything on campus is a few taps away.'}
          </Text>
          {carts.list.map((c) => (
            <Button
              key={c.vendor.id}
              title={`${c.vendor.name} · ${c.count} item${c.count > 1 ? 's' : ''}`}
              trailing={naira(c.subtotal)}
              icon="bag-handle"
              variant="secondary"
              onPress={() => router.setParams({ vendor: c.vendor.id })}
              style={{ alignSelf: 'center' }}
            />
          ))}
          <Button title="Browse the market" icon="storefront-outline" onPress={() => router.replace('/market')} style={{ alignSelf: 'center', marginTop: 8 }} />
        </View>
      </Screen>
    );
  }

  const maxFreeLeft = staff ? 0 : Math.max(0, MAX_FREE_DELIVERIES - maxUsed);
  const q = quote(vendor, subtotal, fulfillment, plan, maxFreeLeft);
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
        runnerChoice: fulfillment === 'delivery' ? runnerChoice : undefined,
      });
      if (q.maxFreeDelivery) useSettings.getState().spendMaxDelivery();
      setStage('success');
      setTimeout(() => {
        clear(vendor.id);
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

  // Several stores in your carts: each checks out as its own delivery, one at a time.
  const cartSwitcher =
    carts.list.length > 1 ? (
      <View style={{ gap: 8 }}>
        <Text variant="small" color="textMuted">
          You have carts at {carts.list.length} stores — each one is its own delivery.
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {carts.list.map((c) => (
            <Chip
              key={c.vendor.id}
              label={`${c.vendor.name} · ${c.count}`}
              emoji={c.vendor.emoji}
              selected={c.vendor.id === vendor.id}
              onPress={() => router.setParams({ vendor: c.vendor.id })}
            />
          ))}
        </ScrollView>
      </View>
    ) : null;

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
            <Stepper size="sm" value={l.qty} onIncrement={() => add(vendor.id, l.id)} onDecrement={() => decrement(vendor.id, l.id)} />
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

  // Where the chosen drop spot is, and the runner's way there from the store.
  const spot = spotById(dropSpot);
  const spotPlace = spot ? placeById(spot.placeId) : undefined;
  const storePlace = placeById(vendor.placeId);
  const leg = spotPlace && spotPlace.id !== storePlace.id ? walkRoute(storePlace.id, spotPlace.id) : undefined;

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
          {deliveriesPaused && (
            <InfoRow
              icon="pause-circle"
              tone="danger"
              text={`Deliveries are paused across campus right now — ${pauseReason.toLowerCase()}. ${canPickUp ? 'Switch to pickup, or' : 'This store only delivers, so'} check back soon.`}
            />
          )}
          {staff && <InfoRow icon="briefcase" tone="violet" text={`Ordering as ${account.name}. Staff pay the standard fees; the bag is sealed and brought to your office.`} />}
          {chipRow(
            account.spots.map((d) => (
              <Chip key={d.id} label={d.label} icon="location-outline" selected={dropSpot === d.id} onPress={() => setDropSpot(d.id)} />
            )),
          )}
          {spot && spotPlace && (
            <View style={styles.spotMap}>
              <CampusMap
                route={leg}
                from={leg ? storePlace : undefined}
                to={spotPlace}
                focus={leg ? undefined : spotPlace.door}
                interactive={false}
                aspectRatio={2.4}
                label={`Map: ${spot.label}, ${spot.detail}${leg ? `, ${walkLabel(leg)} from ${vendor.name}` : ''}`}
              />
              <View style={[styles.spotCaption, { backgroundColor: t.glassThick }]}>
                <Icon name="location" size={13} color="violet" />
                <Text variant="small" numberOfLines={1} style={{ flexShrink: 1 }}>
                  <Text variant="smallStrong">{spot.label}</Text> · {spot.detail}
                  {leg ? ` · ${leg.minutes} min from ${vendor.name}` : ''}
                </Text>
              </View>
            </View>
          )}
          <Text variant="smallStrong" color="textMuted" style={{ marginTop: 6 }}>
            Your runner
          </Text>
          <Segmented<RunnerChoice>
            value={runnerChoice}
            onChange={setRunnerChoice}
            options={[
              { key: 'auto', label: 'Pick for me', sub: 'Best-rated nearby', icon: 'sparkles-outline' },
              { key: 'choose', label: 'Let me choose', sub: 'See photos & ratings', icon: 'people-outline' },
            ]}
          />
          <InfoRow
            icon="bicycle"
            tone="violet"
            text={
              (runnerChoice === 'auto'
                ? `We send the best-rated student runner near ${vendor.name} — your favourites first — to ${spotById(dropSpot)?.detail}.`
                : 'Nearby runners offer to take it. You’ll see each one’s photo, rating and badge, and pick — or we choose after a minute.') +
              (isEdible(vendor.category) ? ' Food and drinks only go with Trusted runners and above.' : '')
            }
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
          <InfoRow
            icon={staff ? 'cafe' : 'school'}
            tone="violet"
            text={staff ? 'Timed for your lunch break, so it reaches your office hot.' : `Timed to your timetable: ${me.nextClass.code} ends ${me.nextClass.endsAt} at ${me.nextClass.venue}.`}
          />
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
      <PaymentPicker value={payment} onChange={setPayment} />
    </Section>
  );

  const upsell =
    plan === 'free' && plusSaving > 0 && !staff ? (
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
          hint={
            q.promoFreeDelivery
              ? 'Vendor promo'
              : q.maxFreeDelivery
                ? `Max · free ${maxUsed + 1} of ${MAX_FREE_DELIVERIES}`
                : q.delivery < q.deliveryBase
                  ? PLAN_LABEL[plan]
                  : undefined
          }
        />
      )}
      {fulfillment === 'delivery' && plan === 'max' && !q.promoFreeDelivery && !q.maxFreeDelivery && (
        <Text variant="small" color="textMuted">
          You’ve used all {MAX_FREE_DELIVERIES} free deliveries this month, so you get {naira(PLUS_DELIVERY_DISCOUNT)} off instead. They reset on the 1st.
        </Text>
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
    <InfoRow
      icon="shield-checkmark"
      tone="trust"
      text={
        fulfillment === 'delivery'
          ? 'Your money is held safely. The vendor seals your bag — when it arrives, check the seal is unbroken and scan it. That pays the vendor and your runner together.'
          : 'Your money is held safely and only released to the vendor when you show your code at pickup.'
      }
    />
  );

  const payButton = (
    <Button
      title={deliveriesPaused && fulfillment === 'delivery' ? 'Deliveries are paused' : 'Pay securely'}
      trailing={naira(q.total)}
      icon="lock-closed"
      size="lg"
      full
      disabled={deliveriesPaused && fulfillment === 'delivery'}
      onPress={pay}
    />
  );

  const overlay = <PaymentOverlay stage={stage} amount={q.total} method={payment} done={`${vendor.name} has your order 🎉`} />;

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
              {cartSwitcher}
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
        {cartSwitcher}
        <Animated.View entering={FadeInDown.duration(220)}>{itemsCard}</Animated.View>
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

function InfoRow({ icon, text, tone }: { icon: IconName; text: string; tone: 'violet' | 'success' | 'danger' | 'trust' }) {
  const t = useTheme();
  const bg = { violet: t.violetSoft, danger: t.dangerSoft, success: t.successSoft, trust: t.trustSoft }[tone];
  return (
    <View style={[styles.info, { backgroundColor: bg }]}>
      <Icon name={icon} size={17} color={tone} />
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
  spotMap: { borderRadius: radius.lg, overflow: 'hidden' },
  spotCaption: { position: 'absolute', left: 8, top: 8, right: 8, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, maxWidth: '96%' },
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
  payIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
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
});
