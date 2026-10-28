import { create } from 'zustand';

import { findItem, vendorById, type MenuItem } from '@/data/vendors';

type CartState = {
  vendorId: string | null;
  lines: Record<string, number>;
  /** Returns true when the cart was switched over from another vendor. */
  add: (vendorId: string, itemId: string) => boolean;
  decrement: (itemId: string) => void;
  clear: () => void;
};

export const useCart = create<CartState>((set, get) => ({
  vendorId: null,
  lines: {},
  add: (vendorId, itemId) => {
    const { vendorId: current, lines } = get();
    const replaced = current !== null && current !== vendorId && Object.keys(lines).length > 0;
    const base = replaced || current !== vendorId ? {} : lines;
    set({ vendorId, lines: { ...base, [itemId]: (base[itemId] ?? 0) + 1 } });
    return replaced;
  },
  decrement: (itemId) =>
    set(({ lines, vendorId }) => {
      const qty = (lines[itemId] ?? 0) - 1;
      const next = { ...lines };
      if (qty <= 0) delete next[itemId];
      else next[itemId] = qty;
      return { lines: next, vendorId: Object.keys(next).length ? vendorId : null };
    }),
  clear: () => set({ vendorId: null, lines: {} }),
}));

export type CartLine = MenuItem & { qty: number };

/** Cart lines resolved against the menu, plus totals. */
export function useCartDetails() {
  const vendorId = useCart((s) => s.vendorId);
  const lines = useCart((s) => s.lines);
  const vendor = vendorId ? vendorById(vendorId) : undefined;
  const items: CartLine[] = [];
  if (vendor) {
    for (const [itemId, qty] of Object.entries(lines)) {
      const item = findItem(vendor, itemId);
      if (item) items.push({ ...item, qty });
    }
  }
  const count = items.reduce((n, l) => n + l.qty, 0);
  const subtotal = items.reduce((n, l) => n + l.qty * l.price, 0);
  return { vendor, items, count, subtotal };
}
