-- Campus Hub · media and storage: the buckets every upload lands in, and who may read and write
-- each one (row-level security on storage.objects). The app's side is src/lib/media.
--
-- Every object's path starts with its campus, then its owner, and the rules read both straight
-- from the path (storage.foldername), the way Supabase recommends:
--   <campus>/<user id>/<file>     avatars, posts, listings, library, id-cards
--   <campus>/<store id>/<file>    products (product photos and store covers)
-- File names are random and never reused, so nothing is ever overwritten.
--
-- Public buckets (avatars, products) are served by the CDN to anyone with the link: what's in them
-- is meant to be seen, guests included. Everything else is private and read through short-lived
-- signed links, which the Storage API hands out only when the SELECT rule below allows it.
--
-- Size and type limits sit on the buckets, so the Storage API refuses a wrong file before any rule
-- runs. The app also shrinks photos on the phone before they're sent (src/lib/media/rules.ts).

-- ── Buckets ─────────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  -- Profile photos: public, written only by their owner.
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  -- Product photos and store covers: public (guests browse the Shop), written by the store's owner or manager.
  ('products', 'products', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  -- Feed posts and stories: only people on the same campus can read them.
  ('posts', 'posts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  -- Student-market listing photos: only people on the same campus can read them.
  ('listings', 'listings', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  -- Library files (up to 25 MB, as the app tells students): the uploader, then reviewers
  -- (lecturers, the team), then the campus once live.
  ('library', 'library', false, 26214400, array[
    'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg', 'image/png', 'image/webp']),
  -- Student ID card photos (matric sign-ups): the student, the ICTC and the Campus Hub team only.
  ('id-cards', 'id-cards', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  -- The ICTC's records exports (functions/records-sync). No rules below: only the server and the
  -- dashboard (service role) read and write it.
  ('records-imports', 'records-imports', false, 20971520, array['text/csv', 'text/plain', 'application/vnd.ms-excel'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ── Who is asking, about which path ─────────────────────────────────────────────────────────
-- Names are schema-qualified: these run inside the Storage API's own connection.

-- The object is in my campus's folder.
create function public.media_on_my_campus(p_name text) returns boolean language sql stable as $$
  select coalesce((storage.foldername(p_name))[1] = public.my_campus(), false)
$$;

-- The object is mine: my campus, my own folder.
create function public.media_owned(p_name text) returns boolean language sql stable as $$
  select coalesce(public.media_on_my_campus(p_name) and (storage.foldername(p_name))[2] = auth.uid()::text, false)
$$;

-- I may add a file here: it's my own folder and my account isn't suspended.
create function public.media_may_upload(p_name text) returns boolean language sql stable as $$
  select public.media_owned(p_name) and not public.is_suspended(auth.uid())
$$;

-- The Campus Hub team on that campus (moderation: taking photos down).
create function public.media_team(p_name text) returns boolean language sql stable as $$
  select public.is_ops() and public.media_on_my_campus(p_name)
$$;

-- '<campus>/<store id>/…': I'm the owner or a manager of that store, and the store is on that campus.
create function public.media_store_manager(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from vendors v
    where v.id::text = (storage.foldername(p_name))[2]
      and v.campus_id = (storage.foldername(p_name))[1]
      and is_vendor_member(v.id, array['owner', 'manager']::vendor_role[])
  )
$$;

-- A library file is readable by its uploader, by reviewers (lecturers and the team) on its campus,
-- and by everyone on its campus once its document is live. A document only ever points at a file
-- in its uploader's own folder (trigger below), so nobody can borrow someone else's file.
create function public.media_library_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select media_owned(p_name) or exists (
    select 1 from library_docs d
    where d.file_path = p_name
      and d.campus_id = my_campus()
      and (d.status = 'live' or d.uploader_id = auth.uid() or has_role('staff') or is_ops())
  )
$$;

-- A live document's file stays put: deleting it would break the library for everyone.
create function public.media_library_live(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from library_docs d where d.file_path = p_name and d.status = 'live')
$$;

-- The ICTC and the Campus Hub team read an ID card only when it's attached to a student's claim on
-- their own campus. CaChi HQ does not: the company console never needs a student's ID card.
create function public.media_id_card_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select (has_role('ictc') or is_ops())
     and media_on_my_campus(p_name)
     and exists (select 1 from student_claims c where c.id_card_path = p_name and c.campus_id = my_campus())
$$;

-- While a person is checking a claim, its ID card can't be pulled from under them.
create function public.media_id_card_under_review(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from student_claims c where c.id_card_path = p_name and c.status in ('pending', 'needs_review'))
$$;

-- ── Rules on storage.objects ────────────────────────────────────────────────────────────────
-- Upload = INSERT; reading, signed links and listing = SELECT (deleting needs it too); replacing = UPDATE.

-- Avatars (public): your own folder.
create policy "media: avatars, upload your own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.media_may_upload(name));
create policy "media: avatars, see your own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (public.media_owned(name) or public.media_team(name)));
create policy "media: avatars, replace your own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and public.media_owned(name)) with check (bucket_id = 'avatars' and public.media_may_upload(name));
create policy "media: avatars, remove your own or moderate" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (public.media_owned(name) or public.media_team(name)));

-- Feed posts and student-market listings (private): written by their owner, read by the campus.
create policy "media: posts and listings, upload your own" on storage.objects for insert to authenticated
  with check (bucket_id in ('posts', 'listings') and public.media_may_upload(name));
create policy "media: posts and listings, read on your campus" on storage.objects for select to authenticated
  using (bucket_id in ('posts', 'listings') and public.media_on_my_campus(name));
create policy "media: posts and listings, replace your own" on storage.objects for update to authenticated
  using (bucket_id in ('posts', 'listings') and public.media_owned(name)) with check (bucket_id in ('posts', 'listings') and public.media_may_upload(name));
create policy "media: posts and listings, remove your own or moderate" on storage.objects for delete to authenticated
  using (bucket_id in ('posts', 'listings') and (public.media_owned(name) or public.media_team(name)));

-- Product photos (public): the store's owner and managers.
create policy "media: products, store managers upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'products' and public.media_store_manager(name) and not public.is_suspended(auth.uid()));
create policy "media: products, store managers and the team see them" on storage.objects for select to authenticated
  using (bucket_id = 'products' and (public.media_store_manager(name) or public.media_team(name)));
create policy "media: products, store managers replace" on storage.objects for update to authenticated
  using (bucket_id = 'products' and public.media_store_manager(name)) with check (bucket_id = 'products' and public.media_store_manager(name));
create policy "media: products, store managers remove or moderate" on storage.objects for delete to authenticated
  using (bucket_id = 'products' and (public.media_store_manager(name) or public.media_team(name)));

-- Library (private): verified students and staff upload into their own folder; nothing is
-- replaced in place (a new version is a new upload and a new review).
create policy "media: library, students and staff upload their own" on storage.objects for insert to authenticated
  with check (bucket_id = 'library' and public.media_may_upload(name) and (public.has_role('student') or public.has_role('staff')));
create policy "media: library, read when allowed" on storage.objects for select to authenticated
  using (bucket_id = 'library' and public.media_library_readable(name));
create policy "media: library, remove your own unless live, or moderate" on storage.objects for delete to authenticated
  using (bucket_id = 'library' and ((public.media_owned(name) and not public.media_library_live(name)) or public.media_team(name)));

-- ID cards (private): the student uploads into their own folder (they aren't verified yet: that's
-- what the card is for); the ICTC and the team read cards attached to claims; never replaced.
create policy "media: id cards, upload your own" on storage.objects for insert to authenticated
  with check (bucket_id = 'id-cards' and public.media_may_upload(name));
create policy "media: id cards, the student, the ICTC and the team read" on storage.objects for select to authenticated
  using (bucket_id = 'id-cards' and (public.media_owned(name) or public.media_id_card_readable(name)));
create policy "media: id cards, remove your own unless under review" on storage.objects for delete to authenticated
  using (bucket_id = 'id-cards' and public.media_owned(name) and not public.media_id_card_under_review(name));

-- ── Paths in the database must be the uploader's own files ──────────────────────────────────
-- Otherwise a claim could carry someone else's ID card, or a library document someone else's file
-- (and its uploader could then read it). The server and seeds (no signed-in user) are trusted.

create function public.media_check_claim_card() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.id_card_path is not null and auth.uid() is not null then
    if not starts_with(new.id_card_path, new.campus_id || '/' || new.user_id::text || '/') then raise exception 'id_card_not_yours'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'id-cards' and o.name = new.id_card_path) then raise exception 'id_card_missing'; end if;
  end if;
  return new;
end $$;

create trigger student_claims_id_card before insert or update of id_card_path on public.student_claims
  for each row execute function public.media_check_claim_card();

create function public.media_check_library_file() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (tg_op = 'INSERT' or new.file_path is distinct from old.file_path) then
    if not starts_with(new.file_path, new.campus_id || '/' || new.uploader_id::text || '/') then raise exception 'file_not_yours'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'library' and o.name = new.file_path) then raise exception 'file_missing'; end if;
  end if;
  return new;
end $$;

create trigger library_docs_file before insert or update of file_path on public.library_docs
  for each row execute function public.media_check_library_file();

-- ── The ICTC's queue shows the ID card ──────────────────────────────────────────────────────
-- Same view as 20261205000001_records.sql with id_card_path added at the end. The console asks
-- for a short-lived signed link to the photo, which the rule above allows only for its campus.
create or replace view public.verification_queue with (security_invoker = true) as
select c.id, c.user_id, c.campus_id, c.method, c.status, c.reason, c.note, c.created_at, c.decided_at,
       trim(c.first_name || ' ' || c.last_name)  as name,
       coalesce(c.matched_matric, c.matric_no)    as matric_no,
       c.email,
       coalesce(r.level, c.level)                 as level,
       coalesce(d.name, c.department)             as department,
       r.status                                   as record_status,
       c.id_card_path
  from student_claims c
  left join records_roster r on r.campus_id = c.campus_id and r.matric_no = coalesce(c.matched_matric, c.matric_no)
  left join departments d on d.id = r.department_id;

-- ── Grants ──────────────────────────────────────────────────────────────────────────────────
revoke execute on function public.media_check_claim_card(), public.media_check_library_file() from public, anon, authenticated;
grant execute on function public.media_on_my_campus(text), public.media_owned(text), public.media_may_upload(text), public.media_team(text),
  public.media_store_manager(text), public.media_library_readable(text), public.media_library_live(text),
  public.media_id_card_readable(text), public.media_id_card_under_review(text) to authenticated;
