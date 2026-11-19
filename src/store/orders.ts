import { create } from 'zustand';

import { runnerById } from '@/data/runners';
import { vendorById, type Fulfillment } from '@/data/vendors';
import type { Quote } from '@/lib/pricing';
import { useNotifications } from '@/store/notifications';

export type OrderStatus = 'placed' | 'accepted' | 'preparing' | 'ready' | 'on_the_way' | 'delivered' | 'collected' | 'refunded';

export const FLOW: Record<Fulfillment, OrderStatus[]> = {
  delivery: ['placed', 'accepted', 'preparing', 'on_the_way', 'delivered'],
  pickup: ['placed', 'accepted', 'preparing', 'ready', 'collected'],
};

export const STATUS_COPY: Record<OrderStatus, { title: string; detail: string; icon: string }> = {
  placed: { title: 'Order placed', detail: 'Payment confirmed — vendor notified', icon: 'receipt-outline' },
  accepted: { title: 'Vendor accepted', detail: 'Your order is in the queue', icon: 'checkmark-circle-outline' },
  preparing: { title: 'Preparing your order', detail: 'Freshly made, sealed before it leaves', icon: 'flame-outline' },
  ready: { title: 'Ready for pickup', detail: 'Show your pickup code at the counter', icon: 'bag-check-outline' },
  on_the_way: { title: 'Runner on the way', detail: 'Picked up — the runner scanned your bag’s seal', icon: 'bicycle-outline' },
  delivered: { title: 'Delivered', detail: 'Seal confirmed — the vendor and your runner are paid', icon: 'home-outline' },
  collected: { title: 'Collected', detail: 'Enjoy! Your code just paid the vendor', icon: 'happy-outline' },
  refunded: { title: 'Refunded', detail: 'You refused a bag with a broken seal — every naira is back', icon: 'refresh-circle-outline' },
};

export type OrderLine = { itemId: string; name: string; emoji: string; price: number; qty: number };

export type PaymentMethod = 'card' | 'transfer' | 'ussd';

/** Students can let us route the best runner, or pick from the runners who accept. */
export type RunnerChoice = 'auto' | 'choose';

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
  runnerChoice?: RunnerChoice;
  runnerId?: string;
  /** Number on the tamper-evident seal the vendor puts on the bag. Scanned at pickup and at the door. */
  seal?: string;
  /** The runner reached the drop spot and is waiting for the student to check and scan the seal. */
  arrivedAt?: number;
  runnerRating?: number;
  runnerTags?: string[];
  /** Why it was refunded: a broken seal at the door, or Campus Hub support stepping in (ops console). */
  issue?: 'seal_broken' | 'ops_refund';
};

type NewOrder = Omit<Order, 'id' | 'code' | 'status' | 'history' | 'createdAt'>;

type OrdersState = {
  orders: Order[];
  place: (order: NewOrder) => string;
  advance: (id: string) => void;
  rate: (id: string, stars: number) => void;
  assignRunner: (id: string, runnerId: string) => void;
  arrive: (id: string) => void;
  /** The student scanned the seal (or gave the code) and it was intact: releases vendor and runner pay. */
  confirmDelivery: (id: string) => void;
  /** The student refused a bag whose seal was broken or missing: full refund, runner suspended for review. */
  refuseDelivery: (id: string) => void;
  /** Campus Hub support refunds an order in full (late, wrong item, charged twice…). Nobody is paid. */
  refund: (id: string) => void;
  rateRunner: (id: string, stars: number, tags: string[]) => void;
};

const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const SEAL_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const sealNumber = () => `${Array.from({ length: 3 }, () => SEAL_LETTERS[Math.floor(Math.random() * SEAL_LETTERS.length)]).join('')}-${digits(3)}`;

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
  dropSpotId: 'hostel-a-gate',
  scheduleLabel: 'ASAP',
  payment: 'transfer',
  quote: {
    subtotal: 4500,
    deliveryBase: 500,
    delivery: 500,
    promoFreeDelivery: false,
    maxFreeDelivery: false,
    service: 100,
    serviceWaived: false,
    total: 5100,
    savings: 0,
  },
  status: 'delivered',
  history: { placed: yesterday, delivered: yesterday + 24 * 60 * 1000 },
  createdAt: yesterday,
  rating: 5,
  runnerId: 'emeka',
  seal: 'KQP-204',
  runnerRating: 5,
  runnerTags: ['On time', 'Seal intact'],
};

