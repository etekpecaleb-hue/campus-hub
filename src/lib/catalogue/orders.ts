/**
 * Live orders and tickets: database rows → the app's shapes (pure, tested in orders.test.ts), and
 * the queries and server actions behind them. The app's order id is the order number on the bag
 * (`CH-2291`, orders.code); the database uuid rides along as `dbId` for the server actions.
 *
 * Status, database → app:
 *   pending_payment: not shown (nothing was paid yet)
 *   expired: not shown either (never paid; it stopped holding stock after the campus's hold time)
 *   delivery `ready` (sealed, waiting for a runner): the student still sees "Preparing"
 *   `cancelled` (the store declined a paid order): refunded, issue `declined`
 * and for the vendor dashboard: placed → new; accepted, preparing → preparing; on_the_way →
 * with_runner; delivered, collected → completed; cancelled, refunded → declined.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import type { RunnerProfile } from '../../data/runners';
import type { Fulfillment } from '../../data/vendors';
import type { VendorOrder, VendorOrderStatus } from '../../store/business';
import type { Ticket } from '../../store/events';
import type { Order, OrderStatus, PaymentMethod, RunnerChoice } from '../../store/orders';
import { appEventId, appProductId, appTier, appVendorId } from './ids';
import { toNaira } from './rows';

export type DbOrderStatus = 'pending_payment' | 'placed' | 'accepted' | 'preparing' | 'ready' | 'on_the_way' | 'delivered' | 'collected' | 'refunded' | 'cancelled' | 'expired';

type Person = { first_name: string; last_name: string; avatar_url?: string | null };
export type RunnerRow = { user_id: string; tier: string; rating: number | string; drops: number; incidents: number; profile?: Person | null };
export type OrderLineRow = { line_no: number; product_id: string | null; name: string; emoji: string | null; unit_price_kobo: number | string; qty: number };
export type OrderRow = {
  id: string;
  code: string;
  vendor_id: string;
  buyer_id?: string;
  fulfillment: Fulfillment;
  drop_spot_id: string | null;
  schedule_label: string;
  payment_method: PaymentMethod;
  status: DbOrderStatus;
  subtotal_kobo: number | string;
  delivery_base_kobo: number | string;
  delivery_kobo: number | string;
  service_kobo: number | string;
  total_kobo: number | string;
  promo_free_delivery: boolean;
  runner_choice: RunnerChoice;
  runner_id: string | null;
  seal_no: string | null;
  arrived_at: string | null;
  rating: number | null;
  runner_rating: number | null;
  runner_tags: string[] | null;
  issue: 'seal_broken' | 'ops_refund' | null;
  created_at: string;
  order_lines?: OrderLineRow[] | null;
  order_events?: { status: DbOrderStatus; at: string }[] | null;
  /** Only the buyer can read it (row-level security): null for the store. */
  order_secrets?: { pickup_code: string } | { pickup_code: string }[] | null;
  runner?: RunnerRow | null;
  buyer?: Person | null;
  drop_spot?: { label: string } | null;
};
export type TicketRow = {
  id: string;
  event_id: string;
  tier_id: string;
  qty: number;
  code: string;
  total_kobo: number | string;
  status: 'pending_payment' | 'valid' | 'used' | 'refunded' | 'expired' | 'cancelled';
  bought_at: string;
  holder?: Person | null;
};

/** Server time (ms) → the device-clock ms the app stores (lib/clock → fromServer). */
type ToDevice = (serverMs: number) => number;

const shortName = (p?: Person | null) => (p ? `${p.first_name} ${p.last_name.slice(0, 1)}${p.last_name ? '.' : ''}`.trim() : '');
const initialsOf = (p?: Person | null) => (p ? `${p.first_name.slice(0, 1)}${p.last_name.slice(0, 1)}`.toUpperCase() : '?');

export function appOrderStatus(status: DbOrderStatus, fulfillment: Fulfillment): OrderStatus | null {
  switch (status) {
    case 'pending_payment':
    case 'expired':
      return null;
    case 'cancelled':
      return 'refunded';
    case 'ready':
      return fulfillment === 'delivery' ? 'preparing' : 'ready';
    default:
      return status;
  }
}

