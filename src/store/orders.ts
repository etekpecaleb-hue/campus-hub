import { create } from 'zustand';

import { toast } from '@/components/ui/toast';
import { runnerById, type RunnerProfile } from '@/data/runners';
import type { Fulfillment } from '@/data/vendors';
import { isLive } from '@/lib/backend';
import { buyerDatabase, orderFromRow, orderQueries, ordersLive, toDevice } from '@/lib/catalogue';
import type { Quote } from '@/lib/pricing';
import { findVendor } from '@/store/catalogue';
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
  /** Why it was refunded: a broken seal at the door, Campus Hub support stepping in (ops console), or the store declining it. */
  issue?: 'seal_broken' | 'ops_refund' | 'declined';
  /** Live mode: the order's database id (the server actions take it; `id` is the number on the bag). */
  dbId?: string;
  /** Live mode: the runner taking it, from the database. */
  liveRunner?: RunnerProfile;
};

type NewOrder = Omit<Order, 'id' | 'code' | 'status' | 'history' | 'createdAt'>;

type OrdersState = {
  orders: Order[];
  place: (order: NewOrder) => string;
  advance: (id: string) => void;
  rate: (id: string, stars: number) => void;
  assignRunner: (id: string, runnerId: string) => void;
  arrive: (id: string) => void;
  /** The student scanned the seal (or gave the code) and it was intact: releases vendor and runner pay. False if it couldn't be saved. */
  confirmDelivery: (id: string) => Promise<boolean>;
  /** The student refused a bag whose seal was broken or missing: full refund, runner suspended for review. False if it couldn't be saved. */
  refuseDelivery: (id: string) => Promise<boolean>;
  /** Campus Hub support refunds an order in full (late, wrong item, charged twice…). Nobody is paid. */
  refund: (id: string) => void;
  rateRunner: (id: string, stars: number, tags: string[]) => void;
  /** Live mode: reloads the buyer's orders from the database. */
  sync: () => Promise<void>;
  /** Live mode: loads one order (just paid for, or opened from a notification) and returns its app id. */
  fetchOrder: (dbId: string) => Promise<string | null>;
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
    service: 100,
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

/** Live mode: an order the database knows, so the server actions apply. */
const onServer = (o: Order | undefined): o is Order & { dbId: string } => ordersLive && !!o?.dbId;

/** Bumped by every live change made here, so a load that started before it doesn't undo it. */
let edits = 0;
let writing = 0;
async function write(job: () => Promise<void>) {
  edits++;
  writing++;
  try {
    await job();
  } finally {
    writing--;
    edits++;
  }
}

function saveRating(dbId: string, change: { rating?: number; runner_rating?: number; runner_tags?: string[] }) {
  void write(async () => {
    const { db } = await buyerDatabase();
    await orderQueries.rate(db, dbId, change);
  }).catch(() => toast('Couldn’t save your rating. Try again.', '⚠️'));
}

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
    orders: isLive ? [] : [seed],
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
    rate: (id, stars) => {
      const order = patch(id, (o) => ({ ...o, rating: stars }));
      if (onServer(order)) saveRating(order.dbId, { rating: stars });
    },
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
    confirmDelivery: async (id) => {
      const order = get().orders.find((o) => o.id === id);
      if (!order || order.status !== 'on_the_way') return false;
      if (!onServer(order)) {
        get().advance(id);
        return true;
      }
      // The seal the student scanned (or checked by eye before giving their code) is the one on the order.
      try {
        await write(async () => orderQueries.confirmDelivery((await buyerDatabase()).db, order.dbId, order.seal ?? ''));
      } catch {
        return false;
      }
      patch(id, (o) => ({ ...o, status: 'delivered', history: { ...o.history, delivered: Date.now() } }));
      void get().sync().catch(() => undefined);
      return true;
    },
    refuseDelivery: async (id) => {
      const refused = (o: Order): Order => ({ ...o, status: 'refunded', issue: 'seal_broken', history: { ...o.history, refunded: Date.now() } });
      const current = get().orders.find((o) => o.id === id);
      if (!onServer(current)) {
        const order = patch(id, refused);
        if (order) notifyOrder(order);
        return true;
      }
      // The server refunds in full, pays nobody and files the report for the safety team.
      try {
        await write(async () => orderQueries.refuseDelivery((await buyerDatabase()).db, current.dbId));
      } catch {
        return false;
      }
      patch(id, refused);
      void get().sync().catch(() => undefined);
      return true;
    },
    refund: (id) => {
      const order = patch(id, (o) => ({ ...o, status: 'refunded', issue: 'ops_refund', history: { ...o.history, refunded: Date.now() } }));
      if (order) notifyOrder(order);
    },
    rateRunner: (id, stars, tags) => {
      const order = patch(id, (o) => ({ ...o, runnerRating: stars, runnerTags: tags }));
      if (onServer(order)) saveRating(order.dbId, { runner_rating: stars, runner_tags: tags });
    },
    sync: async () => {
      if (!ordersLive) return;
      const { db, userId } = await buyerDatabase();
      if (!userId) return;
      const startedAt = edits;
      const rows = await orderQueries.buyerOrders(db, userId);
      if (startedAt !== edits || writing > 0) return;
      set({ orders: rows.map((r) => orderFromRow(r, toDevice)).filter((o): o is Order => o !== null) });
    },
    fetchOrder: async (dbId) => {
      if (!ordersLive) return null;
      const { db } = await buyerDatabase();
      const row = await orderQueries.buyerOrder(db, dbId);
      const order = row ? orderFromRow(row, toDevice) : null;
      if (!order) return null;
      set((s) => ({ orders: [order, ...s.orders.filter((o) => o.dbId !== order.dbId)] }));
      return order.id;
    },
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
  const vendor = findVendor(o.vendorId);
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
