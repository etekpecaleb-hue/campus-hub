// Paystack gateway rules (migrations/20261205100001_payments_gateway.sql), run by run.mjs after the
// core tests: starting and confirming charges, the refund queue, payout accounts and transfers,
// and who can see what. The edge functions call these actions with the service role; the tests
// call them the same way, so the grants are checked too.

export default async function paymentsTests({ exec, one, rows, as, fails, ok, U, V, lines }) {
  /** Run `fn` as the backend (the edge functions' service role). */
  async function svc(fn) {
    await exec(`set role service_role; select set_config('request.jwt.claim.sub', '', false);`);
    try {
      return await fn();
    } finally {
      await exec(`reset role;`);
    }
  }
  const total = async (order) => Number((await one(`select total_kobo from orders where id = $1`, [order])).total_kobo);
  const status = async (order) => (await one(`select status from orders where id = $1`, [order])).status;
  const order = (fulfillment = 'pickup') =>
    as(U.ada, async () => (await one(`select place_order('${V}', '${lines}', '${fulfillment}', ${fulfillment === 'delivery' ? `'hostel-a-gate'` : 'null'}, 'ASAP', 'card') as id`)).id);
  const charge = (ref, amount) => svc(async () => (await one(`select charge_succeeded('${ref}', ${amount}, '{"source":"test"}') as o`)).o);
  const start = (user, purpose, id, ref) => svc(() => one(`select * from start_payment('${user}', '${purpose}', '${id}', '${ref}')`));
  const refundFor = (ref) => one(`select f.* from refunds f join payments p on p.id = f.payment_id where p.reference = $1`, [ref]);
  const balance = async (type, id) => Number((await one(`select available_balance('${type}', '${id}') b`)).b);

  const OPS = '00000000-0000-0000-0000-000000000020';
  await exec(`
    insert into auth.users (id, phone, raw_user_meta_data) values ('${OPS}', '+2348000000099', '{"campus_id":"rsu","first_name":"Ops","last_name":"Test"}');
    insert into user_roles (user_id, campus_id, role) values ('${OPS}', 'rsu', 'ops');
    update products set stock = null, sold_out = false;   -- these tests place many orders
  `);

  // ── Starting a charge (paystack-initialize) ─────────────────────────────────────────────────
  console.log('\nPaystack · starting a charge');
  const o = await order();
  ok('a phone cannot start a payment itself', await as(U.ada, () => fails(() => one(`select * from start_payment('${U.ada}', 'order', '${o}', 'CH-T-0')`))));
  ok('nobody can pay for someone else’s order', await fails(() => start(U.bayo, 'order', o, 'CH-T-0'), 'not_yours'));
  const started = await start(U.ada, 'order', o, 'CH-T-1');
  ok('the amount to charge comes from the database', Number(started.amount_kobo) === (await total(o)), JSON.stringify(started));
  await start(U.ada, 'order', o, 'CH-T-2'); // closed the Paystack window and tried again: a new reference
  ok('the payer can check their payment', (await svc(() => one(`select * from payment_for('${U.ada}', 'CH-T-1')`)))?.status === 'pending');
  ok('nobody else can check it', !(await svc(() => one(`select * from payment_for('${U.bayo}', 'CH-T-1')`))));
  await start(U.ada, 'order', o, 'CH-T-A');
  await svc(() => exec(`select abandon_payment('CH-T-A')`));
  ok('a payment Paystack never opened is marked failed', (await one(`select status from payments where reference = 'CH-T-A'`)).status === 'failed');

  // ── Confirming a charge (paystack-webhook, paystack-verify) ─────────────────────────────────
  console.log('\nPaystack · confirming a charge');
  ok('a phone cannot confirm a charge', await as(U.ada, () => fails(() => exec(`select charge_succeeded('CH-T-1', 1)`))));
  ok('a verified charge places the order', (await charge('CH-T-1', await total(o))) === 'recorded' && (await status(o)) === 'placed');
  ok('the same webhook again changes nothing', (await charge('CH-T-1', await total(o))) === 'duplicate' &&
    Number((await one(`select count(*) c from ledger_entries where order_id = $1`, [o])).c) === 1);
  ok('a second charge for a paid order is refunded in full', (await charge('CH-T-2', await total(o))) === 'duplicate_payment' &&
    (await refundFor('CH-T-2'))?.reason === 'duplicate_payment' && Number((await refundFor('CH-T-2')).amount_kobo) === (await total(o)));
  ok('…and the order is held in escrow only once', Number((await one(`select sum(amount_kobo) s from ledger_entries where order_id = $1 and account = 'escrow'`, [o])).s) === (await total(o)));
  const oW = await order();
  await start(U.ada, 'order', oW, 'CH-T-W');
  ok('a charge for the wrong amount places nothing', (await charge('CH-T-W', 100)) === 'amount_mismatch' && (await status(oW)) === 'pending_payment' &&
    (await one(`select status from payments where reference = 'CH-T-W'`)).status === 'failed');
  ok('…and whatever was charged is refunded', Number((await refundFor('CH-T-W'))?.amount_kobo) === 100 && (await refundFor('CH-T-W')).reason === 'amount_mismatch');
  ok('a reference that isn’t ours is ignored', (await charge('NOT-OURS', 5000)) === 'unknown_reference');

  // ── The refund queue ────────────────────────────────────────────────────────────────────────
  console.log('\nPaystack · refunds');
  const sealRefund = await one(`select f.* from refunds f where f.reason = 'seal_broken'`);
  ok('a broken seal queues a Paystack refund of every naira', sealRefund && Number(sealRefund.amount_kobo) === 510000 && sealRefund.status === 'queued', JSON.stringify(sealRefund));
  const oD = await order();
  await start(U.ada, 'order', oD, 'CH-T-D');
  await charge('CH-T-D', await total(oD));
  await as(U.owner, () => exec(`select vendor_update_order('${oD}', 'cancelled')`));
  ok('a declined order queues its refund', (await refundFor('CH-T-D'))?.reason === 'vendor_declined' && Number((await refundFor('CH-T-D')).amount_kobo) === (await total(oD)));
  const oO = await order();
  await start(U.ada, 'order', oO, 'CH-T-O');
  await charge('CH-T-O', await total(oO));
  await as(U.owner, () => exec(`select vendor_update_order('${oO}', 'accepted')`));
  ok('only the team can refund an order', await as(U.ada, () => fails(() => exec(`select ops_refund_order('${oO}')`), 'team_only')));
  await as(OPS, () => exec(`select ops_refund_order('${oO}')`));
  ok('a team refund ends the order and queues the Paystack refund', (await status(oO)) === 'refunded' && (await refundFor('CH-T-O'))?.reason === 'ops_refund');
  const delivered = (await one(`select id from orders where status = 'delivered' limit 1`)).id;
  ok('the team cannot refund an order that was already paid out', await as(OPS, () => fails(() => exec(`select ops_refund_order('${delivered}')`), 'not_held')));

  await exec(`
    insert into events (id, campus_id, title, category, starts_at, venue, capacity, created_by)
    values ('60000000-0000-0000-0000-000000000001', 'rsu', 'Freshers night', 'Social', now() + interval '7 days', 'Main hall', 300, '${U.sugug}');
    insert into ticket_tiers (id, event_id, name, price_kobo) values ('61000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Regular', 200000);
  `);
  const tk = (await as(U.ada, () => one(`select reserve_tickets('61000000-0000-0000-0000-000000000001', 2) as id`))).id;
  const tkStart = await start(U.ada, 'ticket', tk, 'CH-T-TK');
  ok('a ticket is charged its tier price plus the service fee', Number(tkStart.amount_kobo) === 2 * 200000 + 10000, JSON.stringify(tkStart));
  ok('a paid ticket becomes valid', (await charge('CH-T-TK', Number(tkStart.amount_kobo))) === 'recorded' && (await one(`select status from tickets where id = $1`, [tk])).status === 'valid');
  await exec(`update tickets set status = 'refunded' where id = '${tk}'`); // the event was cancelled
  ok('a refunded ticket queues its Paystack refund', (await refundFor('CH-T-TK'))?.reason === 'event_cancelled' && (await refundFor('CH-T-TK')).ticket_id === tk);

  const queued = Number((await one(`select count(*) c from refunds where status = 'queued'`)).c);
  const claimed = await svc(() => rows(`select * from claim_refunds(50)`));
  ok('the worker claims every queued refund', claimed.length === queued && queued >= 6, `${claimed.length} of ${queued}`);
  ok('…once', (await svc(() => rows(`select * from claim_refunds(50)`))).length === 0);
  ok('each claimed refund names the original charge and our own refund reference', claimed.every((r) => r.transaction_reference && /^rf_[0-9a-f]{32}$/.test(r.reference)));
  const rD = claimed.find((r) => r.transaction_reference === 'CH-T-D');
  await svc(() => exec(`select refund_sent('${rD.id}', '3018284', 'pending')`));
  ok('Paystack accepting a refund marks it pending', (await refundFor('CH-T-D')).status === 'pending' && (await refundFor('CH-T-D')).provider_refund_id === '3018284');
  ok('refund.processed completes the refund', (await svc(async () => (await one(`select refund_update('CH-T-D', null, 'processed') as o`)).o)) === 'processed' &&
    (await one(`select status from payments where reference = 'CH-T-D'`)).status === 'refunded');
  ok('…and the buyer is owed nothing more', Number((await one(`select sum(amount_kobo) s from ledger_entries where order_id = $1 and account = 'buyer'`, [oD])).s) === 0);
  ok('…and is told, without any codes', (await one(`select count(*) c from notifications where user_id = $1 and title = 'Refund sent'`, [U.ada])).c > 0);
  ok('a repeated refund.processed changes nothing', (await svc(async () => (await one(`select refund_update('CH-T-D', null, 'processed') as o`)).o)) === 'duplicate' &&
    Number((await one(`select count(*) c from ledger_entries where order_id = $1 and account = 'buyer'`, [oD])).c) === 2);
  const rO = claimed.find((r) => r.transaction_reference === 'CH-T-O');
  await svc(() => exec(`select refund_update(null, '${rO.reference}', 'needs-attention')`));
  ok('refund.needs-attention is found by our refund reference', (await refundFor('CH-T-O')).status === 'needs_attention');
  const rT = claimed.find((r) => r.transaction_reference === 'CH-T-TK');
  await svc(() => exec(`select refund_send_failed('${rT.id}', 'timeout', false)`));
  ok('a refund that hit a temporary error is retried later', (await refundFor('CH-T-TK')).status === 'queued' && new Date((await refundFor('CH-T-TK')).next_try_at) > new Date() &&
    (await svc(() => rows(`select * from claim_refunds(50)`))).length === 0);
  const rW = claimed.find((r) => r.transaction_reference === 'CH-T-W');
  await svc(() => exec(`select refund_send_failed('${rW.id}', 'Transaction has been fully reversed', true)`));
  ok('a refund Paystack refuses waits for the team', (await refundFor('CH-T-W')).status === 'failed' && (await refundFor('CH-T-W')).last_error.includes('reversed'));

  console.log('\nPaystack · who sees refunds');
  ok('the buyer sees their refunds', (await as(U.ada, () => rows(`select * from refunds`))).length >= 6);
  ok('another student sees none', (await as(U.bayo, () => rows(`select * from refunds`))).length === 0);
  ok('the store sees none', (await as(U.owner, () => rows(`select * from refunds`))).length === 0);
  ok('the team sees its campus’s refunds', (await as(OPS, () => rows(`select * from refunds`))).length >= 6);
  ok('nobody can write a refund from the app', await as(U.ada, () => fails(() => exec(`update refunds set status = 'processed'`))));
  ok('the webhook log is server-only', await as(OPS, () => fails(() => rows(`select * from paystack_events`))));

  // ── Payout accounts ─────────────────────────────────────────────────────────────────────────
  console.log('\nPaystack · payout accounts');
  const save = (user, type, party, last4, code) =>
    svc(() => exec(`select save_payout_account('${user}', '${type}', '${party}', '058', 'GTBank', '${last4}', 'TEST NAME', '${code}')`));
  ok('a phone cannot save a payout account itself', await as(U.emeka, () => fails(() => exec(`select save_payout_account('${U.emeka}', 'runner', '${U.emeka}', '058', 'GTBank', '1234', 'X', 'RCP_x')`))));
  ok('nobody can set a runner’s account but the runner', await fails(() => save(U.newbie, 'runner', U.emeka, '1234', 'RCP_emeka1'), 'not_yours'));
  ok('only the owner sets the store’s account', await fails(() => save(U.ada, 'vendor', V, '1234', 'RCP_grill1'), 'not_yours'));
  ok('a recipient code Paystack didn’t issue is refused', await fails(() => save(U.emeka, 'runner', U.emeka, '1234', 'made-up'), 'bad_recipient'));
  await save(U.emeka, 'runner', U.emeka, '1234', 'RCP_emeka1');
  const acct = await one(`select * from payout_accounts where party_id = $1`, [U.emeka]);
  ok('only the last 4 digits and Paystack’s recipient code are kept', acct.account_last4 === '1234' && acct.recipient_code === 'RCP_emeka1' && acct.verified_at && !acct.changed_at);
  ok('the runner sees their payout account', (await as(U.emeka, () => rows(`select * from payout_accounts`))).length === 1);

  // ── Payouts (Paystack Transfers) ────────────────────────────────────────────────────────────
  console.log('\nPaystack · payouts');
  const runnerBal = await balance('runner', U.emeka);
  const pid = (await as(U.emeka, () => one(`select request_payout('runner', '${U.emeka}', ${runnerBal}) as id`))).id;
  ok('with a verified account the runner can withdraw', !!pid && (await balance('runner', U.emeka)) === 0);
  const claimedPay = await svc(() => rows(`select * from claim_payouts(10)`));
  ok('the worker claims it with a fixed transfer reference', claimedPay.length === 1 && claimedPay[0].reference === `po_${pid.replaceAll('-', '')}` && claimedPay[0].recipient_code === 'RCP_emeka1');
  ok('…once', (await svc(() => rows(`select * from claim_payouts(10)`))).length === 0);
  await svc(() => exec(`select payout_sent('${pid}', 'TRF_test1', 'pending')`));
  const ref = claimedPay[0].reference;
  ok('transfer.success marks it paid', (await svc(async () => (await one(`select payout_result('${ref}', 'success') as o`)).o)) === 'paid' &&
    (await one(`select status, paid_at, transfer_code from payouts where id = $1`, [pid])).status === 'paid');
  ok('a repeated transfer.success changes nothing', (await svc(async () => (await one(`select payout_result('${ref}', 'success') as o`)).o)) === 'duplicate');
  ok('the runner is told', Number((await one(`select count(*) c from notifications where user_id = $1 and title = 'Withdrawal sent'`, [U.emeka])).c) === 1);

  await save(U.owner, 'vendor', V, '9876', 'RCP_grill1');
  const vendorBal = await balance('vendor', V);
  const vp = (await as(U.owner, () => one(`select request_payout('vendor', '${V}', 100000) as id`))).id;
  const [vClaim] = await svc(() => rows(`select * from claim_payouts(10)`));
  await svc(() => exec(`select payout_sent('${vp}', 'TRF_test2', 'pending')`));
  ok('a failed transfer returns the money to the balance', (await svc(async () => (await one(`select payout_result('${vClaim.reference}', 'failed', 'Account closed') as o`)).o)) === 'failed' &&
    (await balance('vendor', V)) === vendorBal && (await one(`select status from payouts where id = $1`, [vp])).status === 'failed');
  ok('…once, even if it is later reversed too', (await svc(async () => (await one(`select payout_result('${vClaim.reference}', 'reversed') as o`)).o)) === 'duplicate' &&
    (await balance('vendor', V)) === vendorBal);

  await save(U.owner, 'vendor', V, '1111', 'RCP_grill2'); // the owner changes the bank account
  ok('changing the account is recorded', !!(await one(`select changed_at from payout_accounts where party_id = $1`, [V])).changed_at);
  const vp2 = (await as(U.owner, () => one(`select request_payout('vendor', '${V}', 50000) as id`))).id;
  ok('a replaced account waits 24 hours before money goes to it', (await svc(() => rows(`select * from claim_payouts(10)`))).length === 0);
  ok('…then the payout goes', (await svc(() => rows(`select * from claim_payouts(10, null, interval '0 seconds')`))).some((p) => p.id === vp2));
  await svc(() => exec(`select payout_send_failed('${vp2}', 'timeout', false)`));
  ok('a transfer that hit a temporary error is retried later', (await one(`select status, attempts from payouts where id = $1`, [vp2])).status === 'requested' &&
    (await svc(() => rows(`select * from claim_payouts(10, null, interval '0 seconds')`))).length === 0);
  await exec(`update payouts set next_try_at = now() where id = '${vp2}'`);
  const [retry] = await svc(() => rows(`select * from claim_payouts(10, '${vp2}', interval '0 seconds')`));
  ok('…with the same transfer reference', retry?.reference === `po_${vp2.replaceAll('-', '')}`);
  await svc(() => exec(`select payout_send_failed('${vp2}', 'Invalid recipient', true)`));
  ok('a transfer Paystack refuses fails and returns the money', (await one(`select status from payouts where id = $1`, [vp2])).status === 'failed' && (await balance('vendor', V)) === vendorBal);
  ok('a phone cannot mark a payout paid', await as(U.owner, () => fails(() => exec(`select payout_result('${ref}', 'success')`))));
  ok('a student cannot see the store’s payouts', (await as(U.ada, () => rows(`select * from payouts`))).length === 0);

  // ── Webhook log ─────────────────────────────────────────────────────────────────────────────
  console.log('\nPaystack · webhook log');
  const log = () => svc(() => one(`select * from log_paystack_event('charge.success', 'CH-X', 'fp-1', '{"event":"charge.success"}')`));
  const e1 = await log();
  ok('a signed event is stored before it is processed', e1.fresh === true && e1.processed === false);
  ok('the same delivery again is stored once', (await log()).fresh === false && Number((await one(`select count(*) c from paystack_events`)).c) === 1);
  await svc(() => exec(`select finish_paystack_event(${e1.id}, null, 'database unavailable')`));
  await exec(`update paystack_events set received_at = now() - interval '2 minutes' where id = ${e1.id}`);
  ok('an event that failed waits for the worker', (await svc(() => rows(`select * from pending_paystack_events()`))).some((e) => Number(e.id) === Number(e1.id)));
  await svc(() => exec(`select finish_paystack_event(${e1.id}, 'recorded')`));
  ok('once processed it is left alone', (await log()).processed === true && (await svc(() => rows(`select * from pending_paystack_events()`))).length === 0);
}