export function vendorOrderStatus(status: DbOrderStatus): VendorOrderStatus | null {
  switch (status) {
    case 'pending_payment':
    case 'expired':
      return null;
    case 'placed':
      return 'new';
    case 'accepted':
    case 'preparing':
      return 'preparing';
    case 'ready':
      return 'ready';
    case 'on_the_way':
      return 'with_runner';
    case 'delivered':
    case 'collected':
      return 'completed';
    default:
      return 'declined';
  }
}

/** The runner on an order, shaped like the prototype's runners for RunnerCard and RunnerBadge. */
export function runnerFromRow(r: RunnerRow): RunnerProfile {
  return {
    id: r.user_id,
    name: shortName(r.profile) || 'Your runner',
    initials: initialsOf(r.profile),
    ...(r.profile?.avatar_url ? { photo: r.profile.avatar_url } : {}),
    gradient: 'coral',
    detail: 'Verified student runner',
    rating: Number(r.rating),
    drops: r.drops,
    incidents: r.incidents,
    minutesAway: 0,
  };
}

const linesOf = (row: OrderRow) => [...(row.order_lines ?? [])].sort((a, b) => a.line_no - b.line_no);

/** The buyer's order (student or staff). Null while it waits for payment. */
export function orderFromRow(row: OrderRow, toDevice: ToDevice): Order | null {
  const status = appOrderStatus(row.status, row.fulfillment);
  if (!status) return null;
  const secret = Array.isArray(row.order_secrets) ? row.order_secrets[0] : row.order_secrets;
  const history: Partial<Record<OrderStatus, number>> = {};
  for (const e of [...(row.order_events ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const s = appOrderStatus(e.status, row.fulfillment);
    if (s && history[s] == null) history[s] = toDevice(Date.parse(e.at));
  }
  const deliveryBase = toNaira(row.delivery_base_kobo);
  const delivery = toNaira(row.delivery_kobo);
  const order: Order = {
    id: row.code,
    dbId: row.id,
    code: secret?.pickup_code ?? '',
    vendorId: appVendorId(row.vendor_id),
    lines: linesOf(row).map((l) => ({
      itemId: l.product_id ? appProductId(l.product_id) : `line-${l.line_no}`,
      name: l.name,
      emoji: l.emoji ?? '🛍️',
      price: toNaira(l.unit_price_kobo),
      qty: l.qty,
    })),
    fulfillment: row.fulfillment,
    scheduleLabel: row.schedule_label,
    payment: row.payment_method,
    quote: {
      subtotal: toNaira(row.subtotal_kobo),
      deliveryBase,
      delivery,
      promoFreeDelivery: row.promo_free_delivery,
      service: toNaira(row.service_kobo),
      total: toNaira(row.total_kobo),
      savings: deliveryBase - delivery,
    },
    status,
    history,
    createdAt: toDevice(Date.parse(row.created_at)),
    runnerChoice: row.runner_choice,
  };
  if (row.drop_spot_id) order.dropSpotId = row.drop_spot_id;
  if (row.rating != null) order.rating = row.rating;
  if (row.runner_id) order.runnerId = row.runner_id;
  if (row.runner) order.liveRunner = runnerFromRow(row.runner);
  if (row.seal_no) order.seal = row.seal_no;
  if (row.arrived_at) order.arrivedAt = toDevice(Date.parse(row.arrived_at));
  if (row.runner_rating != null) order.runnerRating = row.runner_rating;
  if (row.runner_tags) order.runnerTags = row.runner_tags;
  if (row.issue) order.issue = row.issue;
  else if (row.status === 'cancelled') order.issue = 'declined';
  return order;
}

/** The store's view of an order: first name and initial, where it goes, what's in it. Never the pickup code. */
export function vendorOrderFromRow(row: OrderRow, toDevice: ToDevice): VendorOrder | null {
  const status = vendorOrderStatus(row.status);
  if (!status) return null;
  const order: VendorOrder = {
    id: row.code,
    dbId: row.id,
    dbStatus: row.status,
    code: '',
    customer: { name: shortName(row.buyer) || 'Customer', hostel: row.drop_spot?.label ?? (row.fulfillment === 'pickup' ? 'Pickup at the counter' : '') },
    lines: linesOf(row).map((l) => ({ name: l.name, emoji: l.emoji ?? '🛍️', qty: l.qty, price: toNaira(l.unit_price_kobo) })),
    total: toNaira(row.subtotal_kobo),
    fulfillment: row.fulfillment,
    placedAt: toDevice(Date.parse(row.created_at)),
    status,
  };
  if (row.schedule_label && row.schedule_label !== 'ASAP') order.schedule = row.schedule_label;
  if (row.seal_no) order.seal = row.seal_no;
  if (row.runner) order.runner = runnerFromRow(row.runner);
  return order;
}

/** A ticket the signed-in account holds. Null while it waits for payment. */
export function ticketFromRow(row: TicketRow, toDevice: ToDevice): Ticket | null {
  if (row.status !== 'valid' && row.status !== 'used') return null;
  return {
    id: `TK-${row.id.slice(0, 4).toUpperCase()}${row.id.slice(4, 8).toUpperCase()}`,
    dbId: row.id,
    eventId: appEventId(row.event_id),
    tierId: appTier(row.tier_id).tierId,
    qty: row.qty,
    code: row.code,
    holder: row.holder ? `${row.holder.first_name} ${row.holder.last_name}`.trim() : '',
    total: toNaira(row.total_kobo),
    boughtAt: toDevice(Date.parse(row.bought_at)),
    ...(row.status === 'used' ? { status: 'used' as const } : {}),
  };
}

// ── Queries and server actions ─────────────────────────────────────────────────────────────────
const LINES = 'order_lines(line_no, product_id, name, emoji, unit_price_kobo, qty)';
const RUNNER = 'runner:runners!orders_runner_id_fkey(user_id, tier, rating, drops, incidents, profile:profiles(first_name, last_name, avatar_url))';
const BUYER_SELECT = `*, ${LINES}, order_events(status, at), order_secrets(pickup_code), ${RUNNER}`;
const VENDOR_SELECT = `*, ${LINES}, ${RUNNER}, buyer:profiles!orders_buyer_id_fkey(first_name, last_name), drop_spot:drop_spots(label)`;

type Db = SupabaseClient;

/** Raises the database's error as an Error whose message starts with its code (e.g. "seal_mismatch"). */
function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export const orderQueries = {
  /** The buyer's orders, newest first (their own only: a runner or store member sees others too). */
  buyerOrders: async (db: Db, userId: string) =>
    must(await db.from('orders').select(BUYER_SELECT).eq('buyer_id', userId).order('created_at', { ascending: false }).limit(50)) as OrderRow[],
  buyerOrder: async (db: Db, id: string) => must(await db.from('orders').select(BUYER_SELECT).eq('id', id).maybeSingle()) as OrderRow | null,
  vendorOrders: async (db: Db, vendorId: string) =>
    must(await db.from('orders').select(VENDOR_SELECT).eq('vendor_id', vendorId).not('status', 'in', '(pending_payment,expired)').order('created_at', { ascending: false }).limit(100)) as OrderRow[],
  tickets: async (db: Db, userId: string) =>
    must(await db.from('tickets').select('*, holder:profiles!tickets_holder_id_fkey(first_name, last_name)').eq('holder_id', userId).order('bought_at', { ascending: false }).limit(50)) as TicketRow[],
  ticket: async (db: Db, id: string) => must(await db.from('tickets').select('*, holder:profiles!tickets_holder_id_fkey(first_name, last_name)').eq('id', id).maybeSingle()) as TicketRow | null,

  confirmDelivery: async (db: Db, id: string, seal: string) => void must(await db.rpc('confirm_delivery', { p_order: id, p_seal: seal })),
  refuseDelivery: async (db: Db, id: string) => void must(await db.rpc('refuse_delivery', { p_order: id })),
  /** The buyer's ratings: the only columns they may change on an order. */
  rate: async (db: Db, id: string, patch: { rating?: number; runner_rating?: number; runner_tags?: string[] }) =>
    void must(await db.from('orders').update(patch).eq('id', id)),
  /** The store moves an order on: placed → accepted | cancelled, accepted → preparing, preparing → ready (a delivery needs its seal). */
  vendorStep: async (db: Db, id: string, status: 'accepted' | 'cancelled' | 'preparing' | 'ready', seal?: string) =>
    void must(await db.rpc('vendor_update_order', { p_order: id, p_status: status, p_seal: seal ?? null })),
  /** At the counter: the student's code completes a pickup and releases the money. */
  collectPickup: async (db: Db, id: string, code: string) => void must(await db.rpc('collect_pickup', { p_order: id, p_code: code })),
};
