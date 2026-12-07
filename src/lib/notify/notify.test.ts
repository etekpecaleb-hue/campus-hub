import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { PORTALS } from '../backend/portals';
import { createNotifyApi, DEFAULT_PREFS, NotifyError, type InboxRow } from './api';
import { internalHref, toNotif } from './inbox';

// ── Inbox rows → the notifications the screens show ────────────────────────────────────────────

const row = (over: Partial<InboxRow> = {}): InboxRow => ({
  id: 'b1d0c0de-0000-4000-8000-000000000001',
  kind: 'orders',
  icon: 'bicycle',
  title: 'Rider is your runner',
  body: 'CH-1001 · Trusted runner',
  href: '/order/b1d0c0de-0000-4000-8000-0000000000aa',
  photo_url: null,
  read_at: null,
  created_at: '2026-12-05T12:00:00.000Z',
  ...over,
});

test('a database row becomes a notification, in device time', () => {
  const n = toNotif(row(), (serverMs) => serverMs - 5_000);
  assert.deepEqual(n, {
    id: 'b1d0c0de-0000-4000-8000-000000000001',
    kind: 'orders',
    icon: 'bicycle',
    title: 'Rider is your runner',
    body: 'CH-1001 · Trusted runner',
    at: Date.parse('2026-12-05T12:00:00.000Z') - 5_000,
    href: '/order/b1d0c0de-0000-4000-8000-0000000000aa',
    read: false,
  });
  assert.equal(toNotif(row({ read_at: '2026-12-05T12:01:00Z' }), (ms) => ms).read, true);
});

test('an icon this build doesn’t ship falls back to its kind’s icon; an unknown kind reads as campus', () => {
  assert.equal(toNotif(row({ icon: 'no-such-icon' }), (ms) => ms).icon, 'bag-handle-outline');
  assert.equal(toNotif(row({ icon: null, kind: 'account' }), (ms) => ms).icon, 'shield-checkmark-outline');
  const odd = toNotif(row({ kind: 'mystery', icon: null }), (ms) => ms);
  assert.equal(odd.kind, 'campus');
  assert.equal(odd.icon, 'school-outline');
});

test('links stay inside the app; photos only over https', () => {
  assert.equal(internalHref('/announcements'), '/announcements');
  assert.equal(internalHref('https://evil.example'), undefined);
  assert.equal(internalHref('//evil.example'), undefined);
  assert.equal(internalHref('/a b'), undefined);
  assert.equal(internalHref(null), undefined);
  assert.equal('href' in toNotif(row({ href: 'javascript:alert(1)' }), (ms) => ms), false);
  assert.equal(toNotif(row({ photo_url: 'https://cdn.example/p.jpg' }), (ms) => ms).photo, 'https://cdn.example/p.jpg');
  assert.equal('photo' in toNotif(row({ photo_url: 'http://cdn.example/p.jpg' }), (ms) => ms), false);
  assert.equal('body' in toNotif(row({ body: null }), (ms) => ms), false);
});

// ── The HTTP calls (PostgREST) ─────────────────────────────────────────────────────────────────

type Seen = { url: string; method: string; headers: Headers; body: unknown };

function api({ anonKey = 'eyJ.anon.jwt', token = 'user-token' as string | null, reply = (_: Seen) => new Response('[]', { status: 200 }) } = {}) {
  const seen: Seen[] = [];
  const doFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const s: Seen = { url: String(input), method: init?.method ?? 'GET', headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    seen.push(s);
    return reply(s);
  }) as typeof fetch;
  return { seen, notify: createNotifyApi({ url: 'https://db.example/', anonKey, fetch: doFetch, token: () => token }) };
}

test('the inbox is read as the portal’s account, newest first', async () => {
  const { seen, notify } = api({ reply: () => Response.json([row()]) });
  const rows = await notify.inbox('student');
  assert.equal(rows.length, 1);
  assert.equal(seen[0].method, 'GET');
  assert.equal(seen[0].url, 'https://db.example/rest/v1/notifications?select=id,kind,icon,title,body,href,photo_url,read_at,created_at&portal=eq.student&order=created_at.desc&limit=60');
  assert.equal(seen[0].headers.get('authorization'), 'Bearer user-token');
  assert.equal(seen[0].headers.get('apikey'), 'eyJ.anon.jwt');
});

