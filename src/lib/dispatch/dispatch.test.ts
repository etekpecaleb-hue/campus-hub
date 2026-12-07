import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sameSeal, sealFor, sealFromScan } from '../seals';
import { createDispatchApi, DispatchError, dispatchMessage, type BoardRow, type JobRow, type OffersRow, type RunnerMeRow } from './api';
import { alongRoute, arrivalLabel, arrivalMinutes, minutesFor, STALE_MS } from './geo';
import { boardJobFromRow, historyFromRow, jobFromRow, meFromRow, offersFromRow, weekTotals } from './map';

// ── Seals ──────────────────────────────────────────────────────────────────────────────────────

test('a scanned seal reads the same however the QR or the person wrote it', () => {
  assert.equal(sealFromScan('ABC-123'), 'ABC-123');
  assert.equal(sealFromScan(' abc 123 '), 'ABC-123');
  assert.equal(sealFromScan('abc123'), 'ABC-123');
  assert.equal(sealFromScan('https://seals.example/s/KQP-204'), 'KQP-204');
  assert.equal(sealFromScan('https://seals.example/s/KQP-204/?utm=x'), 'KQP-204');
  assert.equal(sealFromScan('https://seals.example/check?seal=kqp-204&x=1'), 'KQP-204');
  assert.equal(sealFromScan('<script>'), 'SCRIPT');
  assert.equal(sealFromScan('https://seals.example/check?seal=KQP-2%E0%A4%A'), 'KQP-2E0A4A');
  assert.equal(sealFromScan(''), '');
  assert.equal(sealFromScan('X'.repeat(100)).length, 40);
});

test('two seals match only when both are there and read the same', () => {
  assert.equal(sameSeal('kqp 204', 'KQP-204'), true);
  assert.equal(sameSeal('KQP-204', 'KQP-205'), false);
  assert.equal(sameSeal('', ''), false);
  assert.equal(sameSeal(undefined, 'KQP-204'), false);
  assert.equal(sameSeal('###', '!!!'), false);
});

test('the order number’s seal reads back unchanged through a scan', () => {
  for (const code of ['CH-1001', 'CH-2291', 'CH-9999']) assert.equal(sealFromScan(sealFor(code)), sealFor(code));
});

// ── Where the runner is ────────────────────────────────────────────────────────────────────────

const route = [
  { x: 0, y: 0 },
  { x: 300, y: 0 },
  { x: 300, y: 300 },
];

test('a position on the route says how far along it is and how far is left', () => {
  const half = alongRoute(route, { x: 300, y: 0 });
  assert.equal(half.fraction, 0.5);
  assert.equal(half.remaining, 300);
  assert.equal(half.offRoute, 0);
  const off = alongRoute(route, { x: 150, y: 40 });
  assert.equal(off.fraction, 0.25);
  assert.equal(off.remaining, 450 + 40);
  assert.equal(off.offRoute, 40);
  assert.equal(alongRoute(route, { x: -50, y: 0 }).fraction, 0);
  assert.equal(alongRoute(route, { x: 300, y: 400 }).fraction, 1);
  assert.deepEqual(alongRoute([], { x: 1, y: 1 }), { fraction: 1, remaining: 0, offRoute: 0 });
});

test('the arrival estimate uses a fresh position, else the time since pickup', () => {
  assert.equal(minutesFor(0), 0);
  assert.equal(minutesFor(10), 0);
  assert.equal(minutesFor(40), 1);
  assert.equal(minutesFor(750), 10);
  const now = 1_000_000;
  const base = { routePoints: route, routeMinutes: 8, now };
  // 450 m left from the middle of the first leg: 6 minutes at 75 m a minute.
  assert.equal(arrivalMinutes({ ...base, position: { x: 150, y: 0, at: now - 5_000 } }), 6);
  // A stale position is ignored: 3 minutes since pickup on an 8-minute walk leaves 5.
  assert.equal(arrivalMinutes({ ...base, position: { x: 150, y: 0, at: now - STALE_MS - 1 }, pickedUpAt: now - 3 * 60_000 }), 5);
  // Longer than the walk: still "about a minute", never negative.
  assert.equal(arrivalMinutes({ ...base, pickedUpAt: now - 20 * 60_000 }), 1);
  assert.equal(arrivalMinutes({ ...base }), null);
  assert.equal(arrivalLabel(4, 'x'), 'Arriving in ~4 min');
  assert.equal(arrivalLabel(0, 'x'), 'Arriving now');
  assert.equal(arrivalLabel(null, 'Arriving in ~5 min'), 'Arriving in ~5 min');
});

// ── Rows → screens ─────────────────────────────────────────────────────────────────────────────

const toDevice = (ms: number) => ms - 2_000;

