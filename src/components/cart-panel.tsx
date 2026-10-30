import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { ArtTile } from '@/components/ui/art-tile';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Divider } from '@/components/ui/layout';
import { Stepper } from '@/components/ui/stepper';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { naira } from '@/lib/format';
import { useCart, useCartDetails, useCarts } from '@/store/cart';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Always-visible cart for desktop store pages: this store's cart, plus any carts open at other stores. */
export function CartPanel({ currentVendorId, preorder }: { currentVendorId?: string; preorder?: string }) {
  const t = useTheme();
  const { vendor, items, count, subtotal } = useCartDetails(currentVendorId);
  const carts = useCarts();
  const others = carts.list.filter((c) => c.vendor.id !== vendor?.id);
  const add = useCart((s) => s.add);
  const decrement = useCart((s) => s.decrement);
  const freeAt = vendor?.freeDeliveryOver;

  return (
    <View style={[styles.panel, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.head}>
        <Text variant="h3">Your order</Text>
        {count > 0 && (
          <Text variant="small" color="textMuted">
            {count} item{count > 1 ? 's' : ''}
          </Text>
        )}
      </View>

      {count === 0 || !vendor ? (
        <View style={styles.empty}>
          <Text style={{ fontSize: 52 }}>🛍️</Text>
          <Text variant="title">Nothing from this store yet</Text>
          <Text variant="small" color="textMuted" center>
            Add something — it’ll show up here.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.inline}>
            <ArtTile emoji={vendor.emoji} gradient={vendor.gradient} size={36} radius={11} />
            <Text variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
              {vendor.name}
            </Text>
          </View>
          <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ gap: 12 }}>
            {items.map((l) => (
              <Animated.View key={l.id} entering={FadeIn} layout={LinearTransition} style={styles.line}>
                <View style={{ flex: 1 }}>
                  <Text variant="smallStrong" numberOfLines={2}>
                    {l.emoji} {l.name}
                  </Text>
                  <Text variant="small" color="textMuted">
                    {naira(l.price * l.qty)}
                  </Text>
                </View>
                <Stepper size="sm" value={l.qty} onIncrement={() => add(vendor.id, l.id)} onDecrement={() => decrement(vendor.id, l.id)} />
              </Animated.View>
            ))}
          </ScrollView>

          {freeAt && (
            <View style={{ gap: 6 }}>
              <Text variant="small" color={subtotal >= freeAt ? 'success' : 'textMuted'}>
                {subtotal >= freeAt ? '🎉 You’ve unlocked free delivery' : `Add ${naira(freeAt - subtotal)} more for free delivery`}
              </Text>
              <View style={[styles.bar, { backgroundColor: t.surfaceAlt }]}>
                <View style={[styles.fill, { width: `${Math.min(1, subtotal / freeAt) * 100}%`, backgroundColor: subtotal >= freeAt ? t.success : t.primary }]} />
              </View>
            </View>
          )}

          <Divider />
          <View style={styles.head}>
            <Text color="textMuted">Subtotal</Text>
            <Text variant="h3">{naira(subtotal)}</Text>
          </View>
          <Text variant="small" color="textFaint">
            Delivery and service fees are shown at checkout.
          </Text>
          <Button
            title="Go to checkout"
            trailing={naira(subtotal)}
            icon="lock-closed"
            size="lg"
            full
            onPress={() => router.push({ pathname: '/checkout', params: preorder ? { preorder, vendor: vendor.id } : { vendor: vendor.id } })}
          />
        </>
      )}

      {others.length > 0 && (
        <View style={{ gap: 8 }}>
          <Divider />
          <Text variant="caption" color="textMuted">
            Your other carts · each is its own delivery
          </Text>
          {others.map((c) => (
            <Tap
              key={c.vendor.id}
              scaleTo={0.98}
              onPress={() => router.push({ pathname: '/checkout', params: { vendor: c.vendor.id } })}
              style={[styles.other, { backgroundColor: t.surfaceAlt }]}>
              <ArtTile emoji={c.vendor.emoji} gradient={c.vendor.gradient} size={30} radius={9} />
              <Text variant="smallStrong" numberOfLines={1} style={{ flex: 1 }}>
                {c.vendor.name} · {c.count}
              </Text>
              <Text variant="smallStrong">{naira(c.subtotal)}</Text>
              <Icon name="chevron-forward" size={14} color="textMuted" />
            </Tap>
          ))}
        </View>
      )}
    </View>
  );
}


const styles = StyleSheet.create({
  panel: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 28 },
  other: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: radius.md },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
