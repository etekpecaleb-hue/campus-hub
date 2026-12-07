-- Campus Hub · events and tickets engine.
--
--   • Organisers run their own events: drafts, ticket tiers with capacity and sale windows, editing,
--     publishing (optionally after the campus team's review) and a sales summary. Only an event's
--     organisers manage it; every write goes through the actions below.
--   • Unpaid bookings hold seats for a while (campuses.ticket_hold_minutes), then let them go.
--   • Signed passes the door checks offline: each event has an Ed25519 key pair derived from a
--     function secret (supabase/functions/ticket-pass). Only the public half is stored here.
--   • Check-in that is safe to repeat: every scan carries an id made on the door phone, so a scan
--     synced twice counts once; a second scan of a ticket is flagged, and so is a pass from before
--     a transfer.
--   • Passing a ticket to a friend, directly or with a claim link: the old QR stops opening the door
--     and both people are told.
--   • Cancelling an event refunds every paid ticket through the refund queue
--     (20261205100001_payments_gateway.sql: a ticket marked refunded queues its Paystack refund).
--
-- The app calls these only in live mode (src/lib/tickets); mock mode is the prototype as it was.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Settings and columns
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- How long an unpaid booking holds its seats, and whether new events wait for the campus team.
-- Both are the campus's decision: 20 minutes and no review are placeholders (supabase/README.md →
-- Events and tickets). A started payment extends the hold (create_payment, 20261207300002).
alter table public.campuses
  add column ticket_hold_minutes int not null default 20 check (ticket_hold_minutes between 5 and 120),
  add column events_need_review boolean not null default false;

alter table public.events
  -- Seeded and older events are on sale already; organisers' new events start as drafts.
  add column status        text not null default 'published' check (status in ('draft', 'review', 'published', 'cancelled')),
  -- Who runs it: a union, a member of staff, a community (club, association, department) or the campus team.
  add column host_kind     text check (host_kind in ('sug-ug', 'sug-pg', 'staff', 'community', 'campus')),
  add column department_id uuid references public.departments (id),
  -- The public half of the event's signing key (base64url, 32 bytes). The private half is derived
  -- inside the ticket-pass function and never stored.
  add column pass_key      text check (pass_key ~ '^[A-Za-z0-9_-]{43}$'),
  add column published_at  timestamptz,
  add column review_note   text,
  add column cancelled_at  timestamptz,
  add column cancel_reason text,
  add column updated_at    timestamptz not null default now();

alter table public.ticket_tiers
  add column sales_start   timestamptz,                -- null: on sale once the event is published
  add column sales_end     timestamptz,                -- null: until the event ends
  add column max_per_order int not null default 10 check (max_per_order between 1 and 10),
  add constraint ticket_tiers_sale_window check (sales_start is null or sales_end is null or sales_end > sales_start);

-- Tickets gain two endings: an unpaid hold that ran out (expired) and a free ticket or an unpaid
-- hold of a cancelled event (cancelled). Paid tickets of a cancelled event are refunded.
alter table public.tickets drop constraint tickets_status_check;
alter table public.tickets add constraint tickets_status_check
  check (status in ('pending_payment', 'valid', 'used', 'refunded', 'expired', 'cancelled'));
alter table public.tickets
  add column unit_price_kobo bigint,                   -- the tier's price when it was booked
  add column hold_until      timestamptz,              -- an unpaid booking stops holding seats then
  add column pass_serial     int not null default 1,   -- goes up on every transfer: older passes stop working
  add column checked_in_at   timestamptz,
  add column checked_in_by   uuid references public.profiles (id),
  add column updated_at      timestamptz not null default now();
update public.tickets set hold_until = bought_at + interval '20 minutes' where status = 'pending_payment';
update public.tickets t set unit_price_kobo = tt.price_kobo from public.ticket_tiers tt where tt.id = t.tier_id;
create index tickets_event_status_idx on public.tickets (event_id, status);
create index tickets_holder_bought_idx on public.tickets (holder_id, bought_at desc);
create index tickets_open_holds_idx on public.tickets (hold_until) where status = 'pending_payment';
create index tickets_event_updated_idx on public.tickets (event_id, updated_at);

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger tickets_touch before update on public.tickets for each row execute function public.touch_updated_at();
create trigger events_touch before update on public.events for each row execute function public.touch_updated_at();

