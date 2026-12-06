import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, ScrollView, StyleSheet, View, type ScrollViewInstance, type ViewStyle } from 'react-native';
import Animated, {
  Extrapolation,
  FadeIn,
  FadeInDown,
  interpolate,
  SlideInDown,
  SlideOutDown,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CartPanel } from '@/components/cart-panel';
import { shareLink } from '@/components/share-sheet';
import { ProductCard } from '@/components/market/product-card';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { CircleButton, Screen } from '@/components/ui/layout';
import { Stepper } from '@/components/ui/stepper';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { VendorMeta } from '@/components/vendor-card';
import { Grid } from '@/components/web/grid';
import { SideRail } from '@/components/web/side-rail';
import { me } from '@/data/user';
import { categories, isSoldOut, shelfById, type Category, type MenuItem, type MenuSection, type Product, type Vendor } from '@/data/vendors';
import { useStoreMenu } from '@/hooks/use-store-menu';
import { HoursList } from '@/components/hours-list';
import { useCatalogueReady, useVendor } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useOpenNow } from '@/hooks/use-live-vendor';
import type { OpenStatus } from '@/lib/hours';
import { naira } from '@/lib/format';
import { storeLink } from '@/lib/share';
import { useCart, useCartDetails } from '@/store/cart';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const HERO = 270;

/** Goods sections show as a photo grid of products; food and services keep their menu rows. */
const isGoods = (section: MenuSection) => shelfById(section.shelf).dept.kind === 'shelf';

/** A store selling in more than one department gets a small heading where each department starts. */
function deptStarting(menu: MenuSection[], index: number): Category | undefined {
  if (new Set(menu.map((s) => shelfById(s.shelf).dept.id)).size < 2) return undefined;
  const dept = shelfById(menu[index].shelf).dept;
  return index === 0 || shelfById(menu[index - 1].shelf).dept.id !== dept.id ? dept : undefined;
}

const productOf = (vendor: Vendor, section: MenuSection, item: MenuItem): Product => ({ item, vendor, section, ...shelfById(section.shelf) });

type SectionEl = ComponentRef<typeof View>;

/**
 * Scrolls a section into view. On the web, onLayout only reports size changes, so a section's
 * recorded position goes stale once the photo grids above it measure themselves — ask the DOM instead.
 */
function scrollToSection(el: SectionEl | null | undefined, fallback: () => void) {
  // Instant, not smooth: calmer, and smooth scrolling stalls in background tabs.
  if (Platform.OS === 'web' && el) (el as unknown as HTMLElement).scrollIntoView({ block: 'start' });
  else fallback();
}

/** Leaves room for the phone's fading store-name bar when the browser scrolls a section into view. */
const SCROLL_MARGIN = { scrollMarginTop: 84 } as unknown as ViewStyle;

function DeptHead({ dept, inset }: { dept: Category; inset?: boolean }) {
  return (
    <View style={[styles.row, { gap: 8, marginBottom: 6 }, inset && { paddingHorizontal: 20 }]}>
      <Text style={{ fontSize: 15 }}>{dept.emoji}</Text>
      <Text variant="caption" color="primary">
        {dept.title}
      </Text>
    </View>
  );
}

const shareStore = (vendor: Vendor) => shareLink({ title: vendor.name, text: `${vendor.name} on Campus Hub — order to your hostel`, url: storeLink(vendor.id) });

export default function VendorScreen() {
  // ?shelf= opens the store at that shelf (from a product page or a market link).
  const { id, preorder, shelf } = useLocalSearchParams<{ id: string; preorder?: string; shelf?: string }>();
  const found = useVendor(id);
  const ready = useCatalogueReady();
  const { isDesktop } = useLayout();
  const statusOf = useOpenNow();

  if (!found) {
    if (!ready) return <Screen />;
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="h3">Vendor not found</Text>
      </Screen>
    );
  }
  // Open/closed comes from the vendor's real weekly hours (and their pause switch).
  const status = statusOf(found);
  const vendor = { ...found, isOpen: status.open, opensAt: status.opensAt };
  return isDesktop ? (
    <VendorDesktop vendor={vendor} preorder={preorder} status={status} shelf={shelf} />
  ) : (
    <VendorMobile vendor={vendor} preorder={preorder} status={status} shelf={shelf} />
  );
}

