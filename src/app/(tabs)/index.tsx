import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import { useEffect } from 'react';
import { Platform, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInDown, FadeInRight } from 'react-native-reanimated';

import { LatestNotice } from '@/components/announcements/latest-notice';
import { ActiveOrderBanner } from '@/components/active-order-banner';
import { CampusBanner } from '@/components/campus-banner';
import { GuestHome } from '@/components/guest/guest-home';
import { ProfileButton } from '@/components/profile-button';
import { EventCard, EventRow } from '@/components/events/event-card';
import { ArtTile } from '@/components/ui/art-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { CircleButton, Screen, SectionHeader } from '@/components/ui/layout';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { BookCover } from '@/components/library/book-cover';
import { BookTile } from '@/components/library/book-tile';
import { VendorCard } from '@/components/vendor-card';
import { VendorTile } from '@/components/vendor-tile';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import { RailToggle, useRail } from '@/components/web/side-rail';
import { campus, placeById } from '@/data/campus';
import { docs } from '@/data/library';
import { photos } from '@/data/photos';
import { mySpaces } from '@/data/social';
import { me } from '@/data/user';
import { categories, type Vendor } from '@/data/vendors';
import { useVendors } from '@/hooks/use-catalogue';
import { useUpcomingEvents } from '@/hooks/use-events';
import { useFeature } from '@/hooks/use-feature';
import { useLayout } from '@/hooks/use-layout';
import { isLive } from '@/lib/backend/config';
import { useTrendingTags } from '@/lib/feed';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { zonedDate } from '@/lib/clock';
import { compact, greeting, naira } from '@/lib/format';
import { useCart } from '@/store/cart';
import { useUnreadNotifications } from '@/store/notifications';
import { useGuest, useSession } from '@/store/session';
import { isActive, useActiveOrder, useOrders } from '@/store/orders';
import { useProfile } from '@/store/profile';
import { useSettings } from '@/store/settings';
import { brandGlow, fonts, gradients, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Big photo cards that pull students from Home into the feed. */
const TRENDING_CARDS = [
  { tag: '#CultureNight', photo: photos.dance, posts: 760 },
  { tag: '#CampusMoments', photo: photos.sunset, posts: 980 },
  { tag: '#RSUHackathon', photo: photos.hackathon, posts: 1200 },
  { tag: '#ScienceVsEngineering', photo: photos.football, posts: 2140 },
];

export default function HomeScreen() {
  const { isDesktop } = useLayout();
  const signedIn = useSession((s) => s.student);
  const shopAs = useSession((s) => s.shopAs);
  const guest = useGuest();
  // The student home means the shared app (Market, checkout, orders) is your student account again.
  useEffect(() => {
    if (signedIn) shopAs('student');
  }, [signedIn, shopAs]);
  // Visitors exploring without an account get their own home.
  if (guest) return <GuestHome />;
  // On the web, the site opens on the landing page until a student logs in.
  if (Platform.OS === 'web' && !signedIn) return <Redirect href="/welcome" />;
  // Live phones start at sign-up / log-in until a real sign-in is restored (mock phones start signed in).
  if (isLive && !signedIn) return <Redirect href="/onboarding" />;
  return isDesktop ? <HomeDesktop /> : <HomeMobile />;
}

function HomeMobile() {
  const t = useTheme();
  const vendors = useVendors();
  const active = useActiveOrder();
  const unreadNotifs = useUnreadNotifications();
  const dataSaver = useSettings((s) => s.dataSaver);
  const toggleDataSaver = useSettings((s) => s.toggleDataSaver);
  // Switched per campus in CaChi HQ (Feature flags): the Market's sections and the Data Saver switch.
  const market = useFeature('market');
  const saverOffered = useFeature('dataSaver');
  // Live: the campus's trending hashtags (no photos of their own yet); mock: the sample cards.
  const tags = useTrendingTags();
  const trendCards: { tag: string; posts: number; photo?: string }[] = isLive ? tags.slice(0, 4) : TRENDING_CARDS;
  const { bottomSpace } = useLayout();
  const firstName = useProfile((s) => s.firstName);
  const hostel = placeById(useProfile((s) => s.hostelPlaceId));
  const statusOf = useOpenNow();
  const popular = vendors
    .filter((v) => !v.sponsored)
    .sort((a, b) => Number(statusOf(b).open) - Number(statusOf(a).open))
    .slice(0, 4);
  const deals = vendors.filter((v) => v.promo);

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace, gap: 26 }} showsVerticalScrollIndicator={false}>
        <CampusBanner style={{ marginHorizontal: 16, marginTop: 8 }} />
        <Animated.View entering={FadeInDown.duration(450)} style={[styles.top, { zIndex: 10 }]}>
          <ProfileButton size={46} hint />
          <View style={{ flex: 1 }}>
            <Text variant="small" color="textMuted">
              {greeting()},
            </Text>
            <Text variant="h3">{firstName} 👋</Text>
          </View>
          {saverOffered && (
            <CircleButton
              icon={dataSaver ? 'leaf' : 'leaf-outline'}
              label="Toggle Data Saver"
              onPress={() => {
                toggleDataSaver();
                toast(dataSaver ? 'Data Saver off' : 'Data Saver on — lighter images, no autoplay', '🍃');
              }}
            />
          )}
          <CircleButton icon="notifications-outline" label="Notifications" dot={unreadNotifs > 0} onPress={() => router.push('/notifications')} />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(60).duration(450)} style={{ paddingHorizontal: 20, gap: 10 }}>
          <View style={styles.locationRow}>
            <Icon name="location" size={14} color="primary" />
            <Text variant="smallStrong">{hostel.name}</Text>
            <Text variant="small" color="textMuted">
              · {campus.name}
            </Text>
          </View>
          <Tap
            scaleTo={0.98}
            onPress={() => router.push('/search')}
            accessibilityRole="search"
            style={[styles.search, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Icon name="search" size={19} color="textMuted" />
            <Text color="textFaint">Search food, people, past questions…</Text>
          </Tap>
        </Animated.View>

        {active && (
          <View style={{ paddingHorizontal: 20 }}>
            <ActiveOrderBanner order={active} />
          </View>
        )}

        <LatestNotice style={{ paddingHorizontal: 20 }} />

        <Animated.View entering={FadeInDown.delay(120).duration(500)} style={{ paddingHorizontal: 20 }}>
          <SmartPreorderCard />
        </Animated.View>

        {trendCards.length > 0 && (
          <View style={{ gap: 14 }}>
            <SectionHeader title="Trending on campus 🔥" action="Open feed" onAction={() => router.navigate('/feed')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={232} decelerationRate="fast" contentContainerStyle={styles.hList}>
              {trendCards.map((c, i) => (
                <Animated.View key={c.tag} entering={FadeInRight.delay(160 + i * 60).duration(220)}>
                  <TrendingPhotoCard {...c} />
                </Animated.View>
              ))}
            </ScrollView>
          </View>
        )}

        <EventsStrip />

        {market && (
          <View style={{ gap: 14 }}>
            <SectionHeader title="What do you need?" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hList}>
              {categories.map((c, i) => (
                <Animated.View key={c.id} entering={FadeInRight.delay(150 + i * 50).duration(220)}>
                  <Tap
                    onPress={() => router.navigate({ pathname: '/market', params: { category: c.id } })}
                    style={styles.category}
                    accessibilityRole="button"
                    accessibilityLabel={c.label}>
                    <ArtTile emoji={c.emoji} gradient={c.gradient} size={64} radius={20} />
                    <Text variant="smallStrong">{c.label}</Text>
                  </Tap>
                </Animated.View>
              ))}
            </ScrollView>
          </View>
        )}

        <View style={{ paddingHorizontal: 20 }}>
          <GuideCard />
        </View>

        <View style={{ gap: 14 }}>
          <SectionHeader title="Study corner 📚" action="E-Library" onAction={() => router.push('/library')} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hList}>
            {docs.slice(0, 6).map((d) => (
              <BookTile key={d.id} doc={d} width={116} />
            ))}
          </ScrollView>
        </View>

        {market && (
          <>
            <View style={{ gap: 14 }}>
              <SectionHeader title="Deals on campus" action="See all" onAction={() => router.navigate('/market')} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={292} decelerationRate="fast" contentContainerStyle={styles.hList}>
                {deals.map((v) => (
                  <DealCard key={v.id} vendor={v} style={{ width: 280 }} />
                ))}
              </ScrollView>
            </View>

            <View style={{ gap: 14 }}>
              <SectionHeader title={`Popular near ${hostel.name}`} action="See all" onAction={() => router.navigate('/market')} />
              <View style={{ paddingHorizontal: 20, gap: 12 }}>
                {popular.map((v, i) => (
                  <Animated.View key={v.id} entering={FadeInDown.delay(200 + i * 70).duration(220)}>
                    <VendorCard vendor={v} />
                  </Animated.View>
                ))}
              </View>
            </View>
          </>
        )}

        <View style={{ paddingHorizontal: 20 }}>
          <DataMeter />
        </View>
      </ScrollView>
    </Screen>
  );
}

