import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CLAIM_LIMIT, dispatch, type Finish, type NotifyDb } from './dispatch.ts';
import { EXPO_RECEIPTS_URL, EXPO_SEND_URL, expoApi, type Receipt, type Ticket } from './expo.ts';
import { handleNotifyDispatch } from './handler.ts';
import type { Claimed, Device, PushMessage } from './payload.ts';
import { termiiSms } from './termii.ts';

const NOW = Date.UTC(2026, 11, 5, 12, 0);
const quietLog = () => {};
const dev = (id: string): Device => ({ id, token: `ExponentPushToken[${id}]`, platform: 'android' });

function row(id: number, over: Partial<Claimed> = {}): Claimed {
  return {
    id,
    user_id: `user-${id}`,
    portal: 'student',
    category: 'orders',
    priority: 'normal',
    title: `CH-10${id} is ready`,
    body: 'Mama Put → Hostel A gate',
    href: '/orders',
    notification_id: `notif-${id}`,
    attempts: 1,
    expires_at: new Date(NOW + 3600_000).toISOString(),
    quiet_hours: false,
    time_zone: 'Africa/Lagos',
    unread: 1,
    devices: [],
    sent_before: 0,
    sms_phone: null,
    ...over,
  };
}

/** The queue as notify-dispatch sees it: claim hands out rows once, finish records results. */
function fakeDb(rows: Claimed[], due: { ticket_id: string; device_id: string }[] = []) {
  const state = { rows: [...rows], claims: 0, finished: [] as Finish[], checked: [] as { ids: string[]; dead: string[] }[], housekept: 0 };
  const db: NotifyDb = {
    queueReminders: async () => 0,
    expandBroadcasts: async () => 0,
    claim: async (limit) => {
      state.claims++;
      return state.rows.splice(0, limit);
    },
    finish: async (results) => {
      state.finished.push(...results);
      return results.length;
    },
    ticketsDue: async () => due,
    ticketsChecked: async (ids, dead) => {
      state.checked.push({ ids, dead });
    },
    housekeeping: async () => {
      state.housekept++;
    },
  };
  return { db, state };
}

type Reply = Response | 'unreachable';
/** A fetch that plays Expo and Termii, and remembers every request it was sent. */
function fakeNet({
  expo = (messages: PushMessage[]) => Response.json({ data: messages.map((_, i): Ticket => ({ status: 'ok', id: `ticket-${i}` })) }),
  receipts = (): Reply => Response.json({ data: {} }),
  termii = (): Reply => Response.json({ message_id: 'm1', message: 'Successfully Sent' }),
}: {
  expo?: (messages: PushMessage[]) => Reply;
  receipts?: (ids: string[]) => Reply;
  termii?: (body: Record<string, string>) => Reply;
} = {}) {
  const sent: { url: string; body: string }[] = [];
  const doFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = String(init?.body ?? '');
    sent.push({ url, body });
    const reply = url === EXPO_SEND_URL ? expo(JSON.parse(body)) : url === EXPO_RECEIPTS_URL ? receipts(JSON.parse(body).ids) : url.endsWith('/api/sms/send') ? termii(JSON.parse(body)) : new Response('not found', { status: 404 });
    if (reply === 'unreachable') throw new TypeError('fetch failed');
    return reply;
  }) as typeof fetch;
  return { fetch: doFetch, sent, to: (url: string) => sent.filter((s) => s.url === url || (url === 'termii' && s.url.endsWith('/api/sms/send'))) };
}

function run(db: NotifyDb, net: ReturnType<typeof fakeNet>, opts: { sms?: boolean; budgetMs?: number } = {}) {
  return dispatch({
    db,
    expo: expoApi({ fetch: net.fetch }),
    sms: opts.sms === false ? null : termiiSms({ fetch: net.fetch, apiKey: 'test-key', sender: 'CampusHub' }),
    now: () => NOW,
    log: quietLog,
    budgetMs: opts.budgetMs,
  });
}

const finishedFor = (state: { finished: Finish[] }, id: number) => state.finished.find((f) => f.id === id);

test('a push reaches the phone, a phone that is gone is forgotten, and a critical step with no phone gets a text', async () => {
  const { db, state } = fakeDb([
    row(1, { devices: [dev('a'), dev('b')] }),
    row(2, { priority: 'critical', title: 'Rider is on the way', sms_phone: '+234 807 000 0001' }),
    row(3),
  ]);
  const net = fakeNet({
    expo: () => Response.json({ data: [{ status: 'ok', id: 't-a' }, { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }] }),
  });
  const summary = await run(db, net);

  assert.deepEqual(finishedFor(state, 1), { id: 1, outcome: 'push', delivered: ['a'], dead: ['b'], tickets: [{ id: 't-a', device: 'a' }], retry: false, error: undefined });
  assert.deepEqual(finishedFor(state, 2), { id: 2, outcome: 'sms', dead: [] });
  assert.deepEqual(finishedFor(state, 3), { id: 3, outcome: 'no_device', dead: [], error: undefined });
  const [text] = net.to('termii');
  const body = JSON.parse(text.body);
  assert.equal(body.to, '2348070000001');
  assert.equal(body.from, 'CampusHub');
  assert.equal(body.channel, 'dnd');
  assert.match(body.sms, /^Campus Hub: Rider is on the way/);
  assert.equal(summary.pushed, 1);
  assert.equal(summary.texted, 1);
  assert.equal(summary.noPhone, 1);
  assert.equal(summary.forgotten, 1);
  assert.equal(state.housekept, 1);
});

