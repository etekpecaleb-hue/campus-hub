import { create } from 'zustand';

import type { Fulfillment } from '@/data/vendors';
import type { Quote } from '@/lib/pricing';

export type OrderStatus = 'placed' | 'accepted' | 'preparing' | 'ready' | 'on_the_way' | 'delivered' | 'collected';

export const FLOW: Record<Fulfillment, OrderStatus[]> = {
  delivery: ['placed', 'accepted', 'preparing', 'on_the_way', 'delivered'],
  pickup: ['placed', 'accepted', 'preparing', 'ready', 'collected'],
};

export const STATUS_COPY: Record<OrderStatus, { title: string; detail: string; icon: string }> = {
  placed: { title: 'Order placed', detail: 'Payment confirmed — vendor notified', icon: 'receipt-outline' },
  accepted: { title: 'Vendor accepted', detail: 'Your order is in the queue', icon: 'checkmark-circle-outline' },
  preparing: { title: 'Preparing your order', detail: 'Freshly made, just for you', icon: 'flame-outline' },
  ready: { title: 'Ready for pickup', detail: 'Show your pickup code at the counter', icon: 'bag-check-outline' },
  on_the_way: { title: 'Runner on the way', detail: 'Your Campus Runner is heading to you', icon: 'bicycle-outline' },
  delivered: { title: 'Delivered', detail: 'Enjoy! Payment released to vendor', icon: 'home-outline' },
  collected: { title: 'Collected', detail: 'Enjoy! Payment released to vendor', icon: 'happy-outline' },
};

export type OrderLine = { itemId: string; name: string; emoji: string; price: number; qty: number };

export type PaymentMethod = 'card' | 'transfer' | 'ussd';

export type Order = {
  id: string;
  code: string;
  vendorId: string;
  lines: OrderLine[];
  fulfillment: Fulfillment;
  dropSpotId?: string;
  scheduleLabel: string;
  payment: PaymentMethod;
  quote: Quote;
  status: OrderStatus;
  history: Partial<Record<OrderStatus, number>>;
  createdAt: number;
  rating?: number;
};

type NewOrder = Omit<Order, 'id' | 'code' | 'status' | 'history' | 'createdAt'>;

type OrdersState = {
  orders: Order[];
  place: (order: NewOrder) => string;
  advance: (id: string) => void;
  rate: (id: string, stars: number) => void;
};

const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

const yesterday = Date.now() - 26 * 60 * 60 * 1000;

const seed: Order = {
  id: 'CH-2291',
  code: '7315',
  vendorId: 'grill-masters',
  lines: [
    { itemId: 'gm-shawarma', name: 'Beef Shawarma', emoji: '🌯', price: 3000, qty: 1 },
    { itemId: 'gm-beef', name: 'Beef Suya', emoji: '🍢', price: 1500, qty: 1 },
  ],
  fulfillment: 'delivery',
  dropSpotId: 'amina-c',
  scheduleLabel: 'ASAP',
  payment: 'transfer',
  quote: {
    subtotal: 4500,
    deliveryBase: 500,
    delivery: 500,
    promoFreeDelivery: false,
    service: 100,
    serviceWaived: false,
    total: 5100,
    savings: 0,
  },
  status: 'delivered',
  history: { placed: yesterday, delivered: yesterday + 24 * 60 * 1000 },
  createdAt: yesterday,
  rating: 5,
};

export const useOrders = create<OrdersState>((set) => ({
  orders: [seed],
  place: (input) => {
    const now = Date.now();
    const order: Order = {
      ...input,
      id: `CH-${digits(4)}`,
      code: digits(4),
      status: 'placed',
      history: { placed: now },
      createdAt: now,
    };
    set((s) => ({ orders: [order, ...s.orders] }));
    return order.id;
  },
  advance: (id) =>
    set((s) => ({
      orders: s.orders.map((o) => {
        if (o.id !== id) return o;
        const flow = FLOW[o.fulfillment];
        const next = flow[flow.indexOf(o.status) + 1];
        if (!next) return o;
        return { ...o, status: next, history: { ...o.history, [next]: Date.now() } };
      }),
    })),
  rate: (id, stars) => set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, rating: stars } : o)) })),
}));

export const isActive = (o: Order) => o.status !== 'delivered' && o.status !== 'collected';

export function useActiveOrder() {
  return useOrders((s) => s.orders.find(isActive));
}