function HomeDesktop() {
  const t = useTheme();
  const vendors = useVendors();
  const { isWide } = useLayout();
  const rail = useRail('home');
  const active = useActiveOrder();
  const firstName = useProfile((s) => s.firstName);
  const hostel = placeById(useProfile((s) => s.hostelPlaceId));
  const statusOf = useOpenNow();
  const popular = vendors
    .filter((v) => !v.sponsored)
    .sort((a, b) => Number(statusOf(b).open) - Number(statusOf(a).open))
    .slice(0, 8);
  const deals = vendors.filter((v) => v.promo);
  const now = zonedDate();
  const market = useFeature('market');

  const main = (
    <View style={{ flex: 1, gap: 36, minWidth: 0 }}>
      <CampusBanner />
      {active && <ActiveOrderBanner order={active} />}

      {/* Bento: one loud hero, one social magnet, then three quick tiles */}
      <View style={styles.bentoRow}>
        <Animated.View entering={FadeInDown.duration(450)} style={{ flex: 1.55 }}>
          <SmartPreorderCard tall />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(80).duration(450)} style={{ flex: 1 }}>
          <TrendingNowCard />
        </Animated.View>
      </View>
      <View style={styles.bentoRow}>
        <Animated.View entering={FadeInDown.delay(120).duration(450)} style={{ flex: 1.2 }}>
          <ReorderCard />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(160).duration(450)} style={{ flex: 1 }}>
          <LivePollTile />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(200).duration(450)} style={{ flex: 0.9 }}>
          <DataMeter tall />
        </Animated.View>
      </View>

      {market && (
        <>
          <View style={{ gap: 16 }}>
            <DesktopSection title="What do you need?" />
            <Grid minItemWidth={118} gap={14} maxColumns={8}>
              {categories.map((c) => (
                <CategoryTile key={c.id} id={c.id} label={c.label} emoji={c.emoji} gradient={c.gradient} />
              ))}
            </Grid>
          </View>

          <View style={{ gap: 16 }}>
            <DesktopSection title="Deals on campus" action="See all" onAction={() => router.navigate('/market')} />
            <Grid minItemWidth={280} maxColumns={3}>
              {deals.map((v) => (
                <DealCard key={v.id} vendor={v} />
              ))}
            </Grid>
          </View>

          <View style={{ gap: 16 }}>
            <DesktopSection title={`Popular near ${hostel.name}`} action="See all" onAction={() => router.navigate('/market')} />
            <Grid minItemWidth={240} maxColumns={4}>
              {popular.map((v) => (
                <VendorTile key={v.id} vendor={v} />
              ))}
            </Grid>
          </View>
        </>
      )}
    </View>
  );

  const railCards = [<LatestNotice key="notice" />, <SpacesCard key="spaces" />, <LibraryCard key="library" />, <EventsCard key="events" />, <GuideCard key="guide" />];

  return (
    <Page>
      <PageHeader
        eyebrow={`${DAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}`}
        title={`${greeting()}, ${firstName} 👋`}
        subtitle={`Here’s what’s happening at ${campus.name} today.`}
      />
      {isWide ? (
        <View style={{ flexDirection: 'row', gap: 28, alignItems: 'flex-start' }}>
          {main}
          {rail.collapsed ? (
            <Tap onPress={rail.toggle} accessibilityLabel="Show side panel" style={[styles.railStub, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Icon name="chevron-back" size={16} color="textMuted" />
              <Icon name="people-outline" size={20} color="primary" />
              <Icon name="library-outline" size={20} color="primary" />
              <Icon name="calendar-outline" size={20} color="primary" />
            </Tap>
          ) : (
            <View style={{ width: 340, gap: 16 }}>
              <View style={styles.between}>
                <Text variant="caption" color="textMuted">
                  For you
                </Text>
                <RailToggle id="home" label="side panel" />
              </View>
              {railCards}
            </View>
          )}
        </View>
      ) : (
        <>
          {main}
          <Grid minItemWidth={320} maxColumns={2}>
            {railCards}
          </Grid>
        </>
      )}
    </Page>
  );
}

function DesktopSection({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.desktopSection}>
      <Text variant="h2">{title}</Text>
      {action && (
        <Tap onPress={onAction} hitSlop={8}>
          <Text variant="smallStrong" color="primary">
            {action} →
          </Text>
        </Tap>
      )}
    </View>
  );
}

