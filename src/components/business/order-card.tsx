import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, LinearTransition } from 'react-native-reanimated';

import { useNow } from '@/components/business/ui';
import { QrCode } from '@/components/events/qr-code';
import { RunnerAvatar, RunnerBadge, RunnerStats } from '@/components/runners/runner-ui';
import { LiveScanSheet } from '@/components/scan/live-scan-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { COMMISSION_RATE } from '@/data/business';
import { tierOf } from '@/data/runners';
import { ordersLive } from '@/lib/catalogue';
import { toTrusted } from '@/lib/clock';
import { dispatchApi, dispatchMessage } from '@/lib/dispatch';
import { naira } from '@/lib/format';
import { SEAL_SOURCE, sealFor } from '@/lib/seals';
import { useBusiness, type VendorOrder } from '@/store/business';
import { runnerProfile as runner, runnerTier } from '@/store/runner';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

function ago(now: number, at: number) {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)}h ${m % 60}m ago`;
}

export function VendorOrderCard({ order, onHandover }: { order: VendorOrder; onHandover: (o: VendorOrder) => void }) {
  const t = useTheme();
  const now = useNow();
  const setStatus = useBusiness((s) => s.setStatus);
  // Live deliveries with real stickers: "Mark ready" scans the seal the store puts on the bag.
  const [sealing, setSealing] = useState(false);
  const scanSticker = ordersLive && SEAL_SOURCE === 'stickers' && order.fulfillment === 'delivery';
  const waited = (now - toTrusted(order.placedAt)) / 60_000;
  const urgent = order.status === 'new' && waited >= 3;
  const initials = order.customer.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);

  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      layout={LinearTransition}
      style={[styles.card, { backgroundColor: t.surface, borderColor: urgent ? t.warning : order.status === 'new' ? t.primary : t.border }]}>
      <View style={styles.row}>
        <Text style={{ fontFamily: fonts.display, fontSize: 17, color: t.text }}>{order.id}</Text>
        <Badge label={order.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'} tone={order.fulfillment === 'delivery' ? 'violet' : 'success'} icon={order.fulfillment === 'delivery' ? 'bicycle' : 'walk'} />
        <View style={{ flex: 1 }} />
        <Text variant="small" style={{ color: urgent ? t.warning : t.textMuted, fontSize: 12 }}>
          {urgent ? '⚠️ ' : ''}
          {ago(now, toTrusted(order.placedAt))}
        </Text>
      </View>

      <View style={styles.row}>
        <Avatar initials={initials} size={32} gradient="flame" />
        <View style={{ flex: 1 }}>
          <Text variant="smallStrong">{order.customer.name}</Text>
          <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
            {order.customer.hostel}
          </Text>
        </View>
      </View>

      {order.schedule && (
        <View style={[styles.note, { backgroundColor: t.violetSoft }]}>
          <Icon name="alarm" size={14} color="violet" />
          <Text variant="smallStrong" style={{ fontSize: 12 }}>
            {order.schedule}
          </Text>
        </View>
      )}

      <View style={{ gap: 4 }}>
        {order.lines.map((l) => (
          <View key={l.name} style={styles.row}>
            <Text variant="bodyStrong" style={{ width: 28 }}>
              {l.qty}×
            </Text>
            <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
              {l.emoji} {l.name}
            </Text>
            <Text variant="small" color="textMuted">
              {naira(l.price * l.qty)}
            </Text>
          </View>
        ))}
      </View>

      {order.note && (
        <View style={[styles.note, { backgroundColor: t.warningSoft }]}>
          <Icon name="chatbubble-ellipses" size={14} color="warning" />
          <Text variant="small" style={{ fontSize: 12, flex: 1 }}>
            “{order.note}”
          </Text>
        </View>
      )}

      <View style={[styles.row, styles.footer, { borderColor: t.border }]}>
        <View style={styles.receive}>
          <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
            You receive
          </Text>
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 17, color: t.text }}>{naira(order.total * (1 - COMMISSION_RATE))}</Text>
          {/* Status badges sit under the amount: beside it, a long one squeezed the amount on narrow cards. */}
          {order.status === 'with_runner' && <Badge label="With runner · paid when the student confirms" tone="violet" icon="bicycle" style={styles.status} />}
          {order.status === 'completed' && <Badge label="Paid · in your balance" tone="success" icon="checkmark-circle" style={styles.status} />}
          {order.status === 'declined' && <Badge label="Declined · refunded" tone="danger" style={styles.status} />}
        </View>
        {order.status === 'new' && (
          <>
            <Button
              title="Decline"
              size="sm"
              variant="secondary"
              onPress={() => {
                setStatus(order.id, 'declined');
                toast(`Declined ${order.id} — the student is refunded instantly`, '↩️');
              }}
            />
            <Button
              title="Accept"
              size="sm"
              variant="brand"
              icon="checkmark"
              onPress={() => {
                setStatus(order.id, 'preparing');
                toast(`Accepted ${order.id} — the student can see it’s being prepared`, '👩🏾‍🍳');
              }}
            />
          </>
        )}
        {order.status === 'preparing' && (
          <Button
            title="Mark ready"
            size="sm"
            variant="brand"
            icon="bag-check"
            onPress={() => {
              if (scanSticker) {
                setSealing(true);
                return;
              }
              setStatus(order.id, 'ready');
              toast(order.fulfillment === 'delivery' ? `${order.id} ready — seal the bag, a runner is on the way 🛵` : `${order.id} ready — student notified to pick up`, '🔔');
            }}
          />
        )}
        {sealing && (
          <LiveScanSheet
            title="Scan the seal on the bag"
            hint={`Stick a numbered seal across the opening of ${order.id}'s bag, then scan its QR. The runner and the student scan the same seal.`}
            onClose={() => setSealing(false)}
            onScanned={(seal) => {
              setSealing(false);
              setStatus(order.id, 'ready', seal);
              toast(`${order.id} is sealed and ready — a runner is on the way`, '🛵');
            }}
          />
        )}
        {order.status === 'ready' && (
          <Button
            title={order.fulfillment === 'delivery' ? 'Hand to runner' : 'Hand over'}
            size="sm"
            variant="inverse"
            icon={order.fulfillment === 'delivery' ? 'shield-checkmark' : 'keypad'}
            onPress={() => onHandover(order)}
          />
        )}
      </View>
    </Animated.View>
  );
}

