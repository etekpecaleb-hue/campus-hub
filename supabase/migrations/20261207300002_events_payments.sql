-- Campus Hub · paying for tickets and dues through Paystack.
--
--   • Tickets: starting a payment keeps the booking's seats a little longer, so nobody loses them
--     while the Paystack window is open. A payment that lands after the hold ran out still gets
--     its seats when there are some left; otherwise it is refunded (not_payable), as before.
--   • Dues: a member pays their community's dues end to end. Each payment is for a dues charge
--     (one per member, so two members' payments never look like the same thing paid twice); the
--     receipt is made when the payment is confirmed.
--
-- Replaces create_payment, start_payment and charge_succeeded (security and payments-gateway
-- migrations) with the same rules plus the parts above. record_payment is unchanged: confirmed
-- dues are finished by a trigger on payments.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Dues charges and receipts
-- ════════════════════════════════════════════════════════════════════════════════════════════

create table public.dues_charges (
  id         uuid primary key default gen_random_uuid(),
  dues_id    uuid not null references public.dues (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  campus_id  text not null references public.campuses (id),
  total_kobo bigint not null check (total_kobo > 0),
  status     text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  payment_id uuid references public.payments (id),
  created_at timestamptz not null default now(),
  paid_at    timestamptz
);
-- One open charge per member and dues: paying again reuses it.
create unique index dues_charges_open_idx on public.dues_charges (dues_id, user_id) where status = 'pending';
create index dues_charges_user_idx on public.dues_charges (user_id, created_at desc);

alter table public.dues_charges enable row level security;
revoke all on public.dues_charges from anon, authenticated;
grant select on public.dues_charges to authenticated;
create policy "payers read their dues charges" on public.dues_charges for select to authenticated
  using (user_id = auth.uid());

create function public.dues_total_kobo(p_items jsonb) returns bigint
language sql immutable as $$
  select coalesce(sum((i ->> 'amount_kobo')::bigint), 0)::bigint
    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) i
$$;

-- "NACOSS-7Q4M2K": the dues' prefix and six characters nobody misreads.
create function public.new_dues_receipt(p_prefix text) returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  r text;
begin
  loop
    b := gen_random_bytes(6);
    r := coalesce(nullif(upper(regexp_replace(coalesce(p_prefix, ''), '[^A-Za-z0-9]', '', 'g')), ''), 'DUES') || '-';
    for i in 0..5 loop
      r := r || substr(alphabet, get_byte(b, i) % 32 + 1, 1);
    end loop;
    exit when not exists (select 1 from dues_payments where receipt_no = r);
  end loop;
  return r;
end $$;

-- Pay my dues: returns the charge to pay (paystack-initialize with purpose 'dues'). Members only,
-- once per dues. The amount is the dues' items added up; dues carry no service fee.
create function public.dues_checkout(p_dues uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare d dues%rowtype; v_total bigint; v_id uuid;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into d from dues where id = p_dues;
  if not found or d.campus_id <> my_campus() then raise exception 'dues_not_found'; end if;
  if not is_community_member(d.community_id) then raise exception 'members_only'; end if;
  if exists (select 1 from dues_payments where dues_id = d.id and user_id = auth.uid()) then raise exception 'already_paid'; end if;
  v_total := dues_total_kobo(d.items);
  if v_total <= 0 then raise exception 'nothing_to_pay'; end if;
  insert into dues_charges (dues_id, user_id, campus_id, total_kobo) values (d.id, auth.uid(), d.campus_id, v_total)
  on conflict (dues_id, user_id) where status = 'pending' do update set total_kobo = excluded.total_kobo
  returning id into v_id;
  return v_id;
end $$;

-- What the dues screen shows a member: the dues, how many have paid, and my receipt once paid.
create function public.dues_summary(p_dues uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d dues%rowtype;
begin
  select * into d from dues where id = p_dues;
  if not found or d.campus_id <> my_campus() or not (is_community_member(d.community_id) or d.treasurer_id = auth.uid()) then
    raise exception 'dues_not_found';
  end if;
  return jsonb_build_object(
    'id', d.id, 'community_id', d.community_id, 'community', (select name from communities where id = d.community_id),
    'title', d.title, 'session', d.session, 'receipt_prefix', d.receipt_prefix, 'items', d.items, 'due_at', d.due_at,
    'spending', d.spending, 'treasurer', person_short_name(d.treasurer_id), 'total_kobo', dues_total_kobo(d.items),
    'paid', (select count(*) from dues_payments where dues_id = d.id),
    'members', (select count(*) from community_members where community_id = d.community_id),
    'mine', (select jsonb_build_object('receipt_no', p.receipt_no, 'total_kobo', p.total_kobo, 'paid_at', p.paid_at)
               from dues_payments p where p.dues_id = d.id and p.user_id = auth.uid()));
end $$;

-- A confirmed dues payment: the charge is paid and the receipt is made. (A second payment for a
-- charge already paid is refunded by charge_succeeded and changes nothing here.)
create function public.complete_dues_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare c dues_charges%rowtype; d dues%rowtype;
begin
  select * into c from dues_charges where id = new.purpose_id for update;
  if not found or c.status <> 'pending' then return null; end if;
  select * into d from dues where id = c.dues_id;
  update dues_charges set status = 'paid', payment_id = new.id, paid_at = now() where id = c.id;
  insert into dues_payments (dues_id, user_id, receipt_no, total_kobo, payment_id)
  values (d.id, c.user_id, new_dues_receipt(d.receipt_prefix), new.amount_kobo, new.id)
  on conflict (dues_id, user_id) do nothing;
  -- (The receipt number stays in the app, never in a push.)
  perform notify_user(c.user_id, 'account', 'account', 'receipt', d.title || ' paid',
    'Your receipt is in the app, and your treasurer can see you’ve paid.', '/dues/' || d.id,
    p_dedupe => 'dues:' || c.id || ':paid');
  return null;
end $$;

create trigger payments_complete_dues after update of status on public.payments
  for each row when (new.purpose = 'dues' and new.status = 'success' and old.status is distinct from 'success')
  execute function public.complete_dues_payment();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Ticket holds while paying
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Would this booking's seats fit now, counting everyone else's tickets and live holds?
create function public.ticket_seats_free(p_ticket uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select (tt.quantity is null or t.qty + (
              select coalesce(sum(o.qty), 0) from tickets o
               where o.tier_id = t.tier_id and o.id <> t.id
                 and (o.status in ('valid', 'used') or (o.status = 'pending_payment' and o.hold_until > now()))) <= tt.quantity)
       and t.qty + (
              select coalesce(sum(o.qty), 0) from tickets o
               where o.event_id = t.event_id and o.id <> t.id
                 and (o.status in ('valid', 'used') or (o.status = 'pending_payment' and o.hold_until > now()))) <= e.capacity
      from tickets t
      join ticket_tiers tt on tt.id = t.tier_id
      join events e on e.id = t.event_id
     where t.id = p_ticket), false)
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Payments (replacing the earlier versions)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Creates the payment row for a Paystack reference, with the amount taken from the database.
-- Tickets: starting a payment keeps the seats for another hold window (up to three in all); a
-- booking whose hold ran out gets its seats back if they're still free. Service role only.
create or replace function public.create_payment(p_purpose public.payment_purpose, p_purpose_id uuid, p_reference text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  amount bigint;
  payer uuid;
  campus text;
  id uuid;
  t tickets%rowtype;
  e events%rowtype;
  w interval;
begin
  if p_purpose = 'order' then
    select total_kobo, buyer_id, campus_id into amount, payer, campus from orders where orders.id = p_purpose_id and status = 'pending_payment';
  elsif p_purpose = 'ticket' then
    -- The event's row first, as reserve_tickets locks it, so seat counts can't change underneath.
    select * into e from events where events.id = (select event_id from tickets where tickets.id = p_purpose_id) for update;
    select * into t from tickets where tickets.id = p_purpose_id and status = 'pending_payment' for update;
    if found then
      if e.status = 'cancelled' then raise exception 'event_cancelled'; end if;
      if e.status <> 'published' or e.starts_at + make_interval(mins => e.duration_min) <= now() then raise exception 'nothing_to_pay'; end if;
      w := ticket_hold_window(e.campus_id);
      if t.hold_until is null or t.hold_until > now() then
        update tickets set hold_until = greatest(coalesce(t.hold_until, now()), least(now() + w, t.bought_at + 3 * w))
         where tickets.id = t.id;
      elsif ticket_seats_free(t.id) then
        update tickets set hold_until = now() + w where tickets.id = t.id;
      else
        raise exception 'sold_out';
      end if;
      amount := t.total_kobo;
      payer := t.holder_id;
      campus := e.campus_id;
    end if;
  elsif p_purpose = 'dues' then
    select c.total_kobo, c.user_id, c.campus_id into amount, payer, campus from dues_charges c where c.id = p_purpose_id and c.status = 'pending';
  else
    raise exception 'not_supported_yet';
  end if;
  if amount is null then raise exception 'nothing_to_pay'; end if;
  insert into payments (campus_id, payer_id, purpose, purpose_id, reference, amount_kobo)
  values (campus, payer, p_purpose, p_purpose_id, p_reference, amount) returning payments.id into id;
  return id;
end $$;

-- paystack-initialize: checks the order, ticket or dues charge belongs to the signed-in user and is
-- waiting for payment, then creates the payment row with the amount from the database.
create or replace function public.start_payment(p_user uuid, p_purpose public.payment_purpose, p_purpose_id uuid, p_reference text)
returns table (payment_id uuid, amount_kobo bigint)
language plpgsql security definer set search_path = public as $$
declare owner uuid; pay_id uuid;
begin
  if p_purpose = 'order' then
    select buyer_id into owner from orders where id = p_purpose_id;
  elsif p_purpose = 'ticket' then
    select holder_id into owner from tickets where id = p_purpose_id;
  elsif p_purpose = 'dues' then
    select user_id into owner from dues_charges where id = p_purpose_id;
  else
    raise exception 'not_supported_yet';
  end if;
  if owner is null or owner <> p_user then raise exception 'not_yours'; end if;
  pay_id := create_payment(p_purpose, p_purpose_id, p_reference);   -- raises nothing_to_pay once paid
  return query select p.id, p.amount_kobo from payments p where p.id = pay_id;
end $$;

-- paystack-webhook (charge.success, after Verify Transaction) and paystack-verify call this with the
-- amount Paystack actually charged. Returns what happened; never raises for a known reference, so a
-- webhook is acknowledged once and not retried for three days.
--   recorded           paid: the order is placed (money in escrow), the ticket is valid or the dues are paid
--   duplicate          already recorded: nothing changes
--   amount_mismatch    Paystack charged a different amount: nothing is placed, the charge is refunded
--   duplicate_payment  the order, ticket or dues charge was already paid by another charge: this one is refunded
--   not_payable        no longer waiting for payment (an order declined, an event cancelled or over,
--                      a booking whose seats went to others): this charge is refunded
--   unknown_reference  not a Campus Hub payment
create or replace function public.charge_succeeded(p_reference text, p_amount_kobo bigint, p_raw jsonb default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  pay payments%rowtype;
  waiting boolean;
  paid_elsewhere boolean;
  t tickets%rowtype;
  e events%rowtype;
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
    select * into e from events where id = (select event_id from tickets where id = pay.purpose_id) for update;
    select * into t from tickets where id = pay.purpose_id for update;
    -- Still booked (inside its hold, or its seats are still free), for an event that's on and not over.
    waiting := t.status in ('pending_payment', 'expired') and e.status = 'published'
               and e.starts_at + make_interval(mins => e.duration_min) > now()
               and ((t.status = 'pending_payment' and t.hold_until > now()) or ticket_seats_free(t.id));
    if waiting and t.status = 'expired' then
      update tickets set status = 'pending_payment' where id = t.id;   -- record_payment makes it valid
    end if;
  elsif pay.purpose = 'dues' then
    select status = 'pending' into waiting from dues_charges where id = pay.purpose_id;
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

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Who may call what
-- ════════════════════════════════════════════════════════════════════════════════════════════

do $$
declare f text;
begin
  foreach f in array array[
    'public.new_dues_receipt(text)',
    'public.ticket_seats_free(uuid)',
    'public.create_payment(public.payment_purpose, uuid, text)',
    'public.start_payment(uuid, public.payment_purpose, uuid, text)',
    'public.charge_succeeded(text, bigint, jsonb)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
  foreach f in array array['public.dues_checkout(uuid)', 'public.dues_summary(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
