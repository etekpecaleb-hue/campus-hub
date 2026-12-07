/**
 * Events and tickets over plain HTTP, as the signed-in account of one portal: organising events,
 * the door, passes, passing tickets on, and dues. Database actions go to PostgREST
 * (/rest/v1/rpc/<name>, row-level security and auth.uid() apply); signed passes come from the
 * ticket-pass edge function.
 *
 * No supabase-js here. lib/backend registers how to get each portal's access token with
 * `setTicketsAuth` (live mode only), like notifications and payments do, so screens never touch the
 * Supabase client. Relative imports only: the unit tests run this file in plain Node.
 */
import { backend } from '../backend/config';
import type { Portal } from '../backend/portals';
import type { CheckInResult, DoorKitRow, ScanMethod } from './door';

export type TicketsTokenGetter = (portal: Portal) => Promise<string | null | undefined> | string | null | undefined;

let getToken: TicketsTokenGetter | null = null;

/** Tell events and tickets how to get a portal's access token. Registered once by lib/backend in live mode. */
export function setTicketsAuth(getter: TicketsTokenGetter | null) {
  getToken = getter;
}

export class TicketsError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 0) {
    super(code);
    this.name = 'TicketsError';
    this.code = code;
    this.status = status;
  }
}

export type EventStatus = 'draft' | 'review' | 'published' | 'cancelled';
export type HostKind = 'sug-ug' | 'sug-pg' | 'staff' | 'community' | 'campus';
export type EventCategoryName = 'Social' | 'Tech' | 'Sports' | 'Culture' | 'Careers';
type Num = number | string;

/** organiser_events(): the events this account runs or works the door for. */
export type OrganiserEventRow = {
  id: string;
  title: string;
  category: EventCategoryName;
  status: EventStatus;
  host_kind: HostKind | null;
  starts_at: string;
  duration_min: number;
  venue: string;
  capacity: number;
  emoji: string | null;
  gradient: string | null;
  photo_url: string | null;
  review_note: string | null;
  cancel_reason: string | null;
  sold: Num;
  held: Num;
  checked_in: Num;
  /** Null for door staff: they see who's in, not the money. */
  gross_kobo: Num | null;
  can_manage: boolean;
};

export type TierSalesRow = {
  id: string;
  name: string;
  price_kobo: Num;
  perks: string | null;
  quantity: number | null;
  sales_start: string | null;
  sales_end: string | null;
  max_per_order: number;
  position: number;
  sold: Num;
  held: Num;
  checked_in: Num;
  refunded: Num;
  gross_kobo: Num;
};

/** event_sales(): one event's sales, tier by tier, and what the door has seen. */
export type EventSalesRow = {
  event_id: string;
  status: EventStatus;
  capacity: number;
  commission_rate: Num;
  tiers: TierSalesRow[];
  scans: { total: Num; duplicates: Num; stale: Num; refused: Num };
};

/** A tier as organisers write it (save_ticket_tier). Times are ISO strings in network time. */
export type TierInput = {
  id?: string;
  name: string;
  price_kobo: number;
  perks?: string;
  quantity?: number | null;
  sales_start?: string | null;
  sales_end?: string | null;
  max_per_order?: number;
};

/** A new event (create_event). It starts as a draft; publish_event puts it on sale. */
export type NewEventInput = {
  host: HostKind;
  community_id?: string | null;
  title: string;
  category: EventCategoryName;
  starts_at: string;
  duration_min: number;
  venue: string;
  place_id?: string | null;
  capacity: number;
  about?: string;
  highlights?: string[];
  dress_code?: string;
  emoji?: string;
  gradient?: string;
  tiers: TierInput[];
};

export type EventPatch = Partial<Omit<NewEventInput, 'host' | 'community_id' | 'tiers'>>;

export type CancelResult = { refunded: number; cancelled: number; refund_kobo: Num };

/** What ticket-pass returns: the signed pass for the ticket's QR. Never logged or shown as text. */
export type PassResponse = { pass: string; ticketId: string; eventId: string; serial: number; publicKey: string };

export type OfferState = 'open' | 'claimed' | 'cancelled' | 'event_cancelled' | 'expired';
/** ticket_offer(): what a claim link is for. */
export type TicketOfferRow = {
  state: OfferState;
  mine: boolean;
  claimed_by_me: boolean;
  ticket_id: string | null;
  event_id: string;
  title: string;
  starts_at: string;
  duration_min: number;
  venue: string;
  emoji: string | null;
  gradient: string | null;
  photo_url: string | null;
  qty: number;
  tier: string | null;
  from: string | null;
  expires_at: string;
};

/** dues_summary(): a dues collection as a member sees it. Amounts in kobo. */
export type DuesSummaryRow = {
  id: string;
  community_id: string;
  community: string | null;
  title: string;
  session: string;
  receipt_prefix: string;
  items: { label: string; amount_kobo: Num }[];
  due_at: string | null;
  spending: { label: string; pct: number }[] | null;
  treasurer: string | null;
  total_kobo: Num;
  paid: Num;
  members: Num;
  mine: { receipt_no: string; total_kobo: Num; paid_at: string } | null;
};

