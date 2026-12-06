/**
 * The door, offline: what a door phone keeps (the "kit": the event, its public key and every
 * ticket), how it judges a scan with no signal, and how its queue of scans syncs later.
 *
 * The phone decides on the spot from the kit and its own scans; the server (check_in_ticket /
 * check_in_tickets) has the last word when the scans sync. If two door phones let the same ticket in
 * while offline, the server keeps the earlier scan as the admission and answers "duplicate" for the
 * other, which this module flags for the door team.
 *
 * Pure: times come in as numbers (device ms, like everything the app stores) and server rows are
 * converted with the `toDevice` the caller passes. Relative imports only (npm test runs it in Node).
 */
import { looksLikePass, readPass, verifyPass } from './pass';

export type TicketStatus = 'pending_payment' | 'valid' | 'used' | 'refunded' | 'expired' | 'cancelled';
export type Outcome = 'admitted' | 'duplicate' | 'stale_pass' | 'refunded' | 'cancelled' | 'not_paid' | 'wrong_event' | 'unknown';
export type ScanMethod = 'qr' | 'code';

export type DoorTicket = {
  id: string;
  serial: number;
  /** The typed code (RSU-7Q4M-K92X): the fallback when a QR won't scan. */
  code: string;
  qty: number;
  tier: string;
  holder: string;
  status: TicketStatus;
  /** Device ms. */
  checkedInAt: number | null;
};

export type DoorEvent = {
  id: string;
  title: string;
  /** Device ms. */
  startsAt: number;
  durationMin: number;
  venue: string;
  status: 'draft' | 'review' | 'published' | 'cancelled';
  capacity: number;
  emoji: string;
  gradient: string | null;
};

export type DoorKit = {
  event: DoorEvent;
  /** The event's Ed25519 public key (base64url). Null until the first pass is issued. */
  passKey: string | null;
  tickets: Record<string, DoorTicket>;
  /** The server time to ask for changes from next (door_kit's next_since), as the server wrote it. */
  since: string;
  /** Device ms of the last successful download. */
  fetchedAt: number;
};

/** One scan this phone made. `outcome` is what the door showed; `server` what the server decided. */
export type Scan = {
  scanId: string;
  ticketId: string | null;
  serial: number | null;
  method: ScanMethod;
  /** Device ms. */
  scannedAt: number;
  offline: boolean;
  outcome: Outcome;
  qty: number;
  tier: string;
  holder: string;
  /** When the ticket was first let in (device ms), for a duplicate. */
  firstAt?: number;
  synced: boolean;
  server?: Outcome;
  /** The door let them in, but the server says it shouldn't have (another door got there first). */
  flagged?: boolean;
};

export type Verdict = Pick<Scan, 'ticketId' | 'serial' | 'method' | 'outcome' | 'qty' | 'tier' | 'holder' | 'firstAt'> & {
  /** Why a scan couldn't be judged here: no key yet means the door list needs a refresh online. */
  reason?: 'no_key' | 'not_in_list';
};

// ── The kit from the server ────────────────────────────────────────────────────────────────────

/** door_kit(), as the server returns it. */
export type DoorKitRow = {
  event: { id: string; title: string; starts_at: string; duration_min: number; venue: string; status: DoorEvent['status']; capacity: number; emoji: string | null; gradient: string | null };
  pass_key: string | null;
  full: boolean;
  next_since: string;
  tickets: { id: string; serial: number; code: string; qty: number; tier: string; holder: string; status: TicketStatus; checked_in_at: string | null }[];
  counts: { admitted: number | string; expected: number | string };
};

type ToDevice = (serverMs: number) => number;

/** A full download replaces the list; a delta (`full: false`) merges into the kit the phone has. */
export function mergeKit(previous: DoorKit | null, row: DoorKitRow, toDevice: ToDevice, fetchedAt: number): DoorKit {
  const tickets: Record<string, DoorTicket> = row.full || !previous ? {} : { ...previous.tickets };
  for (const t of row.tickets) {
    tickets[t.id] = {
      id: t.id,
      serial: t.serial,
      code: t.code,
      qty: t.qty,
      tier: t.tier,
      holder: t.holder,
      status: t.status,
      checkedInAt: t.checked_in_at ? toDevice(Date.parse(t.checked_in_at)) : null,
    };
  }
  return {
    event: {
      id: row.event.id,
      title: row.event.title,
      startsAt: toDevice(Date.parse(row.event.starts_at)),
      durationMin: row.event.duration_min,
      venue: row.event.venue,
      status: row.event.status,
      capacity: row.event.capacity,
      emoji: row.event.emoji ?? '🎟️',
      gradient: row.event.gradient,
    },
    passKey: row.pass_key ?? previous?.passKey ?? null,
    tickets,
    since: row.next_since,
    fetchedAt,
  };
}

