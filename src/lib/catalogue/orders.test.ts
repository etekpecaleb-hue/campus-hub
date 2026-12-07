/// <reference types="node" />
// Unit tests for live orders and tickets (npm test): database rows → what the student, the staff
// member and the vendor dashboard see.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CATALOGUE_IDS } from './ids.generated';
import { appOrderStatus, orderFromRow, ticketFromRow, vendorOrderFromRow, vendorOrderStatus, type OrderRow, type TicketRow } from './orders';

const same = (ms: number) => ms;
const ORDER_ID = '0b9f3a52-6a1e-4c55-9f1e-6f0f1b2c3d4e';

const row = (over: Partial<OrderRow> = {}): OrderRow => ({
  id: ORDER_ID,
  code: 'CH-2291',
  vendor_id: CATALOGUE_IDS.vendors['iya-basira'],
  fulfillment: 'delivery',
  drop_spot_id: 'hostel-a-gate',
  schedule_label: 'ASAP',
  payment_method: 'transfer',
  status: 'placed',
  subtotal_kobo: 550000,
  delivery_base_kobo: 50000,
  delivery_kobo: '0',
  service_kobo: 10000,
  total_kobo: 560000,
  promo_free_delivery: true,
  runner_choice: 'auto',
  runner_id: null,
  seal_no: null,
  arrived_at: null,
  rating: null,
  runner_rating: null,
  runner_tags: null,
  issue: null,
  created_at: '2026-12-05T12:00:00+00:00',
  order_lines: [
    { line_no: 2, product_id: CATALOGUE_IDS.products['ib-dodo'], name: 'Dodo', emoji: '🍌', unit_price_kobo: 50000, qty: 1 },
    { line_no: 1, product_id: CATALOGUE_IDS.products['ib-jollof'], name: 'Jollof Rice & Chicken', emoji: '🍛', unit_price_kobo: '250000', qty: 2 },
  ],
  order_events: [
    { status: 'placed', at: '2026-12-05T12:00:00+00:00' },
    { status: 'accepted', at: '2026-12-05T12:01:00+00:00' },
  ],
  order_secrets: [{ pickup_code: '4829' }],
  buyer: { first_name: 'Ngozi', last_name: 'Eze' },
  drop_spot: { label: 'Hostel A gate' },
  ...over,
});

describe('status', () => {
  test('the student’s view', () => {
    assert.equal(appOrderStatus('pending_payment', 'delivery'), null);
    assert.equal(appOrderStatus('expired', 'delivery'), null);
    assert.equal(appOrderStatus('placed', 'pickup'), 'placed');
    // a sealed delivery waiting for its runner is still "preparing" to the student
    assert.equal(appOrderStatus('ready', 'delivery'), 'preparing');
    assert.equal(appOrderStatus('ready', 'pickup'), 'ready');
    assert.equal(appOrderStatus('on_the_way', 'delivery'), 'on_the_way');
    assert.equal(appOrderStatus('cancelled', 'pickup'), 'refunded');
  });

  test('the vendor dashboard: ready → with runner → completed', () => {
    assert.equal(vendorOrderStatus('pending_payment'), null);
    assert.equal(vendorOrderStatus('expired'), null);
    assert.equal(vendorOrderStatus('placed'), 'new');
    assert.equal(vendorOrderStatus('accepted'), 'preparing');
    assert.equal(vendorOrderStatus('preparing'), 'preparing');
    assert.equal(vendorOrderStatus('ready'), 'ready');
    assert.equal(vendorOrderStatus('on_the_way'), 'with_runner');
    assert.equal(vendorOrderStatus('delivered'), 'completed');
    assert.equal(vendorOrderStatus('collected'), 'completed');
    assert.equal(vendorOrderStatus('cancelled'), 'declined');
    assert.equal(vendorOrderStatus('refunded'), 'declined');
  });
});

