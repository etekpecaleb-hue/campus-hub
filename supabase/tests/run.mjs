// Runs every migration on an in-memory Postgres (PGlite) and checks the rules that matter:
// who can see what, server-computed fees, sealed deliveries, escrow, payouts and announcements.
//
//   npm run db:test
//
// Supabase's auth schema is replaced by a small stand-in (tests/auth-stub.sql): auth.uid() reads
// the same `request.jwt.claim.sub` setting Supabase uses, and the anon/authenticated/service_role
// roles exist, so row-level security behaves as it will in production.

import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { testRecords } from './records.mjs';
import { hqChecks } from './hq-checks.mjs';
import { notifyChecks } from './notify-checks.mjs';
import { mediaChecks } from './media-checks.mjs';
import { catalogueChecks } from './catalogue-checks.mjs';
import { chatChecks } from './chat-checks.mjs';
import { dispatchChecks } from './dispatch-checks.mjs';
import { eventsChecks } from './events-checks.mjs';
import { feedChecks } from './feed-checks.mjs';
import { libraryChecks } from './library-checks.mjs';
import { callsChecks } from './calls-checks.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const migrations = join(here, '..', 'migrations');
const db = new PGlite({ extensions: { pgcrypto } });

let passed = 0;
let failed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${cond || !extra ? '' : ` — ${extra}`}`);
};

async function exec(sql) {
  await db.exec(sql);
}
async function one(sql, params = []) {
  return (await db.query(sql, params)).rows[0];
}
async function rows(sql, params = []) {
  return (await db.query(sql, params)).rows;
}

/** Run `fn` as a signed-in user (role `authenticated`), or as a guest when `id` is null. */
async function as(id, fn) {
  await exec(id ? `set role authenticated; select set_config('request.jwt.claim.sub', '${id}', false);` : `set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try {
    return await fn();
  } finally {
    await exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
async function fails(fn, match) {
  try {
    await fn();
    return false;
  } catch (e) {
    return match ? String(e.message).includes(match) : true;
  }
}

process.on('unhandledRejection', (e) => {
  console.error(`
  ✗ stopped: ${e?.message ?? e}${e?.where ? ` (${e.where})` : ''}`);
  process.exit(1);
});

// ── Set up ───────────────────────────────────────────────────────────────────────────────────
await exec(readFileSync(join(here, 'auth-stub.sql'), 'utf8'));
await exec(readFileSync(join(here, 'storage-stub.sql'), 'utf8'));
await exec(readFileSync(join(here, 'realtime-stub.sql'), 'utf8'));
for (const f of readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await exec(readFileSync(join(migrations, f), 'utf8'));
  } catch (e) {
    console.error(`Migration ${f} failed: ${e.message}`);
    process.exit(1);
  }
}
console.log('Migrations applied.');

const U = {
  ada: '00000000-0000-0000-0000-00000000000a',     // student, CS 300L undergraduate
  bayo: '00000000-0000-0000-0000-00000000000b',    // student, Physics Masters postgraduate
  owner: '00000000-0000-0000-0000-00000000000c',   // vendor owner
  emeka: '00000000-0000-0000-0000-00000000000d',   // Trusted runner
  newbie: '00000000-0000-0000-0000-00000000000e',  // New runner
  ictc: '00000000-0000-0000-0000-00000000000f',
  sugug: '00000000-0000-0000-0000-000000000010',
  sugpg: '00000000-0000-0000-0000-000000000011',
  lecturer: '00000000-0000-0000-0000-000000000012',
};