/** Ink-and-ember hero with a real dish — the "whoa" card on Home. Still on purpose: constant motion makes people dizzy. */
function SmartPreorderCard({ tall }: { tall?: boolean }) {
  const dish = tall ? 136 : 96;

  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, tall && { minHeight: 272, padding: 28 }]}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 340, height: 340, right: -110, top: -140, opacity: 0.5 }]} />
      <View style={[styles.glow, { backgroundColor: palette.raspberry, width: 200, height: 200, right: 140, bottom: -120, opacity: 0.35 }]} />
      <Stripes color="rgba(255,255,255,0.045)" />
      <View style={{ flex: 1, gap: 10, paddingRight: dish * 0.75 }}>
        <Badge label="Smart pre-order" tone="accent" icon="time" />
        <Text style={{ fontFamily: fonts.display, fontSize: tall ? 30 : 23, lineHeight: tall ? 34 : 27, color: '#fff' }}>
          {me.nextClass.code} ends at {me.nextClass.endsAt}
        </Text>
        <Text variant={tall ? 'body' : 'small'} style={{ color: 'rgba(255,255,255,0.78)' }}>
          Pre-order lunch now — it’ll be hot and ready at {me.nextClass.readyAt}, right as you walk out.
        </Text>
        <Button
          title="Pre-order lunch"
          variant="accent"
          size={tall ? 'md' : 'sm'}
          iconRight="arrow-forward"
          onPress={() => router.push({ pathname: '/vendor/[id]', params: { id: 'iya-basira', preorder: '1' } })}
          style={{ marginTop: 6 }}
        />
      </View>
      <View style={[styles.dish, { width: dish, height: dish, right: tall ? -14 : -12, top: tall ? 40 : 38 }]}>
        <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: dish / 2 }]} />
        <Photo id={photos.jollof} requestWidth={dish} requestHeight={dish} width={dish - 8} height={dish - 8} radius={(dish - 8) / 2} fallbackEmoji="🍛" />
      </View>
      <View style={[styles.timePill, { backgroundColor: 'rgba(255,255,255,0.14)' }]}>
        <Icon name="school-outline" size={12} tint="#fff" />
        <Text variant="caption" style={{ color: '#fff', fontSize: 10 }}>
          {me.nextClass.venue.split(',')[0]}
        </Text>
      </View>
    </LinearGradient>
  );
}

