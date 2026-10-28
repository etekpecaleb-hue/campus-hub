import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  LinearTransition,
  useSharedValue,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';

import { CampusMap } from '@/components/campus-map';
import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton, Divider, Header, Screen } from '@/components/ui/layout';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { dropSpots, placeById, routeBetween } from '@/data/campus';
import { me, rider } from '@/data/user';
import { vendorById } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { clockTime, naira } from '@/lib/format';
import { useChats } from '@/store/chats';
import { FLOW, STATUS_COPY, useOrders, type Order } from '@/store/orders';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const RIDE_MS = 14000;

export default function OrderScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const order = useOrders((s) => s.orders.find((o) => o.id === id));
  const advance = useOrders((s) => s.advance);
  // The runner is a real person in Chats (Emeka), so "Message runner" opens that DM.
  const openDm = useChats((s) => s.openDm);
  const t = useTheme();
  const { isDesktop } = useLayout();
  const progress = useSharedValue(order && (order.status === 'delivered' || order.status === 'collected') ? 1 : 0);

  const status = order?.status;
  const orderId = order?.id;

  // Prototype simulation: the vendor and runner "act" on their own.
  useEffect(() => {
    if (!orderId) return;
    if (status === 'placed' || status === 'accepted' || status === 'preparing') {
      const timer = setTimeout(() => advance(orderId), status === 'preparing' ? 6000 : 3500);
      return () => clearTimeout(timer);
    }
    if (status === 'on_the_way') {
      progress.value = withTiming(1, { duration: RIDE_MS, easing: Easing.inOut(Easing.quad) });
      const timer = setTimeout(() => advance(orderId), RIDE_MS + 300);
      return () => clearTimeout(timer);
    }
  }, [status, orderId, advance, progress]);

  if (!order) {
    return (
      <Screen>
        <Header title="Order not found" />
      </Screen>
    );
  }

  const vendor = vendorById(order.vendorId)!;
  const delivery = order.fulfillment === 'delivery';
  const spot = dropSpots.find((d) => d.id === order.dropSpotId);
  const vendorPlace = placeById(vendor.placeId);
  const otherPlace = placeById(delivery ? (spot?.placeId ?? me.hostelPlaceId) : me.hostelPlaceId);
  const route = delivery ? routeBetween(vendorPlace.id, otherPlace.id) : routeBetween(otherPlace.id, vendorPlace.id);
  const done = order.status === 'delivered' || order.status === 'collected';

  const skip = () => {
    if (order.status === 'on_the_way') progress.value = 1;
    advance(order.id);
  };

  const goBack = () => (fresh ? router.replace('/') : router.canGoBack() ? router.back() : router.replace('/'));

  const successBanner =
    fresh === '1' && !done ? (
      <Animated.View entering={FadeInDown.springify().damping(14)} style={[styles.success, { backgroundColor: t.successSoft }]}>
        <Animated.Text entering={ZoomIn.delay(150).springify().damping(8)} style={{ fontSize: 26 }}>
          🎉
        </Animated.Text>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Payment successful</Text>
          <Text variant="small" color="textMuted">
            {naira(order.quote.total)} is held safely until you confirm with your code.
          </Text>
        </View>
      </Animated.View>
    ) : null;

  const mapCard = (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      <CampusMap
        route={route}
        from={delivery ? vendorPlace : otherPlace}
        to={delivery ? otherPlace : vendorPlace}
        progress={progress}
        marker={delivery ? '🛵' : '🚶🏾'}
        showMarker={delivery || order.status === 'ready'}
      />
      <View style={[styles.eta, { backgroundColor: t.surface }]}>
        {!done && <PulseDot color={t.success} size={8} />}
        <Text variant="smallStrong">{etaLabel(order)}</Text>
      </View>
    </Card>
  );

  const headline = (
    <Animated.View key={order.status} entering={FadeIn.duration(350)} style={{ gap: 4 }}>
      <Text variant={isDesktop ? 'display' : 'h1'}>{STATUS_COPY[order.status].title}</Text>
      <Text color="textMuted">
        {order.status === 'on_the_way'
          ? `${rider.name} is bringing it to ${spot?.label}, ${spot?.detail}.`
          : order.status === 'ready'
            ? `Head to ${vendor.location} and show your code.`
            : STATUS_COPY[order.status].detail}
      </Text>
    </Animated.View>
  );

  const riderCard =
    delivery && order.status !== 'placed' ? (
      <Animated.View entering={FadeInDown.springify().damping(18)} layout={LinearTransition}>
        <Card style={styles.riderCard}>
          <Avatar initials={rider.initials} gradient="coral" size={48} />
          <View style={{ flex: 1 }}>
            <Text variant="title">{rider.name}</Text>
            <Text variant="small" color="textMuted">
              {rider.detail}
            </Text>
            <View style={styles.inline}>
              <Icon name="star" size={12} tint={t.warning} />
              <Text variant="smallStrong">{rider.rating}</Text>
              <Text variant="small" color="textMuted">
                · {rider.trips} trips · paid when you give your code
              </Text>
            </View>
          </View>
          <CircleButton icon="chatbubble-ellipses-outline" label="Message runner" onPress={() => router.push(`/chat/${openDm('emeka')}`)} />
          <CircleButton icon="call-outline" label="Call runner" onPress={() => toast('Calling through a masked number', '📞')} />
        </Card>
      </Animated.View>
    ) : null;

  const timeline = (
    <Card style={{ gap: 0 }}>
      {FLOW[order.fulfillment].map((s, i, flow) => (
        <TimelineStep key={s} order={order} step={s} index={i} last={i === flow.length - 1} />
      ))}
    </Card>
  );

  const details = (
    <Card style={{ gap: 12 }}>
      <View style={styles.inline}>
        <ArtTile emoji={vendor.emoji} gradient={vendor.gradient} size={40} radius={12} />
        <View style={{ flex: 1 }}>
          <Text variant="title">{vendor.name}</Text>
          <Text variant="small" color="textMuted">
            {delivery ? `Delivery to ${spot?.label}` : `Pickup at ${vendor.location}`} · {order.scheduleLabel}
          </Text>
        </View>
      </View>
      <Divider />
      {order.lines.map((l) => (
        <View key={l.itemId} style={styles.lineRow}>
          <Text variant="small">
            {l.qty}× {l.emoji} {l.name}
          </Text>
          <Text variant="smallStrong">{naira(l.price * l.qty)}</Text>
        </View>
      ))}
      <Divider />
      <View style={styles.lineRow}>
        <Text variant="bodyStrong">Total paid</Text>
        <Text style={{ fontFamily: fonts.extrabold, fontSize: 17, color: t.text }}>{naira(order.quote.total)}</Text>
      </View>
    </Card>
  );

  const demo = !done ? (
    <View style={[styles.demo, { borderColor: t.border }]}>
      <Text variant="caption" color="textMuted">
        Prototype
      </Text>
      <Text variant="small" color="textMuted" center>
        Steps advance on their own. In a hurry?
      </Text>
      <Button
        title={order.status === 'ready' ? 'Simulate vendor scanning your code' : 'Skip to next step'}
        icon="play-skip-forward"
        variant="secondary"
        size="sm"
        onPress={skip}
        style={{ alignSelf: 'center' }}
      />
    </View>
  ) : null;

  if (isDesktop) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={styles.deskScroll}>
          <View style={styles.deskContent}>
            <View style={styles.deskHead}>
              <Tap onPress={goBack} style={styles.backLink}>
                <Icon name="arrow-back" size={16} color="textMuted" />
                <Text variant="smallStrong" color="textMuted">
                  {fresh ? 'Back to home' : 'Back'}
                </Text>
              </Tap>
              <View style={{ flex: 1 }} />
              <Button title="Get help" icon="help-buoy-outline" variant="secondary" size="sm" onPress={() => toast('Support chat opens here', '🛟')} />
            </View>
            <View style={styles.deskCols}>
              <View style={{ flex: 1.35, gap: 20, minWidth: 0 }}>
                <View style={{ gap: 4 }}>
                  <Text variant="caption" color="textMuted">
                    Order {order.id} · {vendor.name}
                  </Text>
                  {headline}
                </View>
                {successBanner}
                {mapCard}
                {!done && <CodeCard order={order} />}
                {done && <RateCard order={order} />}
              </View>
              <View style={{ flex: 1, gap: 16, minWidth: 320, maxWidth: 440 }}>
                {riderCard}
                {timeline}
                {details}
                {demo}
              </View>
            </View>
          </View>
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      <Header
        title={`Order ${order.id}`}
        subtitle={vendor.name}
        onBack={goBack}
        right={<CircleButton icon="help-buoy-outline" label="Get help" onPress={() => toast('Support chat opens here', '🛟')} />}
      />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }} showsVerticalScrollIndicator={false}>
        {successBanner}
        {mapCard}
        {headline}
        {!done && <CodeCard order={order} />}
        {riderCard}
        {timeline}
        {done && <RateCard order={order} />}
        {details}
        {demo}
      </ScrollView>
    </Screen>
  );
}

