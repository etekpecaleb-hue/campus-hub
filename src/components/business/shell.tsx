import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemeButton } from '@/components/theme-menu';
import { Avatar } from '@/components/ui/avatar';
import { Icon, type IconName } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { VendorNotificationsSheet } from '@/components/business/vendor-sheets';
import { useRail } from '@/components/web/side-rail';
import { owner } from '@/data/business';
import { useBusinessVendor } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useMyStoreHours, useMyStoreSwitches } from '@/hooks/use-live-vendor';
import { useNow } from '@/hooks/use-now';
import { ordersLive } from '@/lib/catalogue';
import { zonedDate } from '@/lib/clock';
import { openStatus } from '@/lib/hours';
import { naira } from '@/lib/format';
import { useBusiness } from '@/store/business';
import { businessVendorId } from '@/store/catalogue';
import { useSession } from '@/store/session';
import { useOrders } from '@/store/orders';
import { brandGlow, fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export const BUSINESS_NAV: { label: string; href: Href; route: string; icon: [IconName, IconName] }[] = [
  { label: 'Overview', href: '/business', route: 'index', icon: ['grid', 'grid-outline'] },
  { label: 'Orders', href: '/business/orders', route: 'orders', icon: ['receipt', 'receipt-outline'] },
  { label: 'Menu', href: '/business/menu', route: 'menu', icon: ['restaurant', 'restaurant-outline'] },
  { label: 'Ads', href: '/business/ads', route: 'ads', icon: ['megaphone', 'megaphone-outline'] },
  { label: 'Payouts', href: '/business/payouts', route: 'payouts', icon: ['wallet', 'wallet-outline'] },
];

const titleFor = (path: string) => BUSINESS_NAV.find((n) => (n.href === '/business' ? path === '/business' : path.startsWith(String(n.href))))?.label ?? 'Overview';

const LIVE_ORDERS_MS = 15_000;

/**
 * Keeps the order queue alive. Prototype: a new order lands every ~35s, and orders the student
 * places in the student app show up here too. Live orders: the store's orders reload every 15s
 * (and when the app comes back to the front), and new ones are announced.
 */
export function useOrderFeed() {
  useEffect(() => {
    if (ordersLive) return liveOrderFeed();
    const timer = setInterval(() => {
      const order = useBusiness.getState().simulateOrder();
      if (order) toast(`New order ${order.id} · ${naira(order.total)}`, '🔔');
    }, 35_000);
    const unsubscribe = useOrders.subscribe((state, prev) => {
      for (const o of state.orders) {
        if (o.vendorId !== businessVendorId() || prev.orders.some((p) => p.id === o.id)) continue;
        useBusiness.getState().receive({
          id: o.id,
          code: o.code,
          customer: { name: 'Tobi A.', hostel: 'Hostel A · Block C' },
          lines: o.lines.map((l) => ({ name: l.name, emoji: l.emoji, qty: l.qty, price: l.price })),
          total: o.quote.subtotal,
          fulfillment: o.fulfillment,
          schedule: o.scheduleLabel === 'ASAP' ? undefined : `Pre-order · ${o.scheduleLabel}`,
          placedAt: o.createdAt,
          status: 'new',
        });
        toast(`New order ${o.id} from the student app`, '🔔');
      }
    });
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);
}

function liveOrderFeed() {
  const sync = () => void useBusiness.getState().syncOrders().catch(() => undefined);
  sync();
  const timer = setInterval(() => {
    if (AppState.currentState === 'active') sync();
  }, LIVE_ORDERS_MS);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') sync();
  });
  // Announce orders that weren't there on the last load (never the first load: those aren't new).
  const unsubscribe = useBusiness.subscribe((state, prev) => {
    if (!prev.ordersFor || prev.ordersFor !== state.ordersFor) return;
    for (const o of state.orders) {
      if (o.status === 'new' && !prev.orders.some((p) => p.id === o.id)) toast(`New order ${o.id} · ${naira(o.total)}`, '🔔');
    }
  });
  return () => {
    clearInterval(timer);
    sub.remove();
    unsubscribe();
  };
}