function TrendingNowCard() {
  const tags = useTrendingTags();
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.navigate('/feed')} style={styles.trendNow} accessibilityRole="link" accessibilityLabel="Open the campus feed">
      <Photo id={photos.dance} requestWidth={420} requestHeight={280} style={StyleSheet.absoluteFill} fallbackGradient="dusk" />
      <LinearGradient colors={['rgba(13,12,29,0.25)', 'rgba(224,36,94,0.55)', 'rgba(13,12,29,0.94)']} style={StyleSheet.absoluteFill} />
      <Stripes color="rgba(255,255,255,0.05)" />
      <Badge label="Trending now" tone="accent" icon="flame" />
      <View style={{ gap: 10 }}>
        {tags.slice(0, 3).map((tr, i) => (
          <View key={tr.tag} style={styles.trendLine}>
            <Text style={{ fontFamily: fonts.display, fontSize: 26, color: i === 0 ? palette.volt : 'rgba(255,255,255,0.55)', width: 24 }}>{i + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text variant="title" style={{ color: '#fff' }} numberOfLines={1}>
                {tr.tag}
              </Text>
              <Text variant="small" style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
                {compact(tr.posts)} posts · {tr.context}
              </Text>
            </View>
          </View>
        ))}
        <Text variant="smallStrong" style={{ color: '#fff' }}>
          Open the feed →
        </Text>
      </View>
    </Tap>
  );
}

