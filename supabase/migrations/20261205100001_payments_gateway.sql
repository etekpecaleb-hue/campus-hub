-- Campus Hub · Paystack gateway: the webhook log, the refund queue, payout transfers, and the
-- server-only actions the edge functions in supabase/functions call with the service role.
--
-- Money rules stay where they were (20261204000005_security.sql): place_order prices orders,
-- create_payment / record_payment hold the money in escrow, confirm_delivery releases it,
-- refuse_delivery and vendor declines write the buyer's refund. This file only connects those
-- rules to Paystack: it never trusts an amount from the phone, and every action is idempotent
-- because Paystack can send the same webhook more than once.

-- ── Webhook log ─────────────────────────────────────────────────────────────────────────────
-- Every event with a valid signature is stored before it is processed, so a crash or a database
-- hiccup never loses one: the worker (paystack-worker) retries anything left unprocessed.
create table public.paystack_events (
  id           bigserial primary key,
  event        text not null,
  reference    text,                              -- transaction, refund or transfer reference
  fingerprint  text not null unique,              -- sha-256 of the raw body: a resend is stored once
  payload      jsonb not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  outcome      text,
  error        text,
  attempts     int not null default 0
);
create index paystack_events_pending_idx on public.paystack_events (received_at) where processed_at is null;

-- ── Refund queue ────────────────────────────────────────────────────────────────────────────
-- One row per refunded Paystack charge. Rows are added by triggers (below) whenever the database
-- refunds a buyer, and sent to Paystack's Refund API by paystack-worker.
create table public.refunds (
  id                 uuid primary key default gen_random_uuid(),
  campus_id          text not null references public.campuses (id),
  payment_id         uuid not null unique references public.payments (id),
  order_id           uuid references public.orders (id),
  ticket_id          uuid references public.tickets (id),
  buyer_id           uuid not null references public.profiles (id),
  amount_kobo        bigint not null check (amount_kobo > 0),
  reason             text not null check (reason in (
                       'seal_broken', 'vendor_declined', 'ops_refund', 'event_cancelled',
                       'duplicate_payment', 'not_payable', 'amount_mismatch')),
  status             text not null default 'queued' check (status in (
                       'queued', 'sending', 'pending', 'processing', 'needs_attention', 'processed', 'failed')),
  -- Our refund reference. Paystack accepts each one once, so a retry can never refund twice.
  reference          text not null unique default ('rf_' || replace(gen_random_uuid()::text, '-', '')),
  provider_refund_id text,
  attempts           int not null default 0,
  last_error         text,
  next_try_at        timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  sent_at            timestamptz,
  processed_at       timestamptz,
  updated_at         timestamptz not null default now()
);
create index refunds_due_idx on public.refunds (next_try_at) where status = 'queued';
create index refunds_buyer_idx on public.refunds (buyer_id, created_at desc);

-- ── Payout transfers ────────────────────────────────────────────────────────────────────────
alter table public.payouts
  add column transfer_code text,                 -- Paystack's TRF_… code once the transfer is sent
  add column attempts      int not null default 0,
  add column next_try_at   timestamptz not null default now(),
  add column updated_at    timestamptz not null default now();
create index payouts_due_idx on public.payouts (next_try_at) where status = 'requested';

alter table public.payout_accounts
  add column bank_code  text,                    -- Paystack's bank code (e.g. 058); never the account number
  add column changed_at timestamptz,             -- set when an existing account is replaced
  add column updated_at timestamptz not null default now();

-- A replaced payout account waits this long before money goes to it, so a stolen login can't
-- redirect a balance at once. A first account is used straight away.
create function public.payout_account_cooldown() returns interval language sql immutable as $$ select interval '24 hours' $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Starting and confirming a charge
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- paystack-initialize: checks the order or ticket belongs to the signed-in user and is waiting for
-- payment, then creates the payment row with the amount from the database.
create function public.start_payment(p_user uuid, p_purpose public.payment_purpose, p_purpose_id uuid, p_reference text)
returns table (payment_id uuid, amount_kobo bigint)
language plpgsql security definer set search_path = public as $$
declare owner uuid; pay_id uuid;
begin
  if p_purpose = 'order' then
    select buyer_id into owner from orders where id = p_purpose_id;
  elsif p_purpose = 'ticket' then
    select holder_id into owner from tickets where id = p_purpose_id;
  else
    raise exception 'not_supported_yet';
  end if;
  if owner is null or owner <> p_user then raise exception 'not_yours'; end if;
  pay_id := create_payment(p_purpose, p_purpose_id, p_reference);   -- raises nothing_to_pay once paid
  return query select p.id, p.amount_kobo from payments p where p.id = pay_id;
