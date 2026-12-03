-- Campus Hub · core: campuses (chapters), people, roles and student records.
--
-- Built for Supabase (Postgres 15+, auth.users, auth.uid(), row-level security). The same SQL
-- runs on a self-hosted Supabase, e.g. on the university's own servers, if the ICTC asks for that.
--
-- Money is stored in kobo (bigint). The app shows naira; Paystack also works in kobo.
-- Every table has row-level security turned on in 20261204000005_security.sql.

create extension if not exists pgcrypto;

-- ── Campuses ────────────────────────────────────────────────────────────────────────────────
-- One row per university chapter. The app's theme/chapter.ts holds the matching colours and crest.
create table public.campuses (
  id          text primary key,                 -- 'rsu'
  name        text not null,                    -- 'Rivers State University'
  short_name  text not null,                    -- 'RSU'
  city        text not null,
  time_zone   text not null default 'Africa/Lagos',
  email_domain text,                            -- school email domain used for sign-up checks
  paused      boolean not null default false,   -- ops can pause ordering on a campus
  pause_reason text,
  created_at  timestamptz not null default now()
);

create table public.faculties (
  id        uuid primary key default gen_random_uuid(),
  campus_id text not null references public.campuses (id),
  name      text not null,
  unique (campus_id, name)
);

create table public.departments (
  id         uuid primary key default gen_random_uuid(),
  campus_id  text not null references public.campuses (id),
  faculty_id uuid not null references public.faculties (id),
  name       text not null,
  unique (campus_id, name)
);

-- ── People ──────────────────────────────────────────────────────────────────────────────────
-- Public profile: what other students, vendors and runners may see. Never holds a phone number.
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  campus_id   text not null references public.campuses (id),
  first_name  text not null,
  last_name   text not null,
  handle      text unique,
  avatar_url  text,
  bio         text,
  hostel_place_id text,
  created_at  timestamptz not null default now()
);

-- Private details, readable only by the person themself (and the Campus Hub team).
-- Students, runners and vendors never see each other's phone numbers.
create table public.profile_private (
  id     uuid primary key references public.profiles (id) on delete cascade,
  phone  text,
  email  text,
  room   text
);

-- What a person may do. One person can hold several roles (a student who is also a runner).
create type public.app_role as enum ('student', 'staff', 'runner', 'ictc', 'sug_ug', 'sug_pg', 'ops');

create table public.user_roles (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  campus_id  text not null references public.campuses (id),
  role       public.app_role not null,
  granted_by uuid references public.profiles (id),
  granted_at timestamptz not null default now(),
  primary key (user_id, campus_id, role)
);

create type public.programme as enum ('undergraduate', 'postgraduate');

-- Filled from the university's student records (synced by the ICTC integration), never typed by
-- the student. This is what makes "verified student" true and targets announcements.
create table public.student_records (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  campus_id     text not null references public.campuses (id),
  matric_no     text not null,
  level         text not null,                  -- '300L', 'Masters', ...
  programme     public.programme not null,
  faculty_id    uuid not null references public.faculties (id),
  department_id uuid not null references public.departments (id),
  verified_at   timestamptz,
  unique (campus_id, matric_no)
);

create table public.staff_records (
  user_id        uuid primary key references public.profiles (id) on delete cascade,
  campus_id      text not null references public.campuses (id),
  staff_no       text not null,
  title          text,                          -- 'Dr.'
  position       text,                          -- 'Senior Lecturer'
  department_id  uuid references public.departments (id),
  teaches        boolean not null default false,
  office_spot_id text,
  verified_at    timestamptz,
  unique (campus_id, staff_no)
);

-- ── Places people order to ──────────────────────────────────────────────────────────────────
create table public.drop_spots (
  id        text primary key,                   -- 'hostel-a-gate'
  campus_id text not null references public.campuses (id),
  label     text not null,
  detail    text,
  kind      text not null check (kind in ('student', 'office')),
  place_id  text                                -- the map place it belongs to
);

-- A new auth user gets a profile on sign-up (name comes from the sign-up metadata).
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, campus_id, first_name, last_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'campus_id', 'rsu'),
    coalesce(new.raw_user_meta_data ->> 'first_name', ''),
    coalesce(new.raw_user_meta_data ->> 'last_name', '')
  );
  insert into public.profile_private (id, phone, email) values (new.id, new.phone, new.email);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
