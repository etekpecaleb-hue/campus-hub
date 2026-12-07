import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, LinearTransition, useSharedValue, withTiming } from 'react-native-reanimated';

import { CampusMapView } from '@/components/map/campus-map-view';
import { PushPrompt } from '@/components/notify/push-prompt';
import { LiveRunnerOffers } from '@/components/runners/live-offers';
import { RunnerAvatar, RunnerBadge, RunnerOffers, RunnerStats } from '@/components/runners/runner-ui';
import { LiveScanSheet } from '@/components/scan/live-scan-sheet';
import { ScanSheet } from '@/components/scan/scan-sheet';
import { ActionSheet } from '@/components/ui/action-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { CircleButton, Divider, Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { placeById, spotById } from '@/data/campus';
import { isEdible, rankRunners, runnerById, tierOf, type RunnerProfile } from '@/data/runners';
import { me } from '@/data/user';
import type { Vendor } from '@/data/vendors';
import { useCatalogueReady, useVendor } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { isLive } from '@/lib/backend/config';
import { isUuid, ordersLive } from '@/lib/catalogue';
import { fromServer } from '@/lib/clock';
import { alongRoute, arrivalLabel, arrivalMinutes, dispatchApi, dispatchMessage } from '@/lib/dispatch';
import { STALE_MS } from '@/lib/dispatch/geo';
import { useRunnerPosition } from '@/lib/dispatch/location';
import { clockTime, naira } from '@/lib/format';
import { sameSeal } from '@/lib/seals';
import { walkRoute } from '@/lib/walk';
import { useCall } from '@/store/calls';
import { useChats } from '@/store/chats';
import { useOps } from '@/store/ops';
import { FLOW, isActive, STATUS_COPY, useOrders, type Order } from '@/store/orders';
import { useProfile } from '@/store/profile';
import { useSession } from '@/store/session';
import { useSettings } from '@/store/settings';
import { brandGlow, fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const RIDE_MS = 14000;
const RUNNER_TAGS = ['On time', 'Seal intact', 'Polite', 'Careful with food', 'Found me fast'];

export default function OrderScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  // Live orders open by their number or by their database id (a link from a notification).
  const order = useOrders((s) => s.orders.find((o) => o.id === id || o.dbId === id));
  const vendor = useVendor(order?.vendorId);
  const catalogueReady = useCatalogueReady();
  const advance = useOrders((s) => s.advance);
  const assignRunner = useOrders((s) => s.assignRunner);
  const arrive = useOrders((s) => s.arrive);
  const favourites = useSettings((s) => s.favouriteRunners);
  const openSupport = useChats((s) => s.openSupport);
  const t = useTheme();
  const { isDesktop } = useLayout();
  // The map marker starts at the end once the runner has arrived or the order is finished.
  const progress = useSharedValue(order && (order.arrivedAt || !['placed', 'accepted', 'preparing', 'on_the_way'].includes(order.status)) ? 1 : 0);

  const status = order?.status;
  const orderId = order?.id;
  const delivery = order?.fulfillment === 'delivery';
  const runnerId = order?.runnerId;
  const choice = order?.runnerChoice ?? 'auto';
  const arrived = !!order?.arrivedAt;
  const food = !!vendor && isEdible(vendor.category);
  const bestRunner = rankRunners(food, favourites)[0]?.id;
  /** A live order: the store, the runner and the server move it on, not this screen. */
  const live = ordersLive && !!order?.dbId;
  const buyer = useSession((s) => s.as);
  const nowTrusted = useNow(live ? 15_000 : 3_600_000);
  // Live: where the runner is while the bag is on its way (a Realtime broadcast, never stored).
  const position = useRunnerPosition(order?.dbId, buyer, live && status === 'on_the_way' && !arrived);
  const vendorPlaceId = vendor?.placeId;
  const dropSpotId = order?.dropSpotId;
  const pickedUpAt = order?.history.on_the_way;
  useEffect(() => {
    if (!live || !delivery || !vendorPlaceId) return;
    if (arrived || status === 'delivered' || status === 'refunded') {
      progress.set(withTiming(1, { duration: 400 }));
      return;
    }
    if (status !== 'on_the_way') return;
    // The marker follows the runner's live position; without one, the time since pickup.
    const way = walkRoute(placeById(vendorPlaceId).id, placeById(spotById(dropSpotId)?.placeId ?? me.hostelPlaceId).id);
    const deviceNow = fromServer(nowTrusted);
    const fraction =
      position && deviceNow - position.at <= STALE_MS
        ? alongRoute(way.points, position).fraction
        : pickedUpAt != null
          ? Math.min(0.95, (deviceNow - pickedUpAt) / 60_000 / Math.max(1, way.minutes))
          : 0;
    progress.set(withTiming(fraction, { duration: 800, easing: Easing.inOut(Easing.quad) }));
  }, [live, delivery, vendorPlaceId, dropSpotId, arrived, status, position, pickedUpAt, nowTrusted, progress]);

  // Live: an order opened from a link may not be loaded yet.
  const [looked, setLooked] = useState(!ordersLive);
  const missing = !order;
  useEffect(() => {
    if (!ordersLive || !missing || !id) return;
    const orders = useOrders.getState();
    void (isUuid(id) ? orders.fetchOrder(id) : orders.sync()).catch(() => undefined).finally(() => setLooked(true));
  }, [id, missing]);

  // "Pick for me": the best runner is routed as soon as the vendor accepts.
  useEffect(() => {
    if (live || !orderId || !delivery || runnerId || choice !== 'auto' || status === 'placed' || !bestRunner) return;
    assignRunner(orderId, bestRunner);
    const r = runnerById(bestRunner);
    if (r) toast(`${r.name} is your runner — ${tierOf(r) === 'legend' ? 'a Campus Legend' : `★ ${r.rating.toFixed(1)}`}`, '🛵');
  }, [live, orderId, delivery, runnerId, choice, status, bestRunner, assignRunner]);

  // Prototype simulation: the vendor and runner "act" on their own. The bag only leaves with a runner,
  // and only the student can finish a delivery (seal scan), so nothing auto-completes at the door.
  useEffect(() => {
    if (live || !orderId) return;
    if (status === 'placed' || status === 'accepted') {
      const timer = setTimeout(() => advance(orderId), 3500);
      return () => clearTimeout(timer);
    }
    if (status === 'preparing') {
      if (delivery && !runnerId) return;
      const timer = setTimeout(() => advance(orderId), 6000);
      return () => clearTimeout(timer);
    }
    if (status === 'on_the_way' && !arrived) {
      progress.set(withTiming(1, { duration: RIDE_MS, easing: Easing.inOut(Easing.quad) }));
      const timer = setTimeout(() => arrive(orderId), RIDE_MS + 300);
      return () => clearTimeout(timer);
    }
  }, [live, status, orderId, delivery, runnerId, arrived, advance, arrive, progress]);

  if (!order || !vendor) {
    if ((!order && !looked) || (order && !catalogueReady)) return <Screen />;
    return (
      <Screen>
        <Header title="Order not found" />
      </Screen>
    );
  }

  const spot = spotById(order.dropSpotId);
  const vendorPlace = placeById(vendor.placeId);
  const otherPlace = placeById(delivery ? (spot?.placeId ?? me.hostelPlaceId) : me.hostelPlaceId);
  // Delivery: the runner's way from the vendor to your drop spot. Pickup: your walk to the vendor.
  const route = delivery ? walkRoute(vendorPlace.id, otherPlace.id) : walkRoute(otherPlace.id, vendorPlace.id);
  const done = order.status === 'delivered' || order.status === 'collected';
  const refunded = order.status === 'refunded';
  const runner = order.liveRunner ?? runnerById(order.runnerId);
  // Live: when the runner arrives, from their position (or the walk's length since pickup).
  const liveEta =
    live && delivery && order.status === 'on_the_way' && !order.arrivedAt
      ? arrivalLabel(
          arrivalMinutes({ routePoints: route.points, routeMinutes: route.minutes, position, pickedUpAt: order.history.on_the_way ?? null, now: fromServer(nowTrusted) }),
          'Arriving in ~5 min',
        )
      : null;

  const skip = () => {
    if (delivery && order.status === 'preparing' && !runnerId && bestRunner) assignRunner(order.id, bestRunner);
    if (order.status === 'on_the_way') {
      progress.set(1);
      arrive(order.id);
      return;
    }
    advance(order.id);
  };

  const goBack = () => (fresh ? router.replace('/') : router.canGoBack() ? router.back() : router.replace('/'));

  const successBanner =
    fresh === '1' && !done && !refunded ? (
      <Animated.View entering={FadeInDown.duration(220)} style={[styles.success, { backgroundColor: t.successSoft }]}>
        <Animated.Text entering={FadeIn.delay(150).duration(220)} style={{ fontSize: 26 }}>
          🎉
        </Animated.Text>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Payment successful</Text>
          <Text variant="small" color="textMuted">
            {naira(order.quote.total)} is held safely until {delivery ? 'you check and scan the seal on your bag' : 'you show your code at pickup'}.
          </Text>
        </View>
      </Animated.View>
    ) : null;

  const mapCard = (
    <Card padded={false} style={{ overflow: 'hidden' }}>
      <CampusMapView
        route={route}
        from={delivery ? vendorPlace : otherPlace}
        to={delivery ? otherPlace : vendorPlace}
        you={delivery ? route.points[route.points.length - 1] : route.points[0]}
        progress={progress}
        marker="🛵"
        showMarker={delivery}
        label={delivery ? `Map: the runner’s way from ${vendor.name} to ${spot?.label ?? otherPlace.name}` : `Map: your walk to ${vendor.name}, about ${route.minutes} minutes`}
      />
      <View style={[styles.eta, { backgroundColor: t.surface }]}>
        {!done && !refunded && <PulseDot color={t.success} size={8} />}
        <Text variant="smallStrong">
          {liveEta ?? etaLabel(order, vendor)}
          {!delivery && order.status === 'ready' ? ` · ${route.minutes} min walk` : ''}
        </Text>
      </View>
    </Card>
  );

  const headline = (
    <Animated.View key={`${order.status}-${arrived}`} entering={FadeIn.duration(350)} style={{ gap: 4 }}>
      <Text variant={isDesktop ? 'display' : 'h1'}>{arrived && order.status === 'on_the_way' ? 'Your runner is here' : STATUS_COPY[order.status].title}</Text>
      <Text color="textMuted">
        {order.status === 'on_the_way'
          ? arrived
            ? `${runner?.name ?? 'Your runner'} is at ${spot?.label}, ${spot?.detail}. Check the seal, then scan it.`
            : `${runner?.name ?? 'Your runner'} scanned the seal at pickup and is bringing it to ${spot?.label}.`
          : order.status === 'ready'
            ? `Head to ${vendor.location} and show your code.`
            : order.status === 'refunded' && order.issue === 'declined'
              ? `${vendor.name} couldn’t take this order, so every naira is on its way back to you.`
            : delivery && order.status === 'preparing' && !runner
              ? live && choice !== 'choose'
                ? 'We’re finding you a runner — the bag leaves as soon as one has it.'
                : 'Choose a runner below — the bag leaves as soon as one has it.'
              : STATUS_COPY[order.status].detail}
      </Text>
    </Animated.View>
  );

  const offers =
    delivery && !runner && choice === 'choose' && (order.status === 'accepted' || order.status === 'preparing') ? (
      live ? (
        order.dbId ? (
          <LiveRunnerOffers dbId={order.dbId} food={food} />
        ) : null
      ) : (
        <RunnerOffers
          food={food}
          onChoose={(rid, auto) => {
            assignRunner(order.id, rid);
            const r = runnerById(rid);
            toast(auto ? `We picked ${r?.name} for you` : `${r?.name} is your runner`, '🛵');
          }}
        />
      )
    ) : null;

  const riderCard = delivery && runner && !refunded ? <RunnerCard runner={runner} orderDbId={ordersLive ? order.dbId : undefined} /> : null;

  const timeline = refunded ? null : (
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
      {order.seal && (
        <View style={[styles.sealRow, { backgroundColor: t.trustSoft }]}>
          <Icon name="shield-checkmark" size={16} color="trust" />
          <Text variant="small" style={{ flex: 1 }}>
            Tamper-evident seal <Text variant="smallStrong">{order.seal}</Text>
            {order.status === 'on_the_way' ? ' · scanned at pickup' : order.status === 'delivered' ? ' · scanned at pickup, checked by you' : ''}
          </Text>
        </View>
      )}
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
        <Text variant="bodyStrong">{refunded ? 'Refunded' : 'Total paid'}</Text>
        <Text style={{ fontFamily: fonts.extrabold, fontSize: 17, color: refunded ? t.success : t.text }}>{naira(order.quote.total)}</Text>
      </View>
    </Card>
  );

  const action = refunded ? (
    <RefundCard order={order} vendor={vendor} />
  ) : done ? (
    <RateCard order={order} vendor={vendor} />
  ) : delivery ? (
    <DoorCard order={order} />
  ) : (
    <CodeCard order={order} />
  );

  const showDemo = !live && !done && !refunded && !(order.status === 'on_the_way' && arrived) && !offers;
  const demo = showDemo ? (
    <View style={[styles.demo, { borderColor: t.border }]}>
      <Text variant="caption" color="textMuted">
        Prototype
      </Text>
      <Text variant="small" color="textMuted" center>
        Steps advance on their own. In a hurry?
      </Text>
      <Button
        title={order.status === 'ready' ? 'Simulate vendor scanning your code' : order.status === 'on_the_way' ? 'Skip to the runner arriving' : 'Skip to next step'}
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
              <Button title="Get help" icon="help-buoy-outline" variant="secondary" size="sm" onPress={() => router.push(`/chat/${openSupport(`order ${order.id}`)}`)} />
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
                {offers}
                {action}
                {mapCard}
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
        right={<CircleButton icon="help-buoy-outline" label="Get help" onPress={() => router.push(`/chat/${openSupport(`order ${order.id}`)}`)} />}
      />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }} showsVerticalScrollIndicator={false}>
        {successBanner}
        {isLive && isActive(order) && <PushPrompt reason="order" />}
        {headline}
        {offers}
        {action}
        {mapCard}
        {riderCard}
        {timeline}
        {details}
        {demo}
      </ScrollView>
    </Screen>
  );
}

