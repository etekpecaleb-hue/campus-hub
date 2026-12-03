-- Campus Hub · commerce: the campus mall, orders, sealed deliveries, runners and money.
--
-- Rules carried over from the app (see CLAUDE.md):
--   · one order = one store, one runner, one sealed bag;
--   · fees are computed here on the server, never trusted from the phone;
--   · the student's money is held (escrow) until they confirm the seal at the door;
--   · Campus Hub pays runners on that confirmation, never vendors; a broken seal refunds the student;
--   · food and drinks only go to Trusted runners and above.

-- ── The mall ────────────────────────────────────────────────────────────────────────────────
create type public.store_category as enum ('food', 'drinks', 'phones', 'electronics', 'groceries', 'fashion', 'books', 'beauty', 'services');

create table public.vendors (
  id              uuid primary key default gen_random_uuid(),
  campus_id       text not null references public.campuses (id),
  slug            text not null,
  name            text not null,
  tagline         text,
  category        public.store_category not null,
  emoji           text,
  cover_url       text,
  place_id        text,
  location        text,
  delivery_fee_kobo      bigint not null default 0 check (delivery_fee_kobo >= 0),
  free_delivery_over_kobo bigint,
  offers_pickup   boolean not null default true,
  offers_delivery boolean not null default true,
  prep_min        int not null default 10,
  prep_max        int not null default 20,
  is_open         boolean not null default false,
  busy            boolean not null default false,
  rating          numeric(2, 1) not null default 0,
  review_count    int not null default 0,
  verified_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (campus_id, slug)
);

create type public.vendor_role as enum ('owner', 'manager', 'cashier', 'kitchen');

create table public.vendor_members (
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  role      public.vendor_role not null,
  primary key (vendor_id, user_id)
);

create table public.vendor_hours (
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  weekday   smallint not null check (weekday between 0 and 6),   -- 0 = Sunday
  opens     time not null,
  closes    time not null,
  primary key (vendor_id, weekday)
);

create table public.product_sections (
  id        uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  title     text not null,
  shelf     text not null,                      -- shared Market shelf id, e.g. 'rice', 'android'
  position  int not null default 0
);

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  vendor_id   uuid not null references public.vendors (id) on delete cascade,
  section_id  uuid references public.product_sections (id) on delete set null,
  name        text not null,
  description text,
  price_kobo  bigint not null check (price_kobo > 0),
  old_price_kobo bigint,
  emoji       text,
  photos      text[] not null default '{}',
  brand       text,
  condition   text check (condition in ('new', 'uk-used', 'used')),
  stock       int check (stock >= 0),           -- null = not counted (menus)
  specs       jsonb,
  popular     boolean not null default false,
  sold_out    boolean not null default false,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);

-- ── Runners ─────────────────────────────────────────────────────────────────────────────────
create type public.badge_tier as enum ('new', 'trusted', 'gold', 'legend');

create table public.runners (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  campus_id   text not null references public.campuses (id),
  tier        public.badge_tier not null default 'new',
  rating      numeric(2, 1) not null default 0,
  drops       int not null default 0,
  incidents   int not null default 0,
  active      boolean not null default false,    -- taking jobs right now
  verified_at timestamptz
);

create table public.favourite_runners (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  runner_id uuid not null references public.runners (user_id) on delete cascade,
  primary key (user_id, runner_id)
);

-- Share of the delivery fee the runner keeps, by badge (data/runners.ts BADGES).
create function public.runner_share(t public.badge_tier) returns numeric
language sql immutable as $$
  select case t when 'gold' then 0.88 when 'legend' then 0.90 else 0.85 end
$$;

-- ── Fees (mirror of lib/pricing.ts) ──────────────────────────────────────────────────────────
-- Flat buyer service fee by basket size: under ₦2,000 → ₦50, under ₦5,000 → ₦100, else ₦150.
create function public.service_fee_kobo(subtotal bigint) returns bigint
language sql immutable as $$
  select case
    when subtotal <= 0 then 0
    when subtotal < 200000 then 5000
    when subtotal < 500000 then 10000
    else 15000
  end
$$;

-- Campus Hub's commission on the vendor's sales (data/business.ts COMMISSION_RATE).
create function public.commission_rate() returns numeric language sql immutable as $$ select 0.06 $$;

-- ── Orders ──────────────────────────────────────────────────────────────────────────────────
create type public.order_status as enum (
  'pending_payment', 'placed', 'accepted', 'preparing', 'ready', 'on_the_way', 'delivered', 'collected', 'refunded', 'cancelled'
);
create type public.fulfillment as enum ('pickup', 'delivery');
create type public.payment_method as enum ('card', 'transfer', 'ussd');