await exec(`
  insert into campuses (id, name, short_name, city) values ('rsu', 'Rivers State University', 'RSU', 'Port Harcourt');
  insert into faculties (id, campus_id, name) values ('10000000-0000-0000-0000-000000000001', 'rsu', 'Faculty of Science');
  insert into departments (id, campus_id, faculty_id, name) values
    ('20000000-0000-0000-0000-000000000001', 'rsu', '10000000-0000-0000-0000-000000000001', 'Computer Science'),
    ('20000000-0000-0000-0000-000000000002', 'rsu', '10000000-0000-0000-0000-000000000001', 'Physics');
  insert into drop_spots (id, campus_id, label, kind) values ('hostel-a-gate', 'rsu', 'Hostel A gate', 'student');
`);
for (const [name, id] of Object.entries(U)) {
  await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+23480000000${Object.keys(U).indexOf(name)}', '{"campus_id":"rsu","first_name":"${name}","last_name":"Test"}')`);
}
await exec(`
  insert into user_roles (user_id, campus_id, role) values
    ('${U.ada}', 'rsu', 'student'), ('${U.bayo}', 'rsu', 'student'), ('${U.emeka}', 'rsu', 'student'), ('${U.emeka}', 'rsu', 'runner'),
    ('${U.newbie}', 'rsu', 'runner'), ('${U.ictc}', 'rsu', 'ictc'), ('${U.sugug}', 'rsu', 'sug_ug'), ('${U.sugpg}', 'rsu', 'sug_pg'),
    ('${U.lecturer}', 'rsu', 'staff');
  insert into student_records (user_id, campus_id, matric_no, level, programme, faculty_id, department_id, verified_at) values
    ('${U.ada}', 'rsu', 'RSU/001', '300L', 'undergraduate', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', now()),
    ('${U.bayo}', 'rsu', 'RSU/002', 'Masters', 'postgraduate', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', now());
  insert into runners (user_id, campus_id, tier, active, verified_at) values
    ('${U.emeka}', 'rsu', 'trusted', true, now()), ('${U.newbie}', 'rsu', 'new', true, now());
  insert into vendors (id, campus_id, slug, name, category, delivery_fee_kobo, free_delivery_over_kobo, is_open) values
    ('30000000-0000-0000-0000-000000000001', 'rsu', 'grill', 'Grill Masters', 'food', 50000, 1000000, true);
  insert into vendor_members (vendor_id, user_id, role) values ('30000000-0000-0000-0000-000000000001', '${U.owner}', 'owner');
  insert into products (id, vendor_id, name, price_kobo, stock) values
    ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Jollof rice', 150000, 10),
    ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'Chicken', 150000, null);
`);
const V = '30000000-0000-0000-0000-000000000001';
const lines = JSON.stringify([
  { product_id: '40000000-0000-0000-0000-000000000001', qty: 2 },
  { product_id: '40000000-0000-0000-0000-000000000002', qty: 1 },
]);

// ── Privacy ──────────────────────────────────────────────────────────────────────────────────
console.log('\nPrivacy');
ok('a student sees their own phone number', (await as(U.ada, () => rows(`select phone from profile_private`))).length === 1);
ok('a student cannot see anyone else’s phone number', (await as(U.ada, () => rows(`select * from profile_private where id <> '${U.ada}'`))).length === 0);
ok('a guest can browse stores', (await as(null, () => rows(`select * from vendors`))).length === 1);
ok('a guest cannot read profiles', await fails(() => as(null, () => rows(`select * from profiles`))));

// ── Placing an order ─────────────────────────────────────────────────────────────────────────
console.log('\nOrders');
ok('a runner who is not a student or staff cannot order', await as(U.newbie, () => fails(() => one(`select place_order('${V}', '${lines}', 'delivery', 'hostel-a-gate', 'ASAP', 'transfer')`), 'verified_students_and_staff_only')));
const orderId = (await as(U.ada, () => one(`select place_order('${V}', '${lines}', 'delivery', 'hostel-a-gate', 'ASAP', 'transfer') as id`))).id;
const o1 = await one(`select * from orders where id = $1`, [orderId]);
// ₦4,500 subtotal → ₦500 delivery (promo starts at ₦10,000) → ₦100 service (under ₦5,000) → ₦5,100
ok('the server prices the order (₦4,500 + ₦500 delivery + ₦100 service = ₦5,100)', Number(o1.total_kobo) === 510000, `got ${o1.total_kobo}`);
ok('food orders are marked edible', o1.edible === true);
ok('another student cannot see the order', (await as(U.bayo, () => rows(`select * from orders where id = '${orderId}'`))).length === 0);
ok('the store can see the order', (await as(U.owner, () => rows(`select * from orders where id = '${orderId}'`))).length === 1);
ok('the store cannot read the pickup code', (await as(U.owner, () => rows(`select * from order_secrets where order_id = '${orderId}'`))).length === 0);
ok('the buyer can read their pickup code', (await as(U.ada, () => rows(`select * from order_secrets where order_id = '${orderId}'`))).length === 1);
ok('the buyer cannot change the status directly', await as(U.ada, () => fails(() => exec(`update orders set status = 'delivered' where id = '${orderId}'`))));
ok('the buyer cannot change the price directly', await as(U.ada, () => fails(() => exec(`update orders set total_kobo = 1 where id = '${orderId}'`))));
ok('nobody but the server can record a payment', await as(U.ada, () => fails(() => exec(`select record_payment('x', 1)`))));

