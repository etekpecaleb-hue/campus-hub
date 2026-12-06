/**
 * Dispatch rows → what the runner app and the order screen show. Pure, tested in dispatch.test.ts.
 * Money arrives in kobo and leaves in naira; server timestamps become the device-clock ms the app
 * stores (lib/clock → fromServer, passed in as `toDevice`). Relative imports only.
 */
import type { BadgeTier, RunnerProfile } from '../../data/runners';
import { appVendorId } from '../catalogue/ids';
import type { BoardRow, HistoryRow, JobRow, OfferRow, OffersRow, RunnerMeRow } from './api';

type ToDevice = (serverMs: number) => number;

const TIERS: BadgeTier[] = ['new', 'trusted', 'gold', 'legend'];
const tierOf = (t: string): BadgeTier => (TIERS.includes(t as BadgeTier) ? (t as BadgeTier) : 'new');
const naira = (kobo: number | string | null | undefined) => Math.round(Number(kobo ?? 0)) / 100;
const at = (iso: string | null | undefined, toDevice: ToDevice) => (iso ? toDevice(Date.parse(iso)) : undefined);
const initials = (first: string, last: string) => `${first.slice(0, 1)}${last.slice(0, 1)}`.toUpperCase() || '?';
const shortName = (first: string, last: string) => `${first} ${last ? `${last.slice(0, 1)}.` : ''}`.trim();

export type LiveRunnerMe = {
  id: string;
  name: string;
  initials: string;
  photo?: string;
  tier: BadgeTier;
  rating: number;
  drops: number;
  incidents: number;
  online: boolean;
  verified: boolean;
  paused: boolean;
  jobLimit: number;
  jobs: number;
  /** Share of each delivery fee the badge keeps (0.85…0.9). */
  share: number;
};

export function meFromRow(r: RunnerMeRow): LiveRunnerMe {
  return {
    id: r.user_id,
    name: shortName(r.first_name, r.last_name) || 'Runner',
    initials: initials(r.first_name, r.last_name),
    ...(r.avatar_url ? { photo: r.avatar_url } : {}),
    tier: tierOf(r.tier),
    rating: Number(r.rating),
    drops: r.drops,
    incidents: r.incidents,
    online: r.active,
    verified: r.verified,
    paused: r.paused,
    jobLimit: r.job_limit,
    jobs: r.jobs,
    share: Number(r.share),
  };
}

/** Where a delivery goes, shared by the board and the runner's jobs. */
type Route = {
  vendorId: string;
  vendorName: string;
  vendorPlaceId: string | null;
  vendorLocation: string;
  dropSpotId: string | null;
  drop: string;
  dropDetail: string;
  dropPlaceId: string | null;
};

function routeOf(r: BoardRow | JobRow): Route {
  return {
    vendorId: appVendorId(r.vendor_id),
    vendorName: r.vendor_name,
    vendorPlaceId: r.vendor_place_id,
    vendorLocation: r.vendor_location ?? '',
    dropSpotId: r.drop_spot_id,
    drop: r.drop_label ?? 'the drop spot',
    dropDetail: r.drop_detail ?? '',
    dropPlaceId: r.drop_place_id,
  };
}

/** A job on the board: open for this runner to offer on ("choose") or take ("auto"). */
export type LiveBoardJob = Route & {
  orderId: string;
  code: string;
  choice: 'auto' | 'choose';
  offered: boolean;
  items: number;
  food: boolean;
  /** What this runner would earn, in naira (their badge's share of the delivery fee). */
  pay: number;
  /** Sealed and waiting at the counter (otherwise the store is still preparing it). */
  ready: boolean;
};

export function boardJobFromRow(r: BoardRow): LiveBoardJob {
  return {
    ...routeOf(r),
    orderId: r.order_id,
    code: r.code,
    choice: r.runner_choice === 'choose' ? 'choose' : 'auto',
    offered: r.offered,
    items: r.items,
    food: r.edible,
    pay: naira(r.pay_kobo),
    ready: r.status === 'ready',
  };
}

export type LiveJobStage = 'to_pickup' | 'to_drop' | 'paid' | 'refused' | 'closed';

/** A delivery the runner holds, or one that ended in the last 15 minutes. */
export type LiveJob = Route & {
  orderId: string;
  code: string;
  stage: LiveJobStage;
  ready: boolean;
  food: boolean;
  /** "Ada N." and "Ada". */
  buyer: string;
  buyerFirst: string;
  items: { name: string; emoji: string; qty: number }[];
  itemCount: number;
  pay: number;
  /** The store's seal number, to check the bag against at the counter. */
  seal: string | null;
  assignedAt?: number;
  pickedUpAt?: number;
  arrivedAt?: number;
  /** Bags not collected by then go to another runner. */
  collectBy?: number;
  /** From then on the runner can report a no-show. */
  noShowAfter?: number;
  /** Too many wrong codes: only the student's seal scan finishes it now. */
  handoverLocked: boolean;
  closedAt?: number;
  /** What it paid this runner (naira), once delivered. */
  paid: number;
};

