import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { THEME_ICON, THEME_LABEL, ThemeMenu } from '@/components/theme-menu';
import { ArtTile } from '@/components/ui/art-tile';
import { Avatar } from '@/components/ui/avatar';
import { GuestLock, guestLockFor } from '@/components/guest/guest-lock';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AmbientGlow, WEB_BLUR } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { campus, placeById, spotById } from '@/data/campus';
import { mySpaces } from '@/data/social';
import { myCourses } from '@/data/staff';
import { useAccount } from '@/hooks/use-account';
import { useLayout } from '@/hooks/use-layout';
import { naira } from '@/lib/format';
import { useCarts } from '@/store/cart';
import { useUnreadChats } from '@/store/chats';
import { useUnreadNotifications } from '@/store/notifications';
import { useActiveOrder, useOrders } from '@/store/orders';
import { useProfile } from '@/store/profile';
import { useGuest, useSession, useStaffMode } from '@/store/session';
import { PLAN_LABEL, useSettings } from '@/store/settings';
import { useStaff } from '@/store/staff';
import { brandGlow, fonts, gradients, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type NavItem = {
  label: string;
  href: Href;
  icon: [IconName, IconName];
  match: (path: string) => boolean;
};

const NAV: NavItem[] = [
  { label: 'Home', href: '/', icon: ['home', 'home-outline'], match: (p) => p === '/' },
  { label: 'Feed', href: '/feed', icon: ['flame', 'flame-outline'], match: (p) => p.startsWith('/feed') },
  {
    label: 'Market',
    href: '/market',
    icon: ['storefront', 'storefront-outline'],
    match: (p) => p.startsWith('/market') || p.startsWith('/vendor') || p.startsWith('/checkout'),
  },
  {
    label: 'Chats',
    href: '/chats',
    icon: ['chatbubbles', 'chatbubbles-outline'],
    match: (p) => p.startsWith('/chat') || p.startsWith('/community') || p.startsWith('/hub'),
  },
  { label: 'Library', href: '/library', icon: ['library', 'library-outline'], match: (p) => p.startsWith('/library') },
  {
    label: 'Events',
    href: '/events',
    icon: ['calendar', 'calendar-outline'],
    match: (p) => p.startsWith('/event') || p.startsWith('/ticket') || p.startsWith('/dues'),
  },
  { label: 'Orders', href: '/orders', icon: ['receipt', 'receipt-outline'], match: (p) => p.startsWith('/order') },
  { label: 'Profile', href: '/me', icon: ['person-circle', 'person-circle-outline'], match: (p) => p.startsWith('/me') },
];

/** Lecturers and staff (staff portal): their home, and the shared Market, orders and events. */
const STAFF_NAV: NavItem[] = [
  { label: 'Staff home', href: '/staff', icon: ['briefcase', 'briefcase-outline'], match: (p) => p.startsWith('/staff') },
  NAV[2],
  NAV[6],
  NAV[5],
];

/** The Campus Guide: open to everyone. */
const GUIDE_NAV: NavItem = { label: 'Campus guide', href: '/guide', icon: ['compass', 'compass-outline'], match: (p) => p.startsWith('/guide') };

/** Guests (no account): what's open to everyone, then the student spaces that joining opens. */
const GUEST_NAV: NavItem[] = [NAV[0], NAV[2], NAV[5], GUIDE_NAV];
const GUEST_LOCKED_NAV: NavItem[] = [NAV[1], NAV[3], NAV[4]];

/** Routes that render without the student sidebar and top bar. */
const FULL_SCREEN = ['/business', '/onboarding', '/welcome', '/join', '/login', '/runner', '/privacy', '/terms', '/ops', '/guide'];

const EXPANDED_W = 264;
const RAIL_W = 84;


/**
 * Desktop website frame: persistent sidebar + top bar around every page.
 * On phones it renders only its children, so the mobile app is untouched.
 * The children keep the same position in the tree either way, so resizing never resets navigation.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { isDesktop } = useLayout();
  // The vendor area brings its own shell; sign-up and the public website are full screen.
  const pathname = usePathname();
  const studentShell = isDesktop && !FULL_SCREEN.some((p) => pathname.startsWith(p));
  // Guests meet a friendly lock over student-only screens (chats, feed, library, checkout…).
  const guest = useGuest();
  const lock = guest ? guestLockFor(pathname) : undefined;
  return (
    <View style={[styles.fill, studentShell && styles.row, { backgroundColor: t.background }]}>
      {studentShell && <AmbientGlow />}
      {studentShell && <Sidebar />}
      <View style={styles.fill}>
        {studentShell && <TopBar />}
        <View style={styles.fill}>
          {children}
          {lock && <GuestLock lock={lock} />}
        </View>
      </View>
    </View>
  );
}

function Sidebar() {
  const t = useTheme();
  const { sidebarExpanded: expanded } = useLayout();
  const pathname = usePathname();
  const active = useActiveOrder();
  const plan = useSettings((s) => s.plan);
  const saved = useOrders((s) => s.orders.reduce((n, o) => n + o.quote.savings, 0));
  const account = useAccount();
  const staff = account.role === 'staff';
  const studentToo = useSession((s) => s.student);
  const shopAs = useSession((s) => s.shopAs);
  const guest = useGuest();
  const nav = guest ? GUEST_NAV : staff ? STAFF_NAV : NAV;
  const unreadChats = useUnreadChats();
  const setSidebar = useSettings((s) => s.setSidebar);

  // Slide between the full sidebar and the icon rail instead of snapping.
  const width = useSharedValue(expanded ? EXPANDED_W : RAIL_W);
  useEffect(() => {
    width.set(withTiming(expanded ? EXPANDED_W : RAIL_W, { duration: 220 }));
  }, [expanded, width]);
  const animatedWidth = useAnimatedStyle(() => ({ width: width.value }));

  const toggle = (
    <Tap
      onPress={() => setSidebar(expanded ? 'collapsed' : 'expanded')}
      accessibilityLabel={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
      style={[styles.collapseBtn, { backgroundColor: t.surfaceAlt }]}>
      <Icon name={expanded ? 'chevron-back' : 'chevron-forward'} size={16} color="textMuted" />
    </Tap>
  );

  return (
    <Animated.View style={[styles.sidebar, animatedWidth, WEB_BLUR, { backgroundColor: t.glass, borderColor: t.glassBorder }]}>
      <ScrollView contentContainerStyle={[styles.sideScroll, !expanded && { alignItems: 'center' }]} showsVerticalScrollIndicator={false}>
        <View style={[styles.brandRow, !expanded && { flexDirection: 'column', gap: 10 }]}>
          <Tap onPress={() => router.navigate(account.home)} scaleTo={0.98} style={styles.brand} accessibilityLabel="Campus Hub home">
            <LinearGradient colors={[...gradients.ember]} style={styles.logo}>
              <Icon name="planet" size={22} tint="#fff" />
            </LinearGradient>
            {expanded && (
              <View>
                <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 22, color: t.text }}>campus hub</Text>
                <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                  {campus.name}
                </Text>
              </View>
            )}
          </Tap>
          {toggle}
        </View>

        <View style={{ gap: 4, alignSelf: 'stretch' }}>
          {nav.map((item) => {
            const on = item.match(pathname);
            const live = item.label === 'Orders' && !!active;
            const badge = item.label === 'Chats' ? unreadChats : 0;
            return (
              <Tap
                key={item.label}
                scaleTo={0.97}
                onPress={() => router.navigate(item.href)}
                accessibilityRole="link"
                accessibilityLabel={item.label}
                aria-selected={on}
                style={[styles.navItem, !expanded && styles.navItemRail, on && [styles.navOn, { shadowColor: t.primary }]]}>
                {on && <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg }]} />}
                <Icon name={on ? item.icon[0] : item.icon[1]} size={21} tint={on ? '#fff' : t.textMuted} />
                {expanded && (
                  <Text variant="bodyStrong" style={{ flex: 1, color: on ? '#fff' : t.text }}>
                    {item.label}
                  </Text>
                )}
                {live && (expanded ? <Badge label="Live" tone="accent" /> : <View style={styles.railDot}><PulseDot color={t.success} size={8} /></View>)}
                {!!badge && (
                  <View style={[expanded ? styles.count : styles.railCount, { backgroundColor: t.primary }]}>
                    <Text variant="caption" style={{ color: t.onPrimary, fontSize: 10, letterSpacing: 0 }}>
                      {badge}
                    </Text>
                  </View>
                )}
              </Tap>
            );
          })}
        </View>

        {guest && (
          <View style={{ gap: 4, alignSelf: 'stretch' }}>
            {expanded && (
              <Text variant="caption" color="textFaint" style={{ paddingHorizontal: 12, marginBottom: 2 }}>
                For verified students
              </Text>
            )}
            {GUEST_LOCKED_NAV.map((item) => (
              <Tap
                key={item.label}
                scaleTo={0.97}
                onPress={() => router.navigate(item.href)}
                accessibilityRole="link"
                accessibilityLabel={`${item.label}, for verified students`}
                style={[styles.navItem, !expanded && styles.navItemRail]}>
                <Icon name={item.icon[1]} size={21} tint={t.textFaint} />
                {expanded && (
                  <Text variant="bodyStrong" style={{ flex: 1, color: t.textMuted }}>
                    {item.label}
                  </Text>
                )}
                {expanded && <Icon name="lock-closed" size={14} color="textFaint" />}
              </Tap>
            ))}
          </View>
        )}

        {expanded && staff && (
          <View style={{ gap: 6, alignSelf: 'stretch' }}>
            <Text variant="caption" color="textFaint" style={{ paddingHorizontal: 12, marginBottom: 2 }}>
              Your courses
            </Text>
            {myCourses.map((c) => (
              <Tap key={c.code} scaleTo={0.98} onPress={() => router.navigate('/staff')} style={styles.space}>
                <ArtTile emoji="📘" gradient="dusk" size={30} radius={9} />
                <Text variant="smallStrong" style={{ flex: 1 }} numberOfLines={1}>
                  {c.code} · {c.title}
                </Text>
                <Text variant="small" color="textMuted">
                  {c.students}
                </Text>
              </Tap>
            ))}
          </View>
        )}
        {expanded && !staff && !guest && (
          <View style={{ gap: 6, alignSelf: 'stretch' }}>
            <Text variant="caption" color="textFaint" style={{ paddingHorizontal: 12, marginBottom: 2 }}>
              Your spaces
            </Text>
            {mySpaces.map((s) => (
              <Tap key={s.id} scaleTo={0.98} onPress={() => router.navigate({ pathname: '/chats', params: { community: s.communityId } })} style={styles.space}>
                <ArtTile emoji={s.emoji} gradient={s.gradient} size={30} radius={9} />
                <Text variant="smallStrong" style={{ flex: 1 }} numberOfLines={1}>
                  {s.name}
                </Text>
                {s.unread > 0 && (
                  <Text variant="smallStrong" color="textMuted">
                    {s.unread}
                  </Text>
                )}
              </Tap>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={[styles.sideFooter, { borderColor: t.border }, !expanded && { alignItems: 'center' }]}>
        {expanded &&
          (guest ? (
            <GuestSideCard />
          ) : staff ? (
            <View style={[styles.planCard, { backgroundColor: t.surfaceAlt }]}>
              <View style={styles.inline}>
                <Icon name="shield-checkmark" size={16} color="trust" />
                <Text variant="smallStrong">Verified staff</Text>
              </View>
              <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                Standard fees · deliveries to your office
              </Text>
              {studentToo && (
                <Tap
                  onPress={() => {
                    shopAs('student');
                    router.navigate('/');
                  }}
                  accessibilityRole="button">
                  <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
                    Switch to your student account →
                  </Text>
                </Tap>
              )}
            </View>
          ) : plan === 'free' ? (
            <Tap scaleTo={0.98} hoverLift onPress={() => router.navigate('/plans')} style={[styles.planCard, { backgroundColor: t.inverse }]}>
              <View style={styles.inline}>
                <Icon name="flash" size={16} tint={t.accent} />
                <Text variant="smallStrong" style={{ color: t.onInverse }}>
                  Go Hub Plus
                </Text>
              </View>
              <Text variant="small" style={{ color: t.onInverse, opacity: 0.7, fontSize: 12 }}>
                No service fees from ₦3k and ₦100 off every delivery. ₦800/month.
              </Text>
            </Tap>
          ) : (
            <View style={[styles.planCard, { backgroundColor: t.successSoft }]}>
              <Text variant="smallStrong">You’re on {PLAN_LABEL[plan]} {plan === 'max' ? '👑' : '⚡'}</Text>
              <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                Saved {naira(saved)} so far
              </Text>
            </View>
          ))}
        <View style={[styles.inline, { gap: 10 }, !expanded && { flexDirection: 'column' }]}>
          <Tap onPress={() => router.navigate(staff ? '/staff' : '/me')} scaleTo={0.98} style={[styles.inline, { flex: expanded ? 1 : undefined }]} accessibilityLabel={guest ? 'Join Campus Hub' : 'Your profile'}>
            <Avatar photo={guest ? undefined : account.photo} initials={guest ? 'G' : account.initials} size={36} />
            {expanded && (
              <View style={{ flex: 1 }}>
                <Text variant="smallStrong" numberOfLines={1}>
                  {guest ? 'Guest' : account.name}
                </Text>
                <Text variant="small" color="textMuted" style={{ fontSize: 12 }} numberOfLines={1}>
                  {guest ? 'Not signed in' : account.line}
                </Text>
              </View>
            )}
          </Tap>
          <ThemeMenu
            trigger={(open, pref) => (
              <Tap onPress={open} accessibilityLabel={`Appearance: ${THEME_LABEL[pref]}`} style={[styles.iconBtn, { backgroundColor: t.surfaceAlt }]}>
                <Icon name={THEME_ICON[pref]} size={18} />
              </Tap>
            )}
          />
        </View>
      </View>
    </Animated.View>
  );
}

function TopBar() {
  const t = useTheme();
  const { width } = useLayout();
  const cart = useCarts();
  const dataSaver = useSettings((s) => s.dataSaver);
  const toggleDataSaver = useSettings((s) => s.toggleDataSaver);
  const unread = useUnreadNotifications();
  const pathname = usePathname();
  const [query, setQuery] = useState('');
  const hostel = placeById(useProfile((s) => s.hostelPlaceId));
  const room = useProfile((s) => s.room);
  // Staff see their office instead of a hostel room.
  const staff = useStaffMode();
  const office = spotById(useStaff((s) => s.officeSpotId));
  // Guests have no hostel, alerts or search (those cover students' chats, people and posts).
  const guest = useGuest();

  const submit = () => {
    const q = query.trim();
    router.navigate({ pathname: '/search', params: q ? { q } : {} });
    setQuery('');
  };

  return (
    <View style={[styles.topbar, WEB_BLUR, { borderColor: t.glassBorder, backgroundColor: t.glass }]}>
      {/* The search page has its own big box; two would compete. Guests get none: search covers students' chats, people and posts. */}
      {!guest && (
        <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.glassBorder }, pathname === '/search' && { opacity: 0, pointerEvents: 'none' }]}>
          <Icon name="search" size={18} color="textMuted" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={submit}
            placeholder="Search food, people, events, past questions…"
            placeholderTextColor={t.textFaint}
            returnKeyType="search"
            style={[styles.searchInput, { color: t.text }]}
          />
          <View style={[styles.kbd, { borderColor: t.border }]}>
            <Text variant="caption" color="textFaint" style={{ fontSize: 10 }}>
              Enter
            </Text>
          </View>
        </View>
      )}

      {width >= 1180 && !guest && (
        <View style={[styles.location, { backgroundColor: t.surface, borderColor: t.glassBorder }]}>
          <Icon name="location" size={14} color="primary" />
          <Text variant="smallStrong">{staff ? office?.label : hostel.name}</Text>
          <Text variant="small" color="textMuted">
            · {staff ? office?.detail : room}
          </Text>
        </View>
      )}

      <Tap
        onPress={() => {
          toggleDataSaver();
          toast(dataSaver ? 'Data Saver off' : 'Data Saver on — lighter images, no autoplay', '🍃');
        }}
        accessibilityLabel="Toggle Data Saver"
        style={[styles.pillBtn, { marginLeft: 'auto', backgroundColor: dataSaver ? t.successSoft : t.surface, borderColor: t.glassBorder }]}>
        <Icon name={dataSaver ? 'leaf' : 'leaf-outline'} size={17} color={dataSaver ? 'success' : 'text'} />
        <Text variant="smallStrong" color={dataSaver ? 'success' : 'text'}>
          {dataSaver ? 'Data Saver on' : 'Data Saver'}
        </Text>
      </Tap>
      <Tap
        onPress={() => router.navigate(guest ? '/login' : '/notifications')}
        accessibilityLabel={guest ? 'Log in' : unread ? `Notifications, ${unread} unread` : 'Notifications'}
        style={[styles.iconBtn, styles.bordered, guest && styles.hidden, { backgroundColor: pathname === '/notifications' ? t.primarySoft : t.surface, borderColor: t.border }]}>
        <Icon name={pathname === '/notifications' ? 'notifications' : 'notifications-outline'} size={19} color={pathname === '/notifications' ? 'primary' : 'text'} />
        {unread > 0 && (
          <View style={[styles.bellCount, { backgroundColor: t.primary, borderColor: t.background }]}>
            <Text style={{ fontFamily: fonts.extrabold, fontSize: 10, color: '#fff' }}>{unread > 9 ? '9+' : unread}</Text>
          </View>
        )}
      </Tap>
      <Tap
        haptic
        onPress={() => router.navigate('/checkout')}
        accessibilityLabel="Open cart"
        style={[styles.pillBtn, { backgroundColor: cart.count ? t.primary : t.surface, borderColor: cart.count ? t.primary : t.border }]}>
        <Icon name="bag-handle" size={17} tint={cart.count ? t.onPrimary : t.text} />
        <Text variant="smallStrong" style={{ color: cart.count ? t.onPrimary : t.text }}>
          {cart.list.length > 1 ? `${cart.count} · ${cart.list.length} stores` : cart.list.length ? `${cart.count} · ${naira(cart.list[0].subtotal)}` : 'Cart'}
        </Text>
      </Tap>
    </View>
  );
}