function etaLabel(order: Order, vendor: Vendor) {
  switch (order.status) {
    case 'placed':
      return 'Waiting for vendor…';
    case 'accepted':
    case 'preparing':
      return order.fulfillment === 'delivery' ? `Arriving in ~${vendor.deliveryMins} min` : `Ready in ~${vendor.prepMins[1]} min`;
    case 'on_the_way':
      return order.arrivedAt ? 'Your runner is here' : 'Arriving in ~5 min';
    case 'ready':
      return 'Ready for pickup now';
    case 'refunded':
      return 'Refunded';
    default:
      return `Done at ${clockTime(order.history[order.status] ?? Date.now())}`;
  }
}

/** `orderDbId` (live mode): "Call runner" is a real in-app call about this order (lib/calls), first name and photo only. */
function RunnerCard({ runner, orderDbId }: { runner: RunnerProfile; orderDbId?: string }) {
  const openDm = useChats((s) => s.openDm);
  const startCall = useCall((s) => s.start);
  return (
    <Animated.View entering={FadeInDown.duration(220)} layout={LinearTransition}>
      <Card style={styles.riderCard}>
        <RunnerAvatar runner={runner} size={50} />
        <View style={{ flex: 1, gap: 3 }}>
          <View style={styles.inline}>
            <Text variant="title">{runner.name}</Text>
            <RunnerBadge tier={tierOf(runner)} />
          </View>
          <RunnerStats runner={runner} />
          <Text variant="small" color="trust" style={{ fontSize: 12 }}>
            Verified student · paid only when you confirm the seal
          </Text>
        </View>
        <CircleButton
          icon="chatbubble-ellipses-outline"
          label="Message runner"
          onPress={() => router.push(`/chat/${openDm(runner.id)}`)}
        />
        <CircleButton
          icon="call-outline"
          label="Call runner"
          onPress={() =>
            startCall(
              orderDbId
                ? { kind: 'voice', title: runner.name.split(' ')[0], photo: runner.photo, initials: runner.initials, masked: true, willAnswer: true, live: { side: 'app', order: orderDbId } }
                : { kind: 'voice', title: runner.name, photo: runner.photo, initials: runner.initials, masked: true, willAnswer: true },
            )
          }
        />
      </Card>
    </Animated.View>
  );
}

