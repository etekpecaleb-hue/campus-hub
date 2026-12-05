import { create } from 'zustand';

import type { MenuItem, Vendor } from '@/data/vendors';
import { liveMenu } from '@/lib/store-menu';
import { useCatalogue } from '@/store/catalogue';

/**
 * One cart per store. An order is one store, one runner and one sealed bag, so a student can fill
 * carts at several stores and check each one out as its own delivery.
 */
type Lines = Record<string, number>;

type CartState = {
  /** storeId → itemId → quantity */
  carts: Record<string, Lines>;
  /** The store last added to — the cart that "Cart" opens first. */
  activeId: string | null;
  /** Returns true when this opened a cart at another store (so the student now has several). */
  add: (vendorId: string, itemId: string) => boolean;
  decrement: (vendorId: string, itemId: string) => void;
  /** Empties one store's cart, e.g. after its checkout. */
  clear: (vendorId: string) => void;
};

/** After a cart closes, the next one to show is any other open cart. */
const nextActive = (carts: Record<string, Lines>, activeId: string | null, closed: string) =>
  activeId === closed ? (Object.keys(carts)[0] ?? null) : activeId;

export const useCart = create<CartState>((set, get) => ({
  carts: {},
  activeId: null,
  add: (vendorId, itemId) => {
    const { carts } = get();
    const opened = !carts[vendorId] && Object.keys(carts).length > 0;
    const lines = carts[vendorId] ?? {};
    set({ carts: { ...carts, [vendorId]: { ...lines, [itemId]: (lines[itemId] ?? 0) + 1 } }, activeId: vendorId });
    return opened;
  },
  decrement: (vendorId, itemId) =>
    set(({ carts, activeId }) => {
      const lines = { ...(carts[vendorId] ?? {}) };
      const qty = (lines[itemId] ?? 0) - 1;
      if (qty <= 0) delete lines[itemId];
      else lines[itemId] = qty;
      const next = { ...carts };
      if (Object.keys(lines).length) next[vendorId] = lines;
      else delete next[vendorId];
      return { carts: next, activeId: next[vendorId] ? activeId : nextActive(next, activeId, vendorId) };
    }),
  clear: (vendorId) =>
    set(({ carts, activeId }) => {
      const next = { ...carts };
      delete next[vendorId];
      return { carts: next, activeId: nextActive(next, activeId, vendorId) };
    }),
}));

export type CartLine = MenuItem & { qty: number };

function resolve(vendor: Vendor | undefined, lines: Lines | undefined) {
  const items: CartLine[] = [];
  if (vendor && lines) {
    // The live menu, so a vendor's new items, prices and discounts reach the cart.
    const menu = liveMenu(vendor).flatMap((s) => s.items);
    for (const [itemId, qty] of Object.entries(lines)) {
      const item = menu.find((i) => i.id === itemId);
      if (item) items.push({ ...item, qty });
    }
  }
  const count = items.reduce((n, l) => n + l.qty, 0);
  const subtotal = items.reduce((n, l) => n + l.qty * l.price, 0);
  return { vendor, items, count, subtotal };
}

/** One store's cart resolved against its menu: the given store's, or the one last added to. */
export function useCartDetails(vendorId?: string) {
  const carts = useCart((s) => s.carts);
  const activeId = useCart((s) => s.activeId);
  // The catalogue's stores (mock: the sample data; live: loaded from the database).
  const vendors = useCatalogue((s) => s.vendors);
  const id = vendorId ?? activeId;
  return resolve(id ? vendors.find((v) => v.id === id) : undefined, id ? carts[id] : undefined);
}

export type StoreCart = ReturnType<typeof resolve> & { vendor: Vendor };

/** Every open cart (the active one first) and the item count across all of them. */
export function useCarts() {
  const carts = useCart((s) => s.carts);
  const activeId = useCart((s) => s.activeId);
  const vendors = useCatalogue((s) => s.vendors);
  const list = Object.keys(carts)
    .map((id) => resolve(vendors.find((v) => v.id === id), carts[id]))
    .filter((c): c is StoreCart => !!c.vendor && c.count > 0)
    .sort((a, b) => Number(b.vendor.id === activeId) - Number(a.vendor.id === activeId));
  return { list, count: list.reduce((n, c) => n + c.count, 0) };
}
