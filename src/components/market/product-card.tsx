import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ArtTile } from '@/components/ui/art-tile';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { CONDITION_LABEL, isSoldOut, type Product } from '@/data/vendors';
import { naira } from '@/lib/format';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** Whole-number percent off when an item has a struck-through old price. */
export const discountOf = (price: number, oldPrice?: number) => (oldPrice && oldPrice > price ? Math.round((1 - price / oldPrice) * 100) : 0);

/** Product cover: the first photo, or the emoji tile in the store's colours (cooked food and services). */
export function ProductMedia({ product, height, radius: r = 0, requestWidth = 360 }: { product: Product; height: number; radius?: number; requestWidth?: number }) {
  const { item, vendor } = product;
  const photo = item.photos?.[0];
  if (photo) {
    return <Photo id={photo} requestWidth={requestWidth} requestHeight={height * 2} width="100%" height={height} radius={r} fallbackEmoji={item.emoji} fallbackGradient={vendor.gradient} />;
  }
  return <ArtTile emoji={item.emoji} gradient={vendor.gradient} size={height} width="100%" radius={r} emojiScale={0.36} />;
}

/** Stock line shoppers care about: sold out, or a nudge when only a few are left. */
export function stockNote(product: Product) {
  const { item } = product;
  if (isSoldOut(item)) return { text: 'Sold out', tone: 'danger' as const };
  if (item.stock !== undefined && item.stock <= 3) return { text: `Only ${item.stock} left`, tone: 'warning' as const };
  return null;
}

/**
 * A product in the market: photo, price, store and how soon it can reach you.
 * Tapping opens the product inside its store.
 */
export function ProductCard({ product, mediaHeight = 150, showStore = true }: { product: Product; mediaHeight?: number; showStore?: boolean }) {
  const t = useTheme();
  const { item, vendor } = product;
  const off = discountOf(item.price, item.oldPrice);
  const soldOut = isSoldOut(item);
  const note = stockNote(product);
  const condition = item.condition && item.condition !== 'new' ? CONDITION_LABEL[item.condition] : null;

  return (
    <Tap
      hoverLift
      scaleTo={0.98}
      onPress={() => router.push({ pathname: '/product/[id]', params: { id: item.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${naira(item.price)}, from ${vendor.name}`}
      style={[styles.card, { backgroundColor: t.surface, borderColor: t.glassBorder }]}>
      <View style={{ opacity: soldOut ? 0.55 : 1 }}>
        <ProductMedia product={product} height={mediaHeight} radius={radius.lg} />
        {off > 0 && (
          <View style={[styles.tag, styles.tagTop, { backgroundColor: t.primary }]}>
            <Text variant="caption" style={{ color: '#fff', fontSize: 10, letterSpacing: 0.2 }}>
              −{off}%
            </Text>
          </View>
        )}
        {condition && (
          <View style={[styles.tag, styles.tagBottom, { backgroundColor: 'rgba(13,12,29,0.72)' }]}>
            <Text variant="caption" style={{ color: '#fff', fontSize: 10, letterSpacing: 0.2 }}>
              {condition}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.body}>
        <Text variant="bodyStrong" numberOfLines={2} style={{ fontSize: 14, lineHeight: 19 }}>
          {item.name}
        </Text>
        <View style={styles.priceRow}>
          <Text variant="price">{naira(item.price)}</Text>
          {off > 0 && (
            <Text variant="small" color="textFaint" style={{ textDecorationLine: 'line-through', fontSize: 12 }}>
              {naira(item.oldPrice!)}
            </Text>
          )}
        </View>
        {showStore && (
          <View style={styles.inline}>
            <Text variant="small" color="textMuted" numberOfLines={1} style={{ flexShrink: 1, fontSize: 12 }}>
              {vendor.name}
            </Text>
            {vendor.verified && <Icon name="checkmark-circle" size={12} color="info" />}
          </View>
        )}
        {note ? (
          <Text variant="smallStrong" color={note.tone} style={{ fontSize: 12 }}>
            {note.text}
          </Text>
        ) : (
          <View style={styles.inline}>
            <Icon name="star" size={11} tint={t.warning} />
            <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
              {vendor.rating.toFixed(1)} · {vendor.fulfillment.includes('delivery') ? `~${vendor.deliveryMins} min` : 'Pickup'}
            </Text>
          </View>
        )}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 6, overflow: 'hidden' },
  body: { paddingHorizontal: 6, paddingTop: 8, paddingBottom: 6, gap: 4 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tag: { position: 'absolute', left: 8, paddingHorizontal: 7, paddingVertical: 3, borderRadius: radius.pill },
  tagTop: { top: 8 },
  tagBottom: { bottom: 8 },
});
