import type { MenuSection, Vendor } from '@/data/vendors';
import { applyEdits } from '@/lib/catalogue/edits';
import { useBusiness } from '@/store/business';
import { businessVendorId } from '@/store/catalogue';

export { applyEdits, type StoreEdits } from '@/lib/catalogue/edits';

/** The live menu outside React (the cart's line lookup). Only the signed-in vendor edits theirs. */
export function liveMenu(vendor: Vendor): MenuSection[] {
  return vendor.id === businessVendorId() ? applyEdits(vendor.menu, useBusiness.getState()) : vendor.menu;
}