/**
 * Pickups: confirm the student's 4-digit code, which releases the money.
 * Deliveries: seal the bag with a numbered seal and hand it over. The runner scans it, and the
 * student's scan of the intact seal at the door pays you both.
 */
export function HandoverSheet({ order, onClose }: { order: VendorOrder; onClose: () => void }) {
  const t = useTheme();
  const collectPickup = useBusiness((s) => s.collectPickup);
  const handToRunner = useBusiness((s) => s.handToRunner);
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  // Live, sticker mode: a fresh seal on a bag the runner couldn't match (vendor_reseal).
  const [resealing, setResealing] = useState(false);
  const [resealError, setResealError] = useState<string>();
  const [resealBusy, setResealBusy] = useState(false);
  const net = naira(order.total * (1 - COMMISSION_RATE));
  const seal = order.seal ?? sealFor(order.id);
  // Live orders: the runner who accepted the delivery, if one has yet. Prototype: the sample runner.
  const courier = ordersLive ? order.runner : runner;
  const first = courier?.name.split(' ')[0] ?? 'The runner';

  const confirm = async () => {
    if (checking) return;
    setChecking(true);
    const result = await collectPickup(order.id, code);
    setChecking(false);
    if (result === 'wrong_code') {
      setError(true);
      return;
    }
    if (result === 'failed') {
      toast('Couldn’t confirm the pickup. Check your connection and try again.', '⚠️');
      return;
    }
    toast(`${net} released to your balance`, '💰');
    onClose();
  };

  if (order.fulfillment === 'delivery') {
    return (
      <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: t.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <Animated.View entering={FadeInUp.duration(220)} style={styles.sheet}>
          <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
          <Text variant="h2">Hand to runner</Text>
          {courier ? (
            <View style={[styles.runner, { backgroundColor: t.surfaceAlt }]}>
              <RunnerAvatar runner={courier} size={44} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.row}>
                  <Text variant="bodyStrong">{courier.name}</Text>
                  <RunnerBadge tier={ordersLive ? tierOf(courier) : runnerTier} />
                </View>
                <RunnerStats runner={courier} />
              </View>
            </View>
          ) : (
            <View style={[styles.runner, { backgroundColor: t.surfaceAlt }]}>
              <Icon name="bicycle-outline" size={22} color="textMuted" />
              <Text color="textMuted" style={{ flex: 1 }}>
                Waiting for a runner to accept. Seal the bag now so it’s ready when they arrive.
              </Text>
            </View>
          )}
          <View style={[styles.seal, { borderColor: t.border }]}>
            <View style={styles.sticker}>
              <QrCode value={seal} size={72} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text variant="caption" color="primary">
                Seal {seal}
              </Text>
              <Text variant="small" color="textMuted">
                Close the food container, then stick this seal across the bag’s opening so it can’t be opened without tearing it.
              </Text>
            </View>
          </View>
          <Text color="textMuted">
            {first} scans the seal before leaving — no code needed from you. When {order.customer.name.split(' ')[0]} finds it unbroken and scans it, you get {net} and
            the runner is paid, at the same moment.
          </Text>
          {ordersLive && SEAL_SOURCE === 'stickers' && order.dbId && (
            <Tap onPress={() => setResealing(true)} style={{ alignSelf: 'center' }}>
              <Text variant="smallStrong" color="primary">
                Put a new seal on the bag? Scan it here
              </Text>
            </Tap>
          )}
          {resealing && order.dbId && (
            <LiveScanSheet
              title="Scan the new seal"
              hint="Stick a fresh seal across the bag’s opening, then scan its QR. The runner scans this one to collect it."
              busy={resealBusy}
              error={resealError}
              onRetry={() => setResealError(undefined)}
              onClose={() => setResealing(false)}
              onScanned={async (fresh) => {
                if (!order.dbId) return;
                setResealBusy(true);
                try {
                  await dispatchApi.reseal(order.dbId, fresh);
                  setResealing(false);
                  toast(`New seal saved for ${order.id} — the runner scans it to collect the bag`, '🛡️');
                  void useBusiness.getState().syncOrders();
                } catch (e) {
                  setResealError(dispatchMessage(e));
                } finally {
                  setResealBusy(false);
                }
              }}
            />
          )}
          <View style={styles.row}>
            <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} full />
            <Button
              title={ordersLive ? 'Bag is sealed' : 'Sealed & handed over'}
              variant="brand"
              icon={ordersLive ? 'shield-checkmark' : 'bicycle'}
              style={{ flex: 2 }}
              full
              onPress={() => {
                if (ordersLive) {
                  // The runner's scan of this seal is what moves the order on (runner_scan_seal). No seal numbers in toasts.
                  toast(`${order.id} moves to “With runner” when ${first === 'The runner' ? 'the runner' : first} scans the seal`, '🛵');
                  onClose();
                  return;
                }
                handToRunner(order.id, (o) => toast(`${o.customer.name.split(' ')[0]} confirmed the seal — ${net} released to your balance`, '💰'));
                toast(`${order.id} is with ${first} — you’re paid when the student scans the seal`, '🛵');
                onClose();
              }}
            />
          </View>
        </Animated.View>
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: t.overlay }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View entering={FadeInUp.duration(220)} style={styles.sheet}>
        <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
        <Text variant="h2">Confirm pickup</Text>
        <Text color="textMuted">
          Ask {order.customer.name} for the 4-digit code on their screen. Entering it releases {net} to your balance.
        </Text>
        <TextInput
          value={code}
          onChangeText={(v) => {
            setCode(v.replace(/\D/g, '').slice(0, 4));
            setError(false);
          }}
          onSubmitEditing={() => void confirm()}
          keyboardType="number-pad"
          maxLength={4}
          placeholder="• • • •"
          placeholderTextColor={t.textFaint}
          autoFocus
          style={[styles.code, { color: t.text, borderColor: error ? t.danger : t.border, backgroundColor: t.surfaceAlt }]}
        />
        {error && (
          <Text variant="smallStrong" color="danger">
            That code doesn’t match. Check the student’s screen again.
          </Text>
        )}
        {!!order.code && (
          <Tap onPress={() => setCode(order.code)} style={styles.hint}>
            <Icon name="flask-outline" size={14} color="textFaint" />
            <Text variant="small" color="textFaint">
              Prototype: the code is {order.code} — tap to fill
            </Text>
          </Tap>
        )}
        <View style={styles.row}>
          <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} full />
          <Button title="Confirm & release" variant="brand" icon="lock-open" disabled={code.length < 4 || checking} onPress={() => void confirm()} style={{ flex: 1.4 }} full />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: 1, padding: 14, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  runner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg },
  seal: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed' },
  sticker: { padding: 6, borderRadius: 10, backgroundColor: '#fff' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 7, borderRadius: radius.md },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  receive: { flex: 1, minWidth: 0 },
  status: { marginTop: 6, maxWidth: '100%' },
  overlay: { alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 50 },
  sheet: { width: '100%', maxWidth: 440, borderRadius: radius.xxl, padding: 24, gap: 14, overflow: 'hidden' },
  code: {
    height: 72,
    borderRadius: radius.xl,
    borderWidth: 2,
    textAlign: 'center',
    fontFamily: fonts.display,
    fontSize: 34,
    letterSpacing: 18,
    outlineWidth: 0,
  },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center' },
});
