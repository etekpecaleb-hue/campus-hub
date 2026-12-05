import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { ListingCard, SellTile } from '@/components/listings/listing-card';
import { ShopFilters, ShopResults, useShop } from '@/components/market/shop';
import { ProfileButton } from '@/components/profile-button';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon, type IconName } from '@/components/ui/icon';
import { Screen } from '@/components/ui/layout';
import { Segmented } from '@/components/ui/segmented';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { VendorCard } from '@/components/vendor-card';
import { VendorTile } from '@/components/vendor-tile';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import { LISTING_CATEGORIES, type ListingCategory } from '@/data/listings';
import { categories, type CategoryId, type Fulfillment, type Vendor } from '@/data/vendors';
import { useProductCount, useVendors } from '@/hooks/use-catalogue';
import { useFeature } from '@/hooks/use-feature';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { useGuest } from '@/store/session';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { useCarts } from '@/store/cart';
import { useListings } from '@/store/listings';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Filter = CategoryId | 'all';
type Result = { vendor: Vendor; matches: string[] };

function search(list: Vendor[], q: string): Result[] {
  const query = q.trim().toLowerCase();
  if (!query) return list.map((v) => ({ vendor: v, matches: [] }));
  return list
    .map((v) => {
      const matches = v.menu.flatMap((s) => s.items).filter((i) => i.name.toLowerCase().includes(query)).map((i) => i.name);
      const hit = v.name.toLowerCase().includes(query) || v.tagline.toLowerCase().includes(query) || matches.length > 0;
      return hit ? { vendor: v, matches: matches.slice(0, 2) } : null;
    })
    .filter((x): x is Result => x !== null);
}

/** Shared market state: category + text search, synced with ?category= and ?q= links. */
function useMarket(extra?: (v: Vendor) => boolean) {
  const params = useLocalSearchParams<{ category?: CategoryId; q?: string }>();
  const [filter, setFilter] = useState<Filter>(params.category ?? 'all');
  const [query, setQuery] = useState(params.q ?? '');
  const statusOf = useOpenNow();
  const vendors = useVendors();

  useOnChange(params.category, (category) => {
    if (category) setFilter(category);
  });
  useOnChange(params.q, (q) => {
    if (q !== undefined) setQuery(q);
  });

  const results = useMemo(() => {
    const inCategory = vendors.filter((v) => (filter === 'all' || v.category === filter) && (!extra || extra(v)));
    const found = search(inCategory, query);
    // Ad rule: at most one sponsored slot, pinned to the top; closed vendors sink to the bottom.
    const sponsored = found.find((r) => r.vendor.sponsored && statusOf(r.vendor).open);
    const rest = found.filter((r) => r !== sponsored).sort((a, b) => Number(statusOf(b.vendor).open) - Number(statusOf(a.vendor).open));
    return { sponsored, rest, total: found.length };
  }, [vendors, filter, query, extra, statusOf]);

  const openCount = vendors.filter((v) => statusOf(v).open).length;
  return { filter, setFilter, query, setQuery, results, openCount };
}


/** Shop: every store's products. Stores: the stores themselves. Students: student-to-student listings. */
type MarketTab = 'shop' | 'stores' | 'students';
const parseTab = (tab?: string): MarketTab => (tab === 'students' ? 'students' : tab === 'stores' || tab === 'vendors' ? 'stores' : 'shop');
const PLACEHOLDER: Record<MarketTab, string> = {
  shop: 'Search phones, fans, jollof, chargers…',
  stores: 'Search stores, dishes, items…',
  students: 'Search textbooks, gadgets, hostel stuff…',
};
type Sort = 'newest' | 'cheapest' | 'popular';

const SORTS: { key: Sort; label: string }[] = [
  { key: 'newest', label: 'Newest' },
  { key: 'cheapest', label: 'Cheapest' },
  { key: 'popular', label: 'Most saved' },
];

/** Student-to-student listings: own category and sort, but the same search box as vendors. */
function useStudentMarket(query: string) {
  const items = useListings((s) => s.items);
  const [category, setCategory] = useState<ListingCategory | 'all'>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const q = query.trim().toLowerCase();
  const matching = items.filter(
    (l) => !l.sold && (!q || l.title.toLowerCase().includes(q) || l.category.toLowerCase().includes(q) || l.description.toLowerCase().includes(q)),
  );
  const shown = matching
    .filter((l) => category === 'all' || l.category === category)
    .sort((a, b) => (sort === 'cheapest' ? a.price - b.price : sort === 'popular' ? b.saves - a.saves : b.postedAt - a.postedAt));
  return { category, setCategory, sort, setSort, shown, total: matching.length };
}

