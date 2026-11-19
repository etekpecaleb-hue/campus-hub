import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChatPickerModal } from '@/components/chat/chat-picker';
import { ActionSheet, contextMenu, longPressHaptic, type SheetAction } from '@/components/ui/action-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { CONDITION_LABEL, isSoldOut, type Product } from '@/data/vendors';
import { naira } from '@/lib/format';
import { productLink } from '@/lib/share';
import { useCart } from '@/store/cart';
import { useChats } from '@/store/chats';
import { useWishlist } from '@/store/wishlist';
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
 * Tapping opens the product inside its store; long-press (or right-click) for quick actions.
 */
export function ProductCard({ product, mediaHeight = 150, showStore = true }: { product: Product; mediaHeight?: number; showStore?: boolean }) {
  const t = useTheme();
  const { item, vendor } = product;
  const off = discountOf(item.price, item.oldPrice);
  const soldOut = isSoldOut(item);
  const note = stockNote(product);
  const condition = item.condition && item.condition !== 'new' ? CONDITION_LABEL[item.condition] : null;
  const saved = useWishlist((s) => !!s.items[item.id]);
  const toggleSaved = useWishlist((s) => s.toggle);
  const inCart = useCart((s) => s.carts[vendor.id]?.[item.id] ?? 0);
  const add = useCart((s) => s.add);
  const send = useChats((s) => s.send);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const openMenu = () => setMenuOpen(true);

  /** The quick things you'd otherwise open the product page for. */
  const menuActions = (): SheetAction[] => {
    const list: SheetAction[] = [];
    if (!soldOut) {
      list.push({
        icon: 'bag-add-outline',
        label: 'Add to cart',
        detail: inCart ? `${inCart} already in your ${vendor.name} cart` : `${naira(item.price)} · from ${vendor.name}`,
        onPress: () => {
          if (item.stock !== undefined && inCart >= item.stock) {
            toast(`That’s all ${vendor.name} has left`, '📦');
            return;
          }
          const opened = add(vendor.id, item.id);
          toast(opened ? `Added to a new ${vendor.name} cart — each store is its own order` : `Added to your ${vendor.name} cart`, '🛍️');
        },
      });
    }
    list.push({
      icon: saved ? 'heart' : 'heart-outline',
      label: saved ? 'Remove from saved' : 'Save for later',
      detail: saved ? undefined : 'Find it under Saved in the Market',
      onPress: () => {
        toggleSaved(item.id);
        toast(saved ? 'Removed from saved' : 'Saved for later', '❤️');
      },
    });
    list.push({
      icon: 'paper-plane-outline',
      label: 'Send in a chat',
      detail: 'Ask a friend, or split it with your roommate',
      // Opening the picker while this sheet is still closing trips iOS.
      onPress: () => setTimeout(() => setSharing(true), 250),
    });
    list.push({
      icon: 'link-outline',
      label: 'Copy link',
      onPress: () => {
        Clipboard.setStringAsync(productLink(item.id));
        toast('Link copied', '🔗');
      },
    });
    if (showStore) list.push({ icon: 'storefront-outline', label: `Visit ${vendor.name}`, onPress: () => router.push({ pathname: '/vendor/[id]', params: { id: vendor.id } }) });
    return list;
  };

  return (
    <>
      <Tap
        hoverLift
        scaleTo={0.98}
        onPress={() => router.push({ pathname: '/product/[id]', params: { id: item.id } })}
        delayLongPress={350}
        onLongPress={() => {
          longPressHaptic();
          openMenu();
        }}
        {...contextMenu(openMenu)}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${naira(item.price)}, from ${vendor.name}`}
        accessibilityHint="Long-press to add to cart, save or share"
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
          {saved && (
            <View style={styles.heart}>
              <Icon name="heart" size={13} tint="#FF5C7A" />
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
              {vendor.verified && <Icon name="checkmark-circle" size={12} color="trust" />}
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

      {/* Outside the card: a press inside a Modal still bubbles to the card's own onPress. */}
      <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)} header={<ProductMenuHeader product={product} />} actions={menuOpen ? menuActions() : []} />
      {sharing && (
        <ChatPickerModal
          title="Send to…"
          onClose={() => setSharing(false)}
          onPick={(chatId) => {
            send(chatId, { kind: 'text', text: `${item.name} · ${naira(item.price)} from ${vendor.name}\n${productLink(item.id)}` });
            setSharing(false);
            toast('Sent', '📨');
          }}
        />
      )}
    </>
  );
}

function ProductMenuHeader({ product }: { product: Product }) {
  const t = useTheme();
  const { item, vendor } = product;
  return (
    <View style={[styles.menuHead, { borderBottomColor: t.glassBorder }]}>
      <View style={styles.thumb}>
        <ProductMedia product={product} height={52} requestWidth={120} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="title" numberOfLines={1}>
          {item.name}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={1}>
          {naira(item.price)} · {vendor.name}
        </Text>
      </View>
    </View>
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
  heart: { position: 'absolute', top: 8, right: 8, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(13,12,29,0.6)' },
  menuHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  thumb: { width: 52, height: 52, borderRadius: 12, overflow: 'hidden' },
});
