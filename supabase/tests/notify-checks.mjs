// Notifications checks (migration 20261206300001): phones and who can see them, the alerts that
// order steps, announcements, tickets and events queue, codes kept out of every notification,
// alert settings, and a delivery queue that never sends the same push twice.
// Called from run.mjs with its helpers, after the other checks.

export async function notifyChecks({ exec, one, rows, as, fails, ok, U }) {
  const K = {
    kemi: '00000000-0000-0000-0000-000000000070',   // student, Computer Science 300L
    tunde: '00000000-0000-0000-0000-000000000071',  // student, Physics Masters (postgraduate)
    prof: '00000000-0000-0000-0000-000000000072',   // lecturer (staff)
    chef: '00000000-0000-0000-0000-000000000073',   // owns Mama Put
    rider: '00000000-0000-0000-0000-000000000074',  // Trusted runner, online
    rookie: '00000000-0000-0000-0000-000000000075', // New runner, online
    away: '00000000-0000-0000-0000-000000000076',   // Trusted runner, offline
    mia: '00000000-0000-0000-0000-000000000077',    // student, Computer Science 200L
    grad: '00000000-0000-0000-0000-000000000078',   // has a CS record but left (no student role)
  };
  const FAC = '10000000-0000-0000-0000-000000000001';
  const CS = '20000000-0000-0000-0000-000000000001';
  const PHY = '20000000-0000-0000-0000-000000000002';
  const V = '30000000-0000-0000-0000-000000000070';
  const PRODUCT = '40000000-0000-0000-0000-000000000070';
  const EVENT = '60000000-0000-0000-0000-000000000070';
  const FREE = '61000000-0000-0000-0000-000000000070';
  const PAID = '61000000-0000-0000-0000-000000000071';
  const phoneOf = (name) => `+2348070000${String(Object.keys(K).indexOf(name)).padStart(3, '0')}`;
  const token = (s) => `ExponentPushToken[${s}]`;

  for (const [name, id] of Object.entries(K)) {
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '${phoneOf(name)}', '{"campus_id":"rsu","first_name":"${name[0].toUpperCase() + name.slice(1)}","last_name":"Test"}')`);
  }
  await exec(`
    insert into user_roles (user_id, campus_id, role) values
      ('${K.kemi}', 'rsu', 'student'), ('${K.tunde}', 'rsu', 'student'), ('${K.mia}', 'rsu', 'student'), ('${K.prof}', 'rsu', 'staff'),
      ('${K.rider}', 'rsu', 'runner'), ('${K.rookie}', 'rsu', 'runner'), ('${K.away}', 'rsu', 'runner');
    insert into student_records (user_id, campus_id, matric_no, level, programme, faculty_id, department_id, verified_at) values
      ('${K.kemi}', 'rsu', 'RSU/N70', '300L', 'undergraduate', '${FAC}', '${CS}', now()),
      ('${K.tunde}', 'rsu', 'RSU/N71', 'Masters', 'postgraduate', '${FAC}', '${PHY}', now()),
      ('${K.mia}', 'rsu', 'RSU/N77', '200L', 'undergraduate', '${FAC}', '${CS}', now()),
      ('${K.grad}', 'rsu', 'RSU/N78', '300L', 'undergraduate', '${FAC}', '${CS}', now());
    insert into runners (user_id, campus_id, tier, active, verified_at) values
      ('${K.rider}', 'rsu', 'trusted', true, now()), ('${K.rookie}', 'rsu', 'new', true, now()), ('${K.away}', 'rsu', 'trusted', false, now());
    insert into vendors (id, campus_id, slug, name, category, delivery_fee_kobo, is_open) values ('${V}', 'rsu', 'mama-put', 'Mama Put', 'food', 50000, true);
    insert into vendor_members (vendor_id, user_id, role) values ('${V}', '${K.chef}', 'owner');
    insert into products (id, vendor_id, name, price_kobo) values ('${PRODUCT}', '${V}', 'Rice and stew', 120000);
  `);
  const inbox = (user) => rows(`select * from notifications where user_id = $1 order by created_at, id`, [user]);
  const latest = async (user, like) => (await rows(`select * from notifications where user_id = $1 and title like $2 order by created_at desc, id desc limit 1`, [user, like]))[0];
  const queued = (notificationId) => rows(`select * from notification_outbox where notification_id = $1`, [notificationId]);

  // ── Phones ──
  console.log('\nNotifications · phones');
  const kemiPhone = (await as(K.kemi, () => one(`select register_push_device('student', 'android', '${token('kemi-pixel-1')}', '1.0.0') as id`))).id;
  ok('a student registers their phone for the student app', !!kemiPhone && (await as(K.kemi, () => rows(`select * from push_devices`))).length === 1);
  ok('another student cannot see it', (await as(K.tunde, () => rows(`select * from push_devices`))).length === 0);
  ok('a guest cannot read phones at all', await as(null, () => fails(() => rows(`select * from push_devices`))));
  ok('nobody writes phones directly (only through register_push_device)', await as(K.kemi, () => fails(() => exec(`insert into push_devices (user_id, portal, platform, token) values ('${K.kemi}', 'student', 'ios', '${token('direct-1')}')`))));
  ok('a token that isn’t an Expo push token is refused', await as(K.kemi, () => fails(() => exec(`select register_push_device('student', 'android', 'not-a-token')`), 'check constraint')));
  ok('an unknown portal is refused', await as(K.kemi, () => fails(() => exec(`select register_push_device('admin', 'android', '${token('kemi-pixel-1')}')`), 'bad_portal')));
  ok('web browsers don’t register (inbox only)', await as(K.kemi, () => fails(() => exec(`select register_push_device('student', 'web', '${token('kemi-laptop')}')`), 'check constraint')));
  ok('a guest cannot register a phone', await as(null, () => fails(() => exec(`select register_push_device('student', 'android', '${token('guest-1')}')`))));
  await as(K.tunde, () => exec(`select register_push_device('student', 'ios', '${token('kemi-pixel-1')}')`));
  ok('a phone that changes hands moves to the new account', (await as(K.kemi, () => rows(`select * from push_devices`))).length === 0 && (await as(K.tunde, () => rows(`select * from push_devices`))).length === 1);
  await as(K.kemi, () => exec(`select register_push_device('student', 'android', '${token('kemi-pixel-1')}', '1.0.1')`));
  await as(K.chef, () => exec(`select register_push_device('vendor', 'android', '${token('kemi-pixel-1')}')`));
  ok('one phone can hold a different account per portal', Number((await one(`select count(*) c from push_devices where token = $1`, [token('kemi-pixel-1')])).c) === 2);
  await as(K.tunde, () => exec(`delete from push_devices`));
  ok('nobody can remove someone else’s phone', Number((await one(`select count(*) c from push_devices where user_id = $1`, [K.kemi])).c) === 1);
  await as(null, () => exec(`select forget_push_device('${token('kemi-pixel-1')}', 'vendor')`));
  ok('signing out forgets the phone for that portal only (no sign-in needed)', Number((await one(`select count(*) c from push_devices where token = $1`, [token('kemi-pixel-1')])).c) === 1
    && (await one(`select portal from push_devices where token = $1`, [token('kemi-pixel-1')])).portal === 'student');
  for (let i = 0; i < 11; i++) await as(K.mia, () => exec(`select register_push_device('student', 'ios', '${token(`mia-${i}`)}')`));
  ok('a person keeps their 10 most recent phones per portal', Number((await one(`select count(*) c from push_devices where user_id = $1`, [K.mia])).c) === 10);
  await as(K.mia, () => exec(`delete from push_devices where id <> (select id from push_devices order by last_seen_at desc limit 1)`));
  ok('…and can remove their own', Number((await one(`select count(*) c from push_devices where user_id = $1`, [K.mia])).c) === 1);
  await as(K.rider, () => exec(`select register_push_device('runner', 'android', '${token('rider-1')}')`));

  // ── Orders ──
  console.log('\nNotifications · order steps');
  const cart = JSON.stringify([{ product_id: PRODUCT, qty: 1 }]);
  const order = async (fulfillment) =>
    (await as(K.kemi, () => one(`select place_order('${V}', '${cart}', '${fulfillment}', ${fulfillment === 'delivery' ? `'hostel-a-gate'` : 'null'}, 'ASAP', 'card') as id`))).id;
  const pay = async (id, ref) => {
    const { total_kobo } = await one(`select total_kobo from orders where id = $1`, [id]);
    await exec(`select create_payment('order', '${id}', '${ref}'); select record_payment('${ref}', ${total_kobo});`);
  };
  const step = (id, status, seal) => as(K.chef, () => exec(`select vendor_update_order('${id}', '${status}'${seal ? `, '${seal}'` : ''})`));

  const o1 = await order('delivery');
  const code1 = (await one(`select code from orders where id = $1`, [o1])).code;
  await pay(o1, 'NTF-1');
  const fresh = await latest(K.chef, `New order ${code1}`);
  ok('the store hears about a paid order in its own app (vendor portal)', fresh?.portal === 'vendor' && fresh.category === 'orders');
  ok('…and its push is queued once', (await queued(fresh.id)).length === 1);
  await step(o1, 'accepted');
  const accepted = await latest(K.kemi, `%accepted ${code1}`);
  ok('the buyer’s order steps go to the account they ordered with', accepted?.portal === 'student' && accepted.order_id === o1 && accepted.priority === 'normal');
  const jobs = await rows(`select user_id, body from notifications where dedupe_key = $1`, [`order:${o1}:job`]);
  const gotJob = (id) => jobs.some((j) => j.user_id === id);
  ok('a Trusted runner online hears about the job', gotJob(K.rider) && gotJob(U.emeka));
  ok('…but not a New runner (food needs Trusted)', !gotJob(K.rookie) && !gotJob(U.newbie));
  ok('…nor a runner who is offline', !gotJob(K.away));
  ok('the job says what the runner earns (85% of ₦500 = ₦425)', jobs.find((j) => j.user_id === K.rider)?.body.includes('you earn ₦425'), jobs.find((j) => j.user_id === K.rider)?.body);
  ok('job alerts go to the runner app and expire within the hour', await (async () => {
    const q = await one(`select o.portal, extract(epoch from o.expires_at - o.created_at)::int as ttl from notification_outbox o join notifications n on n.id = o.notification_id where n.dedupe_key = $1 and n.user_id = $2`, [`order:${o1}:job`, K.rider]);
    return q.portal === 'runner' && q.ttl === 1800;
  })());
  await step(o1, 'preparing');
  await step(o1, 'ready', 'SEAL-7070');
  ok('a sealed delivery waiting for its runner isn’t critical', (await latest(K.kemi, `${code1} is sealed%`))?.priority === 'normal');
  await as(K.rider, () => exec(`select runner_accept('${o1}')`));
  ok('the buyer hears who their runner is', (await latest(K.kemi, 'Rider is your runner'))?.body.startsWith(`${code1} · Trusted runner`));
  const assigned = await latest(K.rider, `You’re delivering ${code1}`);
  ok('the runner hears it’s theirs, in the runner app, past quiet hours', assigned?.portal === 'runner' && assigned.priority === 'urgent' && assigned.body === 'Mama Put → Hostel A gate');
  await as(K.rider, () => exec(`select runner_pickup('${o1}', 'SEAL-7070')`));
  const onTheWay = await latest(K.kemi, `${code1} is on the way`);
  ok('“on the way” is critical (the student must be at the drop spot)', onTheWay?.priority === 'critical' && (await queued(onTheWay.id))[0]?.priority === 'critical');
  await as(K.kemi, () => exec(`select confirm_delivery('${o1}', 'SEAL-7070')`));
  ok('the runner hears they were paid, in the runner app', (await latest(K.rider, `Paid for ${code1}`))?.portal === 'runner');

  // Codes never reach a notification.
  const pickup = (await one(`select pickup_code from order_secrets where order_id = $1`, [o1])).pickup_code;
  await exec(`select notify('${K.kemi}', 'orders', 'bag-check', 'Seal SEAL-7070 is on your bag', 'Your pickup code is ${pickup}. Show it at the counter.', '/order/${o1}')`);
  const leaky = await latest(K.kemi, 'Seal %');
  const leakyPush = (await queued(leaky.id))[0];
  ok('a seal number is removed from a notification', !leaky.title.includes('SEAL-7070') && leaky.title.includes('••••'), leaky.title);
  ok('a pickup code is removed from a notification', !leaky.body.includes(pickup), leaky.body);
  ok('…and from its push', !`${leakyPush.title} ${leakyPush.body}`.includes(pickup) && !leakyPush.title.includes('SEAL-7070'));
  await exec(`update order_secrets set pickup_code = '${code1.slice(3)}' where order_id = '${o1}'`);
  await exec(`select notify('${K.kemi}', 'orders', 'bag-check', 'About ${code1}', 'Code ${code1.slice(3)} is private.', '/order/${o1}')`);
  const lookalike = await latest(K.kemi, `About ${code1}`);
  ok('the order number stays readable when the pickup code matches its digits', lookalike.title === `About ${code1}` && lookalike.body === 'Code •••• is private.', `${lookalike.title} / ${lookalike.body}`);

  // A broken seal at the door.
  const o2 = await order('delivery');
  const code2 = (await one(`select code from orders where id = $1`, [o2])).code;
  await pay(o2, 'NTF-2');
  await step(o2, 'accepted');
  await step(o2, 'preparing');
  await step(o2, 'ready', 'SEAL-7071');
  await as(K.rider, () => exec(`select runner_accept('${o2}'); select runner_pickup('${o2}', 'SEAL-7071');`));
  await as(K.kemi, () => exec(`select refuse_delivery('${o2}')`));
  ok('a refused bag: the buyer hears their refund is coming', (await latest(K.kemi, `Refund on its way for ${code2}`))?.portal === 'student');
  ok('…the runner hears the trip will be reviewed', (await latest(K.rider, `${code2} was refused at the door`))?.portal === 'runner');
  ok('…and so does the store', (await latest(K.chef, `${code2} was refused at the door`))?.portal === 'vendor');

  // A pickup waiting at the counter is critical too.
  const o3 = await order('pickup');
  const code3 = (await one(`select code from orders where id = $1`, [o3])).code;
  await pay(o3, 'NTF-3');
  await step(o3, 'accepted');
  ok('no job alert for a pickup', Number((await one(`select count(*) c from notifications where dedupe_key = $1`, [`order:${o3}:job`])).c) === 0);
  await step(o3, 'preparing');
  await step(o3, 'ready');
  ok('“ready for pickup” is critical (the student must go and collect)', (await latest(K.kemi, `${code3} is sealed%`))?.priority === 'critical');

  // The same alert is made once.
  const first = (await one(`select notify_user('${K.kemi}', 'account', 'account', 'shield-checkmark', 'Twice?', null, '/me', 'test:twice') as id`)).id;
  const second = (await one(`select notify_user('${K.kemi}', 'account', 'account', 'shield-checkmark', 'Twice?', null, '/me', 'test:twice') as id`)).id;
  ok('an alert with the same key is made once (and queued once)', !!first && second === null
    && Number((await one(`select count(*) c from notifications where user_id = $1 and dedupe_key = 'test:twice'`, [K.kemi])).c) === 1
    && (await queued(first)).length === 1);
  ok('a second push for the same notification is refused by the queue', await fails(() => exec(`insert into notification_outbox (notification_id, user_id, portal, category, priority, title, expires_at) values ('${first}', '${K.kemi}', 'student', 'account', 'normal', 'Again', now() + interval '1 day')`), 'duplicate key'));

  // ── Announcements ──
  console.log('\nNotifications · announcements');
  const announce = async (sender, by, title, cols = [], vals = []) =>
    (await as(by, () => one(`insert into announcements (campus_id, sender, sent_by, title, body${cols.map((c) => `, ${c}`).join('')})
      values ('rsu', '${sender}', '${by}', '${title}', 'Details for everyone it reaches.'${vals.map((v) => `, ${v}`).join('')}) returning id`))).id;
  const csNotice = await announce('university', U.ictc, 'CS lab closed', ['scope', 'targets'], [`'department'`, `array['${CS}']`]);
  const pgNotice = await announce('sug-pg', U.sugpg, 'PG seminar', ['programme'], [`'postgraduate'`]);
  const schoolNotice = await announce('university', U.ictc, 'Exams start Monday', ['urgent'], ['true']);
  const levelNotice = await announce('ictc', U.ictc, 'Portal for 200L', ['scope', 'targets'], [`'level'`, `array['200L']`]);
  ok('an announcement waits to be sent out in batches', Number((await one(`select count(*) c from notification_broadcasts where status = 'queued' and announcement_id in ($1, $2, $3, $4)`, [csNotice, pgNotice, schoolNotice, levelNotice])).c) === 4);
  ok('nobody but the server sends them out', await as(U.ictc, () => fails(() => one(`select expand_broadcasts(10)`))));
  let rounds = 0;
  while (Number((await one(`select count(*) c from notification_broadcasts where status = 'queued'`)).c) > 0 && rounds < 200) {
    await exec(`select expand_broadcasts(1)`);
    rounds++;
  }
  ok('batches of one reach everyone, then stop', Number((await one(`select count(*) c from notification_broadcasts where status = 'queued'`)).c) === 0);
  const got = async (who, id) => Number((await one(`select count(*) c from notifications where user_id = $1 and dedupe_key = $2`, [who, `announcement:${id}`])).c);
  ok('the department notice reaches its Computer Science students', (await got(K.kemi, csNotice)) === 1 && (await got(K.mia, csNotice)) === 1 && (await got(U.ada, csNotice)) === 1);
  ok('…not the Physics postgraduate, nor the lecturer', (await got(K.tunde, csNotice)) === 0 && (await got(K.prof, csNotice)) === 0);
  ok('…nor someone whose record is there but who has left', (await got(K.grad, csNotice)) === 0);
  ok('the PG union’s notice reaches postgraduates only', (await got(K.tunde, pgNotice)) === 1 && (await got(U.bayo, pgNotice)) === 1 && (await got(K.kemi, pgNotice)) === 0);
  ok('a 200L notice reaches 200L only', (await got(K.mia, levelNotice)) === 1 && (await got(K.kemi, levelNotice)) === 0);
  ok('a whole-school notice reaches students and staff', (await got(K.kemi, schoolNotice)) === 1 && (await got(K.tunde, schoolNotice)) === 1 && (await got(K.prof, schoolNotice)) === 1);
  const profCopy = (await rows(`select portal, priority, category from notifications where user_id = $1 and dedupe_key = $2`, [K.prof, `announcement:${schoolNotice}`]))[0];
  ok('…staff get it in the staff app; urgent notices are urgent', profCopy?.portal === 'staff' && profCopy.priority === 'urgent' && profCopy.category === 'announcements');
  await exec(`update notification_broadcasts set status = 'queued', cursor_user = null`);
  await exec(`select expand_broadcasts(2000)`);
  ok('sending an announcement out again reaches nobody twice', (await got(K.kemi, csNotice)) === 1 && (await got(K.prof, schoolNotice)) === 1);
  let agree = true;
  for (const a of [csNotice, pgNotice, schoolNotice, levelNotice]) {
    for (const who of [K.kemi, K.tunde, K.mia, K.prof, K.grad, U.ada, U.bayo, U.lecturer]) {
      const pushRule = (await one(`select announcement_reaches(a, $2) as yes from announcements a where a.id = $1`, [a, who])).yes;
      const readRule = (await as(who, () => rows(`select id from announcements where id = '${a}'`))).length === 1;
      if (pushRule !== readRule) agree = false;
    }
  }
  ok('who gets the push is exactly who may read the announcement', agree);

  // ── Tickets and events ──
  console.log('\nNotifications · tickets and events');
  await exec(`
    insert into events (id, campus_id, title, category, starts_at, venue, capacity, created_by)
    values ('${EVENT}', 'rsu', 'Games Night', 'Social', now() + interval '3 days', 'Hostel A Common Room', 100, '${K.prof}');
    insert into ticket_tiers (id, event_id, name, price_kobo) values ('${FREE}', '${EVENT}', 'Free', 0), ('${PAID}', '${EVENT}', 'VIP', 200000);
  `);
  const kemiTicket = (await as(K.kemi, () => one(`select reserve_tickets('${FREE}', 1) as id`))).id;
  const booked = await latest(K.kemi, 'You’re going to Games Night');
  ok('a free ticket: “You’re going”', booked?.category === 'events' && booked.ticket_id === kemiTicket && booked.body.startsWith('1 ticket · '));
  const tundeTicket = (await as(K.tunde, () => one(`select reserve_tickets('${PAID}', 2) as id`))).id;
  ok('a paid ticket waits for the payment', !(await latest(K.tunde, 'You’re going to Games Night')));
  const { total_kobo } = await one(`select total_kobo from tickets where id = $1`, [tundeTicket]);
  await exec(`select create_payment('ticket', '${tundeTicket}', 'NTF-T1'); select record_payment('NTF-T1', ${total_kobo});`);
  ok('…then “You’re going”', (await latest(K.tunde, 'You’re going to Games Night'))?.body.startsWith('2 tickets · '));
  await as(K.kemi, () => exec(`select transfer_ticket('${kemiTicket}', '${K.mia}')`));
  ok('a ticket passed to a friend: they hear who sent it', (await latest(K.mia, 'Kemi sent you a ticket'))?.ticket_id === kemiTicket);
  await exec(`update events set starts_at = now() + interval '90 minutes', venue = 'Main Hall' where id = '${EVENT}'`);
  ok('a new time reaches every ticket holder, urgently on the day', (await latest(K.mia, 'Games Night has moved'))?.priority === 'urgent' && (await latest(K.tunde, 'Games Night has moved'))?.body.endsWith('at Main Hall'));
  ok('…not someone who passed their ticket on', !(await latest(K.kemi, 'Games Night has moved')));
  ok('reminders go out within two hours of the start', Number((await one(`select queue_event_reminders() as n`)).n) >= 2 && !!(await latest(K.mia, 'Games Night starts at %')));
  ok('…once each', Number((await one(`select queue_event_reminders() as n`)).n) === 0 && Number((await one(`select count(*) c from notifications where user_id = $1 and title like 'Games Night starts at %'`, [K.tunde])).c) === 1);
  const kemiCode = (await one(`select code from tickets where id = $1`, [kemiTicket])).code;
  await exec(`select notify_user('${K.mia}', 'events', 'campus', 'ticket', 'Your entry', 'Ticket code ${kemiCode} at the door', '/ticket/${kemiTicket}', p_ticket => '${kemiTicket}')`);
  ok('a ticket code is removed from a notification', (await latest(K.mia, 'Your entry'))?.body === 'Ticket code •••• at the door');
  ok('no notification about a ticket carries its code', Number((await one(`select count(*) c from notifications n join tickets t on t.id = n.ticket_id where strpos(n.title || ' ' || coalesce(n.body, ''), t.code) > 0`)).c) === 0);

  // ── Alert settings, the inbox and the queue ──
  console.log('\nNotifications · settings and the queue');
  ok('a guest has no alert settings', await as(null, () => fails(() => one(`select set_notification_prefs(p_events => false)`))));
  await as(K.mia, () => one(`select set_notification_prefs(p_events => false, p_quiet_hours => true)`));
  const miaPrefs = await one(`select * from notification_prefs where user_id = $1`, [K.mia]);
  ok('a student turns event alerts off and quiet hours on', miaPrefs.events === false && miaPrefs.quiet_hours === true && miaPrefs.orders === true);
  ok('nobody changes someone else’s settings', await as(K.tunde, () => fails(() => exec(`insert into notification_prefs (user_id, orders) values ('${K.mia}', false)`), 'row-level security')));
  ok('people can only mark their notifications read, not rewrite them', await as(K.kemi, () => fails(() => exec(`update notifications set title = 'Edited'`))));
  const readOne = await latest(K.kemi, 'Exams start Monday');
  ok('marking read uses the server’s clock', (await as(K.kemi, () => one(`select mark_notifications_read(array['${readOne.id}']::uuid[]) as n`))).n === 1
    && !!(await one(`select read_at from notifications where id = $1`, [readOne.id])).read_at);
  ok('nobody marks someone else’s notifications', (await as(K.tunde, () => one(`select mark_notifications_read(array['${readOne.id}']::uuid[]) as n`))).n === 0);
  const staleId = (await latest(K.kemi, 'Twice?')).id;
  await exec(`update notification_outbox set expires_at = now() - interval '1 minute' where notification_id = '${staleId}'`);
  await exec(`insert into notification_outbox (user_id, portal, category, priority, title, expires_at) select '${K.tunde}', 'student', 'orders', 'critical', 'SMS limit ' || g, now() + interval '1 hour' from generate_series(1, 5) g`);
  await exec(`update notification_outbox set status = 'sent', outcome = 'sms', sent_at = now() where title like 'SMS limit %'`);
  const tundeCritical = (await one(`select notify_user('${K.tunde}', 'orders', 'orders', 'bicycle', 'Critical for Tunde', null, '/orders', p_priority => 'critical') as id`)).id;

  ok('the app can’t take pushes off the queue', await as(K.kemi, () => fails(() => rows(`select * from claim_notifications(10)`))));
  // notify-dispatch runs as the service role; test setup below runs as the database owner.
  const server = async (fn) => {
    await exec(`set role service_role`);
    try {
      return await fn();
    } finally {
      await exec(`reset role`);
    }
  };
  const claim = () => server(() => rows(`select * from claim_notifications(5000)`));
  const finish = (results) => server(async () => Number((await one(`select finish_notifications($1::jsonb) as n`, [JSON.stringify(results)])).n));

  const claimed = await claim();
  const byNotif = (id) => claimed.find((c) => c.notification_id === id);
  ok('the server takes the queued pushes', claimed.length > 20);
  ok('a push the person already read isn’t sent', !byNotif(readOne.id) && (await queued(readOne.id))[0].outcome === 'read');
  ok('a push past its time isn’t sent', !byNotif(staleId) && (await queued(staleId))[0].outcome === 'expired');
  const miaEvents = await rows(`select o.outcome from notification_outbox o join notifications n on n.id = o.notification_id where n.user_id = $1 and n.category = 'events'`, [K.mia]);
  ok('event alerts turned off: none of them is sent', miaEvents.length >= 3 && miaEvents.every((r) => r.outcome === 'muted'), JSON.stringify(miaEvents));
  ok('…but they’re still in the inbox', (await inbox(K.mia)).filter((n) => n.category === 'events').length === miaEvents.length);
  const miaOther = claimed.find((c) => c.user_id === K.mia && c.category === 'announcements');
  ok('quiet hours come with the push (the function decides on the campus clock)', miaOther?.quiet_hours === true && miaOther.time_zone === 'Africa/Lagos');
  const critical = byNotif(onTheWay.id);
  ok('a critical push comes with the student’s phones and their number for the SMS fallback',
    critical?.devices.length === 1 && critical.devices[0].token === token('kemi-pixel-1') && critical.sms_phone === phoneOf('kemi'), JSON.stringify(critical));
  ok('a normal push never carries a phone number', byNotif(accepted.id)?.sms_phone === null);
  ok('the badge count comes with it', critical.unread > 0);
  ok('someone with no phone registered gets no devices', claimed.filter((c) => c.user_id === K.tunde).every((c) => c.devices.length === 0));
  ok('at most 5 texts a day per person', byNotif(tundeCritical) && byNotif(tundeCritical).sms_phone === null);

  ok('a push being sent can’t be taken twice', (await claim()).length === 0);
  const kemiDevice = critical.devices[0].id;
  await finish([{ id: critical.id, retry: true, delivered: [], error: 'Expo answered 503' }]);
  const backoff = await one(`select status, next_try_at > now() as later, last_error from notification_outbox where id = $1`, [critical.id]);
  ok('a failed send goes back on the queue, later', backoff.status === 'queued' && backoff.later && backoff.last_error === 'Expo answered 503', JSON.stringify(backoff));
  ok('…and isn’t taken before its time', !(await claim()).some((c) => c.id === critical.id));
  await rows(`update notification_outbox set next_try_at = now() where id = $1`, [critical.id]);
  ok('…then it’s taken again', (await claim()).find((c) => c.id === critical.id)?.attempts === 2);
  await finish([{ id: critical.id, outcome: 'push', delivered: [kemiDevice], tickets: [{ id: 'ticket-kemi-1', device: kemiDevice }] }]);
  ok('a sent push is done, with its ticket kept for the receipt check',
    (await one(`select status from notification_outbox where id = $1`, [critical.id])).status === 'sent'
      && Number((await one(`select count(*) c from push_tickets where ticket_id = 'ticket-kemi-1'`)).c) === 1);
  ok('finishing it again changes nothing', (await finish([{ id: critical.id, outcome: 'failed' }])) === 0
    && (await one(`select status from notification_outbox where id = $1`, [critical.id])).status === 'sent');

  // A retry only goes to the phones that didn't get it.
  const twoPhones = (await one(`select notify_user('${K.kemi}', 'account', 'account', 'shield-checkmark', 'New sign-in', null, '/me') as id`)).id;
  await as(K.kemi, () => exec(`select register_push_device('student', 'ios', '${token('kemi-ipad-1')}')`));
  const both = (await claim()).find((c) => c.notification_id === twoPhones);
  ok('a push goes to every phone the person has for that app', both?.devices.length === 2 && both.sent_before === 0);
  const ipad = both.devices.find((d) => d.id !== kemiDevice).id;
  await finish([{ id: both.id, retry: true, delivered: [kemiDevice], error: 'rate limited' }]);
  await rows(`update notification_outbox set next_try_at = now() where id = $1`, [both.id]);
  const retry = (await claim()).find((c) => c.id === both.id);
  ok('a retry skips the phone that already has it', retry?.devices.length === 1 && retry.devices[0].id === ipad && retry.sent_before === 1);
  await finish([{ id: both.id, outcome: 'no_device', dead: [ipad] }]);
  ok('a phone Expo says is gone is forgotten', Number((await one(`select count(*) c from push_devices where id = $1`, [ipad])).c) === 0);
  ok('…and a push nobody could get is settled, not retried', (await one(`select status, outcome from notification_outbox where id = $1`, [both.id])).outcome === 'no_device');

  // Stuck sends and giving up.
  const stuck = claimed.find((c) => c.user_id === K.rider);
  await rows(`update notification_outbox set updated_at = now() - interval '11 minutes' where id = $1`, [stuck.id]);
  ok('a send that crashed halfway is taken again after 10 minutes', (await claim()).some((c) => c.id === stuck.id));
  await rows(`update notification_outbox set attempts = 6 where id = $1`, [stuck.id]);
  await finish([{ id: stuck.id, retry: true, error: 'still down' }]);
  ok('after six tries it’s marked failed', (await one(`select status from notification_outbox where id = $1`, [stuck.id])).status === 'failed');

  // Receipts.
  await exec(`update push_tickets set created_at = now() - interval '20 minutes' where ticket_id = 'ticket-kemi-1'`);
  ok('receipts are checked after 15 minutes', (await server(() => rows(`select * from push_tickets_due(100)`))).some((t) => t.ticket_id === 'ticket-kemi-1'));
  await server(() => rows(`select push_tickets_checked(array['ticket-kemi-1'], array[$1]::uuid[])`, [kemiDevice]));
  ok('a receipt saying the phone is gone removes it', Number((await one(`select count(*) c from push_devices where id = $1`, [kemiDevice])).c) === 0
    && Number((await one(`select count(*) c from push_tickets where ticket_id = 'ticket-kemi-1'`)).c) === 0);
  await server(() => exec(`select notify_housekeeping()`));

  ok('the app can’t make notifications or finish pushes', (await as(K.kemi, () => fails(() => exec(`select notify_user('${K.kemi}', 'account', 'account', null, 'Fake', null, null)`))))
    && (await as(K.kemi, () => fails(() => exec(`select finish_notifications('[]')`)))));
  ok('the inbox shows each app its own notifications', (await inbox(K.chef)).every((n) => n.portal === 'vendor') && (await inbox(K.kemi)).every((n) => n.portal === 'student'));
}