export default function MarketScreen() {
  const { isDesktop } = useLayout();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTabState] = useState<MarketTab>(parseTab(params.tab));

  // Links like /market?tab=students (from Sell, listings and search) open the right tab.
  useOnChange(params.tab, (next) => {
    if (next) setTabState(parseTab(next));
  });

  const setTab = (next: MarketTab) => {
    setTabState(next);
    router.setParams({ tab: next });
  };
  // Guests shop the stores; buying from other students needs a verified student account.
  const guest = useGuest();
  // CaChi HQ can switch the student market off per campus (Feature flags).
  const studentMarket = useFeature('studentMarket');
  const view: MarketTab = (guest || !studentMarket) && tab === 'students' ? 'shop' : tab;

  return isDesktop ? <MarketDesktop tab={view} setTab={setTab} /> : <MarketMobile tab={view} setTab={setTab} />;
}

type TabProps = { tab: MarketTab; setTab: (tab: MarketTab) => void };

function MarketTabs({ tab, setTab, vendorCount, studentCount }: TabProps & { vendorCount: number; studentCount: number }) {
  const guest = useGuest();
  const studentMarket = useFeature('studentMarket');
  const options: { key: MarketTab; label: string; icon: IconName }[] = [
    { key: 'shop', label: 'Shop', icon: 'bag-handle-outline' },
    { key: 'stores', label: `Stores · ${vendorCount}`, icon: 'storefront-outline' },
    { key: 'students', label: `Students · ${studentCount}`, icon: 'people-outline' },
  ];
  return <Segmented<MarketTab> value={tab} onChange={setTab} options={guest || !studentMarket ? options.filter((o) => o.key !== 'students') : options} />;
}

function MarketMobile({ tab, setTab }: TabProps) {
  const t = useTheme();
  const storeCount = useVendors().length;
  const productCount = useProductCount();
  const { bottomSpace } = useLayout();
  const { filter, setFilter, query, setQuery, results, openCount } = useMarket();
  const shop = useShop(query);
  const students = useStudentMarket(query);
  const cart = useCarts();
  const onStudents = tab === 'students';
  const seeStores = (dept: CategoryId) => {
    setFilter(dept);
    setTab('stores');
  };

  return (
    <Screen>
      <View style={styles.head}>
        <ProfileButton />
        <View style={{ flex: 1 }}>
          <Text variant="h1">Market</Text>
          <Text variant="small" color="textMuted">
            {tab === 'shop'
              ? `${productCount} items from ${storeCount} campus stores`
              : tab === 'stores'
                ? `${openCount} stores open on campus right now`
                : `${students.total} items from verified students`}
          </Text>
        </View>
        {onStudents ? (
          <Button title="Sell" icon="add" variant="brand" size="sm" onPress={() => router.push('/sell')} />
        ) : (
          <Tap
            haptic
            onPress={() => router.push('/checkout')}
            accessibilityRole="button"
            accessibilityLabel="Open cart"
            style={[styles.cartBtn, { backgroundColor: cart.count ? t.primary : t.surface, borderColor: t.border }]}>
            <Icon name="bag-handle" size={20} tint={cart.count ? t.onPrimary : t.text} />
            {cart.count > 0 && (
              <Text variant="smallStrong" style={{ color: t.onPrimary }}>
                {cart.count}
              </Text>
            )}
          </Tap>
        )}
      </View>

      {/* Only the title bar stays put: the tabs, search and filters scroll away with the results, so more fits on screen. */}
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: bottomSpace, gap: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <MarketTabs tab={tab} setTab={setTab} vendorCount={results.total} studentCount={students.total} />
        <SearchBox query={query} setQuery={setQuery} placeholder={PLACEHOLDER[tab]} />
        <View style={{ marginHorizontal: -20 }}>
          {tab === 'shop' ? (
            <ShopFilters shop={shop} />
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollChips}>
              {tab === 'stores' ? (
                <CategoryChips filter={filter} setFilter={setFilter} />
              ) : (
                <>
                  <ListingChips category={students.category} setCategory={students.setCategory} />
                  <Chip
                    label={SORTS.find((s) => s.key === students.sort)?.label ?? 'Newest'}
                    icon="swap-vertical"
                    onPress={() => students.setSort(SORTS[(SORTS.findIndex((s) => s.key === students.sort) + 1) % SORTS.length].key)}
                  />
                </>
              )}
            </ScrollView>
          )}
        </View>
        {tab === 'shop' ? (
          <ShopResults shop={shop} query={query} onSeeStores={seeStores} />
        ) : tab === 'stores' ? (
          <>
            {results.sponsored && (
              <Animated.View entering={FadeInDown.duration(220)} layout={LinearTransition}>
                <VendorCard vendor={results.sponsored.vendor} matches={results.sponsored.matches} sponsored />
              </Animated.View>
            )}
            {results.rest.map((r, i) => (
              <Animated.View key={`${filter}-${r.vendor.id}`} entering={FadeInDown.delay(i * 50).duration(220)} layout={LinearTransition}>
                <VendorCard vendor={r.vendor} matches={r.matches} />
              </Animated.View>
            ))}
            {results.total === 0 && <Empty query={query} other={students.total} otherLabel="from students" onOther={() => setTab('students')} />}
          </>
        ) : students.shown.length ? (
          <Grid minItemWidth={150} maxColumns={3} gap={12}>
            {[
              ...(!query && students.category === 'all' ? [<SellTile key="sell" height={120} />] : []),
              ...students.shown.map((l) => <ListingCard key={l.id} listing={l} mediaHeight={120} />),
            ]}
          </Grid>
        ) : (
          <Empty query={query} students other={results.total} otherLabel="from stores" onOther={() => setTab('stores')} />
        )}
      </ScrollView>
    </Screen>
  );
}

