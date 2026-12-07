-- Campus Hub · chat engine, part 5 of 5: photos, documents and voice notes in chats.
--
-- They go in the private `chats` bucket under the sender's own folder (<campus>/<user id>/<file>,
-- like every other bucket: 20261206200001_media_storage.sql), through src/lib/media (kinds
-- chat-photo and chat-file in lib/media/rules.ts; keep the two in step). A file is readable by its
-- uploader and by anyone who can read a message that carries it (message_attachments, written when
-- the message is saved). Deleting the message for everyone takes that away; so does a disappearing
-- message running out.
--
-- 50 MB, as the app tells people ("Files can be up to 50 MB"), which is also Supabase Free's cap on
-- every upload. To allow more on Pro, raise the project's upload limit, this bucket and lib/media/rules.ts together.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('chats', 'chats', false, 52428800, array[
    'image/jpeg', 'image/png', 'image/webp',
    'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain', 'text/csv', 'application/zip', 'application/x-zip-compressed',
    'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/ogg', 'audio/webm', 'audio/3gpp', 'audio/wav'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function public.media_chat_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select media_owned(p_name) or exists (
    select 1 from message_attachments a join messages m on m.id = a.message_id
     where a.path = p_name and m.deleted_at is null
       and (m.expires_at is null or m.expires_at > now())
       and chat_can_read(m.chat_id, m.created_at)
  )
$$;

create policy "media: chats, upload your own" on storage.objects for insert to authenticated
  with check (bucket_id = 'chats' and public.media_may_upload(name));
create policy "media: chats, read what your chats carry" on storage.objects for select to authenticated
  using (bucket_id = 'chats' and public.media_chat_readable(name));
create policy "media: chats, remove your own or moderate" on storage.objects for delete to authenticated
  using (bucket_id = 'chats' and (public.media_owned(name) or public.media_team(name)));

revoke execute on function public.media_chat_readable(text) from public, anon;
grant execute on function public.media_chat_readable(text) to authenticated;
