// Delivery dispatch checks (migrations 20261207500001–2): who may take a job, badge job limits, the
// first valid accept winning, the student's choice and its window, jobs taken back and offered
// again, seals at the store and at the door, the code fallback, refunds without payouts, unpaid
// orders holding stock, and who may share or follow a runner's live location.
//
// Called from run.mjs with its helpers, after the other checks. Everything happens on a campus of
// its own ('dsp'), and the sweeps run as dispatch_tick('dsp'), so nothing else is touched.

export async function dispatchChecks({ exec, one, rows, as, fails, ok }) {
  const D = {
    bisi: '00000000-0000-0000-0000-0000000000c0', // student
    kola: '00000000-0000-0000-0000-0000000000c1', // student
    chef: '00000000-0000-0000-0000-0000000000c2', // owns both test stores
    tayo: '00000000-0000-0000-0000-0000000000c4', // Trusted runner, online
    nnamdi: '00000000-0000-0000-0000-0000000000c5', // New runner, online
    gbenga: '00000000-0000-0000-0000-0000000000c6', // Gold runner, online (two jobs at once)
    femi: '00000000-0000-0000-0000-0000000000c7', // Trusted runner, offline
    uche: '00000000-0000-0000-0000-0000000000c8', // runner not verified yet
    ope: '00000000-0000-0000-0000-0000000000c9', // the campus team (ops)
    ada: '00000000-0000-0000-0000-0000000000ca', // student who also runs (Trusted, online)
    zara: '00000000-0000-0000-0000-0000000000cb', // student
  };
  const KITCHEN = 'd5900000-0000-0000-0000-0000000000c1';
  const BOOKS = 'd5900000-0000-0000-0000-0000000000c2';
  const RICE = 'd5900000-0000-0000-0000-0000000000d1';
  const NOTEBOOK = 'd5900000-0000-0000-0000-0000000000d2';
  const PEN = 'd5900000-0000-0000-0000-0000000000d3';

  await exec(`
    insert into campuses (id, name, short_name, city, status) values ('dsp', 'Dispatch Test Campus', 'DSP', 'Port Harcourt', 'pilot');
    insert into drop_spots (id, campus_id, label, detail, kind) values ('dsp-gate', 'dsp', 'Hall gate', 'By the porter’s lodge', 'student');
  `);
  for (const [i, [name, id]] of Object.entries(D).entries()) {
    const first = name[0].toUpperCase() + name.slice(1);
    await exec(`insert into auth.users (id, phone, raw_user_meta_data) values ('${id}', '+2348099100${String(i).padStart(3, '0')}', '{"campus_id":"dsp","first_name":"${first}","last_name":"Test"}')`);
  }
  await exec(`
    insert into user_roles (user_id, campus_id, role) values
      ('${D.bisi}', 'dsp', 'student'), ('${D.kola}', 'dsp', 'student'), ('${D.zara}', 'dsp', 'student'), ('${D.ada}', 'dsp', 'student'),
      ('${D.tayo}', 'dsp', 'runner'), ('${D.nnamdi}', 'dsp', 'runner'), ('${D.gbenga}', 'dsp', 'runner'), ('${D.femi}', 'dsp', 'runner'),
      ('${D.uche}', 'dsp', 'runner'), ('${D.ada}', 'dsp', 'runner'), ('${D.ope}', 'dsp', 'ops');
    insert into runners (user_id, campus_id, tier, rating, active, verified_at) values
      ('${D.tayo}', 'dsp', 'trusted', 4.8, true, now()), ('${D.nnamdi}', 'dsp', 'new', 4.5, true, now()),
      ('${D.gbenga}', 'dsp', 'gold', 4.9, true, now()), ('${D.femi}', 'dsp', 'trusted', 4.6, false, now()),
      ('${D.uche}', 'dsp', 'trusted', 0, false, null), ('${D.ada}', 'dsp', 'trusted', 4.7, true, now());
    insert into vendors (id, campus_id, slug, name, category, delivery_fee_kobo, is_open) values
      ('${KITCHEN}', 'dsp', 'dsp-kitchen', 'Test Kitchen', 'food', 50000, true),
      ('${BOOKS}', 'dsp', 'dsp-books', 'Test Books', 'books', 30000, true);
    insert into vendor_members (vendor_id, user_id, role) values ('${KITCHEN}', '${D.chef}', 'owner'), ('${BOOKS}', '${D.chef}', 'owner');
    insert into products (id, vendor_id, name, price_kobo, stock) values
      ('${RICE}', '${KITCHEN}', 'Rice', 100000, null),
      ('${NOTEBOOK}', '${BOOKS}', 'Notebook', 50000, 3),
      ('${PEN}', '${BOOKS}', 'Pen', 20000, 1);
  `);

  // ── Helpers ──
  const rice = [{ product_id: RICE, qty: 1 }];
  const notebook = [{ product_id: NOTEBOOK, qty: 1 }];
  const place = async (buyer, vendor, items, { fulfillment = 'delivery', choice = 'auto' } = {}) =>
    (await as(buyer, () => one(`select place_order('${vendor}', '${JSON.stringify(items)}', '${fulfillment}', ${fulfillment === 'delivery' ? `'dsp-gate'` : 'null'}, 'ASAP', 'card', '${choice}') as id`))).id;
  let refs = 0;
  const startPayment = async (id) => {
    const ref = `DSP-PAY-${++refs}`;
    await exec(`select create_payment('order', '${id}', '${ref}')`);
    return ref;
  };
  const totalOf = async (id) => Number((await one(`select total_kobo from orders where id = $1`, [id])).total_kobo);
  const pay = async (id) => {
    const ref = await startPayment(id);
    await exec(`select record_payment('${ref}', ${await totalOf(id)})`);
  };
  const step = (id, status, seal) => as(D.chef, () => exec(`select vendor_update_order('${id}', '${status}'${seal ? `, '${seal}'` : ''})`));
  /** Paid and accepted by the store: runners can take it. */
  const openJob = async (buyer, vendor, items, opts) => {
    const id = await place(buyer, vendor, items, opts);
    await pay(id);
    await step(id, 'accepted');
    return id;
  };
  const sealed = async (id, seal) => {
    await step(id, 'preparing');
    await step(id, 'ready', seal);
  };
  const accept = async (runner, id) => (await as(runner, () => one(`select runner_accept('${id}') as r`))).r;
  const scan = async (runner, id, seal) => (await as(runner, () => one(`select runner_scan_seal('${id}', '${seal}') as r`))).r;
  const doorScan = async (buyer, id, seal) => (await as(buyer, () => one(`select door_scan('${id}', '${seal}') as r`))).r;
  const handover = async (runner, id, code) => (await as(runner, () => one(`select runner_handover('${id}', '${code}') as r`))).r;
  const offers = async (buyer, id) => (await as(buyer, () => one(`select order_offers('${id}') as r`))).r;
  const order = (id) => one(`select * from orders where id = $1`, [id]);
  const delivery = (id) => one(`select * from deliveries where order_id = $1`, [id]);
  const logged = async (id, event) => Number((await one(`select count(*) c from delivery_log where order_id = $1 and event = $2`, [id, event])).c);
  const tick = async () => (await one(`select dispatch_tick('dsp') as r`)).r;
  const latest = async (user, like) => (await rows(`select * from notifications where user_id = $1 and title like $2 order by created_at desc, id desc limit 1`, [user, like]))[0];
  const alerted = async (user, dedupe) => Number((await one(`select count(*) c from notifications where user_id = $1 and dedupe_key = $2`, [user, dedupe])).c) > 0;
  const ledger = async (id) =>
    Object.fromEntries((await rows(`select account, sum(amount_kobo)::bigint s from ledger_entries where order_id = $1 group by account`, [id])).map((r) => [r.account, Number(r.s)]));
  const board = (runner) => as(runner, () => rows(`select * from runner_board()`));
  const onBoard = async (runner, id) => (await board(runner)).some((j) => j.order_id === id);
  const setOnline = (runner, on) => as(runner, () => one(`select runner_set_online(${on}) as r`));
  const backdate = (table, column, id, minutes, key = 'order_id') =>
    exec(`update ${table} set ${column} = ${column} - interval '${minutes} minutes' where ${key} = '${id}'`);
  const pickupCode = async (id) => (await one(`select pickup_code from order_secrets where order_id = $1`, [id])).pickup_code;
  const topic = (id) => `delivery:${id}`;
  const shares = (user, id, channel = topic(id)) =>
    as(user, async () => {
      await exec(`select set_config('realtime.topic', '${channel}', false)`);
      try {
        await exec(`insert into realtime.messages (topic, extension, event, payload) values ('${channel}', 'broadcast', 'location', '{"lat":4.8,"lng":7.0}')`);
        return true;
      } catch {
        return false;
      } finally {
        await exec(`select set_config('realtime.topic', '', false)`);
      }
    });
  const follows = (user, id) =>
    as(user, async () => {
      await exec(`select set_config('realtime.topic', '${topic(id)}', false)`);
      try {
        return Number((await one(`select count(*) c from realtime.messages`)).c) > 0;
      } finally {
        await exec(`select set_config('realtime.topic', '', false)`);
      }
    });

  // ── Settings ──
  console.log('\nDispatch · settings');
  const settings = await one(`select * from dispatch_settings where campus_id = 'dsp'`);
  ok('a new campus gets dispatch settings', !!settings && settings.choose_seconds === 60 && settings.pickup_minutes === 20);
  const limits = settings.max_jobs;
  ok('job limits by badge: New 1, Trusted 1, Gold 2, Legend 2', limits.new === 1 && limits.trusted === 1 && limits.gold === 2 && limits.legend === 2, JSON.stringify(limits));
  ok('unpaid orders hold stock for 30 minutes by default', (await one(`select order_hold_minutes m from campuses where id = 'dsp'`)).m === 30);
  ok('the campus reads its dispatch timings', (await as(D.bisi, () => rows(`select * from dispatch_settings`))).length === 1);
  await as(D.bisi, () => exec(`update dispatch_settings set choose_seconds = 15 where campus_id = 'dsp'`)).catch(() => undefined);
  ok('a student cannot change them', (await one(`select choose_seconds from dispatch_settings where campus_id = 'dsp'`)).choose_seconds === 60);
  await as(D.ope, () => exec(`update dispatch_settings set choose_seconds = 90 where campus_id = 'dsp'`));
  ok('the campus team can', (await one(`select choose_seconds from dispatch_settings where campus_id = 'dsp'`)).choose_seconds === 90);
  ok('…but not move them to another campus', await as(D.ope, () => fails(() => exec(`update dispatch_settings set campus_id = 'rsu' where campus_id = 'dsp'`))));
  await exec(`update dispatch_settings set choose_seconds = 60 where campus_id = 'dsp'`);

  // ── Online and offline ──
  console.log('\nDispatch · online and offline');
  ok('a runner who is not verified cannot go online', await fails(() => setOnline(D.uche, true), 'not_verified'));
  await setOnline(D.femi, true);
  ok('a runner goes online', (await one(`select active from runners where user_id = $1`, [D.femi])).active === true
    && !!(await one(`select online_since from runner_state where user_id = $1`, [D.femi])).online_since);
  await setOnline(D.femi, false);
  ok('…and offline', (await one(`select active from runners where user_id = $1`, [D.femi])).active === false);
  ok('a runner reads their own state', (await as(D.femi, () => rows(`select * from runner_state`))).length === 1);
  ok('students cannot see when runners are online', (await as(D.bisi, () => rows(`select * from runner_state`))).length === 0);
  await as(D.bisi, () => exec(`update runners set active = true where user_id = '${D.femi}'`)).catch(() => undefined);
  ok('a student cannot switch a runner on', (await one(`select active from runners where user_id = $1`, [D.femi])).active === false);
  ok('a student is not a runner', await fails(() => setOnline(D.bisi, true), 'not_a_runner'));
  ok('a student has no job board', (await board(D.bisi)).length === 0);

  // ── Who may take a job ──
  console.log('\nDispatch · who may take a job');
  const oA = await openJob(D.bisi, KITCHEN, rice);
  const codeA = (await order(oA)).code;
  ok('the store accepting a delivery opens it to runners', !!(await delivery(oA))?.opened_at);
  const jobA = (await board(D.tayo)).find((j) => j.order_id === oA);
  ok('a Trusted runner sees the food job, with what they earn (85% of ₦500)', Number(jobA?.pay_kobo) === 42500 && jobA?.vendor_name === 'Test Kitchen' && jobA?.drop_label === 'Hall gate');
  ok('the job board never names the buyer', !!jobA && !Object.keys(jobA).some((k) => /buyer|student|phone/.test(k)));
  ok('a New runner doesn’t see food jobs', !(await onBoard(D.nnamdi, oA)));
  ok('a New runner cannot take a food order', await fails(() => accept(D.nnamdi, oA), 'trusted_runners_only'));
  ok('an offline runner cannot take a job', await fails(() => accept(D.femi, oA), 'not_an_active_runner'));
  ok('a runner who is not verified cannot take a job', await fails(() => accept(D.uche, oA), 'not_an_active_runner'));
  const oOwn = await openJob(D.ada, KITCHEN, rice);
  ok('a runner cannot deliver their own order', await fails(() => accept(D.ada, oOwn), 'cannot_deliver_own_order'));
  ok('a pickup order is no job', await (async () => {
    const pickup = await openJob(D.kola, KITCHEN, rice, { fulfillment: 'pickup' });
    return (await fails(() => accept(D.tayo, pickup), 'not_available')) && !(await delivery(pickup));
  })());
  ok('the first valid accept wins', (await accept(D.tayo, oA)) === 'assigned');
  ok('…a second runner gets already_taken', await fails(() => accept(D.gbenga, oA), 'already_taken'));
  ok('…and the order has one runner', (await order(oA)).runner_id === D.tayo && (await logged(oA, 'assigned')) === 1);
  ok('even straight in the database, an assigned job can’t be assigned again', await fails(() => exec(`select dispatch_assign('${oA}', '${D.gbenga}', 'assigned')`), 'already_taken'));
  ok('a runner cannot assign themselves directly', await as(D.gbenga, () => fails(() => exec(`update orders set runner_id = '${D.gbenga}' where id = '${oA}'`))));
  ok('the assignment is recorded', !!(await delivery(oA)).assigned_at);
  ok('a taken job leaves the board', !(await onBoard(D.gbenga, oA)));

  // ── Job limits ──
  console.log('\nDispatch · job limits');
  const oB = await openJob(D.bisi, KITCHEN, rice);
  ok('a Trusted runner carries one delivery at a time', await fails(() => accept(D.tayo, oB), 'job_limit_reached'));
  ok('a Gold runner takes a first…', (await accept(D.gbenga, oB)) === 'assigned');
  const oC = await openJob(D.kola, KITCHEN, rice);
  ok('…and a second delivery', (await accept(D.gbenga, oC)) === 'assigned');
  const oD = await openJob(D.bisi, BOOKS, notebook);
  ok('…but not a third', await fails(() => accept(D.gbenga, oD), 'job_limit_reached'));
  ok('a New runner may carry goods (not food)', (await accept(D.nnamdi, oD)) === 'assigned');
  ok('a runner with a bag cannot go offline', await fails(() => setOnline(D.tayo, false), 'finish_your_deliveries_first'));

  // ── Seals at the store ──
  console.log('\nDispatch · seals at the store');
  await sealed(oA, 'DSP-A-1');
  ok('the store sealing the bag is recorded', !!(await delivery(oA)).ready_at);
  const myJobA = (await as(D.tayo, () => rows(`select * from runner_jobs()`))).find((j) => j.order_id === oA);
  ok('the runner sees their job: the store’s seal, the buyer’s first name, a collect-by time', myJobA?.seal_no === 'DSP-A-1' && myJobA?.buyer_name === 'Bisi T.' && !!myJobA?.collect_by);
  ok('another runner cannot scan someone else’s bag', await fails(() => scan(D.gbenga, oA, 'DSP-A-1'), 'not_your_delivery'));
  ok('a different seal at the store is a mismatch', (await scan(D.tayo, oA, 'DSP-A-9')) === 'seal_mismatch');
  ok('…the bag stays at the store', (await order(oA)).status === 'ready');
  ok('…the mismatch is logged for the team', (await logged(oA, 'pickup_seal_mismatch')) === 1);
  const checkBag = await latest(D.chef, `Check the bag for ${codeA}`);
  ok('…and the store is told to check the bag, without the seal number', !!checkBag && !`${checkBag.title} ${checkBag.body}`.includes('DSP-A'));
  await as(D.chef, () => exec(`select vendor_reseal('${oA}', 'DSP-A-2')`));
  ok('the store can seal it again; the runner hears about the new seal', (await order(oA)).seal_no === 'DSP-A-2' && !!(await latest(D.tayo, `${codeA} has a new seal`)));
  ok('the old seal no longer matches', (await scan(D.tayo, oA, 'DSP-A-1')) === 'seal_mismatch');
  ok('the right seal starts the trip (however it is typed)', (await scan(D.tayo, oA, ' dsp-a-2 ')) === 'picked_up' && (await order(oA)).status === 'on_the_way');
  ok('the pickup is recorded', !!(await delivery(oA)).picked_up_at);

  // ── Live location ──
  console.log('\nDispatch · live location');
  ok('the runner on the job can share their location', await shares(D.tayo, oA));
  ok('another runner cannot broadcast on that delivery', !(await shares(D.gbenga, oA)));
  ok('a runner cannot broadcast on a made-up channel', !(await shares(D.tayo, oA, 'delivery:not-an-order')));
  ok('the buyer follows the runner', await follows(D.bisi, oA));
  ok('another student cannot', !(await follows(D.kola, oA)));
  ok('the store cannot', !(await follows(D.chef, oA)));
  ok('nobody follows a delivery before it has a runner', !(await follows(D.ada, oOwn)));

  // ── The door ──
  console.log('\nDispatch · at the door');
  await as(D.tayo, () => exec(`select runner_arrived('${oA}')`));
  const here = await latest(D.bisi, 'Your runner is here');
  ok('the runner arriving tells the student, critical, without the seal number', !!(await order(oA)).arrived_at && here?.priority === 'critical' && !`${here?.title} ${here?.body}`.includes('DSP-A'));
  ok('a no-show can’t be reported before the wait is up', await fails(() => as(D.tayo, () => exec(`select runner_report_no_show('${oA}')`)), 'keep_waiting'));
  ok('only the buyer scans at the door', await fails(() => doorScan(D.kola, oA, 'DSP-A-2'), 'not_your_order'));
  ok('a different seal at the door is a mismatch', (await doorScan(D.bisi, oA, 'NOT-MINE')) === 'mismatch');
  ok('…nobody is paid for it', !(await ledger(oA)).runner && (await order(oA)).status === 'on_the_way');
  ok('…and it is logged', (await logged(oA, 'door_seal_mismatch')) === 1);
  ok('the right seal completes the delivery', (await doorScan(D.bisi, oA, 'DSP-A-2')) === 'delivered' && (await order(oA)).status === 'delivered');
  const ledA = await ledger(oA);
  ok('Campus Hub pays the runner their share on the student’s scan (₦425)', ledA.runner === 42500 && ledA.escrow === 0, JSON.stringify(ledA));
  ok('the runner hears they were paid', !!(await latest(D.tayo, `Paid for ${codeA}`)));
  ok('the delivery is closed', !!(await delivery(oA)).closed_at);
  ok('location sharing stops when the delivery ends', !(await shares(D.tayo, oA)) && !(await follows(D.bisi, oA)));
  const doneA = (await as(D.tayo, () => rows(`select * from runner_jobs()`))).find((j) => j.order_id === oA);
  ok('the runner app still shows the finished job for a while, with the pay', doneA?.status === 'delivered' && Number(doneA?.paid_kobo) === 42500);
  const history = await as(D.tayo, () => rows(`select * from runner_history(7)`));
  ok('the runner’s history lists the drop and its pay', history.length === 1 && history[0].kind === 'drop' && Number(history[0].amount_kobo) === 42500);
  ok('nobody else reads a runner’s history', (await as(D.bisi, () => rows(`select * from runner_history(7)`))).length === 0);

  // ── Two bags, the code fallback ──
  console.log('\nDispatch · two bags and the code fallback');
  await sealed(oB, 'DSP-B-1');
  await sealed(oC, 'DSP-C-1');
  await scan(D.gbenga, oB, 'DSP-B-1');
  await scan(D.gbenga, oC, 'DSP-C-1');
  const codeC = (await order(oC)).code;
  ok('a Gold runner carries both bags', (await order(oB)).status === 'on_the_way' && (await order(oC)).status === 'on_the_way');
  ok('the seal of the runner’s other bag is the wrong bag, not a broken seal', (await doorScan(D.kola, oC, 'DSP-B-1')) === 'wrong_bag' && (await logged(oC, 'wrong_bag')) === 1);
  const realC = await pickupCode(oC);
  const wrongC = realC.slice(0, 3) + String((Number(realC[3]) + 1) % 10);
  const tries = [];
  for (let i = 0; i < 5; i++) tries.push(await handover(D.gbenga, oC, wrongC));
  ok('wrong codes are counted', tries.slice(0, 4).every((t) => t === 'wrong_code') && (await logged(oC, 'wrong_code')) === 5);
  ok('after five the code stops working', tries[4] === 'locked' && (await handover(D.gbenga, oC, realC)) === 'locked' && (await order(oC)).status === 'on_the_way');
  const locked = await latest(D.kola, `Scan the seal to finish ${codeC}`);
  ok('…and the student is told to scan the seal (no code in the alert)', locked?.priority === 'critical' && !String(locked.body).includes(realC));
  ok('the seal scan still works', (await doorScan(D.kola, oC, 'DSP-C-1')) === 'delivered');
  ok('the right code completes a delivery', (await handover(D.gbenga, oB, await pickupCode(oB))) === 'delivered');
  const ledB = await ledger(oB);
  ok('…and pays the Gold runner 88% (₦440)', ledB.runner === 44000, JSON.stringify(ledB));
  ok('a runner cannot use the code on someone else’s delivery', await fails(() => handover(D.tayo, oC, realC), 'not_your_delivery'));

  // ── Giving a job back, and jobs taken back ──
  console.log('\nDispatch · jobs given back and taken back');
  await as(D.nnamdi, () => exec(`select runner_release('${oD}')`));
  ok('a runner can give a job back before collecting it', (await order(oD)).runner_id === null && (await logged(oD, 'released')) === 1);
  ok('…the student hears another runner is coming', !!(await latest(D.bisi, 'Finding you another runner')));
  ok('…the other runners hear about it at once', (await alerted(D.tayo, `order:${oD}:job:1`)) && (await alerted(D.gbenga, `order:${oD}:job:1`)));
  ok('…but not the runner who gave it back', !(await alerted(D.nnamdi, `order:${oD}:job:1`)) && !(await onBoard(D.nnamdi, oD)));
  ok('…nor runners who are offline', !(await alerted(D.femi, `order:${oD}:job:1`)));
  await setOnline(D.femi, true);
  ok('another runner takes it', (await accept(D.femi, oD)) === 'assigned');
  await sealed(oD, 'DSP-D-1');
  await tick();
  ok('a sealed bag is not taken back before the deadline', (await order(oD)).runner_id === D.femi);
  await backdate('deliveries', 'ready_at', oD, 21);
  await backdate('deliveries', 'assigned_at', oD, 21);
  const t1 = await tick();
  ok('a bag not collected within 20 minutes of sealing goes back to the others', t1.taken_back === 1 && (await order(oD)).runner_id === null);
  ok('…the runner is told', !!(await latest(D.femi, `${(await order(oD)).code} went to another runner`)));
  ok('…and can’t take it again', await fails(() => accept(D.femi, oD), 'job_reassigned'));
  ok('the next runner who accepts gets it', (await accept(D.tayo, oD)) === 'assigned' && (await scan(D.tayo, oD, 'DSP-D-1')) === 'picked_up');
  await doorScan(D.bisi, oD, 'DSP-D-1');

  // ── The student chooses ──
  console.log('\nDispatch · the student chooses');
  const oE = await openJob(D.kola, KITCHEN, rice, { choice: 'choose' });
  await as(D.kola, () => exec(`insert into favourite_runners (user_id, runner_id) values ('${D.kola}', '${D.ada}')`));
  ok('on a “let me choose” order, accepting is an offer', (await accept(D.tayo, oE)) === 'offered' && (await order(oE)).runner_id === null);
  ok('the window starts with the first offer', !!(await delivery(oE)).first_offer_at);
  await accept(D.gbenga, oE);
  await accept(D.ada, oE);
  const e1 = await offers(D.kola, oE);
  ok('the student sees the offers: their favourite first, then by badge', e1.offers.map((x) => x.runner_id).join() === [D.ada, D.gbenga, D.tayo].join(), JSON.stringify(e1.offers.map((x) => x.first_name)));
  ok('…with a time we’ll pick for them by, and the server’s clock', !!e1.choose_by && !!e1.now && e1.choose_seconds === 60);
  ok('…first names and badges only', e1.offers.every((x) => !('phone' in x)) && e1.offers[0].first_name === 'Ada' && e1.offers[0].last_name === 'T');
  ok('another student cannot see them', await fails(() => offers(D.bisi, oE), 'not_your_order'));
  await setOnline(D.tayo, false);
  ok('a runner going offline withdraws their offer', (await offers(D.kola, oE)).offers.length === 2);
  await setOnline(D.tayo, true);
  ok('the student can’t pick a runner whose offer is gone', await fails(() => as(D.kola, () => exec(`select choose_runner('${oE}', '${D.tayo}')`)), 'no_such_offer'));
  await as(D.kola, () => exec(`select choose_runner('${oE}', '${D.gbenga}')`));
  ok('the student picks a runner', (await order(oE)).runner_id === D.gbenga && (await logged(oE, 'chosen')) === 1);
  ok('runners who weren’t picked stop seeing the order', (await as(D.ada, () => rows(`select id from orders where id = '${oE}'`))).length === 0);
  await sealed(oE, 'DSP-E-1');
  await scan(D.gbenga, oE, 'DSP-E-1');
  await doorScan(D.kola, oE, 'DSP-E-1');

  const oF = await openJob(D.bisi, KITCHEN, rice, { choice: 'choose' });
  await accept(D.tayo, oF);
  await accept(D.gbenga, oF);
  await tick();
  ok('nothing is picked while the window is open', (await order(oF)).runner_id === null);
  await backdate('deliveries', 'first_offer_at', oF, 2);
  const t2 = await tick();
  ok('when the window closes, the best offer gets the job (Gold over Trusted)', t2.picked === 1 && (await order(oF)).runner_id === D.gbenga && (await logged(oF, 'auto_picked')) === 1);

  const oG = await openJob(D.kola, KITCHEN, rice, { choice: 'choose' });
  await accept(D.tayo, oG);
  await backdate('deliveries', 'first_offer_at', oG, 2);
  const g = await offers(D.kola, oG);
  ok('the student’s screen picks at once if the window has closed (no waiting for the sweep)', g.runner_id === D.tayo && g.offers.length === 0);

  const oH = await openJob(D.bisi, BOOKS, notebook, { choice: 'choose' });
  ok('“Pick for me” with no offers yet: the next runner gets it', (await as(D.bisi, () => one(`select pick_runner_for_me('${oH}') as r`))).r === 'auto' && (await order(oH)).runner_choice === 'auto');
  ok('…and the next runner who accepts is assigned', (await accept(D.nnamdi, oH)) === 'assigned');

  // ── Jobs nobody takes ──
  console.log('\nDispatch · jobs nobody takes');
  const codeOwn = (await order(oOwn)).code;
  await backdate('deliveries', 'last_offered_at', oOwn, 4);
  const t3 = await tick();
  ok('an open job is offered again after 3 minutes', t3.reoffered >= 1 && (await delivery(oOwn)).reoffers === 1);
  ok('…to runners online who can take it', (await alerted(D.femi, `order:${oOwn}:job:1`)) && (await alerted(D.gbenga, `order:${oOwn}:job:1`)));
  ok('…not to runners at their job limit', !(await alerted(D.tayo, `order:${oOwn}:job:1`)));
  ok('…not to New runners (food)', !(await alerted(D.nnamdi, `order:${oOwn}:job:1`)));
  ok('…and not to the buyer', !(await alerted(D.ada, `order:${oOwn}:job:1`)));
  await as(D.gbenga, () => exec(`select runner_decline('${oOwn}')`));
  ok('“Not for me” takes a job off a runner’s board', !(await onBoard(D.gbenga, oOwn)) && (await logged(oOwn, 'declined')) === 1);
  await backdate('deliveries', 'last_offered_at', oOwn, 4);
  await tick();
  ok('…and they hear no more about it', (await alerted(D.femi, `order:${oOwn}:job:2`)) && !(await alerted(D.gbenga, `order:${oOwn}:job:2`)));
  await backdate('deliveries', 'opened_at', oOwn, 11);
  const t4 = await tick();
  ok('no runner after 10 minutes: the store hears', t4.escalated === 1 && !!(await latest(D.chef, `No runner yet for ${codeOwn}`)));
  const team = await latest(D.ope, `No runner for ${codeOwn}`);
  ok('…and so does the campus team, in the ops portal', team?.portal === 'ops' && team.priority === 'urgent');
  ok('…once', (await tick()).escalated === 0);

  // ── Broken seals ──
  console.log('\nDispatch · broken seals');
  const oR1 = await openJob(D.bisi, KITCHEN, rice);
  await accept(D.femi, oR1);
  await sealed(oR1, 'DSP-R-1');
  await scan(D.femi, oR1, 'DSP-R-1');
  ok('a seal that doesn’t match at the door…', (await doorScan(D.bisi, oR1, 'TAMPERED-1')) === 'mismatch');
  await as(D.bisi, () => exec(`select refuse_delivery('${oR1}')`));
  const ledR = await ledger(oR1);
  ok('…ends in a full refund and no payout', (await order(oR1)).status === 'refunded' && ledR.buyer === (await totalOf(oR1)) && ledR.escrow === 0 && !ledR.runner && !ledR.vendor, JSON.stringify(ledR));
  ok('…the refund goes to the Paystack queue', Number((await one(`select count(*) c from refunds where order_id = $1 and reason = 'seal_broken'`, [oR1])).c) === 1);
  ok('one refusal doesn’t pause the runner', (await one(`select active from runners where user_id = $1`, [D.femi])).active === true);
  const oR2 = await openJob(D.kola, KITCHEN, rice);
  await accept(D.femi, oR2);
  await sealed(oR2, 'DSP-R-2');
  await scan(D.femi, oR2, 'DSP-R-2');
  await as(D.kola, () => exec(`select refuse_delivery('${oR2}')`));
  const state = await one(`select * from runner_state where user_id = $1`, [D.femi]);
  ok('a second refusal in 30 days pauses the runner', !!state.paused_at && (await one(`select active from runners where user_id = $1`, [D.femi])).active === false);
  ok('…they are told, and so is the campus team', !!(await latest(D.femi, 'Your runner account is paused')) && !!(await latest(D.ope, 'A runner was paused')));
  ok('…and can’t go back online', await fails(() => setOnline(D.femi, true), 'runner_paused'));
  ok('…or take jobs', await fails(() => accept(D.femi, oOwn), 'runner_paused'));
  ok('only the campus team lifts a pause', await fails(() => as(D.bisi, () => exec(`select ops_resume_runner('${D.femi}', true)`)), 'ops_only'));
  await as(D.ope, () => exec(`select ops_resume_runner('${D.femi}', true)`));
  const femi = await one(`select tier, incidents from runners where user_id = $1`, [D.femi]);
  ok('a confirmed incident drops the runner to New', femi.tier === 'new' && femi.incidents === 1);
  ok('…they can go online again', (await setOnline(D.femi, true)).r === true);
  ok('…but not carry food', await fails(() => accept(D.femi, oOwn), 'trusted_runners_only'));
  ok('the team reads the delivery log; runners and students don’t', (await as(D.ope, () => rows(`select * from delivery_log where order_id = '${oR1}'`))).length > 0
    && (await as(D.femi, () => rows(`select * from delivery_log`))).length === 0 && (await as(D.bisi, () => rows(`select * from delivery_log`))).length === 0);

  // ── Unpaid orders hold stock ──
  console.log('\nDispatch · unpaid orders hold stock');
  await exec(`update products set stock = 3, sold_out = false where id = '${NOTEBOOK}'`); // the deliveries above sold two
  const h1 = await place(D.zara, BOOKS, [{ product_id: NOTEBOOK, qty: 2 }], { fulfillment: 'pickup' });
  ok('an unpaid order holds its items', await as(D.kola, () => fails(() => one(`select place_order('${BOOKS}', '${JSON.stringify([{ product_id: NOTEBOOK, qty: 2 }])}', 'pickup', null, 'ASAP', 'card')`), 'not_enough_stock')));
  const h2 = await place(D.kola, BOOKS, notebook, { fulfillment: 'pickup' });
  ok('…what is left can still be bought', !!h2);
  await backdate('orders', 'created_at', h1, 31, 'id');
  const t5 = await tick();
  ok('after 30 minutes unpaid, the order expires', t5.expired >= 1 && (await order(h1)).status === 'expired');
  ok('…its history says so', Number((await one(`select count(*) c from order_events where order_id = $1 and status = 'expired'`, [h1])).c) === 1);
  ok('…it can’t be paid any more', await fails(() => startPayment(h1), 'nothing_to_pay'));
  const h3 = await place(D.kola, BOOKS, [{ product_id: NOTEBOOK, qty: 2 }], { fulfillment: 'pickup' });
  ok('…and its items are free again', !!h3);
  await backdate('orders', 'created_at', h2, 31, 'id');
  ok('a payment can’t start once the hold has run out, even before the sweep', await fails(() => startPayment(h2), 'order_expired'));
  const lateRef = await startPayment(h3);
  await backdate('orders', 'created_at', h3, 31, 'id');
  await tick();
  ok('a payment that lands after the order expired is refunded', (await one(`select charge_succeeded('${lateRef}', ${await totalOf(h3)}) as r`)).r === 'not_payable'
    && Number((await one(`select count(*) c from refunds where order_id = $1 and reason = 'not_payable'`, [h3])).c) === 1);

  const p1 = await place(D.zara, BOOKS, [{ product_id: PEN, qty: 1 }], { fulfillment: 'pickup' });
  const p1Ref = await startPayment(p1);
  await backdate('orders', 'created_at', p1, 31, 'id');
  const p2 = await place(D.kola, BOOKS, [{ product_id: PEN, qty: 1 }], { fulfillment: 'pickup' });
  await pay(p2);
  ok('a late payment the sweep hasn’t caught still goes through…', (await one(`select charge_succeeded('${p1Ref}', ${await totalOf(p1)}) as r`)).r === 'recorded');
  ok('…and stock stops at zero instead of failing it', (await one(`select stock, sold_out from products where id = $1`, [PEN])).stock === 0);

  // ── Idle runners ──
  console.log('\nDispatch · idle runners');
  await setOnline(D.ada, true);
  await exec(`update runner_state set seen_at = now() - interval '4 hours' where user_id in ('${D.ada}', '${D.tayo}')`);
  const t6 = await tick();
  ok('a runner whose app went quiet for 3 hours goes offline', t6.offline >= 1 && (await one(`select active from runners where user_id = $1`, [D.ada])).active === false);
  ok('…unless they are carrying a bag', (await one(`select active from runners where user_id = $1`, [D.tayo])).active === true);
  ok('the job board is the app’s check-in', await (async () => {
    await board(D.tayo);
    const s = await one(`select seen_at > now() - interval '1 minute' as fresh from runner_state where user_id = $1`, [D.tayo]);
    return s.fresh === true;
  })());
  ok('only the server runs the sweep', await as(D.ope, () => fails(() => one(`select dispatch_tick('dsp')`))));
  ok('nobody writes deliveries directly', await as(D.tayo, () => fails(() => exec(`update deliveries set closed_at = now() where order_id = '${oG}'`))));
}
