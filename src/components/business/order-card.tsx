import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, LinearTransition } from 'react-native-reanimated';

import { useNow } from '@/components/business/ui';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { COMMISSION_RATE } from '@/data/business';
import { toTrusted } from '@/lib/clock';
import { naira } from '@/lib/format';
import { useBusiness, type VendorOrder } from '@/store/business';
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
              toast(order.fulfillment === 'delivery' ? `${order.id} ready — Campus Runner notified 🛵` : `${order.id} ready — student notified to pick up`, '🔔');
            }}
          />
        )}
        {order.status === 'ready' && (
          <Button
            title={order.fulfillment === 'delivery' ? 'Hand to runner' : 'Hand over'}
            size="sm"
            variant="inverse"
            icon="keypad"
            onPress={() => onHandover(order)}
          />
        )}
        {order.status === 'completed' && <Badge label="Paid · in your balance" tone="success" icon="checkmark-circle" />}
        {order.status === 'declined' && <Badge label="Declined · refunded" tone="danger" />}
      </View>
    </Animated.View>
  );
}

/** Confirm the student's (or runner's) 4-digit code — that is what releases the money. */
export function HandoverSheet({ order, onClose }: { order: VendorOrder; onClose: () => void }) {
  const t = useTheme();
  const setStatus = useBusiness((s) => s.setStatus);
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);

  const confirm = () => {
    if (code !== order.code) {
      setError(true);
      return;
    }
    setStatus(order.id, 'completed');
    toast(`${naira(order.total * (1 - COMMISSION_RATE))} released to your balance`, '💰');
    onClose();
  };

  return (
    <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.overlay, { backgroundColor: t.overlay }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View entering={FadeInUp.springify().damping(18)} style={[styles.sheet, { backgroundColor: t.surface }]}>
        <Text variant="h2">Confirm handover</Text>
        <Text color="textMuted">
          Ask {order.fulfillment === 'delivery' ? 'the Campus Runner' : order.customer.name} for the 4-digit code on their screen. Entering it releases {naira(order.total * (1 - COMMISSION_RATE))} to your balance.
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
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 7, borderRadius: radius.md },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  overlay: { alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 50 },
  sheet: { width: '100%', maxWidth: 440, borderRadius: radius.xxl, padding: 24, gap: 14 },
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