create table public.orders (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,          -- 'CH-2291', shown on the bag and in support
  campus_id       text not null references public.campuses (id),
  buyer_id        uuid not null references public.profiles (id),
  buyer_kind      text not null check (buyer_kind in ('student', 'staff')),
  vendor_id       uuid not null references public.vendors (id),
  fulfillment     public.fulfillment not null,
  drop_spot_id    text references public.drop_spots (id),
  schedule_label  text not null default 'ASAP',
  payment_method  public.payment_method not null,
  status          public.order_status not null default 'pending_payment',
  subtotal_kobo   bigint not null,
  delivery_base_kobo bigint not null default 0,
  delivery_kobo   bigint not null default 0,
  service_kobo    bigint not null,
  total_kobo      bigint not null,
  promo_free_delivery boolean not null default false,
  edible          boolean not null default false, -- food or drinks: Trusted runners and above only
  runner_choice   text not null default 'auto' check (runner_choice in ('auto', 'choose')),
  runner_id       uuid references public.runners (user_id),
  seal_no         text,                           -- printed on the bag; scanned at pickup and at the door
  arrived_at      timestamptz,
  rating          smallint check (rating between 1 and 5),
  runner_rating   smallint check (runner_rating between 1 and 5),
  runner_tags     text[],
  issue           text check (issue in ('seal_broken', 'ops_refund')),
  created_at      timestamptz not null default now(),
  check (fulfillment = 'pickup' or drop_spot_id is not null)
);
create index orders_buyer_idx on public.orders (buyer_id, created_at desc);
create index orders_vendor_idx on public.orders (vendor_id, created_at desc);
create index orders_runner_idx on public.orders (runner_id) where runner_id is not null;

-- The pickup/handover code lives apart from the order so only the buyer can read it
-- (never put it in a notification: CLAUDE.md).
create table public.order_secrets (
  order_id    uuid primary key references public.orders (id) on delete cascade,
  pickup_code text not null
);

create table public.order_lines (
  order_id   uuid not null references public.orders (id) on delete cascade,
  line_no    smallint not null,
  product_id uuid references public.products (id) on delete set null,
  name       text not null,
  emoji      text,
  unit_price_kobo bigint not null,
  qty        int not null check (qty > 0),
  primary key (order_id, line_no)
);

create table public.order_events (
  id       bigserial primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  status   public.order_status not null,
  actor_id uuid references public.profiles (id),
  at       timestamptz not null default now()
);

-- Runners who accepted a "let me choose" order; the student picks one.
create table public.runner_offers (
  order_id   uuid not null references public.orders (id) on delete cascade,
  runner_id  uuid not null references public.runners (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (order_id, runner_id)
);

-- ── Money ───────────────────────────────────────────────────────────────────────────────────
create type public.payment_purpose as enum ('order', 'ticket', 'dues', 'listing');

-- One row per Paystack charge. Written only by the server (webhook) with the service role.
create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  campus_id    text not null references public.campuses (id),
  payer_id     uuid not null references public.profiles (id),
  purpose      public.payment_purpose not null,
  purpose_id   uuid not null,
  provider     text not null default 'paystack',
  reference    text not null unique,
  amount_kobo  bigint not null,
  status       text not null default 'pending' check (status in ('pending', 'success', 'failed', 'refunded')),
  paid_at      timestamptz,
  raw          jsonb,
  created_at   timestamptz not null default now()
);

-- Escrow ledger: every naira that moves is a row, so holds, releases and refunds always add up.
-- Positive amounts are owed to the account; a release moves money out of 'escrow'.
create table public.ledger_entries (
  id          bigserial primary key,
  campus_id   text not null references public.campuses (id),
  order_id    uuid references public.orders (id),
  payment_id  uuid references public.payments (id),
  account     text not null check (account in ('escrow', 'vendor', 'runner', 'platform', 'buyer')),
  party_id    uuid,                              -- vendor id, runner user id or buyer user id
  amount_kobo bigint not null,
  kind        text not null check (kind in ('hold', 'release', 'refund', 'commission', 'fee', 'payout')),
  created_at  timestamptz not null default now()
);
create index ledger_party_idx on public.ledger_entries (account, party_id);

-- Where payouts go. Only Paystack's recipient code and the last 4 digits are kept, never a full
-- account number; changing it needs a PIN and BVN check (done by the server).
create table public.payout_accounts (
  party_type     text not null check (party_type in ('vendor', 'runner')),
  party_id       uuid not null,
  bank_name      text not null,
  account_last4  text not null check (account_last4 ~ '^[0-9]{4}$'),
  account_name   text not null,
  recipient_code text,
  verified_at    timestamptz,
  primary key (party_type, party_id)
);

create table public.payouts (
  id           uuid primary key default gen_random_uuid(),
  party_type   text not null check (party_type in ('vendor', 'runner')),
  party_id     uuid not null,
  amount_kobo  bigint not null check (amount_kobo > 0),
  status       text not null default 'requested' check (status in ('requested', 'processing', 'paid', 'failed')),
  reference    text unique,
  failure      text,
  requested_at timestamptz not null default now(),
  paid_at      timestamptz
);
