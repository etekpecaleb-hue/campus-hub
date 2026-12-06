-- Campus Hub · the catalogue served from the database: the Market's departments and shelves, the
-- storefront fields the app shows, opening hours that hold at order time, and ticket counts.
--
-- The sample stores and events are seeded from the app's own sample data with fixed ids
-- (`npm run seed:build` → supabase/seeds/, ids in src/lib/catalogue/ids.generated.ts).
-- Who may edit what is unchanged (20261204000005_security.sql): owners and managers run the store
-- (details, hours, sections), the kitchen keeps the menu and stock, the cashier handles orders.

-- ── The Market's departments and shared shelves (src/data/vendors.ts → categories) ──────────────
create table public.market_departments (
  id       public.store_category primary key,
  label    text not null,                        -- 'Phones'
  title    text not null,                        -- 'Phones & accessories'
  emoji    text,
  kind     text not null check (kind in ('menu', 'shelf')),   -- menu: store-first; shelf: product-first
  position int not null default 0
);

create table public.market_shelves (
  id         text primary key,                   -- 'food.rice', 'phones.chargers'
  department public.store_category not null references public.market_departments (id),
  label      text not null,
  position   int not null default 0,
  check (id like department::text || '.%')
);

-- Every store section sits on a real shelf: that is how its products reach the Market.
alter table public.product_sections
  add constraint product_sections_shelf_fkey foreign key (shelf) references public.market_shelves (id) on update cascade;

alter table public.market_departments enable row level security;
alter table public.market_shelves enable row level security;
revoke all on public.market_departments, public.market_shelves from anon, authenticated;
grant select on public.market_departments, public.market_shelves to anon, authenticated;
create policy "anyone reads the market departments" on public.market_departments for select to anon, authenticated using (true);
create policy "anyone reads the market shelves" on public.market_shelves for select to anon, authenticated using (true);

-- ── Storefront fields the app shows ─────────────────────────────────────────────────────────
alter table public.vendors
  add column delivery_mins int not null default 25 check (delivery_mins >= 0),  -- typical time to the door
  add column promo         text,                                                -- 'Free delivery on orders above ₦5,000'
  add column gradient      text,                                                -- the tile behind a missing photo
  add column position      int not null default 0;                              -- order in lists (lower first)

alter table public.events add column gradient text;
-- Events the campus team seeds have no creator; a host who creates one is still recorded
-- (the insert policy requires created_by = auth.uid()).
alter table public.events alter column created_by drop not null;

alter table public.ticket_tiers add column position int not null default 0;

-- Owners and managers edit their storefront, not the marks Campus Hub gives it: no rating, review
-- count, verification, name, address on the platform (slug), department or campus from the phone.
revoke update on public.vendors from authenticated;
grant update (tagline, emoji, cover_url, gradient, place_id, location, delivery_fee_kobo, free_delivery_over_kobo,
  offers_pickup, offers_delivery, prep_min, prep_max, delivery_mins, is_open, busy, promo) on public.vendors to authenticated;

-- A product sits in one of its own store's sections, and a section never moves to another store.
create function public.product_section_same_store() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.section_id is not null
     and not exists (select 1 from product_sections s where s.id = new.section_id and s.vendor_id = new.vendor_id) then
    raise exception 'section_not_in_this_store';
  end if;
  return new;
end $$;
create trigger products_section_same_store before insert or update of section_id, vendor_id on public.products
  for each row execute function public.product_section_same_store();

create function public.section_keeps_its_store() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.vendor_id <> old.vendor_id then raise exception 'section_store_is_fixed'; end if;
  return new;
end $$;
create trigger product_sections_keep_store before update of vendor_id on public.product_sections
  for each row execute function public.section_keeps_its_store();

-- ── Opening hours hold at order time ────────────────────────────────────────────────────────
-- Is the store open at this moment, by its weekly hours in the campus time zone? Same rules as
-- lib/hours.ts: closed days have no row, 00:00–24:00 is all day, and a closing time at or before
-- the opening time runs past midnight. A store with no hours at all is not limited by them.
create function public.vendor_open_at(p_vendor uuid, p_at timestamptz default now()) returns boolean
language sql stable set search_path = public as $$
  with local as (
    select extract(dow from p_at at time zone c.time_zone)::int as dow, (p_at at time zone c.time_zone)::time as tod
      from vendors v join campuses c on c.id = v.campus_id
     where v.id = p_vendor
  )
  select not exists (select 1 from vendor_hours where vendor_id = p_vendor)
      or exists (
        select 1 from vendor_hours h, local l
         where h.vendor_id = p_vendor and (
           (h.weekday = l.dow and h.closes > h.opens and l.tod >= h.opens and l.tod < h.closes)
           or (h.weekday = l.dow and h.closes <= h.opens and l.tod >= h.opens)
           or (h.weekday = (l.dow + 6) % 7 and h.closes <= h.opens and l.tod < h.closes)
         )
      )
$$;

-- ASAP orders need the store open by its hours as well as switched on (place_order checks is_open).
-- Scheduled orders ("When they open · 8:00 AM", a time slot) may be placed while it is closed.
create function public.orders_within_store_hours() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(new.schedule_label, 'ASAP') = 'ASAP' and not vendor_open_at(new.vendor_id, now()) then
    raise exception 'store_closed';
  end if;
  return new;
end $$;
create trigger orders_within_store_hours before insert on public.orders
  for each row execute function public.orders_within_store_hours();

-- ── Tickets sold, for "going" and "14 left" ─────────────────────────────────────────────────
-- Tickets are private to their holders, so the app reads the counts through this. Held tickets
-- (waiting for payment) count against a tier's quantity, as in reserve_tickets.
create function public.catalogue_event_counts(p_campus text)
returns table (event_id uuid, tier_id uuid, sold bigint, held bigint)
language sql stable security definer set search_path = public as $$
  select t.event_id, t.tier_id,
         coalesce(sum(t.qty) filter (where t.status in ('valid', 'used')), 0)::bigint,
         coalesce(sum(t.qty) filter (where t.status = 'pending_payment'), 0)::bigint
    from tickets t join events e on e.id = t.event_id
   where e.campus_id = p_campus
   group by t.event_id, t.tier_id
$$;
revoke execute on function public.catalogue_event_counts(text) from public;
grant execute on function public.catalogue_event_counts(text) to anon, authenticated;

-- ── For the seed: a weekly slot's next start ────────────────────────────────────────────────
-- The next start of a weekly slot (0 = Sunday, null = today) at p_minutes after midnight in the
-- campus time zone. One that is still running counts as today's; one that has ended moves to next
-- week (lib/events.ts → nextStart). Used by supabase/seeds/sample-catalogue.sql.
create function public.catalogue_next_slot(p_campus text, p_weekday int, p_minutes int, p_duration_min int) returns timestamptz
language sql stable set search_path = public as $$
  with l as (
    select c.time_zone as tz, now() at time zone c.time_zone as local_now from campuses c where c.id = p_campus
  ), s as (
    select tz, local_now,
           date_trunc('day', local_now)
           + make_interval(days => (coalesce(p_weekday, extract(dow from local_now)::int) - extract(dow from local_now)::int + 7) % 7)
           + make_interval(mins => p_minutes) as start_local
      from l
  )
  select (case when start_local + make_interval(mins => p_duration_min) <= local_now then start_local + interval '7 days' else start_local end) at time zone tz
    from s
$$;
revoke execute on function public.catalogue_next_slot(text, int, int, int) from public, anon, authenticated;