function etaLabel(order: Order) {
  const vendor = vendorById(order.vendorId)!;
  switch (order.status) {
    case 'placed':
      return 'Waiting for vendor…';
    case 'accepted':
    case 'preparing':
      return order.fulfillment === 'delivery' ? `Arriving in ~${vendor.deliveryMins} min` : `Ready in ~${vendor.prepMins[1]} min`;
    case 'on_the_way':
      return 'Arriving in ~5 min';
    case 'ready':
      return 'Ready for pickup now';
    default:
      return `Done at ${clockTime(order.history[order.status] ?? Date.now())}`;
  }
}

function CodeCard({ order }: { order: Order }) {
  const t = useTheme();
  return (
    <Animated.View entering={FadeInDown.delay(100).springify().damping(18)}>
      <View style={[styles.code, { backgroundColor: t.inverse }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" style={{ color: t.accent }}>
            Your {order.fulfillment === 'delivery' ? 'delivery' : 'pickup'} code
          </Text>
          <Text variant="small" style={{ color: t.onInverse, opacity: 0.75 }}>
            {order.fulfillment === 'delivery'
              ? 'Give it to your runner only when the order is in your hands — it pays the vendor and the runner.'
              : 'Show it at the counter when you collect — that’s what releases payment to the vendor.'}
          </Text>
        </View>
        <View style={styles.digits}>
          {order.code.split('').map((d, i) => (
            <Animated.View
              key={i}
              entering={ZoomIn.delay(200 + i * 90).springify().damping(10)}
              style={[styles.digit, { backgroundColor: 'rgba(255,255,255,0.1)' }]}>
              <Text style={{ fontFamily: fonts.display, fontSize: 24, color: t.onInverse }}>{d}</Text>
            </Animated.View>
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

function TimelineStep({ order, step, index, last }: { order: Order; step: Order['status']; index: number; last: boolean }) {
  const t = useTheme();
  const flow = FLOW[order.fulfillment];
  const current = flow.indexOf(order.status);
  const isDone = index < current || (index === current && (step === 'delivered' || step === 'collected'));
  const isCurrent = index === current && !isDone;
  const at = order.history[step];
  const copy = STATUS_COPY[step];

  return (
    <View style={styles.step}>
      <View style={{ alignItems: 'center' }}>
        <View
          style={[
            styles.stepDot,
            isDone && { backgroundColor: t.success, borderColor: t.success },
            isCurrent && { backgroundColor: t.primary, borderColor: t.primary },
            !isDone && !isCurrent && { borderColor: t.border, backgroundColor: t.surface },
          ]}>
          {isDone ? (
            <Animated.View entering={ZoomIn.springify()}>
              <Icon name="checkmark" size={15} tint="#fff" />
            </Animated.View>
          ) : (
            <Icon name={copy.icon as IconName} size={14} tint={isCurrent ? '#fff' : t.textFaint} />
          )}
        </View>
        {!last && <View style={[styles.stepLine, { backgroundColor: index < current ? t.success : t.border }]} />}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : 18 }}>
        <View style={styles.inline}>
          <Text variant={isCurrent ? 'title' : 'bodyStrong'} color={isDone || isCurrent ? 'text' : 'textFaint'} style={{ flex: 1 }}>
            {copy.title}
          </Text>
          {at && (
            <Text variant="small" color="textMuted">
              {clockTime(at)}
            </Text>
          )}
        </View>
        {isCurrent && (
          <Animated.View entering={FadeIn}>
            <Text variant="small" color="textMuted">
              {copy.detail}
            </Text>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

function RateCard({ order }: { order: Order }) {
  const t = useTheme();
  const rate = useOrders((s) => s.rate);
  const vendor = vendorById(order.vendorId)!;
  return (
    <Animated.View entering={FadeInDown.springify().damping(16)}>
      <Card style={{ alignItems: 'center', gap: 10 }}>
        <Text variant="h3">{order.rating ? 'Thanks for rating!' : `How was ${vendor.name}?`}</Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Tap
              key={n}
              haptic
              scaleTo={0.8}
              accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}
              onPress={() => {
                rate(order.id, n);
                toast(n >= 4 ? 'Glad you loved it!' : 'Thanks — we’ll let them know', n >= 4 ? '🤩' : '🙏');
              }}>
              <Icon name={(order.rating ?? 0) >= n ? 'star' : 'star-outline'} size={34} tint={t.warning} />
            </Tap>
          ))}
        </View>
        {order.rating ? (
          <Badge label="Rating helps vendors keep their ad privileges" tone="neutral" icon="information-circle-outline" />
        ) : (
          <Text variant="small" color="textMuted">
            Ratings keep campus vendors honest.
          </Text>
        )}
        <Button title="Order again" icon="refresh" variant="secondary" size="sm" onPress={() => router.replace(`/vendor/${vendor.id}`)} />
      </Card>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  success: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg },
  eta: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  riderCard: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  code: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.xl },
  digits: { flexDirection: 'row', gap: 6 },
  digit: { width: 38, height: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: 12 },
  stepDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  stepLine: { width: 2, flex: 1, minHeight: 16, marginVertical: 2 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  deskScroll: { paddingHorizontal: 32, paddingTop: 24, paddingBottom: 56 },
  deskContent: { width: '100%', maxWidth: 1180, alignSelf: 'center', gap: 20 },
  deskHead: { flexDirection: 'row', alignItems: 'center' },
  deskCols: { flexDirection: 'row', gap: 28, alignItems: 'flex-start' },
  backLink: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  demo: { borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.lg, padding: 14, gap: 8, alignItems: 'center' },
});
