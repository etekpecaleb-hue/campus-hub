import { BUSINESS_VENDOR_ID } from '@/data/business';
import type { MenuItem, MenuSection, Vendor } from '@/data/vendors';
import { useBusiness } from '@/store/business';

export type StoreEdits = Pick<
  ReturnType<typeof useBusiness.getState>,
  'soldOut' | 'prices' | 'oldPrices' | 'stock' | 'photos' | 'sectionShelves' | 'extraSections' | 'extraItems'
>;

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

/** The live menu outside React (the cart's line lookup). Only the signed-in vendor edits theirs. */
export function liveMenu(vendor: Vendor): MenuSection[] {
  return vendor.id === BUSINESS_VENDOR_ID ? applyEdits(vendor.menu, useBusiness.getState()) : vendor.menu;
}
