import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, LinearTransition } from 'react-native-reanimated';

import { useNow } from '@/components/business/ui';
import { QrCode } from '@/components/events/qr-code';
import { RunnerAvatar, RunnerBadge, RunnerStats } from '@/components/runners/runner-ui';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { COMMISSION_RATE } from '@/data/business';
import { toTrusted } from '@/lib/clock';
import { naira } from '@/lib/format';
import { useBusiness, type VendorOrder } from '@/store/business';
import { runnerProfile as runner, runnerTier } from '@/store/runner';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Prototype: the next numbered seal from the vendor's roll (C3 supplies the tamper-evident stickers). */
function sealFor(id: string) {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const n = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_003, 7);
  return `${L[n % 24]}${L[Math.floor(n / 24) % 24]}${L[Math.floor(n / 576) % 24]}-${String(n % 1000).padStart(3, '0')}`;
}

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
  const waited = (now - toTrusted(order.placedAt)) / 60_000;
  const urgent = order.status === 'new' && waited >= 3;
  const initials = order.customer.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);

  return (
    <Animated.View
      entering={FadeInDown.springify().damping(18)}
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
        <View style={{ flex: 1 }}>
          <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
            You receive
          </Text>
          <Text style={{ fontFamily: fonts.extrabold, fontSize: 17, color: t.text }}>{naira(order.total * (1 - COMMISSION_RATE))}</Text>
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
              setStatus(order.id, 'ready');
              toast(order.fulfillment === 'delivery' ? `${order.id} ready — seal the bag, a runner is on the way 🛵` : `${order.id} ready — student notified to pick up`, '🔔');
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
        {order.status === 'with_runner' && <Badge label="With runner · paid when the student confirms" tone="violet" icon="bicycle" />}
        {order.status === 'completed' && <Badge label="Paid · in your balance" tone="success" icon="checkmark-circle" />}
        {order.status === 'declined' && <Badge label="Declined · refunded" tone="danger" />}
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
  const setStatus = useBusiness((s) => s.setStatus);
  const handToRunner = useBusiness((s) => s.handToRunner);
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const net = naira(order.total * (1 - COMMISSION_RATE));
  const seal = sealFor(order.id);
  const first = runner.name.split(' ')[0];

  const confirm = () => {
    if (code !== order.code) {
      setError(true);
      return;
    }
    setStatus(order.id, 'completed');
    toast(`${net} released to your balance`, '💰');
    onClose();
  };

  if (order.fulfillment === 'delivery') {
    return (
      <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: t.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <Animated.View entering={FadeInUp.springify().damping(18)} style={styles.sheet}>
          <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
          <Text variant="h2">Hand to runner</Text>
          <View style={[styles.runner, { backgroundColor: t.surfaceAlt }]}>
            <RunnerAvatar runner={runner} size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.row}>
                <Text variant="bodyStrong">{runner.name}</Text>
                <RunnerBadge tier={runnerTier} />
              </View>
              <RunnerStats runner={runner} />
            </View>
          </View>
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
          <View style={styles.row}>
            <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} full />
            <Button
              title="Sealed & handed over"
              variant="brand"
              icon="bicycle"
              style={{ flex: 2 }}
              full
              onPress={() => {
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
      <Animated.View entering={FadeInUp.springify().damping(18)} style={styles.sheet}>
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
          onSubmitEditing={confirm}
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
        <Tap onPress={() => setCode(order.code)} style={styles.hint}>
          <Icon name="flask-outline" size={14} color="textFaint" />
          <Text variant="small" color="textFaint">
            Prototype: the code is {order.code} — tap to fill
          </Text>
        </Tap>
        <View style={styles.row}>
          <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} full />
          <Button title="Confirm & release" variant="brand" icon="lock-open" disabled={code.length < 4} onPress={confirm} style={{ flex: 1.4 }} full />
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
