import { BUSINESS_VENDOR_ID } from '@/data/business';
import { products, shelfById, vendorById, type MenuSection, type Product, type Vendor } from '@/data/vendors';
import { applyEdits, type StoreEdits } from '@/lib/store-menu';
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
  return vendor.id === BUSINESS_VENDOR_ID ? applyEdits(vendor.menu, edits) : vendor.menu;
}

const toProducts = (vendor: Vendor, menu: MenuSection[]): Product[] =>
  menu.flatMap((section) => {
    const { dept, shelf } = shelfById(section.shelf);
    return section.items.map((item) => ({ item, vendor, section, dept, shelf }));
  });

/** Everything on sale across the mall, with the signed-in vendor's edits applied. */
export function useMarketProducts(): Product[] {
  const edits = useStoreEdits();
  const biz = vendorById(BUSINESS_VENDOR_ID)!;
  return [...products.filter((p) => p.vendor.id !== BUSINESS_VENDOR_ID), ...toProducts(biz, applyEdits(biz.menu, edits))];
}

/** One store's products, in the store's own section order. */
export function storeProducts(vendor: Vendor, menu: MenuSection[]): Product[] {
  return toProducts(vendor, menu);
}