/**
 * Delivery hand-over. Before the runner arrives it explains the seal; once they're at the drop spot
 * the student scans the seal and confirms it's unbroken — that releases the vendor's and runner's pay.
 * A broken seal means: don't accept, full refund, runner suspended pending review.
 */
function DoorCard({ order }: { order: Order }) {
  const t = useTheme();
  const confirmDelivery = useOrders((s) => s.confirmDelivery);
  const refuseDelivery = useOrders((s) => s.refuseDelivery);
  const [scanning, setScanning] = useState(false);
  /** How the student is confirming: they scanned the seal, or their phone can't scan and they'll give the code. */
  const [checking, setChecking] = useState<false | 'scan' | 'code'>(false);
  const runner = order.liveRunner ?? runnerById(order.runnerId);
  const live = ordersLive && !!order.dbId;
  // Live: what the camera read (the server compares it), and what came of a scan that didn't match.
  const [scannedSeal, setScannedSeal] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string>();
  const [mismatch, setMismatch] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Live orders: the student can scan as soon as the bag is with the runner, before the runner taps
  // "I'm at the drop spot" (arrivedAt), so a runner who forgets doesn't hold them up.
  const atDoor = !!order.arrivedAt;
  const arrived = order.status === 'on_the_way' && (atDoor || live);
  const enjoy = () => toast(`Enjoy! ${runner?.name ?? 'Your runner'} and the vendor have been paid`, '🎉');
  const reload = async () => {
    if (order.dbId) await useOrders.getState().fetchOrder(order.dbId).catch(() => null);
    return useOrders.getState().orders.find((o) => o.dbId === order.dbId);
  };

  /** A broken or missing seal: don't accept. Full refund, nobody paid. */
  const refuse = async () => {
    if (!(await refuseDelivery(order.id))) {
      toast('Couldn’t refuse the delivery. Check your connection and try again.', '⚠️');
      return;
    }
    if (ordersLive && order.dbId) {
      // The server refunded it, paid nobody and filed the report for the safety team.
      toast(`Refunded ${naira(order.quote.total)} — we’re reviewing what happened`, '🛡️');
      return;
    }
    // The team sees it in the ops console, and the runner can't take jobs until it's reviewed.
    const { firstName, lastName } = useProfile.getState();
    useOps.getState().addIncident({
      orderId: order.id,
      kind: 'broken_seal',
      title: 'Seal broken at the door',
      detail: `The student refused the bag${order.seal ? ` (seal ${order.seal})` : ''}. Refunded ${naira(order.quote.total)} automatically; nobody was paid.`,
      student: `${firstName} ${lastName.slice(0, 1)}.`,
      vendorId: order.vendorId,
      runnerId: order.runnerId,
    });
    if (order.runnerId) useOps.getState().pauseRunner(order.runnerId, true);
    toast(`Refunded ${naira(order.quote.total)} — we’re reviewing what happened`, '🛡️');
  };

  /** Live: the student's camera read a seal. A match asks "is it unbroken?"; anything else goes to the server. */
  const scannedAtDoor = async (seal: string) => {
    if (!order.dbId) return;
    // The store may have sealed it again since this screen loaded.
    const expected = sameSeal(seal, order.seal) ? order.seal : (await reload())?.seal;
    if (sameSeal(seal, expected)) {
      setScannedSeal(seal);
      setScanning(false);
      setChecking('scan');
      return;
    }
    setScanBusy(true);
    try {
      const res = await dispatchApi.doorScan(order.dbId, seal);
      if (res === 'wrong_bag') {
        setScanError('That’s the seal on another bag your runner is carrying. Ask them for yours.');
      } else if (res === 'delivered') {
        setScanning(false);
        void reload();
        enjoy();
      } else {
        setScanning(false);
        setMismatch(true);
      }
    } catch (e) {
      setScanError(dispatchMessage(e));
    } finally {
      setScanBusy(false);
    }
  };

  const confirm = async () => {
    if (live && checking === 'scan' && order.dbId) {
      // The server compares the seal that was scanned with the order's (door_scan): a match pays everyone.
      setConfirming(true);
      let result: string | null = null;
      try {
        result = await dispatchApi.doorScan(order.dbId, scannedSeal);
      } catch (e) {
        toast(dispatchMessage(e), '⚠️');
      } finally {
        setConfirming(false);
      }
      if (result === 'delivered') {
        void reload();
        enjoy();
      } else if (result) {
        setChecking(false);
        setMismatch(true);
      }
      return;
    }
    if (!(await confirmDelivery(order.id))) {
      // Live: the runner may have entered your code a moment ago, which finished it already.
      if (live && (await reload())?.status === 'delivered') {
        enjoy();
        return;
      }
      toast('Couldn’t confirm the delivery. Check your connection and try again.', '⚠️');
      return;
    }
    enjoy();
  };

  if (!arrived) {
    return (
      <Animated.View entering={FadeInDown.delay(100).duration(220)}>
        <Card style={styles.sealCard}>
          <View style={[styles.sealIcon, { backgroundColor: t.trustSoft }]}>
            <Icon name="shield-checkmark" size={24} color="trust" />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text variant="caption" color="trust">
              How you’ll receive it
            </Text>
            <Text variant="small" color="textMuted">
              Your bag is closed with a numbered seal. When the runner arrives, check it’s unbroken and scan it — that’s what pays them. Backup code if your phone dies:{' '}
              <Text variant="smallStrong">{order.code}</Text>
            </Text>
          </View>
        </Card>
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={FadeIn.duration(220)}>
      <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.door}>
        <Stripes color="rgba(255,255,255,0.08)" />
        {mismatch ? (
          <View style={{ gap: 12 }}>
            <View style={styles.inline}>
              <Icon name="alert-circle" size={22} tint="#fff" />
              <Text variant="bodyStrong" style={{ color: '#fff', flex: 1 }}>
                This seal doesn’t match your order
              </Text>
            </View>
            <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: '#fff' }}>Don’t accept the bag</Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.9)' }}>
              Check the sticker and scan it again. If it’s still wrong, refuse it: every naira comes back to you and nobody is paid.
            </Text>
            <Button
              title="Scan again"
              variant="inverse"
              size="lg"
              full
              icon="scan"
              onPress={() => {
                setMismatch(false);
                setScanError(undefined);
                setScanning(true);
              }}
            />
            <Button title="Refuse it — refund me" variant="secondary" full icon="close-circle" onPress={() => void refuse()} />
          </View>
        ) : checking ? (
          <View style={{ gap: 12 }}>
            <View style={styles.inline}>
              <Icon name={checking === 'scan' ? 'checkmark-circle' : 'keypad'} size={22} tint="#fff" />
              <Text variant="bodyStrong" style={{ color: '#fff', flex: 1 }}>
                {checking === 'scan' ? `Seal ${order.seal} matches your order` : `Only give code ${order.code} if seal ${order.seal} is on the bag`}
              </Text>
            </View>
            <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: '#fff' }}>Is the seal unbroken?</Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.9)' }}>
              No tears, no lifted edges, no “VOID” showing. If anything looks wrong, don’t accept the bag.
            </Text>
            <Button
              title={checking === 'scan' ? 'Yes, it’s intact — release payment' : 'It’s intact — I gave the code'}
              variant="inverse"
              size="lg"
              full
              icon="lock-open"
              loading={confirming}
              onPress={() => void confirm()}
            />
            <Button
              title="It’s broken or missing — don’t accept"
              variant="secondary"
              full
              icon="close-circle"
              onPress={() => void refuse()}
            />
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, color: '#fff' }}>
              {atDoor ? `${runner?.name ?? 'Your runner'} is at your drop spot` : `When ${runner?.name ?? 'your runner'} reaches you`}
            </Text>
            <View style={{ gap: 6 }}>
              {['Take the bag and look at the seal', 'Scan the seal with your phone', 'Confirm it’s unbroken — that pays the runner'].map((s, i) => (
                <View key={s} style={styles.inline}>
                  <View style={styles.stepNum}>
                    <Text variant="smallStrong" style={{ color: '#fff' }}>
                      {i + 1}
                    </Text>
                  </View>
                  <Text variant="bodyStrong" style={{ color: '#fff' }}>
                    {s}
                  </Text>
                </View>
              ))}
            </View>
            <Button title="Scan the seal" variant="inverse" size="lg" full icon="scan" onPress={() => setScanning(true)} />
            <Tap onPress={() => setChecking('code')} style={{ alignSelf: 'center' }}>
              <Text variant="smallStrong" center style={{ color: '#fff' }}>
                Phone can’t scan? Read code {order.code} to the runner instead
              </Text>
            </Tap>
          </View>
        )}
      </LinearGradient>
      {scanning && order.seal && !live && (
        <ScanSheet
          title="Scan the seal"
          hint={`Point your camera at the QR on the seal sticker. It should read ${order.seal}.`}
          expected={order.seal}
          onClose={() => setScanning(false)}
          onScanned={() => {
            setScanning(false);
            setChecking('scan');
          }}
        />
      )}
      {scanning && live && (
        <LiveScanSheet
          title="Scan the seal"
          hint={order.seal ? `Point your camera at the QR on the seal sticker. It should read ${order.seal}.` : 'Point your camera at the QR on the seal sticker.'}
          busy={scanBusy}
          error={scanError}
          onRetry={() => setScanError(undefined)}
          onClose={() => setScanning(false)}
          onScanned={(seal) => void scannedAtDoor(seal)}
        />
      )}
    </Animated.View>
  );
}

