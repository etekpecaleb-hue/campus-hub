-- CaChi HQ · the company console's tables and rules (the app's /hq portal, src/components/hq).
--
--   • who is HQ: is_hq(), company-wide (an 'hq' role on any campus counts everywhere)
--   • campus lifecycle: draft → pilot → live, or paused with a reason; only HQ changes it
--   • feature_flags: every feature on/off per campus with a rollout share and a note
--   • platform_settings: the service fee, vendor commission and runner shares, versioned; the
--     pricing functions still use their fixed values until they're switched to read from here
--   • admin_audit_log: append-only record of every HQ change, written by triggers so nothing slips
--   • HQ grants console access (ICTC, SUG, ops, HQ) and suspends accounts
--
-- Only HQ writes any of it. A campus reads its own flags; everyone signed in reads the settings.

-- ── Who is HQ ───────────────────────────────────────────────────────────────────────────────
create function public.is_hq() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles where user_id = auth.uid() and role = 'hq')
$$;

-- ── Audit log ───────────────────────────────────────────────────────────────────────────────
create table public.admin_audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid references public.profiles (id) default auth.uid(),  -- null = the server
  section    text not null check (section in ('chapters', 'flags', 'people', 'money', 'partners', 'safety', 'messaging', 'system')),
  action     text not null,
  target     text not null,
  campus_id  text references public.campuses (id),
  detail     jsonb not null default '{}'
);
create index admin_audit_log_at on public.admin_audit_log (at desc);
create index admin_audit_log_campus on public.admin_audit_log (campus_id, at desc);

-- Written by the triggers below (and hq_log for console actions without their own table).
create function public.write_audit(p_section text, p_action text, p_target text, p_campus text, p_detail jsonb)
returns void language sql security definer set search_path = public as $$
  insert into admin_audit_log (actor_id, section, action, target, campus_id, detail)
  values (auth.uid(), p_section, p_action, p_target, p_campus, coalesce(p_detail, '{}'))
$$;
revoke execute on function public.write_audit(text, text, text, text, jsonb) from public;