test('the signed-in runner, from runner_me', () => {
  const row: RunnerMeRow = {
    user_id: 'u1',
    first_name: 'Tayo',
    last_name: 'A',
    avatar_url: null,
    tier: 'gold',
    rating: '4.85',
    drops: 160,
    incidents: 0,
    active: true,
    verified: true,
    paused: false,
    paused_reason: null,
    job_limit: 2,
    jobs: 1,
    share: '0.88',
    online_since: null,
  };
  const me = meFromRow(row);
  assert.equal(me.name, 'Tayo A.');
  assert.equal(me.initials, 'TA');
  assert.equal(me.rating, 4.85);
  assert.equal(me.share, 0.88);
  assert.equal('photo' in me, false);
  assert.equal(meFromRow({ ...row, tier: 'mystery' as RunnerMeRow['tier'] }).tier, 'new');
});

const board: BoardRow = {
  order_id: 'o1',
  code: 'CH-1001',
  status: 'ready',
  runner_choice: 'choose',
  offered: true,
  vendor_id: 'v-uuid',
  vendor_name: 'Test Kitchen',
  vendor_place_id: 'cafeteria',
  vendor_location: 'Main cafeteria',
  drop_spot_id: 'hostel-a-gate',
  drop_label: 'Hostel A',
  drop_detail: 'Main gate',
  drop_place_id: 'hostel-a',
  items: 3,
  edible: true,
  pay_kobo: '42500',
  opened_at: null,
  ready_at: null,
};

test('a board row: kobo to naira, a sealed bag is ready, the store keeps its app id', () => {
  const job = boardJobFromRow(board);
  assert.equal(job.pay, 425);
  assert.equal(job.ready, true);
  assert.equal(job.choice, 'choose');
  assert.equal(job.vendorId, 'v-uuid');
  assert.equal(boardJobFromRow({ ...board, status: 'preparing', drop_label: null }).drop, 'the drop spot');
});

const jobRow: JobRow = {
  order_id: 'o1',
  code: 'CH-1001',
  status: 'on_the_way',
  edible: false,
  vendor_id: 'v-uuid',
  vendor_name: 'Test Books',
  vendor_place_id: null,
  vendor_location: null,
  drop_spot_id: null,
  drop_label: 'Library',
  drop_detail: null,
  drop_place_id: null,
  buyer_name: 'Bisi O.',
  items: [
    { name: 'Notebook', emoji: null, qty: 2 },
    { name: 'Pen', emoji: '🖊️', qty: 1 },
  ],
  pay_kobo: 25500,
  seal_no: 'KQP-204',
  issue: null,
  assigned_at: '2026-12-06T10:00:00.000Z',
  ready_at: null,
  picked_up_at: '2026-12-06T10:05:00.000Z',
  arrived_at: null,
  collect_by: null,
  no_show_after: null,
  handover_locked: false,
  closed_at: null,
  paid_kobo: null,
};

test('a job row: stage from status, times in device ms, items counted', () => {
  const job = jobFromRow(jobRow, toDevice);
  assert.equal(job.stage, 'to_drop');
  assert.equal(job.buyerFirst, 'Bisi');
  assert.equal(job.itemCount, 3);
  assert.equal(job.items[0].emoji, '🛍️');
  assert.equal(job.pickedUpAt, Date.parse('2026-12-06T10:05:00.000Z') - 2_000);
  assert.equal(job.arrivedAt, undefined);
  assert.equal(job.pay, 255);
  assert.equal(job.paid, 0);
  const stages = ['accepted', 'preparing', 'ready', 'on_the_way', 'delivered', 'refunded', 'cancelled', 'expired'].map((status) => jobFromRow({ ...jobRow, status }, toDevice).stage);
  assert.deepEqual(stages, ['to_pickup', 'to_pickup', 'to_pickup', 'to_drop', 'paid', 'refused', 'closed', 'closed']);
  assert.equal(jobFromRow({ ...jobRow, buyer_name: '  ' }, toDevice).buyer, 'The student');
});

test('history: a refused bag paid nothing; earnings land on the right day', () => {
  const drop = historyFromRow({ order_id: 'o1', code: 'CH-1', vendor_name: 'Test Kitchen', drop_label: 'Hostel A', amount_kobo: '42500', kind: 'drop', at: '2026-12-06T09:00:00Z' }, toDevice);
  assert.equal(drop.amount, 425);
  assert.equal(drop.title, 'CH-1 · Test Kitchen → Hostel A');
  const refused = historyFromRow({ order_id: 'o2', code: 'CH-2', vendor_name: 'Test Kitchen', drop_label: null, amount_kobo: 0, kind: 'refused', at: '2026-12-06T09:00:00Z' }, toDevice);
  assert.equal(refused.kind, 'refused');
  assert.equal(refused.amount, 0);

  const DAY = 86_400_000;
  const today = 100 * DAY;
  const week = weekTotals(
    [
      { amount: 500, at: today + 1000 },
      { amount: 200, at: today - 1 },
      { amount: 300, at: today - DAY },
      { amount: 100, at: today - 6 * DAY - 1 },
      { amount: 900, at: today - 7 * DAY - 1 },
      { amount: -50, at: today + 5 },
    ],
    today,
  );
  assert.deepEqual(week, [0, 0, 0, 0, 0, 500, 500]);
  assert.deepEqual(weekTotals([{ amount: 100, at: today - 6 * DAY }], today), [100, 0, 0, 0, 0, 0, 0]);
});