describe('the buyer’s order', () => {
  test('number on the bag as its id, the database id for the server, prices in naira', () => {
    const order = orderFromRow(row(), same)!;
    assert.equal(order.id, 'CH-2291');
    assert.equal(order.dbId, ORDER_ID);
    assert.equal(order.code, '4829');
    assert.equal(order.vendorId, 'iya-basira');
    assert.deepEqual(
      order.lines.map((l) => [l.itemId, l.price, l.qty]),
      [
        ['ib-jollof', 2500, 2],
        ['ib-dodo', 500, 1],
      ],
    );
    assert.deepEqual(order.quote, { subtotal: 5500, deliveryBase: 500, delivery: 0, promoFreeDelivery: true, service: 100, total: 5600, savings: 500 });
    assert.deepEqual(order.history, { placed: Date.parse('2026-12-05T12:00:00Z'), accepted: Date.parse('2026-12-05T12:01:00Z') });
    assert.equal(order.issue, undefined);
  });

  test('waiting for payment: not shown', () => {
    assert.equal(orderFromRow(row({ status: 'pending_payment' }), same), null);
  });

  test('declined by the store: refunded, and says why', () => {
    const order = orderFromRow(row({ status: 'cancelled' }), same)!;
    assert.equal(order.status, 'refunded');
    assert.equal(order.issue, 'declined');
  });

  test('a broken seal keeps its reason', () => {
    assert.equal(orderFromRow(row({ status: 'refunded', issue: 'seal_broken' }), same)?.issue, 'seal_broken');
  });

  test('the runner and the seal come along', () => {
    const order = orderFromRow(
      row({
        status: 'on_the_way',
        seal_no: 'KQP-204',
        runner_id: 'r1',
        runner: { user_id: 'r1', tier: 'gold', rating: '4.9', drops: 320, incidents: 0, profile: { first_name: 'Emeka', last_name: 'Obi' } },
      }),
      same,
    )!;
    assert.equal(order.seal, 'KQP-204');
    assert.equal(order.liveRunner?.name, 'Emeka O.');
    assert.equal(order.liveRunner?.rating, 4.9);
  });
});

describe('the vendor’s order', () => {
  test('first name and initial, where it goes, never the pickup code', () => {
    const order = vendorOrderFromRow(row({ order_secrets: [{ pickup_code: '4829' }] }), same)!;
    assert.equal(order.id, 'CH-2291');
    assert.equal(order.code, '');
    assert.deepEqual(order.customer, { name: 'Ngozi E.', hostel: 'Hostel A gate' });
    assert.equal(order.total, 5500);
    assert.equal(order.status, 'new');
    assert.equal(order.dbStatus, 'placed');
    assert.equal(order.schedule, undefined);
  });

  test('a pre-order shows its slot', () => {
    assert.equal(vendorOrderFromRow(row({ schedule_label: 'After CSC 301 · 1:55 PM' }), same)?.schedule, 'After CSC 301 · 1:55 PM');
  });
});

describe('tickets', () => {
  // A seeded event's first ticket tier (tiers are keyed <event>/<tier>).
  const tierKey = Object.keys(CATALOGUE_IDS.tiers)[0];
  const eventId = tierKey.slice(0, tierKey.indexOf('/'));
  const ticket = (over: Partial<TicketRow> = {}): TicketRow => ({
    id: '7f4a2c1e-9b3d-4e5f-8a6b-1c2d3e4f5a6b',
    event_id: CATALOGUE_IDS.events[eventId],
    tier_id: CATALOGUE_IDS.tiers[tierKey],
    qty: 2,
    code: 'a1b2c3d4e5f6a7b8c9',
    total_kobo: 2415000,
    status: 'valid',
    bought_at: '2026-12-05T12:00:00+00:00',
    holder: { first_name: 'Tobi', last_name: 'Adeyemi' },
    ...over,
  });

  test('a valid ticket, with the sample ids for a seeded event', () => {
    const tk = ticketFromRow(ticket(), same)!;
    assert.equal(tk.id, 'TK-7F4A2C1E');
    assert.equal(tk.eventId, eventId);
    assert.equal(`${tk.eventId}/${tk.tierId}`, tierKey);
    assert.equal(tk.total, 24150);
    assert.equal(tk.holder, 'Tobi Adeyemi');
  });

  test('waiting for payment or refunded: not shown', () => {
    assert.equal(ticketFromRow(ticket({ status: 'pending_payment' }), same), null);
    assert.equal(ticketFromRow(ticket({ status: 'refunded' }), same), null);
  });
});
