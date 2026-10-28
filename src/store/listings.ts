import { create } from 'zustand';

import { seedListings, type Listing } from '@/data/listings';
import type { PaymentMethod } from '@/store/orders';

/** Money held for the buyer until they hand the seller this code at the meetup. */
export type Reservation = { code: string; total: number; payment: PaymentMethod; at: number };

type ListingsState = {
  items: Listing[];
  saved: Record<string, boolean>;
  reserved: Record<string, Reservation>;
  add: (listing: Omit<Listing, 'id' | 'postedAt' | 'views' | 'saves'>) => string;
  toggleSaved: (id: string) => void;
  reserve: (id: string, total: number, payment: PaymentMethod) => Reservation;
  markSold: (id: string) => void;
};

const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

export const useListings = create<ListingsState>((set) => ({
  items: seedListings,
  saved: {},
  reserved: {},
  add: (input) => {
    const id = `l-${Date.now().toString(36)}`;
    set((s) => ({ items: [{ ...input, id, postedAt: Date.now(), views: 0, saves: 0 }, ...s.items] }));
    return id;
  },
  toggleSaved: (id) => set((s) => ({ saved: { ...s.saved, [id]: !s.saved[id] } })),
  reserve: (id, total, payment) => {
    const reservation: Reservation = { code: digits(4), total, payment, at: Date.now() };
    set((s) => ({ reserved: { ...s.reserved, [id]: reservation } }));
    return reservation;
  },
  markSold: (id) => set((s) => ({ items: s.items.map((l) => (l.id === id ? { ...l, sold: true } : l)) })),
}));

export const useListing = (id: string) => useListings((s) => s.items.find((l) => l.id === id));