// Paystack confirmed the charge (server, service role).
await exec(`select create_payment('order', '${orderId}', 'PSK-1'); select record_payment('PSK-1', 510000);`);
ok('payment holds the money in escrow', Number((await one(`select sum(amount_kobo) s from ledger_entries where order_id = $1 and account = 'escrow'`, [orderId])).s) === 510000);
ok('payment takes the items out of stock', (await one(`select stock from products where id = '40000000-0000-0000-0000-000000000001'`)).stock === 8);
ok('a duplicate webhook changes nothing', await (async () => { await exec(`select record_payment('PSK-1', 510000)`); return Number((await one(`select count(*) c from ledger_entries where order_id = $1`, [orderId])).c) === 1; })());
ok('a paid order cannot be charged again', await fails(() => exec(`select create_payment('order', '${orderId}', 'PSK-2')`), 'nothing_to_pay'));
const oWrong = (await as(U.ada, () => one(`select place_order('${V}', '${lines}', 'pickup', null, 'ASAP', 'card') as id`))).id;
await exec(`select create_payment('order', '${oWrong}', 'PSK-W')`);
ok('a charge for the wrong amount is rejected', await fails(() => exec(`select record_payment('PSK-W', 100)`), 'amount_mismatch'));
ok('…and the order stays unpaid', (await one(`select status from orders where id = $1`, [oWrong])).status === 'pending_payment');

// ── Store → runner → door ────────────────────────────────────────────────────────────────────
console.log('\nSealed delivery');
await as(U.owner, () => exec(`select vendor_update_order('${orderId}', 'accepted'); select vendor_update_order('${orderId}', 'preparing');`));
ok('a delivery cannot be marked ready without a seal number', await as(U.owner, () => fails(() => exec(`select vendor_update_order('${orderId}', 'ready')`), 'seal_required')));
await as(U.owner, () => exec(`select vendor_update_order('${orderId}', 'ready', 'SEAL-123456')`));
ok('a New runner cannot take a food order', await as(U.newbie, () => fails(() => exec(`select runner_accept('${orderId}')`), 'trusted_runners_only')));
ok('a Trusted runner is assigned', (await as(U.emeka, () => one(`select runner_accept('${orderId}') as r`))).r === 'assigned');
ok('the runner must scan the right seal at the store', await as(U.emeka, () => fails(() => exec(`select runner_pickup('${orderId}', 'SEAL-000000')`), 'seal_mismatch')));
await as(U.emeka, () => exec(`select runner_pickup('${orderId}', 'SEAL-123456')`));
ok('a different seal at the door is refused', await as(U.ada, () => fails(() => exec(`select confirm_delivery('${orderId}', 'SEAL-999999')`), 'seal_mismatch')));
await as(U.ada, () => exec(`select confirm_delivery('${orderId}', 'SEAL-123456')`));
const led = Object.fromEntries((await rows(`select account, sum(amount_kobo)::bigint s from ledger_entries where order_id = $1 group by account`, [orderId])).map((r) => [r.account, Number(r.s)]));
ok('escrow is fully released', led.escrow === 0, JSON.stringify(led));
ok('the store gets its sales less 6% (₦4,230)', led.vendor === 423000, JSON.stringify(led));
ok('the runner gets 85% of the delivery fee (₦425)', led.runner === 42500, JSON.stringify(led));
ok('Campus Hub keeps the rest (₦270 commission + ₦100 service + ₦75 delivery)', led.platform === 44500, JSON.stringify(led));
ok('the runner’s drop count goes up', (await one(`select drops from runners where user_id = $1`, [U.emeka])).drops === 1);
ok('the runner sees ₦425 available', Number((await as(U.emeka, () => one(`select available_balance('runner', '${U.emeka}') b`))).b) === 42500);
ok('a student cannot read a runner’s balance', await as(U.ada, () => fails(() => one(`select available_balance('runner', '${U.emeka}') b`), 'not_yours')));
ok('a student cannot read a store’s balance', await as(U.ada, () => fails(() => one(`select available_balance('vendor', '${V}') b`), 'not_yours')));
ok('the store owner reads the store’s balance', Number((await as(U.owner, () => one(`select available_balance('vendor', '${V}') b`))).b) === 423000);
ok('a guest cannot read balances at all', await as(null, () => fails(() => one(`select available_balance('runner', '${U.emeka}') b`))));
ok('a payout needs a verified bank account first', await as(U.emeka, () => fails(() => exec(`select request_payout('runner', '${U.emeka}', 42500)`), 'payout_account')));
ok('a runner cannot withdraw someone else’s money', await as(U.newbie, () => fails(() => exec(`select request_payout('runner', '${U.emeka}', 100)`), 'not_yours')));
ok('a student cannot see the store’s earnings', (await as(U.ada, () => rows(`select * from ledger_entries where account = 'vendor'`))).length === 0);

