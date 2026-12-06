import type { MenuItem, MenuSection } from '../../data/vendors';

/** The vendor dashboard's edits to its storefront (store/business), layered over the menu. */
export type StoreEdits = {
  /** Item ids marked sold out today. */
  soldOut: Record<string, boolean>;
  prices: Record<string, number>;
  /** Struck-through "was" prices; null removes a discount the item came with. */
  oldPrices: Record<string, number | null>;
  /** Units left for counted items (packaged goods); 0 sells out. */
  stock: Record<string, number>;
  /** Cover photo added from the dashboard. */
  photos: Record<string, string>;
  /** Section title → market shelf, when the vendor moves a section. */
  sectionShelves: Record<string, string>;
  /** Shelves the vendor added (their items arrive through extraItems). */
  extraSections: MenuSection[];
  extraItems: { item: MenuItem; section: string }[];
};

/**
 * A store's sections with the vendor dashboard's edits applied: moved shelves, new shelves and
 * items, prices, discounts, stock, photos and sold-out switches. Pure, so lists and the cart agree.
 */
export function applyEdits(menu: MenuSection[], edits: StoreEdits): MenuSection[] {
  const item = (i: MenuItem): MenuItem => {
    const photo = edits.photos[i.id];
    const old = i.id in edits.oldPrices ? edits.oldPrices[i.id] : i.oldPrice;
    return {
      ...i,
      price: edits.prices[i.id] ?? i.price,
      oldPrice: old ?? undefined,
      soldOut: edits.soldOut[i.id] ?? i.soldOut,
      stock: edits.stock[i.id] ?? i.stock,
      photos: photo ? [photo, ...(i.photos ?? [])] : i.photos,
    };
  };
  return [...menu.map((s) => ({ ...s, shelf: edits.sectionShelves[s.title] ?? s.shelf })), ...edits.extraSections].map((s) => ({
    ...s,
    items: [...s.items, ...edits.extraItems.filter((e) => e.section === s.title).map((e) => e.item)].map(item),
  }));
}
