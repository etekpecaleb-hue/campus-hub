-- Campus Hub · AI study help: summaries, flashcards and quizzes from library documents.
--
-- The study-ai edge function (supabase/functions/study-ai) is the only caller; every table here is
-- server only. It works from live documents' text alone (never anything about the student):
--   · library_doc_text caches the text it extracted from a document's file;
--   · library_ai_results caches each result per document, kind and variant (prompt version and
--     model), so the second student to ask gets the first student's answer for free;
--   · library_ai_usage counts what each person asked for, per campus day, for the daily limit.
-- A document that is taken down loses its cached text and results.

create table public.library_doc_text (
  doc_id       uuid primary key references public.library_docs (id) on delete cascade,
  method       text not null check (method in ('pdf', 'docx', 'pptx', 'text', 'none')),
  pages        integer,
  chars        integer not null default 0,
  coverage     numeric(4, 3) not null default 1 check (coverage >= 0 and coverage <= 1),  -- 1 = the whole document
  body         text not null default '',
  extracted_at timestamptz not null default now()
);

create table public.library_ai_results (
  doc_id             uuid not null references public.library_docs (id) on delete cascade,
  kind               text not null check (kind in ('summary', 'flashcards', 'quiz')),
  variant            text not null check (length(variant) between 1 and 80),   -- 'v1/claude-haiku-5-5'
  status             text not null default 'pending' check (status in ('pending', 'ready')),
  content            jsonb,
  model              text,
  input_tokens       integer,
  output_tokens      integer,
  cache_read_tokens  integer,
  cache_write_tokens integer,
  started_at         timestamptz not null default now(),
  created_at         timestamptz,
  primary key (doc_id, kind, variant)
);

create table public.library_ai_usage (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  campus_id  text not null references public.campuses (id),
  doc_id     uuid references public.library_docs (id) on delete set null,
  kind       text not null,
  day        date not null,             -- the campus's own calendar day
  generated  boolean not null,          -- true when it asked the model (counts toward the limit)
  created_at timestamptz not null default now()
);
create index library_ai_usage_day_idx on public.library_ai_usage (user_id, day);

alter table public.library_doc_text enable row level security;
alter table public.library_ai_results enable row level security;
alter table public.library_ai_usage enable row level security;
revoke all on public.library_doc_text, public.library_ai_results, public.library_ai_usage from anon, authenticated;

-- Taken down: forget everything made from it.
create function public.study_ai_forget() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from library_ai_results where doc_id = new.id;
  delete from library_doc_text where doc_id = new.id;
  return null;
end $$;

create trigger library_docs_forget_ai after update of status on public.library_docs
  for each row when (new.status = 'removed') execute function public.study_ai_forget();

-- Start a request. Returns {state}:
--   'ready'       the cached result (content, model, created_at, coverage); free, not counted;
--   'pending'     someone else's request for the same result is running: ask again shortly;
--   'limit'       this person used today's generations (used, limit);
--   'unavailable' the document isn't live (any more);
--   'not_allowed' not a student or staff member on the document's campus, or suspended;
--   'generate'    go ahead: usage_id, used, limit, the document's filing (doc) and its cached
--                 text (text: null until study_ai_save_text has run once).
create function public.study_ai_begin(p_user uuid, p_doc uuid, p_kind text, p_variant text, p_daily_limit int)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d        library_docs;
  r        library_ai_results;
  today    date;
  used     int;
  got      boolean;
  usage_id bigint;
