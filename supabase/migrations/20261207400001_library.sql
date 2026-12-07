-- Campus Hub · the library on live data: filing, review, search, downloads, copyright takedowns.
--
-- Documents are filed by course code, faculty, department, level and type (past questions, lecture
-- notes, textbooks, handouts, projects). A student's upload waits for a reviewer:
--
--   review (submitted) ──► live (approved)
--                     └──► declined (rejected, with an optional note)
--   live ──► removed (taken down, e.g. after a copyright report) ──► live (restored by the team)
--
-- Who reviews (a proposal for the university to confirm):
--   · lecturers and other staff on the campus; their own uploads go live at once, as in the app;
--   · library reps: students (class reps) or library staff whom a lecturer or the Campus Hub team
--     names for a department, or the team names for the whole campus. They approve and decline
--     submissions, never their own;
--   · the Campus Hub team (ops) on its campus.
-- Takedowns and copyright reports are for staff and the team, not reps. Only the team restores.
--
-- Reviewers either call review_library_doc() or update status directly (the staff portal does);
-- column grants and library_docs_review_guard keep a direct update to the review columns.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Documents
-- ════════════════════════════════════════════════════════════════════════════════════════════

alter table public.library_docs drop constraint library_docs_status_check;
alter table public.library_docs add constraint library_docs_status_check
  check (status in ('review', 'live', 'declined', 'removed'));

alter table public.library_docs
  add column faculty_id  uuid references public.faculties (id),     -- filled from the department
  add column review_note text,                                        -- why it was declined or removed
  add column verified    boolean not null default false,              -- approved or shared by staff
  add column downloads   integer not null default 0 check (downloads >= 0);  -- distinct downloaders

-- New rows only: older rows (seeds, imports) are left as they are.
alter table public.library_docs
  add constraint library_docs_title_length check (length(title) between 3 and 160) not valid,
  add constraint library_docs_code_length check (length(course_code) between 2 and 20) not valid,
  add constraint library_docs_summary_length check (summary is null or length(summary) <= 2000) not valid,
  add constraint library_docs_note_length check (review_note is null or length(review_note) <= 500) not valid;

alter table public.library_saves add column saved_at timestamptz not null default now();

-- 'csc301', 'CSC-301' and 'csc  301' are all 'CSC 301', the way courses.code writes it.
create function public.library_course_code(p text) returns text
language sql immutable parallel safe as $$
  select case
    when p ~ '^\s*[A-Za-z]{2,4}\s*-?\s*[0-9]{3}[A-Za-z]?\s*$'
      then upper(regexp_replace(p, '^\s*([A-Za-z]{2,4})\s*-?\s*([0-9]{3}[A-Za-z]?)\s*$', '\1 \2'))
    else upper(regexp_replace(trim(p), '\s+', ' ', 'g'))
  end
$$;

-- array_to_string is only "stable"; for text[] it never changes, which a generated column needs.
create function public.library_words(p text[]) returns text
language sql immutable parallel safe as $$ select array_to_string(p, ' ') $$;

-- Full-text search. Plain words ('simple') keep course codes and exact terms; English stems let
-- "structure" find "Structures". The code is also indexed without its space ('csc301').
alter table public.library_docs add column search tsvector generated always as (
  setweight(to_tsvector('simple', course_code || ' ' || replace(course_code, ' ', '')), 'A') ||
  setweight(to_tsvector('simple', title), 'A') ||
  setweight(to_tsvector('english', title), 'A') ||
  setweight(to_tsvector('simple', coalesce(course_title, '')), 'B') ||
  setweight(to_tsvector('english', coalesce(course_title, '')), 'B') ||
  setweight(to_tsvector('english', coalesce(summary, '')), 'C') ||
  setweight(to_tsvector('english', public.library_words(contents)), 'D')
) stored;

create index library_docs_search_idx on public.library_docs using gin (search);
create index library_docs_browse_idx on public.library_docs (campus_id, department_id, level) where status = 'live';
create index library_docs_faculty_idx on public.library_docs (campus_id, faculty_id) where status = 'live';
create index library_docs_queue_idx on public.library_docs (campus_id, created_at) where status = 'review';
create index library_docs_uploader_idx on public.library_docs (uploader_id);

