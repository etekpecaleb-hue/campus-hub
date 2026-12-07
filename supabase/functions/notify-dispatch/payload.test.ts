import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as payload from './payload.ts';
import { buildPush, buildSms, isQuiet, localHour, redact, redactPair, safeHref, type Claimed, type Device } from './payload.ts';

const NOW = Date.UTC(2026, 11, 5, 12, 0); // 1:00 pm in Lagos
const device: Device = { id: 'dev-a', token: 'ExponentPushToken[test-device-a]', platform: 'android' };

function row(over: Partial<Claimed> = {}): Claimed {
  return {
    id: 42,
    user_id: 'user-kemi',
    portal: 'student',
    category: 'orders',
    priority: 'normal',
    title: 'CH-1001 is ready',
    body: 'Mama Put → Hostel A gate',
    href: '/order/b1d0c0de-0000-4000-8000-00000000abcd',
    notification_id: 'b1d0c0de-0000-4000-8000-00000000beef',
    attempts: 1,
    expires_at: new Date(NOW + 3 * 3600_000).toISOString(),
    quiet_hours: false,
    time_zone: 'Africa/Lagos',
    unread: 3,
    devices: [device],
    sent_before: 0,
    sms_phone: null,
    ...over,
  };
}

// ── The rule: no pickup/handover code, seal number or ticket code in a push or a text ──────────

/** How the test calls each builder. A new `build*` export must be added here, or the test fails. */
const CALL: Record<string, (r: Claimed) => unknown> = {
  buildPush: (r) => buildPush(r, device, NOW),
  buildSms: (r) => buildSms(r),
};

/** [title, body, href, the code that must not come out] */
const LEAKS: [string, string | null, string | null, string][] = [
  ['Your pickup code is 4821', null, null, '4821'],
  ['Pickup code', '4821 · show it at the counter', null, '4821'],
  ['Ready for pickup', 'Code: 4821. Mama Put, Block C', null, '4821'],
  ['4821 is your handover code', null, null, '4821'],
  ['PIN 4821', 'Give it to the runner at the door', null, '4821'],
  ['Pickup code for CH-1234 is 4821', null, null, '4821'],
  ['Sign-in', 'Your code is 582014', null, '582014'],
  ['Seal number', 'KXR-482', null, 'KXR-482'],
  ['On the way', 'Check the seal (KXR–482) before you scan', null, 'KXR–482'],
  ['On the way', 'KXR-482 is on your bag', null, 'KXR-482'],
  ['Bag sealed', 'Seal SEAL-7070 on your bag', null, 'SEAL-7070'],
  ['Your ticket', 'Ticket code 9f3a6c2e81b47d05aa at the door', null, '9f3a6c2e81b47d05aa'],
  ['Entry', 'Show 9F3A6C2E81B47D05AA at the gate', null, '9F3A6C2E81B47D05AA'],
  ['CH-1001 is ready', 'Collect it at the counter', '/order/abc?code=4821', '4821'],
  ['CH-1001 is ready', 'Collect it at the counter', '/order/abc?seal=KXR-482&tab=x', 'KXR-482'],
  ['CH-1001 is ready', 'Collect it at the counter', '/order/KXR-482', 'KXR-482'],
];

/** The ways a code could come out: as written, with a plain dash, upper or lower case. */
const forms = (code: string) => [...new Set([code, code.replace(/[‐‑‒–—]/g, '-'), code.toLowerCase(), code.toUpperCase()])];

test('every payload builder is covered by this test', () => {
  const builders = Object.keys(payload).filter((name) => name.startsWith('build'));
  assert.ok(builders.length >= 2);
  for (const name of builders) assert.ok(CALL[name], `${name} must be added to CALL in payload.test.ts (and so to the code-leak check)`);
});

