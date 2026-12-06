import { useMemo } from 'react';

import type { MenuSection, Product, Vendor } from '@/data/vendors';
import { useBusinessVendorId, useVendors } from '@/hooks/use-catalogue';
import { marketProducts, menuFor, toProducts, type StoreEdits } from '@/lib/catalogue';
import { useBusiness } from '@/store/business';

/** The vendor dashboard's edits, one stable selector each so nothing re-renders in a loop. */
function useStoreEdits(): StoreEdits {
  return {
    soldOut: useBusiness((s) => s.soldOut),
    prices: useBusiness((s) => s.prices),
    oldPrices: useBusiness((s) => s.oldPrices),
    stock: useBusiness((s) => s.stock),
    photos: useBusiness((s) => s.photos),
    sectionShelves: useBusiness((s) => s.sectionShelves),
    extraSections: useBusiness((s) => s.extraSections),
    extraItems: useBusiness((s) => s.extraItems),
  };
}

/** A store's sections as students see them right now, including the signed-in vendor's edits. */
export function useStoreMenu(vendor: Vendor): MenuSection[] {
  const edits = useStoreEdits();
  return menuFor(vendor, useBusinessVendorId(), edits);
}

/** Everything on sale across the mall (the catalogue's stores), with the signed-in vendor's edits applied. */
export function useMarketProducts(): Product[] {
  const { soldOut, prices, oldPrices, stock, photos, sectionShelves, extraSections, extraItems } = useStoreEdits();
  const vendors = useVendors();
  const bizId = useBusinessVendorId();
  return useMemo(
    () => marketProducts(vendors, bizId, { soldOut, prices, oldPrices, stock, photos, sectionShelves, extraSections, extraItems }),
    [vendors, bizId, soldOut, prices, oldPrices, stock, photos, sectionShelves, extraSections, extraItems],
  );
}

/** One store's products, in the store's own section order. */
export function storeProducts(vendor: Vendor, menu: MenuSection[]): Product[] {
  return toProducts(vendor, menu);
}