test('Expo busy (429): every push waits for another try, and no text goes out instead', async () => {
  const { db, state } = fakeDb([row(1, { priority: 'critical', devices: [dev('a')], sms_phone: '+2348070000001' }), row(2, { devices: [dev('b')] })]);
  const net = fakeNet({ expo: () => Response.json({ errors: [{ code: 'TOO_MANY_REQUESTS' }] }, { status: 429 }) });
  const summary = await run(db, net);
  assert.deepEqual(finishedFor(state, 1), { id: 1, retry: true, delivered: [], dead: [], error: 'Expo answered 429 (TOO_MANY_REQUESTS)' });
  assert.equal(finishedFor(state, 2)?.retry, true);
  assert.equal(net.to('termii').length, 0);
  assert.equal(summary.retrying, 2);
});

test('Expo unreachable or down: try again later', async () => {
  for (const reply of ['unreachable', new Response('oops', { status: 502 })] as const) {
    const { db, state } = fakeDb([row(1, { devices: [dev('a')] })]);
    await run(db, fakeNet({ expo: () => reply }));
    assert.equal(finishedFor(state, 1)?.retry, true);
  }
});

test('a request Expo refuses (400) is not retried; a critical step then falls back to a text', async () => {
  const { db, state } = fakeDb([row(1, { devices: [dev('a')] }), row(2, { priority: 'critical', devices: [dev('b')], sms_phone: '+2348070000002' })]);
  const net = fakeNet({ expo: () => Response.json({ errors: [{ code: 'VALIDATION_ERROR' }] }, { status: 400 }) });
  await run(db, net);
  assert.deepEqual(finishedFor(state, 1), { id: 1, outcome: 'failed', dead: [], error: 'Expo answered 400 (VALIDATION_ERROR)' });
  assert.equal(finishedFor(state, 2)?.outcome, 'sms');
});

test('one phone rate-limited: the push counts, and that phone gets another try', async () => {
  const { db, state } = fakeDb([row(1, { devices: [dev('a'), dev('b')] })]);
  const net = fakeNet({ expo: () => Response.json({ data: [{ status: 'ok', id: 't-a' }, { status: 'error', details: { error: 'MessageRateExceeded' } }] }) });
  await run(db, net);
  assert.deepEqual(finishedFor(state, 1), { id: 1, outcome: 'push', delivered: ['a'], dead: [], tickets: [{ id: 't-a', device: 'a' }], retry: true, error: 'MessageRateExceeded' });
});

test('…but not after the last try', async () => {
  const { db, state } = fakeDb([row(1, { attempts: 6, devices: [dev('a'), dev('b')] })]);
  await run(db, fakeNet({ expo: () => Response.json({ data: [{ status: 'ok', id: 't-a' }, { status: 'error', details: { error: 'MessageRateExceeded' } }] }) }));
  assert.equal(finishedFor(state, 1)?.retry, false);
  assert.equal(finishedFor(state, 1)?.outcome, 'push');
});

test('a retry with no phones left still counts as delivered when an earlier try reached one', async () => {
  const { db, state } = fakeDb([row(1, { sent_before: 1, priority: 'critical', sms_phone: null })]);
  await run(db, fakeNet());
  assert.equal(finishedFor(state, 1)?.outcome, 'push');
});

test('texts off, or Termii failing', async () => {
  {
    const { db, state } = fakeDb([row(1, { priority: 'critical', sms_phone: '+2348070000001' })]);
    const net = fakeNet();
    await run(db, net, { sms: false });
    assert.equal(finishedFor(state, 1)?.outcome, 'no_device');
    assert.equal(net.to('termii').length, 0);
  }
  {
    const { db, state } = fakeDb([row(1, { priority: 'critical', sms_phone: '+2348070000001' })]);
    await run(db, fakeNet({ termii: () => Response.json({ message: 'Insufficient balance' }, { status: 401 }) }));
    assert.deepEqual(finishedFor(state, 1), { id: 1, outcome: 'failed', retry: false, dead: [], error: 'Termii answered 401' });
  }
  {
    const { db, state } = fakeDb([row(1, { priority: 'critical', sms_phone: '+2348070000001' })]);
    await run(db, fakeNet({ termii: () => 'unreachable' }));
    assert.equal(finishedFor(state, 1)?.retry, true);
  }
});

