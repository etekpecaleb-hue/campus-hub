import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text as RNText, View, type ScrollViewInstance } from 'react-native';
import Animated, {
  Extrapolation,
  FadeInDown,
  interpolate,
  SlideInDown,
  SlideOutDown,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CartPanel } from '@/components/cart-panel';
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
import { categories, vendorById, type MenuItem, type Vendor } from '@/data/vendors';
import { HoursList } from '@/components/hours-list';
import { useLayout } from '@/hooks/use-layout';
import { useOpenNow } from '@/hooks/use-live-vendor';
import type { OpenStatus } from '@/lib/hours';
import { naira } from '@/lib/format';
import { useCart, useCartDetails } from '@/store/cart';
import { fonts, gradients, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const HERO = 270;

export default function VendorScreen() {
  const { id, preorder } = useLocalSearchParams<{ id: string; preorder?: string }>();
  const found = vendorById(id);
  const { isDesktop } = useLayout();
  const statusOf = useOpenNow();

  if (!found) {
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
    <VendorDesktop vendor={vendor} preorder={preorder} status={status} />
  ) : (
    <VendorMobile vendor={vendor} preorder={preorder} status={status} />
  );
}

function VendorMobile({ vendor, preorder, status }: { vendor: Vendor; preorder?: string; status: OpenStatus }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const [liked, setLiked] = useState(false);
  const cart = useCartDetails();

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.value = e.contentOffset.y;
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

  const g = gradients[vendor.gradient];
  const showCartBar = cart.vendor?.id === vendor.id && cart.count > 0;

  return (
    <Screen noTopInset>
      <Animated.ScrollView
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
          entering={FadeInDown.springify().damping(18)}
          style={[styles.info, { backgroundColor: t.surface, borderColor: t.border, shadowColor: t.shadow }]}>
          <View style={styles.row}>
            <Text variant="h2" style={{ flexShrink: 1 }}>
              {vendor.name}
            </Text>
            {vendor.verified && <Icon name="checkmark-circle" size={18} tint={t.info} />}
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

        {vendor.menu.map((section, si) => (
          <View key={section.title} style={{ marginTop: 26 }}>
            <Text variant="h2" style={{ paddingHorizontal: 20, marginBottom: 6 }}>
              {section.title}
            </Text>
            {section.items.map((item, ii) => (
              <Animated.View key={item.id} entering={FadeInDown.delay(80 + (si * 3 + ii) * 40).springify().damping(18)}>
                <MenuRow vendor={vendor} item={item} qty={cart.vendor?.id === vendor.id ? (cart.items.find((l) => l.id === item.id)?.qty ?? 0) : 0} />
              </Animated.View>
            ))}
          </View>
        ))}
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
          <CircleButton icon="share-social-outline" label="Share storefront" variant="glass" onPress={() => toast('Storefront link copied — share on WhatsApp', '🔗')} />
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
          entering={SlideInDown.springify().damping(16)}
          exiting={SlideOutDown.duration(200)}
          style={[styles.cartWrap, { bottom: Math.max(insets.bottom, 16) }]}>
          <Tap
            haptic
            scaleTo={0.97}
            onPress={() => router.push({ pathname: '/checkout', params: preorder ? { preorder } : {} })}
            accessibilityRole="button"
            accessibilityLabel="View cart"
            style={[styles.cartBar, { backgroundColor: t.primary, shadowColor: t.primary }]}>
            <Animated.View key={cart.count} entering={ZoomIn.springify().damping(10)} style={styles.countBubble}>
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

function VendorDesktop({ vendor, preorder, status }: { vendor: Vendor; preorder?: string; status: OpenStatus }) {
  const t = useTheme();
  const cart = useCartDetails();
  const [liked, setLiked] = useState(false);
  const { width } = useLayout();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const menuTop = useRef(0);
  const sectionTops = useRef<Record<string, number>>({});
  const g = gradients[vendor.gradient];
  const category = categories.find((c) => c.id === vendor.category);
  const qtyOf = (itemId: string) => (cart.vendor?.id === vendor.id ? (cart.items.find((l) => l.id === itemId)?.qty ?? 0) : 0);
  const jumpTo = (title: string) =>
    scrollRef.current?.scrollTo({ y: PAGE_PAD_TOP + menuTop.current + (sectionTops.current[title] ?? 0) - 12, animated: true });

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
              <CircleButton icon="share-social-outline" label="Share storefront" variant="glass" onPress={() => toast('Storefront link copied — share on WhatsApp', '🔗')} />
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
            {vendor.menu.map((section) => (
              <Chip key={section.title} label={`${section.title} · ${section.items.length}`} onPress={() => jumpTo(section.title)} />
            ))}
          </View>

          <View onLayout={(e) => (menuTop.current = e.nativeEvent.layout.y)} style={{ gap: 36 }}>
            {vendor.menu.map((section) => (
              <View
                key={section.title}
                onLayout={(e) => (sectionTops.current[section.title] = e.nativeEvent.layout.y)}
                style={{ gap: 14 }}>
                <Text variant="h2">{section.title}</Text>
                <Grid minItemWidth={330} maxColumns={2} gap={16}>
                  {section.items.map((item) => (
                    <MenuRow key={item.id} card vendor={vendor} item={item} qty={qtyOf(item.id)} />
                  ))}
                </Grid>
              </View>
            ))}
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
    const replaced = add(vendor.id, item.id);
    if (replaced) toast(`Started a new cart with ${vendor.name}`, '🛍️');
  };

  return (
    <View
      style={[
        card ? [styles.itemCard, { backgroundColor: t.surface }] : styles.item,
        { borderColor: t.border, opacity: item.soldOut ? 0.5 : 1 },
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
          {item.soldOut ? (
            <Badge label="Sold out" tone="inverse" />
          ) : qty > 0 ? (
            <Stepper size="sm" value={qty} onIncrement={onAdd} onDecrement={() => decrement(item.id)} />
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
