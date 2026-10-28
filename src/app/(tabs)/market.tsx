import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { ListingCard, SellTile } from '@/components/listings/listing-card';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/layout';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { VendorCard } from '@/components/vendor-card';
import { VendorTile } from '@/components/vendor-tile';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import { categories, vendors, type CategoryId, type Fulfillment, type Vendor } from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { useCartDetails } from '@/store/cart';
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

  useEffect(() => {
    if (params.category) setFilter(params.category);
  }, [params.category]);
  useEffect(() => {
    if (params.q !== undefined) setQuery(params.q);
  }, [params.q]);

  const results = useMemo(() => {
    const inCategory = vendors.filter((v) => (filter === 'all' || v.category === filter) && (!extra || extra(v)));
    const found = search(inCategory, query);
    // Ad rule: at most one sponsored slot, pinned to the top; closed vendors sink to the bottom.
    const sponsored = found.find((r) => r.vendor.sponsored && statusOf(r.vendor).open);
    const rest = found.filter((r) => r !== sponsored).sort((a, b) => Number(statusOf(b.vendor).open) - Number(statusOf(a.vendor).open));
    return { sponsored, rest, total: found.length };
  }, [filter, query, extra, statusOf]);

  const openCount = vendors.filter((v) => statusOf(v).open).length;
  return { filter, setFilter, query, setQuery, results, openCount };
}


export default function MarketScreen() {
  const { isDesktop } = useLayout();
  return isDesktop ? <MarketDesktop /> : <MarketMobile />;
}

function MarketMobile() {
  const t = useTheme();
  const { bottomSpace } = useLayout();
  const { filter, setFilter, query, setQuery, results, openCount } = useMarket();
  const cart = useCartDetails();
  const empty = results.total === 0;

  return (
    <Screen>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text variant="h1">Market</Text>
          <Text variant="small" color="textMuted">
            {openCount} vendors open on campus right now
          </Text>
        </View>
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
      </View>

      <View style={{ paddingHorizontal: 20 }}>
        <SearchBox query={query} setQuery={setQuery} />
      </View>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <CategoryChips filter={filter} setFilter={setFilter} />
        </ScrollView>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: bottomSpace, gap: 12 }} showsVerticalScrollIndicator={false}>
        {results.sponsored && (
          <Animated.View entering={FadeInDown.springify().damping(18)} layout={LinearTransition}>
            <VendorCard vendor={results.sponsored.vendor} matches={results.sponsored.matches} sponsored />
          </Animated.View>
        )}
        {filter === 'all' && <StudentListingsRow query={query} />}
        {results.rest.map((r, i) => (
          <Animated.View
            key={`${filter}-${r.vendor.id}`}
            entering={FadeInDown.delay(i * 50).springify().damping(18)}
            layout={LinearTransition}>
            <VendorCard vendor={r.vendor} matches={r.matches} />
          </Animated.View>
        ))}
        {empty && <Empty query={query} />}
      </ScrollView>
    </Screen>
  );
}

function MarketDesktop() {
  const [openNow, setOpenNow] = useState(false);
  const [mode, setMode] = useState<Fulfillment | 'any'>('any');
  const statusOf = useOpenNow();
  const extra = useMemo(
    () => (v: Vendor) => (!openNow || statusOf(v).open) && (mode === 'any' || v.fulfillment.includes(mode)),
    [openNow, mode, statusOf],
  );
  const { filter, setFilter, query, setQuery, results, openCount } = useMarket(extra);

  return (
    <Page>
      <PageHeader
        eyebrow="Marketplace"
        title="Market"
        subtitle={`${openCount} vendors open on campus right now — food, printing, laundry, gadgets and more.`}
        right={
          <View style={{ width: 380 }}>
            <SearchBox query={query} setQuery={setQuery} />
          </View>
        }
      />

      <View style={{ gap: 14 }}>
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
            {results.total} {results.total === 1 ? 'vendor' : 'vendors'}
            {query ? ` matching “${query}”` : ''}
          </Text>
        </View>
      </View>

      {results.total === 0 ? (
        <Empty query={query} />
      ) : (
        <Grid minItemWidth={250} maxColumns={4}>
          {[
            ...(results.sponsored ? [<VendorTile key={results.sponsored.vendor.id} vendor={results.sponsored.vendor} matches={results.sponsored.matches} sponsored />] : []),
            ...results.rest.map((r) => <VendorTile key={r.vendor.id} vendor={r.vendor} matches={r.matches} />),
          ]}
        </Grid>
      )}

      {filter === 'all' && <StudentListingsGrid query={query} />}
    </Page>
  );
}

/** Student-to-student listings, filtered by the same search box as vendors. */
function useStudentListings(query: string) {
  const items = useListings((s) => s.items);
  const q = query.trim().toLowerCase();
  return items.filter((l) => !l.sold && (!q || l.title.toLowerCase().includes(q) || l.category.toLowerCase().includes(q)));
}

function StudentListingsRow({ query }: { query: string }) {
  const listings = useStudentListings(query);
  if (query && listings.length === 0) return null;
  return (
    <View style={{ gap: 10, marginVertical: 6 }}>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text variant="h3">From students</Text>
          <Text variant="small" color="textMuted">
            Verified sellers · paid safely through Campus Hub
          </Text>
        </View>
        <Tap onPress={() => router.push('/sell')}>
          <Text variant="smallStrong" color="primary">
            + Sell
          </Text>
        </Tap>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 20 }}>
        {!query && (
          <View style={{ width: 150 }}>
            <SellTile height={120} />
          </View>
        )}
        {listings.map((l) => (
          <View key={l.id} style={{ width: 170 }}>
            <ListingCard listing={l} mediaHeight={120} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function StudentListingsGrid({ query }: { query: string }) {
  const listings = useStudentListings(query);
  if (query && listings.length === 0) return null;
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.sectionHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="h2">From students</Text>
          <Text color="textMuted">Textbooks, gadgets and hostel essentials from verified students — the money is held until you meet.</Text>
        </View>
        <Button title="Sell something" icon="pricetag" variant="brand" onPress={() => router.push('/sell')} />
      </View>
      <Grid minItemWidth={210} maxColumns={5} gap={16}>
        {[...(!query ? [<SellTile key="sell" />] : []), ...listings.map((l) => <ListingCard key={l.id} listing={l} />)]}
      </Grid>
    </View>
  );
}

function SearchBox({ query, setQuery }: { query: string; setQuery: (q: string) => void }) {
  const t = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.border }]}>
      <Icon name="search" size={19} color="textMuted" />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search vendors, dishes, items…"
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

function Empty({ query }: { query: string }) {
  return (
    <View style={styles.empty}>
      <Text style={{ fontSize: 44 }}>🔍</Text>
      <Text variant="title">{query ? `Nothing matches “${query}”` : 'No vendors match these filters'}</Text>
      <Text variant="small" color="textMuted" center>
        Try another word — or ask your hostel community who sells it.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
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
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 48, paddingHorizontal: 24 },
});