end $$;

-- Paystack never opened (initialize failed): the payment row will never be paid.
create function public.abandon_payment(p_reference text) returns void
language sql security definer set search_path = public as $$
  update payments set status = 'failed' where reference = p_reference and status = 'pending'
$$;

-- Put a Paystack charge in the refund queue (once per charge).
create function public.queue_refund(p_payment uuid, p_reason text, p_amount_kobo bigint default null,
                                    p_order uuid default null, p_ticket uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare pay payments%rowtype;
begin
  select * into pay from payments where id = p_payment;
  if not found or pay.provider <> 'paystack' then return; end if;
  insert into refunds (campus_id, payment_id, order_id, ticket_id, buyer_id, amount_kobo, reason)
  values (pay.campus_id, pay.id,
          coalesce(p_order, case when pay.purpose = 'order' then pay.purpose_id end),
          coalesce(p_ticket, case when pay.purpose = 'ticket' then pay.purpose_id end),
          pay.payer_id, coalesce(p_amount_kobo, pay.amount_kobo), p_reason)
  on conflict (payment_id) do nothing;
end $$;

-- paystack-webhook (charge.success, after Verify Transaction) and paystack-verify call this with the
-- amount Paystack actually charged. Returns what happened; never raises for a known reference, so a
-- webhook is acknowledged once and not retried for three days.
--   recorded           paid: the order is placed (money in escrow) or the ticket is valid
--   duplicate          already recorded: nothing changes
--   amount_mismatch    Paystack charged a different amount: nothing is placed, the charge is refunded
--   duplicate_payment  the order or ticket was already paid by another charge: this one is refunded
--   not_payable        the order or ticket is no longer waiting for payment: this charge is refunded
--   unknown_reference  not a Campus Hub payment
create function public.charge_succeeded(p_reference text, p_amount_kobo bigint, p_raw jsonb default null) returns text
language plpgsql security definer set search_path = public as $$
declare pay payments%rowtype; waiting boolean; paid_elsewhere boolean;
begin
  select * into pay from payments where reference = p_reference for update;
  if not found then return 'unknown_reference'; end if;
  if pay.status in ('success', 'refunded') then return 'duplicate'; end if;

  if pay.amount_kobo <> p_amount_kobo then
    update payments set status = 'failed', raw = p_raw where id = pay.id;
    if p_amount_kobo > 0 then perform queue_refund(pay.id, 'amount_mismatch', p_amount_kobo); end if;
    return 'amount_mismatch';
  end if;

  if pay.purpose = 'order' then
    select status = 'pending_payment' into waiting from orders where id = pay.purpose_id;
  elsif pay.purpose = 'ticket' then
    select status = 'pending_payment' into waiting from tickets where id = pay.purpose_id;
  end if;
  if not coalesce(waiting, false) then
    update payments set status = 'success', paid_at = now(), raw = p_raw where id = pay.id;
    select exists (select 1 from payments where purpose = pay.purpose and purpose_id = pay.purpose_id
                   and id <> pay.id and status in ('success', 'refunded')) into paid_elsewhere;
    perform queue_refund(pay.id, case when paid_elsewhere then 'duplicate_payment' else 'not_payable' end);
    return case when paid_elsewhere then 'duplicate_payment' else 'not_payable' end;
  end if;

  perform record_payment(p_reference, p_amount_kobo, p_raw);
  return 'recorded';
end $$;

-- paystack-verify: the payer polls their own payment after the Paystack window closes.
create function public.payment_for(p_user uuid, p_reference text)
returns table (status text, purpose public.payment_purpose, purpose_id uuid, amount_kobo bigint)
language sql stable security definer set search_path = public as $$
  select p.status, p.purpose, p.purpose_id, p.amount_kobo from payments p where p.reference = p_reference and p.payer_id = p_user
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Refunds
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Every buyer refund the database writes (broken seal, vendor decline, team refund) queues the
-- Paystack refund. Hooked on the ledger so refuse_delivery, vendor_update_order and any later
-- refund path are covered without changing them.
create function public.queue_order_refund() returns trigger
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; pay_id uuid;
begin
  select * into o from orders where id = new.order_id;
  select id into pay_id from payments
   where purpose = 'order' and purpose_id = new.order_id and status = 'success'
   order by paid_at desc nulls last limit 1;
  if pay_id is null then return new; end if;
  perform queue_refund(pay_id,
    case when o.issue = 'seal_broken' then 'seal_broken'
         when o.status = 'cancelled' then 'vendor_declined'
         else 'ops_refund' end,
    new.amount_kobo, new.order_id);
  return new;
end $$;

create trigger ledger_queues_refund after insert on public.ledger_entries
  for each row when (new.account = 'buyer' and new.kind = 'refund' and new.amount_kobo > 0 and new.order_id is not null)
  execute function public.queue_order_refund();

-- A paid ticket marked refunded (event cancelled) queues its refund too.
create function public.queue_ticket_refund() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform queue_refund(new.payment_id, 'event_cancelled', null, null, new.id);
  return new;
end $$;

create trigger ticket_queues_refund after update of status on public.tickets
  for each row when (old.status in ('valid', 'used') and new.status = 'refunded' and new.payment_id is not null)
  execute function public.queue_ticket_refund();

-- The team refunds an order whose money is still held (wrong item, store closed, safety issue).
-- After release the store and runner are already paid, so those go through support by hand.
create function public.ops_refund_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  if not is_ops() then raise exception 'team_only'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.campus_id <> my_campus() then raise exception 'order_not_found'; end if;
  if o.status not in ('placed', 'accepted', 'preparing', 'ready', 'on_the_way') then
    raise exception 'not_held: %', o.status;
  end if;
  update orders set status = 'refunded', issue = 'ops_refund' where id = o.id;
  perform log_order(o.id, 'refunded');
  insert into ledger_entries (campus_id, order_id, account, party_id, amount_kobo, kind) values
    (o.campus_id, o.id, 'escrow', null, -o.total_kobo, 'refund'),
    (o.campus_id, o.id, 'buyer', o.buyer_id, o.total_kobo, 'refund');
  perform notify(o.buyer_id, 'orders', 'refresh-circle-outline', 'Order ' || o.code || ' was refunded',
                 'Every naira is on its way back to you.', '/order/' || o.id);
end $$;

-- paystack-worker picks up refunds that are due (and any stuck mid-send for 10 minutes).
create function public.claim_refunds(p_limit int default 10)
returns table (id uuid, reference text, transaction_reference text, amount_kobo bigint, attempts int)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select r.id from refunds r
     where (r.status = 'queued' and r.next_try_at <= now())
        or (r.status = 'sending' and r.updated_at < now() - interval '10 minutes')
     order by r.created_at
     limit p_limit
     for update skip locked
  )
  update refunds r set status = 'sending', attempts = r.attempts + 1, updated_at = now()
    from due, payments p
   where r.id = due.id and p.id = r.payment_id
  returning r.id, r.reference, p.reference, r.amount_kobo, r.attempts;