function VendorMobile({ vendor, preorder, status, shelf }: { vendor: Vendor; preorder?: string; status: OpenStatus; shelf?: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const [liked, setLiked] = useState(false);
  const cart = useCartDetails(vendor.id);
  // Live sections: the vendor's dashboard edits show here straight away.
  const menu = useStoreMenu(vendor);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const sectionTops = useRef<Record<string, number>>({});
  const jumped = useRef(false);
  const sectionRefs = useRef<Record<string, SectionEl | null>>({});
  const jumpTo = (title: string) =>
    scrollToSection(sectionRefs.current[title], () => scrollRef.current?.scrollTo({ y: (sectionTops.current[title] ?? 0) - 96, animated: true }));
  const onSectionLayout = (section: MenuSection, top: number) => {
    sectionTops.current[section.title] = top;
    if (!jumped.current && section.shelf === shelf) {
      jumped.current = true;
      setTimeout(() => jumpTo(section.title), 300);
    }
  };

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.set(e.contentOffset.y);
    },
  });

  const heroStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: y.value < 0 ? y.value : y.value * 0.45 },
      { scale: y.value < 0 ? 1 + -y.value / 280 : 1 },
    ],
  }));
  const shadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [0, 200], [0, 0.55], Extrapolation.CLAMP),
  }));
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [HERO - 140, HERO - 80], [0, 1], Extrapolation.CLAMP),
  }));

  const showCartBar = cart.count > 0;

  return (
    <Screen noTopInset>
      <Animated.ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 140 }}>
        <Animated.View style={[styles.hero, heroStyle]}>
          <Photo id={vendor.cover} requestWidth={480} requestHeight={HERO} style={StyleSheet.absoluteFill} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
          <LinearGradient colors={['rgba(13,12,29,0.45)', 'transparent', 'rgba(13,12,29,0.35)']} style={StyleSheet.absoluteFill} />
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#0D0C1D' }, shadeStyle]} />
        </Animated.View>

        <Animated.View
          entering={FadeInDown.duration(220)}
          style={[styles.info, { backgroundColor: t.surface, borderColor: t.border, shadowColor: t.shadow }]}>
          <View style={styles.row}>
            <Text variant="h2" style={{ flexShrink: 1 }}>
              {vendor.name}
            </Text>
            {vendor.verified && <Icon name="checkmark-circle" size={18} tint={t.trust} />}
          </View>
          <Text variant="small" color="textMuted">
            {vendor.tagline}
          </Text>
          <VendorMeta vendor={vendor} />
          <View style={[styles.row, { gap: 6, flexWrap: 'wrap' }]}>
            <Badge label={vendor.location} tone="neutral" icon="location-outline" />
            {vendor.fulfillment.includes('pickup') && <Badge label="Pickup" tone="success" icon="walk-outline" />}
            {vendor.fulfillment.includes('delivery') && <Badge label="Delivery" tone="violet" icon="bicycle-outline" />}
          </View>
          <HoursList vendorId={vendor.id} status={status} />
          {vendor.promo && (
            <View style={[styles.promo, { backgroundColor: t.primarySoft }]}>
              <Icon name="pricetag" size={15} color="primary" />
              <Text variant="smallStrong" color="primary" style={{ flex: 1 }}>
                {vendor.promo}
              </Text>
            </View>
          )}
        </Animated.View>

        {(preorder === '1' || !vendor.isOpen) && (
          <Animated.View entering={FadeInDown.delay(100)} style={[styles.preorder, { backgroundColor: t.violetSoft }]}>
            <Icon name="alarm" size={18} color="violet" />
            <Text variant="small" style={{ flex: 1 }}>
              {vendor.isOpen ? (
                <>
                  Pre-ordering for <Text variant="smallStrong">{me.nextClass.readyAt}</Text> — right after {me.nextClass.code}. Pick your
                  time at checkout.
                </>
              ) : (
                <>
                  {status.text} — <Text variant="smallStrong">pre-order now</Text> and it’ll be ready when they open.
                </>
              )}
            </Text>
          </Animated.View>
        )}

        {menu.length > 2 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.jumpRow}>
            {menu.map((section) => (
              <Chip key={section.title} label={`${section.title} · ${section.items.length}`} onPress={() => jumpTo(section.title)} />
            ))}
          </ScrollView>
        )}

        {menu.map((section, si) => {
          const dept = deptStarting(menu, si);
          return (
            <View
              key={section.title}
              ref={(el) => {
                sectionRefs.current[section.title] = el;
              }}
              style={[{ marginTop: 26 }, SCROLL_MARGIN]}
              onLayout={(e) => onSectionLayout(section, e.nativeEvent.layout.y)}>
              {dept && <DeptHead dept={dept} inset />}
              <Text variant="h2" style={{ paddingHorizontal: 20, marginBottom: isGoods(section) ? 12 : 6 }}>
                {section.title}
              </Text>
              {isGoods(section) ? (
                <View style={{ paddingHorizontal: 20 }}>
                  <Grid minItemWidth={150} maxColumns={3} gap={12}>
                    {section.items.map((item) => (
                      <ProductCard key={item.id} product={productOf(vendor, section, item)} mediaHeight={130} showStore={false} />
                    ))}
                  </Grid>
                </View>
              ) : (
                section.items.map((item, ii) => (
                  <Animated.View key={item.id} entering={FadeInDown.delay(80 + (si * 3 + ii) * 40).duration(220)}>
                    <MenuRow vendor={vendor} item={item} qty={cart.items.find((l) => l.id === item.id)?.qty ?? 0} />
                  </Animated.View>
                ))
              )}
            </View>
          );
        })}
      </Animated.ScrollView>

      {/* Solid header that fades in as the hero scrolls away */}
      <Animated.View
        pointerEvents="none"
        style={[styles.solidBar, { paddingTop: insets.top, height: insets.top + 64, backgroundColor: t.surface, borderColor: t.border }, barStyle]}>
        <Text variant="title" numberOfLines={1} style={{ marginHorizontal: 72 }}>
          {vendor.name}
        </Text>
      </Animated.View>
      <View style={[styles.topButtons, { top: insets.top + 10 }]}>
        <CircleButton icon="chevron-back" label="Go back" variant="glass" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <CircleButton icon="share-social-outline" label="Share storefront" variant="glass" onPress={() => shareStore(vendor)} />
          <CircleButton
            icon={liked ? 'heart' : 'heart-outline'}
            label="Save vendor"
            variant="glass"
            onPress={() => {
              setLiked(!liked);
              if (!liked) toast(`Saved ${vendor.name}`, '❤️');
            }}
          />
        </View>
      </View>

      {showCartBar && (
        <Animated.View
          entering={SlideInDown.duration(220)}
          exiting={SlideOutDown.duration(200)}
          style={[styles.cartWrap, { bottom: Math.max(insets.bottom, 16) }]}>
          <Tap
            haptic
            scaleTo={0.97}
            onPress={() => router.push({ pathname: '/checkout', params: preorder ? { preorder, vendor: vendor.id } : { vendor: vendor.id } })}
            accessibilityRole="button"
            accessibilityLabel="View cart"
            style={[styles.cartBar, { backgroundColor: t.primary, shadowColor: t.primary }]}>
            <Animated.View key={cart.count} entering={FadeIn.duration(220)} style={styles.countBubble}>
              <Text variant="smallStrong" style={{ color: t.primary }}>
                {cart.count}
              </Text>
            </Animated.View>
            <Text variant="title" style={{ color: t.onPrimary, flex: 1 }}>
              View cart
            </Text>
            <Text style={{ color: t.onPrimary, fontFamily: fonts.extrabold, fontSize: 16 }}>{naira(cart.subtotal)}</Text>
            <Icon name="arrow-forward" size={18} tint={t.onPrimary} />
          </Tap>
        </Animated.View>
      )}
    </Screen>
  );
}