-- ── Organisers ──────────────────────────────────────────────────────────────────────────────
-- Owners and managers run the event; door staff only check tickets in. The person who creates an
-- event is its owner. Unions, community admins and the campus team also run their events (below).
create table public.event_organisers (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  role     text not null check (role in ('owner', 'manager', 'door')),
  added_by uuid references public.profiles (id),
  added_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index event_organisers_user_idx on public.event_organisers (user_id);

-- ── Transfers ───────────────────────────────────────────────────────────────────────────────
-- Every move of a ticket from one person to another, readable by both (without the ticket's code).
create table public.ticket_transfers (
  id        bigserial primary key,
  ticket_id uuid not null references public.tickets (id) on delete cascade,
  from_user uuid not null references public.profiles (id),
  to_user   uuid not null references public.profiles (id),
  via       text not null check (via in ('direct', 'link')),
  moved_at  timestamptz not null default now()
);
create index ticket_transfers_from_idx on public.ticket_transfers (from_user, moved_at desc);
create index ticket_transfers_to_idx on public.ticket_transfers (to_user, moved_at desc);

-- A claim link: the holder shares it (WhatsApp, a chat), a friend opens it and the ticket moves to
-- them. Only the token's hash is kept; the token itself lives in the link. One open link per ticket.
create table public.ticket_offers (
  id           uuid primary key default gen_random_uuid(),
  ticket_id    uuid not null references public.tickets (id) on delete cascade,
  from_user    uuid not null references public.profiles (id),
  token_hash   text not null unique,
  pass_serial  int not null,                           -- for this pass only: a later transfer voids it
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  claimed_by   uuid references public.profiles (id),
  claimed_at   timestamptz,
  cancelled_at timestamptz
);
create index ticket_offers_ticket_idx on public.ticket_offers (ticket_id) where claimed_at is null and cancelled_at is null;

-- ── Check-in ────────────────────────────────────────────────────────────────────────────────
-- One row per scan at the door. The door phone makes the scan id, so syncing the same scan again
-- (an offline queue retried) never counts twice.
create table public.ticket_checkins (
  scan_id     uuid primary key,
  event_id    uuid not null references public.events (id) on delete cascade,
  ticket_id   uuid references public.tickets (id) on delete cascade,   -- null when the pass named no ticket we know
  pass_serial int,
  scanned_at  timestamptz not null,                    -- when the door scanned it (the phone's network time)
  synced_at   timestamptz not null default now(),
  scanned_by  uuid not null references public.profiles (id),
  device      text check (length(device) <= 64),       -- which door phone, to tell doors apart
  method      text not null check (method in ('qr', 'code')),
  offline     boolean not null default false,
  outcome     text not null check (outcome in ('admitted', 'duplicate', 'stale_pass', 'refunded', 'cancelled', 'not_paid', 'wrong_event', 'unknown')),
  first_scan  uuid references public.ticket_checkins (scan_id)   -- a duplicate: the scan that let them in
);
create index ticket_checkins_event_idx on public.ticket_checkins (event_id, scanned_at);
create index ticket_checkins_ticket_idx on public.ticket_checkins (ticket_id, scanned_at);

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Who may do what
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Who may host which kind of event. THE RULE TO CONFIRM with the university and the unions
-- (supabase/README.md → Events and tickets); it lives here only, so changing it is one migration:
--   sug-ug / sug-pg  the undergraduate or postgraduate union (role sug_ug / sug_pg)
--   staff            any verified member of staff (role staff), for their department
--   community        an admin of an Official (department, faculty) or Organization (club,
--                    association) community; Interest groups can't sell tickets
--   campus           the Campus Hub campus team (role ops)
create function public.can_host_event(p_host text, p_community uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(case p_host
    when 'sug-ug' then has_role('sug_ug')
    when 'sug-pg' then has_role('sug_pg')
    when 'staff' then has_role('staff')
    when 'community' then p_community is not null and is_community_admin(p_community)
      and exists (select 1 from communities c where c.id = p_community and c.campus_id = my_campus() and c.kind in ('Official', 'Organization'))
    when 'campus' then has_role('ops')
    else false
  end, false)
$$;

-- May I run this event: edit it and its tiers, see its sales, cancel it? Its creator and owners or
-- managers; for a union's event, anyone in that union's portal; for a community's event, its
-- admins; and the campus team, for every event on their campus.
create function public.can_manage_event(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from events e
     where e.id = p_event and e.campus_id = my_campus() and (
       e.created_by = auth.uid()
       or exists (select 1 from event_organisers o where o.event_id = e.id and o.user_id = auth.uid() and o.role in ('owner', 'manager'))
       or (e.host_kind = 'sug-ug' and has_role('sug_ug'))
       or (e.host_kind = 'sug-pg' and has_role('sug_pg'))
       or (e.community_id is not null and is_community_admin(e.community_id))
       or has_role('ops')
     )
  )
$$;

-- May I work the door: download the door list and check tickets in?
create function public.can_door_event(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select can_manage_event(p_event) or exists (
    select 1 from event_organisers o join events e on e.id = o.event_id
     where o.event_id = p_event and o.user_id = auth.uid() and o.role = 'door' and e.campus_id = my_campus()
  )
$$;

-- "Ada O.": how a holder appears on a pass and at the door.
create function public.person_short_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select btrim(first_name || ' ' || left(last_name, 1) || case when coalesce(last_name, '') <> '' then '.' else '' end)
    from profiles where id = p_user
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Row-level security
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Events on sale (and cancelled ones, so ticket holders see what happened) are public; drafts and
-- events in review only to their organisers. Organisers change events only through the actions
-- below, never with direct writes.
drop policy "anyone reads events" on public.events;
drop policy "hosts create events" on public.events;
drop policy "hosts edit events" on public.events;
create policy "anyone reads events on sale" on public.events for select to anon, authenticated
  using (status in ('published', 'cancelled') or can_door_event(id));

-- A tier is visible when its event is (the subquery applies the events policy).
drop policy "anyone reads ticket tiers" on public.ticket_tiers;
drop policy "hosts set ticket tiers" on public.ticket_tiers;
create policy "anyone reads tiers of visible events" on public.ticket_tiers for select to anon, authenticated
  using (exists (select 1 from events e where e.id = event_id));

-- Holders read their tickets; an event's organisers and door staff read its tickets. Someone who
-- passed a ticket on no longer reads it (its new code is the new holder's): ticket_transfers keeps
-- the record for both.
drop policy "holders and hosts read tickets" on public.tickets;
create policy "holders and organisers read tickets" on public.tickets for select to authenticated
  using (holder_id = auth.uid() or can_door_event(event_id));

alter table public.event_organisers enable row level security;
alter table public.ticket_transfers enable row level security;
alter table public.ticket_offers enable row level security;
alter table public.ticket_checkins enable row level security;
revoke all on public.event_organisers, public.ticket_transfers, public.ticket_offers, public.ticket_checkins from anon, authenticated;
grant select on public.event_organisers, public.ticket_transfers, public.ticket_checkins to authenticated;
create policy "organisers see their team" on public.event_organisers for select to authenticated
  using (user_id = auth.uid() or can_door_event(event_id));
create policy "both sides see a transfer" on public.ticket_transfers for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
create policy "door staff see their scans" on public.ticket_checkins for select to authenticated
  using (can_door_event(event_id));
-- ticket_offers: no policies. Offers are read and claimed only through the actions (by token).

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Seats, holds and codes
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.ticket_hold_window(p_campus text) returns interval
language sql stable set search_path = public as $$
  select make_interval(mins => coalesce((select ticket_hold_minutes from campuses where id = p_campus), 20))
$$;

-- Seats taken: tickets sold (valid or used) and unpaid bookings still inside their hold.
create function public.tier_seats_taken(p_tier uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0)::bigint from tickets
   where tier_id = p_tier and (status in ('valid', 'used') or (status = 'pending_payment' and hold_until > now()))
$$;
create function public.event_seats_taken(p_event uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0)::bigint from tickets
   where event_id = p_event and (status in ('valid', 'used') or (status = 'pending_payment' and hold_until > now()))
$$;

-- A code the door can type when a QR won't scan: "RSU-7Q4M-K92X" (no 0/O or 1/I, read out loud).
create function public.new_ticket_code(p_campus text) returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  prefix text;
  b bytea;
  c text;
begin
  select upper(regexp_replace(short_name, '[^A-Za-z0-9]', '', 'g')) into prefix from campuses where id = p_campus;
  loop
    b := gen_random_bytes(8);
    c := coalesce(nullif(prefix, ''), 'CH') || '-';
    for i in 0..7 loop
      c := c || substr(alphabet, get_byte(b, i) % 32 + 1, 1);
      if i = 3 then c := c || '-'; end if;
    end loop;
    exit when not exists (select 1 from tickets where code = c);
  end loop;
  return c;
end $$;

-- Unpaid bookings whose hold ran out let their seats go. Seats are already free the moment the hold
-- ends (every count above checks hold_until); this only tidies the status. Supabase Cron runs it
-- every minute (supabase/README.md → Events and tickets).
create function public.expire_ticket_holds() returns int
language sql security definer set search_path = public as $$
  with gone as (
    update tickets set status = 'expired' where status = 'pending_payment' and hold_until <= now() returning 1
  )
  select count(*)::int from gone
$$;

-- "Going" and "14 left" in the app: held bookings count only while their hold lasts.
create or replace function public.catalogue_event_counts(p_campus text)
returns table (event_id uuid, tier_id uuid, sold bigint, held bigint)
language sql stable security definer set search_path = public as $$
  select t.event_id, t.tier_id,
         coalesce(sum(t.qty) filter (where t.status in ('valid', 'used')), 0)::bigint,
         coalesce(sum(t.qty) filter (where t.status = 'pending_payment' and t.hold_until > now()), 0)::bigint
    from tickets t join events e on e.id = t.event_id
   where e.campus_id = p_campus
   group by t.event_id, t.tier_id
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Booking tickets
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Book tickets: the price comes from the tier; payment then makes the ticket valid. The event's row
-- is locked first, so two people booking the last seats at the same moment can't both get them.
create or replace function public.reserve_tickets(p_tier uuid, p_qty int) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  tier ticket_tiers%rowtype;
  e events%rowtype;
  c campuses%rowtype;
  id uuid;
  subtotal bigint;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not (has_role('student') or has_role('staff')) then raise exception 'verified_students_and_staff_only'; end if;
  select * into tier from ticket_tiers where ticket_tiers.id = p_tier;
  if not found then raise exception 'event_not_found'; end if;
  select * into e from events where events.id = tier.event_id for update;
  if not found or e.campus_id <> my_campus() then raise exception 'event_not_found'; end if;
  select * into c from campuses where campuses.id = e.campus_id;
  if c.paused then raise exception 'campus_paused: %', coalesce(c.pause_reason, ''); end if;
  if e.status = 'cancelled' then raise exception 'event_cancelled'; end if;
  if e.status <> 'published' then raise exception 'event_not_found'; end if;
  if e.starts_at + make_interval(mins => e.duration_min) <= now() then raise exception 'event_over'; end if;
  if tier.sales_start is not null and now() < tier.sales_start then raise exception 'sales_not_started'; end if;
  if tier.sales_end is not null and now() >= tier.sales_end then raise exception 'sales_ended'; end if;
  if p_qty is null or p_qty < 1 or p_qty > tier.max_per_order then raise exception 'bad_quantity'; end if;
  if tier.quantity is not null and tier_seats_taken(tier.id) + p_qty > tier.quantity then raise exception 'sold_out'; end if;
  if event_seats_taken(e.id) + p_qty > e.capacity then raise exception 'sold_out'; end if;

  subtotal := tier.price_kobo * p_qty;
  insert into tickets (event_id, tier_id, holder_id, qty, code, unit_price_kobo, total_kobo, status, hold_until)
  values (e.id, tier.id, auth.uid(), p_qty, new_ticket_code(e.campus_id), tier.price_kobo,
          subtotal + case when tier.price_kobo > 0 then service_fee_kobo(subtotal) else 0 end,
          case when tier.price_kobo = 0 then 'valid' else 'pending_payment' end,
          case when tier.price_kobo > 0 then now() + ticket_hold_window(e.campus_id) end)
  returning tickets.id into id;
  return id;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Organisers: creating and running events
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- The rules every event must keep, checked after each create or edit.
create function public.check_event_fields(e public.events) returns void
language plpgsql stable set search_path = public as $$
begin
  if length(btrim(coalesce(e.title, ''))) not between 4 and 80 then raise exception 'bad_title'; end if;
  if length(btrim(coalesce(e.venue, ''))) not between 3 and 80 then raise exception 'bad_venue'; end if;
  if e.capacity is null or e.capacity not between 1 and 50000 then raise exception 'bad_capacity'; end if;
  if e.duration_min is null or e.duration_min not between 15 and 10080 then raise exception 'bad_duration'; end if;
  if e.starts_at is null then raise exception 'bad_start'; end if;
  if e.starts_at > now() + interval '1 year' then raise exception 'too_far_ahead'; end if;
  if length(coalesce(e.about, '')) > 2000 then raise exception 'about_too_long'; end if;
  if coalesce(array_length(e.highlights, 1), 0) > 6 or exists (select 1 from unnest(e.highlights) h where length(h) > 120) then
    raise exception 'too_many_highlights';
  end if;
  if length(coalesce(e.dress_code, '')) > 60 or length(coalesce(e.emoji, '')) > 16 or length(coalesce(e.gradient, '')) > 24
     or length(coalesce(e.place_id, '')) > 64 then
    raise exception 'bad_detail';
  end if;
end $$;

create function public.jsonb_text_array(p jsonb) returns text[]
language sql immutable as $$
  select case when jsonb_typeof(p) = 'array' then array(select btrim(x) from jsonb_array_elements_text(p) x where btrim(x) <> '') end
$$;

-- Add or change one ticket tier. p: { id?, name, price_kobo, perks?, quantity?, sales_start?,
-- sales_end?, max_per_order? }. A tier can't drop below the tickets it has already sold or held.
create function public.save_ticket_tier(p_event uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  e events%rowtype;
  t ticket_tiers%rowtype;
  tier_id uuid := nullif(p ->> 'id', '')::uuid;
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_price bigint := coalesce((p ->> 'price_kobo')::bigint, 0);
  v_qty int := nullif(p ->> 'quantity', '')::int;
  v_start timestamptz := nullif(p ->> 'sales_start', '')::timestamptz;
  v_end timestamptz := nullif(p ->> 'sales_end', '')::timestamptz;
  v_max int := coalesce(nullif(p ->> 'max_per_order', '')::int, 10);
begin
  if not can_manage_event(p_event) then raise exception 'not_your_event'; end if;
  select * into e from events where id = p_event for update;
  if e.status = 'cancelled' then raise exception 'event_cancelled'; end if;
  if length(v_name) not between 1 and 40 then raise exception 'bad_tier_name'; end if;
  -- Free, or at least ₦100 (our own floor: a smaller ticket costs more in fees than it raises).
  if v_price < 0 or (v_price > 0 and v_price < 10000) or v_price > 100000000 then raise exception 'bad_price'; end if;
  if length(coalesce(p ->> 'perks', '')) > 120 then raise exception 'bad_perks'; end if;
  if v_qty is not null and v_qty not between 1 and e.capacity then raise exception 'bad_quantity'; end if;
  if v_max not between 1 and 10 then raise exception 'bad_max_per_order'; end if;
  if v_start is not null and v_end is not null and v_end <= v_start then raise exception 'bad_sale_window'; end if;
  if v_end is not null and v_end > e.starts_at + make_interval(mins => e.duration_min) then raise exception 'bad_sale_window'; end if;

  if tier_id is null then
    insert into ticket_tiers (event_id, name, price_kobo, perks, quantity, sales_start, sales_end, max_per_order, position)
    values (e.id, v_name, v_price, nullif(btrim(coalesce(p ->> 'perks', '')), ''), v_qty, v_start, v_end, v_max,
            coalesce((select max(position) + 1 from ticket_tiers where event_id = e.id), 0))
    returning id into tier_id;
  else
    select * into t from ticket_tiers where id = tier_id for update;
    if not found or t.event_id <> e.id then raise exception 'tier_not_found'; end if;
    if v_qty is not null and v_qty < tier_seats_taken(t.id) then raise exception 'below_sold'; end if;
    update ticket_tiers set name = v_name, price_kobo = v_price, perks = nullif(btrim(coalesce(p ->> 'perks', '')), ''),
           quantity = v_qty, sales_start = v_start, sales_end = v_end, max_per_order = v_max
     where id = t.id;
  end if;
  return tier_id;
end $$;

-- Create an event as a draft, with its tiers. p: { host, community_id?, title, category, starts_at,
-- duration_min, venue, place_id?, capacity, about?, highlights?, dress_code?, emoji?, gradient?,
-- tiers: [ … as save_ticket_tier … ] }. Cover photos wait for an events bucket (README).
create function public.create_event(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_host text := p ->> 'host';
  v_community uuid := nullif(p ->> 'community_id', '')::uuid;
  e events%rowtype;
  tier jsonb;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not can_host_event(v_host, v_community) then raise exception 'not_allowed_to_host'; end if;
  if jsonb_typeof(p -> 'tiers') is distinct from 'array' or jsonb_array_length(p -> 'tiers') not between 1 and 8 then
    raise exception 'tiers_required';
  end if;
  if coalesce(p ->> 'category', '') not in ('Social', 'Tech', 'Sports', 'Culture', 'Careers') then raise exception 'bad_category'; end if;

  insert into events (campus_id, title, category, host_id, community_id, host_kind, department_id, emoji, gradient,
                      starts_at, duration_min, venue, place_id, capacity, about, highlights, dress_code, created_by, status)
  values (my_campus(), btrim(p ->> 'title'), p ->> 'category', auth.uid(),
          case when v_host = 'community' then v_community end, v_host,
          case when v_host = 'staff' then (select department_id from staff_records where user_id = auth.uid()) end,
          nullif(p ->> 'emoji', ''), nullif(p ->> 'gradient', ''),
          (p ->> 'starts_at')::timestamptz, coalesce((p ->> 'duration_min')::int, 120), btrim(p ->> 'venue'),
          nullif(p ->> 'place_id', ''), (p ->> 'capacity')::int, nullif(btrim(coalesce(p ->> 'about', '')), ''),
          coalesce(jsonb_text_array(p -> 'highlights'), '{}'), nullif(btrim(coalesce(p ->> 'dress_code', '')), ''),
          auth.uid(), 'draft')
  returning * into e;
  perform check_event_fields(e);
  if e.starts_at <= now() then raise exception 'starts_in_the_past'; end if;
  insert into event_organisers (event_id, user_id, role, added_by) values (e.id, auth.uid(), 'owner', auth.uid());
  for tier in select * from jsonb_array_elements(p -> 'tiers') loop
    perform save_ticket_tier(e.id, tier - 'id');
  end loop;
  return e.id;
end $$;

-- Change an event's details. Only the fields given change. A new time or venue reaches every ticket
-- holder (notifications: events_queue_alerts).
create function public.update_event(p_event uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e events%rowtype;
begin
  if not can_manage_event(p_event) then raise exception 'not_your_event'; end if;
  select * into e from events where id = p_event for update;
  if e.status = 'cancelled' then raise exception 'event_cancelled'; end if;
  if e.starts_at + make_interval(mins => e.duration_min) <= now() then raise exception 'event_over'; end if;
  if p ? 'category' and coalesce(p ->> 'category', '') not in ('Social', 'Tech', 'Sports', 'Culture', 'Careers') then raise exception 'bad_category'; end if;

  update events set
    title        = case when p ? 'title' then btrim(p ->> 'title') else title end,
    category     = case when p ? 'category' then p ->> 'category' else category end,
    starts_at    = case when p ? 'starts_at' then (p ->> 'starts_at')::timestamptz else starts_at end,
    duration_min = case when p ? 'duration_min' then (p ->> 'duration_min')::int else duration_min end,
    venue        = case when p ? 'venue' then btrim(p ->> 'venue') else venue end,
    place_id     = case when p ? 'place_id' then nullif(p ->> 'place_id', '') else place_id end,
    capacity     = case when p ? 'capacity' then (p ->> 'capacity')::int else capacity end,
    about        = case when p ? 'about' then nullif(btrim(coalesce(p ->> 'about', '')), '') else about end,
    highlights   = case when p ? 'highlights' then coalesce(jsonb_text_array(p -> 'highlights'), '{}') else highlights end,
    dress_code   = case when p ? 'dress_code' then nullif(btrim(coalesce(p ->> 'dress_code', '')), '') else dress_code end,
    emoji        = case when p ? 'emoji' then nullif(p ->> 'emoji', '') else emoji end,
    gradient     = case when p ? 'gradient' then nullif(p ->> 'gradient', '') else gradient end
  where id = e.id
  returning * into e;
  perform check_event_fields(e);
  if p ? 'starts_at' and e.starts_at <= now() then raise exception 'starts_in_the_past'; end if;
  if e.capacity < event_seats_taken(e.id) then raise exception 'below_sold'; end if;
end $$;

-- Remove a tier nobody has booked.
create function public.remove_ticket_tier(p_tier uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t ticket_tiers%rowtype; e events%rowtype;
begin
  select * into t from ticket_tiers where id = p_tier;
  if not found or not can_manage_event(t.event_id) then raise exception 'not_your_event'; end if;
  select * into e from events where id = t.event_id for update;
  if exists (select 1 from tickets where tier_id = t.id) then raise exception 'tier_has_tickets'; end if;
  if e.status in ('published', 'review') and (select count(*) from ticket_tiers where event_id = e.id) <= 1 then
    raise exception 'last_tier';
  end if;
  delete from ticket_tiers where id = t.id;
end $$;

-- Put a draft on sale. Where the campus asks for it (campuses.events_need_review), it waits for the
-- campus team first; the team's own events go straight on sale. Returns the new status.
create function public.publish_event(p_event uuid) returns text
language plpgsql security definer set search_path = public as $$
declare e events%rowtype; needs_review boolean;
begin
  if not can_manage_event(p_event) then raise exception 'not_your_event'; end if;
  select * into e from events where id = p_event for update;
  if e.status in ('published', 'review') then return e.status; end if;
  if e.status = 'cancelled' then raise exception 'event_cancelled'; end if;
  if e.starts_at <= now() then raise exception 'starts_in_the_past'; end if;
  if not exists (select 1 from ticket_tiers where event_id = e.id) then raise exception 'tiers_required'; end if;
  select events_need_review into needs_review from campuses where id = e.campus_id;
  if needs_review and not has_role('ops') then
    update events set status = 'review', review_note = null where id = e.id;
    return 'review';
  end if;
  update events set status = 'published', published_at = now(), review_note = null where id = e.id;
  return 'published';
end $$;

-- The campus team approves an event (it goes on sale) or sends it back to its draft with a note.
create function public.review_event(p_event uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e events%rowtype;
begin
  select * into e from events where id = p_event for update;
  if not found or not has_role('ops') or e.campus_id <> my_campus() then raise exception 'team_only'; end if;
  if e.status <> 'review' then raise exception 'not_in_review'; end if;
  if not p_approve and length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'reason_required'; end if;
  update events set status = case when p_approve then 'published' else 'draft' end,
         published_at = case when p_approve then now() end,
         review_note = case when p_approve then null else btrim(p_note) end
   where id = e.id;
  -- Tell whoever made it, in the portal they made it in.
  if e.created_by is not null then
    perform notify_user(e.created_by, 'events', 'campus', case when p_approve then 'checkmark-circle' else 'create' end,
      case when p_approve then e.title || ' is on sale' else e.title || ' needs a change' end,
      case when p_approve then 'The campus team approved it. Students can book tickets now.' else btrim(p_note) end,
      '/organise/' || e.id,
      p_dedupe => 'event:' || e.id || case when p_approve then ':approved'
                                           else ':returned:' || (extract(epoch from clock_timestamp()) * 1000)::bigint end,
      p_portal => case when e.host_kind in ('sug-ug', 'sug-pg') then 'sug' when e.host_kind = 'staff' then 'staff' end);
  end if;
end $$;

-- Add someone to an event's team (manager or door), or change their role. Owners and the people
-- who run the event may; nobody removes the last owner.
create function public.add_event_organiser(p_event uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_manage_event(p_event) then raise exception 'not_your_event'; end if;
  if p_role not in ('manager', 'door') then raise exception 'bad_role'; end if;
  if not exists (select 1 from profiles p join events e on e.campus_id = p.campus_id where p.id = p_user and e.id = p_event) then
    raise exception 'not_on_this_campus';
  end if;
  if exists (select 1 from event_organisers where event_id = p_event and user_id = p_user and role = 'owner') then
    raise exception 'owner_stays_owner';
  end if;
  insert into event_organisers (event_id, user_id, role, added_by) values (p_event, p_user, p_role, auth.uid())
  on conflict (event_id, user_id) do update set role = excluded.role, added_by = excluded.added_by, added_at = now();
end $$;

create function public.remove_event_organiser(p_event uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_manage_event(p_event) then raise exception 'not_your_event'; end if;
  if exists (select 1 from event_organisers where event_id = p_event and user_id = p_user and role = 'owner') then
    raise exception 'owner_stays_owner';
  end if;
  delete from event_organisers where event_id = p_event and user_id = p_user;
end $$;

-- The events I run or work the door at (ended up to 30 days ago), soonest first, with their sales
-- at a glance (the organiser screens). Door staff see the counts, not the money.
create function public.organiser_events() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by starts_at), '[]'::jsonb) from (
    select e.starts_at, jsonb_build_object(
      'id', e.id, 'title', e.title, 'category', e.category, 'status', e.status, 'host_kind', e.host_kind,
      'starts_at', e.starts_at, 'duration_min', e.duration_min, 'venue', e.venue, 'capacity', e.capacity,
      'emoji', e.emoji, 'gradient', e.gradient, 'photo_url', e.photo_url, 'review_note', e.review_note,
      'cancel_reason', e.cancel_reason,
      'sold', coalesce((select sum(qty) from tickets t where t.event_id = e.id and t.status in ('valid', 'used')), 0),
      'held', coalesce((select sum(qty) from tickets t where t.event_id = e.id and t.status = 'pending_payment' and t.hold_until > now()), 0),
      'checked_in', coalesce((select sum(qty) from tickets t where t.event_id = e.id and t.status = 'used'), 0),
      'gross_kobo', case when m.manage then coalesce((
                      select sum(coalesce(t.unit_price_kobo, tt.price_kobo) * t.qty) from tickets t join ticket_tiers tt on tt.id = t.tier_id
                       where t.event_id = e.id and t.status in ('valid', 'used')), 0) end,
      'can_manage', m.manage
    ) as x
    from events e
    cross join lateral (select can_manage_event(e.id) as manage) m
    where e.campus_id = my_campus() and can_door_event(e.id)
      and e.starts_at + make_interval(mins => e.duration_min) > now() - interval '30 days'
  ) mine
$$;

-- One event's sales, tier by tier: sold, held, checked in, refunded and the money (organisers).
-- Gross is what buyers paid for the tickets themselves; the booking fee is Campus Hub's. commission_rate
-- is the stores' commission, reported for when events get one: whether organisers pay a commission is
-- still to be decided (supabase/README.md → Events and tickets).
create function public.event_sales(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e events%rowtype;
begin
  if not can_manage_event(p_event) then raise exception 'not_your_event'; end if;
  select * into e from events where id = p_event;
  return jsonb_build_object(
    'event_id', e.id, 'status', e.status, 'capacity', e.capacity, 'commission_rate', commission_rate(),
    'tiers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'price_kobo', s.price_kobo, 'perks', s.perks, 'quantity', s.quantity,
        'sales_start', s.sales_start, 'sales_end', s.sales_end, 'max_per_order', s.max_per_order, 'position', s.position,
        'sold', s.sold, 'held', s.held, 'checked_in', s.checked_in, 'refunded', s.refunded, 'gross_kobo', s.gross_kobo
      ) order by s.position, s.name)
      from (
        select tt.id, tt.name, tt.price_kobo, tt.perks, tt.quantity, tt.sales_start, tt.sales_end, tt.max_per_order, tt.position,
               coalesce(sum(t.qty) filter (where t.status in ('valid', 'used')), 0) as sold,
               coalesce(sum(t.qty) filter (where t.status = 'pending_payment' and t.hold_until > now()), 0) as held,
               coalesce(sum(t.qty) filter (where t.status = 'used'), 0) as checked_in,
               coalesce(sum(t.qty) filter (where t.status = 'refunded'), 0) as refunded,
               coalesce(sum(coalesce(t.unit_price_kobo, tt.price_kobo) * t.qty) filter (where t.status in ('valid', 'used')), 0) as gross_kobo
          from ticket_tiers tt left join tickets t on t.tier_id = tt.id
         where tt.event_id = e.id
         group by tt.id
      ) s
    ), '[]'::jsonb),
    'scans', jsonb_build_object(
      'total', (select count(*) from ticket_checkins where event_id = e.id),
      'duplicates', (select count(*) from ticket_checkins where event_id = e.id and outcome = 'duplicate'),
      'stale', (select count(*) from ticket_checkins where event_id = e.id and outcome = 'stale_pass'),
      'refused', (select count(*) from ticket_checkins where event_id = e.id and outcome not in ('admitted', 'duplicate', 'stale_pass'))
    )
  );
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Cancelling an event
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Paid tickets become refunded (the payments trigger queues each Paystack refund, reason
-- event_cancelled); free tickets and unpaid bookings become cancelled. Ticket holders hear about it
-- (queue_ticket_alerts), and so do people who only marked it as interesting. Organisers cancel
-- until the event ends; the campus team can cancel later too (a refund after a disaster).
create function public.cancel_event(p_event uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e events%rowtype;
  n_refunded int;
  n_cancelled int;
  refund_total bigint;
begin
  if not can_manage_event(p_event) then raise exception 'not_your_event'; end if;
  select * into e from events where id = p_event for update;
  if e.status = 'cancelled' then raise exception 'already_cancelled'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 200 then raise exception 'reason_required'; end if;
  if not has_role('ops') and e.starts_at + make_interval(mins => e.duration_min) <= now() then raise exception 'event_over'; end if;

  update events set status = 'cancelled', cancelled_at = now(), cancel_reason = btrim(p_reason) where id = e.id;
  update ticket_offers o set cancelled_at = now()
    from tickets t where t.id = o.ticket_id and t.event_id = e.id and o.claimed_at is null and o.cancelled_at is null;
  with r as (
    update tickets set status = 'refunded'
     where event_id = e.id and status in ('valid', 'used') and payment_id is not null
    returning total_kobo
  ) select count(*), coalesce(sum(total_kobo), 0) into n_refunded, refund_total from r;
  with c as (
    update tickets set status = 'cancelled' where event_id = e.id and status in ('valid', 'used', 'pending_payment') returning 1
  ) select count(*) into n_cancelled from c;

  perform notify_user(i.user_id, 'events', 'campus', 'close-circle', e.title || ' was cancelled', btrim(p_reason),
    '/event/' || e.id, p_dedupe => 'event:' || e.id || ':cancelled', p_photo => e.photo_url)
  from event_interest i
  where i.event_id = e.id and not exists (select 1 from tickets t where t.event_id = e.id and t.holder_id = i.user_id);

  return jsonb_build_object('refunded', n_refunded, 'cancelled', n_cancelled, 'refund_kobo', refund_total);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Passing a ticket on
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Moves a valid ticket from one person to another: a fresh code and the next pass serial, so the old
-- QR and the old code stop opening the door. Open claim links for it end. Tickets go only to verified
-- students and staff on the same campus (who could have booked it themselves), and transfers close
-- when the event starts, so door phones have the new pass before anyone arrives with it.
create function public.move_ticket(p_ticket uuid, p_from uuid, p_to uuid, p_via text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets%rowtype; e events%rowtype;
begin
  select * into t from tickets where id = p_ticket for update;
  if not found or t.holder_id is distinct from p_from then raise exception 'cannot_transfer'; end if;
  if t.status <> 'valid' then raise exception 'cannot_transfer'; end if;
  select * into e from events where id = t.event_id;
  if e.status = 'cancelled' then raise exception 'event_cancelled'; end if;
  if e.starts_at <= now() then raise exception 'transfers_closed'; end if;
  if p_to = p_from then raise exception 'cannot_transfer_to_yourself'; end if;
  if not exists (select 1 from profiles where id = p_to and campus_id = e.campus_id) then raise exception 'cannot_transfer'; end if;
  if not exists (select 1 from user_roles where user_id = p_to and campus_id = e.campus_id and role in ('student', 'staff')) then
    raise exception 'verified_students_and_staff_only';
  end if;
  update tickets set holder_id = p_to, transferred_from = p_from, code = new_ticket_code(e.campus_id), pass_serial = pass_serial + 1
   where id = t.id;
  update ticket_offers set cancelled_at = now() where ticket_id = t.id and claimed_at is null and cancelled_at is null;
  insert into ticket_transfers (ticket_id, from_user, to_user, via) values (t.id, p_from, p_to, p_via);
end $$;

-- Hand a valid ticket to a friend's account (once chats know their account id).
create or replace function public.transfer_ticket(p_ticket uuid, p_to uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  perform move_ticket(p_ticket, auth.uid(), p_to, 'direct');
end $$;

-- A claim link for my ticket. Returns the token for the link (shown once, never stored); any earlier
-- link for this ticket stops working. The link expires when the event starts, or after a week.
create function public.offer_ticket(p_ticket uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t tickets%rowtype; e events%rowtype; token text;
begin
  select * into t from tickets where id = p_ticket for update;
  if not found or t.holder_id is distinct from auth.uid() or t.status <> 'valid' then raise exception 'cannot_transfer'; end if;
  select * into e from events where id = t.event_id;
  if e.status = 'cancelled' then raise exception 'event_cancelled'; end if;
  if e.starts_at <= now() then raise exception 'transfers_closed'; end if;
  token := rtrim(translate(encode(gen_random_bytes(18), 'base64'), '+/', '-_'), '=');
  update ticket_offers set cancelled_at = now() where ticket_id = t.id and claimed_at is null and cancelled_at is null;
  insert into ticket_offers (ticket_id, from_user, token_hash, pass_serial, expires_at)
  values (t.id, auth.uid(), encode(digest(token, 'sha256'), 'hex'), t.pass_serial, least(e.starts_at, now() + interval '7 days'));
  return token;
end $$;

create function public.cancel_ticket_offer(p_ticket uuid) returns void
language sql security definer set search_path = public as $$
  update ticket_offers set cancelled_at = now()
   where ticket_id = p_ticket and from_user = auth.uid() and claimed_at is null and cancelled_at is null
$$;

-- What a claim link is for, before claiming it: the event, how many, from whom, and whether it is
-- still open. Signed-in people on the ticket's campus only.
create function public.ticket_offer(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare o ticket_offers%rowtype; t tickets%rowtype; e events%rowtype;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into o from ticket_offers where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if not found then raise exception 'offer_not_found'; end if;
  select * into t from tickets where id = o.ticket_id;
  select * into e from events where id = t.event_id;
  if e.campus_id <> my_campus() then raise exception 'offer_not_found'; end if;
  return jsonb_build_object(
    'state', case
      when o.claimed_at is not null then 'claimed'
      when o.cancelled_at is not null or t.pass_serial <> o.pass_serial or t.holder_id <> o.from_user then 'cancelled'
      when e.status = 'cancelled' then 'event_cancelled'
      when o.expires_at <= now() or e.starts_at <= now() then 'expired'
      when t.status <> 'valid' then 'cancelled'
      else 'open' end,
    'mine', o.from_user = auth.uid(),
    'claimed_by_me', o.claimed_by = auth.uid(),
    'ticket_id', case when o.claimed_by = auth.uid() then t.id end,
    'event_id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'duration_min', e.duration_min, 'venue', e.venue,
    'emoji', e.emoji, 'gradient', e.gradient, 'photo_url', e.photo_url,
    'qty', t.qty, 'tier', (select name from ticket_tiers where id = t.tier_id),
    'from', (select nullif(first_name, '') from profiles where id = o.from_user),
    'expires_at', o.expires_at);
end $$;

-- Claim a ticket from its link: it becomes mine, with a fresh pass. Returns the ticket's id.
create function public.claim_ticket(p_token text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare o ticket_offers%rowtype; t tickets%rowtype;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into o from ticket_offers where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if not found then raise exception 'offer_not_found'; end if;
  if o.claimed_at is not null then raise exception 'offer_used'; end if;
  if o.cancelled_at is not null then raise exception 'offer_cancelled'; end if;
  if o.expires_at <= now() then raise exception 'offer_expired'; end if;
  if o.from_user = auth.uid() then raise exception 'cannot_transfer_to_yourself'; end if;
  select * into t from tickets where id = o.ticket_id;
  if t.pass_serial <> o.pass_serial or t.holder_id <> o.from_user then raise exception 'offer_cancelled'; end if;
  perform move_ticket(t.id, o.from_user, auth.uid(), 'link');
  update ticket_offers set claimed_by = auth.uid(), claimed_at = now(), cancelled_at = null where id = o.id;
  return t.id;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Passes and the door
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- ticket-pass (as the signed-in holder): what goes into the signed pass. Only the holder, and only a
-- ticket that can still be shown at the door (valid, or used: the door then says it was scanned).
create function public.ticket_pass_claims(p_ticket uuid)
returns table (ticket_id uuid, event_id uuid, serial int, qty int, tier text, holder text, status text, pass_key text, ends_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare t tickets%rowtype; e events%rowtype;
begin
  select * into t from tickets where id = p_ticket;
  if not found or t.holder_id is distinct from auth.uid() then raise exception 'not_yours'; end if;
  if t.status not in ('valid', 'used') then raise exception 'not_valid'; end if;
  select * into e from events where id = t.event_id;
  if e.status <> 'published' then raise exception 'event_cancelled'; end if;
  return query select t.id, t.event_id, t.pass_serial, t.qty, (select name from ticket_tiers where id = t.tier_id),
    person_short_name(t.holder_id), t.status, e.pass_key, e.starts_at + make_interval(mins => e.duration_min);
end $$;

-- ticket-pass (service role): records the event's public key the first time. The key is derived from
-- the function secret, so the same event always gets the same key; a different one means the secret
-- changed (README → Events and tickets → rotating the pass secret).
create function public.set_event_pass_key(p_event uuid, p_key text) returns text
language plpgsql security definer set search_path = public as $$
declare current_key text;
begin
  select pass_key into current_key from events where id = p_event for update;
  if not found then raise exception 'event_not_found'; end if;
  if current_key is null then
    update events set pass_key = p_key where id = p_event;
    return p_key;
  end if;
  if current_key <> p_key then raise exception 'pass_key_mismatch'; end if;
  return current_key;
end $$;

-- What a door phone keeps for working offline: the event, its public key and every ticket (id, pass
-- serial, typed code, how many it admits, tier, holder, status). With p_since, only tickets changed
-- since then (the phone merges them); `next_since` overlaps a little so a slow transaction is never
-- missed.
create function public.door_kit(p_event uuid, p_since timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e events%rowtype;
begin
  if not can_door_event(p_event) then raise exception 'door_only'; end if;
  select * into e from events where id = p_event;
  return jsonb_build_object(
    'event', jsonb_build_object('id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'duration_min', e.duration_min,
                                'venue', e.venue, 'status', e.status, 'capacity', e.capacity, 'emoji', e.emoji, 'gradient', e.gradient),
    'pass_key', e.pass_key,
    'full', p_since is null,
    'next_since', now() - interval '2 minutes',
    'tickets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'serial', t.pass_serial, 'code', t.code, 'qty', t.qty, 'tier', tt.name,
        'holder', person_short_name(t.holder_id), 'status', t.status, 'checked_in_at', t.checked_in_at) order by t.updated_at)
      from tickets t join ticket_tiers tt on tt.id = t.tier_id
      where t.event_id = e.id and (p_since is null and t.status <> 'expired' or t.updated_at > p_since)
    ), '[]'::jsonb),
    'counts', jsonb_build_object(
      'admitted', coalesce((select sum(qty) from tickets where event_id = e.id and status = 'used'), 0),
      'expected', coalesce((select sum(qty) from tickets where event_id = e.id and status in ('valid', 'used')), 0)));
end $$;

-- One scan's result, as the door shows it. A ticket from another event says only that.
create function public.check_in_result(c public.ticket_checkins) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'scan_id', c.scan_id, 'outcome', c.outcome, 'ticket_id', case when c.outcome <> 'wrong_event' then c.ticket_id end,
    'scanned_at', c.scanned_at, 'offline', c.offline,
    'qty', case when c.outcome <> 'wrong_event' then t.qty end,
    'tier', case when c.outcome <> 'wrong_event' then tt.name end,
    'holder', case when c.outcome <> 'wrong_event' then person_short_name(t.holder_id) end,
    'first_scanned_at', f.scanned_at, 'first_device', f.device)
  from (select 1) one
  left join tickets t on t.id = c.ticket_id
  left join ticket_tiers tt on tt.id = t.tier_id
  left join ticket_checkins f on f.scan_id = c.first_scan
$$;

-- Check a ticket in. Safe to repeat: the same scan id always gets the same answer and is recorded
-- once. A second scan of a ticket that's already in is a duplicate (with when and where it was first
-- scanned); a pass from before a transfer is stale. Scans from an offline door arrive later with the
-- time they were made, and the earliest time is the one kept as the check-in.
create function public.check_in_ticket(
  p_event uuid, p_ticket uuid, p_serial int, p_scan uuid,
  p_scanned_at timestamptz default null, p_device text default null, p_method text default 'qr', p_offline boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_scan ticket_checkins%rowtype;
  t tickets%rowtype;
  found_ticket boolean;
  v_outcome text;
  v_first uuid;
  -- A door phone's clock can't put a scan in the future.
  v_at timestamptz := least(coalesce(p_scanned_at, now()), now());
begin
  if not can_door_event(p_event) then raise exception 'door_only'; end if;
  if p_scan is null then raise exception 'scan_id_required'; end if;
  if coalesce(p_method, '') not in ('qr', 'code') then raise exception 'bad_method'; end if;
  select * into v_scan from ticket_checkins where scan_id = p_scan;
  if found then
    if v_scan.event_id <> p_event then raise exception 'scan_id_reused'; end if;
    return check_in_result(v_scan);
  end if;

  select * into t from tickets where id = p_ticket for update;
  found_ticket := found;
  v_outcome := case
    when not found_ticket then 'unknown'
    when t.event_id <> p_event then 'wrong_event'
    when t.status = 'refunded' then 'refunded'
    when t.status in ('cancelled', 'expired') then 'cancelled'
    when t.status = 'pending_payment' then 'not_paid'
    when p_serial is not null and p_serial <> t.pass_serial then 'stale_pass'
    when t.status = 'used' then 'duplicate'
    else 'admitted' end;

  if v_outcome = 'admitted' then
    update tickets set status = 'used', checked_in_at = v_at, checked_in_by = auth.uid() where id = t.id;
  elsif v_outcome = 'duplicate' then
    select c.scan_id into v_first from ticket_checkins c where c.ticket_id = t.id and c.outcome = 'admitted' order by c.scanned_at limit 1;
    if t.checked_in_at is null or v_at < t.checked_in_at then update tickets set checked_in_at = v_at where id = t.id; end if;
  end if;

  -- (Another event's ticket isn't recorded against this one: its door learns nothing about it.)
  insert into ticket_checkins (scan_id, event_id, ticket_id, pass_serial, scanned_at, scanned_by, device, method, offline, outcome, first_scan)
  values (p_scan, p_event, case when found_ticket and v_outcome <> 'wrong_event' then t.id end, p_serial, v_at, auth.uid(),
          left(p_device, 64), p_method, coalesce(p_offline, false), v_outcome, v_first)
  returning * into v_scan;
  return check_in_result(v_scan);
end $$;

-- An offline door's queue, synced in one call: [{ scan_id, ticket_id, serial, scanned_at, device,
-- method }]. Scans are checked in the order they were made (so when two offline doors let the same
-- ticket in, the earlier scan is the admission); the results come back in the order sent.
create function public.check_in_tickets(p_event uuid, p_scans jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s record; results jsonb := '[]'::jsonb; ticket uuid;
begin
  if not can_door_event(p_event) then raise exception 'door_only'; end if;
  if jsonb_typeof(p_scans) is distinct from 'array' then raise exception 'bad_scans'; end if;
  if jsonb_array_length(p_scans) > 500 then raise exception 'too_many_scans'; end if;
  for s in
    select a.x, a.i from jsonb_array_elements(p_scans) with ordinality as a (x, i)
     order by nullif(a.x ->> 'scanned_at', '')::timestamptz nulls last, a.i
  loop
    ticket := case when (s.x ->> 'ticket_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (s.x ->> 'ticket_id')::uuid end;
    results := results || jsonb_build_array(check_in_ticket(
      p_event, ticket, nullif(s.x ->> 'serial', '')::int, (s.x ->> 'scan_id')::uuid,
      nullif(s.x ->> 'scanned_at', '')::timestamptz, s.x ->> 'device', coalesce(s.x ->> 'method', 'qr'), true)
      || jsonb_build_object('i', s.i));
  end loop;
  return (select coalesce(jsonb_agg(r - 'i' order by (r ->> 'i')::int), '[]'::jsonb) from jsonb_array_elements(results) r);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Ticket alerts (replaces the notifications migration's version)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- As before (booked, passed on, refunded), plus: the person who passed a ticket on hears about it
-- too, and a cancelled event says so — to the holder, and with the refund to whoever paid (a friend
-- who was given a ticket didn't pay for it).
create or replace function public.queue_ticket_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e events%rowtype;
  tz text;
  sender text;
  receiver text;
  payer uuid;
  booked boolean;
  passed boolean := false;
  refunded boolean := false;
  voided boolean := false;
begin
  select * into e from events where id = new.event_id;
  select time_zone into tz from campuses where id = e.campus_id;
  -- (OLD only exists for updates, so it's read only there.)
  if tg_op = 'INSERT' then
    booked := new.status = 'valid';
  else
    booked := new.status = 'valid' and old.status <> 'valid' and old.holder_id = new.holder_id;
    passed := new.status = 'valid' and new.holder_id is distinct from old.holder_id;
    refunded := new.status = 'refunded' and old.status in ('valid', 'used');
    voided := new.status = 'cancelled' and old.status in ('valid', 'used');
  end if;

  if booked then
    perform notify_user(new.holder_id, 'events', 'campus', 'ticket', 'You’re going to ' || e.title,
      new.qty || case when new.qty = 1 then ' ticket · ' else ' tickets · ' end || notify_when(e.starts_at, tz) || ' · ' || e.venue,
      '/ticket/' || new.id, p_dedupe => 'ticket:' || new.id || ':valid', p_ticket => new.id, p_photo => e.photo_url);
  end if;

  if passed then
    select nullif(first_name, '') into sender from profiles where id = coalesce(new.transferred_from, old.holder_id);
    select nullif(first_name, '') into receiver from profiles where id = new.holder_id;
    perform notify_user(new.holder_id, 'events', 'campus', 'ticket', coalesce(sender, 'A friend') || ' sent you a ticket',
      e.title || ' · ' || notify_when(e.starts_at, tz), '/ticket/' || new.id,
      p_dedupe => 'ticket:' || new.id || ':to:' || new.holder_id, p_ticket => new.id, p_photo => e.photo_url);
    perform notify_user(old.holder_id, 'events', 'campus', 'swap-horizontal', 'You sent your ticket to ' || coalesce(receiver, 'a friend'),
      e.title || ' · your old QR code no longer opens the door', '/tickets',
      p_dedupe => 'ticket:' || new.id || ':from:' || old.holder_id || ':' || new.pass_serial, p_ticket => new.id);
  end if;

  if refunded or voided then
    select payer_id into payer from payments where id = new.payment_id;
    if e.status = 'cancelled' then
      perform notify_user(new.holder_id, 'events', 'campus', 'close-circle', e.title || ' was cancelled',
        case when refunded and coalesce(payer, new.holder_id) = new.holder_id then 'Every naira is on its way back to you.'
             when refunded then 'Whoever paid for it gets every naira back.'
             else coalesce(nullif(e.cancel_reason, ''), 'The organiser called it off.') end,
        '/ticket/' || new.id, p_dedupe => 'ticket:' || new.id || ':refunded', p_ticket => new.id, p_photo => e.photo_url);
      if refunded and payer is not null and payer <> new.holder_id then
        perform notify_user(payer, 'events', 'campus', 'refresh-circle', 'Refund on its way for ' || e.title,
          'The event was cancelled, so every naira you paid is coming back to you.', '/tickets',
          p_dedupe => 'ticket:' || new.id || ':refund:' || payer);
      end if;
    elsif refunded then
      perform notify_user(new.holder_id, 'events', 'campus', 'refresh-circle', 'Your ticket for ' || e.title || ' was refunded',
        case when coalesce(payer, new.holder_id) = new.holder_id then 'Every naira is on its way back to you.'
             else 'Whoever paid for it gets every naira back.' end,
        '/tickets', p_dedupe => 'ticket:' || new.id || ':refunded', p_ticket => new.id);
      if payer is not null and payer <> new.holder_id then
        perform notify_user(payer, 'events', 'campus', 'refresh-circle', 'Refund on its way for ' || e.title,
          'Every naira you paid for the ticket is coming back to you.', '/tickets',
          p_dedupe => 'ticket:' || new.id || ':refund:' || payer);
      end if;
    end if;
  end if;
  return null;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Who may call what
-- ════════════════════════════════════════════════════════════════════════════════════════════

do $$
declare f text;
begin
  -- Internal helpers and server-only actions.
  foreach f in array array[
    'public.move_ticket(uuid, uuid, uuid, text)',
    'public.set_event_pass_key(uuid, text)',
    'public.expire_ticket_holds()',
    'public.check_event_fields(public.events)',
    'public.new_ticket_code(text)',
    'public.check_in_result(public.ticket_checkins)',
    'public.person_short_name(uuid)',
    'public.tier_seats_taken(uuid)',
    'public.event_seats_taken(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
  -- Signed-in actions (each checks who is asking).
  foreach f in array array[
    'public.create_event(jsonb)', 'public.update_event(uuid, jsonb)', 'public.save_ticket_tier(uuid, jsonb)',
    'public.remove_ticket_tier(uuid)', 'public.publish_event(uuid)', 'public.review_event(uuid, boolean, text)',
    'public.add_event_organiser(uuid, uuid, text)', 'public.remove_event_organiser(uuid, uuid)',
    'public.organiser_events()', 'public.event_sales(uuid)', 'public.cancel_event(uuid, text)',
    'public.offer_ticket(uuid)', 'public.cancel_ticket_offer(uuid)', 'public.ticket_offer(text)', 'public.claim_ticket(text)',
    'public.ticket_pass_claims(uuid)', 'public.door_kit(uuid, timestamptz)',
    'public.check_in_ticket(uuid, uuid, int, uuid, timestamptz, text, text, boolean)', 'public.check_in_tickets(uuid, jsonb)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
