/**
 * Mock mode: an in-memory stand-in for the events and tickets server, built from the sample events,
 * so the organiser and door screens can be opened and checked without a backend. Nothing in the
 * prototype links to them; the student screens keep their own sample flow (store/events).
 * Passes, claim links and dues need the live server and say so.
 */
import { events as sampleEvents } from '@/data/events';
import { trustedNow } from '@/lib/clock';
import { nextStart } from '@/lib/events';

import { TicketsError, type CancelResult, type EventSalesRow, type NewEventInput, type OrganiserEventRow, type TicketsApi, type TierInput, type TierSalesRow } from './api';
import type { CheckInResult, DoorKitRow, Outcome } from './door';

type MockTicket = DoorKitRow['tickets'][number] & { price: number };
type MockEvent = { row: OrganiserEventRow; tiers: TierSalesRow[]; tickets: MockTicket[]; scans: CheckInResult[] };

const NAMES = ['Amaka T.', 'Femi A.', 'Zara B.', 'Dayo K.', 'Ngozi E.', 'Chidi O.', 'Bisi A.', 'Kelechi N.'];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Stable sample codes per event, so the door demo is the same every time. */
function code(seed: string, i: number) {
  let h = 2166136261;
  for (const c of `${seed}:${i}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const chars = Array.from({ length: 8 }, (_, k) => ALPHABET[(h >>> (k * 4)) % ALPHABET.length]);
  return `RSU-${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

const uuidish = (seed: string, i: number) => `00000000-0000-4000-8000-${(i + 1).toString(16).padStart(4, '0')}${seed.length.toString(16).padStart(8, '0')}`;

let state: Map<string, MockEvent> | null = null;

function seed(): Map<string, MockEvent> {
  const map = new Map<string, MockEvent>();
  for (const e of sampleEvents) {
    const starts = new Date(e.startsAt ?? nextStart(e).getTime()).toISOString();
    const tiers: TierSalesRow[] = e.tiers.map((t, i) => {
      const sold = Math.round((e.going * (i === 0 ? 0.8 : 0.2)) / Math.max(1, e.tiers.length - 1 || 1));
      return {
        id: `${e.id}:${t.id}`,
        name: t.name,
        price_kobo: t.price * 100,
        perks: t.perks,
        quantity: t.left != null ? sold + t.left : null,
        sales_start: null,
        sales_end: null,
        max_per_order: 4,
        position: i,
        sold,
        held: 0,
        checked_in: 0,
        refunded: 0,
        gross_kobo: sold * t.price * 100,
      };
    });
    const tickets: MockTicket[] = NAMES.map((holder, i) => {
      const tier = e.tiers[i % e.tiers.length];
      return { id: uuidish(e.id, i), serial: 1, code: code(e.id, i), qty: i % 3 === 0 ? 2 : 1, tier: tier.name, holder, status: i === 6 ? 'refunded' : 'valid', checked_in_at: null, price: tier.price };
    });
    // The sample student's own ticket (store/events), so the door demo can scan it.
    if (e.id === 'football-final') tickets.push({ id: uuidish(e.id, 99), serial: 1, code: 'RSU-7Q4M-K92X', qty: 1, tier: e.tiers[0].name, holder: 'Tobi A.', status: 'valid', checked_in_at: null, price: 0 });
    map.set(e.id, {
      row: {
        id: e.id,
        title: e.title,
        category: e.category,
        status: 'published',
        host_kind: 'sug-ug',
        starts_at: starts,
        duration_min: e.durationMin,
        venue: e.venue,
        capacity: e.capacity,
        emoji: e.emoji,
        gradient: e.gradient,
        photo_url: e.photo,
        review_note: null,
        cancel_reason: null,
        sold: tiers.reduce((n, t) => n + Number(t.sold), 0),
        held: 0,
        checked_in: 0,
        gross_kobo: tiers.reduce((n, t) => n + Number(t.gross_kobo), 0),
        can_manage: true,
      },
      tiers,
      tickets,
      scans: [],
    });
  }
  return map;
}

const db = () => (state ??= seed());
const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 250));
const notHere = () => Promise.reject(new TicketsError('not_configured'));

function find(id: string) {
  const e = db().get(id);
  if (!e) throw new TicketsError('not_your_event', 403);
  return e;
}

function refresh(e: MockEvent) {
  e.row.sold = e.tiers.reduce((n, t) => n + Number(t.sold), 0);
  e.row.gross_kobo = e.tiers.reduce((n, t) => n + Number(t.gross_kobo), 0);
  e.row.checked_in = e.tickets.filter((t) => t.status === 'used').reduce((n, t) => n + t.qty, 0);
}

function tierOf(eventId: string, t: TierInput, position: number, before?: TierSalesRow): TierSalesRow {
  return {
    id: t.id ?? `${eventId}:tier-${Math.random().toString(36).slice(2, 8)}`,
    name: t.name,
    price_kobo: t.price_kobo,
    perks: t.perks ?? null,
    quantity: t.quantity ?? null,
    sales_start: t.sales_start ?? null,
    sales_end: t.sales_end ?? null,
    max_per_order: t.max_per_order ?? 10,
    position,
    sold: before?.sold ?? 0,
    held: 0,
    checked_in: before?.checked_in ?? 0,
    refunded: before?.refunded ?? 0,
    gross_kobo: before?.gross_kobo ?? 0,
  };
}

function checkOne(e: MockEvent, s: { scan_id: string; ticket_id: string | null; serial: number | null; scanned_at: string }): CheckInResult {
  const known = e.scans.find((x) => x.scan_id === s.scan_id);
  if (known) return known;
  const t = e.tickets.find((x) => x.id === s.ticket_id);
  let outcome: Outcome = 'unknown';
  let first: string | null = null;
  if (t) {
    if (t.status === 'refunded') outcome = 'refunded';
    else if (t.status === 'cancelled' || t.status === 'expired') outcome = 'cancelled';
    else if (s.serial != null && s.serial !== t.serial) outcome = 'stale_pass';
    else if (t.status === 'used') {
      outcome = 'duplicate';
      first = t.checked_in_at;
    } else {
      outcome = 'admitted';
      t.status = 'used';
      t.checked_in_at = s.scanned_at;
    }
  }
  const result: CheckInResult = { scan_id: s.scan_id, outcome, ticket_id: t?.id ?? null, first_scanned_at: first };
  e.scans.push(result);
  refresh(e);
  return result;
}

export const mockTickets: TicketsApi = {
  organiserEvents: async () => {
    await wait();
    return [...db().values()].map((e) => ({ ...e.row })).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  },
  eventSales: async (_portal, eventId) => {
    await wait();
    const e = find(eventId);
    const sales: EventSalesRow = {
      event_id: e.row.id,
      status: e.row.status,
      capacity: e.row.capacity,
      commission_rate: 0.06,
      tiers: e.tiers.map((t) => ({ ...t, checked_in: e.tickets.filter((k) => k.tier === t.name && k.status === 'used').reduce((n, k) => n + k.qty, 0) })),
      scans: {
        total: e.scans.length,
        duplicates: e.scans.filter((s) => s.outcome === 'duplicate').length,
        stale: e.scans.filter((s) => s.outcome === 'stale_pass').length,
        refused: e.scans.filter((s) => !['admitted', 'duplicate', 'stale_pass'].includes(s.outcome)).length,
      },
    };
    return sales;
  },
  createEvent: async (_portal, input: NewEventInput) => {
    await wait();
    const id = `draft-${Date.now().toString(36)}`;
    db().set(id, {
      row: {
        id,
        title: input.title,
        category: input.category,
        status: 'draft',
        host_kind: input.host,
        starts_at: input.starts_at,
        duration_min: input.duration_min,
        venue: input.venue,
        capacity: input.capacity,
        emoji: input.emoji ?? '🎟️',
        gradient: input.gradient ?? 'coral',
        photo_url: null,
        review_note: null,
        cancel_reason: null,
        sold: 0,
        held: 0,
        checked_in: 0,
        gross_kobo: 0,
        can_manage: true,
      },
      tiers: input.tiers.map((t, i) => tierOf(id, t, i)),
      tickets: [],
      scans: [],
    });
    return id;
  },
  updateEvent: async (_portal, eventId, patch) => {
    await wait();
    const e = find(eventId);
    e.row = { ...e.row, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as OrganiserEventRow;
    return null;
  },
  saveTier: async (_portal, eventId, tier) => {
    await wait();
    const e = find(eventId);
    const at = tier.id ? e.tiers.findIndex((t) => t.id === tier.id) : -1;
    if (tier.id && at < 0) throw new TicketsError('tier_not_found', 400);
    const next = tierOf(eventId, tier, at >= 0 ? e.tiers[at].position : e.tiers.length, at >= 0 ? e.tiers[at] : undefined);
    if (tier.quantity != null && tier.quantity < Number(next.sold)) throw new TicketsError('below_sold', 400);
    e.tiers = at >= 0 ? e.tiers.map((t, i) => (i === at ? next : t)) : [...e.tiers, next];
    return next.id;
  },
  removeTier: async (_portal, tierId) => {
    await wait();
    for (const e of db().values()) {
      const t = e.tiers.find((x) => x.id === tierId);
      if (!t) continue;
      if (Number(t.sold) > 0) throw new TicketsError('tier_has_tickets', 400);
      if (e.tiers.length === 1) throw new TicketsError('last_tier', 400);
      e.tiers = e.tiers.filter((x) => x.id !== tierId);
    }
    return null;
  },
  publishEvent: async (_portal, eventId) => {
    await wait();
    find(eventId).row.status = 'published';
    return 'published';
  },
  cancelEvent: async (_portal, eventId, reason) => {
    await wait();
    const e = find(eventId);
    if (e.row.status === 'cancelled') throw new TicketsError('already_cancelled', 400);
    if (reason.trim().length < 3) throw new TicketsError('reason_required', 400);
    const paid = e.tickets.filter((t) => (t.status === 'valid' || t.status === 'used') && t.price > 0);
    const free = e.tickets.filter((t) => (t.status === 'valid' || t.status === 'used') && t.price === 0);
    const result: CancelResult = { refunded: paid.length, cancelled: e.tickets.length, refund_kobo: paid.reduce((n, t) => n + t.price * t.qty * 100, 0) };
    for (const t of paid) t.status = 'refunded';
    for (const t of free) t.status = 'cancelled';
    e.row = { ...e.row, status: 'cancelled', cancel_reason: reason.trim() };
    return result;
  },
  addOrganiser: async () => null,
  removeOrganiser: async () => null,
  doorKit: async (_portal, eventId) => {
    await wait();
    const e = find(eventId);
    const kit: DoorKitRow = {
      event: { id: e.row.id, title: e.row.title, starts_at: e.row.starts_at, duration_min: e.row.duration_min, venue: e.row.venue, status: e.row.status, capacity: e.row.capacity, emoji: e.row.emoji, gradient: e.row.gradient },
      pass_key: null,
      full: true,
      next_since: new Date(trustedNow() - 120_000).toISOString(),
      tickets: e.tickets.map(({ price: _price, ...t }) => ({ ...t })),
      counts: { admitted: Number(e.row.checked_in), expected: e.tickets.filter((t) => t.status === 'valid' || t.status === 'used').reduce((n, t) => n + t.qty, 0) },
    };
    return kit;
  },
  checkIn: async (_portal, eventId, s) => {
    await wait();
    return checkOne(find(eventId), s);
  },
  checkInMany: async (_portal, eventId, scans) => {
    await wait();
    const e = find(eventId);
    const order = [...scans].sort((a, b) => Date.parse(a.scanned_at) - Date.parse(b.scanned_at));
    const results = new Map(order.map((s) => [s.scan_id, checkOne(e, s)]));
    return scans.map((s) => results.get(s.scan_id)!);
  },
  eventKey: notHere,
  pass: notHere,
  offerTicket: notHere,
  cancelOffer: notHere,
  ticketOffer: notHere,
  claimTicket: notHere,
  transferTicket: notHere,
  duesSummary: notHere,
  duesCheckout: notHere,
};