/** One scan as the door sends it (check_in_ticket / check_in_tickets). */
export type ServerScan = { scan_id: string; ticket_id: string | null; serial: number | null; scanned_at: string; device: string; method: ScanMethod };

type ApiConfig = {
  url: string;
  anonKey: string;
  fetch: typeof fetch;
  token: TicketsTokenGetter;
};

export function createTicketsApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');

  async function post<T>(path: string, portal: Portal, body: unknown): Promise<T> {
    if (!base || !cfg.anonKey) throw new TicketsError('not_configured');
    const token = await cfg.token(portal);
    if (!token) throw new TicketsError('sign_in_required', 401);
    let res: Response;
    try {
      res = await cfg.fetch(`${base}${path}`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new TicketsError('offline');
    }
    const text = await res.text().catch(() => '');
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      // PostgREST answers { message } (the database's error code); edge functions answer { error }.
      const o = data && typeof data === 'object' ? (data as { message?: unknown; error?: unknown }) : {};
      const code = [o.error, o.message].map((v) => (typeof v === 'string' ? v : '')).find((v) => /^[a-z_]+$/.test(v));
      throw new TicketsError(code ?? `failed_${res.status}`, res.status);
    }
    return data as T;
  }

  const rpc = <T>(fn: string, portal: Portal, args: Record<string, unknown>) => post<T>(`/rest/v1/rpc/${fn}`, portal, args);
  const fn = <T>(name: string, portal: Portal, body: Record<string, unknown>) => post<T>(`/functions/v1/${name}`, portal, body);

  return {
    // ── Organising ──
    organiserEvents: (portal: Portal) => rpc<OrganiserEventRow[] | null>('organiser_events', portal, {}).then((r) => r ?? []),
    eventSales: (portal: Portal, eventId: string) => rpc<EventSalesRow>('event_sales', portal, { p_event: eventId }),
    createEvent: (portal: Portal, input: NewEventInput) => rpc<string>('create_event', portal, { p: input }),
    updateEvent: (portal: Portal, eventId: string, patch: EventPatch) => rpc<null>('update_event', portal, { p_event: eventId, p: patch }),
    saveTier: (portal: Portal, eventId: string, tier: TierInput) => rpc<string>('save_ticket_tier', portal, { p_event: eventId, p: tier }),
    removeTier: (portal: Portal, tierId: string) => rpc<null>('remove_ticket_tier', portal, { p_tier: tierId }),
    /** 'published', or 'review' when the campus checks events first. */
    publishEvent: (portal: Portal, eventId: string) => rpc<'published' | 'review'>('publish_event', portal, { p_event: eventId }),
    cancelEvent: (portal: Portal, eventId: string, reason: string) => rpc<CancelResult>('cancel_event', portal, { p_event: eventId, p_reason: reason }),
    addOrganiser: (portal: Portal, eventId: string, userId: string, role: 'manager' | 'door') =>
      rpc<null>('add_event_organiser', portal, { p_event: eventId, p_user: userId, p_role: role }),
    removeOrganiser: (portal: Portal, eventId: string, userId: string) => rpc<null>('remove_event_organiser', portal, { p_event: eventId, p_user: userId }),

    // ── The door ──
    /** The door list; with `since` (the last kit's next_since), only what changed. */
    doorKit: (portal: Portal, eventId: string, since?: string | null) => rpc<DoorKitRow>('door_kit', portal, { p_event: eventId, p_since: since ?? null }),
    /** One scan, made with signal: the server's answer is the door's answer. */
    checkIn: (portal: Portal, eventId: string, s: ServerScan) =>
      rpc<CheckInResult>('check_in_ticket', portal, {
        p_event: eventId,
        p_ticket: s.ticket_id,
        p_serial: s.serial,
        p_scan: s.scan_id,
        p_scanned_at: s.scanned_at,
        p_device: s.device,
        p_method: s.method,
        p_offline: false,
      }),
    /** Scans made offline, in one call (at most 500); answers come back in the order sent. */
    checkInMany: (portal: Portal, eventId: string, scans: ServerScan[]) => rpc<CheckInResult[]>('check_in_tickets', portal, { p_event: eventId, p_scans: scans }),
    /** The event's public key, made if no pass was issued yet (door staff only). */
    eventKey: (portal: Portal, eventId: string) => fn<{ eventId: string; publicKey: string }>('ticket-pass', portal, { action: 'key', event: eventId }),

    // ── Holding a ticket ──
    pass: (portal: Portal, ticketId: string) => fn<PassResponse>('ticket-pass', portal, { ticket: ticketId }),
    /** A claim link's secret part. The server keeps only its hash. */
    offerTicket: (portal: Portal, ticketId: string) => rpc<string>('offer_ticket', portal, { p_ticket: ticketId }),
    cancelOffer: (portal: Portal, ticketId: string) => rpc<null>('cancel_ticket_offer', portal, { p_ticket: ticketId }),
    ticketOffer: (portal: Portal, claimToken: string) => rpc<TicketOfferRow>('ticket_offer', portal, { p_token: claimToken }),
    claimTicket: (portal: Portal, claimToken: string) => rpc<string>('claim_ticket', portal, { p_token: claimToken }),
    transferTicket: (portal: Portal, ticketId: string, toUserId: string) => rpc<null>('transfer_ticket', portal, { p_ticket: ticketId, p_to: toUserId }),

    // ── Dues ──
    duesSummary: (portal: Portal, duesId: string) => rpc<DuesSummaryRow>('dues_summary', portal, { p_dues: duesId }),
    /** The member's open charge for these dues: what paystack-initialize charges (purpose 'dues'). */
    duesCheckout: (portal: Portal, duesId: string) => rpc<string>('dues_checkout', portal, { p_dues: duesId }),
  };
}