test('no payload builder ever lets a pickup code, seal number or ticket code through', () => {
  for (const [name, call] of Object.entries(CALL)) {
    for (const [title, body, href, code] of LEAKS) {
      for (const priority of ['normal', 'critical'] as const) {
        const out = JSON.stringify(call(row({ title, body, href, priority, quiet_hours: true })));
        for (const form of forms(code)) assert.ok(!out.includes(form), `${name} leaked "${form}" from "${title}" / "${body}" / ${href}: ${out}`);
      }
    }
  }
});

test('the codes the database scrubs come out of redact() too, in any field', () => {
  assert.equal(redact('Your pickup code is 4821'), 'Your pickup code is ••••');
  assert.equal(redact('Seal KXR-482 · CH-1001'), 'Seal •••• · CH-1001');
  assert.equal(redact('Ticket 9f3a6c2e81b47d05aa'), 'Ticket ••••');
  assert.deepEqual(redactPair('Pickup code', '4821 · at the counter'), ['Pickup code', '•••• · at the counter']);
  assert.deepEqual(redactPair('Pickup code', null), ['Pickup code', '']);
});

test('everyday notifications read the same after the guard', () => {
  for (const text of [
    'CH-4821 is ready for pickup',
    'Ready for pickup: CH-4821',
    'Order CH-1234 · ₦4,500',
    'Rider is your runner',
    'CH-1001 · Trusted runner · 120 drops',
    'Mama Put → Hostel A gate · you earn ₦425',
    'Refund on its way for CH-7070',
    'Kemi sent you a ticket',
    'Starts at 4:30 PM in Main Hall',
    'Level 300 students: register by Friday',
    'You’re going to Tech Week 2026',
    'Ready for pickup at 9:00 PM',
    'Tech Week has moved: now Sat 12 Dec, 4:30 PM at Main Hall',
    'Call 08031234567 if you need help',
  ]) {
    assert.equal(redact(text), text, text);
  }
});

test('links stay inside the app and lose anything secret-looking', () => {
  assert.equal(safeHref('/order/b1d0c0de-0000-4000-8000-00000000abcd'), '/order/b1d0c0de-0000-4000-8000-00000000abcd');
  assert.equal(safeHref('/announcements'), '/announcements');
  assert.equal(safeHref('/business?tab=orders'), '/business?tab=orders');
  assert.equal(safeHref('/order/1?code=4821&tab=a'), '/order/1?tab=a');
  assert.equal(safeHref('/order/KXR-482'), null);
  assert.equal(safeHref('/ticket/4821'), null);
  assert.equal(safeHref('//evil.example/x'), null);
  assert.equal(safeHref('https://evil.example'), null);
  assert.equal(safeHref('/x"><script>'), null);
  assert.equal(safeHref(null), null);
});

// ── What a push looks like ─────────────────────────────────────────────────────────────────────

test('a push: short text, an internal link, the badge, and it replaces itself if sent twice', () => {
  const m = buildPush(row({ title: 'x'.repeat(300), body: 'y '.repeat(300) }), device, NOW);
  assert.equal(m.to, device.token);
  assert.ok(m.title.length <= 120 && m.title.endsWith('…'));
  assert.ok(m.body && m.body.length <= 240);
  assert.deepEqual(m.data, { href: '/order/b1d0c0de-0000-4000-8000-00000000abcd', notificationId: 'b1d0c0de-0000-4000-8000-00000000beef', portal: 'student', category: 'orders' });
  assert.equal(m.badge, 3);
  assert.equal(m.collapseId, 'n42');
  assert.equal(m.tag, 'n42');
  assert.equal(m.ttl, 3 * 3600);
  assert.equal(m.channelId, 'orders');
  assert.equal(m.priority, 'high');
  assert.equal(m.sound, 'default');
});

test('a push past its time still gets a minute; a push with no body has none', () => {
  const m = buildPush(row({ body: null, expires_at: new Date(NOW - 1000).toISOString() }), device, NOW);
  assert.equal(m.ttl, 60);
  assert.equal('body' in m, false);
});