-- HQ actions that live elsewhere today (moderation, banners, payouts) log through this.
create function public.hq_log(p_section text, p_action text, p_target text, p_campus text default null, p_detail jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_hq() then raise exception 'hq_only'; end if;
  perform write_audit(p_section, p_action, p_target, p_campus, p_detail);
end $$;

-- Append-only, for everyone: no edits, no deletes, not even by the server.
create function public.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'append_only: % keeps its history', tg_table_name;
end $$;

create trigger admin_audit_log_append_only before update or delete on public.admin_audit_log
  for each row execute function public.forbid_change();

-- ── Campuses: the chapter lifecycle ─────────────────────────────────────────────────────────
alter table public.campuses
  add column status    text not null default 'live' check (status in ('draft', 'pilot', 'live', 'paused')),
  add column resume_to text check (resume_to in ('draft', 'pilot', 'live')),
  add column colors    jsonb,   -- the chapter palette, same shape as theme/chapter.ts
  add column crest_url text;    -- the school's official crest file

-- Only HQ moves a campus between draft, pilot, live and paused. Pausing needs a reason (students
-- see it) and stops ordering through the existing `paused` switch; resuming lifts it.
create function public.guard_campus_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if auth.uid() is not null and not is_hq() then raise exception 'hq_only'; end if;
  if new.status = 'paused' then
    if coalesce(btrim(new.pause_reason), '') = '' then raise exception 'reason_required'; end if;
    new.paused := true;
    new.resume_to := case when tg_op = 'UPDATE' and old.status <> 'paused' then old.status else coalesce(new.resume_to, 'live') end;
  elsif tg_op = 'UPDATE' and old.status = 'paused' then
    new.paused := false;
    new.pause_reason := null;
    new.resume_to := null;
  end if;
  return new;
end $$;

create trigger campuses_status before insert or update on public.campuses
  for each row execute function public.guard_campus_status();

create function public.audit_campus() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform write_audit('chapters', 'chapter.add', new.name, new.id, jsonb_build_object('status', new.status));
  elsif new.status is distinct from old.status then
    perform write_audit('chapters', 'chapter.status', new.name, new.id, jsonb_build_object('from', old.status, 'to', new.status, 'reason', new.pause_reason));
  elsif new.colors is distinct from old.colors or new.crest_url is distinct from old.crest_url or new.name is distinct from old.name then
    perform write_audit('chapters', 'chapter.update', new.name, new.id, '{}');
  end if;
  return null;
end $$;

create trigger campuses_audit after insert or update on public.campuses
  for each row execute function public.audit_campus();

create policy "hq adds campuses" on public.campuses for insert to authenticated with check (is_hq());
create policy "hq updates any campus" on public.campuses for update to authenticated using (is_hq()) with check (is_hq());

-- ── Feature flags ───────────────────────────────────────────────────────────────────────────
-- Keys match FeatureKey in src/data/features.ts ('market', 'trends', 'studentMarket', …).
create table public.feature_flags (
  campus_id   text not null references public.campuses (id) on delete cascade,
  key         text not null check (key ~ '^[a-z][A-Za-z0-9]{1,40}$'),
  enabled     boolean not null default false,
  rollout_pct smallint not null default 100 check (rollout_pct between 0 and 100),
  note        text not null default '' check (length(note) <= 280),
  updated_by  uuid references public.profiles (id) default auth.uid(),
  updated_at  timestamptz not null default now(),
  primary key (campus_id, key)
);

create function public.stamp_flag() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

create trigger feature_flags_stamp before insert or update on public.feature_flags
  for each row execute function public.stamp_flag();

create function public.audit_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform write_audit('flags', 'flag.remove', old.key, old.campus_id, to_jsonb(old) - 'updated_by');
    return null;
  end if;
  perform write_audit('flags', case when tg_op = 'INSERT' then 'flag.add' else 'flag.update' end, new.key, new.campus_id,
    jsonb_build_object('enabled', new.enabled, 'rollout_pct', new.rollout_pct, 'note', new.note)
      || case when tg_op = 'UPDATE' then jsonb_build_object('was', jsonb_build_object('enabled', old.enabled, 'rollout_pct', old.rollout_pct)) else '{}' end);
  return null;
end $$;

create trigger feature_flags_audit after insert or update or delete on public.feature_flags
  for each row execute function public.audit_flag();

create policy "campuses read their own flags" on public.feature_flags for select to authenticated using (campus_id = my_campus() or is_hq());
create policy "hq adds flags" on public.feature_flags for insert to authenticated with check (is_hq());
create policy "hq changes flags" on public.feature_flags for update to authenticated using (is_hq()) with check (is_hq());
create policy "hq removes flags" on public.feature_flags for delete to authenticated using (is_hq());

-- Guests (and the app before sign-in) need to know what's on, but not HQ's notes.
create function public.campus_flags(p_campus text)
returns table (key text, enabled boolean, rollout_pct smallint)
language sql stable security definer set search_path = public as $$
  select key, enabled, rollout_pct from feature_flags where campus_id = p_campus order by key
$$;
grant execute on function public.campus_flags(text) to anon, authenticated;

-- ── Platform settings (versioned) ───────────────────────────────────────────────────────────
-- Money is in kobo. service_fee is a list of bands, lowest first; the last band has no limit:
--   [{"under_kobo": 200000, "fee_kobo": 5000}, {"under_kobo": 500000, "fee_kobo": 10000}, {"under_kobo": null, "fee_kobo": 15000}]
create table public.platform_settings (
  version          integer primary key,
  service_fee      jsonb not null,
  commission       numeric(5, 4) not null check (commission between 0 and 0.2),
  runner_share     jsonb not null,   -- {"new": 0.85, "trusted": 0.85, "gold": 0.88, "legend": 0.90}
  no_show_fee_kobo bigint not null check (no_show_fee_kobo between 0 and 200000),
  note             text not null check (length(note) between 6 and 280),
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now()
);

create trigger platform_settings_append_only before update or delete on public.platform_settings
  for each row execute function public.forbid_change();

-- Version 1 is exactly what service_fee_kobo(), commission_rate() and runner_share() charge today.
insert into public.platform_settings (version, service_fee, commission, runner_share, no_show_fee_kobo, note) values (
  1,
  '[{"under_kobo": 200000, "fee_kobo": 5000}, {"under_kobo": 500000, "fee_kobo": 10000}, {"under_kobo": null, "fee_kobo": 15000}]',
  0.06,
  '{"new": 0.85, "trusted": 0.85, "gold": 0.88, "legend": 0.90}',
  15000,
  'Launch values: the fees in lib/pricing, 6% commission, badge shares from data/runners'
);

create view public.current_platform_settings with (security_invoker = true) as
  select * from public.platform_settings order by version desc limit 1;

-- The service fee for a basket under a settings version (same rule as service_fee_kobo()).
create function public.service_fee_with(p_settings public.platform_settings, p_subtotal bigint) returns bigint
language sql immutable as $$
  select case when p_subtotal <= 0 then 0 else (
    select (b ->> 'fee_kobo')::bigint from jsonb_array_elements(p_settings.service_fee) with ordinality as x(b, i)
    where b ->> 'under_kobo' is null or p_subtotal < (b ->> 'under_kobo')::bigint
    order by i limit 1
  ) end
$$;

-- The only way to change settings: HQ publishes a whole new version, with a note.
create function public.hq_publish_settings(p_service_fee jsonb, p_commission numeric, p_runner_share jsonb, p_no_show_fee_kobo bigint, p_note text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  next_version integer;
  bands integer := jsonb_array_length(p_service_fee);
  prev_under bigint := -1;
  band jsonb;
  i integer := 0;
  tiers text[] := array['new', 'trusted', 'gold', 'legend'];
  t text;
  share numeric;
  prev_share numeric := 0;
begin
  if not is_hq() then raise exception 'hq_only'; end if;
  if coalesce(length(btrim(p_note)), 0) < 6 then raise exception 'note_required'; end if;
  if bands < 1 then raise exception 'invalid_service_fee'; end if;
  for band in select value from jsonb_array_elements(p_service_fee) loop
    i := i + 1;
    if (band ->> 'fee_kobo') is null or (band ->> 'fee_kobo')::bigint not between 0 and 100000 then raise exception 'invalid_service_fee'; end if;
    if i < bands then
      if (band ->> 'under_kobo') is null or (band ->> 'under_kobo')::bigint <= prev_under then raise exception 'invalid_service_fee'; end if;
      prev_under := (band ->> 'under_kobo')::bigint;
    elsif band ->> 'under_kobo' is not null then
      raise exception 'invalid_service_fee';
    end if;
  end loop;
  if p_commission is null or p_commission not between 0 and 0.2 then raise exception 'invalid_commission'; end if;
  foreach t in array tiers loop
    share := (p_runner_share ->> t)::numeric;
    if share is null or share not between 0.6 and 1 then raise exception 'invalid_runner_share'; end if;
    if share < prev_share then raise exception 'invalid_runner_share: a higher badge can''t keep less'; end if;
    prev_share := share;
  end loop;

  perform pg_advisory_xact_lock(hashtext('platform_settings'));
  select coalesce(max(version), 0) + 1 into next_version from platform_settings;
  insert into platform_settings (version, service_fee, commission, runner_share, no_show_fee_kobo, note, created_by)
  values (next_version, p_service_fee, p_commission, p_runner_share, p_no_show_fee_kobo, btrim(p_note), auth.uid());
  perform write_audit('money', 'settings.publish', 'v' || next_version, null,
    jsonb_build_object('note', btrim(p_note), 'commission', p_commission, 'runner_share', p_runner_share, 'service_fee', p_service_fee, 'no_show_fee_kobo', p_no_show_fee_kobo));
  return next_version;
end $$;

-- Rolling back publishes an old version's values again, so the history stays complete.
create function public.hq_rollback_settings(p_version integer, p_note text)
returns integer language plpgsql security definer set search_path = public as $$
declare s platform_settings;
begin
  if not is_hq() then raise exception 'hq_only'; end if;
  select * into s from platform_settings where version = p_version;
  if not found then raise exception 'no_such_version'; end if;
  return hq_publish_settings(s.service_fee, s.commission, s.runner_share, s.no_show_fee_kobo, 'Back to v' || p_version || ': ' || coalesce(p_note, ''));
end $$;

create policy "signed-in apps read the settings" on public.platform_settings for select to authenticated using (true);

-- ── Console access (roles) ──────────────────────────────────────────────────────────────────
-- HQ grants and removes console access on any campus. Every change is logged, and HQ can't
-- remove the last HQ admin (someone must always be able to run the platform).
create policy "hq reads every role" on public.user_roles for select to authenticated using (is_hq());
create policy "hq grants console access" on public.user_roles for insert to authenticated
  with check (is_hq() and role in ('ictc', 'sug_ug', 'sug_pg', 'ops', 'hq'));
create policy "hq removes console access" on public.user_roles for delete to authenticated
  using (is_hq() and role in ('ictc', 'sug_ug', 'sug_pg', 'ops', 'hq'));

create function public.audit_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare r user_roles := coalesce(new, old);
begin
  if r.role not in ('ictc', 'sug_ug', 'sug_pg', 'ops', 'hq') then return null; end if;
  if tg_op = 'DELETE' and old.role = 'hq' and not exists (select 1 from user_roles where role = 'hq') then
    raise exception 'last_hq_admin';
  end if;
  perform write_audit('people', case when tg_op = 'INSERT' then 'role.grant' else 'role.revoke' end, r.user_id::text || ' · ' || r.role::text, r.campus_id,
    jsonb_build_object('user_id', r.user_id, 'role', r.role));
  return null;
end $$;

create trigger user_roles_audit after insert or delete on public.user_roles
  for each row execute function public.audit_role();

-- ── Suspensions ─────────────────────────────────────────────────────────────────────────────
-- A suspended account is signed out everywhere until HQ restores it. The person can read why.
create table public.account_suspensions (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  reason       text not null check (length(btrim(reason)) between 6 and 280),
  suspended_by uuid references public.profiles (id) default auth.uid(),
  suspended_at timestamptz not null default now()
);

create function public.is_suspended(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_suspensions where user_id = u)
$$;

create function public.audit_suspension() returns trigger
language plpgsql security definer set search_path = public as $$
declare r account_suspensions := coalesce(new, old);
begin
  perform write_audit('people', case when tg_op = 'INSERT' then 'account.suspend' else 'account.restore' end, r.user_id::text,
    (select campus_id from profiles where id = r.user_id), jsonb_build_object('reason', r.reason));
  return null;
end $$;

create trigger account_suspensions_audit after insert or delete on public.account_suspensions
  for each row execute function public.audit_suspension();

create policy "see your own suspension" on public.account_suspensions for select to authenticated using (user_id = auth.uid() or is_hq());
create policy "hq suspends" on public.account_suspensions for insert to authenticated with check (is_hq());
create policy "hq restores" on public.account_suspensions for delete to authenticated using (is_hq());

-- ── Audit log access ────────────────────────────────────────────────────────────────────────
create policy "hq reads the audit log" on public.admin_audit_log for select to authenticated using (is_hq());
create policy "hq writes under its own name" on public.admin_audit_log for insert to authenticated with check (is_hq() and actor_id = auth.uid());

-- ── Row-level security and grants for the new tables ────────────────────────────────────────
alter table public.admin_audit_log enable row level security;
alter table public.feature_flags enable row level security;
alter table public.platform_settings enable row level security;
alter table public.account_suspensions enable row level security;

grant select, insert on public.admin_audit_log to authenticated;
grant select, insert, update, delete on public.feature_flags to authenticated;
grant select on public.platform_settings, public.current_platform_settings to authenticated;
grant select, insert, delete on public.account_suspensions to authenticated;
grant execute on function public.is_hq(), public.is_suspended(uuid), public.hq_log(text, text, text, text, jsonb),
  public.hq_publish_settings(jsonb, numeric, jsonb, bigint, text), public.hq_rollback_settings(integer, text),
  public.service_fee_with(public.platform_settings, bigint) to authenticated;