// Broken seal → refund.
const o2 = (await as(U.ada, () => one(`select place_order('${V}', '${lines}', 'delivery', 'hostel-a-gate', 'ASAP', 'card') as id`))).id;
await exec(`select create_payment('order', '${o2}', 'PSK-3'); select record_payment('PSK-3', 510000);`);
await as(U.owner, () => exec(`select vendor_update_order('${o2}', 'accepted'); select vendor_update_order('${o2}', 'preparing'); select vendor_update_order('${o2}', 'ready', 'SEAL-2');`));
await as(U.emeka, () => exec(`select runner_accept('${o2}'); select runner_pickup('${o2}', 'SEAL-2');`));
await as(U.ada, () => exec(`select refuse_delivery('${o2}')`));
const led2 = Object.fromEntries((await rows(`select account, sum(amount_kobo)::bigint s from ledger_entries where order_id = $1 group by account`, [o2])).map((r) => [r.account, Number(r.s)]));
ok('a broken seal refunds every naira and pays nobody', led2.escrow === 0 && led2.buyer === 510000 && !led2.runner && !led2.vendor, JSON.stringify(led2));
ok('a broken seal is reported to the team', Number((await one(`select count(*) c from reports where target_id = $1`, [o2])).c) === 1);

// Pickup with the code.
const o3 = (await as(U.ada, () => one(`select place_order('${V}', '${lines}', 'pickup', null, 'ASAP', 'ussd') as id`))).id;
await exec(`select create_payment('order', '${o3}', 'PSK-4'); select record_payment('PSK-4', ${Number((await one(`select total_kobo from orders where id = $1`, [o3])).total_kobo)});`);
await as(U.owner, () => exec(`select vendor_update_order('${o3}', 'accepted'); select vendor_update_order('${o3}', 'preparing'); select vendor_update_order('${o3}', 'ready');`));
ok('pickup has no delivery fee', Number((await one(`select delivery_kobo from orders where id = $1`, [o3])).delivery_kobo) === 0);
ok('the wrong pickup code is refused', await as(U.owner, () => fails(() => exec(`select collect_pickup('${o3}', 'xxxx')`), 'wrong_code')));
const code = (await one(`select pickup_code from order_secrets where order_id = $1`, [o3])).pickup_code;
await as(U.owner, () => exec(`select collect_pickup('${o3}', '${code}')`));
ok('the right code completes the pickup', (await one(`select status from orders where id = $1`, [o3])).status === 'collected');

// ── Announcements ────────────────────────────────────────────────────────────────────────────
console.log('\nAnnouncements');
await as(U.ictc, () => exec(`insert into announcements (campus_id, sender, sent_by, title, body, scope, targets) values ('rsu', 'university', '${U.ictc}', 'CSC lab closed', 'The computer lab is closed on Monday.', 'department', array['20000000-0000-0000-0000-000000000001'])`));
await as(U.sugpg, () => exec(`insert into announcements (campus_id, sender, sent_by, title, body, programme) values ('rsu', 'sug-pg', '${U.sugpg}', 'PG seminar', 'Monthly research seminars begin.', 'postgraduate')`));
ok('the Computer Science student sees the department notice', (await as(U.ada, () => rows(`select title from announcements`))).some((r) => r.title === 'CSC lab closed'));
ok('the undergraduate does not see the postgraduate notice', !(await as(U.ada, () => rows(`select title from announcements`))).some((r) => r.title === 'PG seminar'));
ok('the Physics postgraduate sees the PG notice but not the CS one', await as(U.bayo, async () => { const t = (await rows(`select title from announcements`)).map((r) => r.title); return t.includes('PG seminar') && !t.includes('CSC lab closed'); }));
ok('the undergraduate SUG cannot send as the postgraduate SUG', await as(U.sugug, () => fails(() => exec(`insert into announcements (campus_id, sender, sent_by, title, body, programme) values ('rsu', 'sug-pg', '${U.sugug}', 'Hello all', 'Not allowed to send this.', 'postgraduate')`))));
ok('the undergraduate SUG cannot reach postgraduates', await as(U.sugug, () => fails(() => exec(`insert into announcements (campus_id, sender, sent_by, title, body, programme) values ('rsu', 'sug-ug', '${U.sugug}', 'Hello all', 'Not allowed to send this.', 'postgraduate')`))));
ok('a student cannot send announcements', await as(U.ada, () => fails(() => exec(`insert into announcements (campus_id, sender, sent_by, title, body) values ('rsu', 'university', '${U.ada}', 'Fake notice', 'Pretending to be the school.')`))));
ok('lecturers see whole-school notices only', await as(U.lecturer, async () => (await rows(`select title from announcements`)).length === 0));