export const useOrders = create<OrdersState>((set, get) => {
  const patch = (id: string, change: (o: Order) => Order) => {
    let changed: Order | undefined;
    set((s) => ({
      orders: s.orders.map((o) => {
        if (o.id !== id) return o;
        changed = change(o);
        return changed;
      }),
    }));
    return changed;
  };

  return {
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
    advance: (id) => {
      const moved = patch(id, (o) => {
        const flow = FLOW[o.fulfillment];
        const next = flow[flow.indexOf(o.status) + 1];
        if (!next) return o;
        // The vendor seals the bag as it leaves the kitchen; the runner scans that seal at pickup.
        const seal = next === 'on_the_way' && !o.seal ? sealNumber() : o.seal;
        return { ...o, status: next, seal, history: { ...o.history, [next]: Date.now() } };
      });
      if (moved) notifyOrder(moved);
    },
    rate: (id, stars) => patch(id, (o) => ({ ...o, rating: stars })),
    assignRunner: (id, runnerId) => {
      const order = patch(id, (o) => ({ ...o, runnerId }));
      const runner = runnerById(runnerId);
      if (!order || !runner) return;
      useNotifications.getState().push({
        kind: 'orders',
        icon: 'bicycle',
        photo: runner.photo,
        title: `${runner.name} is your runner`,
        body: `${runner.detail} · ★ ${runner.rating.toFixed(1)} · ${runner.drops} drops`,
        href: `/order/${id}`,
      });
    },
    arrive: (id) => {
      const order = patch(id, (o) => (o.arrivedAt ? o : { ...o, arrivedAt: Date.now() }));
      if (!order) return;
      useNotifications.getState().push({
        kind: 'orders',
        icon: 'scan',
        title: `${runnerById(order.runnerId)?.name ?? 'Your runner'} is at your drop spot`,
        body: 'Check the seal on the bag, then scan it to confirm',
        href: `/order/${id}`,
      });
    },
    confirmDelivery: (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order || order.status !== 'on_the_way') return;
      get().advance(id);
    },
    refuseDelivery: (id) => {
      const order = patch(id, (o) => ({ ...o, status: 'refunded', issue: 'seal_broken', history: { ...o.history, refunded: Date.now() } }));
      if (order) notifyOrder(order);
    },
    refund: (id) => {
      const order = patch(id, (o) => ({ ...o, status: 'refunded', issue: 'ops_refund', history: { ...o.history, refunded: Date.now() } }));
      if (order) notifyOrder(order);
    },
    rateRunner: (id, stars, tags) => patch(id, (o) => ({ ...o, runnerRating: stars, runnerTags: tags })),
  };
});

export const isActive = (o: Order) => o.status !== 'delivered' && o.status !== 'collected' && o.status !== 'refunded';

/** The steps a student actually wants a buzz for — not every internal hop. */
const NOTIFY: Partial<Record<OrderStatus, string>> = {
  ready: 'is ready for pickup — show your code at the counter',
  on_the_way: 'was picked up — the seal was scanned and it’s on the way',
  delivered: 'was delivered — enjoy!',
  collected: 'was collected — enjoy!',
  refunded: 'was refunded in full — we’re looking into the broken seal',
};

function notifyOrder(o: Order) {
  const what = o.status === 'refunded' && o.issue === 'ops_refund' ? 'was refunded in full by Campus Hub support' : NOTIFY[o.status];
  if (!what) return;
  const vendor = vendorById(o.vendorId);
  useNotifications.getState().push({
    kind: 'orders',
    icon: o.status === 'on_the_way' ? 'bicycle' : o.status === 'refunded' ? 'refresh-circle' : 'bag-check',
    photo: vendor?.cover,
    title: `Your ${vendor ? `${vendor.name} ` : ''}order ${what}`,
    // Never the handover code: notifications show on lock screens.
    body: `${o.id} · ${isActive(o) ? 'tap to track' : o.status === 'refunded' ? 'tap for details' : 'tap to rate it'}`,
    href: `/order/${o.id}`,
  });
}

export function useActiveOrder() {
  return useOrders((s) => s.orders.find(isActive));
}