/** The sidebar card for guests: why some spaces are locked, and the way in. */
function GuestSideCard() {
  const t = useTheme();
  return (
    <View style={[styles.planCard, { backgroundColor: t.trustSoft }]}>
      <View style={styles.inline}>
        <Icon name="shield-checkmark" size={16} color="trust" />
        <Text variant="smallStrong">Exploring as a guest</Text>
      </View>
      <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
        Join as a verified student to open chats, the feed and the library.
      </Text>
      <Button title="Join" size="sm" variant="brand" full onPress={() => router.navigate('/onboarding')} />
      <Tap onPress={() => router.navigate('/login')} style={{ alignSelf: 'center' }}>
        <Text variant="smallStrong" color="primary" style={{ fontSize: 12 }}>
          I have an account — log in
        </Text>
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  row: { flexDirection: 'row' },
  sidebar: { borderRightWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  collapseBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  sideScroll: { padding: 16, gap: 22 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, paddingTop: 6 },
  logo: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 46,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
  },
  navOn: { shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  navItemRail: { justifyContent: 'center', paddingHorizontal: 0, width: 52, alignSelf: 'center' },
  count: { minWidth: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  railCount: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  railDot: { position: 'absolute', top: 8, right: 8 },
  space: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md },
  sideFooter: { padding: 16, gap: 14, borderTopWidth: StyleSheet.hairlineWidth },
  planCard: { padding: 14, borderRadius: radius.lg, gap: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  bordered: { borderWidth: StyleSheet.hairlineWidth },
  topbar: {
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 28,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  search: {
    flex: 1,
    maxWidth: 560,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 46,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15, outlineWidth: 0 },
  kbd: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  location: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  bellCount: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, borderWidth: 2, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
});
