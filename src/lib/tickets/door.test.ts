/// <reference types="node" />
// The door with no signal (npm test): judging scans from the downloaded list, and syncing the queue.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { eventKey, signPass, type PassClaims } from '../../../supabase/functions/_shared/ticket-pass';
import { admitInKit, applyResults, doorCounts, judge, mergeKit, newScanId, pendingScans, scanOf, toServerScans, type DoorKit, type DoorKitRow, type Scan } from './door';

const EVENT = '9a7e5c3b-1d2f-4a6b-8c0e-2f4a6c8e0b1d';
const OTHER_EVENT = '1b3d5f7a-9c0e-4b2d-8f6a-0c2e4a6b8d0f';
const SECRET = 'test-secret-for-ticket-passes-0123456789';
const T1 = '5f0c2a8e-3b1d-4c7a-9e21-6d4f8b0a1c33';
const T2 = '6a1d3b9f-4c2e-4d8b-8f32-7e5a9c1b2d44';
const T3 = '7b2e4c0a-5d3f-4e9c-9a43-8f6b0d2c3e55';
const NEW = '8c3f5d1b-6e4a-4f0d-8b54-9a7c1e3d4f66';
const same = (ms: number) => ms;
const AT = Date.parse('2026-12-12T18:00:00Z');

const row = (over: Partial<DoorKitRow> = {}): DoorKitRow => ({
  event: { id: EVENT, title: 'Robotics Demo Night', starts_at: '2026-12-12T17:00:00Z', duration_min: 180, venue: 'Engineering Hall', status: 'published', capacity: 200, emoji: '🤖', gradient: 'ocean' },
  pass_key: null,
  full: true,
  next_since: '2026-12-12T16:58:00Z',
  tickets: [
    { id: T1, serial: 1, code: 'RSU-7Q4M-K92X', qty: 2, tier: 'Regular', holder: 'Amaka T.', status: 'valid', checked_in_at: null },
    { id: T2, serial: 3, code: 'RSU-2B8C-D4EF', qty: 1, tier: 'VIP', holder: 'Femi A.', status: 'valid', checked_in_at: null },
    { id: T3, serial: 1, code: 'RSU-9H7J-K3LM', qty: 1, tier: 'Regular', holder: 'Zara B.', status: 'refunded', checked_in_at: null },
  ],
  counts: { admitted: 0, expected: 3 },
  ...over,
});

async function setup() {
  const key = await eventKey(SECRET, EVENT);
  const kit = mergeKit(null, row({ pass_key: key.publicKey }), same, AT);
  const pass = (c: Partial<PassClaims> & { ticketId: string }) => signPass(key, EVENT, { serial: 1, qty: 1, holder: 'Someone', tier: 'Regular', ...c });
  return { key, kit, pass };
}

describe('the door: the list it keeps', () => {
  test('a full download replaces the list; a delta merges into it', () => {
    const kit = mergeKit(null, row({ pass_key: 'KEY' }), same, AT);
    assert.deepEqual(Object.keys(kit.tickets).sort(), [T1, T2, T3].sort());
    assert.equal(kit.since, '2026-12-12T16:58:00Z');
    const delta = mergeKit(
      kit,
      row({ full: false, pass_key: null, next_since: '2026-12-12T17:30:00Z', tickets: [{ id: T1, serial: 2, code: 'RSU-NEWC-ODE2', qty: 2, tier: 'Regular', holder: 'Dayo K.', status: 'valid', checked_in_at: null }] }),
      same,
      AT + 1000,
    );
    assert.equal(Object.keys(delta.tickets).length, 3, 'unchanged tickets stay');
    assert.equal(delta.tickets[T1].holder, 'Dayo K.', 'a transfer arrives as a change');
    assert.equal(delta.passKey, 'KEY', 'the key the phone already has is kept');
    assert.equal(delta.since, '2026-12-12T17:30:00Z');
    const fresh = mergeKit(delta, row({ tickets: [] }), same, AT);
    assert.equal(Object.keys(fresh.tickets).length, 0, 'a full download drops what it no longer lists');
  });

  test('counts people, not tickets', () => {
    const kit = mergeKit(null, row({ tickets: [...row().tickets, { id: NEW, serial: 1, code: 'X', qty: 4, tier: 'Table', holder: 'Bisi', status: 'used', checked_in_at: '2026-12-12T17:10:00Z' }] }), same, AT);
    assert.deepEqual(doorCounts(kit), { admitted: 4, expected: 7 });
  });
});