end $$;

-- Finishes a refund: the charge is marked refunded and the buyer's ledger balance goes back to zero.
create function public.complete_refund(r public.refunds) returns void
language plpgsql security definer set search_path = public as $$
begin
  update refunds set status = 'processed', processed_at = now(), updated_at = now() where id = r.id;
  update payments set status = 'refunded' where id = r.payment_id;
  if r.order_id is not null and r.reason in ('seal_broken', 'vendor_declined', 'ops_refund') then
    insert into ledger_entries (campus_id, order_id, payment_id, account, party_id, amount_kobo, kind)
    values (r.campus_id, r.order_id, r.payment_id, 'buyer', r.buyer_id, -r.amount_kobo, 'refund');
  end if;
  perform notify(r.buyer_id, case when r.order_id is not null then 'orders' else 'account' end, 'refresh-circle-outline', 'Refund sent',
                 'Your bank can take up to 10 working days to show it.', case when r.order_id is not null then '/order/' || r.order_id end);
end $$;

-- Paystack's refund status names, in our spelling.
create function public.refund_status(p text) returns text language sql immutable as $$
  select case replace(lower(coalesce(p, '')), '-', '_')
    when 'processed' then 'processed' when 'failed' then 'failed' when 'needs_attention' then 'needs_attention'
    when 'processing' then 'processing' else 'pending' end