function TrendingPhotoCard({ tag, photo, posts }: { tag: string; photo?: string; posts: number }) {
  return (
    <Tap scaleTo={0.97} onPress={() => router.navigate('/feed')} style={styles.trendCard} accessibilityLabel={`${tag} on the feed`}>
      <Photo id={photo ?? ''} requestWidth={220} requestHeight={140} style={StyleSheet.absoluteFill} fallbackGradient="dusk" />
      <LinearGradient colors={['transparent', 'rgba(13,12,29,0.85)']} style={StyleSheet.absoluteFill} />
      <View style={{ position: 'absolute', left: 12, right: 12, bottom: 10 }}>
        <Text variant="title" style={{ color: '#fff' }} numberOfLines={1}>
          {tag}
        </Text>
        <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>
          🔥 {compact(posts)} posts
        </Text>
      </View>
    </Tap>
  );
}

function LivePollTile() {
  const t = useTheme();
  const science = 58;
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.navigate('/feed')} style={[styles.tile, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Badge label="Live poll" tone="primary" icon="stats-chart" />
      <Text variant="h3">Inter-faculty final ⚽</Text>
      <View style={{ gap: 8 }}>
        <View style={[styles.pollTrack, { backgroundColor: t.surfaceAlt }]}>
          <LinearGradient colors={brandGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.pollFill, { width: `${science}%` }]} />
          <Text variant="smallStrong" style={styles.pollLabel}>
            Science · {science}%
          </Text>
        </View>
        <View style={[styles.pollTrack, { backgroundColor: t.surfaceAlt }]}>
          <View style={[styles.pollFill, { width: `${100 - science}%`, backgroundColor: t.primarySoft }]} />
          <Text variant="smallStrong" style={[styles.pollLabel, { color: t.text }]}>
            Engineering · {100 - science}%
          </Text>
        </View>
      </View>
      <Text variant="small" color="textMuted">
        2,140 votes · vote in the feed
      </Text>
    </Tap>
  );
}