test('codes never leave: neither Expo nor Termii is sent a pickup code or seal number', async () => {
  const secretRow = { title: 'Your pickup code is 4821', body: 'Seal KXR-482 · ticket 9f3a6c2e81b47d05aa' };
  const { db } = fakeDb([row(1, { ...secretRow, devices: [dev('a')] }), row(2, { ...secretRow, priority: 'critical', sms_phone: '+2348070000001' })]);
  const net = fakeNet();
  await run(db, net);
  assert.equal(net.sent.length, 2);
  for (const { body } of net.sent) {
    for (const code of ['4821', 'KXR-482', '9f3a6c2e81b47d05aa']) assert.ok(!body.includes(code), `${code} was sent: ${body}`);
  }
});

test('more than 100 phones go to Expo 100 at a time', async () => {
  const rows = Array.from({ length: 75 }, (_, i) => row(i + 1, { devices: [dev(`${i}-a`), dev(`${i}-b`)] }));
  const { db, state } = fakeDb(rows);
  const net = fakeNet();
  await run(db, net);
  assert.deepEqual(net.to(EXPO_SEND_URL).map((s) => JSON.parse(s.body).length), [100, 50]);
  assert.equal(state.finished.filter((f) => f.outcome === 'push').length, 75);
});

test('the queue is taken in batches until it is empty, and a run stops when its time is up', async () => {
  const many = Array.from({ length: CLAIM_LIMIT + 1 }, (_, i) => row(i + 1));
  const { db, state } = fakeDb(many);
  await run(db, fakeNet());
  assert.equal(state.claims, 2);
  assert.equal(state.finished.length, CLAIM_LIMIT + 1);

  const late = fakeDb([row(1)]);
  await run(late.db, fakeNet(), { budgetMs: 0 });
  assert.equal(late.state.claims, 0);
});

test('receipts: a phone Expo says is gone is forgotten; receipts not ready yet wait', async () => {
  const due = [
    { ticket_id: 't1', device_id: 'a' },
    { ticket_id: 't2', device_id: 'b' },
    { ticket_id: 't3', device_id: 'c' },
  ];
  const { db, state } = fakeDb([], due);
  const receipts: Record<string, Receipt> = { t1: { status: 'ok' }, t2: { status: 'error', details: { error: 'DeviceNotRegistered' } } };
  const summary = await run(db, fakeNet({ receipts: () => Response.json({ data: receipts }) }));
  assert.deepEqual(state.checked, [{ ids: ['t1', 't2'], dead: ['b'] }]);
  assert.equal(summary.receipts, 2);
  assert.equal(summary.forgotten, 1);

  const down = fakeDb([], due);
  await run(down.db, fakeNet({ receipts: () => new Response('', { status: 503 }) }));
  assert.deepEqual(down.state.checked, [], 'nothing is marked checked when Expo could not be asked');
});

test('the access token goes to Expo when set', async () => {
  const seen: (string | null)[] = [];
  const doFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(new Headers(init?.headers).get('authorization'));
    return Response.json({ data: [{ status: 'ok', id: 't' }] });
  }) as typeof fetch;
  await expoApi({ fetch: doFetch, accessToken: 'expo-test-token' }).send([{ to: 'x' } as PushMessage]);
  await expoApi({ fetch: doFetch }).send([{ to: 'x' } as PushMessage]);
  assert.deepEqual(seen, ['Bearer expo-test-token', null]);
});

// ── The HTTP door ──────────────────────────────────────────────────────────────────────────────

test('only the cron job may run it', async () => {
  const env = (vars: Record<string, string>) => (name: string) => vars[name];
  const call = (method: string, secret: string | null, vars: Record<string, string>, db?: NotifyDb) =>
    handleNotifyDispatch(new Request('https://fn.example/notify-dispatch', { method, headers: secret ? { 'x-worker-secret': secret } : {} }), {
      env: env(vars),
      fetch: fakeNet().fetch,
      now: () => NOW,
      log: quietLog,
      db,
    });
  const vars = { NOTIFY_WORKER_SECRET: 'cron-secret-for-tests', SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };

  assert.equal((await call('GET', 'cron-secret-for-tests', vars)).status, 405);
  assert.equal((await call('POST', 'cron-secret-for-tests', {})).status, 503, 'no secret set: refuse everyone');
  assert.equal((await call('POST', null, vars)).status, 401);
  assert.equal((await call('POST', 'wrong', vars)).status, 401);
  assert.equal((await call('POST', 'cron-secret-for-tests', { NOTIFY_WORKER_SECRET: 'cron-secret-for-tests' })).status, 503, 'no database settings');

  const { db } = fakeDb([row(1)]);
  const ok = await call('POST', 'cron-secret-for-tests', vars, db);
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { noPhone: number }).noPhone, 1);

  const broken: NotifyDb = { ...fakeDb([]).db, claim: async () => Promise.reject(new Error('database answered 500')) };
  const failed = await call('POST', 'cron-secret-for-tests', vars, broken);
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: 'dispatch_failed' });
});
