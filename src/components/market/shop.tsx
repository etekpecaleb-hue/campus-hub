import { useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ProductCard } from '@/components/market/product-card';
import { Chip } from '@/components/ui/chip';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { VendorCard } from '@/components/vendor-card';
import { VendorTile } from '@/components/vendor-tile';
import { Grid } from '@/components/web/grid';
import {
  categories,
  categoryById,
  CONDITION_LABEL,
  isSoldOut,
  shelfById,
  vendors,
  type CategoryId,
  type Condition,
  type Product,
} from '@/data/vendors';
import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { useMarketProducts } from '@/hooks/use-store-menu';
import { useWishlist } from '@/store/wishlist';

export type ShopSort = 'popular' | 'cheapest' | 'fastest';
const SORTS: { key: ShopSort; label: string }[] = [
  { key: 'popular', label: 'Popular' },
  { key: 'cheapest', label: 'Cheapest' },
  { key: 'fastest', label: 'Fastest' },
];
const CONDITIONS: Condition[] = ['new', 'uk-used', 'used'];

/** Minutes until it can be in your hands: delivery time, or prep time for pickup-only stores. */
const leadTime = (p: Product) => (p.vendor.fulfillment.includes('delivery') ? p.vendor.deliveryMins : p.vendor.prepMins[1]);

/**
 * The product-first market: every store's shelves, filtered by department, shelf, condition and deals.
 * Synced with ?category= and ?shelf= links (home tiles, a store's department link).
 */
export function useShop(query: string) {
  const params = useLocalSearchParams<{ category?: CategoryId; shelf?: string; saved?: string }>();
  const [dept, setDeptState] = useState<CategoryId | 'all'>(params.category ?? (params.shelf ? shelfById(params.shelf).dept.id : 'all'));
  const [shelf, setShelf] = useState(params.shelf ?? 'all');
  const [condition, setCondition] = useState<Condition | 'any'>('any');
  const [deals, setDeals] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const [sort, setSort] = useState<ShopSort>('popular');
  // Products you saved for later; the profile links here with ?saved=1.
  const [savedOnly, setSavedOnly] = useState(params.saved === '1');
  const wishlist = useWishlist((s) => s.items);
  const statusOf = useOpenNow();
  const all = useMarketProducts();

  useOnChange(params.saved, (next) => {
    if (next === '1') setSavedOnly(true);
  });

  useOnChange(params.category, (category) => {
    if (!category) return;
    setDeptState(category);
    setShelf('all');
  });
  useOnChange(params.shelf, (next) => {
    if (!next) return;
    setShelf(next);
    setDeptState(shelfById(next).dept.id);
  });

  const setDept = (next: CategoryId | 'all') => {
    setDeptState(next);
    setShelf('all');
  };

  const q = query.trim().toLowerCase();
  const open = (p: Product) => statusOf(p.vendor).open;
  const list = all
    .filter(
      (p) =>
        (dept === 'all' || p.dept.id === dept) &&
        (shelf === 'all' || p.shelf.id === shelf) &&
        (condition === 'any' || p.item.condition === condition) &&
        (!deals || !!p.item.oldPrice) &&
        (!savedOnly || !!wishlist[p.item.id]) &&
        (!openNow || open(p)) &&
        (!q || [p.item.name, p.item.brand, p.item.desc, p.vendor.name, p.shelf.label, p.dept.title].some((s) => s?.toLowerCase().includes(q))),
    )
    .sort(
      (a, b) =>
        Number(isSoldOut(a.item)) - Number(isSoldOut(b.item)) ||
        (sort === 'cheapest'
          ? a.item.price - b.item.price
          : sort === 'fastest'
            ? Number(open(b)) - Number(open(a)) || leadTime(a) - leadTime(b)
            : Number(!!b.item.popular) - Number(!!a.item.popular) || Number(open(b)) - Number(open(a)) || b.vendor.rating - a.vendor.rating),
    );

  const browsing = !q && dept === 'all' && condition === 'any' && !deals && !openNow && !savedOnly;
  return { all, dept, setDept, shelf, setShelf, condition, setCondition, deals, setDeals, openNow, setOpenNow, savedOnly, setSavedOnly, sort, setSort, list, browsing };
}

type Shop = ReturnType<typeof useShop>;