// ── Chats ────────────────────────────────────────────────────────────────────────────────────
console.log('\nChats');
await exec(`
  insert into chats (id, campus_id, kind, title, created_by) values ('50000000-0000-0000-0000-000000000001', 'rsu', 'announcement', 'CSC 300L notices', '${U.lecturer}');
  insert into chat_members (chat_id, user_id, admin) values ('50000000-0000-0000-0000-000000000001', '${U.lecturer}', true), ('50000000-0000-0000-0000-000000000001', '${U.ada}', false);
`);
ok('only admins post in an announcement channel', await as(U.ada, () => fails(() => exec(`insert into messages (chat_id, sender_id, body) values ('50000000-0000-0000-0000-000000000001', '${U.ada}', 'hi')`))));
await as(U.lecturer, () => exec(`insert into messages (chat_id, sender_id, body) values ('50000000-0000-0000-0000-000000000001', '${U.lecturer}', 'Test on Friday')`));
ok('members read the channel', (await as(U.ada, () => rows(`select * from messages`))).length === 1);
ok('non-members cannot read it', (await as(U.bayo, () => rows(`select * from messages`))).length === 0);
ok('nobody can send as someone else', await as(U.ada, () => fails(() => exec(`insert into messages (chat_id, sender_id, body) values ('50000000-0000-0000-0000-000000000001', '${U.lecturer}', 'fake')`))));

// ── Student records, verification and sign-in access (records.mjs) ─────────────────────────
await testRecords({ exec, one, rows, as, fails, ok, U });

// ── Paystack gateway (tests/payments.mjs) ────────────────────────────────────────────────────
await (await import('./payments.mjs')).default({ exec, one, rows, as, fails, ok, U, V, lines });

// ── CaChi HQ (flags, settings, campuses, access, audit log) ──────────────────────────────────
await hqChecks({ exec, one, rows, as, fails, ok, U });

// ── Notifications (tests/notify-checks.mjs) ──────────────────────────────────────────────────
await notifyChecks({ exec, one, rows, as, fails, ok, U });

// ── Media and storage (buckets, file rules, ID cards, Trends uploads) ───────────────────────
await mediaChecks({ exec, one, rows, as, fails, ok });

// ── The catalogue: seeded stores and events, store staff, hours, seeded orders (tests/catalogue-checks.mjs) ─
await catalogueChecks({ exec, one, rows, as, fails, ok, U });

// ── Chats: spaces, members, blocks, rate limits, edits, alerts, live channels (tests/chat-checks.mjs) ─
await chatChecks({ exec, one, rows, as, fails, ok, U });

// ── Delivery dispatch: offers, job limits, seals, holds, live location (tests/dispatch-checks.mjs) ─
await dispatchChecks({ exec, one, rows, as, fails, ok });

// ── Events and tickets: organisers, holds, the door, transfers, cancelling, dues (tests/events-checks.mjs) ─
await eventsChecks({ exec, one, rows, as, fails, ok, U });

// ── Feed and Trends: posts, polls, comments, follows, stories, reports, ranking (tests/feed-checks.mjs) ─
await feedChecks({ exec, one, rows, as, fails, ok });

// ── The library and AI study help: review, search, downloads, takedowns, AI limits (tests/library-checks.mjs) ─
await libraryChecks({ exec, one, rows, as, fails, ok });

// ── Calls: who may call, ringing, missed calls, groups, runners, the provider (tests/calls-checks.mjs) ─
await callsChecks({ exec, one, rows, as, fails, ok });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
