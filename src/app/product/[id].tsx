import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProductCard, ProductMedia, discountOf, stockNote } from '@/components/market/product-card';
import { shareLink } from '@/components/share-sheet';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { CircleButton, Divider, Header, Screen } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stepper } from '@/components/ui/stepper';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { CONDITION_LABEL, isSoldOut, type Product } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { useLiveVendor } from '@/hooks/use-live-vendor';
import { useCatalogueReady } from '@/hooks/use-catalogue';
import { useMarketProducts } from '@/hooks/use-store-menu';
import { naira } from '@/lib/format';
import { productLink } from '@/lib/share';
import { useCart } from '@/store/cart';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * A product inside its seller's store (Jumia-style): the store stays in view at the top, and the page
 * ends with more from the same shelf and the rest of the store — never a competitor's items.
 */
export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Live products, so a vendor's new items, prices and stock show straight away.
  const all = useMarketProducts();
  const product = all.find((p) => p.item.id === id);
  const ready = useCatalogueReady();
  const { isDesktop } = useLayout();
  if (!product) {
    if (!ready) return <Screen />;
    return (
      <Screen>
        <Header title="Item not found" />
        <View style={styles.missing}>
          <Text style={{ fontSize: 44 }}>🔍</Text>
          <Text variant="title" center>
            This item isn’t on sale any more
          </Text>
          <Button title="Back to the market" icon="storefront-outline" variant="secondary" onPress={() => router.replace('/market')} />
        </View>
      </Screen>
    );
  }
  return isDesktop ? <ProductDesktop product={product} all={all} /> : <ProductMobile product={product} all={all} />;
}

/** Cart quantity for this item, and an add that respects stock. Each store keeps its own cart. */
function useProductCart(product: Product) {
  const { item, vendor } = product;
  const qty = useCart((s) => s.carts[vendor.id]?.[item.id] ?? 0);
  const add = useCart((s) => s.add);
  const decrement = useCart((s) => s.decrement);
  const soldOut = isSoldOut(item);
  const atLimit = item.stock !== undefined && qty >= item.stock;
  const onAdd = () => {
    if (soldOut) return;
    if (atLimit) {
      toast(`Only ${item.stock} in stock at ${vendor.name}`, '📦');
      return;
    }
    const opened = add(vendor.id, item.id);
    toast(opened ? `Added — new cart at ${vendor.name}. Each store is its own delivery` : `Added ${item.name}`, opened ? '🛍️' : '✅');
  };
  return { qty, onAdd, onRemove: () => decrement(vendor.id, item.id), soldOut };
}

const related = (product: Product, all: Product[]) => {
  const { item, vendor, shelf } = product;
  const fromStore = all.filter((p) => p.vendor.id === vendor.id && p.item.id !== item.id);
  return {
    shelfMates: fromStore.filter((p) => p.shelf.id === shelf.id),
    elsewhere: fromStore.filter((p) => p.shelf.id !== shelf.id),
  };
};

/** The seller, always in view: tap to walk into the store. */
function StoreStrip({ product, compact }: { product: Product; compact?: boolean }) {
  const t = useTheme();
  const { vendor: live, status } = useLiveVendor(product.vendor);
  return (
    <Tap
      scaleTo={0.99}
      onPress={() => router.push({ pathname: '/vendor/[id]', params: { id: live.id, shelf: product.shelf.id } })}
      accessibilityRole="button"
      accessibilityLabel={`Visit ${live.name}`}
      style={[styles.store, compact && { padding: 0, borderWidth: 0, backgroundColor: 'transparent' }, !compact && { backgroundColor: t.surface, borderColor: t.glassBorder }]}>
      <Photo id={live.cover} requestWidth={88} requestHeight={88} width={compact ? 36 : 44} height={compact ? 36 : 44} radius={12} fallbackEmoji={live.emoji} fallbackGradient={live.gradient} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.inline}>
          <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {live.name}
          </Text>
          {live.verified && <Icon name="checkmark-circle" size={14} color="trust" />}
        </View>
        <Text variant="small" color="textMuted" numberOfLines={1} style={{ fontSize: 12 }}>
          ★ {live.rating.toFixed(1)} · <Text variant="small" color={status.open ? 'success' : 'textMuted'} style={{ fontSize: 12 }}>{status.text}</Text>
        </Text>
      </View>
      {!compact && (
        <View style={styles.inline}>
          <Text variant="smallStrong" color="primary">
            Visit store
          </Text>
          <Icon name="chevron-forward" size={14} color="primary" />
        </View>
      )}
    </Tap>
  );
}

