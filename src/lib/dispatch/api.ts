/**
 * Delivery dispatch over plain HTTP (PostgREST RPC): the runner app's board and jobs, offers and
 * assignment, the seal scans at the counter and at the door, the code fallback, the student's
 * choice of runner, and the store re-sealing a bag. The rules live in the database
 * (supabase/migrations/20261207500002_dispatch.sql); this file only calls them.
 *
 * No supabase-js here. lib/backend registers how to get each side's access token with
 * `setDispatchAuth` (live mode only), the way notifications and payments do, so screens never
 * touch the Supabase client. Relative imports only: the unit tests run this file in plain Node.
 */
import { backend } from '../backend/config';

/** Who a dispatch call acts for: the runner app, a store, or the buyer (student or staff, `session.as`). */
export type DispatchAs = 'runner' | 'vendor' | 'buyer';
export type DispatchTokenGetter = (as: DispatchAs) => Promise<string | null | undefined> | string | null | undefined;

let getToken: DispatchTokenGetter | null = null;

/** Tell dispatch how to get the access token it acts with. Registered once by lib/backend in live mode. */
export function setDispatchAuth(getter: DispatchTokenGetter | null) {
  getToken = getter;
}

export class DispatchError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 0) {
    super(code);
    this.name = 'DispatchError';
    this.code = code;
    this.status = status;
  }
}

export type BadgeTierRow = 'new' | 'trusted' | 'gold' | 'legend';

/** The signed-in runner (runner_me). */
export type RunnerMeRow = {
  user_id: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  tier: BadgeTierRow;
  rating: number | string;
  drops: number;
  incidents: number;
  active: boolean;
  verified: boolean;
  paused: boolean;
  paused_reason: string | null;
  job_limit: number;
  jobs: number;
  share: number | string;
  online_since: string | null;
};

/** A job the runner could take (runner_board): no buyer names, just the store, the drop spot and the pay. */
export type BoardRow = {
  order_id: string;
  code: string;
  status: string;
  runner_choice: 'auto' | 'choose';
  offered: boolean;
  vendor_id: string;
  vendor_name: string;
  vendor_place_id: string | null;
  vendor_location: string | null;
  drop_spot_id: string | null;
  drop_label: string | null;
  drop_detail: string | null;
  drop_place_id: string | null;
  items: number;
  edible: boolean;
  pay_kobo: number | string;
  opened_at: string | null;
  ready_at: string | null;
};

/** A delivery in the runner's hands, or one that ended in the last 15 minutes (runner_jobs). */
export type JobRow = {
  order_id: string;
  code: string;
  status: string;
  edible: boolean;
  vendor_id: string;
  vendor_name: string;
  vendor_place_id: string | null;
  vendor_location: string | null;
  drop_spot_id: string | null;
  drop_label: string | null;
  drop_detail: string | null;
  drop_place_id: string | null;
  buyer_name: string;
  items: { name: string; emoji: string | null; qty: number }[] | null;
  pay_kobo: number | string;
  seal_no: string | null;
  issue: string | null;
  assigned_at: string | null;
  ready_at: string | null;
  picked_up_at: string | null;
  arrived_at: string | null;
  collect_by: string | null;
  no_show_after: string | null;
  handover_locked: boolean;
  closed_at: string | null;
  paid_kobo: number | string | null;
};

/** A finished delivery (runner_history): what it paid, nothing for a refused bag. */
export type HistoryRow = {
  order_id: string;
  code: string;
  vendor_name: string;
  drop_label: string | null;
  amount_kobo: number | string;
  kind: 'drop' | 'refused';
  at: string;
};

/** One runner offering to take the student's delivery (order_offers). */
export type OfferRow = {
  runner_id: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  tier: BadgeTierRow;
  rating: number | string;
  drops: number;
  incidents: number;
  favourite: boolean;
  offered_at: string;
};

/** What the student sees while choosing a runner, with the server's clock. */
export type OffersRow = {
  choice: 'auto' | 'choose';
  runner_id: string | null;
  status: string;
  choose_by: string | null;
  choose_seconds: number;
  now: string;
  offers: OfferRow[];
};

