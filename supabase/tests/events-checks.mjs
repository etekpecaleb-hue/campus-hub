// Events and tickets engine checks (migrations 20261207300001 and 20261207300002): who may run an
// event and what they can change, publishing and the campus review, sale windows and capacity,
// unpaid holds, signed passes and the door (repeat-safe and offline), passing tickets on,
// cancelling with refunds, and paying dues through Paystack.
// Called from run.mjs with its helpers, after the other checks.
//
// PGlite runs one connection, so two bookings can't truly race here: the capacity checks run the
// bookings one after another and check the event's row lock separately.

export async function eventsChecks({ exec, one, rows, as, fails, ok, U }) {
  const E = {
    ngozi: '00000000-0000-0000-0000-0000000000a0',   // staff, Computer Science
    chidi: '00000000-0000-0000-0000-0000000000a1',   // student, admin of the Robotics Club (an organization)
    amaka: '00000000-0000-0000-0000-0000000000a2',   // student
    femi: '00000000-0000-0000-0000-0000000000a3',    // student
    tobi: '00000000-0000-0000-0000-0000000000a4',    // student, works the door at Ngozi's event
    zara: '00000000-0000-0000-0000-0000000000a5',    // student
    opsy: '00000000-0000-0000-0000-0000000000a6',    // the Campus Hub campus team
    sade: '00000000-0000-0000-0000-0000000000a7',    // undergraduate union officer
    rex: '00000000-0000-0000-0000-0000000000a8',     // runner, not a student
    ijeoma: '00000000-0000-0000-0000-0000000000a9',  // student at another campus
    kelechi: '00000000-0000-0000-0000-0000000000aa', // student, treasurer of the Test Association
    dayo: '00000000-0000-0000-0000-0000000000ab',    // student, member of the Test Association
    bisi: '00000000-0000-0000-0000-0000000000ac',    // student, admin of an interest group
  };
  const CS = '20000000-0000-0000-0000-000000000001';
  const ROBOTICS = '70000000-0000-0000-0000-0000000000a1';
  const CHESS = '70000000-0000-0000-0000-0000000000a2';
  const ASSOC = '70000000-0000-0000-0000-0000000000a3';
  const DUES = '71000000-0000-0000-0000-0000000000a1';
  const KEY_A = 'A'.repeat(43);
  const KEY_B = 'B'.repeat(43);

  await exec(`insert into campuses (id, name, short_name, city, status) values ('sample-e', 'Sample University E', 'SAMPLE E', 'Port Harcourt', 'pilot')`);
  for (const [name, id] of Object.entries(E)) {
    const campus = name === 'ijeoma' ? 'sample-e' : 'rsu';
    const first = name[0].toUpperCase() + name.slice(1);
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+2348090000${String(Object.keys(E).indexOf(name)).padStart(3, '0')}', '{"campus_id":"${campus}","first_name":"${first}","last_name":"Test"}')`);
  }
  await exec(`
    insert into user_roles (user_id, campus_id, role) values
      ('${E.ngozi}', 'rsu', 'staff'), ('${E.chidi}', 'rsu', 'student'), ('${E.amaka}', 'rsu', 'student'), ('${E.femi}', 'rsu', 'student'),
      ('${E.tobi}', 'rsu', 'student'), ('${E.zara}', 'rsu', 'student'), ('${E.opsy}', 'rsu', 'ops'), ('${E.sade}', 'rsu', 'sug_ug'),
      ('${E.rex}', 'rsu', 'runner'), ('${E.ijeoma}', 'sample-e', 'student'), ('${E.kelechi}', 'rsu', 'student'), ('${E.dayo}', 'rsu', 'student'),
      ('${E.bisi}', 'rsu', 'student');
    insert into staff_records (user_id, campus_id, staff_no, department_id, verified_at) values ('${E.ngozi}', 'rsu', 'EVT-001', '${CS}', now());
    insert into communities (id, campus_id, name, kind) values
      ('${ROBOTICS}', 'rsu', 'Robotics Club', 'Organization'), ('${CHESS}', 'rsu', 'Chess Lovers', 'Interest'), ('${ASSOC}', 'rsu', 'Test Association', 'Official');
    insert into community_members (community_id, user_id, admin) values
      ('${ROBOTICS}', '${E.chidi}', true), ('${CHESS}', '${E.bisi}', true), ('${ASSOC}', '${E.kelechi}', true), ('${ASSOC}', '${E.dayo}', false);
    insert into dues (id, campus_id, community_id, title, session, receipt_prefix, items, treasurer_id) values
      ('${DUES}', 'rsu', '${ASSOC}', 'Association dues', '2026/2027', 'TEST',
       '[{"label":"Dues","amount_kobo":250000},{"label":"Welfare","amount_kobo":50000}]', '${E.kelechi}');
  `);

  /** Run `fn` as the backend (the edge functions' service role). */
  async function svc(fn) {
    await exec(`set role service_role; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      return await fn();
    } finally {
      await exec(`reset role;`);
    }
  }
  const works = async (fn) => !(await fails(fn));
  const at = (mins) => new Date(Date.now() + mins * 60000).toISOString();
  const minsFromNow = (t) => (new Date(t).getTime() - Date.now()) / 60000;
  const ticket = (id) => one(`select * from tickets where id = $1`, [id]);
  const event = (id) => one(`select * from events where id = $1`, [id]);
  const latest = async (user, like) => (await rows(`select * from notifications where user_id = $1 and title like $2 order by created_at desc, id desc limit 1`, [user, like]))[0];
  const refundFor = (ref) => one(`select f.* from refunds f join payments p on p.id = f.payment_id where p.reference = $1`, [ref]);
  const sees = async (who, sql) => (await as(who, () => rows(sql))).length;
  const create = (who, over = {}) => as(who, async () => (await one(`select create_event($1::jsonb) as id`, [eventJson(over)])).id);
  const book = (who, tier, qty) => as(who, async () => (await one(`select reserve_tickets('${tier}', ${qty}) as id`)).id);
  const start = (who, purpose, id, ref) => svc(() => one(`select * from start_payment('${who}', '${purpose}', '${id}', '${ref}')`));
  const charge = (ref, amount) => svc(async () => (await one(`select charge_succeeded('${ref}', ${amount}) as o`)).o);
  const pay = async (who, tk, ref) => charge(ref, Number((await start(who, 'ticket', tk, ref)).amount_kobo));
  const scanId = () => crypto.randomUUID();
  const door = (who, ev, tk, serial, opts = {}) => as(who, async () => (await one(
    `select check_in_ticket($1, $2, $3, $4, $5, $6, $7, $8) as r`,
    [ev, tk, serial, opts.scan ?? scanId(), opts.at ?? null, opts.device ?? 'door-1', opts.method ?? 'qr', opts.offline ?? false])).r);
  const tiersOf = (ev) => rows(`select * from ticket_tiers where event_id = $1 order by position`, [ev]);
  function eventJson(over) {
    return JSON.stringify({
      host: 'staff', title: 'Robotics Showcase', category: 'Tech', starts_at: at(3 * 24 * 60), duration_min: 180,
      venue: 'Main Auditorium', capacity: 6, about: 'Final-year robots, live.', highlights: ['Live demos'],
      tiers: [{ name: 'Regular', price_kobo: 100000, quantity: 4, max_per_order: 2 }, { name: 'Free', price_kobo: 0 }],
      ...over,
    });
  }

  // ── Who may run an event ──
  console.log('\nEvents · who may run an event');
  ok('a student who runs no club cannot create an event', await as(E.amaka, () => fails(() => one(`select create_event($1::jsonb)`, [eventJson()]), 'not_allowed_to_host')));
  ok('…nor an admin of an interest group', await as(E.bisi, () => fails(() => one(`select create_event($1::jsonb)`, [eventJson({ host: 'community', community_id: CHESS })]), 'not_allowed_to_host')));
  ok('…and a union officer only hosts for their own union', await as(E.sade, () => fails(() => one(`select create_event($1::jsonb)`, [eventJson({ host: 'sug-pg' })]), 'not_allowed_to_host')));

  const SHOW = await create(E.ngozi);
  const show = await event(SHOW);
  ok('a member of staff creates an event: a draft, hosted by staff, for their department',
    show.status === 'draft' && show.host_kind === 'staff' && show.department_id === CS && show.created_by === E.ngozi);
  ok('…and is its owner', (await one(`select role from event_organisers where event_id = $1 and user_id = $2`, [SHOW, E.ngozi]))?.role === 'owner');
  const showTiers = await tiersOf(SHOW);
  const REG = showTiers[0].id;
  const FREE = showTiers[1].id;
  ok('…with its ticket tiers, in order', showTiers.length === 2 && showTiers[0].name === 'Regular' && Number(showTiers[0].max_per_order) === 2 && showTiers[1].quantity === null);
  ok('a draft is hidden from students and guests, tiers too',
    (await sees(E.amaka, `select id from events where id = '${SHOW}'`)) === 0 && (await sees(null, `select id from events where id = '${SHOW}'`)) === 0
    && (await sees(null, `select id from ticket_tiers where event_id = '${SHOW}'`)) === 0);
  ok('…but not from its organiser', (await sees(E.ngozi, `select id from events where id = '${SHOW}'`)) === 1);

  await as(E.ngozi, () => exec(`update events set title = 'Hacked' where id = '${SHOW}'`));
  ok('nobody writes events or tiers directly, not even organisers (only through the actions)',
    (await event(SHOW)).title === 'Robotics Showcase'
    && (await as(E.ngozi, () => fails(() => exec(`insert into events (campus_id, title, category, starts_at, venue, capacity) values ('rsu', 'Sneaky', 'Social', now() + interval '1 day', 'Hall', 10)`))))
    && (await as(E.ngozi, () => fails(() => exec(`insert into ticket_tiers (event_id, name, price_kobo) values ('${SHOW}', 'Sneaky', 0)`)))));
  ok('another member of staff cannot change it, add tiers, see its sales or cancel it', await as(U.lecturer, async () =>
    (await fails(() => exec(`select update_event('${SHOW}', '{"title":"Mine now"}')`), 'not_your_event'))
    && (await fails(() => one(`select save_ticket_tier('${SHOW}', '{"name":"Extra","price_kobo":0}')`), 'not_your_event'))
    && (await fails(() => one(`select event_sales('${SHOW}')`), 'not_your_event'))
    && (await fails(() => one(`select cancel_event('${SHOW}', 'Because')`), 'not_your_event'))));
  ok('an event needs a real title, a start still to come, sensible prices and sale windows, and a tier', await as(E.ngozi, async () =>
    (await fails(() => one(`select create_event($1::jsonb)`, [eventJson({ title: 'Hi' })]), 'bad_title'))
    && (await fails(() => one(`select create_event($1::jsonb)`, [eventJson({ starts_at: at(-60) })]), 'starts_in_the_past'))
    && (await fails(() => one(`select create_event($1::jsonb)`, [eventJson({ tiers: [{ name: 'Cheap', price_kobo: 5000 }] })]), 'bad_price'))
    && (await fails(() => one(`select create_event($1::jsonb)`, [eventJson({ tiers: [{ name: 'Early', price_kobo: 0, sales_start: at(60), sales_end: at(30) }] })]), 'bad_sale_window'))
    && (await fails(() => one(`select create_event($1::jsonb)`, [eventJson({ tiers: [] })]), 'tiers_required'))));

  const UNION = await create(E.sade, { host: 'sug-ug', title: 'Freshers Night', category: 'Social' });
  ok('a union officer creates an event for their union; any officer of that union runs it, the other union cannot',
    (await event(UNION)).host_kind === 'sug-ug'
    && (await as(U.sugug, () => works(() => exec(`select update_event('${UNION}', '{"venue":"Sports Complex"}')`))))
    && (await as(U.sugpg, () => fails(() => exec(`select update_event('${UNION}', '{"venue":"Elsewhere"}')`), 'not_your_event'))));
  const CLUB = await create(E.chidi, { host: 'community', community_id: ROBOTICS, title: 'Robot Wars', capacity: 20, tiers: [{ name: 'Entry', price_kobo: 0 }] });
  ok('a club admin creates an event for their club', (await event(CLUB)).community_id === ROBOTICS && (await event(CLUB)).host_kind === 'community');

  // ── Publishing ──
  console.log('\nEvents · publishing and review');
  ok('publishing puts a draft on sale, for everyone to see',
    (await as(E.ngozi, () => one(`select publish_event('${SHOW}') as s`))).s === 'published'
    && (await sees(null, `select id from events where id = '${SHOW}'`)) === 1 && (await sees(null, `select id from ticket_tiers where event_id = '${SHOW}'`)) === 2);
  await as(E.sade, () => exec(`select publish_event('${UNION}')`));
  await exec(`update campuses set events_need_review = true where id = 'rsu'`);
  ok('where the campus asks for it, a new event waits for the campus team',
    (await as(E.chidi, () => one(`select publish_event('${CLUB}') as s`))).s === 'review'
    && (await sees(E.amaka, `select id from events where id = '${CLUB}'`)) === 0 && (await sees(E.opsy, `select id from events where id = '${CLUB}'`)) === 1);
  ok('only the campus team reviews, and sending one back needs a reason',
    (await as(E.chidi, () => fails(() => exec(`select review_event('${CLUB}', true)`), 'team_only')))
    && (await as(E.opsy, () => fails(() => exec(`select review_event('${CLUB}', false)`), 'reason_required'))));
  await as(E.opsy, () => exec(`select review_event('${CLUB}', false, 'Add the room number to the venue')`));
  ok('…sent back to its draft with the note, and the organiser hears why',
    (await event(CLUB)).status === 'draft' && (await event(CLUB)).review_note === 'Add the room number to the venue'
    && (await latest(E.chidi, 'Robot Wars needs a change'))?.body === 'Add the room number to the venue');
  await as(E.chidi, () => exec(`select publish_event('${CLUB}')`));
  await as(E.opsy, () => exec(`select review_event('${CLUB}', true)`));
  ok('…then approved: on sale, and the organiser hears', (await event(CLUB)).status === 'published' && !!(await latest(E.chidi, 'Robot Wars is on sale')));
  const TEAM = await create(E.opsy, { host: 'campus', title: 'Campus Clean-up', category: 'Social', tiers: [{ name: 'Volunteer', price_kobo: 0 }] });
  ok('the campus team’s own events skip the queue', (await as(E.opsy, () => one(`select publish_event('${TEAM}') as s`))).s === 'published');
  await exec(`update campuses set events_need_review = false where id = 'rsu'`);

  // ── The organising team ──
  console.log('\nEvents · the organising team');
  await as(E.ngozi, () => exec(`select add_event_organiser('${SHOW}', '${E.tobi}', 'door')`));
  ok('an organiser adds door staff, who get the door list but cannot run the event', await as(E.tobi, async () =>
    (await works(() => one(`select door_kit('${SHOW}')`)))
    && (await fails(() => exec(`select update_event('${SHOW}', '{"venue":"Somewhere"}')`), 'not_your_event'))
    && (await fails(() => one(`select event_sales('${SHOW}')`), 'not_your_event'))));
  ok('nobody from another campus joins the team, and the owner stays the owner', await as(E.ngozi, async () =>
    (await fails(() => exec(`select add_event_organiser('${SHOW}', '${E.ijeoma}', 'door')`), 'not_on_this_campus'))
    && (await fails(() => exec(`select remove_event_organiser('${SHOW}', '${E.ngozi}')`), 'owner_stays_owner'))
    && (await fails(() => exec(`select add_event_organiser('${SHOW}', '${E.ngozi}', 'door')`), 'owner_stays_owner'))));
  ok('the team sees itself; other students don’t', (await sees(E.tobi, `select * from event_organisers where event_id = '${SHOW}'`)) === 2
    && (await sees(E.amaka, `select * from event_organisers where event_id = '${SHOW}'`)) === 0);

  // ── Booking ──
  console.log('\nEvents · booking, sale windows and capacity');
  const DRAFT = await create(E.ngozi, { title: 'Draft Talk' });
  const draftTier = (await tiersOf(DRAFT))[0].id;
  const clubTier = (await tiersOf(CLUB))[0].id;
  ok('a draft cannot be booked', await as(E.amaka, () => fails(() => one(`select reserve_tickets('${draftTier}', 1)`), 'event_not_found')));
  ok('a runner who is not a student or staff cannot book', await as(E.rex, () => fails(() => one(`select reserve_tickets('${FREE}', 1)`), 'verified_students_and_staff_only')));
  ok('one booking is capped at the tier’s limit', await as(E.amaka, () => fails(() => one(`select reserve_tickets('${REG}', 3)`), 'bad_quantity')));
  const LATER = (await as(E.ngozi, () => one(`select save_ticket_tier('${SHOW}', $1::jsonb) as id`, [JSON.stringify({ name: 'Late entry', price_kobo: 0, sales_start: at(60) })]))).id;
  const EARLY = (await as(E.ngozi, () => one(`select save_ticket_tier('${SHOW}', $1::jsonb) as id`, [JSON.stringify({ name: 'Early bird', price_kobo: 0, sales_end: at(-1) })]))).id;
  ok('a tier sells only inside its sale window', await as(E.amaka, async () =>
    (await fails(() => one(`select reserve_tickets('${LATER}', 1)`), 'sales_not_started')) && (await fails(() => one(`select reserve_tickets('${EARLY}', 1)`), 'sales_ended'))));
  await as(E.ngozi, () => exec(`select remove_ticket_tier('${LATER}'); select remove_ticket_tier('${EARLY}');`));

  const a1 = await book(E.amaka, REG, 2);
  const t1 = await ticket(a1);
  ok('a paid booking holds its seats for the campus’s hold time (20 minutes unless the campus changes it)',
    t1.status === 'pending_payment' && Math.abs(minsFromNow(t1.hold_until) - 20) < 0.5 && Number(t1.unit_price_kobo) === 100000 && Number(t1.total_kobo) === 210000);
  ok('…with a code the door can type when a QR won’t scan', /^RSU-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(t1.code), t1.code);
  const f1 = await book(E.femi, REG, 2);
  ok('held seats count: the tier’s last seats go once', await as(E.zara, () => fails(() => one(`select reserve_tickets('${REG}', 1)`), 'sold_out')));
  const z1 = await book(E.zara, FREE, 2);
  ok('the event’s capacity covers every tier together', (await ticket(z1)).status === 'valid' && (await as(E.chidi, () => fails(() => one(`select reserve_tickets('${FREE}', 1)`), 'sold_out'))));
  ok('a booking locks the event before counting seats, so the last seat can’t go twice',
    /from events where events\.id = tier\.event_id for update/i.test((await one(`select pg_get_functiondef('public.reserve_tickets(uuid, int)'::regprocedure) as d`)).d));
  ok('an organiser can’t cut a tier or the event below what’s booked, or remove a tier with tickets', await as(E.ngozi, async () =>
    (await fails(() => one(`select save_ticket_tier('${SHOW}', $1::jsonb)`, [JSON.stringify({ id: REG, name: 'Regular', price_kobo: 100000, quantity: 3 })]), 'below_sold'))
    && (await fails(() => exec(`select update_event('${SHOW}', '{"capacity":5}')`), 'below_sold'))
    && (await fails(() => exec(`select remove_ticket_tier('${REG}')`), 'tier_has_tickets'))));
  ok('…nor leave an event on sale with no tiers', await as(E.chidi, () => fails(() => exec(`select remove_ticket_tier('${clubTier}')`), 'last_tier')));
  await as(E.ngozi, () => exec(`select update_event('${SHOW}', '{"venue":"Great Hall"}')`));
  ok('a new venue reaches everyone holding a ticket', (await latest(E.zara, 'Robotics Showcase has moved'))?.body.endsWith('at Great Hall'));

  // ── Unpaid holds ──
  console.log('\nEvents · unpaid holds');
  await exec(`update tickets set hold_until = now() + interval '1 minute' where id = '${a1}'`);
  await exec('begin');
  let lockSeen = false;
  try {
    await one(`select create_payment('ticket', '${a1}', 'EVT-LOCK')`);
    lockSeen = Number((await one(`select count(*) c from pg_locks where relation = 'public.events'::regclass and mode = 'RowShareLock' and granted`)).c) > 0;
  } finally {
    await exec('rollback');
  }
  const a1Start = await start(E.amaka, 'ticket', a1, 'EVT-A1');
  ok('starting a payment locks the event and keeps the seats another hold window', lockSeen && Math.abs(minsFromNow((await ticket(a1)).hold_until) - 20) < 0.5);
  await exec(`update tickets set bought_at = now() - interval '50 minutes', hold_until = now() + interval '1 minute' where id = '${a1}'`);
  const a1Again = await start(E.amaka, 'ticket', a1, 'EVT-A1B');
  ok('…but never past three hold windows from booking', Math.abs(minsFromNow((await ticket(a1)).hold_until) - 10) < 0.5 && Number(a1Again.amount_kobo) === Number(a1Start.amount_kobo));

  const f1Start = await start(E.femi, 'ticket', f1, 'EVT-F1');
  await exec(`update tickets set hold_until = now() - interval '1 second' where id = '${f1}'`);
  const counts = await as(null, () => rows(`select * from catalogue_event_counts('rsu') where tier_id = '${REG}'`));
  ok('a lapsed hold frees its seats at once', Number(counts[0]?.held) === 2);
  const c1 = await book(E.chidi, REG, 2);
  ok('…so someone else can book them', (await ticket(c1)).status === 'pending_payment');
  ok('…and a late payment for the lapsed booking is refunded, its seats having gone',
    (await charge('EVT-F1', Number(f1Start.amount_kobo))) === 'not_payable' && (await refundFor('EVT-F1'))?.reason === 'not_payable');
  ok('…as is starting one again', await fails(() => start(E.femi, 'ticket', f1, 'EVT-F1B'), 'sold_out'));
  const c1Start = await start(E.chidi, 'ticket', c1, 'EVT-C1');
  await exec(`update tickets set hold_until = now() - interval '1 second' where id = '${c1}'`);
  ok('the server tidies lapsed holds (the cron job), and phones can’t',
    (await as(E.amaka, () => fails(() => one(`select expire_ticket_holds()`))))
    && Number((await svc(() => one(`select expire_ticket_holds() as n`))).n) >= 2 && (await ticket(c1)).status === 'expired');
  ok('a late payment still gets its seats when nobody took them',
    (await charge('EVT-C1', Number(c1Start.amount_kobo))) === 'recorded' && (await ticket(c1)).status === 'valid');
  ok('paying inside the hold makes the ticket valid', (await charge('EVT-A1B', Number(a1Again.amount_kobo))) === 'recorded' && (await ticket(a1)).status === 'valid');

  await exec(`update campuses set ticket_hold_minutes = 45 where id = 'rsu'`);
  const unionTiers = await tiersOf(UNION);
  const fu = await book(E.femi, unionTiers[0].id, 1);
  ok('the hold time is the campus’s to set (45 minutes here)', Math.abs(minsFromNow((await ticket(fu)).hold_until) - 45) < 0.5);
  ok('…between 5 and 120 minutes', await fails(() => exec(`update campuses set ticket_hold_minutes = 200 where id = 'rsu'`)));
  await exec(`update campuses set ticket_hold_minutes = 20 where id = 'rsu'`);

  // ── Passes and the door ──
  console.log('\nEvents · passes and the door');
  const claims = await as(E.amaka, () => one(`select * from ticket_pass_claims('${a1}')`));
  ok('only the holder gets what goes into a pass, and only for a ticket that opens the door',
    claims.serial === 1 && claims.qty === 2 && claims.tier === 'Regular' && claims.holder === 'Amaka T.' && claims.status === 'valid'
    && (await as(E.femi, () => fails(() => one(`select * from ticket_pass_claims('${a1}')`), 'not_yours')))
    && (await as(E.femi, () => fails(() => one(`select * from ticket_pass_claims('${fu}')`), 'not_valid'))));
  ok('the event’s public key is recorded once, by the server: the same key again is fine, another is refused',
    (await svc(() => one(`select set_event_pass_key('${SHOW}', '${KEY_A}') as k`))).k === KEY_A
    && (await svc(() => works(() => one(`select set_event_pass_key('${SHOW}', '${KEY_A}')`))))
    && (await svc(() => fails(() => one(`select set_event_pass_key('${SHOW}', '${KEY_B}')`), 'pass_key_mismatch')))
    && (await as(E.ngozi, () => fails(() => one(`select set_event_pass_key('${UNION}', '${KEY_A}')`)))));
  const kit = (await as(E.tobi, () => one(`select door_kit('${SHOW}') as k`))).k;
  const kitIds = kit.tickets.map((t) => t.id);
  ok('door staff download the door list: the key, every ticket with its pass number and code, and the counts',
    kit.pass_key === KEY_A && kit.full === true && [a1, c1, z1].every((id) => kitIds.includes(id)) && !kitIds.includes(f1)
    && kit.tickets.find((t) => t.id === a1).code === t1.code && kit.tickets.find((t) => t.id === a1).serial === 1 && kit.counts.expected === 6);
  ok('…students and other staff can’t', (await as(E.amaka, () => fails(() => one(`select door_kit('${SHOW}')`), 'door_only')))
    && (await as(U.lecturer, () => fails(() => one(`select door_kit('${SHOW}')`), 'door_only'))));
  ok('door staff read the event’s tickets; a student reads only their own',
    (await sees(E.tobi, `select id from tickets where event_id = '${SHOW}'`)) === 4 && (await sees(E.amaka, `select id from tickets where event_id = '${SHOW}'`)) === 1);

  const S1 = scanId();
  const r1 = await door(E.tobi, SHOW, a1, 1, { scan: S1 });
  ok('a good pass is let in, and the ticket is used', r1.outcome === 'admitted' && r1.qty === 2 && r1.holder === 'Amaka T.' && r1.tier === 'Regular' && (await ticket(a1)).status === 'used');
  const r1again = await door(E.tobi, SHOW, a1, 1, { scan: S1 });
  ok('the same scan sent again gets the same answer and counts once', r1again.outcome === 'admitted'
    && Number((await one(`select count(*) c from ticket_checkins where scan_id = $1`, [S1])).c) === 1
    && Number((await one(`select count(*) c from ticket_checkins where ticket_id = $1 and outcome = 'admitted'`, [a1])).c) === 1);
  const r2 = await door(E.tobi, SHOW, a1, 1, { device: 'door-2', at: at(24 * 60) });
  ok('a second scan of a ticket already in is flagged, with when and where it first came in', r2.outcome === 'duplicate' && r2.first_device === 'door-1' && !!r2.first_scanned_at);
  ok('…and a door phone’s clock can’t date a scan in the future', minsFromNow(r2.scanned_at) <= 0.1);

  const early = at(-10);
  const S2 = scanId();
  const S3 = scanId();
  const S4 = scanId();
  const queue = JSON.stringify([
    { scan_id: S2, ticket_id: z1, serial: 1, scanned_at: early, device: 'door-3', method: 'qr' },
    { scan_id: S3, ticket_id: c1, serial: 9, scanned_at: early, device: 'door-3', method: 'qr' },
    { scan_id: S4, ticket_id: 'not-a-ticket', serial: 1, scanned_at: early, device: 'door-3', method: 'code' },
  ]);
  const synced = (await as(E.tobi, () => one(`select check_in_tickets('${SHOW}', $1::jsonb) as r`, [queue]))).r;
  ok('an offline door’s scans sync later in one go, each with its answer, in the order sent',
    synced.map((s) => s.outcome).join() === 'admitted,stale_pass,unknown' && synced.every((s) => s.offline === true));
  ok('…a scan made offline keeps the time it was made', Math.abs(minsFromNow((await ticket(z1)).checked_in_at) + 10) < 0.2);
  const resynced = (await as(E.tobi, () => one(`select check_in_tickets('${SHOW}', $1::jsonb) as r`, [queue]))).r;
  ok('…and syncing the same queue twice changes nothing', resynced.map((s) => s.outcome).join() === 'admitted,stale_pass,unknown'
    && Number((await one(`select count(*) c from ticket_checkins where scan_id = any($1::uuid[])`, [[S2, S3, S4]])).c) === 3);

  const since = (await one(`select clock_timestamp()::text as t`)).t;
  await door(E.tobi, SHOW, c1, 1);
  const late = JSON.stringify([{ scan_id: scanId(), ticket_id: c1, serial: 1, scanned_at: at(-30), device: 'door-4' }]);
  const lateResult = (await as(E.tobi, () => one(`select check_in_tickets('${SHOW}', $1::jsonb) as r`, [late]))).r;
  ok('an offline scan from before an online one arrives flagged, and the earlier time becomes the check-in',
    lateResult[0].outcome === 'duplicate' && Math.abs(minsFromNow((await ticket(c1)).checked_in_at) + 30) < 0.2);
  const delta = (await as(E.tobi, () => one(`select door_kit('${SHOW}', $1) as k`, [since]))).k;
  ok('door phones fetch only what changed since their last sync', delta.full === false && delta.tickets.map((t) => t.id).join() === c1);
  ok('…a ticket from another event is refused without saying whose it is', await (async () => {
    const r = await door(E.sade, UNION, a1, 1);
    return r.outcome === 'wrong_event' && r.holder === null && r.ticket_id === null;
  })());
  ok('…an unpaid booking isn’t let in, nor a lapsed one', (await door(E.sade, UNION, fu, 1)).outcome === 'not_paid' && (await door(E.tobi, SHOW, f1, 1)).outcome === 'cancelled');
  ok('…and a scan id can’t be reused for another event', await as(E.sade, () => fails(() => one(`select check_in_ticket('${UNION}', '${fu}', 1, '${S1}')`), 'scan_id_reused')));
  ok('door staff see their event’s scans; students don’t', (await sees(E.tobi, `select * from ticket_checkins where event_id = '${SHOW}'`)) >= 6
    && (await sees(E.amaka, `select * from ticket_checkins`)) === 0);

  // ── Sales ──
  console.log('\nEvents · sales');
  const mine = (await as(E.ngozi, () => one(`select organiser_events() as e`))).e;
  const mineShow = mine.find((e) => e.id === SHOW);
  ok('organisers see their events with sales at a glance', mineShow?.sold === 6 && mineShow.checked_in === 6 && mineShow.gross_kobo === 400000 && mineShow.can_manage === true
    && mine.some((e) => e.id === DRAFT) && !mine.some((e) => e.id === UNION));
  const sales = (await as(E.ngozi, () => one(`select event_sales('${SHOW}') as s`))).s;
  const regSales = sales.tiers.find((t) => t.id === REG);
  ok('…and each event’s sales tier by tier, with check-ins and flagged scans',
    regSales.sold === 4 && regSales.gross_kobo === 400000 && regSales.checked_in === 4 && sales.tiers.find((t) => t.id === FREE).sold === 2
    && sales.scans.duplicates >= 2 && sales.scans.stale === 1 && Number(sales.commission_rate) === 0.06);
  const tobiEvents = (await as(E.tobi, () => one(`select organiser_events() as e`))).e;
  ok('door staff see the events they work, without the money', tobiEvents.length === 1 && tobiEvents[0].id === SHOW && tobiEvents[0].gross_kobo === null && tobiEvents[0].can_manage === false);
  ok('a student who runs nothing sees no events here', (await as(E.amaka, () => one(`select organiser_events() as e`))).e.length === 0);

  // ── Passing a ticket on ──
  console.log('\nEvents · passing a ticket on');
  const freeUnion = unionTiers[1].id;
  const u1 = await book(E.amaka, freeUnion, 1);
  const u2 = await book(E.chidi, freeUnion, 1);
  const before = await ticket(u1);
  await as(E.amaka, () => exec(`select transfer_ticket('${u1}', '${E.zara}')`));
  const moved = await ticket(u1);
  ok('a ticket passed to a friend is theirs, with a new code and the next pass number',
    moved.holder_id === E.zara && moved.transferred_from === E.amaka && moved.code !== before.code && moved.pass_serial === 2);
  ok('…the old holder no longer sees it, but both see the transfer',
    (await sees(E.amaka, `select id from tickets where id = '${u1}'`)) === 0
    && (await sees(E.amaka, `select * from ticket_transfers where ticket_id = '${u1}'`)) === 1 && (await sees(E.zara, `select * from ticket_transfers where ticket_id = '${u1}'`)) === 1
    && (await sees(E.femi, `select * from ticket_transfers where ticket_id = '${u1}'`)) === 0);
  ok('…and both are told', (await latest(E.zara, 'Amaka sent you a ticket'))?.ticket_id === u1 && !!(await latest(E.amaka, 'You sent your ticket to Zara')));
  ok('tickets go only to verified students and staff on the same campus, never to yourself', await as(E.zara, async () =>
    (await fails(() => exec(`select transfer_ticket('${u1}', '${E.rex}')`), 'verified_students_and_staff_only'))
    && (await fails(() => exec(`select transfer_ticket('${u1}', '${E.ijeoma}')`), 'cannot_transfer'))
    && (await fails(() => exec(`select transfer_ticket('${u1}', '${E.zara}')`), 'cannot_transfer_to_yourself'))));
  ok('nobody passes on a ticket that isn’t theirs, or one not paid for',
    (await as(E.amaka, () => fails(() => exec(`select transfer_ticket('${u1}', '${E.femi}')`), 'cannot_transfer')))
    && (await as(E.femi, () => fails(() => exec(`select transfer_ticket('${fu}', '${E.zara}')`), 'cannot_transfer'))));

  const token = (await as(E.chidi, () => one(`select offer_ticket('${u2}') as t`))).t;
  ok('a claim link carries a token kept only as its hash',
    /^[A-Za-z0-9_-]{24}$/.test(token) && Number((await one(`select count(*) c from ticket_offers where token_hash = encode(digest($1, 'sha256'), 'hex')`, [token])).c) === 1
    && Number((await one(`select count(*) c from ticket_offers where token_hash = $1`, [token])).c) === 0);
  ok('…and nobody reads offers directly', await as(E.chidi, () => fails(() => rows(`select * from ticket_offers`))));
  const peek = (await as(E.femi, () => one(`select ticket_offer($1) as o`, [token]))).o;
  ok('whoever opens the link sees what it’s for before claiming it', peek.state === 'open' && peek.from === 'Chidi' && peek.qty === 1 && peek.title === 'Freshers Night' && peek.ticket_id === null);
  const claimed = (await as(E.femi, () => one(`select claim_ticket($1) as id`, [token]))).id;
  ok('…claiming it makes the ticket theirs, with a fresh pass', claimed === u2 && (await ticket(u2)).holder_id === E.femi && (await ticket(u2)).pass_serial === 2
    && !!(await latest(E.femi, 'Chidi sent you a ticket')) && !!(await latest(E.chidi, 'You sent your ticket to Femi')));
  ok('a link works once', (await as(E.zara, () => fails(() => one(`select claim_ticket($1)`, [token]), 'offer_used')))
    && (await as(E.femi, () => one(`select ticket_offer($1) as o`, [token]))).o.claimed_by_me === true);
  const old = (await as(E.femi, () => one(`select offer_ticket('${u2}') as t`))).t;
  const fresh = (await as(E.femi, () => one(`select offer_ticket('${u2}') as t`))).t;
  ok('a new link replaces the old one', (await as(E.zara, () => fails(() => one(`select claim_ticket($1)`, [old]), 'offer_cancelled')))
    && (await as(E.zara, () => one(`select ticket_offer($1) as o`, [fresh]))).o.state === 'open');
  await as(E.femi, () => exec(`select cancel_ticket_offer('${u2}')`));
  ok('…and the holder can take a link back', await as(E.zara, () => fails(() => one(`select claim_ticket($1)`, [fresh]), 'offer_cancelled')));
  ok('a made-up link finds nothing', await as(E.zara, () => fails(() => one(`select claim_ticket('nonsense')`), 'offer_not_found')));
  await exec(`update events set starts_at = now() - interval '10 minutes' where id = '${UNION}'`);
  ok('transfers and links close once the event starts', (await as(E.zara, () => fails(() => exec(`select transfer_ticket('${u1}', '${E.amaka}')`), 'transfers_closed')))
    && (await as(E.femi, () => fails(() => one(`select offer_ticket('${u2}')`), 'transfers_closed'))));
  ok('at the door the old pass stops working and the new one opens it',
    (await door(E.sade, UNION, u1, 1)).outcome === 'stale_pass' && (await door(E.sade, UNION, u1, 2)).outcome === 'admitted');

  // ── Cancelling ──
  console.log('\nEvents · cancelling');
  const CANC = await create(E.ngozi, { title: 'Robotics Workshop', capacity: 10, tiers: [{ name: 'Seat', price_kobo: 150000 }, { name: 'Standing', price_kobo: 0 }] });
  await as(E.ngozi, () => exec(`select publish_event('${CANC}')`));
  const [SEAT, STAND] = (await tiersOf(CANC)).map((t) => t.id);
  const ca = await book(E.amaka, SEAT, 1);
  await pay(E.amaka, ca, 'EVT-CA');
  const cf = await book(E.femi, SEAT, 1);
  await pay(E.femi, cf, 'EVT-CF');
  await as(E.femi, () => exec(`select transfer_ticket('${cf}', '${E.zara}')`));
  const cc = await book(E.chidi, STAND, 1);
  const cd = await book(E.dayo, SEAT, 1);
  const cdStart = await start(E.dayo, 'ticket', cd, 'EVT-CD');
  const caOffer = (await as(E.amaka, () => one(`select offer_ticket('${ca}') as t`))).t;
  await exec(`insert into event_interest (event_id, user_id) values ('${CANC}', '${E.kelechi}')`);
  ok('cancelling needs a reason, and only the event’s organisers can',
    (await as(E.ngozi, () => fails(() => one(`select cancel_event('${CANC}', '')`), 'reason_required')))
    && (await as(E.amaka, () => fails(() => one(`select cancel_event('${CANC}', 'No reason')`), 'not_your_event'))));
  const res = (await as(E.ngozi, () => one(`select cancel_event('${CANC}', 'The lab is being repaired') as r`))).r;
  ok('cancelling refunds every paid ticket and voids the rest', res.refunded === 2 && res.cancelled === 2 && res.refund_kobo === 2 * (150000 + 5000)
    && (await ticket(ca)).status === 'refunded' && (await ticket(cf)).status === 'refunded' && (await ticket(cc)).status === 'cancelled' && (await ticket(cd)).status === 'cancelled');
  ok('…each paid ticket’s refund joins the Paystack queue, to whoever paid',
    (await refundFor('EVT-CA'))?.reason === 'event_cancelled' && (await refundFor('EVT-CF'))?.reason === 'event_cancelled' && (await refundFor('EVT-CF')).buyer_id === E.femi
    && Number((await refundFor('EVT-CF')).amount_kobo) === 155000);
  ok('…the event stays visible as cancelled, and nothing more can be booked or claimed',
    (await as(null, () => one(`select status from events where id = '${CANC}'`)))?.status === 'cancelled'
    && (await as(E.femi, () => fails(() => one(`select reserve_tickets('${STAND}', 1)`), 'event_cancelled')))
    && (await as(E.femi, () => fails(() => one(`select claim_ticket($1)`, [caOffer]), 'offer_cancelled'))));
  ok('…holders hear it was cancelled; whoever paid for a gift hears their refund is coming',
    (await latest(E.amaka, 'Robotics Workshop was cancelled'))?.body === 'Every naira is on its way back to you.'
    && (await latest(E.zara, 'Robotics Workshop was cancelled'))?.body === 'Whoever paid for it gets every naira back.'
    && !!(await latest(E.femi, 'Refund on its way for Robotics Workshop'))
    && (await latest(E.chidi, 'Robotics Workshop was cancelled'))?.body === 'The lab is being repaired');
  ok('…and so do people who only marked it interesting', !!(await latest(E.kelechi, 'Robotics Workshop was cancelled')));
  ok('a payment that lands after the cancellation is refunded', (await charge('EVT-CD', Number(cdStart.amount_kobo))) === 'not_payable' && (await refundFor('EVT-CD'))?.reason === 'not_payable');
  ok('cancelling twice is refused', await as(E.ngozi, () => fails(() => one(`select cancel_event('${CANC}', 'Again')`), 'already_cancelled')));
  ok('the door turns away a refunded or voided ticket', (await door(E.ngozi, CANC, ca, 1)).outcome === 'refunded' && (await door(E.ngozi, CANC, cc, 1)).outcome === 'cancelled');
  await exec(`update events set starts_at = now() - interval '5 hours', duration_min = 60 where id = '${UNION}'`);
  ok('once an event is over its organisers can’t cancel it; the campus team still can',
    (await as(E.sade, () => fails(() => one(`select cancel_event('${UNION}', 'Rain')`), 'event_over')))
    && (await as(E.opsy, () => works(() => one(`select cancel_event('${UNION}', 'Refunds after a power cut')`)))));

  // ── Dues ──
  console.log('\nDues · paying through Paystack');
  ok('only members pay a community’s dues', await as(E.amaka, () => fails(() => one(`select dues_checkout('${DUES}')`), 'members_only')));
  const chargeId = (await as(E.dayo, () => one(`select dues_checkout('${DUES}') as id`))).id;
  ok('a member gets one charge for the dues, the same one when they try again', (await as(E.dayo, () => one(`select dues_checkout('${DUES}') as id`))).id === chargeId);
  ok('nobody else can pay with it', await fails(() => start(E.amaka, 'dues', chargeId, 'EVT-D0'), 'not_yours'));
  const d1 = await start(E.dayo, 'dues', chargeId, 'EVT-D1');
  ok('the amount is the dues added up, with no service fee', Number(d1.amount_kobo) === 300000);
  const d2 = await start(E.dayo, 'dues', chargeId, 'EVT-D2'); // closed the Paystack window and tried again
  const paidOk = (await charge('EVT-D1', 300000)) === 'recorded';
  const receipt = await one(`select * from dues_payments where dues_id = $1 and user_id = $2`, [DUES, E.dayo]);
  ok('a confirmed payment makes the receipt', paidOk && /^TEST-[A-HJ-NP-Z2-9]{6}$/.test(receipt?.receipt_no ?? '') && Number(receipt.total_kobo) === 300000
    && (await one(`select status from dues_charges where id = $1`, [chargeId])).status === 'paid');
  const duesAlert = await latest(E.dayo, 'Association dues paid');
  ok('…the member is told, without the receipt number in the alert', !!duesAlert && !`${duesAlert.title} ${duesAlert.body}`.includes(receipt.receipt_no) && duesAlert.category === 'account');
  const summary = (await as(E.dayo, () => one(`select dues_summary('${DUES}') as s`))).s;
  ok('…and the dues screen shows their receipt and how many have paid',
    summary.mine?.receipt_no === receipt.receipt_no && summary.paid === 1 && summary.members === 2 && summary.total_kobo === 300000 && summary.treasurer === 'Kelechi T.');
  ok('a second charge for the same dues is refunded', (await charge('EVT-D2', Number(d2.amount_kobo))) === 'duplicate_payment' && (await refundFor('EVT-D2'))?.reason === 'duplicate_payment');
  ok('paid dues can’t be paid again', await as(E.dayo, () => fails(() => one(`select dues_checkout('${DUES}')`), 'already_paid')));
  ok('the treasurer sees who paid; other students don’t', (await sees(E.kelechi, `select * from dues_payments where dues_id = '${DUES}'`)) === 1
    && (await sees(E.amaka, `select * from dues_payments where dues_id = '${DUES}'`)) === 0 && (await sees(E.amaka, `select * from dues_charges`)) === 0);
  ok('outsiders get no dues summary', await as(E.amaka, () => fails(() => one(`select dues_summary('${DUES}')`), 'dues_not_found')));
}
