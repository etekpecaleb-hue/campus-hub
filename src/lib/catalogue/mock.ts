/**
 * Mock mode: the prototype's sample data (src/data), exactly as it has always been, with the
 * vendor dashboard's edits layered over the signed-in store. Also the menu helpers both modes share.
 */
import { events } from '../../data/events';
import { DEFAULT_HOURS } from '../../data/hours';
import { products, shelfById, vendors, type MenuSection, type Product, type Vendor } from '../../data/vendors';
import { applyEdits, type StoreEdits } from './edits';
import type { Catalogue, CatalogueRepository } from './types';

/** The sample catalogue: the very same arrays the screens imported before. */
export const mockCatalogue: Catalogue = { vendors, events, hours: DEFAULT_HOURS };

export const mockRepository: CatalogueRepository = {
  mode: 'mock',
  load: async () => mockCatalogue,
};

/** A store's sections as students see them: the dashboard's edits apply to its own store only. */
export function menuFor(vendor: Vendor, businessVendorId: string | null, edits: StoreEdits): MenuSection[] {
  return vendor.id === businessVendorId ? applyEdits(vendor.menu, edits) : vendor.menu;
}

/** One store's products, in its own section order. */
export const toProducts = (vendor: Vendor, menu: MenuSection[]): Product[] =>
  menu.flatMap((section) => {
    const { dept, shelf } = shelfById(section.shelf);
    return section.items.map((item) => ({ item, vendor, section, dept, shelf }));
  });

/**
 * Everything on sale across the mall: every store's products, with the signed-in store's last and
 * its edits applied (as the Market has always listed them).
 */
export function marketProducts(list: Vendor[], businessVendorId: string | null, edits: StoreEdits): Product[] {
  const all = list === vendors ? products : list.flatMap((v) => toProducts(v, v.menu));
  const biz = businessVendorId ? list.find((v) => v.id === businessVendorId) : undefined;
  if (!biz) return all;
  return [...all.filter((p) => p.vendor.id !== biz.id), ...toProducts(biz, applyEdits(biz.menu, edits))];
}
