import { create } from 'zustand';

import type { PaymentMethod } from '@/store/orders';

export type CardBrand = 'Verve' | 'Visa' | 'Mastercard' | 'Card';

/** A saved card as Campus Hub keeps it: the brand and last four digits. Paystack holds the rest. */
export type SavedCard = { id: string; brand: CardBrand; last4: string; expiry: string };

type PaymentsState = {
  cards: SavedCard[];
  defaultCardId?: string;
  /** What checkout starts on. */
  preferred: PaymentMethod;
  addCard: (card: Omit<SavedCard, 'id'>) => void;
  removeCard: (id: string) => void;
  setDefaultCard: (id: string) => void;
  setPreferred: (method: PaymentMethod) => void;
};

export const usePayments = create<PaymentsState>((set) => ({
  cards: [{ id: 'card-4821', brand: 'Verve', last4: '4821', expiry: '08/28' }],
  defaultCardId: 'card-4821',
  preferred: 'card',
  addCard: (card) =>
    set((s) => {
      const id = `card-${card.last4}-${s.cards.length}`;
      return { cards: [...s.cards, { ...card, id }], defaultCardId: s.defaultCardId ?? id };
    }),
  removeCard: (id) =>
    set((s) => {
      const cards = s.cards.filter((c) => c.id !== id);
      return { cards, defaultCardId: s.defaultCardId === id ? cards[0]?.id : s.defaultCardId };
    }),
  setDefaultCard: (id) => set({ defaultCardId: id }),
  setPreferred: (preferred) => set({ preferred }),
}));

/** Brand from the first digits (Nigerian Verve ranges, then Visa and Mastercard). */
export function brandOf(digits: string): CardBrand {
  if (/^(5060|5061|5078|5079|6500)/.test(digits)) return 'Verve';
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  return 'Card';
}

/** The Luhn check every real card number passes — catches typos before Paystack ever sees them. */
export function luhnValid(digits: string) {
  if (digits.length < 12) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
