-- Delivery dispatch: how a paid delivery finds its runner and reaches the door, live.
--
-- Builds on the delivery functions in 20261204000005_security.sql. The money rules don't change
-- (CLAUDE.md): Campus Hub pays the runner when the student confirms the delivery, a broken seal is
-- a full refund with no payout, and food and drinks only go with Trusted runners and above.
--
--   dispatch_settings      per-campus timings and job limits (the defaults are placeholders: the
--                          user's decision, see supabase/README.md → Delivery dispatch)
--   runner_state           a runner's private state: paused, online since, last seen
--   deliveries             one row per delivery: offered, ready, assigned, picked up, closed
--   delivery_log           what happened, for the Campus Hub team (seal mismatches, wrong codes,
--                          jobs taken back, escalations)
--   runner_declines        jobs a runner passed on, gave back or lost for not collecting in time
--
-- Offers open when the store accepts the order (the job alert in queue_order_alerts goes out then).
-- "auto" orders go to the first eligible runner who accepts; "choose" orders collect offers and the
-- student picks one (or the best one is picked when the window closes). dispatch_tick, run by
-- pg_cron, expires unpaid orders, picks for students who didn't choose, takes back jobs a runner
-- didn't collect in time, re-offers open jobs and escalates. The runner's live location goes over a
-- private Realtime broadcast channel, delivery:<order id>, and is never stored.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Settings
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- How long an unpaid order holds its stock. Placeholder default (the user's decision): long enough
-- for a bank transfer through Paystack. After it, dispatch_tick marks the order expired; a payment
-- that still arrives is refunded (charge_succeeded → not_payable).
alter table public.campuses
  add column order_hold_minutes int not null default 30 check (order_hold_minutes between 5 and 1440);

-- Every default here is a placeholder for the user to confirm (supabase/README.md → Delivery
-- dispatch). The app reads the runner's own limit from runner_me(), never a copy of max_jobs.
create table public.dispatch_settings (
  campus_id            text primary key references public.campuses (id) on delete cascade,
  choose_seconds       int not null default 60 check (choose_seconds between 15 and 600),       -- "let me choose": from the first offer
  pickup_minutes       int not null default 20 check (pickup_minutes between 5 and 120),        -- to collect a sealed bag, or the job goes back
  reoffer_minutes      int not null default 3 check (reoffer_minutes between 1 and 30),         -- between alerts for a job nobody took
  max_reoffers         int not null default 5 check (max_reoffers between 0 and 50),
  escalate_minutes     int not null default 10 check (escalate_minutes between 2 and 120),      -- no runner yet: tell the store and the team
  handover_attempts    int not null default 5 check (handover_attempts between 3 and 20),       -- wrong codes before the code stops working
  no_show_wait_minutes int not null default 10 check (no_show_wait_minutes between 2 and 60),   -- at the drop spot before reporting a no-show
  idle_offline_minutes int not null default 180 check (idle_offline_minutes between 15 and 1440), -- app silent this long: offline
  pause_after_refusals int not null default 2 check (pause_after_refusals between 0 and 10),    -- broken-seal refusals in 30 days (0 = never)
  max_jobs             jsonb not null default '{"new": 1, "trusted": 1, "gold": 2, "legend": 2}'
                       check (jsonb_typeof(max_jobs) = 'object'),
  updated_at           timestamptz not null default now()
);

insert into public.dispatch_settings (campus_id) select id from public.campuses on conflict do nothing;

create function public.dispatch_settings_for_campus() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into dispatch_settings (campus_id) values (new.id) on conflict do nothing;
  return null;
end $$;

create trigger campuses_dispatch_settings after insert on public.campuses
  for each row execute function public.dispatch_settings_for_campus();

-- Every campus has a row (above); a missing one is an operator's mistake worth a clear error.
create function public.dispatch_config(p_campus text) returns public.dispatch_settings
language plpgsql stable security definer set search_path = public as $$
declare s public.dispatch_settings;
begin
  select * into s from dispatch_settings where campus_id = p_campus;
  if not found then raise exception 'dispatch_settings_missing'; end if;
  return s;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Runners: online, offline, paused
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Private to the runner and the campus team (runners itself is readable across the campus).
create table public.runner_state (
  user_id       uuid primary key references public.runners (user_id) on delete cascade,
  paused_at     timestamptz,     -- no new jobs until the Campus Hub team reviews (ops_resume_runner)
  paused_reason text,
  online_since  timestamptz,
  seen_at       timestamptz      -- the runner app's last check-in; silent too long → offline
);

-- Deliveries a runner has now: assigned and not finished.
create function public.runner_jobs_count(p_runner uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from orders
   where runner_id = p_runner and fulfillment = 'delivery' and status in ('accepted', 'preparing', 'ready', 'on_the_way')
$$;

-- How many deliveries a runner's badge allows at once (dispatch_settings.max_jobs).
create function public.runner_job_limit(r public.runners) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(((dispatch_config(r.campus_id)).max_jobs ->> r.tier::text)::int, 1)
$$;

create function public.runner_paused(p_runner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from runner_state where user_id = p_runner and paused_at is not null)
$$;

-- Going online needs a verified, unpaused runner. A runner can't go offline with a bag (the
-- system can: a pause, the idle sweep). Going offline withdraws their open offers.
create function public.runners_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.active and not old.active then
    if runner_paused(new.user_id) then raise exception 'runner_paused'; end if;
    if new.verified_at is null then raise exception 'not_verified'; end if;
    insert into runner_state (user_id, online_since, seen_at) values (new.user_id, now(), now())
    on conflict (user_id) do update set online_since = now(), seen_at = now();
  elsif old.active and not new.active then
    if auth.uid() = new.user_id and runner_jobs_count(new.user_id) > 0 then raise exception 'finish_your_deliveries_first'; end if;
    update runner_state set online_since = null where user_id = new.user_id;
    delete from runner_offers ro using orders o
     where ro.runner_id = new.user_id and o.id = ro.order_id and o.runner_id is null;
  end if;
  return new;
end $$;

create trigger runners_guard before update of active on public.runners
  for each row execute function public.runners_guard();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Deliveries
-- ════════════════════════════════════════════════════════════════════════════════════════════

create table public.deliveries (
  order_id          uuid primary key references public.orders (id) on delete cascade,
  campus_id         text not null references public.campuses (id),
  opened_at         timestamptz not null default now(),  -- the store accepted: runners hear about the job
  ready_at          timestamptz,                         -- the store sealed the bag
  assigned_at       timestamptz,                         -- a runner has it
  picked_up_at      timestamptz,                         -- the runner scanned the seal at the store
  first_offer_at    timestamptz,                         -- "let me choose": the first runner offered (the window starts)
  last_offered_at   timestamptz not null default now(),  -- the last job alert
  reoffers          int not null default 0,
  escalated_at      timestamptz,
  handover_failures int not null default 0,              -- wrong codes typed by the runner
  no_show_at        timestamptz,                         -- the runner reported the student wasn't there
  closed_at         timestamptz                          -- delivered, refunded, cancelled
);
create index deliveries_open_idx on public.deliveries (campus_id) where closed_at is null;

create table public.delivery_log (
  id        bigserial primary key,
  order_id  uuid references public.orders (id) on delete cascade,
  runner_id uuid references public.runners (user_id) on delete set null,
  campus_id text not null references public.campuses (id),
  actor_id  uuid references public.profiles (id),
  event     text not null check (event in (
              'offered', 'reoffered', 'assigned', 'chosen', 'auto_picked', 'declined', 'withdrawn', 'released',
              'timed_out', 'pickup_seal_mismatch', 'resealed', 'arrived', 'door_seal_mismatch', 'wrong_bag',
              'wrong_code', 'code_locked', 'handover', 'no_show', 'escalated', 'runner_paused', 'runner_resumed')),
  detail    jsonb,
  at        timestamptz not null default now()
);
create index delivery_log_order_idx on public.delivery_log (order_id, at);
create index delivery_log_campus_idx on public.delivery_log (campus_id, at desc);

create table public.runner_declines (
  order_id  uuid not null references public.orders (id) on delete cascade,
  runner_id uuid not null references public.runners (user_id) on delete cascade,
  reason    text not null check (reason in ('not_for_me', 'released', 'timed_out')),
  at        timestamptz not null default now(),
  primary key (order_id, runner_id)
);

create function public.dispatch_log(p_order uuid, p_event text, p_runner uuid default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into delivery_log (order_id, runner_id, campus_id, actor_id, event, detail)
  select o.id, p_runner, o.campus_id, auth.uid(), p_event, p_detail from orders o where o.id = p_order;
end $$;

create function public.open_delivery(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into deliveries (order_id, campus_id)
  select id, campus_id from orders where id = p_order and fulfillment = 'delivery'
  on conflict (order_id) do nothing;
end $$;

-- Tells the campus team (ops portal).
create function public.notify_campus_team(p_campus text, p_title text, p_body text, p_dedupe text, p_order uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform notify_user(ur.user_id, 'orders', 'orders', 'alert-circle', p_title, p_body, '/ops',
    p_dedupe => p_dedupe, p_portal => 'ops', p_priority => 'urgent', p_order => p_order)
  from user_roles ur where ur.campus_id = p_campus and ur.role = 'ops';
end $$;

-- Keeps the delivery row in step with the order. Runs beside queue_order_alerts (notifications),
-- which already tells the runners online about a new job when the store accepts it.
create function public.dispatch_on_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cfg public.dispatch_settings;
  refusals int;
begin
  if new.fulfillment <> 'delivery' or new.status is not distinct from old.status then return null; end if;

  if new.status in ('accepted', 'preparing', 'ready', 'on_the_way') then perform open_delivery(new.id); end if;
  if new.status = 'ready' then
    update deliveries set ready_at = coalesce(ready_at, now()) where order_id = new.id;
  elsif new.status = 'on_the_way' then
    update deliveries set picked_up_at = coalesce(picked_up_at, now()) where order_id = new.id;
  elsif new.status in ('delivered', 'collected', 'refunded', 'cancelled', 'expired') then
    update deliveries set closed_at = coalesce(closed_at, now()) where order_id = new.id;
    delete from runner_offers where order_id = new.id;
  end if;

  -- Bags refused at the door for a broken seal: after pause_after_refusals of them in 30 days the
  -- runner is paused until the Campus Hub team reviews (one refusal alone could be a student's word).
  if new.status = 'refunded' and new.issue = 'seal_broken' and new.runner_id is not null then
    cfg := dispatch_config(new.campus_id);
    select count(*) into refusals from orders
     where runner_id = new.runner_id and status = 'refunded' and issue = 'seal_broken' and created_at > now() - interval '30 days';
    if cfg.pause_after_refusals > 0 and refusals >= cfg.pause_after_refusals and not runner_paused(new.runner_id) then
      insert into runner_state (user_id, paused_at, paused_reason) values (new.runner_id, now(), 'seal_refusals')
      on conflict (user_id) do update set paused_at = now(), paused_reason = 'seal_refusals';
      update runners set active = false where user_id = new.runner_id and active;
      perform dispatch_log(new.id, 'runner_paused', new.runner_id, jsonb_build_object('refusals', refusals));
      perform notify_user(new.runner_id, 'orders', 'orders', 'pause-circle', 'Your runner account is paused',
        'Bags you carried were refused for broken seals. The Campus Hub team will review the trips and get back to you.',
        '/runner', p_dedupe => 'runner:' || new.runner_id || ':paused:' || new.id, p_portal => 'runner', p_priority => 'urgent');
      perform notify_campus_team(new.campus_id, 'A runner was paused',
        refusals || ' bags they carried were refused for broken seals in 30 days. Review the trips.',
        'runner:' || new.runner_id || ':paused:' || new.id, new.id);
    end if;
  end if;
  return null;
end $$;

create trigger orders_dispatch after update of status on public.orders
  for each row execute function public.dispatch_on_status();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Offers and assignment
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Why this runner can't take this order right now (null: they can). The error codes match the
-- original runner_accept's.
create function public.dispatch_refusal(r public.runners, o public.orders) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if r.user_id is null or r.verified_at is null then return 'not_an_active_runner'; end if;
  if runner_paused(r.user_id) then return 'runner_paused'; end if;
  if not r.active then return 'not_an_active_runner'; end if;
  if o.id is null or o.campus_id <> r.campus_id or o.fulfillment <> 'delivery' then return 'not_available'; end if;
  if o.runner_id is not null or o.status not in ('accepted', 'preparing', 'ready') then return 'already_taken'; end if;
  if o.edible and r.tier = 'new' then return 'trusted_runners_only'; end if;
  if o.buyer_id = r.user_id then return 'cannot_deliver_own_order'; end if;
  if runner_jobs_count(r.user_id) >= runner_job_limit(r) then return 'job_limit_reached'; end if;
  return null;
end $$;

-- Gives the order to the runner (the caller has locked the runner's row, then the order's).
create function public.dispatch_assign(p_order uuid, p_runner uuid, p_how text) returns void
language plpgsql security definer set search_path = public as $$
declare r runners%rowtype;
begin
  update orders set runner_id = p_runner where id = p_order and runner_id is null;
  if not found then raise exception 'already_taken'; end if;
  perform open_delivery(p_order);
  update deliveries set assigned_at = now() where order_id = p_order;
  -- Runners who offered and weren't picked stop seeing the order (can_see_order).
  delete from runner_offers where order_id = p_order;
  delete from runner_declines where order_id = p_order and runner_id = p_runner;
  perform dispatch_log(p_order, p_how, p_runner);
  -- At their limit, the runner's other offers are withdrawn: nobody can pick them for a job they
  -- couldn't take.
  select * into r from runners where user_id = p_runner;
  if runner_jobs_count(p_runner) >= runner_job_limit(r) then
    delete from runner_offers ro using orders o
     where ro.runner_id = p_runner and o.id = ro.order_id and o.runner_id is null;
  end if;
end $$;

-- Tells the runners who could take the job now (online, allowed to carry it, under their limit,
-- and who haven't passed on it or offered already). Each round has its own alert.
create function public.dispatch_offer(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  wave int;
  store text;
  spot text;
begin
  select * into o from orders where id = p_order;
  if not found or o.runner_id is not null or o.status not in ('accepted', 'preparing', 'ready') then return; end if;
  select reoffers into wave from deliveries where order_id = p_order;
  select name into store from vendors where id = o.vendor_id;
  select label into spot from drop_spots where id = o.drop_spot_id;
  perform notify_user(rr.user_id, 'orders', 'orders', 'bicycle', 'Delivery job still open',
    coalesce(store, 'A store') || ' → ' || coalesce(spot, 'a drop spot') || ' · you earn ₦'
      || to_char(round(o.delivery_base_kobo * runner_share(rr.tier)) / 100.0, 'FM999,999,990'),
    '/runner', p_dedupe => 'order:' || o.id || ':job:' || coalesce(wave, 0), p_portal => 'runner', p_order => o.id)
  from runners rr
  where rr.campus_id = o.campus_id and rr.active and rr.verified_at is not null and not runner_paused(rr.user_id)
    and (not o.edible or rr.tier <> 'new') and rr.user_id <> o.buyer_id
    and not exists (select 1 from runner_declines x where x.order_id = o.id and x.runner_id = rr.user_id)
    and not exists (select 1 from runner_offers x where x.order_id = o.id and x.runner_id = rr.user_id)
    and runner_jobs_count(rr.user_id) < runner_job_limit(rr);
end $$;

-- Takes the job back from its runner before pickup (they gave it back, or didn't collect it in
-- time) and offers it again at once. The student no longer has to choose: the next runner wins.
create function public.dispatch_unassign(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order;
  if o.runner_id is null then return; end if;
  update orders set runner_id = null, runner_choice = 'auto' where id = o.id;
  update deliveries set assigned_at = null, reoffers = reoffers + 1, last_offered_at = now() where order_id = o.id;
  insert into runner_declines (order_id, runner_id, reason) values (o.id, o.runner_id, p_reason)
  on conflict (order_id, runner_id) do update set reason = excluded.reason, at = now();
  perform dispatch_log(o.id, p_reason, o.runner_id);
  perform notify_user(o.buyer_id, 'orders', 'orders', 'bicycle', 'Finding you another runner',
    o.code || ' · your runner couldn’t collect it, so it’s going to the next runner.', '/order/' || o.id,
    p_dedupe => 'order:' || o.id || ':reassign:' || o.runner_id, p_portal => o.buyer_kind, p_order => o.id);
  if p_reason = 'timed_out' then
    perform notify_user(o.runner_id, 'orders', 'orders', 'time', o.code || ' went to another runner',
      'It wasn’t collected in time after the store sealed it.', '/runner',
      p_dedupe => 'order:' || o.id || ':timed_out:' || o.runner_id, p_portal => 'runner', p_priority => 'urgent', p_order => o.id);
  end if;
  perform dispatch_offer(o.id);
end $$;

-- The offers a student can still pick from, best first: their favourites, then badge, rating,
-- fewer jobs in hand, and who offered first. Runners who went offline, were paused or reached
-- their limit since offering drop out.
create function public.ranked_offers(p_order uuid)
returns table (runner_id uuid, offered_at timestamptz, favourite boolean, place bigint)
language sql stable security definer set search_path = public as $$
  select ro.runner_id, ro.created_at, fr.runner_id is not null,
         row_number() over (order by fr.runner_id is not null desc,
                                     array_position(array['new', 'trusted', 'gold', 'legend']::public.badge_tier[], r.tier) desc,
                                     r.rating desc, runner_jobs_count(r.user_id), ro.created_at)
    from runner_offers ro
    join orders o on o.id = ro.order_id
    join runners r on r.user_id = ro.runner_id
    left join favourite_runners fr on fr.user_id = o.buyer_id and fr.runner_id = ro.runner_id
   where ro.order_id = p_order
     and r.active and r.verified_at is not null and not runner_paused(r.user_id)
     and (not o.edible or r.tier <> 'new')
     and runner_jobs_count(r.user_id) < runner_job_limit(r)
   order by 4
$$;

-- Picks for the student: the best offer gets the job ('assigned'). With no offers left the order
-- becomes "auto" and the next runner to accept gets it ('auto'). 'retry' when it changed meanwhile.
create function public.dispatch_autopick(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  best uuid;
  r runners%rowtype;
  o orders%rowtype;
begin
  select ro.runner_id into best from ranked_offers(p_order) ro order by ro.place limit 1;
  if best is null then
    update orders set runner_choice = 'auto' where id = p_order and runner_id is null;
    return 'auto';
  end if;
  -- The same lock order as runner_accept (runner, then order), so the two can't deadlock.
  select * into r from runners where user_id = best for update;
  select * into o from orders where id = p_order for update;
  if o.runner_id is not null then return 'assigned'; end if;
  if dispatch_refusal(r, o) is not null then return 'retry'; end if;
  perform dispatch_assign(o.id, best, 'auto_picked');
  return 'assigned';
end $$;

-- A runner takes a delivery: "auto" orders are theirs at once ('assigned'); "choose" orders get an
-- offer the student picks from ('offered'). Food and drinks need a Trusted runner or above, the
-- runner must be online and under their badge's job limit. Replaces the security migration's.
create or replace function public.runner_accept(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  r runners%rowtype;
  o orders%rowtype;
  why text;
begin
  -- The runner's row first, then the order's: one runner's accepts queue on their own row (two at
  -- once can't both slip under the job limit), and runners racing for one order queue on the
  -- order's row, so the first valid accept wins and the rest get already_taken.
  select * into r from runners where user_id = auth.uid() for update;
  if not found then raise exception 'not_an_active_runner'; end if;
  select * into o from orders where id = p_order for update;
  why := dispatch_refusal(r, o);
  if why is not null then raise exception '%', why; end if;
  if exists (select 1 from runner_declines where order_id = o.id and runner_id = r.user_id and reason = 'timed_out') then
    raise exception 'job_reassigned';
  end if;
  perform open_delivery(o.id);
  if o.runner_choice = 'choose' then
    insert into runner_offers (order_id, runner_id) values (o.id, r.user_id) on conflict do nothing;
    delete from runner_declines where order_id = o.id and runner_id = r.user_id;
    update deliveries set first_offer_at = coalesce(first_offer_at, now()) where order_id = o.id;
    perform dispatch_log(o.id, 'offered', r.user_id);
    return 'offered';
  end if;
  perform dispatch_assign(o.id, r.user_id, 'assigned');
  return 'assigned';
end $$;

-- The student picks one of the runners who offered. They must still be able to take it (online,
-- unpaused, under their limit). Replaces the security migration's.
create or replace function public.choose_runner(p_order uuid, p_runner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r runners%rowtype;
  o orders%rowtype;
begin
  select * into r from runners where user_id = p_runner for update;
  select * into o from orders where id = p_order for update;
  if o.id is null or o.buyer_id <> auth.uid() then raise exception 'not_your_order'; end if;
  if o.runner_id is not null then raise exception 'runner_already_chosen'; end if;
  if not exists (select 1 from runner_offers where order_id = o.id and runner_id = p_runner) then raise exception 'no_such_offer'; end if;
  if dispatch_refusal(r, o) is not null then raise exception 'runner_unavailable'; end if;
  perform dispatch_assign(o.id, p_runner, 'chosen');
end $$;

-- What the student sees while choosing: the offers (best first), when we'll pick for them, and the
-- server's clock. Once the window has closed it picks first, so the screen never waits for cron.
create function public.order_offers(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  d deliveries%rowtype;
  cfg public.dispatch_settings;
  offers jsonb;
begin
  select * into o from orders where id = p_order;
  if not found or o.buyer_id <> auth.uid() then raise exception 'not_your_order'; end if;
  cfg := dispatch_config(o.campus_id);
  select * into d from deliveries where order_id = o.id;
  if o.runner_id is null and o.runner_choice = 'choose' and o.status in ('accepted', 'preparing', 'ready')
     and d.first_offer_at is not null and d.first_offer_at + make_interval(secs => cfg.choose_seconds) <= now() then
    perform dispatch_autopick(o.id);
    select * into o from orders where id = p_order;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'runner_id', x.runner_id,
           'first_name', p.first_name,
           'last_name', left(coalesce(p.last_name, ''), 1),
           'avatar_url', p.avatar_url,
           'tier', r.tier,
           'rating', r.rating,
           'drops', r.drops,
           'incidents', r.incidents,
           'favourite', x.favourite,
           'offered_at', x.offered_at) order by x.place), '[]'::jsonb)
    into offers
    from ranked_offers(o.id) x
    join runners r on r.user_id = x.runner_id
    join profiles p on p.id = x.runner_id
   where o.runner_id is null and o.runner_choice = 'choose';
  return jsonb_build_object(
    'choice', o.runner_choice,
    'runner_id', o.runner_id,
    'status', o.status,
    'choose_by', case when d.first_offer_at is not null then d.first_offer_at + make_interval(secs => cfg.choose_seconds) end,
    'choose_seconds', cfg.choose_seconds,
    'now', now(),
    'offers', offers);
end $$;

-- "Pick for me": the best offer now, or, with none yet, the next runner who accepts.
create function public.pick_runner_for_me(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order;
  if not found or o.buyer_id <> auth.uid() then raise exception 'not_your_order'; end if;
  if o.runner_id is not null then return 'assigned'; end if;
  if o.fulfillment <> 'delivery' or o.status not in ('accepted', 'preparing', 'ready') then raise exception 'not_available'; end if;
  return dispatch_autopick(o.id);
end $$;

-- "Not for me": the job leaves the runner's board and they hear no more about it.
create function public.runner_decline(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  if not exists (select 1 from runners where user_id = auth.uid()) then raise exception 'not_a_runner'; end if;
  select * into o from orders where id = p_order;
  if not found or o.runner_id is not null or o.campus_id <> (select campus_id from runners where user_id = auth.uid()) then
    raise exception 'not_available';
  end if;
  insert into runner_declines (order_id, runner_id, reason) values (o.id, auth.uid(), 'not_for_me') on conflict do nothing;
  delete from runner_offers where order_id = o.id and runner_id = auth.uid();
  perform dispatch_log(o.id, 'declined', auth.uid());
end $$;

-- Takes back an offer on a "choose" order the student hasn't picked yet.
create function public.runner_withdraw_offer(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from runner_offers ro using orders o
   where ro.order_id = p_order and ro.runner_id = auth.uid() and o.id = ro.order_id and o.runner_id is null;
  if found then perform dispatch_log(p_order, 'withdrawn', auth.uid()); end if;
end $$;

-- The runner gives a job back before collecting it. It goes straight to the other runners.
create function public.runner_release(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.runner_id is distinct from auth.uid() then raise exception 'not_your_delivery'; end if;
  if o.status not in ('accepted', 'preparing', 'ready') then raise exception 'already_picked_up'; end if;
  perform dispatch_unassign(o.id, 'released');
end $$;

-- On or off duty. Rules in runners_guard (verified, not paused, no bag in hand to go offline).
create function public.runner_set_online(p_online boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare r runners%rowtype;
begin
  select * into r from runners where user_id = auth.uid() for update;
  if not found then raise exception 'not_a_runner'; end if;
  if r.active is distinct from p_online then update runners set active = p_online where user_id = r.user_id; end if;
  insert into runner_state (user_id, seen_at) values (r.user_id, now())
  on conflict (user_id) do update set seen_at = now();
  return p_online;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Seals: at the store and at the door
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- The runner scans the bag's seal at the store: a match starts the trip ('picked_up'). A mismatch
-- ('seal_mismatch') is logged and the store is told to check the bag; nothing else changes.
create function public.runner_scan_seal(p_order uuid, p_seal text) returns text
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  scanned text := upper(trim(coalesce(p_seal, '')));
begin
  select * into o from orders where id = p_order for update;
  if not found or o.runner_id is distinct from auth.uid() then raise exception 'not_your_delivery'; end if;
  if o.status <> 'ready' then raise exception 'not_ready'; end if;
  if upper(trim(o.seal_no)) is distinct from scanned then
    perform dispatch_log(o.id, 'pickup_seal_mismatch', o.runner_id, jsonb_build_object('scanned', left(scanned, 40)));
    perform notify_user(vm.user_id, 'orders', 'orders', 'alert-circle', 'Check the bag for ' || o.code,
      'The runner’s scan didn’t match the seal you recorded. Hand over the right bag, or seal it again.', '/business',
      p_dedupe => 'order:' || o.id || ':pickup_mismatch:' || md5(scanned), p_portal => 'vendor', p_priority => 'urgent', p_order => o.id)
    from vendor_members vm where vm.vendor_id = o.vendor_id;
    return 'seal_mismatch';
  end if;
  update orders set status = 'on_the_way' where id = o.id;
  perform log_order(o.id, 'on_the_way');
  perform notify(o.buyer_id, 'orders', 'bicycle-outline', o.code || ' is on the way', null, '/order/' || o.id);
  return 'picked_up';
end $$;

-- The original: raises seal_mismatch instead of returning it (the runner app calls runner_scan_seal).
create or replace function public.runner_pickup(p_order uuid, p_seal text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if runner_scan_seal(p_order, p_seal) <> 'picked_up' then raise exception 'seal_mismatch'; end if;
end $$;

-- The store seals the bag again (a new seal number) before the runner leaves with it.
create function public.vendor_reseal(p_order uuid, p_seal text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select * into o from orders where id = p_order for update;
  if not found or not is_vendor_member(o.vendor_id) then raise exception 'not_your_order'; end if;
  if o.fulfillment <> 'delivery' or o.status <> 'ready' then raise exception 'not_ready'; end if;
  if coalesce(trim(p_seal), '') = '' then raise exception 'seal_required'; end if;
  update orders set seal_no = trim(p_seal) where id = o.id;
  perform dispatch_log(o.id, 'resealed', o.runner_id);
  if o.runner_id is not null then
    perform notify_user(o.runner_id, 'orders', 'orders', 'shield-checkmark', o.code || ' has a new seal',
      'The store sealed the bag again. Scan the new seal to collect it.', '/runner',
      p_dedupe => 'order:' || o.id || ':resealed:' || md5(trim(p_seal)), p_portal => 'runner', p_priority => 'urgent', p_order => o.id);
  end if;
end $$;

-- The runner is at the drop spot. The student is told (no codes, no seal numbers).
create function public.runner_arrived(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  spot text;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.runner_id is distinct from auth.uid() then raise exception 'not_your_delivery'; end if;
  if o.status <> 'on_the_way' then raise exception 'not_on_the_way'; end if;
  if o.arrived_at is not null then return; end if;
  update orders set arrived_at = now() where id = o.id;
  select label into spot from drop_spots where id = o.drop_spot_id;
  perform dispatch_log(o.id, 'arrived', o.runner_id);
  perform notify_user(o.buyer_id, 'orders', 'orders', 'location', 'Your runner is here',
    coalesce(spot, 'At your drop spot') || ' · check the seal on ' || o.code || ', then scan it.', '/order/' || o.id,
    p_dedupe => 'order:' || o.id || ':arrived', p_portal => o.buyer_kind, p_priority => 'critical', p_order => o.id);
end $$;

-- Completes a delivery: the money leaves escrow (the store, the runner's badge share, Campus Hub).
create function public.finish_delivery(p_order uuid, p_how text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  update orders set status = 'delivered', arrived_at = coalesce(arrived_at, now()) where id = p_order returning * into o;
  perform log_order(o.id, 'delivered');
  perform release_escrow(o);
  perform dispatch_log(o.id, 'handover', o.runner_id, jsonb_build_object('by', p_how));
  perform notify_user(o.runner_id, 'orders', 'orders', 'cash', 'Paid for ' || o.code,
    case when p_how = 'seal' then 'The student confirmed the seal.' else 'The student gave you their code.' end, '/runner',
    p_dedupe => 'order:' || o.id || ':paid', p_portal => 'runner', p_order => o.id);
end $$;

-- The student scans the seal at the door. 'delivered' pays everyone. 'wrong_bag': it's the seal of
-- another bag this runner is carrying (nothing changes; the runner hands over the right one).
-- 'mismatch': logged, and the app offers refuse_delivery (full refund, no payout).
create function public.door_scan(p_order uuid, p_seal text) returns text
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  scanned text := upper(trim(coalesce(p_seal, '')));
  other boolean;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.buyer_id <> auth.uid() then raise exception 'not_your_order'; end if;
  if o.status <> 'on_the_way' then raise exception 'not_on_the_way'; end if;
  if scanned <> '' and upper(trim(o.seal_no)) = scanned then
    perform finish_delivery(o.id, 'seal');
    return 'delivered';
  end if;
  select exists (select 1 from orders x where x.runner_id = o.runner_id and x.id <> o.id and x.status = 'on_the_way'
                 and upper(trim(x.seal_no)) = scanned) into other;
  perform dispatch_log(o.id, case when other then 'wrong_bag' else 'door_seal_mismatch' end, o.runner_id,
    jsonb_build_object('scanned', left(scanned, 40)));
  return case when other then 'wrong_bag' else 'mismatch' end;
end $$;

-- The code fallback: the student's phone can't scan, so they check the seal by eye and tell the
-- runner their code. After handover_attempts wrong codes it stops working ('locked'): the student
-- has to scan the seal.
create function public.runner_handover(p_order uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  d deliveries%rowtype;
  cfg public.dispatch_settings;
  real_code text;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.runner_id is distinct from auth.uid() then raise exception 'not_your_delivery'; end if;
  if o.status <> 'on_the_way' then raise exception 'not_on_the_way'; end if;
  perform open_delivery(o.id);
  select * into d from deliveries where order_id = o.id for update;
  cfg := dispatch_config(o.campus_id);
  if d.handover_failures >= cfg.handover_attempts then return 'locked'; end if;
  select pickup_code into real_code from order_secrets where order_id = o.id;
  if real_code is null or real_code <> trim(coalesce(p_code, '')) then
    update deliveries set handover_failures = handover_failures + 1 where order_id = o.id returning * into d;
    perform dispatch_log(o.id, 'wrong_code', o.runner_id, jsonb_build_object('attempt', d.handover_failures));
    if d.handover_failures >= cfg.handover_attempts then
      perform dispatch_log(o.id, 'code_locked', o.runner_id);
      perform notify_user(o.buyer_id, 'orders', 'orders', 'shield-checkmark', 'Scan the seal to finish ' || o.code,
        'Too many wrong codes were tried, so the code no longer works. Check the seal on the bag, then scan it.',
        '/order/' || o.id, p_dedupe => 'order:' || o.id || ':code_locked', p_portal => o.buyer_kind, p_priority => 'critical', p_order => o.id);
      return 'locked';
    end if;
    return 'wrong_code';
  end if;
  perform finish_delivery(o.id, 'code');
  return 'delivered';
end $$;

-- The student isn't at the drop spot after no_show_wait_minutes. Recorded and the student and the
-- team are told; no money moves and the job stays open (what a no-show costs is the user's decision).
create function public.runner_report_no_show(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  cfg public.dispatch_settings;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.runner_id is distinct from auth.uid() then raise exception 'not_your_delivery'; end if;
  if o.status <> 'on_the_way' or o.arrived_at is null then raise exception 'not_arrived'; end if;
  cfg := dispatch_config(o.campus_id);
  if o.arrived_at + make_interval(mins => cfg.no_show_wait_minutes) > now() then raise exception 'keep_waiting'; end if;
  update deliveries set no_show_at = coalesce(no_show_at, now()) where order_id = o.id;
  perform dispatch_log(o.id, 'no_show', o.runner_id);
  perform notify_user(o.buyer_id, 'orders', 'orders', 'time', 'Your runner couldn’t find you',
    o.code || ' · they waited ' || cfg.no_show_wait_minutes || ' minutes at the drop spot. Open the order or get help.',
    '/order/' || o.id, p_dedupe => 'order:' || o.id || ':no_show', p_portal => o.buyer_kind, p_priority => 'critical', p_order => o.id);
  perform notify_campus_team(o.campus_id, 'No-show on ' || o.code,
    'The runner waited ' || cfg.no_show_wait_minutes || ' minutes at the drop spot. Settle the order.', 'order:' || o.id || ':no_show', o.id);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- What the runner app reads
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- The signed-in runner: badge, limits and state.
create function public.runner_me()
returns table (user_id uuid, first_name text, last_name text, avatar_url text, tier public.badge_tier, rating numeric,
               drops int, incidents int, active boolean, verified boolean, paused boolean, paused_reason text,
               job_limit int, jobs int, share numeric, online_since timestamptz)
language sql stable security definer set search_path = public as $$
  select r.user_id, p.first_name, left(coalesce(p.last_name, ''), 1), p.avatar_url, r.tier, r.rating, r.drops, r.incidents,
         r.active, r.verified_at is not null, s.paused_at is not null, s.paused_reason,
         runner_job_limit(r), runner_jobs_count(r.user_id), runner_share(r.tier), s.online_since
    from runners r
    join profiles p on p.id = r.user_id
    left join runner_state s on s.user_id = r.user_id
   where r.user_id = auth.uid()
$$;

-- Jobs the runner could take: no buyer names, just the store, the drop spot, what they earn.
-- Calling it is the app's check-in (runner_state.seen_at).
create function public.runner_board()
returns table (order_id uuid, code text, status public.order_status, runner_choice text, offered boolean,
               vendor_id uuid, vendor_name text, vendor_place_id text, vendor_location text,
               drop_spot_id text, drop_label text, drop_detail text, drop_place_id text,
               items int, edible boolean, pay_kobo bigint, opened_at timestamptz, ready_at timestamptz)
language sql security definer set search_path = public as $$
  with me as (
    insert into runner_state (user_id, seen_at)
    select r.user_id, now() from runners r where r.user_id = auth.uid()
    on conflict (user_id) do update set seen_at = now()
    returning user_id
  )
  select o.id, o.code, o.status, o.runner_choice, exists (select 1 from runner_offers ro where ro.order_id = o.id and ro.runner_id = r.user_id),
         v.id, v.name, v.place_id, v.location, d.id, d.label, d.detail, d.place_id,
         (select coalesce(sum(l.qty), 0)::int from order_lines l where l.order_id = o.id),
         o.edible, round(o.delivery_base_kobo * runner_share(r.tier))::bigint, dl.opened_at, dl.ready_at
    from me
    join runners r on r.user_id = me.user_id
    join orders o on o.campus_id = r.campus_id
    join vendors v on v.id = o.vendor_id
    left join drop_spots d on d.id = o.drop_spot_id
    left join deliveries dl on dl.order_id = o.id
   where r.verified_at is not null
     and o.fulfillment = 'delivery' and o.runner_id is null and o.status in ('accepted', 'preparing', 'ready')
     and o.buyer_id <> r.user_id
     and (not o.edible or r.tier <> 'new')
     and not exists (select 1 from runner_declines x where x.order_id = o.id and x.runner_id = r.user_id)
   order by o.status = 'ready' desc, dl.opened_at nulls last
   limit 30
$$;

-- The runner's deliveries in hand, and those that ended in the last 15 minutes (so the app can say
-- "paid" or "refused"). The seal number is the store's, to check the bag against at the counter.
create function public.runner_jobs()
returns table (order_id uuid, code text, status public.order_status, edible boolean,
               vendor_id uuid, vendor_name text, vendor_place_id text, vendor_location text,
               drop_spot_id text, drop_label text, drop_detail text, drop_place_id text,
               buyer_name text, items jsonb, pay_kobo bigint, seal_no text, issue text,
               assigned_at timestamptz, ready_at timestamptz, picked_up_at timestamptz, arrived_at timestamptz,
               collect_by timestamptz, no_show_after timestamptz, handover_locked boolean, closed_at timestamptz, paid_kobo bigint)
language sql stable security definer set search_path = public as $$
  select o.id, o.code, o.status, o.edible,
         v.id, v.name, v.place_id, v.location, d.id, d.label, d.detail, d.place_id,
         trim(coalesce(b.first_name, '') || ' ' || coalesce(left(b.last_name, 1) || '.', '')),
         (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'emoji', l.emoji, 'qty', l.qty) order by l.line_no), '[]'::jsonb)
            from order_lines l where l.order_id = o.id),
         round(o.delivery_base_kobo * runner_share(r.tier))::bigint, o.seal_no, o.issue,
         dl.assigned_at, dl.ready_at, dl.picked_up_at, o.arrived_at,
         case when o.status = 'ready' then greatest(dl.assigned_at, dl.ready_at) + make_interval(mins => cfg.pickup_minutes) end,
         case when o.arrived_at is not null then o.arrived_at + make_interval(mins => cfg.no_show_wait_minutes) end,
         coalesce(dl.handover_failures, 0) >= cfg.handover_attempts,
         dl.closed_at,
         (select sum(le.amount_kobo)::bigint from ledger_entries le
           where le.order_id = o.id and le.account = 'runner' and le.party_id = r.user_id and le.kind = 'release')
    from runners r
    cross join lateral dispatch_config(r.campus_id) cfg
    join orders o on o.runner_id = r.user_id and o.fulfillment = 'delivery'
    join vendors v on v.id = o.vendor_id
    left join drop_spots d on d.id = o.drop_spot_id
    left join profiles b on b.id = o.buyer_id
    left join deliveries dl on dl.order_id = o.id
   where r.user_id = auth.uid()
     and (o.status in ('accepted', 'preparing', 'ready', 'on_the_way') or dl.closed_at > now() - interval '15 minutes')
   order by o.status = 'on_the_way' desc, dl.assigned_at
$$;

-- Finished deliveries: what each paid (nothing for a refused bag).
create function public.runner_history(p_days int default 7)
returns table (order_id uuid, code text, vendor_name text, drop_label text, amount_kobo bigint, kind text, at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, o.code, v.name, d.label,
         coalesce((select sum(le.amount_kobo)::bigint from ledger_entries le
                    where le.order_id = o.id and le.account = 'runner' and le.party_id = o.runner_id and le.kind = 'release'), 0),
         case when o.status = 'delivered' then 'drop' else 'refused' end,
         coalesce(dl.closed_at, o.created_at)
    from orders o
    join vendors v on v.id = o.vendor_id
    left join drop_spots d on d.id = o.drop_spot_id
    left join deliveries dl on dl.order_id = o.id
   where o.runner_id = auth.uid() and o.status in ('delivered', 'refunded')
     and coalesce(dl.closed_at, o.created_at) > now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90))
   order by coalesce(dl.closed_at, o.created_at) desc
   limit 200
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- The campus team
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.ops_pause_runner(p_runner uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_ops() then raise exception 'ops_only'; end if;
  if not exists (select 1 from runners where user_id = p_runner and campus_id = my_campus()) then raise exception 'not_found'; end if;
  insert into runner_state (user_id, paused_at, paused_reason) values (p_runner, now(), coalesce(nullif(trim(p_reason), ''), 'review'))
  on conflict (user_id) do update set paused_at = now(), paused_reason = excluded.paused_reason;
  update runners set active = false where user_id = p_runner and active;
  insert into delivery_log (runner_id, campus_id, actor_id, event, detail)
  values (p_runner, my_campus(), auth.uid(), 'runner_paused', jsonb_build_object('reason', p_reason));
end $$;

-- After review: confirmed (a real integrity incident) drops the runner to New, off food and drinks
-- (data/runners: badgeFor), and counts the incident. Either way they can go online again.
create function public.ops_resume_runner(p_runner uuid, p_confirmed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_ops() then raise exception 'ops_only'; end if;
  if not exists (select 1 from runners where user_id = p_runner and campus_id = my_campus()) then raise exception 'not_found'; end if;
  update runner_state set paused_at = null, paused_reason = null where user_id = p_runner;
  if p_confirmed then
    update runners set tier = 'new', incidents = incidents + 1 where user_id = p_runner;
  end if;
  insert into delivery_log (runner_id, campus_id, actor_id, event, detail)
  values (p_runner, my_campus(), auth.uid(), 'runner_resumed', jsonb_build_object('confirmed', p_confirmed));
  perform notify_user(p_runner, 'orders', 'orders', 'play-circle', 'You can take jobs again',
    case when p_confirmed then 'The team reviewed your trips. Your badge is back to New while you rebuild it.'
         else 'The team reviewed your trips. Thanks for waiting.' end,
    '/runner', p_dedupe => 'runner:' || p_runner || ':resumed:' || extract(epoch from now())::bigint, p_portal => 'runner');
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Timers: dispatch_tick, every 30 seconds by pg_cron (supabase/README.md → Delivery dispatch)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- One pass over every open delivery (or one campus's). Each order is handled on its own, so one
-- that fails is logged and skipped, not the whole pass. Returns what it did.
create function public.dispatch_tick(p_campus text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  rec record;
  o orders%rowtype;
  n_expired int := 0;
  n_picked int := 0;
  n_taken_back int := 0;
  n_reoffered int := 0;
  n_escalated int := 0;
  n_offline int := 0;
begin
  -- Unpaid orders past their hold expire: their stock is free again. A payment that still arrives
  -- is refunded (charge_succeeded → not_payable).
  for rec in
    select x.id from orders x join campuses c on c.id = x.campus_id
     where x.status = 'pending_payment' and (p_campus is null or x.campus_id = p_campus)
       and x.created_at < now() - make_interval(mins => c.order_hold_minutes)
  loop
    update orders set status = 'expired' where id = rec.id and status = 'pending_payment';
    if found then
      insert into order_events (order_id, status) values (rec.id, 'expired');
      n_expired := n_expired + 1;
    end if;
  end loop;

  -- "Let me choose" windows that closed: the best offer gets the job.
  for rec in
    select dl.order_id from deliveries dl
      join orders x on x.id = dl.order_id
      join dispatch_settings s on s.campus_id = x.campus_id
     where dl.closed_at is null and (p_campus is null or x.campus_id = p_campus)
       and x.runner_id is null and x.runner_choice = 'choose' and x.status in ('accepted', 'preparing', 'ready')
       and dl.first_offer_at is not null and dl.first_offer_at + make_interval(secs => s.choose_seconds) <= now()
  loop
    begin
      if dispatch_autopick(rec.order_id) = 'assigned' then n_picked := n_picked + 1; end if;
    exception when others then
      raise warning 'dispatch_tick: autopick % failed: %', rec.order_id, sqlerrm;
    end;
  end loop;

  -- Sealed bags not collected in time go back to the other runners.
  for rec in
    select dl.order_id from deliveries dl
      join orders x on x.id = dl.order_id
      join dispatch_settings s on s.campus_id = x.campus_id
     where dl.closed_at is null and (p_campus is null or x.campus_id = p_campus)
       and x.runner_id is not null and x.status = 'ready' and dl.picked_up_at is null
       and greatest(dl.assigned_at, dl.ready_at) + make_interval(mins => s.pickup_minutes) < now()
  loop
    begin
      select * into o from orders where id = rec.order_id for update;
      if o.status = 'ready' and o.runner_id is not null then
        perform dispatch_unassign(o.id, 'timed_out');
        n_taken_back := n_taken_back + 1;
      end if;
    exception when others then
      raise warning 'dispatch_tick: take back % failed: %', rec.order_id, sqlerrm;
    end;
  end loop;

  -- Jobs nobody has taken: tell the runners online again, a few times.
  for rec in
    select dl.order_id from deliveries dl
      join orders x on x.id = dl.order_id
      join dispatch_settings s on s.campus_id = x.campus_id
     where dl.closed_at is null and (p_campus is null or x.campus_id = p_campus)
       and x.runner_id is null and x.status in ('accepted', 'preparing', 'ready')
       and dl.last_offered_at + make_interval(mins => s.reoffer_minutes) <= now()
       and dl.reoffers < s.max_reoffers
  loop
    begin
      update deliveries set reoffers = reoffers + 1, last_offered_at = now() where order_id = rec.order_id;
      perform dispatch_offer(rec.order_id);
      perform dispatch_log(rec.order_id, 'reoffered');
      n_reoffered := n_reoffered + 1;
    exception when others then
      raise warning 'dispatch_tick: re-offer % failed: %', rec.order_id, sqlerrm;
    end;
  end loop;

  -- Still no runner after escalate_minutes: the store and the campus team hear about it, once.
  for rec in
    select dl.order_id, x.code, x.vendor_id, x.campus_id from deliveries dl
      join orders x on x.id = dl.order_id
      join dispatch_settings s on s.campus_id = x.campus_id
     where dl.closed_at is null and (p_campus is null or x.campus_id = p_campus)
       and x.runner_id is null and x.status in ('accepted', 'preparing', 'ready')
       and dl.escalated_at is null and dl.opened_at + make_interval(mins => s.escalate_minutes) <= now()
  loop
    begin
      update deliveries set escalated_at = now() where order_id = rec.order_id;
      perform notify_user(vm.user_id, 'orders', 'orders', 'alert-circle', 'No runner yet for ' || rec.code,
        'We’re still looking for a runner. The Campus Hub team has been told.', '/business',
        p_dedupe => 'order:' || rec.order_id || ':escalated', p_portal => 'vendor', p_priority => 'urgent', p_order => rec.order_id)
      from vendor_members vm where vm.vendor_id = rec.vendor_id;
      perform notify_campus_team(rec.campus_id, 'No runner for ' || rec.code,
        'Nobody has taken this delivery yet.', 'order:' || rec.order_id || ':escalated', rec.order_id);
      perform dispatch_log(rec.order_id, 'escalated');
      n_escalated := n_escalated + 1;
    exception when others then
      raise warning 'dispatch_tick: escalate % failed: %', rec.order_id, sqlerrm;
    end;
  end loop;

  -- Runners whose app went quiet go offline (never with a bag in hand). Runners who have never
  -- checked in through runner_set_online or runner_board are left alone.
  for rec in
    select r.user_id from runners r
      join runner_state st on st.user_id = r.user_id
      join dispatch_settings s on s.campus_id = r.campus_id
     where r.active and (p_campus is null or r.campus_id = p_campus)
       and coalesce(st.seen_at, st.online_since) < now() - make_interval(mins => s.idle_offline_minutes)
       and runner_jobs_count(r.user_id) = 0
  loop
    begin
      update runners set active = false where user_id = rec.user_id;
      n_offline := n_offline + 1;
    exception when others then
      raise warning 'dispatch_tick: offline % failed: %', rec.user_id, sqlerrm;
    end;
  end loop;

  return jsonb_build_object('expired', n_expired, 'picked', n_picked, 'taken_back', n_taken_back,
                            'reoffered', n_reoffered, 'escalated', n_escalated, 'offline', n_offline);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Unpaid orders hold stock (campuses.order_hold_minutes)
-- ════════════════════════════════════════════════════════════════════════════════════════════

create index order_lines_product_idx on public.order_lines (product_id) where product_id is not null;
create index orders_unpaid_idx on public.orders (created_at) where status = 'pending_payment';

-- A counted item can only go into an order while stock minus what unpaid orders hold covers it.
-- The product row is locked, so two checkouts for the last one can't both pass.
create function public.hold_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p products%rowtype;
  held int;
  hold_minutes int;
begin
  if new.product_id is null then return new; end if;
  select * into p from products where id = new.product_id for update;
  if not found or p.stock is null then return new; end if;
  select c.order_hold_minutes into hold_minutes from orders o join campuses c on c.id = o.campus_id where o.id = new.order_id;
  select coalesce(sum(l.qty), 0) into held
    from order_lines l join orders o on o.id = l.order_id
   where l.product_id = p.id and o.status = 'pending_payment'
     and o.created_at > now() - make_interval(mins => coalesce(hold_minutes, 30));
  if p.stock - held < new.qty then raise exception 'not_enough_stock: %', p.name; end if;
  return new;
end $$;

create trigger order_lines_hold_stock before insert on public.order_lines
  for each row execute function public.hold_stock();

-- A payment that lands after its order's hold ran out (before dispatch_tick expired it) still goes
-- through: refusing it would lose the webhook. If the last one was sold meanwhile, stock stops at
-- zero instead of failing the payment, and the store can decline (a full refund).
create function public.clamp_stock() returns trigger
language plpgsql as $$
begin
  if new.stock is not null and new.stock < 0 then
    raise warning 'stock oversold: product % by %', new.id, -new.stock;
    new.stock := 0;
    new.sold_out := true;
  end if;
  return new;
end $$;

create trigger products_clamp_stock before update of stock on public.products
  for each row execute function public.clamp_stock();

-- No new payment for an order whose hold has run out: the buyer places it again.
create function public.refuse_expired_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o orders%rowtype;
  hold_minutes int;
begin
  if new.purpose <> 'order' then return new; end if;
  select * into o from orders where id = new.purpose_id;
  select order_hold_minutes into hold_minutes from campuses where id = o.campus_id;
  if o.status = 'expired' or (o.status = 'pending_payment' and o.created_at < now() - make_interval(mins => coalesce(hold_minutes, 30))) then
    raise exception 'order_expired';
  end if;
  return new;
end $$;

create trigger payments_refuse_expired before insert on public.payments
  for each row execute function public.refuse_expired_payment();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Live location: Realtime broadcast on the private channel delivery:<order id>
-- ════════════════════════════════════════════════════════════════════════════════════════════
-- The runner sends their position while the job is theirs; the buyer (and the runner) receive it.
-- Broadcast messages aren't stored, so the location exists only on the two phones. Realtime checks
-- these policies when a phone joins the channel (and again when its token refreshes).

create function public.delivery_topic_order(p_topic text) returns uuid
language sql immutable as $$
  select case when p_topic ~ '^delivery:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then substring(p_topic from 10)::uuid end
$$;

create function public.can_share_delivery_location(p_topic text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from orders o where o.id = delivery_topic_order(p_topic) and o.runner_id = auth.uid()
                   and o.fulfillment = 'delivery' and o.status in ('accepted', 'preparing', 'ready', 'on_the_way'))
$$;

create function public.can_follow_delivery(p_topic text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from orders o where o.id = delivery_topic_order(p_topic)
                   and (o.buyer_id = auth.uid() or o.runner_id = auth.uid()) and o.runner_id is not null
                   and o.fulfillment = 'delivery' and o.status in ('accepted', 'preparing', 'ready', 'on_the_way'))
$$;

-- Creates (or recreates) the policies on realtime.messages. Runs below when Realtime is there; if
-- it wasn't when this migration ran, run `select public.install_location_policies();` once.
create function public.install_location_policies() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if to_regclass('realtime.messages') is null then return false; end if;
  execute 'drop policy if exists "delivery runner shares location" on realtime.messages';
  execute 'drop policy if exists "delivery parties follow location" on realtime.messages';
  execute $p$create policy "delivery runner shares location" on realtime.messages for insert to authenticated
    with check (realtime.messages.extension = 'broadcast' and public.can_share_delivery_location(realtime.topic()))$p$;
  execute $p$create policy "delivery parties follow location" on realtime.messages for select to authenticated
    using (realtime.messages.extension = 'broadcast' and public.can_follow_delivery(realtime.topic()))$p$;
  return true;
end $$;

select public.install_location_policies();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Row-level security and grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

alter table public.dispatch_settings enable row level security;
alter table public.runner_state enable row level security;
alter table public.deliveries enable row level security;
alter table public.delivery_log enable row level security;
alter table public.runner_declines enable row level security;

create policy "campus reads dispatch settings" on public.dispatch_settings for select to authenticated using (campus_id = my_campus());
create policy "team tunes dispatch" on public.dispatch_settings for update to authenticated
  using (is_ops() and campus_id = my_campus()) with check (is_ops() and campus_id = my_campus());
create policy "runner and team read runner state" on public.runner_state for select to authenticated
  using (user_id = auth.uid() or (is_ops() and exists (select 1 from runners r where r.user_id = runner_state.user_id and r.campus_id = my_campus())));
create policy "parties read deliveries" on public.deliveries for select to authenticated using (can_see_order(order_id));
create policy "team reads the delivery log" on public.delivery_log for select to authenticated using (is_ops() and campus_id = my_campus());
create policy "runner reads own declines" on public.runner_declines for select to authenticated using (runner_id = auth.uid());

revoke all on public.dispatch_settings, public.runner_state, public.deliveries, public.delivery_log, public.runner_declines from anon, authenticated;
grant select on public.dispatch_settings to authenticated;
grant update (choose_seconds, pickup_minutes, reoffer_minutes, max_reoffers, escalate_minutes, handover_attempts,
              no_show_wait_minutes, idle_offline_minutes, pause_after_refusals, max_jobs, updated_at) on public.dispatch_settings to authenticated;
grant select on public.runner_state, public.deliveries, public.delivery_log, public.runner_declines to authenticated;

do $$
declare f text;
begin
  -- Inside the database only (triggers and the functions above).
  foreach f in array array[
    'public.dispatch_settings_for_campus()',
    'public.dispatch_config(text)',
    'public.runner_jobs_count(uuid)',
    'public.runner_job_limit(public.runners)',
    'public.runner_paused(uuid)',
    'public.runners_guard()',
    'public.dispatch_log(uuid, text, uuid, jsonb)',
    'public.open_delivery(uuid)',
    'public.notify_campus_team(text, text, text, text, uuid)',
    'public.dispatch_on_status()',
    'public.dispatch_refusal(public.runners, public.orders)',
    'public.dispatch_assign(uuid, uuid, text)',
    'public.dispatch_offer(uuid)',
    'public.dispatch_unassign(uuid, text)',
    'public.ranked_offers(uuid)',
    'public.dispatch_autopick(uuid)',
    'public.finish_delivery(uuid, text)',
    'public.hold_stock()',
    'public.clamp_stock()',
    'public.refuse_expired_payment()',
    'public.install_location_policies()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;

  -- pg_cron (service role) only.
  execute 'revoke execute on function public.dispatch_tick(text) from public, anon, authenticated';
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.dispatch_tick(text) to service_role';
  end if;

  -- Signed-in people; each function checks who may do what.
  foreach f in array array[
    'public.order_offers(uuid)',
    'public.pick_runner_for_me(uuid)',
    'public.runner_decline(uuid)',
    'public.runner_withdraw_offer(uuid)',
    'public.runner_release(uuid)',
    'public.runner_set_online(boolean)',
    'public.runner_scan_seal(uuid, text)',
    'public.vendor_reseal(uuid, text)',
    'public.runner_arrived(uuid)',
    'public.door_scan(uuid, text)',
    'public.runner_handover(uuid, text)',
    'public.runner_report_no_show(uuid)',
    'public.runner_me()',
    'public.runner_board()',
    'public.runner_jobs()',
    'public.runner_history(int)',
    'public.ops_pause_runner(uuid, text)',
    'public.ops_resume_runner(uuid, boolean)',
    -- Realtime evaluates the location policies as the person joining the channel.
    'public.delivery_topic_order(text)',
    'public.can_share_delivery_location(text)',
    'public.can_follow_delivery(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
