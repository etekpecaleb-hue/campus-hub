import { create } from 'zustand';

import { toast } from '@/components/ui/toast';
import { BUSINESS_VENDOR_ID, customers, type AdPlanId } from '@/data/business';
import type { RunnerProfile } from '@/data/runners';
import { vendorById, type MenuItem, type MenuSection, type Vendor } from '@/data/vendors';
import { isLive } from '@/lib/backend';
import {
  CatalogueError,
  catalogueWriter,
  dbVendorId,
  isProductPhotoRef,
  orderQueries,
  ordersLive,
  toDevice,
  vendorDatabase,
  vendorOrderFromRow,
  type CatalogueWriter,
  type DbOrderStatus,
} from '@/lib/catalogue';
import { DEFAULT_HOURS, FALLBACK_HOURS, type DayHours, type DayKey, type WeeklyHours } from '@/lib/hours';
import { sealFor } from '@/lib/seals';
import { businessVendorId, findVendor, useCatalogue, writeThrough } from '@/store/catalogue';

/**
 * Pickups: ready → completed when the vendor enters the student's code.
 * Deliveries: ready → with_runner (bag sealed and handed over, no code) → completed when the student
 * scans the intact seal (or gives their code) — that one confirmation pays the vendor and the runner together.
 */
export type VendorOrderStatus = 'new' | 'preparing' | 'ready' | 'with_runner' | 'completed' | 'declined';

export type StaffRole = 'Cashier' | 'Kitchen' | 'Manager';
/** Someone invited to help run the store; they join with a code sent by SMS. */
export type StaffInvite = { id: string; name: string; phone: string; role: StaffRole };

export type VendorOrder = {
  id: string;
  /** The student's pickup code (prototype only: live, only the student can read it). */
  code: string;
  customer: { name: string; hostel: string };
  lines: { name: string; emoji: string; qty: number; price: number }[];
  total: number;
  fulfillment: 'pickup' | 'delivery';
  schedule?: string;
  note?: string;
  placedAt: number;
  status: VendorOrderStatus;
  /** Live mode: the order's database id and status, the seal on its bag and the runner taking it. */
  dbId?: string;
  dbStatus?: DbOrderStatus;
  seal?: string;
  runner?: RunnerProfile;
};

export type PickupResult = 'done' | 'wrong_code' | 'failed';

const min = (m: number) => Date.now() - m * 60_000;
const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

const seed: VendorOrder[] = [
  {
    id: 'CH-4821',
    code: '4829',
    customer: { name: 'Ngozi E.', hostel: 'Hostel B' },
    lines: [
      { name: 'Jollof Rice & Chicken', emoji: '🍛', qty: 2, price: 2500 },
      { name: 'Dodo (Fried Plantain)', emoji: '🍌', qty: 1, price: 500 },
    ],
    total: 5500,
    fulfillment: 'delivery',
    placedAt: min(1),
    status: 'new',
    note: 'Extra pepper please 🌶️',
  },
  {
    id: 'CH-4818',
    code: '1173',
    customer: { name: 'Chidi O.', hostel: 'Faculty of Science' },
    lines: [{ name: 'Ofada Rice & Ayamase', emoji: '🌶️', qty: 1, price: 2800 }],
    total: 2800,
    fulfillment: 'pickup',
    schedule: 'Pre-order · 1:55 PM (after CSC 301)',
    placedAt: min(4),
    status: 'new',
  },
  {
    id: 'CH-4812',
    code: '6620',
    customer: { name: 'Zainab B.', hostel: 'Hostel C' },
    lines: [
      { name: 'Amala, Ewedu & Gbegiri', emoji: '🥣', qty: 1, price: 1800 },
      { name: 'Zobo (50cl)', emoji: '🧃', qty: 2, price: 500 },
    ],
    total: 2800,
    fulfillment: 'delivery',
    placedAt: min(9),
    status: 'preparing',
  },
  {
    id: 'CH-4809',
    code: '3054',
    customer: { name: 'Seyi B.', hostel: 'Hostel A · Block A' },
    lines: [{ name: 'Fried Rice & Turkey', emoji: '🍗', qty: 1, price: 3200 }],
    total: 3200,
    fulfillment: 'pickup',
    placedAt: min(14),
    status: 'preparing',
  },
  {
    id: 'CH-4803',
    code: '9981',
    customer: { name: 'Ada N.', hostel: 'Library' },
    lines: [
      { name: 'Pounded Yam & Egusi', emoji: '🍲', qty: 1, price: 2400 },
      { name: 'Moi Moi', emoji: '🫔', qty: 1, price: 600 },
    ],
    total: 3000,
    fulfillment: 'pickup',
    placedAt: min(22),
    status: 'ready',
  },
  ...['Tunde A.', 'Tobi A.', 'Ngozi E.', 'Chidi O.'].map((name, i) => ({
    id: `CH-47${90 - i}`,
    code: digits(4),
    customer: { name, hostel: 'Hostel A' },
    lines: [{ name: 'Jollof Rice & Chicken', emoji: '🍛', qty: 1 + (i % 2), price: 2500 }],
    total: 2500 * (1 + (i % 2)),
    fulfillment: (i % 2 ? 'delivery' : 'pickup') as 'pickup' | 'delivery',
    placedAt: min(60 + i * 45),
    status: 'completed' as const,
  })),
];