export function useNewOrderCount() {
  return useBusiness((s) => s.orders.filter((o) => o.status === 'new').length);
}

export function BusinessShell({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  return (
    <View style={[styles.fill, isDesktop && styles.row, { backgroundColor: t.background }]}>
      {isDesktop && <BusinessSidebar />}
      <View style={styles.fill}>
        {isDesktop ? <BusinessTopBar /> : <MobileHeader />}
        <View style={styles.fill}>{children}</View>
      </View>
    </View>
  );
}

/** "Taking orders" switch. Opening hours set the schedule; this pauses or resumes orders right now. */
function StoreSwitch({ compact }: { compact?: boolean }) {
  const t = useTheme();
  const { open } = useMyStoreSwitches();
  const toggle = useBusiness((s) => s.toggleOpen);
  const hours = useMyStoreHours();
  const now = useNow(60_000);
  const schedule = openStatus(hours, zonedDate(now));
  const live = open && schedule.open;
  const label = live ? schedule.text : !open ? 'Orders paused' : `Closed · ${schedule.text.replace('Opens', 'opens')}`;
  return (
    <View style={[styles.storeSwitch, { backgroundColor: live ? t.successSoft : open ? t.warningSoft : t.dangerSoft }]}>
      {live ? <PulseDot color={t.success} size={8} /> : <View style={[styles.dot, { backgroundColor: open ? t.warning : t.danger }]} />}
      {!compact && (
        <Text variant="smallStrong" style={{ color: live ? t.success : open ? t.warning : t.danger }}>
          {label}
        </Text>
      )}
      <Toggle
        value={open}
        onValueChange={() => {
          toggle();
          toast(open ? 'Orders paused — students can still pre-order' : 'Taking orders again', open ? '⏸️' : '☀️');
        }}
        onColor={t.success} offColor={t.danger}
      />
    </View>
  );
}

function BusinessSidebar() {
  const pathname = usePathname();
  const { collapsed, toggle } = useRail('business-sidebar');
  const newOrders = useNewOrderCount();
  const vendor = useBusinessVendor();
  const { open } = useMyStoreSwitches();
  const expanded = !collapsed;
  const width = useSharedValue(expanded ? 256 : 84);
  useEffect(() => {
    width.set(withTiming(expanded ? 256 : 84, { duration: 220 }));
  }, [expanded, width]);
  const animated = useAnimatedStyle(() => ({ width: width.value }));

  return (
    <Animated.View style={[styles.sidebar, animated]}>
      <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 260, height: 260, left: -120, bottom: -120, opacity: 0.3 }]} />
      <Stripes color="rgba(255,255,255,0.03)" />
      <ScrollView contentContainerStyle={[styles.sideScroll, !expanded && { alignItems: 'center' }]} showsVerticalScrollIndicator={false}>
        <View style={[styles.brandRow, !expanded && { flexDirection: 'column', gap: 10 }]}>
          <View style={styles.brand}>
            <LinearGradient colors={brandGlow} style={styles.logo}>
              <Icon name="storefront" size={20} tint="#fff" />
            </LinearGradient>
            {expanded && (
              <View>
                <Text style={{ fontFamily: fonts.display, fontSize: 18, lineHeight: 20, color: '#fff' }}>campus hub</Text>
                <View style={styles.bizPill}>
                  <Text variant="caption" style={{ color: '#0D0C1D', fontSize: 9 }}>
                    for Business
                  </Text>
                </View>
              </View>
            )}
          </View>
          <Tap onPress={toggle} accessibilityLabel={expanded ? 'Collapse sidebar' : 'Expand sidebar'} style={styles.collapse}>
            <Icon name={expanded ? 'chevron-back' : 'chevron-forward'} size={16} tint="rgba(255,255,255,0.8)" />
          </Tap>
        </View>

        <View style={{ gap: 4, alignSelf: 'stretch' }}>
          {BUSINESS_NAV.map((item) => {
            const on = item.href === '/business' ? pathname === '/business' : pathname.startsWith(String(item.href));
            const badge = item.route === 'orders' ? newOrders : 0;
            return (
              <Tap
                key={item.label}
                scaleTo={0.97}
                onPress={() => router.navigate(item.href)}
                accessibilityRole="link"
                accessibilityLabel={item.label}
                style={[styles.navItem, !expanded && styles.navRail]}>
                {on && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg }]} />}
                <Icon name={on ? item.icon[0] : item.icon[1]} size={21} tint={on ? '#fff' : 'rgba(255,255,255,0.65)'} />
                {expanded && (
                  <Text variant="bodyStrong" style={{ flex: 1, color: on ? '#fff' : 'rgba(255,255,255,0.85)' }}>
                    {item.label}
                  </Text>
                )}
                {!!badge && (
                  <View style={[expanded ? styles.count : styles.railCount, { backgroundColor: palette.volt }]}>
                    <Text variant="caption" style={{ color: '#0D0C1D', fontSize: 10, letterSpacing: 0 }}>
                      {badge}
                    </Text>
                  </View>
                )}
              </Tap>
            );
          })}
        </View>
      </ScrollView>

      <View style={[styles.sideFooter, !expanded && { alignItems: 'center' }]}>
        {vendor && (
        <Tap scaleTo={0.98} onPress={() => router.push(`/vendor/${vendor.id}`)} style={[styles.storeCard, !expanded && { padding: 4 }]} accessibilityLabel="View your storefront">
          <Photo id={vendor.cover} requestWidth={44} requestHeight={44} width={40} height={40} radius={12} fallbackEmoji={vendor.emoji} />
          {expanded && (
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="smallStrong" numberOfLines={1} style={{ color: '#fff' }}>
                {vendor.name}
              </Text>
              <Text variant="small" style={{ color: open ? '#32D583' : '#F97066', fontSize: 12 }}>
                {open ? '● Open · view storefront' : '● Closed · view storefront'}
              </Text>
            </View>
          )}
        </Tap>
        )}
        <Tap scaleTo={0.98} onPress={() => router.navigate('/')} style={styles.switchLink} accessibilityLabel="Switch to the student app">
          <Icon name="swap-horizontal" size={16} tint="rgba(255,255,255,0.75)" />
          {expanded && (
            <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.75)' }}>
              Switch to student app
            </Text>
          )}
        </Tap>
        {expanded && <ThemeButton variant="sidebar" style={styles.switchLink} />}
        <Tap scaleTo={0.98} onPress={logOutVendor} style={styles.switchLink} accessibilityLabel="Log out of the vendor portal">
          <Icon name="log-out-outline" size={16} tint="rgba(255,255,255,0.75)" />
          {expanded && (
            <Text variant="smallStrong" style={{ color: 'rgba(255,255,255,0.75)' }}>
              Log out
            </Text>
          )}
        </Tap>
      </View>
    </Animated.View>
  );
}