// ── Judging a scan ─────────────────────────────────────────────────────────────────────────────

/** Typed codes compare without dashes, spaces or case: "rsu 7q4m k92x" is RSU-7Q4M-K92X. */
export const normaliseCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** This phone's first admission of the ticket that still stands (not overruled by the server). */
function admittedHere(scans: Scan[], ticketId: string) {
  return scans
    .filter((s) => s.ticketId === ticketId && s.outcome === 'admitted' && !s.flagged)
    .sort((a, b) => a.scannedAt - b.scannedAt)[0];
}

function byStatus(ticket: DoorTicket, scans: Scan[]): Pick<Verdict, 'outcome' | 'firstAt'> {
  switch (ticket.status) {
    case 'refunded':
      return { outcome: 'refunded' };
    case 'cancelled':
    case 'expired':
      return { outcome: 'cancelled' };
    case 'pending_payment':
      return { outcome: 'not_paid' };
    default: {
      const here = admittedHere(scans, ticket.id);
      if (ticket.status === 'used' || here) {
        const times = [ticket.checkedInAt, here?.scannedAt].filter((n): n is number => n != null);
        return { outcome: 'duplicate', ...(times.length ? { firstAt: Math.min(...times) } : {}) };
      }
      return { outcome: 'admitted' };
    }
  }
}

const about = (t: Pick<DoorTicket, 'qty' | 'tier' | 'holder'>) => ({ qty: t.qty, tier: t.tier, holder: t.holder });

/**
 * What the door says about a scanned QR or a typed code, from the kit and this phone's scans alone.
 * A pass must carry this event's signature. A signed pass for a ticket the kit doesn't list yet
 * (bought after the last download) is let in: only the server can sign one, and the sync checks it.
 */
export function judge(text: string, kit: DoorKit, scans: Scan[]): Verdict {
  const cancelled = kit.event.status === 'cancelled';
  if (looksLikePass(text)) {
    const read = readPass(text);
    if (!read) return { ticketId: null, serial: null, method: 'qr', outcome: 'unknown', qty: 0, tier: '', holder: '' };
    if (!kit.passKey) return { ticketId: null, serial: null, method: 'qr', outcome: 'unknown', qty: 0, tier: '', holder: '', reason: 'no_key' };
    const claims = verifyPass(text, kit.event.id, kit.passKey);
    // Signed for another event (or not by us at all): only that, nothing about whose it is.
    if (!claims) return { ticketId: null, serial: null, method: 'qr', outcome: 'wrong_event', qty: 0, tier: '', holder: '' };
    const base = { ticketId: claims.ticketId, serial: claims.serial, method: 'qr' as const, ...about(claims) };
    if (cancelled) return { ...base, outcome: 'cancelled' };
    const ticket = kit.tickets[claims.ticketId];
    if (!ticket) {
      const here = admittedHere(scans, claims.ticketId);
      return here ? { ...base, outcome: 'duplicate', firstAt: here.scannedAt } : { ...base, outcome: 'admitted', reason: 'not_in_list' };
    }
    // Passed on since this pass was made: its new holder has the next serial.
    if (claims.serial < ticket.serial) return { ...base, outcome: 'stale_pass' };
    return { ...base, ...about(ticket), ...byStatus(ticket, scans) };
  }

  const code = normaliseCode(text);
  const ticket = code ? Object.values(kit.tickets).find((t) => normaliseCode(t.code) === code) : undefined;
  if (!ticket) return { ticketId: null, serial: null, method: 'code', outcome: 'unknown', qty: 0, tier: '', holder: '' };
  const base = { ticketId: ticket.id, serial: ticket.serial, method: 'code' as const, ...about(ticket) };
  if (cancelled) return { ...base, outcome: 'cancelled' };
  return { ...base, ...byStatus(ticket, scans) };
}

/** A scan id: a random uuid, made on the phone so a retried sync is recognised as the same scan. */
export function newScanId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The scan to keep for a verdict. Every scan syncs, so the organisers' counts include refused ones;
 * a pass whose signature failed carries no ticket id, so the server can't be talked into admitting it.
 */