function MarketDesktop({ tab, setTab }: TabProps) {
  const storeCount = useVendors().length;
  const productCount = useProductCount();
  const [openNow, setOpenNow] = useState(false);
  const [mode, setMode] = useState<Fulfillment | 'any'>('any');
  const statusOf = useOpenNow();
  const extra = useMemo(
    () => (v: Vendor) => (!openNow || statusOf(v).open) && (mode === 'any' || v.fulfillment.includes(mode)),
    [openNow, mode, statusOf],
  );
  const { filter, setFilter, query, setQuery, results, openCount } = useMarket(extra);
  const shop = useShop(query);
  const students = useStudentMarket(query);
  const seeStores = (dept: CategoryId) => {
    setFilter(dept);
    setTab('stores');
  };

  return (
    <Page>
      <PageHeader
        eyebrow="Marketplace"
        title="Market"
        subtitle={
          tab === 'shop'
            ? `${productCount} items from ${storeCount} campus stores — phones, fans, food, books and more, delivered sealed.`
            : tab === 'stores'
              ? `${openCount} stores open on campus right now — food, printing, laundry, gadgets and more.`
              : 'Textbooks, gadgets and hostel essentials from verified students — the money is held until you meet.'
        }
        right={
          <View style={{ width: 380 }}>
            <SearchBox query={query} setQuery={setQuery} placeholder={PLACEHOLDER[tab]} />
          </View>
        }
      />

      <View style={{ gap: 14 }}>
        <View style={styles.filterRow}>
          <View style={{ width: 520 }}>
            <MarketTabs tab={tab} setTab={setTab} vendorCount={results.total} studentCount={students.total} />
          </View>
          {tab === 'students' && <Button title="Sell something" icon="pricetag" variant="brand" onPress={() => router.push('/sell')} />}
        </View>
        {tab === 'shop' ? (
          <ShopFilters shop={shop} />
        ) : tab === 'stores' ? (
          <>
            <View style={styles.wrapRow}>
              <CategoryChips filter={filter} setFilter={setFilter} />
            </View>
            <View style={styles.filterRow}>
              <View style={styles.wrapRow}>
                <Chip label="Open now" icon="time-outline" selected={openNow} onPress={() => setOpenNow(!openNow)} />
                <Chip label="Delivery" icon="bicycle-outline" selected={mode === 'delivery'} onPress={() => setMode(mode === 'delivery' ? 'any' : 'delivery')} />
                <Chip label="Pickup" icon="walk-outline" selected={mode === 'pickup'} onPress={() => setMode(mode === 'pickup' ? 'any' : 'pickup')} />
              </View>
              <Text variant="small" color="textMuted">
                {results.total} {results.total === 1 ? 'store' : 'stores'}
                {query ? ` matching “${query}”` : ''}
              </Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.wrapRow}>
              <ListingChips category={students.category} setCategory={students.setCategory} />
            </View>
            <View style={styles.filterRow}>
              <View style={styles.wrapRow}>
                {SORTS.map((s) => (
                  <Chip key={s.key} label={s.label} icon="swap-vertical" selected={students.sort === s.key} onPress={() => students.setSort(s.key)} />
                ))}
              </View>
              <Text variant="small" color="textMuted">
                {students.shown.length} {students.shown.length === 1 ? 'item' : 'items'}
                {query ? ` matching “${query}”` : ''}
              </Text>
            </View>
          </>
        )}
      </View>

      {tab === 'shop' ? (
        <ShopResults shop={shop} query={query} onSeeStores={seeStores} />
      ) : tab === 'stores' ? (
        results.total === 0 ? (
          <Empty query={query} other={students.total} otherLabel="from students" onOther={() => setTab('students')} />
        ) : (
          <Grid minItemWidth={250} maxColumns={4}>
            {[
              ...(results.sponsored ? [<VendorTile key={results.sponsored.vendor.id} vendor={results.sponsored.vendor} matches={results.sponsored.matches} sponsored />] : []),
              ...results.rest.map((r) => <VendorTile key={r.vendor.id} vendor={r.vendor} matches={r.matches} />),
            ]}
          </Grid>
        )
      ) : students.shown.length ? (
        <Grid minItemWidth={210} maxColumns={5} gap={16}>
          {[...(!query && students.category === 'all' ? [<SellTile key="sell" />] : []), ...students.shown.map((l) => <ListingCard key={l.id} listing={l} />)]}
        </Grid>
      ) : (
        <Empty query={query} students other={results.total} otherLabel="from stores" onOther={() => setTab('stores')} />
      )}
    </Page>
  );
}