function BusinessTopBar() {
  const t = useTheme();
  const pathname = usePathname();
  const { busy } = useMyStoreSwitches();
  const toggleBusy = useBusiness((s) => s.toggleBusy);
  const storeName = useBusinessVendor()?.name;
  const freshOrders = useBusiness((s) => s.orders.filter((o) => o.status === 'new').length);
  const [bellOpen, setBellOpen] = useState(false);
  return (
    <View style={[styles.topbar, { borderColor: t.border, backgroundColor: t.background }]}>
      <View style={{ flex: 1 }}>
        <Text variant="caption" color="textMuted">
          {storeName}
        </Text>
        <Text variant="h2">{titleFor(pathname)}</Text>
      </View>
      <Tap
        onPress={() => {
          toggleBusy();
          toast(busy ? 'Busy mode off — normal prep times' : 'Busy mode on — prep times +10 min, fewer new orders', '⏱️');
        }}
        style={[styles.pillBtn, { backgroundColor: busy ? t.warningSoft : t.surface, borderColor: t.border }]}>
        <Icon name="timer-outline" size={17} color={busy ? 'warning' : 'text'} />
        <Text variant="smallStrong" color={busy ? 'warning' : 'text'}>
          {busy ? 'Busy mode on' : 'Busy mode'}
        </Text>
      </Tap>
      <StoreSwitch />
      <ThemeButton style={[styles.iconBtn, { backgroundColor: t.surface, borderColor: t.border }]} />
      <Tap onPress={() => setBellOpen(true)} style={[styles.iconBtn, { backgroundColor: t.surface, borderColor: t.border }]} accessibilityLabel={freshOrders ? `Notifications, ${freshOrders} new orders` : 'Notifications'}>
        <Icon name="notifications-outline" size={19} />
        {freshOrders > 0 && (
          <View style={[styles.bellBadge, { backgroundColor: t.primary }]}>
            <Text variant="caption" style={{ color: '#fff', fontSize: 9, letterSpacing: 0 }}>
              {freshOrders}
            </Text>
          </View>
        )}
      </Tap>
      {bellOpen && <VendorNotificationsSheet onClose={() => setBellOpen(false)} />}
      <Avatar initials={owner.initials} size={40} gradient="ember" />
    </View>
  );
}

