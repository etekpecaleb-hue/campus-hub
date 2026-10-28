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
import { useCart, useCartDetails } from '@/store/cart';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Always-visible cart for desktop pages (vendor storefront). */
export function CartPanel({ currentVendorId, preorder }: { currentVendorId?: string; preorder?: string }) {
  const t = useTheme();
  const { vendor, items, count, subtotal } = useCartDetails();
  const add = useCart((s) => s.add);
  const decrement = useCart((s) => s.decrement);
  const otherVendor = vendor && currentVendorId && vendor.id !== currentVendorId;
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
          <Text variant="title">Your cart is empty</Text>
          <Text variant="small" color="textMuted" center>
            Add something from the menu — it’ll show up here.
          </Text>
        </View>
      ) : (
        <>
          {otherVendor && (
            <View style={[styles.notice, { backgroundColor: t.warningSoft }]}>
              <Icon name="information-circle" size={16} color="warning" />
              <Text variant="small" style={{ flex: 1 }}>
                Your cart has items from <Text variant="smallStrong">{vendor.name}</Text>. Adding from here starts a new cart.
              </Text>
            </View>
          )}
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
                <Stepper size="sm" value={l.qty} onIncrement={() => add(vendor.id, l.id)} onDecrement={() => decrement(l.id)} />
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
            onPress={() => router.push({ pathname: '/checkout', params: preorder ? { preorder } : {} })}
          />
          {otherVendor && (
            <Tap onPress={() => router.push(`/vendor/${vendor.id}`)} style={{ alignSelf: 'center' }}>
              <Text variant="smallStrong" color="primary">
                Back to {vendor.name}
              </Text>
            </Tap>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 28 },
  notice: { flexDirection: 'row', gap: 8, padding: 10, borderRadius: radius.md },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
});
