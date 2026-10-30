import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ArtTile } from '@/components/ui/art-tile';
import { Icon } from '@/components/ui/icon';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { vendorById } from '@/data/vendors';
import { FLOW, STATUS_COPY, type Order } from '@/store/orders';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export function ActiveOrderBanner({ order }: { order: Order }) {
  const t = useTheme();
  const vendor = vendorById(order.vendorId);
  const flow = FLOW[order.fulfillment];
  const step = flow.indexOf(order.status);
  const progress = (step + 1) / flow.length;

  return (
    <Animated.View entering={FadeInDown.springify().damping(16)}>
      <Tap
        scaleTo={0.98}
        onPress={() => router.push(`/order/${order.id}`)}
        accessibilityRole="button"
        accessibilityLabel="Track your order"
        style={[styles.card, { backgroundColor: t.inverse }]}>
        <View style={styles.row}>
          {vendor && <ArtTile emoji={vendor.emoji} gradient={vendor.gradient} size={44} radius={14} />}
          <View style={{ flex: 1 }}>
            <View style={styles.statusRow}>
              <PulseDot color={t.accent} size={8} />
              <Text variant="caption" style={{ color: t.accent }}>
                Live · {order.id}
              </Text>
            </View>
            <Text variant="title" style={{ color: t.onInverse }} numberOfLines={1}>
              {order.status === 'on_the_way' && order.arrivedAt
                ? 'Your runner is here — scan the seal'
                : order.fulfillment === 'delivery' && order.runnerChoice === 'choose' && !order.runnerId && order.status !== 'placed'
                  ? 'Choose your runner'
                  : STATUS_COPY[order.status].title}
            </Text>
            <Text variant="small" style={{ color: t.onInverse, opacity: 0.7 }} numberOfLines={1}>
              {vendor?.name} · {order.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'}
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: t.accent }]}>
            <Icon name="navigate" size={16} tint={t.onAccent} />
          </View>
        </View>
        <View style={[styles.bar, { backgroundColor: 'rgba(255,255,255,0.15)' }]}>
          <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: t.accent }]} />
        </View>
      </Tap>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: 14, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  track: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 5, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