describe('the door: judging a scan offline', () => {
  test('a signed pass gets in once; the second scan is a duplicate with the first time', async () => {
    const { kit, pass } = await setup();
    const text = await pass({ ticketId: T1, qty: 2, holder: 'Amaka T.' });
    const first = judge(text, kit, []);
    assert.equal(first.outcome, 'admitted');
    assert.equal(first.ticketId, T1);
    assert.equal(first.qty, 2);
    const scan = scanOf(first, newScanId(), AT, true);
    const kit2 = admitInKit(kit, scan);
    const again = judge(text, kit2, [scan]);
    assert.equal(again.outcome, 'duplicate');
    assert.equal(again.firstAt, AT);
    // Even on a phone that forgot the kit change, its own scan log catches it.
    assert.equal(judge(text, kit, [scan]).outcome, 'duplicate');
  });

  test('the typed code works the same, however it is typed', async () => {
    const { kit } = await setup();
    const v = judge(' rsu 7q4m-k92x ', kit, []);
    assert.equal(v.outcome, 'admitted');
    assert.equal(v.method, 'code');
    assert.equal(v.ticketId, T1);
    assert.equal(judge('RSU-AAAA-BBBB', kit, []).outcome, 'unknown');
    assert.equal(judge('', kit, []).outcome, 'unknown');
  });

  test('a pass from before a transfer is stale; a newer one than the list is fine', async () => {
    const { kit, pass } = await setup();
    assert.equal(judge(await pass({ ticketId: T2, serial: 2 }), kit, []).outcome, 'stale_pass');
    assert.equal(judge(await pass({ ticketId: T2, serial: 3 }), kit, []).outcome, 'admitted');
    assert.equal(judge(await pass({ ticketId: T2, serial: 4 }), kit, []).outcome, 'admitted', 'passed on after the last download');
  });

  test('refunded tickets and cancelled events are refused', async () => {
    const { kit, pass } = await setup();
    assert.equal(judge(await pass({ ticketId: T3 }), kit, []).outcome, 'refunded');
    assert.equal(judge('RSU-9H7J-K3LM', kit, []).outcome, 'refunded');
    const off: DoorKit = { ...kit, event: { ...kit.event, status: 'cancelled' } };
    assert.equal(judge(await pass({ ticketId: T1 }), off, []).outcome, 'cancelled');
    assert.equal(judge('RSU-7Q4M-K92X', off, []).outcome, 'cancelled');
  });

  test('another event’s pass, or a forged one, says only that, and never names a ticket', async () => {
    const { kit } = await setup();
    const otherKey = await eventKey(SECRET, OTHER_EVENT);
    const other = await signPass(otherKey, OTHER_EVENT, { ticketId: T1, serial: 1, qty: 1, holder: 'Amaka T.', tier: 'Regular' });
    const v = judge(other, kit, []);
    assert.equal(v.outcome, 'wrong_event');
    assert.equal(v.ticketId, null, 'an unverified ticket id is never sent to the server');
    assert.equal(v.holder, '');
    assert.equal(judge('CH1.garbage', kit, []).outcome, 'unknown');
  });

  test('without the event key the door asks for a refresh instead of guessing', async () => {
    const { kit, pass } = await setup();
    const v = judge(await pass({ ticketId: T1 }), { ...kit, passKey: null }, []);
    assert.equal(v.outcome, 'unknown');
    assert.equal(v.reason, 'no_key');
  });

  test('a signed pass for a ticket bought after the download gets in, once', async () => {
    const { kit, pass } = await setup();
    const text = await pass({ ticketId: NEW, holder: 'Kelechi N.' });
    const v = judge(text, kit, []);
    assert.equal(v.outcome, 'admitted');
    assert.equal(v.reason, 'not_in_list');
    const scan = scanOf(v, newScanId(), AT, true);
    assert.equal(judge(text, admitInKit(kit, scan), [scan]).outcome, 'duplicate');
  });
});