export type AcceptResult = 'assigned' | 'offered';
export type AutopickResult = 'assigned' | 'auto' | 'retry';
export type PickupScan = 'picked_up' | 'seal_mismatch';
export type DoorScan = 'delivered' | 'wrong_bag' | 'mismatch';
export type Handover = 'delivered' | 'wrong_code' | 'locked';

type ApiConfig = {
  url: string;
  anonKey: string;
  fetch: typeof fetch;
  token: DispatchTokenGetter;
};

export function createDispatchApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');

  async function call<T>(path: string, as: DispatchAs, body?: unknown, opts: { method?: 'POST' | 'DELETE'; prefer?: string } = {}): Promise<T> {
    if (!base || !cfg.anonKey) throw new DispatchError('not_configured');
    const token = await cfg.token(as);
    if (!token) throw new DispatchError('sign_in_required', 401);
    const headers: Record<string, string> = { apikey: cfg.anonKey, Accept: 'application/json', Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.prefer) headers.Prefer = opts.prefer;
    let res: Response;
    try {
      res = await cfg.fetch(`${base}${path}`, {
        method: opts.method ?? (body === undefined ? 'GET' : 'POST'),
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new DispatchError('offline');
    }
    const text = await res.text().catch(() => '');
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      // The database raises bare codes (already_taken, seal_mismatch…); anything else is generic.
      const message = data && typeof data === 'object' && 'message' in data ? String((data as { message: unknown }).message) : '';
      throw new DispatchError(/^[a-z_]+$/.test(message) ? message : `failed_${res.status}`, res.status);
    }
    return data as T;
  }

  const rpc = <T>(fn: string, as: DispatchAs, args: Record<string, unknown> = {}) => call<T>(`/rest/v1/rpc/${fn}`, as, args);
  const order = (id: string) => ({ p_order: id });

  return {
    // ── The runner app ─────────────────────────────────────────────────────────────────────
    /** The signed-in runner: badge, job limit, online and paused. Null when this account isn't a runner. */
    me: () => rpc<RunnerMeRow[] | null>('runner_me', 'runner').then((rows) => rows?.[0] ?? null),
    /** Jobs this runner could take. Calling it is the app's check-in (quiet runners go offline). */
    board: () => rpc<BoardRow[] | null>('runner_board', 'runner').then((rows) => rows ?? []),
    jobs: () => rpc<JobRow[] | null>('runner_jobs', 'runner').then((rows) => rows ?? []),
    history: (days = 7) => rpc<HistoryRow[] | null>('runner_history', 'runner', { p_days: days }).then((rows) => rows ?? []),
    /** What the runner can withdraw, in kobo: worked out by the server from the ledger. */
    balance: (runnerId: string) => rpc<number | string | null>('available_balance', 'runner', { p_party_type: 'runner', p_party_id: runnerId }).then((n) => Number(n ?? 0)),
    setOnline: (online: boolean) => rpc<boolean>('runner_set_online', 'runner', { p_online: online }),
    /** "auto" orders are the runner's at once ('assigned'); "choose" orders become an offer ('offered'). */
    accept: (orderId: string) => rpc<AcceptResult>('runner_accept', 'runner', order(orderId)),
    /** "Not for me": the job leaves this runner's board. */
    decline: (orderId: string) => rpc<null>('runner_decline', 'runner', order(orderId)),
    withdrawOffer: (orderId: string) => rpc<null>('runner_withdraw_offer', 'runner', order(orderId)),
    /** Gives a job back before pickup; it goes to the next runner. */
    release: (orderId: string) => rpc<null>('runner_release', 'runner', order(orderId)),
    /** The seal at the counter: a match logs the bag to the runner; a mismatch tells the store. */
    scanSeal: (orderId: string, seal: string) => rpc<PickupScan>('runner_scan_seal', 'runner', { p_order: orderId, p_seal: seal }),
    arrived: (orderId: string) => rpc<null>('runner_arrived', 'runner', order(orderId)),
    /** The code fallback when the student's phone can't scan. Locks after too many wrong codes. */
    handover: (orderId: string, code: string) => rpc<Handover>('runner_handover', 'runner', { p_order: orderId, p_code: code }),
    reportNoShow: (orderId: string) => rpc<null>('runner_report_no_show', 'runner', order(orderId)),

    // ── The student (or staff) who bought it ───────────────────────────────────────────────
    offers: (orderId: string) => rpc<OffersRow>('order_offers', 'buyer', order(orderId)),
    choose: (orderId: string, runnerId: string) => rpc<null>('choose_runner', 'buyer', { p_order: orderId, p_runner: runnerId }),
    pickForMe: (orderId: string) => rpc<AutopickResult>('pick_runner_for_me', 'buyer', order(orderId)),
    doorScan: (orderId: string, seal: string) => rpc<DoorScan>('door_scan', 'buyer', { p_order: orderId, p_seal: seal }),
    /** Favourite runners get the buyer's next "choose" job first (row-level security: their own rows). */
    favourite: (userId: string, runnerId: string, on: boolean) =>
      on
        ? call<null>('/rest/v1/favourite_runners?on_conflict=user_id,runner_id', 'buyer', { user_id: userId, runner_id: runnerId }, { prefer: 'resolution=ignore-duplicates,return=minimal' })
        : call<null>(`/rest/v1/favourite_runners?user_id=eq.${encodeURIComponent(userId)}&runner_id=eq.${encodeURIComponent(runnerId)}`, 'buyer', undefined, { method: 'DELETE' }),
    favourites: () => call<{ runner_id: string }[] | null>('/rest/v1/favourite_runners?select=runner_id', 'buyer').then((rows) => (rows ?? []).map((r) => r.runner_id)),

    // ── The store ──────────────────────────────────────────────────────────────────────────
    /** A fresh seal on a bag the runner couldn't match. */
    reseal: (orderId: string, seal: string) => rpc<null>('vendor_reseal', 'vendor', { p_order: orderId, p_seal: seal }),
  };
}

