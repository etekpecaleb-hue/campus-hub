import { create } from 'zustand';

import { BUSINESS_VENDOR_ID, customers, type AdPlanId } from '@/data/business';
import { vendorById, type MenuItem, type MenuSection } from '@/data/vendors';
import { DEFAULT_HOURS, type DayHours, type DayKey, type WeeklyHours } from '@/lib/hours';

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
  code: string;
  customer: { name: string; hostel: string };
  lines: { name: string; emoji: string; qty: number; price: number }[];
  total: number;
  fulfillment: 'pickup' | 'delivery';
  schedule?: string;
  note?: string;
  placedAt: number;
  status: VendorOrderStatus;
};

const min = (m: number) => Date.now() - m * 60_000;
const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

const seed: VendorOrder[] = [
  {
    id: 'CH-4821',
    code: '4829',
    customer: { name: 'Ngozi E.', hostel: 'Kuti Hall' },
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
    customer: { name: 'Zainab B.', hostel: 'Bello Hall' },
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
    customer: { name: 'Seyi B.', hostel: 'Amina Hall · Block A' },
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
    customer: { name, hostel: 'Amina Hall' },
    lines: [{ name: 'Jollof Rice & Chicken', emoji: '🍛', qty: 1 + (i % 2), price: 2500 }],
    total: 2500 * (1 + (i % 2)),
    fulfillment: (i % 2 ? 'delivery' : 'pickup') as 'pickup' | 'delivery',
    placedAt: min(60 + i * 45),
    status: 'completed' as const,
  })),
];

type BusinessState = {
  orders: VendorOrder[];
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
  /** Weekly opening hours shown to students. */
  hours: WeeklyHours;
  setDay: (day: DayKey, patch: Partial<DayHours>) => void;
  /** Copy one day's hours onto other days. */
  copyDay: (from: DayKey, to: DayKey[]) => void;
  setStatus: (id: string, status: VendorOrderStatus) => void;
  /** Delivery handed to the runner; in the prototype the student "confirms" a few seconds later. */
  handToRunner: (id: string, onDelivered: (order: VendorOrder) => void) => void;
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
  /** Simulates a student placing an order (prototype heartbeat). */
  simulateOrder: () => VendorOrder | null;
  /** Mirrors an order the student placed in the student app. */
  receive: (order: VendorOrder) => void;
};

export const useBusiness = create<BusinessState>((set, get) => ({
  orders: seed,
  storeOpen: true,
  busy: false,
  soldOut: { 'ib-eba': true },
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
  setDay: (day, patch) => set((s) => ({ hours: { ...s.hours, [day]: { ...s.hours[day], ...patch } } })),
  copyDay: (from, to) =>
    set((s) => {
      const next = { ...s.hours };
      for (const d of to) next[d] = { ...s.hours[from] };
      return { hours: next };
    }),
  setStatus: (id, status) => set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, status } : o)) })),
  handToRunner: (id, onDelivered) => {
    get().setStatus(id, 'with_runner');
    setTimeout(() => {
      const order = get().orders.find((o) => o.id === id);
      if (order?.status !== 'with_runner') return;
      get().setStatus(id, 'completed');
      onDelivered(order);
    }, 8000);
  },
  toggleOpen: () => set((s) => ({ storeOpen: !s.storeOpen })),
  toggleBusy: () => set((s) => ({ busy: !s.busy })),
  toggleSoldOut: (itemId) => set((s) => ({ soldOut: { ...s.soldOut, [itemId]: !s.soldOut[itemId] } })),
  setPrice: (itemId, price) => set((s) => ({ prices: { ...s.prices, [itemId]: price } })),
  setOldPrice: (itemId, price) => set((s) => ({ oldPrices: { ...s.oldPrices, [itemId]: price } })),
  setStock: (itemId, units) => set((s) => ({ stock: { ...s.stock, [itemId]: Math.max(0, units) } })),
  setPhoto: (itemId, photo) => set((s) => ({ photos: { ...s.photos, [itemId]: photo } })),
  moveSection: (title, shelf) => set((s) => ({ sectionShelves: { ...s.sectionShelves, [title]: shelf } })),
  addSection: (title, shelf) => set((s) => ({ extraSections: [...s.extraSections, { title, shelf, items: [] }] })),
  addItem: (item, section) => set((s) => ({ extraItems: [...s.extraItems, { item, section }] })),
  setAdPlan: (adPlan) => set({ adPlan }),
  addBoost: (itemName, days) => set((s) => ({ boosts: [...s.boosts, { itemName, days }] })),
  staffInvites: [],
  inviteStaff: (invite) => set((s) => ({ staffInvites: [...s.staffInvites, { ...invite, id: `inv-${s.staffInvites.length + 1}` }] })),
  simulateOrder: () => {
    if (!get().storeOpen) return null;
    const vendor = vendorById(BUSINESS_VENDOR_ID)!;
    const soldOut = get().soldOut;
    const items = vendor.menu.flatMap((sec) => sec.items).filter((i) => !i.soldOut && !soldOut[i.id]);
    const pick = items[Math.floor(Math.random() * Math.min(items.length, 6))];
    const extra = items.find((i) => i.price <= 600);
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