// ── Live mode ────────────────────────────────────────────────────────────────────────────────
// The dashboard edits the catalogue itself: each change shows at once (every screen reads the
// catalogue store) and is saved under the member's role. A refusal or a failed save reloads the
// catalogue, which puts the change back, and says so. The edit maps below stay empty, except
// photos that aren't uploads (a picture only on this device; uploads are saved, see setPhoto).

/** The store this dashboard runs, as the catalogue has it. */
function myStore(): Vendor | undefined {
  const id = businessVendorId();
  return id ? findVendor(id) : undefined;
}

/** Runs a dashboard change against the live store (nothing until the store has loaded). */
function liveEdit(change: (writer: CatalogueWriter, store: Vendor) => void) {
  const store = myStore();
  if (catalogueWriter && store) change(catalogueWriter, store);
}

const itemIn = (store: Vendor, itemId: string) => store.menu.flatMap((s) => s.items).find((i) => i.id === itemId);

function patchItem(vendorId: string, itemId: string, change: (item: MenuItem) => MenuItem) {
  useCatalogue.getState().patchVendor(vendorId, (v) => ({
    ...v,
    menu: v.menu.map((s) => (s.items.some((i) => i.id === itemId) ? { ...s, items: s.items.map((i) => (i.id === itemId ? change(i) : i)) } : s)),
  }));
}

function save(job: () => Promise<unknown>) {
  void writeThrough(job).catch((e: unknown) => {
    const refused = e instanceof CatalogueError && e.code === 'not_allowed';
    toast(refused ? 'Your role in this store can’t change that. Ask the owner.' : 'Couldn’t save that change. Check your connection.', '⚠️');
  });
}

function saveHours(vendorId: string, change: (hours: WeeklyHours) => WeeklyHours) {
  liveEdit((writer) => {
    const hours = change(useCatalogue.getState().hours[vendorId] ?? FALLBACK_HOURS);
    useCatalogue.getState().patchHours(vendorId, hours);
    save(() => writer.setHours(vendorId, hours));
  });
}

/** The database steps that take an order from where it is to what the dashboard asked for. */
type Step = 'accepted' | 'preparing' | 'ready';
const PATH: Step[] = ['accepted', 'preparing', 'ready'];
const RANK: Partial<Record<DbOrderStatus, number>> = { placed: 0, accepted: 1, preparing: 2, ready: 3 };
const TARGET: Partial<Record<VendorOrderStatus, number>> = { preparing: 2, ready: 3 };
function stepsTo(from: DbOrderStatus | undefined, to: VendorOrderStatus): (Step | 'cancelled')[] {
  if (to === 'declined') return from === 'placed' ? ['cancelled'] : [];
  const at = from ? (RANK[from] ?? PATH.length) : PATH.length;
  return PATH.slice(at, TARGET[to] ?? 0);
}

/** The prototype's Eba starts the day sold out; live stores keep sold-out on the product. */
const sampleSoldOut: Record<string, boolean> = isLive ? {} : { 'ib-eba': true };

/** Bumped by every order change made here, so a load that started before it doesn't undo it. */
let orderEdits = 0;
let stepping = 0;