test('marking read, settings and the phone’s registration go through the database’s own functions', async () => {
  const { seen, notify } = api({ reply: (s) => (s.url.includes('notification_prefs') ? Response.json([]) : Response.json(1)) });
  await notify.markRead('staff', ['n1']);
  await notify.markRead('student', null);
  assert.deepEqual(await notify.prefs('student'), DEFAULT_PREFS, 'no settings saved yet: the defaults');
  await notify.savePrefs('student', { events: false });
  await notify.registerDevice('runner', 'android', 'ExponentPushToken[abc]', '1.0.0');
  assert.deepEqual(
    seen.map((s) => [s.url.replace('https://db.example', ''), s.body]),
    [
      ['/rest/v1/rpc/mark_notifications_read', { p_ids: ['n1'], p_portal: 'staff' }],
      ['/rest/v1/rpc/mark_notifications_read', { p_ids: null, p_portal: 'student' }],
      ['/rest/v1/notification_prefs?select=orders,announcements,chats,events,social,calls,quiet_hours&limit=1', undefined],
      ['/rest/v1/rpc/set_notification_prefs', { p_orders: null, p_announcements: null, p_chats: null, p_events: false, p_quiet_hours: null }],
      ['/rest/v1/rpc/register_push_device', { p_portal: 'runner', p_platform: 'android', p_token: 'ExponentPushToken[abc]', p_app_version: '1.0.0' }],
    ],
  );
});

test('saved settings are read back', async () => {
  const { notify } = api({ reply: () => Response.json([{ orders: true, announcements: false, chats: true, events: false, social: false, calls: false, quiet_hours: true }]) });
  assert.deepEqual(await notify.prefs('student'), { orders: true, announcements: false, chats: true, events: false, social: false, calls: false, quietHours: true });
});

test('the Calls switch is saved through its own function', async () => {
  const { seen, notify } = api({ reply: () => Response.json(false) });
  await notify.savePrefs('student', { calls: false });
  assert.deepEqual(
    seen.map((s) => [s.url.replace('https://db.example', ''), s.body]),
    [['/rest/v1/rpc/set_call_alerts', { p_on: false }]],
  );
});

test('the feed’s likes-and-follows switch is saved through its own function', async () => {
  const { seen, notify } = api({ reply: () => Response.json(true) });
  await notify.savePrefs('student', { social: false });
  await notify.savePrefs('staff', { social: true, orders: false });
  assert.deepEqual(
    seen.map((s) => [s.url.replace('https://db.example', ''), s.body]),
    [
      ['/rest/v1/rpc/set_social_alerts', { p_on: false }],
      ['/rest/v1/rpc/set_social_alerts', { p_on: true }],
      ['/rest/v1/rpc/set_notification_prefs', { p_orders: false, p_announcements: null, p_chats: null, p_events: null, p_quiet_hours: null }],
    ],
  );
});

test('forgetting the phone needs no sign-in (it runs as the sign-in ends)', async () => {
  for (const [anonKey, expected] of [
    ['eyJ.anon.jwt', 'Bearer eyJ.anon.jwt'],
    ['sb_publishable_test', null],
  ] as const) {
    const { seen, notify } = api({ anonKey, token: null, reply: () => new Response(null, { status: 204 }) });
    await notify.forgetDevice('student', 'ExponentPushToken[abc]');
    assert.equal(seen[0].headers.get('authorization'), expected);
    assert.deepEqual(seen[0].body, { p_token: 'ExponentPushToken[abc]', p_portal: 'student' });
  }
});

test('errors: signed out, not set up, offline, and the database’s own refusals', async () => {
  await assert.rejects(api({ token: null }).notify.inbox('student'), (e: unknown) => e instanceof NotifyError && e.code === 'sign_in_required');
  await assert.rejects(createNotifyApi({ url: '', anonKey: '', fetch, token: () => 't' }).inbox('student'), (e: unknown) => e instanceof NotifyError && e.code === 'not_configured');
  const offline = createNotifyApi({ url: 'https://db.example', anonKey: 'k', fetch: (async () => Promise.reject(new TypeError('fetch failed'))) as typeof fetch, token: () => 't' });
  await assert.rejects(offline.inbox('student'), (e: unknown) => e instanceof NotifyError && e.code === 'offline');
  const refused = api({ reply: () => Response.json({ message: 'bad_portal' }, { status: 400 }) });
  await assert.rejects(refused.notify.registerDevice('student', 'ios', 'x'), (e: unknown) => e instanceof NotifyError && e.code === 'bad_portal' && e.status === 400);
  const broken = api({ reply: () => new Response('<html>', { status: 502 }) });
  await assert.rejects(broken.notify.inbox('student'), (e: unknown) => e instanceof NotifyError && e.code === 'failed_502');
});

// ── The database knows the same portals as the app ─────────────────────────────────────────────

test('the database’s notification portals are exactly the app’s portals', () => {
  // The newest migration that (re)defines is_notify_portal wins, as it does in the database.
  const dir = new URL('../../../supabase/migrations/', import.meta.url);
  const defining = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(new URL(f, dir), 'utf8'))
    .filter((sql) => /function public\.is_notify_portal\(/.test(sql));
  assert.ok(defining.length > 0, 'a migration defines is_notify_portal');
  const sql = defining[defining.length - 1];
  const list = /function public\.is_notify_portal\([\s\S]*?array\[([^\]]*)\]/.exec(sql)?.[1];
  assert.ok(list, 'is_notify_portal lists the portals');
  const portals = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...portals].sort(), [...PORTALS].sort(), 'a new portal also needs is_notify_portal updated, in a new migration');
});