function ListingChips({ category, setCategory }: { category: ListingCategory | 'all'; setCategory: (c: ListingCategory | 'all') => void }) {
  return (
    <>
      <Chip label="All" selected={category === 'all'} onPress={() => setCategory('all')} />
      {LISTING_CATEGORIES.map((c) => (
        <Chip key={c.key} label={c.key} emoji={c.emoji} selected={category === c.key} onPress={() => setCategory(c.key)} />
      ))}
    </>
  );
}

function SearchBox({ query, setQuery, placeholder }: { query: string; setQuery: (q: string) => void; placeholder: string }) {
  const t = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Icon name="search" size={19} color="textMuted" />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={placeholder}
        placeholderTextColor={t.textFaint}
        style={[styles.input, { color: t.text }]}
        returnKeyType="search"
      />
      {!!query && (
        <Tap onPress={() => setQuery('')} accessibilityLabel="Clear search" hitSlop={8}>
          <Icon name="close-circle" size={18} color="textFaint" />
        </Tap>
      )}
    </View>
  );
}

function CategoryChips({ filter, setFilter }: { filter: Filter; setFilter: (f: Filter) => void }) {
  return (
    <>
      <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
      {categories.map((c) => (
        <Chip key={c.id} label={c.label} emoji={c.emoji} selected={filter === c.id} onPress={() => setFilter(c.id)} />
      ))}
    </>
  );
}

/** Empty results, with a nudge to the other tab when the search matches something there. */
function Empty({ query, students, other, otherLabel, onOther }: { query: string; students?: boolean; other: number; otherLabel: string; onOther: () => void }) {
  return (
    <View style={styles.empty}>
      <Text style={{ fontSize: 44 }}>{students ? '🏷️' : '🔍'}</Text>
      <Text variant="title" center>
        {query ? `Nothing matches “${query}” here` : students ? 'No student listings in this category yet' : 'No vendors match these filters'}
      </Text>
      <Text variant="small" color="textMuted" center>
        {students ? 'Be the first — listing takes a minute and it’s free.' : 'Try another word — or ask your hostel community who sells it.'}
      </Text>
      {query && other > 0 ? (
        <Button title={`See ${other} ${otherLabel}`} variant="secondary" size="sm" iconRight="arrow-forward" onPress={onOther} />
      ) : students ? (
        <Button title="Sell something" icon="pricetag" variant="brand" size="sm" onPress={() => router.push('/sell')} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 50,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: { flex: 1, fontFamily: fonts.medium, fontSize: 15, height: '100%', outlineWidth: 0 },
  chips: { paddingHorizontal: 20, paddingVertical: 14, gap: 8 },
  scrollChips: { paddingHorizontal: 20, paddingVertical: 2, gap: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 48, paddingHorizontal: 24 },
});
