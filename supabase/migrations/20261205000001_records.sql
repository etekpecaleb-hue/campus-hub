-- Campus Hub · the university's student records (from the ICTC) and student verification.
--
-- How it fits together:
--   1. The ICTC's records arrive nightly (CSV export or API) through the records-sync server function
--      (supabase/functions/records-sync), which calls records_sync_start → records_upsert (in
--      batches) → records_sync_finish with the service role. Faculties and departments are created
--      from the records, and every student lands in records_roster.
--   2. A student signing up makes a claim (submit_student_claim): their matric number, or their
--      confirmed school email. A claim that matches an active record links them to it
--      (student_records) and grants the `student` role straight away.
--   3. Anything else waits in the verification queue for the ICTC (or the Campus Hub team) to approve
--      or reject (decide_student_claim). Each nightly sync re-checks the queue, so a fresher whose
--      registration lands later is matched without anyone lifting a finger.
--
-- Students never see the records themselves: a claim's `reason` never repeats another student's
-- details, so typing someone else's matric number reveals nothing.

-- ── Settings per campus ─────────────────────────────────────────────────────────────────────
-- Matric number + matching name verifies straight away. The ICTC can switch this off so every
-- matric sign-up waits for a person (the ID card photo is checked by hand).
alter table public.campuses add column matric_auto_verify boolean not null default true;

-- ── Records ─────────────────────────────────────────────────────────────────────────────────
create type public.record_status as enum ('active', 'deferred', 'suspended', 'withdrawn', 'graduated');

-- One row per import, so the ICTC console can show when the records last arrived and what changed.
create table public.records_sync_runs (
  id                uuid primary key default gen_random_uuid(),
  campus_id         text not null references public.campuses (id),
  source            text not null check (source in ('api', 'csv', 'manual')),
  triggered_by      text,                              -- 'schedule', 'ictc-push', …
  status            text not null default 'running' check (status in ('running', 'done', 'failed')),
  received          int not null default 0,
  added             int not null default 0,
  updated           int not null default 0,
  faculties_added   int not null default 0,
  departments_added int not null default 0,
  revoked           int not null default 0,            -- students who left or were suspended
  restored          int not null default 0,            -- students who came back
  matched           int not null default 0,            -- waiting students matched after the import
  queued            int not null default 0,            -- still waiting for a person
  rejected          jsonb not null default '[]',       -- [{ "row": 12, "matric_no": "…", "error": "…" }]
  error             text,
  started_at        timestamptz not null default now(),
  finished_at       timestamptz
);
create index records_sync_runs_campus_idx on public.records_sync_runs (campus_id, started_at desc);

-- The university's list of students, exactly as the ICTC shares it (read-only for everyone else).
create table public.records_roster (
  campus_id     text not null references public.campuses (id),
  matric_no     text not null,                         -- upper case, no spaces: RSU/2023/CSC/0142
  first_name    text not null,
  last_name     text not null,
  other_names   text,
  level         text not null,                         -- '300L', 'Masters', …
  programme     public.programme not null,
  faculty_id    uuid not null references public.faculties (id),
  department_id uuid not null references public.departments (id),
  status        public.record_status not null default 'active',
  email         text,                                  -- school email in lower case, when the records hold it
  run_id        uuid references public.records_sync_runs (id) on delete set null,
  synced_at     timestamptz not null default now(),
  primary key (campus_id, matric_no)
);
create index records_roster_email_idx on public.records_roster (campus_id, email) where email is not null;

-- ── Claims: "I'm a student here" ────────────────────────────────────────────────────────────
create table public.student_claims (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  campus_id      text not null references public.campuses (id),
  method         text not null check (method in ('matric', 'email', 'sso')),
  matric_no      text,
  email          text,
  first_name     text not null default '',
  last_name      text not null default '',
  level          text,                                 -- what the student told us; the records win
  department     text,                                 -- what the student told us; the records win
  id_card_path   text,                                 -- private storage path of the ID card photo
  status         text not null default 'pending'
                   check (status in ('pending', 'needs_review', 'matched', 'approved', 'rejected', 'superseded')),
  reason         text,                                 -- why a person needs to look; never another student's details
  matched_matric text,
  decided_by     uuid references public.profiles (id),
  decided_at     timestamptz,
  note           text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (method <> 'matric' or matric_no is not null),
  check (method = 'matric' or email is not null)
);
-- One open claim per person at a time.
create unique index student_claims_open_idx on public.student_claims (user_id) where status in ('pending', 'needs_review');
create index student_claims_queue_idx on public.student_claims (campus_id, status, created_at);