$$;

-- The Refund API accepted the request.
create function public.refund_sent(p_id uuid, p_provider_refund_id text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare r refunds%rowtype; s text := refund_status(p_status);
begin
  select * into r from refunds where id = p_id for update;
  if not found or r.status in ('processed', 'failed') then return; end if;
  update refunds set status = case when s = 'processed' then status else s end, provider_refund_id = p_provider_refund_id,
         sent_at = coalesce(sent_at, now()), last_error = null, updated_at = now()
   where id = r.id;
  if s = 'processed' then perform complete_refund(r); end if;
end $$;

-- The Refund API call failed. Temporary errors retry with growing gaps; after 8 tries, or a
-- permanent error, the refund waits for the team.
create function public.refund_send_failed(p_id uuid, p_error text, p_permanent boolean default false) returns void
language sql security definer set search_path = public as $$
  update refunds set
    status = case when p_permanent or attempts >= 8 then 'failed' else 'queued' end,
    last_error = left(p_error, 500),
    next_try_at = now() + least(interval '6 hours', interval '1 minute' * power(2, attempts)),
    updated_at = now()
  where id = p_id and status = 'sending'
$$;

-- refund.pending / processing / needs-attention / processed / failed webhooks.
create function public.refund_update(p_transaction_reference text, p_refund_reference text, p_status text, p_raw jsonb default null)
returns text
language plpgsql security definer set search_path = public as $$
declare r refunds%rowtype; s text := refund_status(p_status);
begin
  select * into r from refunds where reference = p_refund_reference for update;
  if not found then
    select f.* into r from refunds f join payments p on p.id = f.payment_id where p.reference = p_transaction_reference for update of f;
  end if;
  if not found then return 'unknown_refund'; end if;
  if r.status in ('processed', 'failed') then return 'duplicate'; end if;
  if s = 'processed' then
    perform complete_refund(r);
  else
    update refunds set status = s, last_error = case when s = 'failed' then coalesce(p_raw ->> 'reason', 'failed at the processor') end,
           sent_at = coalesce(sent_at, now()), updated_at = now()
     where id = r.id;
  end if;
  return s;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Payout accounts and transfers
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Who may set a payout account or withdraw: the runner themself, or the store's owner.
create function public.can_manage_payouts(p_user uuid, p_party_type text, p_party_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_party_type
    when 'runner' then p_party_id = p_user and exists (select 1 from runners where user_id = p_user)
    when 'vendor' then exists (select 1 from vendor_members where vendor_id = p_party_id and user_id = p_user and role = 'owner')
    else false end
$$;

-- payout-account: Paystack confirmed the account name (Resolve Account Number) and created a
-- transfer recipient. Only the recipient code and last 4 digits are kept.
create function public.save_payout_account(p_user uuid, p_party_type text, p_party_id uuid, p_bank_code text, p_bank_name text,
                                           p_account_last4 text, p_account_name text, p_recipient_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_manage_payouts(p_user, p_party_type, p_party_id) then raise exception 'not_yours'; end if;
  if coalesce(p_recipient_code, '') !~ '^RCP_' then raise exception 'bad_recipient'; end if;
  insert into payout_accounts (party_type, party_id, bank_name, bank_code, account_last4, account_name, recipient_code, verified_at)
  values (p_party_type, p_party_id, p_bank_name, p_bank_code, p_account_last4, p_account_name, p_recipient_code, now())
  on conflict (party_type, party_id) do update set
    bank_name = excluded.bank_name, bank_code = excluded.bank_code, account_last4 = excluded.account_last4,
    account_name = excluded.account_name, recipient_code = excluded.recipient_code, verified_at = now(),
    changed_at = case when payout_accounts.recipient_code is distinct from excluded.recipient_code then now() else payout_accounts.changed_at end,
    updated_at = now();
end $$;

-- paystack-worker (and payout-request, for an instant withdrawal) picks up payouts that are due.
-- The transfer reference is fixed per payout, so a retry can never pay twice.
create function public.claim_payouts(p_limit int default 10, p_only uuid default null, p_cooldown interval default null)
returns table (id uuid, reference text, amount_kobo bigint, recipient_code text, party_type text, party_id uuid)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select po.id from payouts po
      join payout_accounts pa on pa.party_type = po.party_type and pa.party_id = po.party_id
     where (p_only is null or po.id = p_only)
       and pa.verified_at is not null and pa.recipient_code is not null
       and (pa.changed_at is null or pa.changed_at <= now() - coalesce(p_cooldown, payout_account_cooldown()))
       and ((po.status = 'requested' and po.next_try_at <= now())
         or (po.status = 'processing' and po.transfer_code is null and po.updated_at < now() - interval '10 minutes'))
     order by po.requested_at
     limit p_limit
     for update of po skip locked
  )
  update payouts po set status = 'processing', attempts = po.attempts + 1, updated_at = now(),
         reference = coalesce(po.reference, 'po_' || replace(po.id::text, '-', ''))
    from due, payout_accounts pa
   where po.id = due.id and pa.party_type = po.party_type and pa.party_id = po.party_id
  returning po.id, po.reference, po.amount_kobo, pa.recipient_code, po.party_type, po.party_id;
end $$;

-- A payout that didn't go through: the money goes back to the store's or runner's balance (once).
create function public.fail_payout(p public.payouts, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare campus text;
begin
  update payouts set status = 'failed', failure = left(p_reason, 500), updated_at = now() where id = p.id;
  campus := case p.party_type
    when 'runner' then (select campus_id from runners where user_id = p.party_id)
    when 'vendor' then (select campus_id from vendors where id = p.party_id) end;
  insert into ledger_entries (campus_id, account, party_id, amount_kobo, kind) values (campus, p.party_type, p.party_id, p.amount_kobo, 'payout');
  perform notify(u, 'account', 'alert-circle-outline', 'Withdrawal didn’t go through',
                 'The money is back in your balance. Check your payout account and try again.',
                 case when p.party_type = 'runner' then '/runner' else '/business/payouts' end)
     from (select p.party_id as u where p.party_type = 'runner'
           union select vm.user_id from vendor_members vm where p.party_type = 'vendor' and vm.vendor_id = p.party_id and vm.role = 'owner') who;
end $$;

create function public.complete_payout(p public.payouts) returns void
language plpgsql security definer set search_path = public as $$
begin
  update payouts set status = 'paid', paid_at = coalesce(paid_at, now()), failure = null, updated_at = now() where id = p.id;
  perform notify(u, 'account', 'cash-outline', 'Withdrawal sent', 'It’s on its way to your bank.',
                 case when p.party_type = 'runner' then '/runner' else '/business/payouts' end)
     from (select p.party_id as u where p.party_type = 'runner'
           union select vm.user_id from vendor_members vm where p.party_type = 'vendor' and vm.vendor_id = p.party_id and vm.role = 'owner') who;
end $$;

-- The Transfer API accepted the request. Test-mode transfers can come back as success at once.
create function public.payout_sent(p_id uuid, p_transfer_code text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare p payouts%rowtype;
begin
  select * into p from payouts where id = p_id for update;
  if not found or p.status <> 'processing' then return; end if;
  update payouts set transfer_code = p_transfer_code, updated_at = now(),
         failure = case when p_status = 'otp' then 'otp_required: turn off transfer OTP in the Paystack dashboard' end
   where id = p.id;
  if p_status = 'success' then perform complete_payout(p);
  elsif p_status in ('failed', 'reversed', 'rejected', 'abandoned') then perform fail_payout(p, p_status);
  end if;
end $$;

-- The Transfer API call failed. Temporary errors retry (same reference); after 5 tries, or a
-- permanent error, the payout fails and the money returns to the balance.
create function public.payout_send_failed(p_id uuid, p_error text, p_permanent boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare p payouts%rowtype;
begin
  select * into p from payouts where id = p_id for update;
  if not found or p.status <> 'processing' then return; end if;
  if p_permanent or p.attempts >= 5 then
    perform fail_payout(p, p_error);
  else
    update payouts set status = 'requested', failure = left(p_error, 500),
           next_try_at = now() + interval '1 minute' * power(2, p.attempts), updated_at = now()
     where id = p.id;
  end if;
end $$;

-- transfer.success / transfer.failed / transfer.reversed webhooks.
create function public.payout_result(p_reference text, p_status text, p_reason text default null, p_raw jsonb default null) returns text
language plpgsql security definer set search_path = public as $$
declare p payouts%rowtype;
begin
  select * into p from payouts where reference = p_reference for update;
  if not found then return 'unknown_transfer'; end if;
  if p_status = 'success' then
    if p.status = 'paid' then return 'duplicate'; end if;
    if p.status = 'failed' then return 'ignored_after_failure'; end if;
    perform complete_payout(p);
    return 'paid';
  elsif p_status in ('failed', 'reversed') then
    if p.status = 'failed' then return 'duplicate'; end if;
    perform fail_payout(p, coalesce(p_status || ': ' || nullif(p_reason, ''), p_status));
    return p_status;
  end if;
  return 'ignored';
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Webhook log actions
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.log_paystack_event(p_event text, p_reference text, p_fingerprint text, p_payload jsonb)
returns table (id bigint, fresh boolean, processed boolean)
language plpgsql security definer set search_path = public as $$
declare e paystack_events%rowtype; inserted boolean := false;
begin
  insert into paystack_events (event, reference, fingerprint, payload) values (p_event, p_reference, p_fingerprint, p_payload)
  on conflict (fingerprint) do nothing
  returning * into e;
  inserted := found;
  if not inserted then select * into e from paystack_events where fingerprint = p_fingerprint; end if;
  return query select e.id, inserted, e.processed_at is not null;
end $$;

create function public.finish_paystack_event(p_id bigint, p_outcome text, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update paystack_events set
    attempts = attempts + 1,
    processed_at = case when p_error is null then now() end,
    outcome = p_outcome,
    error = left(p_error, 1000)
  where id = p_id and processed_at is null
$$;

-- Events the webhook stored but couldn't finish (it's given a minute first), up to 10 tries each.
create function public.pending_paystack_events(p_limit int default 20)
returns table (id bigint, event text, payload jsonb)
language sql stable security definer set search_path = public as $$
  select e.id, e.event, e.payload from paystack_events e
   where e.processed_at is null and e.attempts < 10 and e.received_at < now() - interval '1 minute'
   order by e.received_at limit p_limit
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Security
-- ════════════════════════════════════════════════════════════════════════════════════════════

alter table public.paystack_events enable row level security;   -- raw payloads (emails): server only
alter table public.refunds enable row level security;
revoke all on public.paystack_events, public.refunds from anon, authenticated;
grant select on public.refunds to authenticated;
create policy "buyer and team read refunds" on public.refunds for select to authenticated
  using (buyer_id = auth.uid() or (is_ops() and campus_id = my_campus()));

-- Server-only actions: only the service role (the edge functions) may call them.
do $$
declare f text;
begin
  foreach f in array array[
    'public.start_payment(uuid, public.payment_purpose, uuid, text)',
    'public.abandon_payment(text)',
    'public.queue_refund(uuid, text, bigint, uuid, uuid)',
    'public.charge_succeeded(text, bigint, jsonb)',
    'public.payment_for(uuid, text)',
    'public.queue_order_refund()',
    'public.queue_ticket_refund()',
    'public.claim_refunds(int)',
    'public.complete_refund(public.refunds)',
    'public.refund_sent(uuid, text, text)',
    'public.refund_send_failed(uuid, text, boolean)',
    'public.refund_update(text, text, text, jsonb)',
    'public.can_manage_payouts(uuid, text, uuid)',
    'public.save_payout_account(uuid, text, uuid, text, text, text, text, text)',
    'public.claim_payouts(int, uuid, interval)',
    'public.fail_payout(public.payouts, text)',
    'public.complete_payout(public.payouts)',
    'public.payout_sent(uuid, text, text)',
    'public.payout_send_failed(uuid, text, boolean)',
    'public.payout_result(text, text, text, jsonb)',
    'public.log_paystack_event(text, text, text, jsonb)',
    'public.finish_paystack_event(bigint, text, text)',
    'public.pending_paystack_events(int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
revoke execute on function public.ops_refund_order(uuid) from public, anon;
grant execute on function public.ops_refund_order(uuid) to authenticated;