function RefundCard({ order, vendor }: { order: Order; vendor: Vendor }) {
  const t = useTheme();
  const openSupport = useChats((s) => s.openSupport);
  const [sealPhoto, setSealPhoto] = useState<string>();
  const [unwell, setUnwell] = useState(false);

  // Refunded by support (late, wrong item, charged twice) or declined by the store — not a broken seal at the door.
  if (order.issue === 'ops_refund' || order.issue === 'declined') {
    const declined = order.issue === 'declined';
    return (
      <Animated.View entering={FadeInDown.duration(220)}>
        <Card style={{ gap: 12, borderColor: t.success, borderWidth: 1.5 }}>
          <View style={styles.inline}>
            <View style={[styles.sealIcon, { backgroundColor: t.successSoft }]}>
              <Icon name="return-down-back" size={24} color="success" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="h3">{declined ? `${vendor.name} couldn’t take this order` : 'Refunded by Campus Hub support'}</Text>
              <Text variant="small" color="textMuted">
                {naira(order.quote.total)} is on its way back to you — 1 to 3 working days to your bank.{' '}
                {declined ? 'Nobody was paid for this order.' : `${vendor.name} and the runner aren’t paid for this order.`}
              </Text>
            </View>
          </View>
          <Button title="Chat with support" icon="chatbubble-ellipses-outline" variant="secondary" full onPress={() => router.push(`/chat/${openSupport(`order ${order.id}`)}`)} />
        </Card>
      </Animated.View>
    );
  }

  /** A photo of the broken seal for the safety team — the camera on phones, a file on the web. */
  const addSealPhoto = async () => {
    const camera = Platform.OS !== 'web' && (await ImagePicker.requestCameraPermissionsAsync()).granted;
    const res = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5 });
    if (!res.canceled && res.assets[0]) {
      setSealPhoto(res.assets[0].uri);
      toast('Photo added to your report', '📸');
    }
  };
  return (
    <Animated.View entering={FadeInDown.duration(220)}>
      <Card style={{ gap: 12, borderColor: t.trust, borderWidth: 1.5 }}>
        <View style={styles.inline}>
          <View style={[styles.sealIcon, { backgroundColor: t.trustSoft }]}>
            <Icon name="shield-checkmark" size={24} color="trust" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="h3">You did the right thing</Text>
            <Text variant="small" color="textMuted">
              {naira(order.quote.total)} is on its way back to you. Nobody was paid for this order.
            </Text>
          </View>
        </View>
        {[
          ordersLive && order.dbId ? 'The campus team reviews what happened with the runner, who isn’t paid for this order' : 'The runner is suspended while our safety team reviews the seal and their GPS trail',
          `${vendor.name} has been asked to check how the bag was sealed`,
          'Don’t eat anything from a bag with a broken seal — if you already did and feel unwell, tap below',
        ].map((s) => (
          <View key={s} style={[styles.inline, { alignItems: 'flex-start' }]}>
            <Icon name="checkmark-circle" size={16} color="trust" />
            <Text variant="small" style={{ flex: 1 }}>
              {s}
            </Text>
          </View>
        ))}
        {sealPhoto && (
          <View style={styles.inline}>
            <Photo id={sealPhoto} requestWidth={128} width={64} height={64} radius={10} />
            <Text variant="small" color="textMuted" style={{ flex: 1 }}>
              Seal photo added — the safety team sees it with your report.
            </Text>
          </View>
        )}
        <View style={[styles.inline, { flexWrap: 'wrap', gap: 8 }]}>
          <Button title={sealPhoto ? 'Replace the photo' : 'Add a photo of the seal'} icon="camera" size="sm" variant="secondary" onPress={addSealPhoto} />
          <Button title="I feel unwell" icon="medkit" size="sm" variant="inverse" onPress={() => setUnwell(true)} />
          <Button title="Order again" icon="refresh" size="sm" variant="ghost" onPress={() => router.replace(`/vendor/${vendor.id}`)} />
        </View>
      </Card>
      <ActionSheet
        visible={unwell}
        onClose={() => setUnwell(false)}
        header={
          <View style={{ gap: 2, paddingBottom: 4 }}>
            <Text variant="h3">Get help now</Text>
            <Text variant="small" color="textMuted">
              If it’s serious — trouble breathing, swelling, fainting — call 112 straight away.
            </Text>
          </View>
        }
        actions={[
          { icon: 'call', label: 'Call 112', detail: 'Nigeria’s emergency number', danger: true, onPress: () => Linking.openURL('tel:112') },
          {
            icon: 'chatbubbles-outline',
            label: 'Chat with support now',
            detail: 'They’ll stay with you and pass details to the campus clinic',
            onPress: () => router.push(`/chat/${openSupport(`feeling unwell after order ${order.id}`)}`),
          },
        ]}
      />
    </Animated.View>
  );
}