/** Department, shelf and filter chips. Phones scroll each row sideways; desktop wraps them. */
export function ShopFilters({ shop }: { shop: Shop }) {
  const { isDesktop } = useLayout();
  const dept = shop.dept === 'all' ? undefined : categoryById(shop.dept);
  const shelvesInUse = dept ? dept.shelves.filter((s) => shop.all.some((p) => p.shelf.id === s.id)) : [];
  const goods = !dept || dept.kind === 'shelf';
  const row = (children: ReactNode) =>
    isDesktop ? (
      <View style={styles.wrap}>{children}</View>
    ) : (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollRow}>
        {children}
      </ScrollView>
    );

  return (
    <View style={{ gap: isDesktop ? 10 : 0 }}>
      {row(
        <>
          <Chip label="All" selected={shop.dept === 'all'} onPress={() => shop.setDept('all')} />
          {categories.map((c) => (
            <Chip key={c.id} label={c.label} emoji={c.emoji} selected={shop.dept === c.id} onPress={() => shop.setDept(c.id)} />
          ))}
        </>,
      )}
      {shelvesInUse.length > 1 &&
        row(
          <>
            <Chip label={`All ${dept!.label.toLowerCase()}`} selected={shop.shelf === 'all'} onPress={() => shop.setShelf('all')} />
            {shelvesInUse.map((s) => (
              <Chip key={s.id} label={s.label} selected={shop.shelf === s.id} onPress={() => shop.setShelf(s.id)} />
            ))}
          </>,
        )}
      {row(
        <>
          {isDesktop ? (
            SORTS.map((s) => <Chip key={s.key} label={s.label} icon="swap-vertical" selected={shop.sort === s.key} onPress={() => shop.setSort(s.key)} />)
          ) : (
            <Chip
              label={SORTS.find((s) => s.key === shop.sort)!.label}
              icon="swap-vertical"
              onPress={() => shop.setSort(SORTS[(SORTS.findIndex((s) => s.key === shop.sort) + 1) % SORTS.length].key)}
            />
          )}
          <Chip label="Saved" icon={shop.savedOnly ? 'heart' : 'heart-outline'} selected={shop.savedOnly} onPress={() => shop.setSavedOnly(!shop.savedOnly)} />
          <Chip label="Deals" icon="pricetag-outline" selected={shop.deals} onPress={() => shop.setDeals(!shop.deals)} />
          <Chip label="Open now" icon="time-outline" selected={shop.openNow} onPress={() => shop.setOpenNow(!shop.openNow)} />
          {goods &&
            CONDITIONS.map((c) => (
              <Chip key={c} label={CONDITION_LABEL[c]} selected={shop.condition === c} onPress={() => shop.setCondition(shop.condition === c ? 'any' : c)} />
            ))}
        </>,
      )}
    </View>
  );
}

/**
 * What the shop shows: a mall front (deals, then a row per department) while browsing,
 * or a grid of matches once a department, filter or search is picked. Menu departments
 * (food, drinks, beauty, services) lead with their stores, since you choose the kitchen first.
 */
export function ShopResults({ shop, query, onSeeStores }: { shop: Shop; query: string; onSeeStores: (dept: CategoryId) => void }) {
  const { isDesktop } = useLayout();
  const cardWidth = isDesktop ? 210 : 164;

  if (shop.browsing) {
    const deals = shop.all.filter((p) => p.item.oldPrice && !isSoldOut(p.item));
    return (
      <View style={{ gap: isDesktop ? 28 : 22 }}>
        {deals.length > 0 && <ProductRow title="Deals on campus" emoji="🏷️" products={deals} width={cardWidth} onSeeAll={() => shop.setDeals(true)} />}
        {categories.map((c) => {
          const inDept = shop.all
            .filter((p) => p.dept.id === c.id)
            .sort((a, b) => Number(isSoldOut(a.item)) - Number(isSoldOut(b.item)) || Number(!!b.item.popular) - Number(!!a.item.popular));
          if (!inDept.length) return null;
          return <ProductRow key={c.id} title={c.title} emoji={c.emoji} products={inDept.slice(0, 10)} width={cardWidth} onSeeAll={() => shop.setDept(c.id)} />;
        })}
      </View>
    );
  }

  const dept = shop.dept === 'all' ? undefined : categoryById(shop.dept);
  const stores = dept && dept.kind === 'menu' && !query.trim() ? vendors.filter((v) => v.category === dept.id) : [];

  return (
    <View style={{ gap: 18 }}>
      {stores.length > 0 && (
        <View style={{ gap: 10 }}>
          <RowHead title={`${dept!.title} stores`} action={stores.length > 3 ? `All ${stores.length}` : undefined} onAction={() => onSeeStores(dept!.id)} />
          {isDesktop ? (
            <Grid minItemWidth={250} maxColumns={4}>
              {stores.slice(0, 4).map((v) => (
                <VendorTile key={v.id} vendor={v} />
              ))}
            </Grid>
          ) : (
            stores.slice(0, 3).map((v) => <VendorCard key={v.id} vendor={v} />)
          )}
        </View>
      )}
      {stores.length > 0 && <RowHead title={`Popular in ${dept!.label.toLowerCase()}`} />}
      {shop.list.length ? (
        <Grid minItemWidth={isDesktop ? 200 : 150} maxColumns={isDesktop ? 5 : 3} gap={isDesktop ? 16 : 12}>
          {shop.list.map((p) => (
            <ProductCard key={p.item.id} product={p} mediaHeight={isDesktop ? 170 : 140} />
          ))}
        </Grid>
      ) : (
        <View style={styles.empty}>
          <Text style={{ fontSize: 40 }}>🔍</Text>
          <Text variant="title" center>
            {query ? `Nothing matches “${query}”` : 'Nothing on these shelves yet'}
          </Text>
          <Text variant="small" color="textMuted" center>
            Try another word or clear a filter — or check what students are selling.
          </Text>
        </View>
      )}
    </View>
  );
}

function RowHead({ title, emoji, action, onAction }: { title: string; emoji?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.rowHead}>
      <Text variant="h3" style={{ flex: 1 }} numberOfLines={1}>
        {emoji ? `${emoji}  ` : ''}
        {title}
      </Text>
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

function ProductRow({ title, emoji, products: list, width, onSeeAll }: { title: string; emoji: string; products: Product[]; width: number; onSeeAll: () => void }) {
  return (
    <View style={{ gap: 10 }}>
      <RowHead title={title} emoji={emoji} action="See all" onAction={onSeeAll} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 4 }}>
        {list.map((p) => (
          <View key={p.item.id} style={{ width }}>
            <ProductCard product={p} mediaHeight={width - 30} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  scrollRow: { paddingHorizontal: 20, paddingVertical: 7, gap: 8 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 48, paddingHorizontal: 24 },
});