export type DispatchApi = ReturnType<typeof createDispatchApi>;

/** The app's instance: this build's Supabase project, and the tokens lib/backend hands out. */
export const dispatchApi: DispatchApi = createDispatchApi({
  url: backend.url,
  anonKey: backend.anonKey,
  fetch: (input, init) => fetch(input, init),
  token: (as) => (getToken ? getToken(as) : null),
});

/** What the app says for the database's dispatch errors. Never includes a code or a seal number. */
const MESSAGES: Record<string, string> = {
  offline: 'No connection. Check your signal and try again.',
  sign_in_required: 'Sign in again to keep going.',
  not_configured: 'Deliveries aren’t switched on in this build.',
  not_a_runner: 'This account isn’t a runner yet.',
  not_an_active_runner: 'Go online to take jobs.',
  not_verified: 'Your runner account is still being verified.',
  runner_paused: 'Your account is paused while the team reviews a delivery.',
  finish_your_deliveries_first: 'Finish your deliveries before going offline.',
  not_available: 'That job isn’t open any more.',
  already_taken: 'Another runner took that job.',
  trusted_runners_only: 'Food and drinks need a Trusted badge or above.',
  cannot_deliver_own_order: 'You can’t deliver your own order.',
  job_limit_reached: 'You’re carrying as many jobs as your badge allows.',
  job_reassigned: 'That job went to another runner after the pickup time ran out.',
  already_picked_up: 'You’ve already collected that bag. Deliver it or get help.',
  not_your_delivery: 'That delivery isn’t yours any more.',
  not_on_the_way: 'That delivery has already finished.',
  not_ready: 'The bag isn’t sealed and ready yet.',
  seal_required: 'Scan the seal first.',
  not_arrived: 'Tap “I’m at the drop spot” first.',
  keep_waiting: 'Give the student a few more minutes.',
  not_your_order: 'That order isn’t on your account.',
  runner_already_chosen: 'A runner is already on the way for this order.',
  no_such_offer: 'That runner withdrew their offer.',
  runner_unavailable: 'That runner can’t take it right now. Choose another.',
};

export function dispatchMessage(e: unknown): string {
  const code = e instanceof DispatchError ? e.code : '';
  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