begin
  if p_kind is null or p_kind not in ('summary', 'flashcards', 'quiz') then raise exception 'bad_kind'; end if;
  select * into d from library_docs where id = p_doc;
  if not found or d.status <> 'live' then return jsonb_build_object('state', 'unavailable'); end if;
  if not exists (select 1 from profiles where id = p_user and campus_id = d.campus_id)
     or not exists (select 1 from user_roles where user_id = p_user and campus_id = d.campus_id and role in ('student', 'staff'))
     or is_suspended(p_user)
  then
    return jsonb_build_object('state', 'not_allowed');
  end if;

  -- One request at a time per person, so two tabs can't both slip under the limit.
  perform pg_advisory_xact_lock(hashtext('study_ai:' || p_user::text));
  today := (now() at time zone (select time_zone from campuses where id = d.campus_id))::date;

  select * into r from library_ai_results where doc_id = p_doc and kind = p_kind and variant = p_variant;
  if found and r.status = 'ready' then
    insert into library_ai_usage (user_id, campus_id, doc_id, kind, day, generated) values (p_user, d.campus_id, p_doc, p_kind, today, false);
    return jsonb_build_object('state', 'ready', 'content', r.content, 'model', r.model, 'created_at', r.created_at,
                              'coverage', coalesce((select coverage from library_doc_text where doc_id = p_doc), 1));
  end if;
  if found and r.started_at > now() - interval '3 minutes' then
    return jsonb_build_object('state', 'pending');
  end if;

  select count(*) into used from library_ai_usage where user_id = p_user and day = today and generated;
  if used >= greatest(coalesce(p_daily_limit, 0), 0) then
    return jsonb_build_object('state', 'limit', 'used', used, 'limit', p_daily_limit);
  end if;

  insert into library_ai_results (doc_id, kind, variant) values (p_doc, p_kind, p_variant)
  on conflict (doc_id, kind, variant) do update set started_at = now()
   where library_ai_results.status = 'pending' and library_ai_results.started_at <= now() - interval '3 minutes'
  returning true into got;
  if not coalesce(got, false) then return jsonb_build_object('state', 'pending'); end if;

  insert into library_ai_usage (user_id, campus_id, doc_id, kind, day, generated)
  values (p_user, d.campus_id, p_doc, p_kind, today, true)
  returning id into usage_id;

  return jsonb_build_object(
    'state', 'generate', 'usage_id', usage_id, 'used', used + 1, 'limit', p_daily_limit,
    'doc', jsonb_build_object('title', d.title, 'course_code', d.course_code, 'course_title', d.course_title,
                              'type', d.type, 'level', d.level, 'pages', d.pages, 'size_bytes', d.size_bytes,
                              'file_path', d.file_path),
    'text', (select jsonb_build_object('body', t.body, 'method', t.method, 'pages', t.pages, 'chars', t.chars, 'coverage', t.coverage)
               from library_doc_text t where t.doc_id = p_doc)
  );
end $$;

-- Cache the text extracted from a live document's file (and fill in its page count). p_coverage is
-- how much of the document the text covers: below 1 when a long document was cut short.
create function public.study_ai_save_text(p_doc uuid, p_method text, p_pages int, p_body text, p_coverage numeric)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from library_docs where id = p_doc and status = 'live') then return false; end if;
  insert into library_doc_text (doc_id, method, pages, chars, coverage, body)
  values (p_doc, p_method, p_pages, length(coalesce(p_body, '')), least(greatest(coalesce(p_coverage, 1), 0), 1), coalesce(p_body, ''))
  on conflict (doc_id) do update set method = excluded.method, pages = excluded.pages, chars = excluded.chars,
    coverage = excluded.coverage, body = excluded.body, extracted_at = now();
  if p_pages is not null and p_pages > 0 then
    update library_docs set pages = p_pages where id = p_doc and pages is null;
  end if;
  return true;
end $$;

-- Store a finished result. False when the document was taken down meanwhile: don't serve it.
create function public.study_ai_finish(p_doc uuid, p_kind text, p_variant text, p_content jsonb, p_model text, p_usage jsonb)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from library_docs where id = p_doc and status = 'live') then
    delete from library_ai_results where doc_id = p_doc and kind = p_kind and variant = p_variant;
    return false;
  end if;
  update library_ai_results
     set status = 'ready', content = p_content, model = p_model, created_at = now(),
         input_tokens       = nullif(p_usage ->> 'input_tokens', '')::int,
         output_tokens      = nullif(p_usage ->> 'output_tokens', '')::int,
         cache_read_tokens  = nullif(p_usage ->> 'cache_read_input_tokens', '')::int,
         cache_write_tokens = nullif(p_usage ->> 'cache_creation_input_tokens', '')::int
   where doc_id = p_doc and kind = p_kind and variant = p_variant;
  return found;
end $$;

-- The model call failed: free the slot and give the person their generation back.
create function public.study_ai_fail(p_doc uuid, p_kind text, p_variant text, p_usage_id bigint)
returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from library_ai_results where doc_id = p_doc and kind = p_kind and variant = p_variant and status = 'pending';
  delete from library_ai_usage where id = p_usage_id and generated;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.study_ai_begin(uuid, uuid, text, text, int)',
    'public.study_ai_save_text(uuid, text, int, text, numeric)',
    'public.study_ai_finish(uuid, text, text, jsonb, text, jsonb)',
    'public.study_ai_fail(uuid, text, text, bigint)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
  execute 'revoke execute on function public.study_ai_forget() from public, anon, authenticated';
end $$;