function CodeCard({ order }: { order: Order }) {
  const t = useTheme();
  return (
    <Animated.View entering={FadeInDown.delay(100).duration(220)}>
      <View style={[styles.code, { backgroundColor: t.inverse }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" style={{ color: t.accent }}>
            Your pickup code
          </Text>
          <Text variant="small" style={{ color: t.onInverse, opacity: 0.75 }}>
            Show it at the counter when you collect — that’s what releases payment to the vendor.
          </Text>
        </View>
        <View style={styles.digits}>
          {order.code.split('').map((d, i) => (
            <Animated.View key={i} entering={FadeIn.delay(200 + i * 90).duration(220)} style={[styles.digit, { backgroundColor: 'rgba(255,255,255,0.1)' }]}>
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
            <Animated.View entering={FadeIn.duration(220)}>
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

function Stars({ value, onRate, size = 32 }: { value: number; onRate: (n: number) => void; size?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Tap key={n} haptic scaleTo={0.8} accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`} onPress={() => onRate(n)}>
          <Icon name={value >= n ? 'star' : 'star-outline'} size={size} tint={t.warning} />
        </Tap>
      ))}
    </View>
  );
}

function RateCard({ order, vendor }: { order: Order; vendor: Vendor }) {
  const rate = useOrders((s) => s.rate);
  const rateRunner = useOrders((s) => s.rateRunner);
  const runner = order.liveRunner ?? runnerById(order.runnerId);
  const [tags, setTags] = useState<string[]>(order.runnerTags ?? []);

  return (
    <Animated.View entering={FadeInDown.duration(220)} style={{ gap: 12 }}>
      <Card style={{ alignItems: 'center', gap: 10 }}>
        <Text variant="h3">{order.rating ? 'Thanks for rating!' : `How was ${vendor.name}?`}</Text>
        <Stars
          value={order.rating ?? 0}
          onRate={(n) => {
            rate(order.id, n);
            toast(n >= 4 ? 'Glad you loved it!' : 'Thanks — we’ll let them know', n >= 4 ? '🤩' : '🙏');
          }}
        />
        <Text variant="small" color="textMuted">
          Ratings keep campus vendors honest.
        </Text>
        <Button title="Order again" icon="refresh" variant="secondary" size="sm" onPress={() => router.replace(`/vendor/${vendor.id}`)} />
      </Card>
      {order.fulfillment === 'delivery' && runner && (
        <Card style={{ gap: 12 }}>
          <View style={[styles.inline, { gap: 12 }]}>
            <RunnerAvatar runner={runner} size={44} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{order.runnerRating ? `Thanks — ${runner.name} will see this` : `Rate ${runner.name}`}</Text>
              <Text variant="small" color="textMuted">
                Ratings decide who earns Trusted, Gold and Campus Legend.
              </Text>
            </View>
          </View>
          <Stars
            size={28}
            value={order.runnerRating ?? 0}
            onRate={(n) => {
              rateRunner(order.id, n, tags);
              toast(n >= 4 ? `${runner.name.split(' ')[0]} gets closer to their next badge` : 'Thanks — our safety team reads every low rating', n >= 4 ? '🏅' : '🙏');
            }}
          />
          <View style={[styles.inline, { flexWrap: 'wrap', gap: 8 }]}>
            {RUNNER_TAGS.map((tag) => (
              <Chip
                key={tag}
                label={tag}
                selected={tags.includes(tag)}
                onPress={() => {
                  const next = tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag];
                  setTags(next);
                  if (order.runnerRating) rateRunner(order.id, order.runnerRating, next);
                }}
              />
            ))}
          </View>
        </Card>
      )}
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
  sealIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sealCard: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  sealRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.md },
  door: { borderRadius: radius.xxl, padding: 20, overflow: 'hidden' },
  stepNum: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.22)' },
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