-- ── Matching helpers ────────────────────────────────────────────────────────────────────────
create function public.norm_matric(m text) returns text language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(m, ''), '\s+', '', 'g')), '')
$$;

-- Letters only, lower case: "Adé-Yemi " and "adeyemi" compare equal enough for a first check.
create function public.norm_name(n text) returns text language sql immutable as $$
  select regexp_replace(lower(coalesce(n, '')), '[^a-z]', '', 'g')
$$;

-- The name a student gave against the record: surname must agree, and the given name must be the
-- record's first name or one of its other names. Records that put the surname first also match.
create function public.names_match(p_first text, p_last text, r public.records_roster) returns boolean
language sql immutable as $$
  select norm_name(p_first) <> '' and norm_name(p_last) <> '' and (
    (norm_name(p_last) = norm_name(r.last_name) and (
      norm_name(p_first) = norm_name(r.first_name)
      or norm_name(p_first) in (select norm_name(x) from regexp_split_to_table(coalesce(r.other_names, ''), '\s+') as x)
    ))
    or (norm_name(p_first) = norm_name(r.last_name) and norm_name(p_last) = norm_name(r.first_name))
  )
$$;

-- Link a person to their record and make them a verified student.
create function public.link_student(p_user uuid, r public.records_roster, p_by uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into student_records (user_id, campus_id, matric_no, level, programme, faculty_id, department_id, verified_at)
  values (p_user, r.campus_id, r.matric_no, r.level, r.programme, r.faculty_id, r.department_id, now())
  on conflict (user_id) do update set
    campus_id = excluded.campus_id, matric_no = excluded.matric_no, level = excluded.level, programme = excluded.programme,
    faculty_id = excluded.faculty_id, department_id = excluded.department_id, verified_at = now();
  insert into user_roles (user_id, campus_id, role, granted_by) values (p_user, r.campus_id, 'student', p_by)
  on conflict do nothing;
end $$;

-- Check one open claim against the records. Returns the claim's new status.
create function public.match_claim(p_claim uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  c      student_claims;
  r      records_roster;
  hits   int := 0;
  holder uuid;
  why    text;
begin
  select * into c from student_claims where id = p_claim for update;
  if not found then raise exception 'claim_not_found'; end if;
  if c.status not in ('pending', 'needs_review') then return c.status; end if;

  if c.method in ('email', 'sso') then
    -- The school address must be confirmed on this account: they tapped the link (or the
    -- university's sign-in vouched for it).
    if not exists (
      select 1 from auth.users u where u.id = c.user_id and lower(u.email) = lower(c.email) and u.email_confirmed_at is not null
    ) then
      update student_claims set status = 'pending', reason = 'Waiting for the link in the school email to be tapped', updated_at = now()
       where id = c.id;
      return 'pending';
    end if;
    select count(*) into hits from records_roster where campus_id = c.campus_id and email = lower(c.email);
    if hits = 1 then
      select * into r from records_roster where campus_id = c.campus_id and email = lower(c.email);
    end if;
  else
    select * into r from records_roster where campus_id = c.campus_id and matric_no = norm_matric(c.matric_no);
  end if;

  if hits > 1 then
    why := 'More than one record has this school email';
  elsif r.matric_no is null then
    why := case when c.method = 'matric' then 'Matric number not found in this session’s records'
                else 'School email confirmed, but not in this session’s records' end;
  elsif r.status <> 'active' then
    why := 'Records show this student as ' || r.status::text;
  elsif c.method = 'matric' and not names_match(c.first_name, c.last_name, r) then
    why := 'Name differs from the records';
  elsif c.method = 'matric' and not (select matric_auto_verify from campuses where id = c.campus_id) then
    why := 'Matric number matches; ID card to check';
  else
    select user_id into holder from student_records where campus_id = r.campus_id and matric_no = r.matric_no;
    if holder is not null and holder <> c.user_id then
      why := 'This matric number is already linked to another account';
    end if;
  end if;

  if why is not null then
    update student_claims set status = 'needs_review', reason = why, matched_matric = r.matric_no, updated_at = now() where id = c.id;
    return 'needs_review';
  end if;

  perform link_student(c.user_id, r, null);
  update student_claims set status = 'matched', reason = null, matched_matric = r.matric_no, updated_at = now() where id = c.id;
  return 'matched';
end $$;

-- ── What students call ──────────────────────────────────────────────────────────────────────
-- "I'm a student": by matric number (+ ID card photo) or by a confirmed school email.
-- Returns 'matched' (verified now), 'needs_review' (a person will look), or 'pending' (waiting for
-- the email link to be tapped).
create function public.submit_student_claim(
  p_method       text,
  p_matric       text default null,
  p_email        text default null,
  p_first_name   text default null,
  p_last_name    text default null,
  p_level        text default null,
  p_department   text default null,
  p_id_card_path text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  me       uuid := auth.uid();
  campus   text := my_campus();
  domain   text;
  p        profiles;
  claim_id uuid;
begin
  if me is null or campus is null then raise exception 'not_signed_in'; end if;
  if has_role('student') then return 'matched'; end if;
  if p_method not in ('matric', 'email') then raise exception 'bad_method'; end if;
  if p_method = 'matric' and norm_matric(p_matric) is null then raise exception 'matric_required'; end if;
  if p_method = 'email' then
    select email_domain into domain from campuses where id = campus;
    if coalesce(trim(p_email), '') = ''
       or (domain is not null and right(lower(trim(p_email)), length(domain) + 1) <> '@' || lower(domain)) then
      raise exception 'not_school_email';
    end if;
  end if;

  select * into p from profiles where id = me;
  update student_claims set status = 'superseded', updated_at = now() where user_id = me and status in ('pending', 'needs_review');
  insert into student_claims (user_id, campus_id, method, matric_no, email, first_name, last_name, level, department, id_card_path)
  values (
    me, campus, p_method, norm_matric(p_matric), nullif(lower(trim(p_email)), ''),
    coalesce(nullif(trim(p_first_name), ''), p.first_name, ''), coalesce(nullif(trim(p_last_name), ''), p.last_name, ''),
    nullif(trim(p_level), ''), nullif(trim(p_department), ''), p_id_card_path
  )
  returning id into claim_id;
  return match_claim(claim_id);
end $$;

-- Check my open claim again (after tapping the email link). Returns its status, or 'none'.
create function public.recheck_my_claim() returns text
language plpgsql security definer set search_path = public as $$
declare claim_id uuid;
begin
  if has_role('student') then return 'matched'; end if;
  select id into claim_id from student_claims where user_id = auth.uid() and status in ('pending', 'needs_review');
  if claim_id is null then return 'none'; end if;
  return match_claim(claim_id);
end $$;

-- ── What the ICTC (and the Campus Hub team) call ────────────────────────────────────────────
-- Approve or reject a student in the queue. Approving prefers the university's own record; for a
-- student not in the records yet (a fresher, a late registration) the ICTC gives the level,
-- programme and department.
create function public.decide_student_claim(
  p_claim      uuid,
  p_decision   text,
  p_note       text default null,
  p_level      text default null,
  p_programme  public.programme default null,
  p_department uuid default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  c      student_claims;
  r      records_roster;
  dept   departments;
  holder uuid;
  matric text;
begin
  select * into c from student_claims where id = p_claim for update;
  if not found or c.campus_id is distinct from my_campus() or not (has_role('ictc') or is_ops()) then
    raise exception 'not_allowed';
  end if;
  if c.status not in ('pending', 'needs_review') then raise exception 'already_decided'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'bad_decision'; end if;

  if p_decision = 'rejected' then
    update student_claims set status = 'rejected', decided_by = auth.uid(), decided_at = now(), note = p_note, updated_at = now()
     where id = c.id;
    perform notify(c.user_id, 'account', 'close-circle', 'Student verification not approved',
      coalesce(p_note, 'Your details didn’t match the university’s records. Check them and try again, or visit the ICT Centre.'),
      '/onboarding/school');
    return 'rejected';
  end if;

  if c.matric_no is not null then
    select * into r from records_roster where campus_id = c.campus_id and matric_no = c.matric_no;
  end if;
  if r.matric_no is null and c.email is not null then
    select * into r from records_roster where campus_id = c.campus_id and email = lower(c.email) order by matric_no limit 1;
  end if;
  matric := coalesce(r.matric_no, c.matric_no);
  if matric is null then raise exception 'matric_required'; end if;

  select user_id into holder from student_records where campus_id = c.campus_id and matric_no = matric;
  if holder is not null and holder <> c.user_id then raise exception 'matric_taken'; end if;

  if r.matric_no is not null then
    perform link_student(c.user_id, r, auth.uid());
  else
    select * into dept from departments where id = p_department and campus_id = c.campus_id;
    if dept.id is null or coalesce(trim(p_level), '') = '' or p_programme is null then raise exception 'record_details_required'; end if;
    insert into student_records (user_id, campus_id, matric_no, level, programme, faculty_id, department_id, verified_at)
    values (c.user_id, c.campus_id, matric, trim(p_level), p_programme, dept.faculty_id, dept.id, now())
    on conflict (user_id) do update set
      matric_no = excluded.matric_no, level = excluded.level, programme = excluded.programme,
      faculty_id = excluded.faculty_id, department_id = excluded.department_id, verified_at = now();
    insert into user_roles (user_id, campus_id, role, granted_by) values (c.user_id, c.campus_id, 'student', auth.uid())
    on conflict do nothing;
  end if;

  update student_claims set status = 'approved', decided_by = auth.uid(), decided_at = now(), note = p_note,
         matched_matric = matric, updated_at = now()
   where id = c.id;
  perform notify(c.user_id, 'account', 'checkmark-circle', 'You’re a verified student',
    'The ICT Centre confirmed your details. Ordering, chats and the library are open.', '/');
  return 'approved';
end $$;

-- The figures the ICTC console's Students section shows.
create function public.records_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (has_role('ictc') or is_ops()) then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'roster',   (select count(*) from records_roster where campus_id = my_campus()),
    'linked',   (select count(*) from student_records where campus_id = my_campus() and verified_at is not null),
    'waiting',  (select count(*) from student_claims where campus_id = my_campus() and status in ('pending', 'needs_review')),
    'last_run', (select to_jsonb(x) from records_sync_runs x where campus_id = my_campus() order by started_at desc limit 1)
  );
end $$;

-- The queue as the console lists it. security_invoker: row-level security on the tables below
-- applies to whoever reads the view, so a student only ever sees their own claim (and no record).
create view public.verification_queue with (security_invoker = true) as
select c.id, c.user_id, c.campus_id, c.method, c.status, c.reason, c.note, c.created_at, c.decided_at,
       trim(c.first_name || ' ' || c.last_name)  as name,
       coalesce(c.matched_matric, c.matric_no)    as matric_no,
       c.email,
       coalesce(r.level, c.level)                 as level,
       coalesce(d.name, c.department)             as department,
       r.status                                   as record_status
  from student_claims c
  left join records_roster r on r.campus_id = c.campus_id and r.matric_no = coalesce(c.matched_matric, c.matric_no)
  left join departments d on d.id = r.department_id;

-- ── Imports (server only) ───────────────────────────────────────────────────────────────────
create function public.records_sync_start(p_campus text, p_source text, p_triggered_by text default null) returns uuid
language sql security definer set search_path = public as $$
  insert into records_sync_runs (campus_id, source, triggered_by) values (p_campus, p_source, p_triggered_by) returning id
$$;

-- Upsert a batch of records (a JSON array of rows in the records contract; see
-- supabase/functions/_shared/records.ts). A bad row is reported in the run and skipped; the rest
-- still land. Students already linked to a record follow it: new level or department, and the
-- `student` role is removed when the records say they have left, graduated or been suspended.
create function public.records_upsert(p_run uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  run        records_sync_runs;
  item       jsonb;
  n          int := 0;
  fac        uuid;
  dep        uuid;
  is_new     boolean;
  m          text;
  st         public.record_status;
  prog       public.programme;
  holder     uuid;
  v_added    int := 0;
  v_updated  int := 0;
  v_fac      int := 0;
  v_dep      int := 0;
  v_revoked  int := 0;
  v_restored int := 0;
  bad        jsonb := '[]';
begin
  select * into run from records_sync_runs where id = p_run for update;
  if not found or run.status <> 'running' then raise exception 'run_not_running'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'rows_must_be_an_array'; end if;

  for item in select value from jsonb_array_elements(p_rows) loop
    n := n + 1;
    fac := null; dep := null; holder := null;
    begin
      m := norm_matric(item ->> 'matric_no');
      if m is null then raise exception 'matric_no is required'; end if;
      if coalesce(trim(item ->> 'first_name'), '') = '' or coalesce(trim(item ->> 'last_name'), '') = '' then
        raise exception 'first_name and last_name are required';
      end if;
      if coalesce(trim(item ->> 'level'), '') = '' then raise exception 'level is required'; end if;
      if coalesce(trim(item ->> 'faculty'), '') = '' or coalesce(trim(item ->> 'department'), '') = '' then
        raise exception 'faculty and department are required';
      end if;
      if lower(trim(item ->> 'programme')) is distinct from 'undergraduate' and lower(trim(item ->> 'programme')) is distinct from 'postgraduate' then
        raise exception 'programme must be undergraduate or postgraduate';
      end if;
      prog := lower(trim(item ->> 'programme'))::public.programme;
      st := coalesce(nullif(lower(trim(item ->> 'status')), ''), 'active')::public.record_status;

      insert into faculties (campus_id, name) values (run.campus_id, trim(item ->> 'faculty'))
      on conflict (campus_id, name) do nothing returning id into fac;
      if fac is null then
        select id into fac from faculties where campus_id = run.campus_id and name = trim(item ->> 'faculty');
      else
        v_fac := v_fac + 1;
      end if;

      -- The records are the source of truth: a department that moved faculty moves here too.
      insert into departments as d (campus_id, faculty_id, name) values (run.campus_id, fac, trim(item ->> 'department'))
      on conflict (campus_id, name) do update set faculty_id = excluded.faculty_id where d.faculty_id is distinct from excluded.faculty_id
      returning id, (xmax = 0) into dep, is_new;
      if dep is null then
        select id into dep from departments where campus_id = run.campus_id and name = trim(item ->> 'department');
      elsif is_new then
        v_dep := v_dep + 1;
      end if;

      insert into records_roster as x (campus_id, matric_no, first_name, last_name, other_names, level, programme, faculty_id,
                                       department_id, status, email, run_id, synced_at)
      values (run.campus_id, m, trim(item ->> 'first_name'), trim(item ->> 'last_name'), nullif(trim(item ->> 'other_names'), ''),
              trim(item ->> 'level'), prog, fac, dep, st, nullif(lower(trim(item ->> 'email')), ''), run.id, now())
      on conflict (campus_id, matric_no) do update set
        first_name = excluded.first_name, last_name = excluded.last_name, other_names = excluded.other_names,
        level = excluded.level, programme = excluded.programme, faculty_id = excluded.faculty_id,
        department_id = excluded.department_id, status = excluded.status, email = excluded.email,
        run_id = excluded.run_id, synced_at = excluded.synced_at
      returning (xmax = 0) into is_new;
      if is_new then v_added := v_added + 1; else v_updated := v_updated + 1; end if;

      select user_id into holder from student_records where campus_id = run.campus_id and matric_no = m;
      if holder is not null then
        update student_records set level = trim(item ->> 'level'), programme = prog, faculty_id = fac, department_id = dep
         where user_id = holder;
        if st = 'active' then
          insert into user_roles (user_id, campus_id, role) values (holder, run.campus_id, 'student') on conflict do nothing;
          if found then v_restored := v_restored + 1; end if;
        else
          delete from user_roles where user_id = holder and campus_id = run.campus_id and role = 'student';
          if found then v_revoked := v_revoked + 1; end if;
        end if;
      end if;
    exception when others then
      bad := bad || jsonb_build_array(jsonb_build_object('row', case when item ->> 'row' ~ '^[0-9]+$' then (item ->> 'row')::int else n end, 'matric_no', item ->> 'matric_no', 'error', sqlerrm));
    end;
  end loop;

  update records_sync_runs set
    received = received + n, added = added + v_added, updated = updated + v_updated,
    faculties_added = faculties_added + v_fac, departments_added = departments_added + v_dep,
    revoked = revoked + v_revoked, restored = restored + v_restored, rejected = rejected || bad
   where id = run.id;

  return jsonb_build_object('received', n, 'added', v_added, 'updated', v_updated, 'faculties_added', v_fac,
    'departments_added', v_dep, 'revoked', v_revoked, 'restored', v_restored, 'rejected', bad);
end $$;

-- Close an import. Students waiting in the queue are checked again against the fresh records.
-- p_rejected: rows the server function refused before they reached the database (bad CSV lines).
create function public.records_sync_finish(p_run uuid, p_error text default null, p_rejected jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  run       records_sync_runs;
  c         record;
  verdict   text;
  v_matched int := 0;
  v_queued  int := 0;
begin
  select * into run from records_sync_runs where id = p_run for update;
  if not found or run.status <> 'running' then raise exception 'run_not_running'; end if;

  if p_error is not null then
    update records_sync_runs set status = 'failed', error = p_error, rejected = rejected || coalesce(p_rejected, '[]'), finished_at = now()
     where id = run.id returning * into run;
    return to_jsonb(run);
  end if;

  for c in select id, user_id from student_claims where campus_id = run.campus_id and status in ('pending', 'needs_review') order by created_at loop
    verdict := match_claim(c.id);
    if verdict = 'matched' then
      v_matched := v_matched + 1;
      perform notify(c.user_id, 'account', 'checkmark-circle', 'You’re a verified student',
        'Your details matched the university’s records. Ordering, chats and the library are open.', '/');
    elsif verdict = 'needs_review' then
      v_queued := v_queued + 1;
    end if;
  end loop;

  update records_sync_runs set status = 'done', matched = v_matched, queued = v_queued, finished_at = now(),
         rejected = rejected || coalesce(p_rejected, '[]')
   where id = run.id returning * into run;
  return to_jsonb(run);
end $$;

-- ── Who can read and call what ──────────────────────────────────────────────────────────────
alter table public.records_roster enable row level security;
alter table public.records_sync_runs enable row level security;
alter table public.student_claims enable row level security;

-- Nobody writes these tables directly; the functions above do. Reading is limited by the policies.
revoke all on public.records_roster, public.records_sync_runs, public.student_claims, public.verification_queue from anon, authenticated;
grant select on public.records_roster, public.records_sync_runs, public.student_claims, public.verification_queue to authenticated;

create policy "the records team reads the roster" on public.records_roster for select to authenticated
  using (campus_id = my_campus() and (has_role('ictc') or is_ops()));
create policy "the records team reads imports" on public.records_sync_runs for select to authenticated
  using (campus_id = my_campus() and (has_role('ictc') or is_ops()));
create policy "students read their own claims; the records team reads the queue" on public.student_claims for select to authenticated
  using (user_id = auth.uid() or (campus_id = my_campus() and (has_role('ictc') or is_ops())));

revoke execute on function public.link_student(uuid, public.records_roster, uuid) from public, anon, authenticated;
revoke execute on function public.match_claim(uuid) from public, anon, authenticated;
revoke execute on function public.records_sync_start(text, text, text) from public, anon, authenticated;
revoke execute on function public.records_upsert(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.records_sync_finish(uuid, text, jsonb) from public, anon, authenticated;

revoke execute on function public.submit_student_claim(text, text, text, text, text, text, text, text) from public, anon;
revoke execute on function public.recheck_my_claim() from public, anon;
revoke execute on function public.decide_student_claim(uuid, text, text, text, public.programme, uuid) from public, anon;
revoke execute on function public.records_overview() from public, anon;
grant execute on function public.submit_student_claim(text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.recheck_my_claim() to authenticated;
grant execute on function public.decide_student_claim(uuid, text, text, text, public.programme, uuid) to authenticated;
grant execute on function public.records_overview() to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.records_sync_start(text, text, text) to service_role;
    grant execute on function public.records_upsert(uuid, jsonb) to service_role;
    grant execute on function public.records_sync_finish(uuid, text, jsonb) to service_role;
  end if;
end $$;