/** "Order again" from the student's most recent completed order. */
function ReorderCard() {
  const t = useTheme();
  const vendors = useVendors();
  const last = useOrders((s) => s.orders.find((o) => !isActive(o)));
  const add = useCart((s) => s.add);
  const vendor = last ? vendors.find((v) => v.id === last.vendorId) : undefined;
  if (!last || !vendor) return null;

  const reorder = () => {
    useCart.getState().clear(vendor.id);
    for (const line of last.lines) for (let i = 0; i < line.qty; i++) add(vendor.id, line.itemId);
    toast(`Added your usual from ${vendor.name}`, '🔁');
    router.push('/checkout');
  };

  return (
    <View style={[styles.tile, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.inline}>
        <Photo id={vendor.cover} requestWidth={56} requestHeight={56} width={52} height={52} radius={16} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
        <View style={{ flex: 1 }}>
          <Text variant="caption" color="textMuted">
            Order again
          </Text>
          <Text variant="h3" numberOfLines={1}>
            {vendor.name}
          </Text>
        </View>
      </View>
      <View style={{ gap: 6, flex: 1 }}>
        {last.lines.map((l) => (
          <View key={l.itemId} style={styles.between}>
            <Text variant="small">
              {l.qty}× {l.emoji} {l.name}
            </Text>
            <Text variant="smallStrong">{naira(l.price * l.qty)}</Text>
          </View>
        ))}
      </View>
      <View style={styles.between}>
        <View style={styles.inline}>
          <Icon name="star" size={14} tint={t.warning} />
          <Text variant="small" color="textMuted">
            You rated it {last.rating ?? 5}/5
          </Text>
        </View>
        <Button title="Reorder" icon="refresh" size="sm" variant="brand" onPress={reorder} />
      </View>
    </View>
  );
}

function CategoryTile({ id, label, emoji, gradient }: { id: string; label: string; emoji: string; gradient: keyof typeof gradients }) {
  const t = useTheme();
  const vendors = useVendors();
  const count = vendors.filter((v) => v.category === id).length;
  return (
    <Tap
      hoverLift
      onPress={() => router.navigate({ pathname: '/market', params: { category: id } })}
      accessibilityRole="link"
      accessibilityLabel={label}
      style={[styles.categoryTile, { backgroundColor: t.surface, borderColor: t.border }]}>
      <ArtTile emoji={emoji} gradient={gradient} size={54} radius={17} />
      <View style={{ alignItems: 'center' }}>
        <Text variant="smallStrong">{label}</Text>
        <Text variant="small" color="textFaint" style={{ fontSize: 12 }}>
          {count} {count === 1 ? 'vendor' : 'vendors'}
        </Text>
      </View>
    </Tap>
  );
}

function DealCard({ vendor, style }: { vendor: Vendor; style?: StyleProp<ViewStyle> }) {
  return (
    <Tap
      hoverLift
      scaleTo={0.97}
      onPress={() => router.push(`/vendor/${vendor.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${vendor.name}: ${vendor.promo}`}
      style={[styles.deal, style]}>
      <Photo id={vendor.cover} requestWidth={360} requestHeight={170} style={StyleSheet.absoluteFill} fallbackEmoji={vendor.emoji} fallbackGradient={vendor.gradient} />
      <LinearGradient colors={['rgba(255,90,31,0.18)', 'rgba(13,12,29,0.88)']} style={StyleSheet.absoluteFill} />
      <Stripes color="rgba(255,255,255,0.05)" />
      <View style={{ flex: 1, justifyContent: 'space-between' }}>
        <Badge
          label={vendor.sponsored ? 'Sponsored' : 'Deal'}
          tone={vendor.sponsored ? 'inverse' : 'accent'}
          icon={vendor.sponsored ? 'megaphone-outline' : 'pricetag-outline'}
        />
        <View style={{ gap: 2 }}>
          <Text variant="caption" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {vendor.name}
          </Text>
          <Text variant="title" style={{ color: '#fff' }} numberOfLines={2}>
            {vendor.promo}
          </Text>
        </View>
      </View>
    </Tap>
  );
}

function SpacesCard() {
  const t = useTheme();
  return (
    <View style={[styles.railCard, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.between}>
        <Text variant="h3">Your spaces</Text>
        <Tap onPress={() => router.navigate({ pathname: '/chats', params: { tab: 'communities' } })}>
          <Text variant="smallStrong" color="primary">
            Communities →
          </Text>
        </Tap>
      </View>
      {mySpaces.map((s) => (
        <Tap key={s.id} scaleTo={0.98} onPress={() => router.navigate({ pathname: '/chats', params: { community: s.communityId } })} style={styles.spaceRow}>
          <ArtTile emoji={s.emoji} gradient={s.gradient} size={40} radius={12} />
          <View style={{ flex: 1 }}>
            <View style={styles.between}>
              <Text variant="smallStrong" numberOfLines={1}>
                {s.name}
              </Text>
              {s.unread > 0 && (
                <View style={[styles.unread, { backgroundColor: t.primary }]}>
                  <Text variant="caption" style={{ color: t.onPrimary, fontSize: 10, letterSpacing: 0 }}>
                    {s.unread}
                  </Text>
                </View>
              )}
            </View>
            <Text variant="small" color="textMuted" numberOfLines={1} style={{ fontSize: 12 }}>
              {s.latest}
            </Text>
          </View>
        </Tap>
      ))}
    </View>
  );
}

function LibraryCard() {
  const t = useTheme();
  const top = docs[0];
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.push('/library')} style={[styles.railCard, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.between}>
        <Text variant="h3">E-Library</Text>
        <Text variant="smallStrong" color="primary">
          Open →
        </Text>
      </View>
      <View style={styles.inline}>
        <BookCover doc={top} width={64} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" color="primary">
            🔥 Trending in CSC 300L
          </Text>
          <Text variant="smallStrong" numberOfLines={2}>
            {top.title}
          </Text>
          <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
            {compact(top.downloads)} downloads · test on Friday
          </Text>
        </View>
      </View>
    </Tap>
  );
}

/** The Campus Guide: where offices, faculties, food and banks are, and the walk there. */
function GuideCard() {
  const t = useTheme();
  return (
    <Tap hoverLift scaleTo={0.98} onPress={() => router.push('/guide')} accessibilityRole="link" style={[styles.railCard, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.between}>
        <Text variant="h3">🧭 Campus guide</Text>
        <Text variant="smallStrong" color="primary">
          Open →
        </Text>
      </View>
      <Text variant="small" color="textMuted">
        Where everything is on campus — offices, faculties, food and banks — and the walk there. Handy for freshers and visitors.
      </Text>
    </Tap>
  );
}

function EventsCard() {
  const t = useTheme();
  const upcoming = useUpcomingEvents().slice(0, 3);
  return (
    <View style={[styles.railCard, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={styles.between}>
        <Text variant="h3">Coming up</Text>
        <Tap onPress={() => router.push('/events')}>
          <Text variant="smallStrong" color="primary">
            All events →
          </Text>
        </Tap>
      </View>
      {upcoming.map((e) => (
        <EventRow key={e.event.id} event={e.event} timing={e.timing} />
      ))}
    </View>
  );
}

/** "This week" strip on the phone home screen. */
function EventsStrip() {
  const upcoming = useUpcomingEvents().slice(0, 5);
  return (
    <View style={{ gap: 14 }}>
      <SectionHeader title="This week on campus 🎟️" action="All events" onAction={() => router.push('/events')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={282} decelerationRate="fast" contentContainerStyle={styles.hList}>
        {upcoming.map((e) => (
          <View key={e.event.id} style={{ width: 270 }}>
            <EventCard event={e.event} timing={e.timing} height={140} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function DataMeter({ tall }: { tall?: boolean }) {
  const t = useTheme();
  const dataSaver = useSettings((s) => s.dataSaver);
  const used = dataSaver ? 4.1 : 9.2;
  return (
    <View style={[styles.meter, { backgroundColor: t.primarySoft }, tall && styles.meterTall]}>
      <Stripes color={t.primary} spacing={18} thickness={1.5} style={{ opacity: 0.12 }} />
      <View style={[styles.meterIcon, { backgroundColor: t.primary }]}>
        <Icon name="cellular" size={18} tint="#fff" />
      </View>
      <View style={{ flex: tall ? undefined : 1, gap: 2 }}>
        {tall && <Text style={{ fontFamily: fonts.display, fontSize: 30, color: t.primary }}>{used} MB</Text>}
        <Text variant="smallStrong">{tall ? 'used this week' : `You used ${used} MB on Campus Hub this week`}</Text>
        <Text variant="small" color="textMuted">
          {dataSaver ? 'Data Saver is on — about 55% less.' : 'Turn on Data Saver to use even less.'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 8 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hList: { paddingHorizontal: 20, gap: 12 },
  category: { alignItems: 'center', gap: 8, width: 72 },
  hero: { borderRadius: radius.xxl, padding: 20, flexDirection: 'row', overflow: 'hidden', minHeight: 204 },
  glow: { position: 'absolute', borderRadius: 999 },
  dish: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  bentoRow: { flexDirection: 'row', gap: 20, alignItems: 'stretch' },
  trendNow: { flex: 1, minHeight: 272, borderRadius: radius.xxl, overflow: 'hidden', padding: 22, justifyContent: 'space-between' },
  trendLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trendCard: { width: 220, height: 140, borderRadius: radius.xl, overflow: 'hidden' },
  tile: { flex: 1, borderRadius: radius.xxl, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 14 },
  pollTrack: { height: 38, borderRadius: radius.md, overflow: 'hidden', justifyContent: 'center' },
  pollFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: radius.md },
  pollLabel: { paddingHorizontal: 12, color: '#fff' },
  timePill: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  deal: { height: 160, borderRadius: radius.xl, overflow: 'hidden', padding: 16 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xl, overflow: 'hidden' },
  meterTall: { flex: 1, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', padding: 20, borderRadius: radius.xxl },
  meterIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  desktopSection: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  categoryTile: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 18,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  railCard: { borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 18, gap: 14, overflow: 'hidden' },
  spaceRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  railStub: { width: 56, alignItems: 'center', gap: 18, paddingVertical: 16, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  unread: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
});