describe('the door: syncing scans made offline', () => {
  test('the queue goes up with network times; answers mark scans synced and the list learns', async () => {
    const { kit, pass } = await setup();
    const a = scanOf(judge(await pass({ ticketId: T1, qty: 2 }), kit, []), newScanId(), AT, true);
    const b = scanOf(judge('RSU-2B8C-D4EF', kit, [a]), newScanId(), AT + 60_000, true);
    const junk = scanOf(judge('nope', kit, [a, b]), newScanId(), AT + 90_000, true);
    const scans = [a, b, junk];
    assert.equal(pendingScans(scans).length, 3, 'refused scans sync too, so the organisers’ counts include them');
    const sent = toServerScans(pendingScans(scans), 'door-phone-1', (ms) => ms + 5000);
    assert.deepEqual(sent[0], { scan_id: a.scanId, ticket_id: T1, serial: 1, scanned_at: new Date(AT + 5000).toISOString(), device: 'door-phone-1', method: 'qr' });
    assert.equal(sent[1].method, 'code');
    assert.equal(sent[2].ticket_id, null);

    // Another door let T2 in a minute earlier: the server keeps that one and flags ours.
    const earlier = new Date(AT - 60_000).toISOString();
    const { scans: after, kit: kit2 } = applyResults(
      scans,
      kit,
      [
        { scan_id: a.scanId, outcome: 'admitted', ticket_id: T1, first_scanned_at: null },
        { scan_id: b.scanId, outcome: 'duplicate', ticket_id: T2, first_scanned_at: earlier },
        { scan_id: junk.scanId, outcome: 'unknown', ticket_id: null, first_scanned_at: null },
      ],
      same,
    );
    assert.deepEqual(after.map((s) => s.synced), [true, true, true]);
    assert.equal(after[0].flagged, false);
    assert.equal(after[1].flagged, true, 'let in here, but another door got there first');
    assert.equal(after[1].firstAt, AT - 60_000);
    assert.equal(after[2].flagged, false);
    assert.equal(kit2?.tickets[T1].status, 'used');
    assert.equal(kit2?.tickets[T2].status, 'used');
    assert.equal(kit2?.tickets[T2].checkedInAt, AT - 60_000, 'the earliest check-in time wins');
    assert.equal(pendingScans(after).length, 0);
  });

  test('a scan the server never answered stays queued; answering twice changes nothing', async () => {
    const { kit } = await setup();
    const a: Scan = scanOf(judge('RSU-7Q4M-K92X', kit, []), newScanId(), AT, true);
    const b: Scan = scanOf(judge('RSU-2B8C-D4EF', kit, [a]), newScanId(), AT, true);
    const once = applyResults([a, b], kit, [{ scan_id: a.scanId, outcome: 'admitted', ticket_id: T1, first_scanned_at: null }], same);
    assert.deepEqual(pendingScans(once.scans).map((s) => s.scanId), [b.scanId]);
    const twice = applyResults(once.scans, once.kit, [{ scan_id: a.scanId, outcome: 'admitted', ticket_id: T1, first_scanned_at: null }], same);
    assert.deepEqual(twice.scans, once.scans);
  });

  test('scan ids are uuids', () => {
    const ids = new Set(Array.from({ length: 50 }, newScanId));
    assert.equal(ids.size, 50);
    for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
