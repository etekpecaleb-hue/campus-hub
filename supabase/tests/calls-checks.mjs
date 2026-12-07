// Call engine checks (migrations 20261207600001–2): who may call (direct chats, blocks, message
// requests, groups, announcement channels, strangers, the buyer and runner of an order and its
// grace after it closes), ringing and its alerts, answering, declining, hanging up, missed calls
// logged in the chat, busy and one call at a time, group calls and their size, the rate limit,
// row-level security, the provider's token and webhook rules, live channels and the Calls switch.
//
// People made here live in the 00000000-0000-0000-0000-0000000000dx range.

import { randomUUID } from 'node:crypto';

export async function callsChecks({ exec, one, rows, as, fails, ok }) {
  const P = {
    amara: '00000000-0000-0000-0000-0000000000d0', // CS 300L
    bisi: '00000000-0000-0000-0000-0000000000d1', //  CS 300L
    chuka: '00000000-0000-0000-0000-0000000000d2', // Physics 200L, never accepts Amara's request
    dami: '00000000-0000-0000-0000-0000000000d3', //  CS 300L, blocks Amara
    ebi: '00000000-0000-0000-0000-0000000000d4', //   Trusted runner
    fola: '00000000-0000-0000-0000-0000000000d5', //  CS 300L
    gozie: '00000000-0000-0000-0000-0000000000d6', // CS 300L, calls too often
    hauwa: '00000000-0000-0000-0000-0000000000d7', // CS 300L
    iyke: '00000000-0000-0000-0000-0000000000d8', //  another runner
    jide: '00000000-0000-0000-0000-0000000000d9', //  CS 300L
    kene: '00000000-0000-0000-0000-0000000000da', //  CS 300L
    lola: '00000000-0000-0000-0000-0000000000db', //  CS 300L
    musa: '00000000-0000-0000-0000-0000000000dc', //  CS 300L
    nneka: '00000000-0000-0000-0000-0000000000dd', // CS 300L
    shop: '00000000-0000-0000-0000-0000000000de', //  owns the test bookshop
  };
  const SCIENCE = '10000000-0000-0000-0000-000000000001';
  const CS = '20000000-0000-0000-0000-000000000001';
  const PHYSICS = '20000000-0000-0000-0000-000000000002';
  const SHOP = 'ca110000-0000-0000-0000-0000000000d1';
  const BOOK = 'ca110000-0000-0000-0000-0000000000d2';

  let n = 0;
  for (const [name, id] of Object.entries(P)) {
    const first = name[0].toUpperCase() + name.slice(1);
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+2348107000${String(n++).padStart(2, '0')}', '{"campus_id":"rsu","first_name":"${first}","last_name":"Test"}')`);
  }
  const students = ['amara', 'bisi', 'chuka', 'dami', 'fola', 'gozie', 'hauwa', 'jide', 'kene', 'lola', 'musa', 'nneka'];
  await exec(`
    insert into user_roles (user_id, campus_id, role) values
      ${students.map((s) => `('${P[s]}', 'rsu', 'student')`).join(', ')},
      ('${P.ebi}', 'rsu', 'runner'), ('${P.iyke}', 'rsu', 'runner');
    insert into student_records (user_id, campus_id, matric_no, level, programme, faculty_id, department_id, verified_at) values
      ${students.map((s, i) => `('${P[s]}', 'rsu', 'RSU/D${i}', '${s === 'chuka' ? '200L' : '300L'}', 'undergraduate', '${SCIENCE}', '${s === 'chuka' ? PHYSICS : CS}', now())`).join(', ')};
    insert into runners (user_id, campus_id, tier, active, verified_at) values
      ('${P.ebi}', 'rsu', 'trusted', true, now()), ('${P.iyke}', 'rsu', 'trusted', true, now());
    insert into vendors (id, campus_id, slug, name, category, delivery_fee_kobo, is_open) values
      ('${SHOP}', 'rsu', 'calls-books', 'Call Test Books', 'books', 30000, true);
    insert into vendor_members (vendor_id, user_id, role) values ('${SHOP}', '${P.shop}', 'owner');
    insert into products (id, vendor_id, name, price_kobo, stock) values ('${BOOK}', '${SHOP}', 'Notebook', 50000, null);
  `);

  // ── Helpers ──
  const arr = (ids = []) => `{${ids.join(',')}}`;
  const call = (who, sql, params = []) => as(who, async () => (await one(sql, params)).r);
  const send = (who, chat, body) => as(who, () => one(`select send_message($1, $2, 'text', $3) as m`, [chat, randomUUID(), body]));
  /** A direct chat both people have accepted. */
  const dmBetween = async (a, b) => {
    const id = (await call(a, `select start_dm('${b}') as r`)).id;
    await send(a, id, 'Hi');
    await send(b, id, 'Hey');
    return id;
  };
  const canCall = (who, { chat = null, order = null }) => call(who, `select can_call($1::uuid, $2::uuid) as r`, [chat, order]);
  const start = (who, kind, { chat = null, order = null, id = randomUUID() } = {}) =>
    call(who, `select start_call($1, $2, $3::uuid, $4::uuid) as r`, [id, kind, chat, order]);
  const refused = (who, kind, where, reason) => as(who, () => fails(() => one(`select start_call($1, $2, $3::uuid, $4::uuid)`, [randomUUID(), kind, where.chat ?? null, where.order ?? null]), reason));
  const answer = (who, id) => call(who, `select answer_call('${id}') as r`);
  const decline = (who, id) => as(who, () => one(`select decline_call('${id}')`));
  const hangUp = (who, id) => call(who, `select end_call('${id}') as r`);
  const callRow = (id) => one(`select * from calls where id = $1`, [id]);
  const lastLog = async (chat) => (await rows(`select body from messages where chat_id = $1 and kind = 'system' order by created_at desc, id desc limit 1`, [chat]))[0]?.body;
  const alerts = (user, key) => rows(`select * from notifications where user_id = $1 and dedupe_key = $2`, [user, key]);
  const roomEvent = async (room, event, identity) => (await one(`select call_room_event($1, $2, $3, now()) as r`, [room, event, identity])).r;
  const grant = async (user, id) => (await one(`select call_token_grant($1, $2) as r`, [user, id])).r;
  const topicOk = (who, topic, ext = 'broadcast') => call(who, `select call_topic_allowed($1, $2) as r`, [topic, ext]);

  // ── The alert category ───────────────────────────────────────────────────────────────────────
  console.log('\nCalls · alerts');
  const cats = await one(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'notifications_category_check'`);
  const words = cats.d.match(/[a-z_]+/g);
  ok('calls is an alert category, and every other stays (the feed’s social too)', ['orders', 'announcements', 'chats', 'events', 'account', 'social', 'calls'].every((c) => words.includes(c)), cats.d);
  ok('the Calls switch starts on', (await one(`select column_default d from information_schema.columns where table_name = 'notification_prefs' and column_name = 'calls'`)).d === 'true');

  // ── Who may call ─────────────────────────────────────────────────────────────────────────────
  console.log('\nCalls · who may call');
  const dm = await dmBetween(P.amara, P.bisi);
  const damiDm = await dmBetween(P.amara, P.dami);
  await as(P.dami, () => one(`select set_block('${P.amara}', true)`));
  const chukaDm = (await call(P.amara, `select start_dm('${P.chuka}') as r`)).id;
  await send(P.amara, chukaDm, 'Hi Chuka');
  const group = (await call(P.amara, `select create_group('Study group', $1::uuid[]) as r`, [arr([P.bisi, P.fola, P.hauwa])])).chat.id;
  const big = (await call(P.amara, `select create_group('Whole level', $1::uuid[]) as r`, [arr([P.bisi])])).chat.id;
  await exec(`update chats set member_count = 40 where id = '${big}'`);
  let channel = (await one(`select c.id from chats c join chat_members m on m.chat_id = c.id where c.kind = 'announcement' and m.user_id = $1 and m.left_at is null limit 1`, [P.amara]))?.id;
  if (!channel) {
    channel = randomUUID();
    await exec(`insert into chats (id, campus_id, kind, title, created_by) values ('${channel}', 'rsu', 'announcement', 'Calls test news', '${P.amara}');
      insert into chat_members (chat_id, user_id, role) values ('${channel}', '${P.amara}', 'admin'), ('${channel}', '${P.bisi}', 'member');`);
  }

  ok('the two people in a direct chat may call', (await canCall(P.amara, { chat: dm })) && (await canCall(P.bisi, { chat: dm })));
  ok('…not once one has blocked the other (either way)', !(await canCall(P.amara, { chat: damiDm })) && !(await canCall(P.dami, { chat: damiDm }))
    && (await refused(P.amara, 'voice', { chat: damiDm }, 'blocked')));
  ok('…nor while a message request is waiting', !(await canCall(P.amara, { chat: chukaDm })) && (await refused(P.amara, 'voice', { chat: chukaDm }, 'request_pending')));
  ok('strangers can’t call into a chat they aren’t in', !(await canCall(P.chuka, { chat: dm })) && (await refused(P.chuka, 'voice', { chat: dm }, 'not_a_member')));
  ok('group members may call the group', (await canCall(P.fola, { chat: group })) && !(await canCall(P.chuka, { chat: group })));
  ok('announcement channels never ring', !(await canCall(P.amara, { chat: channel })) && (await refused(P.amara, 'voice', { chat: channel }, 'announcements_dont_ring')));
  ok('groups over 32 people post instead of ringing', !(await canCall(P.amara, { chat: big })) && (await refused(P.amara, 'video', { chat: big }, 'group_too_big')));
  ok('only voice or video', await refused(P.amara, 'fax', { chat: dm }, 'bad_kind'));
  ok('guests can’t call', await as(null, () => fails(() => one(`select start_call('${randomUUID()}', 'voice', '${dm}')`))));

  // ── A direct call, answered ──────────────────────────────────────────────────────────────────
  console.log('\nCalls · ringing, answering, hanging up');
  const c1 = randomUUID();
  const started = await start(P.amara, 'voice', { chat: dm, id: c1 });
  ok('starting a call rings the other person', started.status === 'ringing' && started.people.length === 2 && started.room === `call-${c1}`);
  ok('…the same id again is the same call (a retry)', (await start(P.amara, 'voice', { chat: dm, id: c1 })).id === c1
    && Number((await one(`select count(*) c from calls where id = $1`, [c1])).c) === 1);
  ok('…nobody else can reuse it', await as(P.bisi, () => fails(() => one(`select start_call('${c1}', 'voice', '${dm}')`), 'not_found')));
  const [ring] = await alerts(P.bisi, `call:ring:${c1}`);
  ok('the ring is an urgent calls alert with the caller’s first name', !!ring && ring.category === 'calls' && ring.priority === 'urgent' && ring.title === 'Amara'
    && ring.body === 'Incoming voice call' && ring.href === `/chat/${dm}`);
  const ringPush = await one(`select o.expires_at <= c.ring_until as within, o.status from notification_outbox o, calls c where o.notification_id = $1 and c.id = $2`, [ring?.id, c1]);
  ok('…its push stops mattering when the ringing does', !!ringPush && ringPush.within === true);
  ok('…and open apps ring on the private inbox channel', !!(await one(`select 1 x from realtime.messages where topic = $1 and event = 'ring' and payload -> 'call' ->> 'id' = $2`, [`call-inbox:${P.bisi}`, c1])));
  ok('the caller doesn’t ring themselves', (await alerts(P.amara, `call:ring:${c1}`)).length === 0);
  ok('the callee sees it in their ringing calls', (await as(P.bisi, () => rows(`select r from my_ringing_calls() r`))).some((r) => r.r.id === c1));
  const people = started.people.map((p) => Object.keys(p)).flat();
  ok('people show by first name and photo only', people.every((k) => ['id', 'first_name', 'avatar', 'portal', 'rang_at', 'joined_at', 'left_at', 'declined_at'].includes(k)));

  await as(P.bisi, () => one(`select call_ringing('${c1}')`));
  ok('the callee’s app ringing shows the caller “Ringing…”', !!(await one(`select rang_at from call_participants where call_id = $1 and user_id = $2`, [c1, P.bisi])).rang_at
    && !!(await one(`select 1 x from realtime.messages where topic = $1 and event = 'ringing'`, [`call:${c1}`])));
  ok('no way into the room before answering', await fails(() => grant(P.bisi, c1), 'answer_first'));
  ok('…the caller can get in', (await grant(P.amara, c1)).room === `call-${c1}`);
  ok('…and strangers can’t', await fails(() => grant(P.chuka, c1), 'not_found'));
  const answered = await answer(P.bisi, c1);
  ok('answering makes it active', answered.status === 'active' && !!answered.answered_at);
  ok('…stops the ring (the inbox keeps only missed calls)', (await alerts(P.bisi, `call:ring:${c1}`)).length === 0
    && !!(await one(`select 1 x from realtime.messages where topic = $1 and event = 'stop' and payload ->> 'call_id' = $2`, [`call-inbox:${P.bisi}`, c1])));
  const tok = await grant(P.bisi, c1);
  ok('…and lets them into the room, by first name', tok.room === `call-${c1}` && tok.identity === P.bisi && tok.name === 'Bisi' && tok.max_participants === 6);
  ok('answering twice is harmless', (await answer(P.bisi, c1)).status === 'active');

  // RLS
  ok('the call’s people read it', (await as(P.amara, () => rows(`select id from calls where id = '${c1}'`))).length === 1
    && (await as(P.bisi, () => rows(`select user_id from call_participants where call_id = '${c1}'`))).length === 2);
  ok('nobody else does', (await as(P.chuka, () => rows(`select id from calls where id = '${c1}'`))).length === 0
    && (await as(P.chuka, () => rows(`select * from call_participants where call_id = '${c1}'`))).length === 0
    && (await call(P.chuka, `select call_state('${c1}') as r`)) === null);
  ok('nobody writes calls directly', (await as(P.amara, () => fails(() => exec(`update calls set status = 'ended' where id = '${c1}'`))))
    && (await as(P.amara, () => fails(() => exec(`insert into call_participants (call_id, user_id) values ('${c1}', '${P.chuka}')`)))));
  ok('only the call’s people can hang it up', await as(P.chuka, () => fails(() => one(`select end_call('${c1}')`), 'not_found')));

  await exec(`update calls set answered_at = answered_at - interval '134 seconds' where id = '${c1}'`);
  const ended = await hangUp(P.bisi, c1);
  ok('hanging up a direct call ends it', ended.status === 'ended' && ended.end_reason === 'completed');
  ok('…and leaves “📞 Voice call · 2:14” in the chat', (await lastLog(dm)) === '📞 Voice call · 2:14', await lastLog(dm));
  ok('…with no missed-call alert', (await alerts(P.bisi, `call:missed:${c1}`)).length === 0 && (await alerts(P.amara, `call:missed:${c1}`)).length === 0);
  ok('…and tells both phones it ended', !!(await one(`select 1 x from realtime.messages where topic = $1 and event = 'ended'`, [`call:${c1}`])));
  ok('an ended call has no room any more', await fails(() => grant(P.amara, c1), 'call_ended'));
  ok('hanging up again changes nothing', (await hangUp(P.amara, c1)).end_reason === 'completed');

  // ── Missed, cancelled, declined ──────────────────────────────────────────────────────────────
  console.log('\nCalls · missed and declined');
  const c2 = (await start(P.bisi, 'video', { chat: dm })).id;
  await exec(`update calls set ring_until = now() - interval '20 seconds' where id = '${c2}'`);
  const sweep = (await one(`select call_housekeeping() as r`)).r;
  ok('a call nobody answers in time is missed', sweep.missed >= 1 && (await callRow(c2)).end_reason === 'missed');
  ok('…logged in the chat as “📹 Missed video call”', (await lastLog(dm)) === '📹 Missed video call', await lastLog(dm));
  const [missed] = await alerts(P.amara, `call:missed:${c2}`);
  ok('…with a missed-call alert (normal, not urgent)', !!missed && missed.title === 'Missed video call' && missed.body === 'Bisi' && missed.priority === 'normal' && missed.category === 'calls');
  ok('…and the ring itself is gone', (await alerts(P.amara, `call:ring:${c2}`)).length === 0);

  const c3 = (await start(P.amara, 'voice', { chat: dm })).id;
  await hangUp(P.amara, c3);
  ok('the caller giving up before an answer: cancelled, a missed call for the other person', (await callRow(c3)).end_reason === 'cancelled'
    && (await lastLog(dm)) === '📞 Missed voice call' && (await alerts(P.bisi, `call:missed:${c3}`)).length === 1);

  const c4 = (await start(P.amara, 'video', { chat: dm })).id;
  await decline(P.bisi, c4);
  ok('declining ends a direct call', (await callRow(c4)).end_reason === 'declined' && (await lastLog(dm)) === '📹 Video call — declined');
  ok('…without a missed-call alert, and the ring stops', (await alerts(P.bisi, `call:missed:${c4}`)).length === 0 && (await alerts(P.bisi, `call:ring:${c4}`)).length === 0);
  ok('…and it can’t be answered after', await as(P.bisi, () => fails(() => one(`select answer_call('${c4}')`), 'call_ended')));

  // ── Busy, one call at a time ─────────────────────────────────────────────────────────────────
  console.log('\nCalls · busy and one at a time');
  const folaDm = await dmBetween(P.bisi, P.fola);
  const c5 = (await start(P.bisi, 'voice', { chat: folaDm })).id;
  await answer(P.fola, c5);
  ok('someone in another call is busy', await refused(P.amara, 'voice', { chat: dm }, 'busy'));
  const c6 = (await start(P.bisi, 'voice', { chat: dm })).id;
  ok('starting a new call leaves the one you’re in', (await callRow(c5)).status === 'ended' && (await callRow(c5)).end_reason === 'completed' && (await callRow(c6)).status === 'ringing');
  await decline(P.amara, c6);

  // ── Group calls ──────────────────────────────────────────────────────────────────────────────
  console.log('\nCalls · group calls');
  const g1 = await start(P.amara, 'voice', { chat: group });
  ok('a group call rings everyone else in the group', g1.people.length === 4 && g1.title === 'Study group');
  const [gRing] = await alerts(P.fola, `call:ring:${g1.id}`);
  ok('…as the group, saying who’s calling', !!gRing && gRing.title === 'Study group' && gRing.body === 'Amara is calling · voice call');
  await answer(P.bisi, g1.id);
  await decline(P.hauwa, g1.id);
  ok('one person declining doesn’t end it', (await callRow(g1.id)).status === 'active');
  await hangUp(P.amara, g1.id);
  ok('the caller leaving doesn’t end it while someone is still being rung', (await callRow(g1.id)).status === 'active');
  await hangUp(P.bisi, g1.id);
  ok('the last person leaving ends it', (await callRow(g1.id)).end_reason === 'completed' && /^📞 Voice call · \d+:\d\d$/.test(await lastLog(group)));
  const [gMissed] = await alerts(P.fola, `call:missed:${g1.id}`);
  ok('whoever never answered gets “Missed voice call · Amara in Study group”', !!gMissed && gMissed.body === 'Amara in Study group' && gMissed.href === `/chat/${group}`);
  ok('…but not whoever declined', (await alerts(P.hauwa, `call:missed:${g1.id}`)).length === 0);

  const g2chat = (await call(P.amara, `select create_group('Big study group', $1::uuid[]) as r`, [arr([P.bisi, P.fola, P.hauwa, P.jide, P.kene, P.lola, P.musa])])).chat.id;
  const g2 = (await start(P.amara, 'video', { chat: g2chat })).id;
  const room = `call-${g2}`;
  ok('the provider’s join report counts as answering', (await roomEvent(room, 'participant_joined', P.amara)) === 'joined'
    && (await roomEvent(room, 'participant_joined', P.bisi)) === 'joined' && (await callRow(g2)).status === 'active'
    && (await alerts(P.bisi, `call:ring:${g2}`)).length === 0);
  for (const who of [P.fola, P.hauwa, P.jide, P.kene]) await roomEvent(room, 'participant_joined', who);
  ok('a call holds six people', (await as(P.lola, () => fails(() => one(`select answer_call('${g2}')`), 'call_full'))) && (await fails(() => grant(P.lola, g2), 'answer_first')));
  ok('webhooks for other rooms, people or events are ignored', (await roomEvent('lobby', 'participant_joined', P.amara)) === 'ignored'
    && (await roomEvent(`call-${randomUUID()}`, 'participant_joined', P.amara)) === 'unknown'
    && (await roomEvent(room, 'participant_joined', P.chuka)) === 'unknown'
    && (await roomEvent(room, 'track_published', P.bisi)) === 'ignored');
  await roomEvent(room, 'participant_left', P.kene);
  ok('a reported leave frees a place', !!(await one(`select left_at from call_participants where call_id = $1 and user_id = $2`, [g2, P.kene])).left_at
    && (await answer(P.lola, g2)).status === 'active');
  ok('the room closing ends the call', (await roomEvent(room, 'room_finished', null)) === 'finished' && (await callRow(g2)).end_reason === 'completed'
    && (await roomEvent(room, 'room_finished', null)) === 'ignored');
  ok('…and whoever never came gets a missed call', (await alerts(P.musa, `call:missed:${g2}`)).length === 1 && (await alerts(P.lola, `call:missed:${g2}`)).length === 0);

  // ── The rate limit ───────────────────────────────────────────────────────────────────────────
  console.log('\nCalls · rate limit');
  const gozieDm = await dmBetween(P.gozie, P.nneka);
  for (let i = 0; i < 10; i++) await start(P.gozie, 'voice', { chat: gozieDm });
  ok('ten calls in ten minutes, then “slow down”', await refused(P.gozie, 'voice', { chat: gozieDm }, 'slow_down'));
  ok('…each earlier one ended as the next began', Number((await one(`select count(*) c from calls where started_by = $1 and status <> 'ended'`, [P.gozie])).c) === 1);

  // ── The buyer and the runner ─────────────────────────────────────────────────────────────────
  console.log('\nCalls · the buyer and their runner');
  const order = (await call(P.amara, `select place_order('${SHOP}', '${JSON.stringify([{ product_id: BOOK, qty: 1 }])}', 'delivery', 'hostel-a-gate', 'ASAP', 'card', 'auto') as r`));
  const total = Number((await one(`select total_kobo, code from orders where id = $1`, [order])).total_kobo);
  const code = (await one(`select code from orders where id = $1`, [order])).code;
  await exec(`select create_payment('order', '${order}', 'CALLS-PAY-1')`);
  await exec(`select record_payment('CALLS-PAY-1', ${total})`);
  ok('before a runner has it, nobody can call about it', !(await canCall(P.amara, { order })));
  await as(P.shop, () => exec(`select vendor_update_order('${order}', 'accepted')`));
  ok('(the runner takes the job)', (await call(P.ebi, `select runner_accept('${order}') as r`)) === 'assigned');
  ok('the buyer and the runner carrying it may call each other', (await canCall(P.amara, { order })) && (await canCall(P.ebi, { order })));
  ok('…nobody else may', !(await canCall(P.iyke, { order })) && !(await canCall(P.bisi, { order })) && (await refused(P.iyke, 'voice', { order }, 'not_your_order')));

  const r1 = await start(P.ebi, 'voice', { order });
  const [toBuyer] = await alerts(P.amara, `call:ring:${r1.id}`);
  ok('a runner’s call rings the buyer’s app, as their runner', !!toBuyer && toBuyer.portal === 'student' && toBuyer.title === 'Ebi'
    && toBuyer.body === 'Incoming voice call · your runner' && toBuyer.href === `/order/${code}`);
  ok('…with no phone number or order code anywhere in it', !JSON.stringify(toBuyer).includes('+234') && !`${toBuyer.title} ${toBuyer.body}`.includes(code)
    && !JSON.stringify(r1).includes('+234'));
  await decline(P.amara, r1.id);
  ok('…a call about an order leaves nothing in any chat', (await callRow(r1.id)).end_reason === 'declined');

  const r2 = await start(P.amara, 'voice', { order });
  const [toRunner] = await alerts(P.ebi, `call:ring:${r2.id}`);
  ok('the buyer’s call rings the runner app', !!toRunner && toRunner.portal === 'runner' && toRunner.href === '/runner'
    && toRunner.body === 'Incoming voice call · the order you’re delivering');
  ok('…and each side is in its own app', (await one(`select portal from call_participants where call_id = $1 and user_id = $2`, [r2.id, P.amara])).portal === 'student');
  await hangUp(P.amara, r2.id);
  const [runnerMissed] = await alerts(P.ebi, `call:missed:${r2.id}`);
  ok('a missed call reaches the runner app too', !!runnerMissed && runnerMissed.body === 'Amara · the order you’re delivering' && runnerMissed.href === '/runner');

  await exec(`update orders set status = 'delivered' where id = '${order}'`);
  await exec(`update deliveries set closed_at = now() - interval '5 minutes' where order_id = '${order}'`);
  ok('they can still call for 15 minutes after it closes', (await canCall(P.amara, { order })) && (await canCall(P.ebi, { order })));
  await exec(`update deliveries set closed_at = now() - interval '20 minutes' where order_id = '${order}'`);
  ok('…and not after', !(await canCall(P.amara, { order })) && (await refused(P.ebi, 'voice', { order }, 'order_closed')));

  // ── Live channels ────────────────────────────────────────────────────────────────────────────
  console.log('\nCalls · live channels');
  ok('the call’s people listen on its channel', (await topicOk(P.bisi, `call:${c1}`)) && !(await topicOk(P.chuka, `call:${c1}`)));
  ok('only you listen on your call inbox', (await topicOk(P.bisi, `call-inbox:${P.bisi}`)) && !(await topicOk(P.amara, `call-inbox:${P.bisi}`)));
  ok('…by Broadcast only', !(await topicOk(P.bisi, `call-inbox:${P.bisi}`, 'presence')));

  // ── The Calls switch ─────────────────────────────────────────────────────────────────────────
  console.log('\nCalls · the Calls switch');
  ok('turning Calls off', (await call(P.hauwa, `select set_call_alerts(false) as r`)) === false);
  const m1 = (await start(P.fola, 'voice', { chat: group })).id;
  const muted = await one(`select o.status, o.outcome from notification_outbox o join notifications n on n.id = o.notification_id where n.user_id = $1 and n.dedupe_key = $2`, [P.hauwa, `call:ring:${m1}`]);
  const loud = await one(`select o.status from notification_outbox o join notifications n on n.id = o.notification_id where n.user_id = $1 and n.dedupe_key = $2`, [P.bisi, `call:ring:${m1}`]);
  ok('…sends them no call pushes, others still ring', muted?.status === 'skipped' && muted?.outcome === 'muted' && loud?.status !== 'skipped', JSON.stringify({ muted, loud }));
  await hangUp(P.fola, m1);
  ok('…and missed calls still reach their inbox', (await alerts(P.hauwa, `call:missed:${m1}`)).length === 1);
}