export function scanOf(v: Verdict, scanId: string, scannedAt: number, offline: boolean): Scan {
  const scan: Scan = { scanId, ticketId: v.ticketId, serial: v.serial, method: v.method, scannedAt, offline, outcome: v.outcome, qty: v.qty, tier: v.tier, holder: v.holder, synced: false };
  if (v.firstAt != null) scan.firstAt = v.firstAt;
  return scan;
}

/** The kit after this phone let someone in: the ticket counts as used here straight away. */
export function admitInKit(kit: DoorKit, scan: Scan): DoorKit {
  if (scan.outcome !== 'admitted' || !scan.ticketId) return kit;
  const ticket = kit.tickets[scan.ticketId] ?? { id: scan.ticketId, serial: scan.serial ?? 1, code: '', qty: scan.qty, tier: scan.tier, holder: scan.holder, status: 'valid' as const, checkedInAt: null };
  return { ...kit, tickets: { ...kit.tickets, [ticket.id]: { ...ticket, status: 'used', checkedInAt: ticket.checkedInAt ?? scan.scannedAt } } };
}

// ── Syncing ────────────────────────────────────────────────────────────────────────────────────

export const pendingScans = (scans: Scan[]) => scans.filter((s) => !s.synced);

/** check_in_tickets' input. `toServer` turns device ms into network time. */
export function toServerScans(pending: Scan[], device: string, toServer: (deviceMs: number) => number) {
  return pending.map((s) => ({
    scan_id: s.scanId,
    ticket_id: s.ticketId,
    serial: s.serial,
    scanned_at: new Date(toServer(s.scannedAt)).toISOString(),
    device,
    method: s.method,
  }));
}

/** check_in_ticket(s)' answer for one scan. */
export type CheckInResult = { scan_id: string; outcome: Outcome; ticket_id: string | null; first_scanned_at: string | null };

/**
 * The server's answers, applied: each scan is synced with the server's outcome, and a door
 * admission the server overruled is flagged. The kit learns which tickets are now used.
 */
export function applyResults(scans: Scan[], kit: DoorKit | null, results: CheckInResult[], toDevice: ToDevice): { scans: Scan[]; kit: DoorKit | null } {
  const byId = new Map(results.map((r) => [r.scan_id, r]));
  const nextScans = scans.map((s) => {
    const r = byId.get(s.scanId);
    if (!r) return s;
    const firstAt = r.first_scanned_at ? toDevice(Date.parse(r.first_scanned_at)) : s.firstAt;
    return { ...s, synced: true, server: r.outcome, flagged: s.outcome === 'admitted' && r.outcome !== 'admitted', ...(firstAt != null ? { firstAt } : {}) };
  });
  if (!kit) return { scans: nextScans, kit };
  const tickets = { ...kit.tickets };
  for (const s of nextScans) {
    const r = byId.get(s.scanId);
    const ticket = s.ticketId ? tickets[s.ticketId] : undefined;
    if (!r || !ticket) continue;
    if (r.outcome === 'admitted' || r.outcome === 'duplicate') {
      const at = r.outcome === 'duplicate' && s.firstAt != null ? s.firstAt : s.scannedAt;
      tickets[ticket.id] = { ...ticket, status: 'used', checkedInAt: Math.min(ticket.checkedInAt ?? at, at) };
    } else if (r.outcome === 'refunded' || r.outcome === 'cancelled') {
      tickets[ticket.id] = { ...ticket, status: r.outcome };
    }
  }
  return { scans: nextScans, kit: { ...kit, tickets } };
}

/** People in and people expected, from the kit (each ticket admits `qty`). */
export function doorCounts(kit: DoorKit) {
  let admitted = 0;
  let expected = 0;
  for (const t of Object.values(kit.tickets)) {
    if (t.status === 'valid' || t.status === 'used') expected += t.qty;
    if (t.status === 'used') admitted += t.qty;
  }
  return { admitted, expected };
}

/** What the door shows for each outcome. Never a code or a pass: names and counts only. */
export const OUTCOME_TEXT: Record<Outcome, { title: string; tone: 'success' | 'warning' | 'danger' }> = {
  admitted: { title: 'Let them in', tone: 'success' },
  duplicate: { title: 'Already scanned', tone: 'danger' },
  stale_pass: { title: 'Old pass — ticket was passed on', tone: 'danger' },
  refunded: { title: 'Refunded ticket', tone: 'danger' },
  cancelled: { title: 'Cancelled ticket', tone: 'danger' },
  not_paid: { title: 'Not paid for', tone: 'warning' },
  wrong_event: { title: 'Not a ticket for this event', tone: 'danger' },
  unknown: { title: 'Not a ticket we know', tone: 'warning' },
};