type BusinessState = {
  orders: VendorOrder[];
  /** Live mode: the store whose orders are loaded (null until the first load). */
  ordersFor: string | null;
  storeOpen: boolean;
  busy: boolean;
  /**
   * The vendor's edits to their storefront, layered over the menu data (see lib/store-menu).
   * Students see them straight away in the market, store page, product page and cart.
   */
  /** Item ids marked sold out today. */
  soldOut: Record<string, boolean>;
  prices: Record<string, number>;
  /** Struck-through "was" prices; null removes a discount the item came with. */
  oldPrices: Record<string, number | null>;
  /** Units left for counted items (packaged goods); 0 sells out. */
  stock: Record<string, number>;
  /** Cover photo added from the dashboard. */
  photos: Record<string, string>;
  /** Section title → market shelf, when the vendor moves a section. */
  sectionShelves: Record<string, string>;
  /** Shelves the vendor added (their items arrive through extraItems). */
  extraSections: MenuSection[];
  extraItems: { item: MenuItem; section: string }[];
  adPlan: AdPlanId | null;
  boosts: { itemName: string; days: number }[];
  /** Weekly opening hours shown to students (prototype; live, they're in the catalogue). */
  hours: WeeklyHours;
  setDay: (day: DayKey, patch: Partial<DayHours>) => void;
  /** Copy one day's hours onto other days. */
  copyDay: (from: DayKey, to: DayKey[]) => void;
  /** Moves an order on. `seal`: live deliveries in sticker mode, the number on the sticker the store scanned at "Mark ready". */
  setStatus: (id: string, status: VendorOrderStatus, seal?: string) => void;
  /** Delivery handed to the runner; in the prototype the student "confirms" a few seconds later. Live, the runner's seal scan does this. */
  handToRunner: (id: string, onDelivered: (order: VendorOrder) => void) => void;
  /** At the counter: the student's code completes a pickup and releases the money. */
  collectPickup: (id: string, code: string) => Promise<PickupResult>;
  /** Live mode: reloads the store's orders from the database. */
  syncOrders: () => Promise<void>;
  toggleOpen: () => void;
  toggleBusy: () => void;
  toggleSoldOut: (itemId: string) => void;
  setPrice: (itemId: string, price: number) => void;
  setOldPrice: (itemId: string, price: number | null) => void;
  setStock: (itemId: string, units: number) => void;
  setPhoto: (itemId: string, photo: string) => void;
  moveSection: (title: string, shelf: string) => void;
  addSection: (title: string, shelf: string) => void;
  addItem: (item: MenuItem, section: string) => void;
  setAdPlan: (plan: AdPlanId | null) => void;
  addBoost: (itemName: string, days: number) => void;
  staffInvites: StaffInvite[];
  inviteStaff: (invite: Omit<StaffInvite, 'id'>) => void;
  /** Simulates a student placing an order (prototype heartbeat; nothing in live mode). */
  simulateOrder: () => VendorOrder | null;
  /** Mirrors an order the student placed in the student app (while orders aren't live). */
  receive: (order: VendorOrder) => void;
};