/** Photos you can swipe through, with dots. Items without photos show the store's emoji tile. */
function Gallery({ product, width, height }: { product: Product; width: number; height: number }) {
  const photos = product.item.photos ?? [];
  const [page, setPage] = useState(0);
  if (photos.length <= 1 || width <= 0) return <ProductMedia product={product} height={height} radius={radius.xl} requestWidth={800} />;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / width));
  return (
    <View>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32} style={{ borderRadius: radius.xl }}>
        {photos.map((p) => (
          <Photo key={p} id={p} requestWidth={800} requestHeight={height * 2} width={width} height={height} fallbackEmoji={product.item.emoji} fallbackGradient={product.vendor.gradient} />
        ))}
      </ScrollView>
      <View style={styles.dots}>
        {photos.map((p, i) => (
          <View key={p} style={[styles.dot, { backgroundColor: i === page ? '#fff' : 'rgba(255,255,255,0.5)', width: i === page ? 16 : 6 }]} />
        ))}
      </View>
    </View>
  );
}

function Info({ product }: { product: Product }) {
  const t = useTheme();
  const { item, vendor } = product;
  const off = discountOf(item.price, item.oldPrice);
  const note = stockNote(product);
  const delivers = vendor.fulfillment.includes('delivery');
  return (
    <View style={{ gap: 14 }}>
      <View style={[styles.inline, { gap: 6, flexWrap: 'wrap' }]}>
        {item.brand && <Badge label={item.brand} tone="neutral" />}
        {item.condition && <Badge label={CONDITION_LABEL[item.condition]} tone={item.condition === 'new' ? 'success' : 'warning'} />}
        <Badge label={product.shelf.label} tone="neutral" icon="file-tray-outline" />
      </View>
      <Text variant="h1" style={{ fontSize: 26, lineHeight: 31 }}>
        {item.name}
      </Text>
      <View style={[styles.inline, { gap: 10, flexWrap: 'wrap' }]}>
        <Text style={{ fontFamily: fonts.display, fontSize: 30, color: t.text }}>{naira(item.price)}</Text>
        {off > 0 && (
          <>
            <Text color="textFaint" style={{ textDecorationLine: 'line-through' }}>
              {naira(item.oldPrice!)}
            </Text>
            <Badge label={`−${off}%`} tone="primary" />
          </>
        )}
      </View>
      {note ? (
        <View style={styles.inline}>
          <Icon name={note.tone === 'danger' ? 'close-circle' : 'flame'} size={16} color={note.tone} />
          <Text variant="smallStrong" color={note.tone}>
            {note.text}
          </Text>
        </View>
      ) : item.stock !== undefined ? (
        <View style={styles.inline}>
          <Icon name="checkmark-circle" size={16} color="success" />
          <Text variant="smallStrong" color="success">
            In stock
          </Text>
        </View>
      ) : null}

      <View style={[styles.promise, { backgroundColor: t.surface, borderColor: t.glassBorder }]}>
        <PromiseLine icon={delivers ? 'bicycle' : 'walk'} title={delivers ? `Delivered in ~${vendor.deliveryMins} min · ${naira(vendor.deliveryFee)}` : `Pickup at ${vendor.location}`}>
          {delivers ? `In a sealed bag from ${vendor.location}, or pick it up yourself for free.` : `Ready in ${vendor.prepMins[0]}–${vendor.prepMins[1]} min.`}
        </PromiseLine>
        <Divider />
        <PromiseLine icon="shield-checkmark" title="Paid only when it’s in your hands">
          Campus Hub holds your money until you confirm — wrong item or broken seal, you’re refunded.
        </PromiseLine>
      </View>

      {item.desc && <Text color="textMuted">{item.desc}</Text>}
      {item.specs && item.specs.length > 0 && (
        <Card padded={false} style={{ overflow: 'hidden' }}>
          {item.specs.map(([k, v], i) => (
            <View key={k} style={[styles.spec, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.glassBorder }]}>
              <Text variant="small" color="textMuted" style={{ width: 120 }}>
                {k}
              </Text>
              <Text variant="smallStrong" style={{ flex: 1 }}>
                {v}
              </Text>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

function PromiseLine({ icon, title, children }: { icon: 'bicycle' | 'walk' | 'shield-checkmark'; title: string; children: string }) {
  const t = useTheme();
  // The money-held promise is CaChi blue (trust); delivery stays Ember.
  const safe = icon === 'shield-checkmark';
  return (
    <View style={[styles.inline, { alignItems: 'flex-start', gap: 12, padding: 12 }]}>
      <View style={[styles.promiseIcon, { backgroundColor: safe ? t.trustSoft : t.primarySoft }]}>
        <Icon name={icon} size={17} color={safe ? 'trust' : 'primary'} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="small" color="textMuted">
          {children}
        </Text>
      </View>
    </View>
  );
}

function Shelf({ title, list, width }: { title: string; list: Product[]; width: number }) {
  if (!list.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text variant="h3">{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
        {list.map((p) => (
          <View key={p.item.id} style={{ width }}>
            <ProductCard product={p} mediaHeight={width - 30} showStore={false} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function AddButton({ product, cart, full }: { product: Product; cart: ReturnType<typeof useProductCart>; full?: boolean }) {
  if (cart.soldOut) return <Button title="Sold out" icon="close-circle-outline" variant="secondary" size="lg" full={full} disabled />;
  if (cart.qty > 0) {
    return (
      <View style={[styles.inline, { gap: 10 }, full && { alignSelf: 'stretch' }]}>
        <Stepper value={cart.qty} onIncrement={cart.onAdd} onDecrement={cart.onRemove} removable />
        <Button title={`View cart · ${naira(product.item.price * cart.qty)}`} icon="bag-handle" variant="brand" size="lg" style={{ flex: 1 }} full onPress={() => router.push({ pathname: '/checkout', params: { vendor: product.vendor.id } })} />
      </View>
    );
  }
  return <Button title="Add to cart" trailing={naira(product.item.price)} icon="bag-add" variant="brand" size="lg" full={full} onPress={cart.onAdd} />;
}

function ProductMobile({ product, all }: { product: Product; all: Product[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useLayout();
  const cart = useProductCart(product);
  const { shelfMates, elsewhere } = related(product, all);
  const galleryWidth = Math.min(width, 520) - 32;

  return (
    <Screen>
      <View style={styles.mobileHead}>
        <CircleButton icon="chevron-back" label="Go back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/market'))} />
        <View style={{ flex: 1 }}>
          <StoreStrip product={product} compact />
        </View>
        <CircleButton icon="share-social-outline" label="Share item" onPress={() =>
            shareLink({ title: product.item.name, text: `${product.item.name} · ${naira(product.item.price)} from ${product.vendor.name}`, url: productLink(product.item.id) })
          }
        />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 130 }} showsVerticalScrollIndicator={false}>
        <Gallery product={product} width={galleryWidth} height={Math.round(galleryWidth * 0.85)} />
        <Info product={product} />
        <Shelf title={`More ${product.shelf.label.toLowerCase()} here`} list={shelfMates} width={156} />
        <Shelf title={`More from ${product.vendor.name}`} list={elsewhere} width={156} />
        <StoreStrip product={product} />
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 14), backgroundColor: t.background, borderColor: t.border }]}>
        <AddButton product={product} cart={cart} full />
      </View>
    </Screen>
  );
}

function ProductDesktop({ product, all }: { product: Product; all: Product[] }) {
  const cart = useProductCart(product);
  const { shelfMates, elsewhere } = related(product, all);
  const [galleryWidth, setGalleryWidth] = useState(0);

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.deskScroll}>
        <View style={styles.deskContent}>
          <View style={styles.deskHead}>
            <Tap onPress={() => (router.canGoBack() ? router.back() : router.replace('/market'))} style={styles.inline}>
              <Icon name="arrow-back" size={16} color="textMuted" />
              <Text variant="smallStrong" color="textMuted">
                Back
              </Text>
            </Tap>
            <Text variant="small" color="textFaint">
              Market › {product.dept.title} › {product.shelf.label}
            </Text>
          </View>
          <View style={styles.deskCols}>
            <View style={{ flex: 1.1, minWidth: 0 }} onLayout={(e) => setGalleryWidth(e.nativeEvent.layout.width)}>
              {galleryWidth > 0 && <Gallery product={product} width={galleryWidth} height={Math.round(galleryWidth * 0.82)} />}
            </View>
            <View style={{ flex: 1, gap: 18, minWidth: 0 }}>
              <StoreStrip product={product} />
              <Info product={product} />
              <AddButton product={product} cart={cart} />
            </View>
          </View>
          <Shelf title={`More ${product.shelf.label.toLowerCase()} at ${product.vendor.name}`} list={shelfMates} width={210} />
          <Shelf title={`More from ${product.vendor.name}`} list={elsewhere} width={210} />
          {!product.item.photos?.length && (
            <View style={[styles.inline, { gap: 10 }]}>
              <ArtTile emoji={product.item.emoji} gradient={product.vendor.gradient} size={28} radius={8} />
              <Text variant="small" color="textMuted">
                The vendor hasn’t added photos for this item yet.
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mobileHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8 },
  store: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  dots: { position: 'absolute', bottom: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { height: 6, borderRadius: 3 },
  promise: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  promiseIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  spec: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  deskScroll: { paddingHorizontal: 32, paddingTop: 24, paddingBottom: 56 },
  deskContent: { width: '100%', maxWidth: 1180, alignSelf: 'center', gap: 28 },
  deskHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  deskCols: { flexDirection: 'row', gap: 32, alignItems: 'flex-start' },
});