-- What someone typed, as a prefix search: "data struct" finds "Data Structures". Up to 8 words.
create function public.library_query(p text) returns tsquery
language plpgsql immutable parallel safe as $$
declare
  words text[] := array(
    select w from regexp_split_to_table(lower(coalesce(p, '')), '[^a-z0-9]+') as w where w <> '' limit 8
  );
  body text;
begin
  if cardinality(words) = 0 then return null; end if;
  body := array_to_string(words, ' & ') || ':*';
  return to_tsquery('simple', body) || to_tsquery('english', body);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Library reps and who may review
-- ════════════════════════════════════════════════════════════════════════════════════════════

create table public.library_reps (
  id            uuid primary key default gen_random_uuid(),
  campus_id     text not null references public.campuses (id),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  department_id uuid references public.departments (id),   -- null: the whole campus
  granted_by    uuid references public.profiles (id) default auth.uid(),
  granted_at    timestamptz not null default now(),
  unique nulls not distinct (user_id, department_id)
);

create function public.is_library_rep(p_campus text, p_department uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from library_reps r
     where r.user_id = auth.uid() and r.campus_id = p_campus and p_campus = my_campus()
       and (r.department_id is null or r.department_id = p_department)
  )
$$;

-- May the signed-in person approve or decline this document? Never their own upload.
create function public.can_review_library(p_campus text, p_department uuid, p_uploader uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and p_campus = my_campus()
     and p_uploader is distinct from auth.uid()
     and not is_suspended(auth.uid())
     and (has_role('staff') or is_ops() or is_library_rep(p_campus, p_department))
$$;

-- Copyright reports, takedowns and naming reps: staff and the Campus Hub team on the campus.
create function public.can_moderate_library(p_campus text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and p_campus = my_campus()
     and not is_suspended(auth.uid())
     and (has_role('staff') or is_ops())
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Downloads, reports and the review log
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- One row per person and document: downloads counts people, so nobody can inflate it.
create table public.library_downloads (
  doc_id   uuid not null references public.library_docs (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  first_at timestamptz not null default now(),
  last_at  timestamptz not null default now(),
  times    integer not null default 1,
  primary key (doc_id, user_id)
);

create table public.library_reports (
  id           uuid primary key default gen_random_uuid(),
  doc_id       uuid not null references public.library_docs (id) on delete cascade,
  campus_id    text not null references public.campuses (id),
  reporter_id  uuid not null references public.profiles (id) on delete cascade,
  reason       text not null check (reason in ('copyright', 'wrong_course', 'spam', 'offensive', 'other')),
  detail       text not null default '' check (length(detail) <= 1000),
  status       text not null default 'open' check (status in ('open', 'upheld', 'dismissed')),
  handled_by   uuid references public.profiles (id),
  handled_at   timestamptz,
  handled_note text check (handled_note is null or length(handled_note) <= 500),
  created_at   timestamptz not null default now()
);
create unique index library_reports_one_open on public.library_reports (doc_id, reporter_id) where status = 'open';
create index library_reports_queue_idx on public.library_reports (campus_id, created_at) where status = 'open';

-- What happened to each document and who did it. Moderators read it; reporters stay private.
create table public.library_log (
  id         bigint generated always as identity primary key,
  doc_id     uuid not null references public.library_docs (id) on delete cascade,
  campus_id  text not null references public.campuses (id),
  actor_id   uuid references public.profiles (id) on delete set null,
  action     text not null check (action in ('submitted', 'approved', 'declined', 'reported', 'dismissed', 'removed', 'restored')),
  note       text,
  at         timestamptz not null default now()
);
create index library_log_doc_idx on public.library_log (doc_id, at);

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Triggers on library_docs
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Tidy what the phone sent and fill the filing from the course list. Uploads through the API get
-- the uploader's real standing (staff → Lecturer, rep → Class Rep), never what the phone claimed.
create function public.library_docs_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare c courses;
begin
  new.course_code := library_course_code(new.course_code);
  select * into c from courses where campus_id = new.campus_id and code = new.course_code;
  if found then
    new.course_title  := coalesce(nullif(trim(new.course_title), ''), c.title);
    new.department_id := coalesce(new.department_id, c.department_id);
    new.level         := coalesce(nullif(trim(new.level), ''), c.level, new.level);
  end if;
  new.faculty_id := (select faculty_id from departments where id = new.department_id);

  if tg_op = 'INSERT' and auth.uid() is not null then
    new.uploader_role := case
      when exists (select 1 from user_roles r where r.user_id = new.uploader_id and r.campus_id = new.campus_id and r.role = 'staff')
        then case when new.uploader_role = 'Library' then 'Library' else 'Lecturer' end
      when exists (select 1 from library_reps r where r.user_id = new.uploader_id and r.campus_id = new.campus_id
                     and (r.department_id is null or r.department_id = new.department_id))
        then 'Class Rep'
      else 'Student'
    end;
    new.downloads   := 0;
    new.verified    := false;
    new.review_note := null;
    if (select count(*) from library_docs d where d.uploader_id = new.uploader_id and d.created_at > now() - interval '1 day') >= 20 then
      raise exception 'too_many_uploads';
    end if;
  end if;
  return new;
end $$;

create trigger library_docs_fill before insert or update of course_code, department_id on public.library_docs
  for each row execute function public.library_docs_fill();

-- A reviewer editing through the API may only move a document out of review, and is stamped as
-- the reviewer. The actions in this file (security definer) and the server are trusted.
create function public.library_docs_review_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if old.status <> 'review' or new.status not in ('live', 'declined') then raise exception 'bad_review'; end if;
  new.reviewed_by := auth.uid();
  new.reviewed_at := now();
  new.verified    := new.status = 'live' and (has_role('staff') or is_ops());
  new.review_note := nullif(left(trim(coalesce(new.review_note, '')), 500), '');
  return new;
end $$;

create trigger library_docs_review_guard before update on public.library_docs
  for each row execute function public.library_docs_review_guard();

-- Log the upload. Staff share straight to the library (as the staff portal does today).
create function public.library_docs_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into library_log (doc_id, campus_id, actor_id, action) values (new.id, new.campus_id, new.uploader_id, 'submitted');
  if new.status = 'review' and exists (
    select 1 from user_roles r where r.user_id = new.uploader_id and r.campus_id = new.campus_id and r.role = 'staff'
  ) then
    update library_docs set status = 'live', reviewed_by = new.uploader_id, reviewed_at = now(), verified = true
     where id = new.id;
  end if;
  return null;
end $$;

create trigger library_docs_after_insert after insert on public.library_docs
  for each row execute function public.library_docs_after_insert();

-- Every status change is logged and the uploader hears about it (not when they approved it
-- themselves), in the app they use (shared_app_portal: student or staff). No file links in alerts.
create function public.library_docs_after_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  act    text;
  quoted text := '“' || new.title || '”';
begin
  if new.status is not distinct from old.status then return null; end if;
  act := case
    when new.status = 'live' and old.status = 'removed' then 'restored'
    when new.status = 'live' then 'approved'
    when new.status = 'declined' then 'declined'
    when new.status = 'removed' then 'removed'
  end;
  if act is null then return null; end if;
  insert into library_log (doc_id, campus_id, actor_id, action, note)
  values (new.id, new.campus_id, coalesce(auth.uid(), new.reviewed_by), act, new.review_note);

  if new.reviewed_by is distinct from new.uploader_id then
    if act = 'approved' then
      perform notify_user(new.uploader_id, 'account', 'campus', 'checkmark-circle', 'Your upload is in the library',
        quoted || ' is live for ' || new.course_code || '.', '/library/' || new.id);
    elsif act = 'declined' then
      perform notify_user(new.uploader_id, 'account', 'campus', 'close-circle', 'Your upload wasn’t approved',
        quoted || coalesce(': ' || new.review_note, ' was not added to the library.'), '/library');
    elsif act = 'removed' then
      perform notify_user(new.uploader_id, 'account', 'campus', 'alert-circle', 'Your upload was taken down',
        quoted || coalesce(': ' || new.review_note, ' was removed from the library.'), '/library');
    elsif act = 'restored' then
      perform notify_user(new.uploader_id, 'account', 'campus', 'refresh-circle', 'Your upload is back',
        quoted || ' is in the library again.', '/library/' || new.id);
    end if;
  end if;
  return null;
end $$;

create trigger library_docs_after_change after update of status on public.library_docs
  for each row execute function public.library_docs_after_change();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Who sees and edits what
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Replaces "lecturers and the team review" (security migration), which let any staff member
-- change any column. Reviewers may now touch only the review columns, only while in review.
drop policy "lecturers and the team review" on public.library_docs;
create policy "reviewers approve or decline" on public.library_docs for update to authenticated
  using (status = 'review' and can_review_library(campus_id, department_id, uploader_id))
  with check (can_review_library(campus_id, department_id, uploader_id));
create policy "library reps read what they review" on public.library_docs for select to authenticated
  using ((status = 'review' and can_review_library(campus_id, department_id, uploader_id)) or reviewed_by = auth.uid());

revoke update on public.library_docs from authenticated;
grant update (status, reviewed_by, reviewed_at, review_note) on public.library_docs to authenticated;

alter table public.library_reps enable row level security;
alter table public.library_downloads enable row level security;
alter table public.library_reports enable row level security;
alter table public.library_log enable row level security;
revoke all on public.library_reps, public.library_downloads, public.library_reports, public.library_log from anon, authenticated;
grant select on public.library_reps, public.library_downloads, public.library_reports, public.library_log to authenticated;

create policy "reps and moderators see reps" on public.library_reps for select to authenticated
  using (user_id = auth.uid() or can_moderate_library(campus_id));
create policy "own downloads" on public.library_downloads for select to authenticated using (user_id = auth.uid());
create policy "reporters and moderators see reports" on public.library_reports for select to authenticated
  using (reporter_id = auth.uid() or can_moderate_library(campus_id));
create policy "moderators read the library log" on public.library_log for select to authenticated
  using (can_moderate_library(campus_id));

-- Library reps open the files they review (media migration: lecturers, the team and the uploader
-- already could). Same signature, so the storage policies keep using it.
create or replace function public.media_library_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select media_owned(p_name) or exists (
    select 1 from library_docs d
    where d.file_path = p_name
      and d.campus_id = my_campus()
      and (d.status = 'live' or d.uploader_id = auth.uid() or has_role('staff') or is_ops()
           or (d.status = 'review' and is_library_rep(d.campus_id, d.department_id)))
  )
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Browsing and search
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Documents as the app lists them, with names. Row-level security applies (security invoker).
create view public.library_shelf with (security_invoker = true) as
select d.id, d.campus_id, d.title, d.course_code, d.course_title, d.type, d.level,
       d.department_id, dep.name as department, d.faculty_id, f.name as faculty,
       d.uploader_id, nullif(trim(p.first_name || ' ' || p.last_name), '') as uploader_name, d.uploader_role,
       d.session, d.pages, d.size_bytes, d.file_path, d.summary, d.contents,
       d.status, d.verified, d.downloads, d.review_note, d.reviewed_at, d.created_at
  from public.library_docs d
  left join public.departments dep on dep.id = d.department_id
  left join public.faculties f on f.id = d.faculty_id
  left join public.profiles p on p.id = d.uploader_id;

revoke all on public.library_shelf from anon, authenticated;
grant select on public.library_shelf to authenticated;

-- Search and filter live documents on your campus, best match first (then most downloaded).
create function public.search_library(
  p_query text default null, p_course text default null, p_type text default null, p_level text default null,
  p_department uuid default null, p_faculty uuid default null, p_limit int default 30, p_offset int default 0
) returns setof public.library_shelf
language sql stable set search_path = public as $$
  with q as (select library_query(p_query) as tsq)
  select s.*
    from library_shelf s
    join library_docs d on d.id = s.id
    cross join q
   where s.status = 'live' and s.campus_id = my_campus()
     and (p_course is null or s.course_code = library_course_code(p_course))
     and (p_type is null or s.type = p_type)
     and (p_level is null or s.level = p_level)
     and (p_department is null or s.department_id = p_department)
     and (p_faculty is null or s.faculty_id = p_faculty)
     and (q.tsq is null or d.search @@ q.tsq)
   order by case when q.tsq is null then 0 else ts_rank_cd(d.search, q.tsq) end desc, s.downloads desc, s.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Courses that have live documents on your campus, for browsing by course.
create function public.library_courses(p_department uuid default null, p_level text default null)
returns table (course_code text, course_title text, department_id uuid, level text, docs bigint, past_questions bigint, downloads bigint)
language sql stable set search_path = public as $$
  select d.course_code,
         coalesce(min(c.title), min(d.course_title)),
         (array_agg(d.department_id) filter (where d.department_id is not null))[1],
         min(d.level),
         count(*),
         count(*) filter (where d.type = 'Past questions'),
         coalesce(sum(d.downloads), 0)::bigint
    from library_docs d
    left join courses c on c.campus_id = d.campus_id and c.code = d.course_code
   where d.status = 'live' and d.campus_id = my_campus()
     and (p_department is null or d.department_id = p_department)
     and (p_level is null or d.level = p_level)
   group by d.course_code
   order by d.course_code
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Actions
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Approve or decline (the same rules as a direct update: it runs as the caller).
create function public.review_library_doc(p_doc uuid, p_approve boolean, p_note text default null) returns text
language plpgsql set search_path = public as $$
declare s text;
begin
  update library_docs
     set status = case when p_approve then 'live' else 'declined' end,
         review_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
   where id = p_doc and status = 'review'
  returning status into s;
  if s is null then raise exception 'not_in_review'; end if;
  return s;
end $$;

-- Count a download (once per person) and, for offline copies, remember it on the phone's behalf.
create function public.record_library_download(p_doc uuid, p_offline boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  d     library_docs;
  first boolean;
  total integer;
begin
  select * into d from library_docs where id = p_doc;
  if not found or d.campus_id is distinct from my_campus() or not (
    d.status = 'live' or d.uploader_id = auth.uid() or can_moderate_library(d.campus_id)
    or (d.status = 'review' and can_review_library(d.campus_id, d.department_id, d.uploader_id))
  ) then
    raise exception 'doc_not_found';
  end if;
  total := d.downloads;
  insert into library_downloads (doc_id, user_id) values (p_doc, auth.uid())
  on conflict (doc_id, user_id) do update set last_at = now(), times = library_downloads.times + 1
  returning (xmax = 0) into first;
  if first and d.status = 'live' then
    update library_docs set downloads = downloads + 1 where id = p_doc returning downloads into total;
  end if;
  if p_offline then
    insert into library_progress (doc_id, user_id, downloaded) values (p_doc, auth.uid(), true)
    on conflict (doc_id, user_id) do update set downloaded = true, updated_at = now();
  end if;
  return total;
end $$;

-- Report a live document. Reporting twice returns the open report.
create function public.report_library_doc(p_doc uuid, p_reason text, p_detail text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  d   library_docs;
  rid uuid;
begin
  select * into d from library_docs where id = p_doc;
  if not found or d.campus_id is distinct from my_campus() or d.status <> 'live' then raise exception 'doc_not_found'; end if;
  if is_suspended(auth.uid()) then raise exception 'suspended'; end if;
  if p_reason is null or p_reason not in ('copyright', 'wrong_course', 'spam', 'offensive', 'other') then raise exception 'bad_reason'; end if;
  insert into library_reports (doc_id, campus_id, reporter_id, reason, detail)
  values (p_doc, d.campus_id, auth.uid(), p_reason, left(trim(coalesce(p_detail, '')), 1000))
  on conflict (doc_id, reporter_id) where status = 'open' do nothing
  returning id into rid;
  if rid is null then
    select id into rid from library_reports where doc_id = p_doc and reporter_id = auth.uid() and status = 'open';
    return rid;
  end if;
  insert into library_log (doc_id, campus_id, actor_id, action, note) values (p_doc, d.campus_id, auth.uid(), 'reported', p_reason);
  return rid;
end $$;

-- Take a document down (staff or the team). Open reports on it are upheld. Whatever AI study help
-- made from it is deleted by a trigger (20261207400002_study_ai.sql), so nothing derived from it is
-- served again.
create function public.take_down_library_doc(p_doc uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  d    library_docs;
  note text := left(trim(coalesce(p_reason, '')), 500);
begin
  select * into d from library_docs where id = p_doc for update;
  if not found or not can_moderate_library(d.campus_id) then raise exception 'not_allowed'; end if;
  if d.status = 'removed' then return; end if;
  if length(note) < 4 then raise exception 'reason_needed'; end if;
  update library_docs set status = 'removed', review_note = note, reviewed_by = auth.uid(), reviewed_at = now(), verified = false
   where id = p_doc;
  update library_reports set status = 'upheld', handled_by = auth.uid(), handled_at = now(), handled_note = note
   where doc_id = p_doc and status = 'open';
end $$;

-- Keep a reported document (staff or the team).
create function public.dismiss_library_report(p_report uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r library_reports;
begin
  select * into r from library_reports where id = p_report for update;
  if not found or not can_moderate_library(r.campus_id) then raise exception 'not_allowed'; end if;
  if r.status <> 'open' then return; end if;
  update library_reports set status = 'dismissed', handled_by = auth.uid(), handled_at = now(),
         handled_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
   where id = p_report;
  insert into library_log (doc_id, campus_id, actor_id, action, note) values (r.doc_id, r.campus_id, auth.uid(), 'dismissed', r.reason);
end $$;

-- Put a taken-down document back (the Campus Hub team only, e.g. after an appeal).
create function public.restore_library_doc(p_doc uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare d library_docs;
begin
  select * into d from library_docs where id = p_doc for update;
  if not found or d.campus_id is distinct from my_campus() or not is_ops() or is_suspended(auth.uid()) then raise exception 'not_allowed'; end if;
  if d.status <> 'removed' then raise exception 'not_removed'; end if;
  update library_docs set status = 'live', review_note = nullif(left(trim(coalesce(p_note, '')), 500), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_doc;
end $$;

-- Name a library rep (a verified student or staff member on the campus). Lecturers name reps for
-- a department; only the team names campus-wide reps.
create function public.appoint_library_rep(p_user uuid, p_department uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if not can_moderate_library(my_campus()) then raise exception 'not_allowed'; end if;
  if p_department is null and not is_ops() then raise exception 'campus_wide_needs_team'; end if;
  if not exists (select 1 from user_roles where user_id = p_user and campus_id = my_campus() and role in ('student', 'staff')) then
    raise exception 'person_not_found';
  end if;
  if p_department is not null and not exists (select 1 from departments where id = p_department and campus_id = my_campus()) then
    raise exception 'department_not_found';
  end if;
  insert into library_reps (campus_id, user_id, department_id, granted_by) values (my_campus(), p_user, p_department, auth.uid())
  on conflict (user_id, department_id) do nothing
  returning id into rid;
  if rid is null then
    select id into rid from library_reps where user_id = p_user and department_id is not distinct from p_department;
  end if;
  return rid;
end $$;

create function public.remove_library_rep(p_user uuid, p_department uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_moderate_library(my_campus()) then raise exception 'not_allowed'; end if;
  if p_department is null and not is_ops() then raise exception 'campus_wide_needs_team'; end if;
  delete from library_reps where user_id = p_user and campus_id = my_campus() and department_id is not distinct from p_department;
end $$;

-- The review queue: submissions you may review, and (for staff and the team) live documents with
-- open reports. Oldest first.
create function public.library_queue()
returns table (
  id uuid, title text, course_code text, course_title text, type text, level text, department text,
  uploader_name text, uploader_role text, pages int, size_bytes bigint, file_path text, status text,
  created_at timestamptz, open_reports bigint, report_reasons text[]
)
language sql stable security definer set search_path = public as $$
  select d.id, d.title, d.course_code, d.course_title, d.type, d.level, dep.name,
         nullif(trim(p.first_name || ' ' || p.last_name), ''), d.uploader_role, d.pages, d.size_bytes, d.file_path, d.status,
         d.created_at,
         (select count(*) from library_reports r where r.doc_id = d.id and r.status = 'open'),
         coalesce((select array_agg(distinct r.reason) from library_reports r where r.doc_id = d.id and r.status = 'open'), '{}')
    from library_docs d
    left join departments dep on dep.id = d.department_id
    left join profiles p on p.id = d.uploader_id
   where d.campus_id = my_campus()
     and ((d.status = 'review' and can_review_library(d.campus_id, d.department_id, d.uploader_id))
       or (d.status = 'live' and can_moderate_library(d.campus_id)
           and exists (select 1 from library_reports r where r.doc_id = d.id and r.status = 'open')))
   order by d.created_at
   limit 200
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Execute grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

do $$
declare f text;
begin
  -- People signed in to the app.
  foreach f in array array[
    'public.search_library(text, text, text, text, uuid, uuid, int, int)',
    'public.library_courses(uuid, text)',
    'public.review_library_doc(uuid, boolean, text)',
    'public.record_library_download(uuid, boolean)',
    'public.report_library_doc(uuid, text, text)',
    'public.take_down_library_doc(uuid, text)',
    'public.dismiss_library_report(uuid, text)',
    'public.restore_library_doc(uuid, text)',
    'public.appoint_library_rep(uuid, uuid)',
    'public.remove_library_rep(uuid, uuid)',
    'public.library_queue()'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- Triggers only.
  foreach f in array array[
    'public.library_docs_fill()',
    'public.library_docs_review_guard()',
    'public.library_docs_after_insert()',
    'public.library_docs_after_change()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