test('announcements and events use the campus channel at normal priority; chats their own', () => {
  assert.equal(buildPush(row({ category: 'announcements' }), device, NOW).channelId, 'campus');
  assert.equal(buildPush(row({ category: 'announcements' }), device, NOW).priority, 'default');
  assert.equal(buildPush(row({ category: 'announcements', priority: 'urgent' }), device, NOW).priority, 'high');
  assert.equal(buildPush(row({ category: 'events' }), device, NOW).channelId, 'campus');
  assert.equal(buildPush(row({ category: 'chats' }), device, NOW).channelId, 'chats');
});

test('a ringing call is urgent on the calls channel, even in quiet hours; a missed call is hushed then', () => {
  const ring = row({ category: 'calls', priority: 'urgent', title: 'Amara', body: 'Incoming voice call', href: '/chat/b1d0c0de-0000-4000-8000-00000000cafe', quiet_hours: true });
  const night = Date.UTC(2026, 11, 5, 23, 30);
  assert.equal(buildPush(ring, device, night).channelId, 'calls');
  assert.equal(buildPush(ring, device, night).priority, 'high');
  assert.equal(buildPush(ring, device, night).sound, 'default');
  const missed = row({ category: 'calls', title: 'Missed voice call', body: 'Amara', quiet_hours: true });
  assert.equal(buildPush(missed, device, NOW).channelId, 'calls');
  assert.equal(buildPush(missed, device, night).channelId, 'quiet');
});

// ── Quiet hours (on the campus clock) ──────────────────────────────────────────────────────────

test('quiet hours run 11 pm to 6 am on the campus clock and hush only normal pushes', () => {
  const lateNight = Date.UTC(2026, 11, 5, 23, 30); // 12:30 am in Lagos
  assert.equal(localHour(lateNight, 'Africa/Lagos'), 0);
  assert.equal(localHour(lateNight, 'Not/AZone'), 0, 'an unknown zone falls back to Lagos time');
  const quiet = row({ quiet_hours: true, category: 'announcements' });
  assert.equal(isQuiet(quiet, lateNight), true);
  assert.equal(isQuiet(quiet, NOW), false);
  assert.equal(isQuiet({ ...quiet, quiet_hours: false }, lateNight), false);
  assert.equal(isQuiet({ ...quiet, priority: 'urgent' }, lateNight), false);
  assert.equal(isQuiet({ ...quiet, priority: 'critical' }, lateNight), false);
  assert.equal(isQuiet(quiet, Date.UTC(2026, 11, 5, 4, 59)), true, '5:59 am');
  assert.equal(isQuiet(quiet, Date.UTC(2026, 11, 5, 5, 0)), false, '6:00 am');
  assert.equal(isQuiet(quiet, Date.UTC(2026, 11, 5, 21, 59)), false, '10:59 pm');

  const hushed = buildPush(quiet, device, lateNight);
  assert.equal(hushed.channelId, 'quiet');
  assert.equal(hushed.interruptionLevel, 'passive');
  assert.equal(hushed.priority, 'default');
  assert.equal('sound' in hushed, false);
  const critical = buildPush({ ...quiet, category: 'orders', priority: 'critical' }, device, lateNight);
  assert.equal(critical.channelId, 'orders');
  assert.equal(critical.sound, 'default');
  assert.equal(critical.interruptionLevel, 'active');
});

// ── The SMS fallback ───────────────────────────────────────────────────────────────────────────

test('a text is one plain GSM message that says it is from Campus Hub', () => {
  const text = buildSms(row({ title: 'Rider is on the way with CH-1001', body: 'Mama Put → Hostel A gate · ₦1,200 · “be at the gate”' }));
  assert.ok(text.startsWith('Campus Hub: '));
  assert.ok(text.length <= 160);
  assert.match(text, /^[\x20-\x7e]*$/);
  assert.ok(text.includes('N1,200'));
  assert.ok(text.includes('->'));
  const long = buildSms(row({ title: 'Rider is on the way', body: 'word '.repeat(80) }));
  assert.ok(long.length <= 160 && long.length > 150);
  assert.ok(long.endsWith('...'));
});