const PAGE_PAD_TOP = 24;

function VendorDesktop({ vendor, preorder, status, shelf }: { vendor: Vendor; preorder?: string; status: OpenStatus; shelf?: string }) {
  const t = useTheme();
  const cart = useCartDetails(vendor.id);
  const menu = useStoreMenu(vendor);
  const [liked, setLiked] = useState(false);
  const { width } = useLayout();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const menuTop = useRef(0);
  const sectionTops = useRef<Record<string, number>>({});
  const category = categories.find((c) => c.id === vendor.category);
  const qtyOf = (itemId: string) => cart.items.find((l) => l.id === itemId)?.qty ?? 0;
  const sectionRefs = useRef<Record<string, SectionEl | null>>({});
  const jumpTo = (title: string) =>
    scrollToSection(sectionRefs.current[title], () =>
      scrollRef.current?.scrollTo({ y: PAGE_PAD_TOP + menuTop.current + (sectionTops.current[title] ?? 0) - 12, animated: true }),
    );
  const jumped = useRef(false);
  const onSectionLayout = (section: MenuSection, top: number) => {
    sectionTops.current[section.title] = top;
    if (!jumped.current && section.shelf === shelf) {
      jumped.current = true;
      setTimeout(() => jumpTo(section.title), 300);
    }
  };

  return (
    <View style={desk.row}>
      <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={desk.scroll}>
        <View style={desk.content}>
          <View style={desk.crumbs}>
            <Tap onPress={() => router.navigate('/market')}>
              <Text variant="smallStrong" color="textMuted">
                Market
              </Text>
            </Tap>
            <Icon name="chevron-forward" size={12} color="textFaint" />
            <Tap onPress={() => router.navigate({ pathname: '/market', params: { category: vendor.category } })}>
              <Text variant="smallStrong" color="textMuted">
                {category?.label}
              </Text>
            </Tap>
            <Icon name="chevron-forward" size={12} color="textFaint" />
            <Text variant="smallStrong">{vendor.name}</Text>
          </View>

          <Animated.View entering={FadeInDown.duration(400)} style={desk.banner}>
            <Photo id={vendor.cover} requestWidth={960} requestHeight={280} style={StyleSheet.absoluteFill} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
            <LinearGradient
              colors={['rgba(13,12,29,0.92)', 'rgba(42,20,48,0.6)', 'rgba(255,90,31,0.05)']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
            <Stripes color="rgba(255,255,255,0.05)" />
            <View style={{ gap: 10, maxWidth: '64%' }}>
              <View style={styles.row}>
                <Text variant="display" style={{ color: '#fff' }}>
                  {vendor.name}
                </Text>
                {vendor.verified && <Icon name="checkmark-circle" size={22} tint="#fff" />}
              </View>
              <Text style={{ color: 'rgba(255,255,255,0.88)' }}>{vendor.tagline}</Text>
              <VendorMeta vendor={vendor} light />
              <View style={[styles.row, { flexWrap: 'wrap', marginTop: 4 }]}>
                <Badge label={vendor.location} tone="inverse" icon="location-outline" />
                {vendor.fulfillment.includes('pickup') && <Badge label="Pickup" tone="inverse" icon="walk-outline" />}
                {vendor.fulfillment.includes('delivery') && <Badge label="Delivery" tone="inverse" icon="bicycle-outline" />}
                <Badge label={status.text} tone={status.open ? 'success' : 'warning'} icon="time-outline" />
              </View>
            </View>
            <View style={desk.bannerActions}>
              <CircleButton icon="share-social-outline" label="Share storefront" variant="glass" onPress={() => shareStore(vendor)} />
              <CircleButton
                icon={liked ? 'heart' : 'heart-outline'}
                label="Save vendor"
                variant="glass"
                onPress={() => {
                  setLiked(!liked);
                  if (!liked) toast(`Saved ${vendor.name}`, '❤️');
                }}
              />
            </View>
          </Animated.View>

          {(vendor.promo || preorder === '1' || !vendor.isOpen) && (
            <View style={desk.notices}>
              {vendor.promo && (
                <View style={[styles.promo, desk.notice, { backgroundColor: t.primarySoft }]}>
                  <Icon name="pricetag" size={16} color="primary" />
                  <Text variant="smallStrong" color="primary" style={{ flex: 1 }}>
                    {vendor.promo}
                  </Text>
                </View>
              )}
              {(preorder === '1' || !vendor.isOpen) && (
                <View style={[styles.promo, desk.notice, { backgroundColor: t.violetSoft }]}>
                  <Icon name="alarm" size={16} color="violet" />
                  <Text variant="small" style={{ flex: 1 }}>
                    {vendor.isOpen
                      ? `Pre-ordering for ${me.nextClass.readyAt}, right after ${me.nextClass.code}. Pick your time at checkout.`
                      : `${status.text} — pre-order now and it’ll be ready when they open.`}
                  </Text>
                </View>
              )}
            </View>
          )}

          <HoursList vendorId={vendor.id} status={status} />

          <View style={desk.sectionNav}>
            <Text variant="caption" color="textMuted" style={{ marginRight: 4 }}>
              Menu
            </Text>
            {menu.map((section) => (
              <Chip key={section.title} label={`${section.title} · ${section.items.length}`} onPress={() => jumpTo(section.title)} />
            ))}
          </View>

          <View onLayout={(e) => (menuTop.current = e.nativeEvent.layout.y)} style={{ gap: 36 }}>
            {menu.map((section, si) => {
              const dept = deptStarting(menu, si);
              return (
                <View
                  key={section.title}
                  ref={(el) => {
                    sectionRefs.current[section.title] = el;
                  }}
                  onLayout={(e) => onSectionLayout(section, e.nativeEvent.layout.y)}
                  style={{ gap: 14 }}>
                  {dept && <DeptHead dept={dept} />}
                  <Text variant="h2">{section.title}</Text>
                  {isGoods(section) ? (
                    <Grid minItemWidth={200} maxColumns={4} gap={16}>
                      {section.items.map((item) => (
                        <ProductCard key={item.id} product={productOf(vendor, section, item)} mediaHeight={170} showStore={false} />
                      ))}
                    </Grid>
                  ) : (
                    <Grid minItemWidth={330} maxColumns={2} gap={16}>
                      {section.items.map((item) => (
                        <MenuRow key={item.id} card vendor={vendor} item={item} qty={qtyOf(item.id)} />
                      ))}
                    </Grid>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>
      <SideRail id="cart" title="Your order" icon="bag-handle" width={width >= 1280 ? 400 : 340} badge={cart.count}>
        <CartPanel currentVendorId={vendor.id} preorder={preorder} />
      </SideRail>
    </View>
  );
}

function MenuRow({ vendor, item, qty, card }: { vendor: Vendor; item: MenuItem; qty: number; card?: boolean }) {
  const t = useTheme();
  const add = useCart((s) => s.add);
  const decrement = useCart((s) => s.decrement);

  const onAdd = () => {
    const opened = add(vendor.id, item.id);
    if (opened) toast(`New cart at ${vendor.name} — each store is its own delivery`, '🛍️');
  };

  return (
    <View
      style={[
        card ? [styles.itemCard, { backgroundColor: t.surface }] : styles.item,
        { borderColor: t.border, opacity: isSoldOut(item) ? 0.5 : 1 },
      ]}>
      <View style={{ flex: 1, gap: 4 }}>
        {item.popular && <Badge label="Popular" tone="primary" icon="flame" />}
        <Text variant="title">{item.name}</Text>
        {item.desc && (
          <Text variant="small" color="textMuted" numberOfLines={2}>
            {item.desc}
          </Text>
        )}
        <Text variant="price" style={{ marginTop: 2 }}>
          {naira(item.price)}
        </Text>
      </View>
      <View style={{ alignItems: 'center' }}>
        <ArtTile emoji={item.emoji} gradient={vendor.gradient} size={88} radius={22} emojiScale={0.48} />
        <View style={{ marginTop: -18, minHeight: 36, justifyContent: 'center' }}>
          {isSoldOut(item) ? (
            <Badge label="Sold out" tone="inverse" />
          ) : qty > 0 ? (
            <Stepper size="sm" value={qty} onIncrement={onAdd} onDecrement={() => decrement(vendor.id, item.id)} />
          ) : (
            <Tap
              haptic
              onPress={onAdd}
              accessibilityRole="button"
              accessibilityLabel={`Add ${item.name}`}
              style={[styles.add, { backgroundColor: t.surface, borderColor: t.border, shadowColor: t.shadow }]}>
              <Icon name="add" size={18} color="text" />
              <Text variant="smallStrong">Add</Text>
            </Tap>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { height: HERO, overflow: 'hidden' },
  orb: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' },
  info: {
    marginTop: -46,
    marginHorizontal: 16,
    padding: 18,
    gap: 8,
    borderRadius: radius.xxl,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  jumpRow: { paddingHorizontal: 20, gap: 8, marginTop: 20 },
  promo: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.md, marginTop: 4 },
  preorder: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 14,
    padding: 14,
    borderRadius: radius.lg,
  },
  itemCard: {
    flexDirection: 'row',
    gap: 14,
    padding: 16,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    height: '100%',
  },
  item: {
    flexDirection: 'row',
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  solidBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topButtons: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  cartWrap: { position: 'absolute', left: 16, right: 16 },
  cartBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 60,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  countBubble: {
    minWidth: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
});

const desk = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  scroll: { paddingHorizontal: 32, paddingTop: PAGE_PAD_TOP, paddingBottom: 56 },
  content: { width: '100%', maxWidth: 960, alignSelf: 'center', gap: 24 },
  crumbs: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  banner: { minHeight: 250, borderRadius: radius.xxl, overflow: 'hidden', padding: 32, justifyContent: 'flex-end' },
  bannerActions: { position: 'absolute', top: 20, right: 20, flexDirection: 'row', gap: 8 },
  notices: { flexDirection: 'row', gap: 12 },
  notice: { flex: 1, marginTop: 0, padding: 14 },
  sectionNav: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
});