function MobileHeader() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  return (
    <View style={[styles.mobileHead, { paddingTop: insets.top + 8, borderColor: t.border, backgroundColor: t.surface }]}>
      <Tap onPress={() => router.navigate('/me')} accessibilityLabel="Switch to the student app" style={[styles.iconBtn, { backgroundColor: t.surfaceAlt, borderColor: 'transparent' }]}>
        <Icon name="swap-horizontal" size={18} />
      </Tap>
      <View style={{ flex: 1 }}>
        <Text variant="caption" color="primary">
          Business
        </Text>
        <Text variant="h3" numberOfLines={1}>
          {titleFor(pathname)}
        </Text>
      </View>
      <StoreSwitch compact />
      <ThemeButton style={[styles.iconBtn, { backgroundColor: t.surfaceAlt, borderColor: 'transparent' }]} />
      <Tap onPress={logOutVendor} accessibilityLabel="Log out of the vendor portal" style={[styles.iconBtn, { backgroundColor: t.surfaceAlt, borderColor: 'transparent' }]}>
        <Icon name="log-out-outline" size={18} />
      </Tap>
    </View>
  );
}

/** Leaves the vendor portal (the student session, if any, stays). */
function logOutVendor() {
  useSession.getState().signOut('vendor');
  router.replace('/welcome');
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row' },
  sidebar: { overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  sideScroll: { padding: 16, gap: 22 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  bizPill: { alignSelf: 'flex-start', backgroundColor: '#F2C230', borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 1, marginTop: 3 },
  collapse: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 46, paddingHorizontal: 14, borderRadius: radius.lg },
  navRail: { justifyContent: 'center', paddingHorizontal: 0, width: 52, alignSelf: 'center' },
  count: { minWidth: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  railCount: { position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  sideFooter: { padding: 16, gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  storeCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.06)' },
  switchLink: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6, paddingVertical: 4 },
  topbar: { height: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 28, borderBottomWidth: StyleSheet.hairlineWidth },
  pillBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  bellBadge: { position: 'absolute', top: -2, right: -2, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  storeSwitch: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingLeft: 12, paddingRight: 6, borderRadius: radius.pill },
  dot: { width: 8, height: 8, borderRadius: 4 },
  mobileHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
});