export const useBusiness = create<BusinessState>((set, get) => ({
  orders: isLive ? [] : seed,
  ordersFor: null,
  storeOpen: true,
  busy: false,
  soldOut: sampleSoldOut,
  prices: {},
  oldPrices: {},
  stock: {},
  photos: {},
  sectionShelves: {},
  extraSections: [],
  extraItems: [],
  adPlan: 'boost',
  boosts: [],
  hours: DEFAULT_HOURS[BUSINESS_VENDOR_ID],
  setDay: (day, patch) => {
    if (isLive) {
      const id = businessVendorId();
      if (id) saveHours(id, (hours) => ({ ...hours, [day]: { ...hours[day], ...patch } }));
      return;
    }
    set((s) => ({ hours: { ...s.hours, [day]: { ...s.hours[day], ...patch } } }));
  },
  copyDay: (from, to) => {
    const copy = (hours: WeeklyHours) => {
      const next = { ...hours };
      for (const d of to) next[d] = { ...hours[from] };
      return next;
    };
    if (isLive) {
      const id = businessVendorId();
      if (id) saveHours(id, copy);
      return;
    }
    set((s) => ({ hours: copy(s.hours) }));
  },
  setStatus: (id, status, seal) => {
    const before = get().orders.find((o) => o.id === id);
    orderEdits++;
    set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, status, ...(seal ? { seal } : {}) } : o)) }));
    if (!ordersLive || !before?.dbId) return;
    const { dbId, fulfillment } = before;
    const steps = stepsTo(before.dbStatus, status);
    if (!steps.length) return;
    stepping++;
    void (async () => {
      const db = await vendorDatabase();
      // A delivery is sealed when it's ready: the runner and the student scan this number
      // (lib/seals: the order number's seal, or the real sticker in sticker mode).
      for (const step of steps) await orderQueries.vendorStep(db, dbId, step, step === 'ready' && fulfillment === 'delivery' ? (seal ?? sealFor(id)) : undefined);
    })()
      .catch(() => toast(`Couldn’t update ${id}. Check your connection.`, '⚠️'))
      .finally(() => {
        stepping--;
        orderEdits++;
        void get().syncOrders();
      });
  },
  handToRunner: (id, onDelivered) => {
    if (ordersLive) return;
    get().setStatus(id, 'with_runner');
    setTimeout(() => {
      const order = get().orders.find((o) => o.id === id);
      if (order?.status !== 'with_runner') return;
      get().setStatus(id, 'completed');
      onDelivered(order);
    }, 8000);
  },
  collectPickup: async (id, code) => {
    const order = get().orders.find((o) => o.id === id);
    if (!order) return 'failed';
    if (!ordersLive || !order.dbId) {
      if (code !== order.code) return 'wrong_code';
      get().setStatus(id, 'completed');
      return 'done';
    }
    try {
      await orderQueries.collectPickup(await vendorDatabase(), order.dbId, code);
    } catch (e) {
      return e instanceof Error && e.message.startsWith('wrong_code') ? 'wrong_code' : 'failed';
    }
    orderEdits++;
    set((s) => ({ orders: s.orders.map((o): VendorOrder => (o.id === id ? { ...o, status: 'completed', dbStatus: 'collected' } : o)) }));
    void get().syncOrders();
    return 'done';
  },
  syncOrders: async () => {
    const appId = ordersLive ? businessVendorId() : null;
    const storeId = appId ? dbVendorId(appId) : null;
    if (!storeId) return;
    const startedAt = orderEdits;
    const rows = await orderQueries.vendorOrders(await vendorDatabase(), storeId);
    // A change made here while loading: its own reload follows, so don't undo it with this one.
    if (startedAt !== orderEdits || stepping > 0) return;
    const orders = rows.map((r) => vendorOrderFromRow(r, toDevice)).filter((o): o is VendorOrder => o !== null);
    set({ orders, ordersFor: storeId });
  },
  toggleOpen: () => {
    if (isLive)
      return liveEdit((writer, store) => {
        const isOpen = !store.isOpen;
        useCatalogue.getState().patchVendor(store.id, (v) => ({ ...v, isOpen }));
        save(() => writer.updateStore(store.id, { isOpen }));
      });
    set((s) => ({ storeOpen: !s.storeOpen }));
  },
  toggleBusy: () => {
    if (isLive)
      return liveEdit((writer, store) => {
        const busy = !store.busy;
        useCatalogue.getState().patchVendor(store.id, (v) => ({ ...v, busy }));
        save(() => writer.updateStore(store.id, { busy }));
      });
    set((s) => ({ busy: !s.busy }));
  },
  toggleSoldOut: (itemId) => {
    if (isLive)
      return liveEdit((writer, store) => {
        const item = itemIn(store, itemId);
        if (!item) return;
        const soldOut = !item.soldOut;
        patchItem(store.id, itemId, (i) => ({ ...i, soldOut }));
        save(() => writer.updateProduct(itemId, { soldOut }));
      });
    set((s) => ({ soldOut: { ...s.soldOut, [itemId]: !s.soldOut[itemId] } }));
  },
  setPrice: (itemId, price) => {
    if (isLive)
      return liveEdit((writer, store) => {
        patchItem(store.id, itemId, (i) => ({ ...i, price }));
        save(() => writer.updateProduct(itemId, { price }));
      });
    set((s) => ({ prices: { ...s.prices, [itemId]: price } }));
  },
  setOldPrice: (itemId, price) => {
    if (isLive)
      return liveEdit((writer, store) => {
        patchItem(store.id, itemId, (i) => ({ ...i, oldPrice: price ?? undefined }));
        save(() => writer.updateProduct(itemId, { oldPrice: price }));
      });
    set((s) => ({ oldPrices: { ...s.oldPrices, [itemId]: price } }));
  },
  setStock: (itemId, units) => {
    const stock = Math.max(0, units);
    if (isLive)
      // The database marks an item sold out when orders use up its stock, so restocking puts it back on sale.
      return liveEdit((writer, store) => {
        patchItem(store.id, itemId, (i) => ({ ...i, stock, soldOut: stock === 0 }));
        save(() => writer.updateProduct(itemId, { stock, soldOut: stock === 0 }));
      });
    set((s) => ({ stock: { ...s.stock, [itemId]: stock } }));
  },
  setPhoto: (itemId, photo) => {
    // Live: an uploaded photo (the reference media.upload returns) is saved with the product, in
    // front of its other uploads. Any other picture stays on this device, as in the prototype.
    if (isLive && isProductPhotoRef(photo))
      return liveEdit((writer, store) => {
        const photos = [photo, ...(itemIn(store, itemId)?.photos ?? []).filter((p) => p !== photo && isProductPhotoRef(p))];
        patchItem(store.id, itemId, (i) => ({ ...i, photos }));
        save(() => writer.updateProduct(itemId, { photos }));
      });
    set((s) => ({ photos: { ...s.photos, [itemId]: photo } }));
  },
  moveSection: (title, shelf) => {
    if (isLive)
      return liveEdit((writer, store) => {
        useCatalogue.getState().patchVendor(store.id, (v) => ({ ...v, menu: v.menu.map((s) => (s.title === title ? { ...s, shelf } : s)) }));
        save(() => writer.moveSection(store.id, title, shelf));
      });
    set((s) => ({ sectionShelves: { ...s.sectionShelves, [title]: shelf } }));
  },
  addSection: (title, shelf) => {
    if (isLive)
      return liveEdit((writer, store) => {
        useCatalogue.getState().patchVendor(store.id, (v) => ({ ...v, menu: [...v.menu, { title, shelf, items: [] }] }));
        save(() => writer.addSection(store.id, title, shelf));
      });
    set((s) => ({ extraSections: [...s.extraSections, { title, shelf, items: [] }] }));
  },
  addItem: (item, section) => {
    if (isLive)
      // Shows under a temporary id until the reload brings the database's.
      return liveEdit((writer, store) => {
        useCatalogue.getState().patchVendor(store.id, (v) => ({ ...v, menu: v.menu.map((s) => (s.title === section ? { ...s, items: [...s.items, item] } : s)) }));
        save(() => writer.addProduct(store.id, section, item));
      });
    set((s) => ({ extraItems: [...s.extraItems, { item, section }] }));
  },
  setAdPlan: (adPlan) => set({ adPlan }),
  addBoost: (itemName, days) => set((s) => ({ boosts: [...s.boosts, { itemName, days }] })),
  staffInvites: [],
  inviteStaff: (invite) => set((s) => ({ staffInvites: [...s.staffInvites, { ...invite, id: `inv-${s.staffInvites.length + 1}` }] })),
  simulateOrder: () => {
    if (isLive || !get().storeOpen) return null;
    const vendor = vendorById(BUSINESS_VENDOR_ID)!;
    const soldOut = get().soldOut;
    const items = vendor.menu.flatMap((sec) => sec.items).filter((i) => !i.soldOut && !soldOut[i.id]);
    const pick = items[Math.floor(Math.random() * Math.min(items.length, 6))];
    if (!pick) return null;
    // A different item, so one order never lists the same thing twice.
    const extra = items.find((i) => i.price <= 600 && i.id !== pick.id);
    const lines = [{ name: pick.name, emoji: pick.emoji, qty: 1 + Math.floor(Math.random() * 2), price: get().prices[pick.id] ?? pick.price }];
    if (extra && Math.random() > 0.5) lines.push({ name: extra.name, emoji: extra.emoji, qty: 1, price: extra.price });
    const order: VendorOrder = {
      id: `CH-${digits(4)}`,
      code: digits(4),
      customer: customers[Math.floor(Math.random() * customers.length)],
      lines,
      total: lines.reduce((n, l) => n + l.qty * l.price, 0),
      fulfillment: Math.random() > 0.5 ? 'delivery' : 'pickup',
      placedAt: Date.now(),
      status: 'new',
    };
    set((s) => ({ orders: [order, ...s.orders] }));
    return order;
  },
  receive: (order) => set((s) => (s.orders.some((o) => o.id === order.id) ? s : { orders: [order, ...s.orders] })),
}));