test('offers: the countdown comes from the server’s clock, not the phone’s', () => {
  const row: OffersRow = {
    choice: 'choose',
    runner_id: null,
    status: 'preparing',
    choose_by: '2026-12-06T10:01:00.000Z',
    choose_seconds: 60,
    now: '2026-12-06T10:00:15.000Z',
    offers: [
      { runner_id: 'r1', first_name: 'Gbenga', last_name: 'O', avatar_url: null, tier: 'gold', rating: '4.9', drops: 160, incidents: 0, favourite: true, offered_at: '2026-12-06T10:00:00Z' },
    ],
  };
  const offers = offersFromRow(row);
  assert.equal(offers.secondsLeft, 45);
  assert.equal(offers.offers[0].name, 'Gbenga O.');
  assert.equal(offers.offers[0].tier, 'gold');
  assert.equal(offers.offers[0].minutesAway, 0);
  assert.equal(offersFromRow({ ...row, choose_by: null }).secondsLeft, null);
  assert.equal(offersFromRow({ ...row, now: '2026-12-06T10:02:00.000Z' }).secondsLeft, 0);
});

// ── The HTTP calls ─────────────────────────────────────────────────────────────────────────────

type Call = { url: string; init: RequestInit };

function fakeApi(answer: (call: Call) => { status?: number; body?: unknown }, token: string | null = 'tok') {
  const calls: Call[] = [];
  const api = createDispatchApi({
    url: 'https://project.supabase.co/',
    anonKey: 'sb_publishable_x',
    token: () => token,
    fetch: (async (url: string, init: RequestInit) => {
      const call = { url, init };
      calls.push(call);
      const { status = 200, body = null } = answer(call);
      return new Response(body === null ? '' : JSON.stringify(body), { status });
    }) as typeof fetch,
  });
  return { api, calls };
}

test('calls go to the RPC with the signed-in token and the order id', async () => {
  const { api, calls } = fakeApi(() => ({ body: 'offered' }));
  assert.equal(await api.accept('o1'), 'offered');
  assert.equal(calls[0].url, 'https://project.supabase.co/rest/v1/rpc/runner_accept');
  assert.equal(calls[0].init.method, 'POST');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer tok');
  assert.equal(headers.apikey, 'sb_publishable_x');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { p_order: 'o1' });
});

test('runner_me with no runner row is null; lists default to empty', async () => {
  const { api } = fakeApi(() => ({ body: [] }));
  assert.equal(await api.me(), null);
  const nulls = fakeApi(() => ({ body: null }));
  assert.deepEqual(await nulls.api.board(), []);
  assert.deepEqual(await nulls.api.jobs(), []);
});

test('the database’s codes come back as DispatchError codes; anything else is generic', async () => {
  const taken = fakeApi(() => ({ status: 400, body: { message: 'already_taken' } }));
  await assert.rejects(taken.api.accept('o1'), (e: unknown) => e instanceof DispatchError && e.code === 'already_taken' && e.status === 400);
  const odd = fakeApi(() => ({ status: 500, body: { message: 'Something with spaces' } }));
  await assert.rejects(odd.api.accept('o1'), (e: unknown) => e instanceof DispatchError && e.code === 'failed_500');
  const noToken = fakeApi(() => ({ body: null }), null);
  await assert.rejects(noToken.api.jobs(), (e: unknown) => e instanceof DispatchError && e.code === 'sign_in_required');
  const notSet = createDispatchApi({ url: '', anonKey: '', token: () => 'x', fetch });
  await assert.rejects(notSet.jobs(), (e: unknown) => e instanceof DispatchError && e.code === 'not_configured');
});

test('favourites: insert ignores a repeat, removal filters on both ids', async () => {
  const { api, calls } = fakeApi(() => ({ status: 201 }));
  await api.favourite('u1', 'r1', true);
  await api.favourite('u1', 'r1', false);
  assert.equal(calls[0].url, 'https://project.supabase.co/rest/v1/favourite_runners?on_conflict=user_id,runner_id');
  assert.equal((calls[0].init.headers as Record<string, string>).Prefer, 'resolution=ignore-duplicates,return=minimal');
  assert.equal(calls[1].init.method, 'DELETE');
  assert.equal(calls[1].url, 'https://project.supabase.co/rest/v1/favourite_runners?user_id=eq.u1&runner_id=eq.r1');
});

test('the balance is read for the runner themself and arrives as a number', async () => {
  const { api, calls } = fakeApi(() => ({ body: '42500' }));
  assert.equal(await api.balance('u1'), 42500);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { p_party_type: 'runner', p_party_id: 'u1' });
});

test('error messages never carry a code or a seal number', () => {
  for (const code of ['already_taken', 'job_limit_reached', 'not_on_the_way', 'runner_paused', 'whatever']) {
    const text = dispatchMessage(new DispatchError(code));
    assert.doesNotMatch(text, /\d{4}|[A-Z]{3}-\d{3}/);
    assert.ok(text.length > 0);
  }
  assert.equal(dispatchMessage(new Error('x')), 'Something went wrong. Try again.');
});
