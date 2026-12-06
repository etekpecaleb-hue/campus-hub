-- Campus Hub · Trends uploads through a video provider (Mux or Cloudflare Stream).
--
-- Videos never pass through our servers or Supabase Storage. The app asks the video-upload-url
-- function for a one-time direct-upload address (the provider's secret key stays in the function),
-- sends the file straight to the provider, then asks the same function how it's going. When the
-- provider has finished preparing the video, the function publishes it as a clip with the
-- provider's playback addresses (a light file for Data Saver, a sharper one, and a poster).
--
-- clip_uploads keeps each upload from "asked for an address" to "published". Only the server writes
-- it (the functions below run with the service role); the author and their campus team can read it.

create table public.clip_uploads (
  id         uuid primary key default gen_random_uuid(),
  campus_id  text not null references public.campuses (id),
  author_id  uuid not null references public.profiles (id) on delete cascade,
  provider   text not null check (provider in ('mux', 'cloudflare')),
  upload_id  text,                                   -- Mux: the direct upload's id; Cloudflare: the video's uid
  asset_id   text,                                   -- Mux: the asset made from the upload (Cloudflare: same as upload_id)
  status     text not null default 'creating'
               check (status in ('creating', 'waiting', 'processing', 'ready', 'errored')),
  caption    text not null default '' check (length(caption) <= 2200),
  topics     text[] not null default '{}' check (topics <@ array['food', 'sports', 'music', 'study', 'campus']),
  clip_id    uuid references public.clips (id) on delete set null,
  error      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, upload_id)
);
create index clip_uploads_author_idx on public.clip_uploads (author_id, created_at desc);

alter table public.clip_uploads enable row level security;
revoke all on public.clip_uploads from anon, authenticated;
grant select on public.clip_uploads to authenticated;
create policy "authors and their campus team read uploads" on public.clip_uploads for select to authenticated
  using (author_id = auth.uid() or (is_ops() and campus_id = my_campus()));

-- ── Server-only actions (video-upload-url) ──────────────────────────────────────────────────

-- Uploads one person may start in an hour; the provider bills for every one.
create function public.clip_upload_limit() returns int language sql immutable as $$ select 10 $$;

-- Before asking the provider for an address: may this person post a clip? Verified students and
-- staff may (as for posts), not suspended accounts, and not while their campus is paused.
create function public.video_upload_start(p_user uuid, p_provider text, p_caption text, p_topics text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  campus text;
  new_id uuid;
begin
  select campus_id into campus from profiles where id = p_user;
  if campus is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from user_roles where user_id = p_user and campus_id = campus and role in ('student', 'staff')) then
    raise exception 'verified_students_and_staff_only';
  end if;
  if is_suspended(p_user) then raise exception 'suspended'; end if;
  if exists (select 1 from campuses where id = campus and paused) then raise exception 'campus_paused'; end if;
  if (select count(*) from clip_uploads where author_id = p_user and created_at > now() - interval '1 hour') >= clip_upload_limit() then
    raise exception 'too_many_uploads';
  end if;
  if not (coalesce(p_topics, '{}') <@ array['food', 'sports', 'music', 'study', 'campus']) then raise exception 'bad_topic'; end if;

  insert into clip_uploads (campus_id, author_id, provider, caption, topics)
  values (campus, p_user, p_provider, left(coalesce(p_caption, ''), 2200), coalesce(p_topics, '{}'))
  returning id into new_id;
  return new_id;
end $$;

-- The provider gave us an address: remember its upload id.
create function public.video_upload_created(p_id uuid, p_upload_id text) returns void
language sql security definer set search_path = public as $$
  update clip_uploads set upload_id = p_upload_id, status = 'waiting', updated_at = now() where id = p_id and status = 'creating'
$$;

-- One upload, for the person it belongs to (status checks).
create function public.video_upload_for(p_user uuid, p_id uuid) returns setof public.clip_uploads
language sql stable security definer set search_path = public as $$
  select * from clip_uploads where id = p_id and author_id = p_user
$$;

-- The file arrived and the provider is preparing it.
create function public.video_upload_processing(p_id uuid, p_asset_id text) returns void
language sql security definer set search_path = public as $$
  update clip_uploads set asset_id = coalesce(p_asset_id, asset_id), status = 'processing', updated_at = now()
   where id = p_id and status in ('waiting', 'processing')
$$;

-- Ready to play: publish the clip (once, however many times this is called) and return its id.
create function public.video_upload_ready(p_id uuid, p_asset_id text, p_low text, p_high text, p_poster text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  u clip_uploads;
  new_clip uuid;
begin
  select * into u from clip_uploads where id = p_id for update;
  if u.id is null then raise exception 'not_found'; end if;
  if u.clip_id is not null then return u.clip_id; end if;
  if u.status = 'errored' then raise exception 'upload_failed'; end if;
  if coalesce(p_low, '') = '' or coalesce(p_high, '') = '' then raise exception 'playback_required'; end if;

  insert into clips (campus_id, author_id, caption, video_low, video_high, poster_url, topics)
  values (u.campus_id, u.author_id, u.caption, p_low, p_high, p_poster, u.topics)
  returning id into new_clip;
  update clip_uploads set asset_id = coalesce(p_asset_id, asset_id), status = 'ready', clip_id = new_clip, error = null, updated_at = now()
   where id = u.id;
  return new_clip;
end $$;

-- The provider couldn't take it (wrong format, too long, never arrived).
create function public.video_upload_failed(p_id uuid, p_error text) returns void
language sql security definer set search_path = public as $$
  update clip_uploads set status = 'errored', error = left(coalesce(p_error, 'failed'), 300), updated_at = now()
   where id = p_id and status <> 'ready'
$$;

-- The webhook's way back to an upload: by our id (Mux passthrough, Cloudflare meta), or by the
-- provider's own upload or asset id.
create function public.video_upload_find(p_provider text, p_id uuid, p_ref text) returns setof public.clip_uploads
language sql stable security definer set search_path = public as $$
  select * from clip_uploads
   where provider = p_provider
     and ((p_id is not null and id = p_id) or (coalesce(p_ref, '') <> '' and (upload_id = p_ref or asset_id = p_ref)))
   order by (id = p_id) desc nulls last
   limit 1
$$;

revoke execute on function public.video_upload_start(uuid, text, text, text[]), public.video_upload_created(uuid, text),
  public.video_upload_for(uuid, uuid), public.video_upload_processing(uuid, text), public.video_upload_ready(uuid, text, text, text, text),
  public.video_upload_failed(uuid, text), public.video_upload_find(text, uuid, text) from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.video_upload_start(uuid, text, text, text[]), public.video_upload_created(uuid, text),
      public.video_upload_for(uuid, uuid), public.video_upload_processing(uuid, text), public.video_upload_ready(uuid, text, text, text, text),
      public.video_upload_failed(uuid, text), public.video_upload_find(text, uuid, text) to service_role;
  end if;
end $$;