function stageOf(status: string): LiveJobStage {
  switch (status) {
    case 'accepted':
    case 'preparing':
    case 'ready':
      return 'to_pickup';
    case 'on_the_way':
      return 'to_drop';
    case 'delivered':
      return 'paid';
    case 'refunded':
      return 'refused';
    default:
      return 'closed';
  }
}

export function jobFromRow(r: JobRow, toDevice: ToDevice): LiveJob {
  const items = (r.items ?? []).map((l) => ({ name: l.name, emoji: l.emoji ?? '🛍️', qty: l.qty }));
  const buyer = r.buyer_name.trim() || 'The student';
  return {
    ...routeOf(r),
    orderId: r.order_id,
    code: r.code,
    stage: stageOf(r.status),
    ready: r.status === 'ready',
    food: r.edible,
    buyer,
    buyerFirst: buyer.split(' ')[0],
    items,
    itemCount: items.reduce((n, l) => n + l.qty, 0),
    pay: naira(r.pay_kobo),
    seal: r.seal_no,
    assignedAt: at(r.assigned_at, toDevice),
    pickedUpAt: at(r.picked_up_at, toDevice),
    arrivedAt: at(r.arrived_at, toDevice),
    collectBy: at(r.collect_by, toDevice),
    noShowAfter: at(r.no_show_after, toDevice),
    handoverLocked: r.handover_locked,
    closedAt: at(r.closed_at, toDevice),
    paid: naira(r.paid_kobo),
  };
}

/** A finished delivery in the runner's history (the shape of the prototype's entries). */
export type LiveHistoryEntry = { id: string; kind: 'drop' | 'refused'; title: string; amount: number; at: number };

export function historyFromRow(r: HistoryRow, toDevice: ToDevice): LiveHistoryEntry {
  return {
    id: r.order_id,
    kind: r.kind === 'refused' ? 'refused' : 'drop',
    title: r.kind === 'refused' ? `${r.code} · refused at the door` : `${r.code} · ${r.vendor_name} → ${r.drop_label ?? 'drop spot'}`,
    amount: naira(r.amount_kobo),
    at: toDevice(Date.parse(r.at)),
  };
}

/**
 * Earnings per day for the last 7 days, oldest first, ending today. `todayStart` is the device ms
 * of midnight today where the user is (the caller works it out with lib/clock).
 */
export function weekTotals(entries: { amount: number; at: number }[], todayStart: number): number[] {
  const DAY = 86_400_000;
  const days = Array.from({ length: 7 }, () => 0);
  for (const e of entries) {
    if (e.amount <= 0) continue;
    const daysAgo = e.at >= todayStart ? 0 : Math.ceil((todayStart - e.at) / DAY);
    if (daysAgo <= 6) days[6 - daysAgo] += e.amount;
  }
  return days;
}

/** A runner offering to take the student's delivery, shaped for RunnerAvatar and RunnerStats. */
export type LiveOffer = RunnerProfile & { tier: BadgeTier; favourite: boolean };

export function offerFromRow(r: OfferRow): LiveOffer {
  return {
    id: r.runner_id,
    name: shortName(r.first_name, r.last_name) || 'Runner',
    initials: initials(r.first_name, r.last_name),
    ...(r.avatar_url ? { photo: r.avatar_url } : {}),
    gradient: 'coral',
    detail: 'Verified student runner',
    rating: Number(r.rating),
    drops: r.drops,
    incidents: r.incidents,
    minutesAway: 0,
    tier: tierOf(r.tier),
    favourite: r.favourite,
  };
}

export type LiveOffers = {
  choice: 'auto' | 'choose';
  /** Set once a runner has the job. */
  runnerId: string | null;
  status: string;
  /** Seconds left to choose, by the server's clock; null until the first offer. */
  secondsLeft: number | null;
  chooseSeconds: number;
  offers: LiveOffer[];
};

export function offersFromRow(r: OffersRow): LiveOffers {
  const left = r.choose_by ? Math.max(0, Math.round((Date.parse(r.choose_by) - Date.parse(r.now)) / 1000)) : null;
  return {
    choice: r.choice === 'choose' ? 'choose' : 'auto',
    runnerId: r.runner_id,
    status: r.status,
    secondsLeft: left,
    chooseSeconds: r.choose_seconds,
    offers: (r.offers ?? []).map(offerFromRow),
  };
}