export type TicketsApi = ReturnType<typeof createTicketsApi>;

/** The app's instance: this build's Supabase project, and the tokens lib/backend hands out. */
export const ticketsApi: TicketsApi = createTicketsApi({
  url: backend.url,
  anonKey: backend.anonKey,
  fetch: (input, init) => fetch(input, init),
  token: (portal) => (getToken ? getToken(portal) : null),
});

/** What the app says for the server's refusals. Unknown codes get a calm generic line. */
const MESSAGES: Record<string, string> = {
  offline: 'No connection. Try again when you have signal.',
  sign_in_required: 'Sign in again to carry on.',
  not_configured: 'Events aren’t connected on this build.',
  not_allowed_to_host: 'Your account can’t host events for that group.',
  not_your_event: 'Only this event’s organisers can do that.',
  door_only: 'Only this event’s door team can do that.',
  event_cancelled: 'This event was cancelled.',
  event_over: 'This event has already ended.',
  already_cancelled: 'This event was already cancelled.',
  reason_required: 'Say why, in a few words. Ticket holders see it.',
  tiers_required: 'Add at least one ticket type.',
  bad_title: 'Give the event a title of 4 to 80 characters.',
  bad_venue: 'Say where it is (3 to 80 characters).',
  bad_capacity: 'Capacity must be between 1 and 50,000.',
  bad_duration: 'An event runs from 15 minutes to 7 days.',
  bad_category: 'Pick a category.',
  starts_in_the_past: 'Pick a start time in the future.',
  too_far_ahead: 'Events can be listed up to a year ahead.',
  about_too_long: 'Keep the description under 2,000 characters.',
  too_many_highlights: 'Up to 6 highlights, 120 characters each.',
  bad_detail: 'One of the details is too long.',
  bad_tier_name: 'Name each ticket type (up to 40 characters).',
  bad_price: 'Tickets are free or at least ₦100.',
  bad_perks: 'Keep the perks under 120 characters.',
  bad_quantity: 'A ticket type can’t have more seats than the event.',
  bad_max_per_order: 'Allow 1 to 10 tickets per order.',
  bad_sale_window: 'Sales must end after they start, and by the end of the event.',
  below_sold: 'More tickets are already sold or held than that.',
  tier_not_found: 'That ticket type is gone. Refresh and try again.',
  tier_has_tickets: 'People hold tickets of this type, so it can’t be removed.',
  last_tier: 'An event needs at least one ticket type.',
  not_on_this_campus: 'That person isn’t on this campus.',
  owner_stays_owner: 'The event’s owner stays on the team.',
  sold_out: 'Sold out.',
  sales_not_started: 'Sales haven’t opened yet.',
  sales_ended: 'Sales have closed.',
  cannot_transfer: 'This ticket can’t be passed on.',
  transfers_closed: 'Tickets can’t be passed on once the event starts.',
  cannot_transfer_to_yourself: 'That’s your own ticket.',
  verified_students_and_staff_only: 'Tickets only go to verified students and staff.',
  offer_not_found: 'This ticket link isn’t valid.',
  offer_used: 'Someone already claimed this ticket.',
  offer_cancelled: 'The sender took this ticket link back.',
  offer_expired: 'This ticket link has expired.',
  not_yours: 'This ticket isn’t on your account.',
  not_valid: 'This ticket can’t be shown at the door.',
  passes_not_configured: 'Ticket passes aren’t switched on yet.',
  dues_not_found: 'This dues collection has closed or moved.',
  members_only: 'Only members of this association pay these dues.',
  already_paid: 'You’ve already paid these dues.',
  nothing_to_pay: 'There’s nothing to pay.',
};

export function ticketsMessage(e: unknown): string {
  const code = e instanceof TicketsError ? e.code : '';
  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
