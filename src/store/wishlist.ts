import { create } from 'zustand';

type WishlistState = {
  /** Products saved for later, by item id. */
  items: Record<string, true>;
  toggle: (itemId: string) => void;
};

export const useWishlist = create<WishlistState>((set) => ({
  items: {},
  toggle: (itemId) =>
    set((s) => {
      const items = { ...s.items };
      if (items[itemId]) delete items[itemId];
      else items[itemId] = true;
      return { items };
    }),
}));
