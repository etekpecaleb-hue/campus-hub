-- Campus Hub · campus life: events and tickets, dues, the library, the student market,
-- announcements from the university and the unions, notifications and lecturer tools.

-- ── Events and tickets ──────────────────────────────────────────────────────────────────────
create table public.events (
  id           uuid primary key default gen_random_uuid(),
  campus_id    text not null references public.campuses (id),
  title        text not null,
  category     text not null check (category in ('Social', 'Tech', 'Sports', 'Culture', 'Careers')),
  host_id      uuid references public.profiles (id),
  community_id uuid references public.communities (id),
  photo_url    text,
  emoji        text,
  starts_at    timestamptz not null,
  duration_min int not null default 120,
  venue        text not null,
  place_id     text,
  capacity     int not null check (capacity > 0),
  about        text,
  highlights   text[] not null default '{}',
  dress_code   text,
  created_by   uuid not null references public.profiles (id),
  created_at   timestamptz not null default now()
);

create table public.ticket_tiers (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events (id) on delete cascade,
  name       text not null,
  price_kobo bigint not null check (price_kobo >= 0),
  perks      text,
  quantity   int check (quantity >= 0)             -- null = limited only by the event's capacity
);

create table public.tickets (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id),
  tier_id     uuid not null references public.ticket_tiers (id),
  holder_id   uuid not null references public.profiles (id),
  qty         int not null check (qty between 1 and 10),
  code        text not null unique default encode(gen_random_bytes(9), 'hex'),  -- the QR at the door
  total_kobo  bigint not null,
  payment_id  uuid references public.payments (id),
  status      text not null default 'pending_payment' check (status in ('pending_payment', 'valid', 'used', 'refunded')),
  transferred_from uuid references public.profiles (id),
  bought_at   timestamptz not null default now()
);

create table public.event_interest (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (event_id, user_id)
);

-- ── Dues (departmental, association, SUG) ───────────────────────────────────────────────────
create table public.dues (
  id            uuid primary key default gen_random_uuid(),
  campus_id     text not null references public.campuses (id),
  community_id  uuid not null references public.communities (id),
  title         text not null,
  session       text not null,                     -- '2026/2027'
  receipt_prefix text not null,                    -- 'NACOSS'
  items         jsonb not null,                    -- [{label, amount_kobo}]
  due_at        timestamptz,
  treasurer_id  uuid not null references public.profiles (id),
  spending      jsonb,                             -- [{label, pct}] shown to members
  created_at    timestamptz not null default now()
);

create table public.dues_payments (
  dues_id     uuid not null references public.dues (id) on delete cascade,
  user_id     uuid not null references public.profiles (id),
  receipt_no  text not null unique,
  total_kobo  bigint not null,
  payment_id  uuid references public.payments (id),
  paid_at     timestamptz not null default now(),
  primary key (dues_id, user_id)
);

-- ── Library ─────────────────────────────────────────────────────────────────────────────────
create table public.library_docs (
  id            uuid primary key default gen_random_uuid(),
  campus_id     text not null references public.campuses (id),
  title         text not null,
  course_code   text not null,
  course_title  text,
  type          text not null check (type in ('Past questions', 'Lecture notes', 'Textbook', 'Handout', 'Project')),
  level         text not null,
  department_id uuid references public.departments (id),
  uploader_id   uuid not null references public.profiles (id),
  uploader_role text not null check (uploader_role in ('Lecturer', 'Class Rep', 'Student', 'Library')),
  session       text,
  pages         int,
  size_bytes    bigint,
  file_path     text not null,                     -- storage path in the 'library' bucket
  summary       text,
  contents      text[] not null default '{}',
  status        text not null default 'review' check (status in ('review', 'live', 'declined')),
  reviewed_by   uuid references public.profiles (id),
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index library_docs_course_idx on public.library_docs (campus_id, course_code) where status = 'live';

create table public.library_saves (
  doc_id  uuid not null references public.library_docs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (doc_id, user_id)
);

create table public.library_progress (
  doc_id     uuid not null references public.library_docs (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  progress   numeric(3, 2) not null default 0 check (progress between 0 and 1),
  downloaded boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (doc_id, user_id)
);

-- ── Student market (students selling to students) ───────────────────────────────────────────
create table public.listings (
  id          uuid primary key default gen_random_uuid(),
  campus_id   text not null references public.campuses (id),
  seller_id   uuid not null references public.profiles (id),
  title       text not null,
  price_kobo  bigint not null check (price_kobo > 0),
  negotiable  boolean not null default false,
  condition   text not null check (condition in ('New', 'Like new', 'Good', 'Fair')),
  category    text not null check (category in ('Gadgets', 'Books', 'Hostel', 'Fashion', 'Services', 'Other')),
  photos      text[] not null default '{}',
  description text,
  meetup      text,
  views       int not null default 0,
  sold        boolean not null default false,
  removed_at  timestamptz,
  created_at  timestamptz not null default now()
);

create table public.listing_saves (
  listing_id uuid not null references public.listings (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (listing_id, user_id)
);

-- ── Announcements (ICTC and SUG portals) ────────────────────────────────────────────────────
create type public.announcement_sender as enum ('university', 'ictc', 'sug-ug', 'sug-pg');

create table public.announcements (
  id          uuid primary key default gen_random_uuid(),
  campus_id   text not null references public.campuses (id),
  sender      public.announcement_sender not null,
  sent_by     uuid not null references public.profiles (id),
  title       text not null check (length(title) between 4 and 90),
  body        text not null check (length(body) between 10 and 1200),
  -- Audience: programme + whole school / levels / faculties / departments (lib/announcements.ts).
  programme   text not null default 'all' check (programme in ('all', 'undergraduate', 'postgraduate')),
  scope       text not null default 'all' check (scope in ('all', 'level', 'faculty', 'department')),
  targets     text[] not null default '{}',        -- levels, or faculty/department ids as text
  urgent      boolean not null default false,
  created_at  timestamptz not null default now(),
  check (scope = 'all' or cardinality(targets) > 0)
);
create index announcements_campus_idx on public.announcements (campus_id, created_at desc);

create table public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

-- ── Notifications ───────────────────────────────────────────────────────────────────────────
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('orders', 'social', 'campus', 'account')),
  icon       text,
  title      text not null,
  body       text,                                 -- never a pickup or handover code
  href       text,
  actor_id   uuid references public.profiles (id),
  photo_url  text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.notification_prefs (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  orders      boolean not null default true,
  social      boolean not null default true,
  campus      boolean not null default true,
  quiet_hours boolean not null default false
);

-- ── Lecturer tools (staff portal) ───────────────────────────────────────────────────────────
create table public.courses (
  id            uuid primary key default gen_random_uuid(),
  campus_id     text not null references public.campuses (id),
  code          text not null,                     -- 'CSC 301'
  title         text not null,
  department_id uuid references public.departments (id),
  level         text,
  chat_id       uuid references public.chats (id),
  unique (campus_id, code)
);

create table public.course_lecturers (
  course_id   uuid not null references public.courses (id) on delete cascade,
  lecturer_id uuid not null references public.profiles (id) on delete cascade,
  primary key (course_id, lecturer_id)
);

create table public.office_bookings (
  id          uuid primary key default gen_random_uuid(),
  lecturer_id uuid not null references public.profiles (id),
  student_id  uuid not null references public.profiles (id),
  reason      text not null,
  when_label  text not null,
  status      text not null default 'new' check (status in ('new', 'accepted', 'declined')),
  created_at  timestamptz not null default now()
);
