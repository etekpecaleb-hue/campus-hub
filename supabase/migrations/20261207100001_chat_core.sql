-- Campus Hub · chat engine, part 1 of 5: roles, the rules every message passes, read state,
-- edits and deletes, reactions, stars, polls and pins. The app's side is src/lib/chat.
--
-- The social migration made the tables and the security migration let any member write almost
-- anything. From here on phones change chats only through the actions in these migrations
-- (security definer, checked on the server). Every message, whether it comes through
-- send_message() or a plain insert, passes chat_message_check(): you must be a current member,
-- allowed to post there (announcement channels and "only admins can send" groups take admins and
-- moderators), not blocked by the person you're writing to, and under the rate limits. Times
-- always come from the server's clock.
--
-- Roles: admin (everything), moderator (posts where only admins can, deletes other people's
-- messages, removes members, pins), member. The old `admin` flag stays in step with the role.
--
-- Leaving keeps your row (left_at, left_reason): you still read what was said before you left and
-- nothing after. Plain groups show new members what's said from the moment they join; spaces and
-- announcement channels show their whole history.
--
-- Live updates go out on private Realtime channels (part 4); alerts through notify_user() (part 4);
-- spaces made from student records in part 3; files in the private `chats` bucket (part 5).

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════════════════════════

create type public.chat_role as enum ('admin', 'moderator', 'member');

alter table public.chat_members
  add column role          public.chat_role not null default 'member',
  add column archived      boolean not null default false,
  add column marked_unread boolean not null default false,
  add column request       boolean not null default false,  -- a message request from someone outside your chats
  add column hidden        boolean not null default false,  -- "delete chat": off your list until a new message comes
  add column cleared_at    timestamptz,                     -- "clear chat": older messages are gone for you
  add column delivered_at  timestamptz,                     -- your phone has everything up to here
  add column viewing_until timestamptz,                     -- the chat is open on your screen: no alerts until then
  add column alerted_at    timestamptz,                     -- the last alert (groups alert once per unread streak)
  add column left_at       timestamptz,
  add column left_reason   text check (left_reason in ('left', 'removed', 'moved')),
  add column removed_by    uuid references public.profiles (id) on delete set null,
  add column auto          boolean not null default false,  -- added by a space rule (student records, profile)
  add column updated_at    timestamptz not null default now(),
  add constraint chat_members_left check ((left_at is null) = (left_reason is null));
update public.chat_members set role = 'admin' where admin;
create index chat_members_user_idx on public.chat_members (user_id, chat_id) where left_at is null;

alter table public.chats
  add column description       text check (length(description) <= 500),
  add column pinned_message_id uuid references public.messages (id) on delete set null,
  add column disappearing      text not null default 'off' check (disappearing in ('off', '24h', '7d', '90d')),
  add column auto_join         jsonb check (auto_join is null or jsonb_typeof(auto_join) = 'object'),
  add column space_key         text unique,                -- spaces made from records: 'class:<department>:<level>'…
  add column dm_key            text unique,                -- a direct chat: '<smaller user id>:<larger user id>'
  add column last_message_at   timestamptz,
  add column member_count      int not null default 0,
  add column updated_at        timestamptz not null default now(),
  add constraint chats_title_length check (length(title) <= 100);
update public.chats c set member_count = (select count(*) from public.chat_members m where m.chat_id = c.id);
create index chats_created_by_idx on public.chats (created_by, created_at desc);

alter table public.communities
  add column space_key text unique,
  add constraint communities_auto_join_object check (auto_join is null or jsonb_typeof(auto_join) = 'object'),
  add constraint communities_name_length check (length(name) between 1 and 100);
alter table public.community_members add column auto boolean not null default false;

alter table public.messages
  add column mentions   uuid[] not null default '{}',
  add column expires_at timestamptz,                       -- disappearing messages
  add column deleted_by uuid references public.profiles (id) on delete set null,
  add constraint messages_body_length check (length(body) <= 4000),
  add constraint messages_payload_size check (payload is null or length(payload::text) <= 16000);
create index messages_page_idx on public.messages (chat_id, created_at desc, id desc);
create index messages_sender_idx on public.messages (sender_id, created_at desc);
create index messages_expiry_idx on public.messages (expires_at) where expires_at is not null;

alter table public.message_reactions add column created_at timestamptz not null default now();
create index message_reactions_user_idx on public.message_reactions (user_id, created_at desc);

-- "Delete for me".
create table public.message_hidden (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

-- The files a message carries (photos, documents, voice notes), one row each, so the storage rule
-- can tell who may read a file: anyone who can read a message that carries it (part 5).
create table public.message_attachments (
  id         uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  chat_id    uuid not null references public.chats (id) on delete cascade,
  path       text not null,                                -- in the chats bucket: <campus>/<uploader>/<file>
  kind       text not null check (kind in ('image', 'file', 'voice')),
  mime       text check (length(mime) <= 100),
  bytes      bigint check (bytes >= 0),
  name       text check (length(name) <= 255),
  created_at timestamptz not null default now()
);
create index message_attachments_path_idx on public.message_attachments (path);
create index message_attachments_message_idx on public.message_attachments (message_id);

-- Chat privacy (store/privacy in the app) and when you were last seen.
create table public.chat_privacy (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  last_seen     text not null default 'everyone' check (last_seen in ('everyone', 'contacts', 'nobody')),
  online        text not null default 'everyone' check (online in ('everyone', 'same')),
  read_receipts boolean not null default true,
  add_to_groups text not null default 'everyone' check (add_to_groups in ('everyone', 'contacts')),
  requests_from text not null default 'everyone' check (requests_from in ('everyone', 'verified', 'nobody')),
  last_seen_at  timestamptz,
  updated_at    timestamptz not null default now()
);

-- Reports can be about one message, and carry what the server saw when it was reported.
alter table public.reports drop constraint reports_target_type_check;
alter table public.reports
  add constraint reports_target_type_check
    check (target_type in ('person', 'chat', 'message', 'post', 'clip', 'comment', 'listing', 'order', 'vendor')),
  add column snapshot jsonb;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Limits and helpers
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Every limit in one place. The app says "You're sending messages too fast" for slow_down.
create function public.chat_limit(p_name text) returns int language sql immutable as $$
  select case p_name
    when 'messages_per_minute' then 30
    when 'messages_per_day' then 2000
    when 'request_messages' then 3          -- you can send before a message request is accepted
    when 'new_dms_per_day' then 20          -- with people outside your chats
    when 'groups_per_day' then 10
    when 'communities_per_day' then 3
    when 'reactions_per_minute' then 60
    when 'reports_per_day' then 20
    when 'group_size' then 1024             -- groups people make; spaces have no cap
    when 'edit_minutes' then 15
    when 'delete_minutes' then 60
    when 'pins' then 3
    when 'receipts_up_to' then 256          -- read receipts and Message info in chats this big or smaller
  end
$$;

-- Members now means current members: people who left or were removed are out.
create or replace function public.is_chat_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = c and user_id = auth.uid() and left_at is null)
$$;

create or replace function public.is_chat_admin(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = c and user_id = auth.uid() and role = 'admin' and left_at is null)
$$;

-- In the chat now, or once was (a group you left still shows in your list).
create function public.chat_was_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members where chat_id = c and user_id = auth.uid())
$$;

create function public.chat_my_role(p_chat uuid) returns public.chat_role
language sql stable security definer set search_path = public as $$
  select role from chat_members where chat_id = p_chat and user_id = auth.uid() and left_at is null
$$;

create function public.chat_dm_key(a uuid, b uuid) returns text language sql immutable as $$
  select least(a::text, b::text) || ':' || greatest(a::text, b::text)
$$;

create function public.chat_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

-- "Contacts" when the app is live: people you follow, or have a direct chat with that you started or
-- accepted. (The app never uploads a phone's address book.)
create function public.chat_knows(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select a = b
      or exists (select 1 from follows where follower_id = a and followee_id = b)
      or exists (select 1 from chats c join chat_members m on m.chat_id = c.id and m.user_id = a and not m.request
                  where c.dm_key = public.chat_dm_key(a, b))
$$;

-- May this person read a message sent at this time in this chat? Current members read everything
-- since they joined (plain groups) or everything (spaces, channels, direct chats); people who left
-- read up to when they left; "clear chat" hides what came before.
create function public.chat_can_read_as(p_user uuid, p_chat uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_members m join chats c on c.id = m.chat_id
     where m.chat_id = p_chat and m.user_id = p_user
       and (m.left_at is null or p_at <= m.left_at)
       and (m.cleared_at is null or p_at > m.cleared_at)
       and (c.kind <> 'group' or c.auto_join is not null or p_at >= m.joined_at)
  )
$$;

create function public.chat_can_read(p_chat uuid, p_at timestamptz) returns boolean
language sql stable as $$ select public.chat_can_read_as(auth.uid(), p_chat, p_at) $$;

-- May this person post in this chat now (their role and the chat's "who can send")?
create function public.chat_can_post(p_chat uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chats c join chat_members m on m.chat_id = c.id and m.user_id = p_user and m.left_at is null
     where c.id = p_chat
       and (m.role in ('admin', 'moderator') or (c.kind <> 'announcement' and coalesce(c.settings ->> 'send', 'all') = 'all'))
  )
$$;

-- The ICTC or the Campus Hub team, for a space made from records on their own campus.
create function public.chat_office_manages(p_chat uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (has_role('ictc') or is_ops())
     and exists (select 1 from chats c where c.id = p_chat and c.campus_id = my_campus() and (c.auto_join is not null or c.space_key is not null))
$$;

-- Live updates (part 4 sets up who may listen). A no-op where Realtime isn't installed (tests,
-- plain Postgres). realtime.send() never raises: a live update that can't go out never stops the
-- change itself, and phones catch up on their next refresh.
create function public.chat_broadcast(p_topic text, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if to_regprocedure('realtime.send(jsonb, text, text, boolean)') is not null then
    perform realtime.send(p_payload, p_event, p_topic, true);
  end if;
end $$;

-- A notice in the chat ("Ada added Bayo"). The text is a fallback: the app writes it from
-- `event`, `actor` and `targets`, so each person reads "You" where it's them.
create function public.chat_system(p_chat uuid, p_actor uuid, p_event text, p_text text, p_extra jsonb default '{}')
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('chat.trusted', 'on', true);
  insert into messages (chat_id, sender_id, kind, body, payload)
  values (p_chat, p_actor, 'system', p_text, jsonb_build_object('event', p_event) || coalesce(p_extra, '{}'));
  perform set_config('chat.trusted', 'off', true);
end $$;

-- What phones get about a person in a chat. Profiles are readable on campus anyway.
create function public.chat_person_json(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'handle', p.handle, 'avatar', p.avatar_url,
    'verified', exists (select 1 from user_roles r where r.user_id = p.id and r.campus_id = p.campus_id and r.role in ('student', 'staff')),
    'staff', exists (select 1 from user_roles r where r.user_id = p.id and r.campus_id = p.campus_id and r.role = 'staff')))
  from profiles p where p.id = p_user
$$;

-- What phones get about a message. p_viewer adds their own star; null for live updates (shared by
-- everyone listening, so nothing personal).
create function public.chat_message_json(m public.messages, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', m.id, 'chat_id', m.chat_id, 'sender_id', m.sender_id, 'kind', m.kind, 'body', m.body, 'payload', m.payload,
    'reply_to', m.reply_to,
    'reply', (select jsonb_build_object('id', r.id, 'sender_id', r.sender_id, 'kind', r.kind,
                     'body', case when r.deleted_at is null then left(coalesce(r.body, ''), 200) end,
                     'deleted', r.deleted_at is not null)
                from messages r where r.id = m.reply_to),
    'forwarded', case when m.forwarded then true end,
    'mentions', case when cardinality(m.mentions) > 0 then to_jsonb(m.mentions) end,
    'created_at', m.created_at, 'edited_at', m.edited_at, 'deleted_at', m.deleted_at, 'expires_at', m.expires_at,
    'reactions', (select jsonb_object_agg(x.user_id, x.emoji) from message_reactions x where x.message_id = m.id),
    'votes', (select jsonb_object_agg(v.option_id, v.users)
                from (select option_id, jsonb_agg(user_id order by user_id) as users from poll_votes
                       where message_id = m.id group by option_id) v),
    'starred', case when p_viewer is not null and exists (select 1 from message_stars s where s.message_id = m.id and s.user_id = p_viewer) then true end
  ))
$$;

-- Only what each kind of message needs, in the shape the app reads (store/chats Message). Votes
-- never travel in a poll: they live in poll_votes.
create function public.chat_clean_payload(p_kind public.message_kind, p jsonb) returns jsonb
language plpgsql stable as $$
declare
  v_out jsonb := '{}';
  v_attachments jsonb := '[]';
  v_item jsonb;
  v_poll jsonb;
  v_options jsonb := '[]';
  v_ids text[] := '{}';
  v_live numeric;
begin
  if p_kind = 'system' then return p; end if;
  if p is null or jsonb_typeof(p) <> 'object' then return null; end if;

  if jsonb_typeof(p -> 'attachments') = 'array' then
    if jsonb_array_length(p -> 'attachments') > 10 then raise exception 'too_many_attachments'; end if;
    for v_item in select value from jsonb_array_elements(p -> 'attachments') loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'ref') <> 'string'
         or coalesce(v_item ->> 'kind', '') not in ('image', 'file', 'voice') then
        raise exception 'bad_attachment';
      end if;
      v_attachments := v_attachments || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'ref', v_item ->> 'ref',
        'kind', v_item ->> 'kind',
        'mime', left(v_item ->> 'mime', 100),
        'name', left(v_item ->> 'name', 255),
        'bytes', case when jsonb_typeof(v_item -> 'bytes') = 'number' then greatest((v_item ->> 'bytes')::numeric, 0)::bigint end,
        'width', case when jsonb_typeof(v_item -> 'width') = 'number' then (v_item ->> 'width')::numeric::int end,
        'height', case when jsonb_typeof(v_item -> 'height') = 'number' then (v_item ->> 'height')::numeric::int end,
        'duration_ms', case when jsonb_typeof(v_item -> 'duration_ms') = 'number' then (v_item ->> 'duration_ms')::numeric::int end)));
    end loop;
  end if;

  case p_kind
    when 'image' then v_out := jsonb_build_object('filter', left(p ->> 'filter', 40));
    when 'voice' then v_out := jsonb_build_object('duration', left(p ->> 'duration', 8));
    when 'doc' then v_out := jsonb_build_object('docId', left(p ->> 'docId', 100));
    when 'order' then v_out := jsonb_build_object('orderId', left(p ->> 'orderId', 40));
    when 'file' then
      v_out := jsonb_build_object('file', jsonb_strip_nulls(jsonb_build_object(
        'name', left(coalesce(p #>> '{file,name}', 'File'), 255),
        'size', case when jsonb_typeof(p #> '{file,size}') = 'number' then greatest((p #>> '{file,size}')::numeric, 0)::bigint end,
        'mime', left(p #>> '{file,mime}', 100))));
    when 'location' then
      if coalesce(p #>> '{location,placeId}', '') = '' then raise exception 'bad_location'; end if;
      if jsonb_typeof(p #> '{location,liveUntil}') = 'number' then
        -- Sharing live location lasts 8 hours at most.
        v_live := least((p #>> '{location,liveUntil}')::numeric, extract(epoch from now() + interval '8 hours') * 1000);
      end if;
      v_out := jsonb_build_object('location', jsonb_strip_nulls(jsonb_build_object(
        'placeId', left(p #>> '{location,placeId}', 60),
        'name', left(coalesce(p #>> '{location,name}', ''), 120),
        'detail', left(p #>> '{location,detail}', 200),
        'liveUntil', v_live,
        'stopped', case when jsonb_typeof(p #> '{location,stopped}') = 'boolean' and (p #>> '{location,stopped}')::boolean then true end)));
    when 'poll' then
      v_poll := p -> 'poll';
      if jsonb_typeof(v_poll) <> 'object' or coalesce(btrim(v_poll ->> 'question'), '') = ''
         or jsonb_typeof(v_poll -> 'options') <> 'array' or jsonb_array_length(v_poll -> 'options') not between 2 and 12 then
        raise exception 'bad_poll';
      end if;
      for v_item in select value from jsonb_array_elements(v_poll -> 'options') loop
        if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'id', '') = '' or coalesce(btrim(v_item ->> 'text'), '') = ''
           or (v_item ->> 'id') = any (v_ids) then
          raise exception 'bad_poll';
        end if;
        v_ids := v_ids || left(v_item ->> 'id', 40);
        v_options := v_options || jsonb_build_array(jsonb_build_object('id', left(v_item ->> 'id', 40), 'text', left(btrim(v_item ->> 'text'), 100)));
      end loop;
      v_out := jsonb_build_object('poll', jsonb_build_object(
        'question', left(btrim(v_poll ->> 'question'), 300),
        'options', v_options,
        'multi', jsonb_typeof(v_poll -> 'multi') = 'boolean' and (v_poll ->> 'multi')::boolean));
    else
      v_out := '{}';
  end case;

  if jsonb_array_length(v_attachments) > 0 then v_out := v_out || jsonb_build_object('attachments', v_attachments); end if;
  v_out := jsonb_strip_nulls(v_out);
  return case when v_out = '{}'::jsonb then null else v_out end;
end $$;

-- A file a message may carry: the sender's own upload in the chats bucket, or (forwarding) a file
-- already in a message the sender can read. Returns its path in the bucket.
create function public.chat_attachment_path(p_ref text, p_sender uuid, p_campus text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_path text;
begin
  if p_ref is null or p_ref !~ '^chats/[A-Za-z0-9_-]+/[0-9a-f-]{36}/[A-Za-z0-9._-]+$' then raise exception 'bad_attachment'; end if;
  v_path := substr(p_ref, 7);
  if not exists (select 1 from storage.objects o where o.bucket_id = 'chats' and o.name = v_path) then raise exception 'attachment_missing'; end if;
  if split_part(v_path, '/', 1) = p_campus and split_part(v_path, '/', 2) = p_sender::text then return v_path; end if;
  if exists (select 1 from message_attachments a join messages m on m.id = a.message_id
              where a.path = v_path and m.deleted_at is null and chat_can_read_as(p_sender, m.chat_id, m.created_at)) then
    return v_path;
  end if;
  raise exception 'attachment_not_yours';
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Triggers
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- The role and the old admin flag stay in step; updated_at drives the app's inbox refresh.
create function public.chat_members_before() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.admin and new.role = 'member' then new.role := 'admin'; end if;
  elsif new.role is not distinct from old.role and new.admin is distinct from old.admin then
    new.role := case when new.admin then 'admin'::public.chat_role
                     when old.role = 'admin' then 'member'::public.chat_role
                     else old.role end;
  end if;
  new.admin := new.role = 'admin';
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

create trigger chat_members_before before insert or update on public.chat_members
  for each row execute function public.chat_members_before();

create function public.chat_members_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_chat uuid; v_change int;
begin
  if tg_op = 'INSERT' then
    v_chat := new.chat_id; v_change := case when new.left_at is null then 1 else 0 end;
  elsif tg_op = 'DELETE' then
    v_chat := old.chat_id; v_change := case when old.left_at is null then -1 else 0 end;
  else
    v_chat := new.chat_id;
    v_change := (case when new.left_at is null then 1 else 0 end) - (case when old.left_at is null then 1 else 0 end);
  end if;
  if v_change <> 0 then
    update chats set member_count = greatest(member_count + v_change, 0), updated_at = now() where id = v_chat;
  end if;
  return null;
end $$;

create trigger chat_members_count after insert or delete or update of left_at on public.chat_members
  for each row execute function public.chat_members_count();

-- Every message, from any path. The server (no signed-in user, or a notice from one of the actions
-- here) only gets the shape checks.
create function public.chat_message_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_chat chats%rowtype;
  v_mine chat_members%rowtype;
  v_other chat_members%rowtype;
  v_item jsonb;
begin
  select * into v_chat from chats where id = new.chat_id;
  if not found then raise exception 'chat_not_found'; end if;
  new.created_at := now();
  new.edited_at := null;
  new.deleted_at := null;
  new.deleted_by := null;
  new.expires_at := case v_chat.disappearing
    when '24h' then now() + interval '24 hours'
    when '7d' then now() + interval '7 days'
    when '90d' then now() + interval '90 days'
  end;
  new.body := nullif(btrim(new.body), '');
  new.payload := chat_clean_payload(new.kind, new.payload);
  new.mentions := coalesce(new.mentions, '{}');

  if me is null or coalesce(current_setting('chat.trusted', true), '') = 'on' then return new; end if;

  if new.sender_id is distinct from me then raise exception 'not_your_message'; end if;
  if new.kind = 'system' then raise exception 'bad_kind'; end if;
  select * into v_mine from chat_members where chat_id = v_chat.id and user_id = me;
  if not found or v_mine.left_at is not null then raise exception 'not_a_member'; end if;
  if is_suspended(me) then raise exception 'suspended'; end if;
  if not (v_mine.role in ('admin', 'moderator') or (v_chat.kind <> 'announcement' and coalesce(v_chat.settings ->> 'send', 'all') = 'all')) then
    raise exception 'admins_only';
  end if;
  if v_chat.kind = 'dm' then
    select * into v_other from chat_members where chat_id = v_chat.id and user_id <> me limit 1;
    if found then
      if chat_blocked_between(me, v_other.user_id) then raise exception 'blocked'; end if;
      if v_other.request and (select count(*) from messages where chat_id = v_chat.id and sender_id = me and kind <> 'system') >= chat_limit('request_messages') then
        raise exception 'wait_for_accept';
      end if;
    end if;
  end if;
  -- Notices the actions write in your name (made the group, added someone) don't count.
  if (select count(*) from messages where sender_id = me and kind <> 'system' and created_at > now() - interval '1 minute') >= chat_limit('messages_per_minute')
     or (select count(*) from messages where sender_id = me and kind <> 'system' and created_at > now() - interval '1 day') >= chat_limit('messages_per_day') then
    raise exception 'slow_down';
  end if;

  if new.kind = 'text' and new.body is null then raise exception 'empty_message'; end if;
  if new.kind in ('image', 'voice', 'file') and not exists (
       select 1 from jsonb_array_elements(coalesce(new.payload -> 'attachments', '[]')) x
        where x.value ->> 'kind' = case new.kind when 'image' then 'image' when 'voice' then 'voice' else 'file' end) then
    raise exception 'attachment_required';
  end if;
  for v_item in select value from jsonb_array_elements(coalesce(new.payload -> 'attachments', '[]')) loop
    perform chat_attachment_path(v_item ->> 'ref', me, v_chat.campus_id);
  end loop;
  if new.reply_to is not null and not exists (
       select 1 from messages r where r.id = new.reply_to and r.chat_id = v_chat.id and chat_can_read_as(me, v_chat.id, r.created_at)) then
    new.reply_to := null;
  end if;
  new.mentions := coalesce((select array_agg(distinct u.id) from unnest(new.mentions) as u(id)
                              join chat_members x on x.chat_id = v_chat.id and x.user_id = u.id and x.left_at is null
                             where u.id <> me), '{}');
  return new;
end $$;

create trigger messages_check before insert on public.messages
  for each row execute function public.chat_message_check();

-- After a message is saved: index its files, move the chat up everyone's list, bring it back for
-- anyone who'd deleted it (or never had it: a new direct chat), and send it live. Phones listen on
-- the chats they already have; one that's new to someone is announced on their own inbox channel.
create function public.chat_message_saved() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  insert into message_attachments (message_id, chat_id, path, kind, mime, bytes, name)
  select new.id, new.chat_id, substr(a.value ->> 'ref', 7), a.value ->> 'kind', a.value ->> 'mime', (a.value ->> 'bytes')::bigint, a.value ->> 'name'
    from jsonb_array_elements(coalesce(new.payload -> 'attachments', '[]')) a;
  update chats set last_message_at = new.created_at, updated_at = now() where id = new.chat_id;
  for v_user in update chat_members set hidden = false where chat_id = new.chat_id and hidden and left_at is null returning user_id loop
    if v_user <> new.sender_id then
      perform chat_broadcast('chat-inbox:' || v_user, 'chat', jsonb_build_object('chat_id', new.chat_id));
    end if;
  end loop;
  perform chat_broadcast('chat:' || new.chat_id, 'message', chat_message_json(new, null));
  return null;
end $$;

create trigger messages_saved after insert on public.messages
  for each row execute function public.chat_message_saved();

-- A report's snapshot is the server's record of what was reported; phones can't write their own.
create function public.chat_report_snapshot_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(current_setting('chat.trusted', true), '') <> 'on' then new.snapshot := null; end if;
  return new;
end $$;

create trigger reports_snapshot_guard before insert or update of snapshot on public.reports
  for each row execute function public.chat_report_snapshot_guard();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Row-level security: reads stay direct, writes go through the actions
-- ════════════════════════════════════════════════════════════════════════════════════════════

drop policy "members read messages" on public.messages;
create policy "members read messages" on public.messages for select to authenticated using (
  chat_can_read(chat_id, created_at)
  and (expires_at is null or expires_at > now())
  and not exists (select 1 from message_hidden h where h.user_id = auth.uid() and h.message_id = messages.id)
);
drop policy "members send messages" on public.messages;
create policy "members send messages" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and chat_can_post(chat_id, auth.uid()));
drop policy "edit or delete own messages" on public.messages;
revoke update, delete on public.messages from authenticated;

drop policy "members read their chats" on public.chats;
create policy "members read their chats" on public.chats for select to authenticated using (chat_was_member(id));
drop policy "start a chat" on public.chats;
drop policy "admins edit chat info" on public.chats;
revoke insert, update, delete on public.chats from authenticated;

-- Fellow members see who's in a chat and their role, never each other's mutes, read times or
-- deleted chats (read receipts come through chat_receipts(), which respects privacy).
drop policy "add members" on public.chat_members;
drop policy "leave or remove" on public.chat_members;
drop policy "own chat settings" on public.chat_members;
revoke select, insert, update, delete on public.chat_members from authenticated;
grant select (chat_id, user_id, admin, role, joined_at, left_at) on public.chat_members to authenticated;

drop policy "join or leave a community" on public.community_members;
revoke insert, update, delete on public.community_members from authenticated;
drop policy "members create communities" on public.communities;
drop policy "admins edit communities" on public.communities;
revoke insert, update, delete on public.communities from authenticated;

drop policy "ask to join" on public.chat_join_requests;
drop policy "handle join requests" on public.chat_join_requests;
revoke insert, update, delete on public.chat_join_requests from authenticated;

drop policy "react in your chats" on public.message_reactions;
revoke insert, update, delete on public.message_reactions from authenticated;
drop policy "vote in your chats" on public.poll_votes;
create policy "members read votes" on public.poll_votes for select to authenticated
  using (exists (select 1 from messages m where m.id = message_id));
revoke insert, update, delete on public.poll_votes from authenticated;

alter table public.message_hidden enable row level security;
alter table public.message_attachments enable row level security;
alter table public.chat_privacy enable row level security;
revoke all on public.message_hidden, public.message_attachments, public.chat_privacy from anon, authenticated;
grant select on public.message_hidden, public.message_attachments, public.chat_privacy to authenticated;
create policy "own hidden messages" on public.message_hidden for select to authenticated using (user_id = auth.uid());
create policy "files of messages you can read" on public.message_attachments for select to authenticated
  using (exists (select 1 from messages m where m.id = message_id));
create policy "own chat privacy" on public.chat_privacy for select to authenticated using (user_id = auth.uid());

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Actions: messages
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Send a message. The phone makes the id, so a retry after a lost answer finds the message it
-- already sent instead of sending it twice.
create function public.send_message(
  p_chat uuid, p_id uuid, p_kind public.message_kind default 'text', p_body text default null,
  p_payload jsonb default null, p_reply_to uuid default null, p_mentions uuid[] default '{}',
  p_forwarded boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_msg messages%rowtype;
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if p_id is null then raise exception 'id_required'; end if;
  select * into v_msg from messages where id = p_id;
  if not found then
    begin
      insert into messages (id, chat_id, sender_id, kind, body, payload, reply_to, mentions, forwarded)
      values (p_id, p_chat, me, coalesce(p_kind, 'text'), p_body, p_payload, p_reply_to, coalesce(p_mentions, '{}'), coalesce(p_forwarded, false))
      returning * into v_msg;
    exception when unique_violation then
      select * into v_msg from messages where id = p_id;
    end;
  end if;
  if v_msg.sender_id is distinct from me or v_msg.chat_id is distinct from p_chat then raise exception 'id_taken'; end if;
  -- Writing back accepts a message request.
  update chat_members set request = false where chat_id = p_chat and user_id = me and request;
  return chat_message_json(v_msg, me);
end $$;

-- Edit your own text message, within 15 minutes.
create function public.edit_message(p_message uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_msg messages%rowtype;
begin
  select * into v_msg from messages where id = p_message for update;
  if not found or v_msg.sender_id is distinct from me then raise exception 'not_your_message'; end if;
  if not is_chat_member(v_msg.chat_id) then raise exception 'not_a_member'; end if;
  if v_msg.deleted_at is not null or v_msg.kind <> 'text' then raise exception 'cannot_edit'; end if;
  if v_msg.created_at < now() - make_interval(mins => chat_limit('edit_minutes')) then raise exception 'too_late'; end if;
  if nullif(btrim(p_body), '') is null then raise exception 'empty_message'; end if;
  if length(btrim(p_body)) > 4000 then raise exception 'too_long'; end if;
  update messages set body = btrim(p_body), edited_at = now() where id = p_message returning * into v_msg;
  perform chat_broadcast('chat:' || v_msg.chat_id, 'message_update', chat_message_json(v_msg, null));
  return chat_message_json(v_msg, me);
end $$;

-- Delete for everyone: your own message within an hour, or (moderation) any message in a group or
-- channel you're an admin or moderator of. What's left is a "This message was deleted" tombstone.
create function public.delete_message(p_message uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_msg messages%rowtype; v_kind public.chat_kind; v_role public.chat_role;
begin
  select * into v_msg from messages where id = p_message for update;
  if not found or not chat_can_read_as(me, v_msg.chat_id, v_msg.created_at) then raise exception 'message_not_found'; end if;
  if v_msg.deleted_at is not null then return chat_message_json(v_msg, me); end if;
  if v_msg.kind = 'system' then raise exception 'cannot_delete'; end if;
  select kind into v_kind from chats where id = v_msg.chat_id;
  v_role := chat_my_role(v_msg.chat_id);
  if v_role is null then raise exception 'not_a_member'; end if;
  if v_msg.sender_id = me then
    if v_msg.created_at < now() - make_interval(mins => chat_limit('delete_minutes')) then raise exception 'too_late'; end if;
  elsif v_kind = 'dm' or v_role = 'member' then
    raise exception 'not_your_message';
  end if;
  update messages set body = null, payload = null, mentions = '{}', deleted_at = now(), deleted_by = me
   where id = p_message returning * into v_msg;
  delete from message_attachments where message_id = p_message;
  delete from message_reactions where message_id = p_message;
  delete from poll_votes where message_id = p_message;
  update chats set pinned_message_id = null, updated_at = now() where id = v_msg.chat_id and pinned_message_id = p_message;
  perform chat_broadcast('chat:' || v_msg.chat_id, 'message_update', chat_message_json(v_msg, null));
  return chat_message_json(v_msg, me);
end $$;

-- Delete for me (and undo).
create function public.hide_message(p_message uuid, p_hidden boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from messages m where m.id = p_message and chat_can_read_as(me, m.chat_id, m.created_at)) then
    raise exception 'message_not_found';
  end if;
  if p_hidden then
    insert into message_hidden (user_id, message_id) values (me, p_message) on conflict do nothing;
  else
    delete from message_hidden where user_id = me and message_id = p_message;
  end if;
end $$;

-- Your reaction to a message: one each, null to take it away. Setting it (not toggling) means a
-- phone that resends after a dropped connection lands in the same place.
create function public.react(p_message uuid, p_emoji text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_msg messages%rowtype; v_emoji text := nullif(btrim(p_emoji), '');
begin
  select * into v_msg from messages where id = p_message;
  if not found or not chat_can_read_as(me, v_msg.chat_id, v_msg.created_at) then raise exception 'message_not_found'; end if;
  if not is_chat_member(v_msg.chat_id) then raise exception 'not_a_member'; end if;
  if v_msg.deleted_at is not null or v_msg.kind = 'system' then raise exception 'cannot_react'; end if;
  if v_emoji is not null and (length(v_emoji) > 16 or v_emoji ~ '[A-Za-z0-9<>]') then raise exception 'bad_emoji'; end if;
  if (select count(*) from message_reactions where user_id = me and created_at > now() - interval '1 minute') >= chat_limit('reactions_per_minute') then
    raise exception 'slow_down';
  end if;
  if v_emoji is null then
    delete from message_reactions where message_id = p_message and user_id = me;
  else
    insert into message_reactions (message_id, user_id, emoji) values (p_message, me, v_emoji)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
  perform chat_broadcast('chat:' || v_msg.chat_id, 'reaction', jsonb_build_object('message_id', p_message, 'user_id', me, 'emoji', v_emoji));
  return v_emoji;
end $$;

create function public.star_message(p_message uuid, p_starred boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not exists (select 1 from messages m where m.id = p_message and chat_can_read_as(me, m.chat_id, m.created_at)) then
    raise exception 'message_not_found';
  end if;
  if p_starred then
    insert into message_stars (message_id, user_id) values (p_message, me) on conflict do nothing;
  else
    delete from message_stars where message_id = p_message and user_id = me;
  end if;
end $$;

-- Your votes in a poll: exactly these options (none takes your vote back). One option unless the
-- poll allows several.
create function public.vote_poll(p_message uuid, p_options text[]) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_msg messages%rowtype; v_options text[] := coalesce(p_options, '{}');
begin
  select * into v_msg from messages where id = p_message;
  if not found or not chat_can_read_as(me, v_msg.chat_id, v_msg.created_at) then raise exception 'message_not_found'; end if;
  if not is_chat_member(v_msg.chat_id) then raise exception 'not_a_member'; end if;
  if v_msg.kind <> 'poll' or v_msg.deleted_at is not null then raise exception 'not_a_poll'; end if;
  if exists (select 1 from unnest(v_options) o(id)
              where not exists (select 1 from jsonb_array_elements(v_msg.payload #> '{poll,options}') x where x.value ->> 'id' = o.id)) then
    raise exception 'bad_option';
  end if;
  if not coalesce((v_msg.payload #>> '{poll,multi}')::boolean, false) and (select count(distinct id) from unnest(v_options) o(id)) > 1 then
    raise exception 'one_option_only';
  end if;
  delete from poll_votes where message_id = p_message and user_id = me;
  insert into poll_votes (message_id, user_id, option_id) select distinct p_message, me, o.id from unnest(v_options) o(id);
  perform chat_broadcast('chat:' || v_msg.chat_id, 'vote',
    jsonb_build_object('message_id', p_message, 'user_id', me, 'options', (select coalesce(jsonb_agg(distinct o.id), '[]'::jsonb) from unnest(v_options) o(id))));
end $$;

-- Pin a message for everyone (null unpins). Either person in a direct chat; in groups admins and
-- moderators, or everyone when the group lets members edit its info.
create function public.pin_message(p_chat uuid, p_message uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_role public.chat_role := chat_my_role(p_chat); v_chat chats%rowtype;
begin
  if v_role is null then raise exception 'not_a_member'; end if;
  select * into v_chat from chats where id = p_chat;
  if v_chat.kind <> 'dm' and v_role = 'member' and coalesce(v_chat.settings ->> 'editInfo', 'admins') <> 'all' then
    raise exception 'admins_only';
  end if;
  if p_message is not null and not exists (select 1 from messages where id = p_message and chat_id = p_chat and deleted_at is null and kind <> 'system') then
    raise exception 'message_not_found';
  end if;
  update chats set pinned_message_id = p_message, updated_at = now() where id = p_chat;
  perform chat_broadcast('chat:' || p_chat, 'chat', jsonb_build_object('id', p_chat, 'pinned_message_id', p_message));
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Actions: read state, presence and privacy
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- You've read the chat (and, with p_viewing, it's open on your screen: no alerts for 90 seconds;
-- the app calls this again while it stays open, and with false when you leave it). Alerts about it
-- still waiting in the inbox are marked read, so their pushes are skipped.
create function public.mark_read(p_chat uuid, p_viewing boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_before timestamptz; v_chat chats%rowtype; v_receipts boolean;
begin
  select m.last_read_at into v_before from chat_members m where m.chat_id = p_chat and m.user_id = me and m.left_at is null;
  if not found then return; end if;
  update chat_members set last_read_at = now(), delivered_at = now(), marked_unread = false,
         viewing_until = case when p_viewing then now() + interval '90 seconds' end
   where chat_id = p_chat and user_id = me;
  update notifications set read_at = now()
   where user_id = me and category = 'chats' and read_at is null and href = '/chat/' || p_chat;
  select * into v_chat from chats where id = p_chat;
  if v_chat.member_count <= chat_limit('receipts_up_to') and exists (
       select 1 from messages x where x.chat_id = p_chat and x.sender_id <> me and x.kind <> 'system'
          and x.created_at > coalesce(v_before, '-infinity'::timestamptz)) then
    v_receipts := v_chat.kind <> 'dm' or coalesce((select read_receipts from chat_privacy where user_id = me), true);
    perform chat_broadcast('chat:' || p_chat, 'receipt', jsonb_strip_nulls(jsonb_build_object(
      'user_id', me, 'delivered_at', now(), 'read_at', case when v_receipts then now() end)));
  end if;
end $$;

-- Your phone has received the latest messages in these chats (the grey double tick).
create function public.mark_delivered(p_chats uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat uuid;
begin
  for v_chat in
    update chat_members m set delivered_at = now()
     where m.user_id = me and m.left_at is null and m.chat_id = any (p_chats[1:200])
       and exists (select 1 from chats c where c.id = m.chat_id and c.last_message_at > coalesce(m.delivered_at, '-infinity'::timestamptz))
    returning m.chat_id
  loop
    if (select member_count from chats where id = v_chat) <= 32 then
      perform chat_broadcast('chat:' || v_chat, 'receipt', jsonb_build_object('user_id', me, 'delivered_at', now()));
    end if;
  end loop;
end $$;

-- Who has received and read what, for the ticks and Message info: the others in a chat of up to 256.
-- Read times only where read receipts allow (yours and theirs; groups always show). Someone who
-- hasn't accepted your message request doesn't show reading it.
create function public.chat_receipts(p_chat uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'user_id', m.user_id,
           'delivered_at', m.delivered_at,
           'read_at', case when c.kind <> 'dm' or (coalesce(mine.read_receipts, true) and coalesce(theirs.read_receipts, true)) then m.last_read_at end))),
         '[]'::jsonb)
    from chats c
    join chat_members m on m.chat_id = c.id and m.user_id <> auth.uid() and m.left_at is null and not m.request
    left join chat_privacy theirs on theirs.user_id = m.user_id
    left join chat_privacy mine on mine.user_id = auth.uid()
   where c.id = p_chat and c.member_count <= public.chat_limit('receipts_up_to') and public.is_chat_member(p_chat)
$$;

-- The app is open (every minute or so): what "online" and "last seen" read from.
create function public.chat_heartbeat() returns void
language sql security definer set search_path = public as $$
  insert into chat_privacy (user_id, last_seen_at) select auth.uid(), now() where auth.uid() is not null
  on conflict (user_id) do update set last_seen_at = now()
$$;

-- Online and last seen for people you share a chat with, as their privacy allows. What you hide
-- from others you don't see of theirs (store/privacy seesLastSeen / seesOnline).
create function public.chat_presence(p_users uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (
    select coalesce((select last_seen from chat_privacy where user_id = auth.uid()), 'everyone') as last_seen,
           coalesce((select online from chat_privacy where user_id = auth.uid()), 'everyone') as online
  ), seen as (
    select p.user_id, p.last_seen_at,
           me.last_seen <> 'nobody' and (p.last_seen = 'everyone' or (p.last_seen = 'contacts' and chat_knows(p.user_id, auth.uid()))) as last_ok,
           (me.online = 'everyone' or me.last_seen <> 'nobody')
             and (p.online = 'everyone' or p.last_seen = 'everyone' or (p.last_seen = 'contacts' and chat_knows(p.user_id, auth.uid()))) as online_ok
      from chat_privacy p, me
     where p.user_id = any (p_users[1:200]) and p.user_id <> auth.uid()
       and not chat_blocked_between(auth.uid(), p.user_id)
       and exists (select 1 from chat_members a join chat_members b on b.chat_id = a.chat_id and b.user_id = p.user_id and b.left_at is null
                    where a.user_id = auth.uid() and a.left_at is null)
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'user_id', user_id,
           'online', case when online_ok then coalesce(last_seen_at > now() - interval '90 seconds', false) end,
           'last_seen_at', case when last_ok then last_seen_at end))), '[]'::jsonb)
    from seen
$$;

create function public.set_chat_privacy(
  p_last_seen text default null, p_online text default null, p_read_receipts boolean default null,
  p_add_to_groups text default null, p_requests_from text default null
) returns void
language sql security definer set search_path = public as $$
  insert into chat_privacy as cp (user_id, last_seen, online, read_receipts, add_to_groups, requests_from)
  select auth.uid(), coalesce(p_last_seen, 'everyone'), coalesce(p_online, 'everyone'), coalesce(p_read_receipts, true),
         coalesce(p_add_to_groups, 'everyone'), coalesce(p_requests_from, 'everyone')
   where auth.uid() is not null
  on conflict (user_id) do update set
    last_seen = coalesce(p_last_seen, cp.last_seen),
    online = coalesce(p_online, cp.online),
    read_receipts = coalesce(p_read_receipts, cp.read_receipts),
    add_to_groups = coalesce(p_add_to_groups, cp.add_to_groups),
    requests_from = coalesce(p_requests_from, cp.requests_from),
    updated_at = now()
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Actions: your chat list
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- One chat as the app's list shows it, for one person.
create function public.chat_summary(p_chat uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'title', c.title, 'photo', c.photo_url, 'emoji', c.emoji, 'description', c.description,
    'community_id', c.community_id, 'settings', c.settings, 'disappearing', nullif(c.disappearing, 'off'),
    'pinned_message_id', c.pinned_message_id, 'member_count', c.member_count,
    'space', case when c.auto_join is not null then true end,
    'created_by', case when c.kind <> 'dm' then c.created_by end, 'created_at', c.created_at, 'last_message_at', c.last_message_at,
    'role', case when m.left_at is null then m.role end,
    'pinned', case when m.pinned then true end, 'muted', case when m.muted then true end,
    'favorite', case when m.favorite then true end, 'archived', case when m.archived then true end,
    'marked_unread', case when m.marked_unread then true end, 'request', case when m.request then true end,
    'hidden', case when m.hidden then true end, 'left', m.left_reason,
    'last_read_at', m.last_read_at, 'cleared_at', m.cleared_at,
    'other', case when c.kind = 'dm' then (select chat_person_json(o.user_id) from chat_members o where o.chat_id = c.id and o.user_id <> p_user limit 1) end,
    'last', (select chat_message_json(x, p_user) from messages x
              where x.chat_id = c.id and chat_can_read_as(p_user, c.id, x.created_at)
                and (x.expires_at is null or x.expires_at > now())
                and not exists (select 1 from message_hidden h where h.user_id = p_user and h.message_id = x.id)
              order by x.created_at desc, x.id desc limit 1),
    'unread', (select count(*) from (
                select 1 from messages x
                 where x.chat_id = c.id and x.sender_id <> p_user and x.kind <> 'system'
                   and x.created_at > coalesce(m.last_read_at, m.joined_at)
                   and chat_can_read_as(p_user, c.id, x.created_at)
                   and (x.expires_at is null or x.expires_at > now())
                   and not exists (select 1 from message_hidden h where h.user_id = p_user and h.message_id = x.id)
                 limit 99) z)
  ))
  from chats c join chat_members m on m.chat_id = c.id and m.user_id = p_user
  where c.id = p_chat
$$;

-- Your chats, newest first; with p_since only those that changed since then (pass back `at`).
create function public.my_chats(p_since timestamptz default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'at', now(),
    'chats', coalesce((
      select jsonb_agg(chat_summary(m.chat_id, m.user_id) order by coalesce(c.last_message_at, c.created_at) desc)
        from chat_members m join chats c on c.id = m.chat_id
       where m.user_id = auth.uid()
         and (p_since is null or c.updated_at > p_since or m.updated_at > p_since)), '[]'::jsonb))
$$;

-- A page of messages, newest first, older than the cursor (the last page's oldest created_at, id).
create function public.chat_history(p_chat uuid, p_before timestamptz default null, p_before_id uuid default null, p_limit int default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not chat_was_member(p_chat) then raise exception 'not_a_member'; end if;
  return coalesce((
    select jsonb_agg(chat_message_json(x, me) order by x.created_at desc, x.id desc)
      from (select m.* from messages m
             where m.chat_id = p_chat
               and (p_before is null or (m.created_at, m.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
               and chat_can_read_as(me, p_chat, m.created_at)
               and (m.expires_at is null or m.expires_at > now())
               and not exists (select 1 from message_hidden h where h.user_id = me and h.message_id = m.id)
             order by m.created_at desc, m.id desc
             limit least(greatest(coalesce(p_limit, 50), 1), 100)) x), '[]'::jsonb);
end $$;

-- Who's in a chat (current members), admins first.
create function public.chat_members_of(p_chat uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'role', x.role, 'joined_at', x.joined_at, 'person', chat_person_json(x.user_id))
                            order by x.rank, x.joined_at), '[]'::jsonb)
    from (select m.user_id, m.role, m.joined_at, case m.role when 'admin' then 0 when 'moderator' then 1 else 2 end as rank
            from chat_members m
           where m.chat_id = p_chat and m.left_at is null and public.chat_was_member(p_chat)
           order by rank, m.joined_at
           limit 2000) x
$$;

-- Your own settings for a chat: pinned (3 at most), muted, favourite, archived, marked unread.
create function public.set_chat_prefs(
  p_chat uuid, p_pinned boolean default null, p_muted boolean default null, p_favorite boolean default null,
  p_archived boolean default null, p_marked_unread boolean default null
) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if p_pinned and (select count(*) from chat_members where user_id = me and pinned and chat_id <> p_chat) >= chat_limit('pins') then
    raise exception 'too_many_pins';
  end if;
  update chat_members set
    pinned = coalesce(p_pinned, pinned), muted = coalesce(p_muted, muted), favorite = coalesce(p_favorite, favorite),
    archived = coalesce(p_archived, archived), marked_unread = coalesce(p_marked_unread, marked_unread)
   where chat_id = p_chat and user_id = me;
  if not found then raise exception 'not_a_member'; end if;
end $$;

-- Clear chat: what's there now is gone for you (and stays gone).
create function public.clear_chat(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update chat_members set cleared_at = now() where chat_id = p_chat and user_id = auth.uid();
  if not found then raise exception 'not_a_member'; end if;
end $$;

-- Delete chat: cleared and off your list until someone writes again.
create function public.hide_chat(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update chat_members set hidden = true, cleared_at = now(), pinned = false where chat_id = p_chat and user_id = auth.uid();
  if not found then raise exception 'not_a_member'; end if;
end $$;

-- Accept a message request: it moves into your chats and the sender can see your ticks.
create function public.accept_request(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update chat_members set request = false, hidden = false where chat_id = p_chat and user_id = auth.uid() and left_at is null;
  if not found then raise exception 'not_a_member'; end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Helpers the rules above call as the signed-in user.
revoke execute on function public.chat_was_member(uuid), public.chat_my_role(uuid), public.chat_can_read(uuid, timestamptz),
  public.chat_can_read_as(uuid, uuid, timestamptz), public.chat_can_post(uuid, uuid), public.chat_dm_key(uuid, uuid),
  public.chat_blocked_between(uuid, uuid), public.chat_knows(uuid, uuid), public.chat_office_manages(uuid), public.chat_limit(text)
  from public, anon;
grant execute on function public.chat_was_member(uuid), public.chat_my_role(uuid), public.chat_can_read(uuid, timestamptz),
  public.chat_can_read_as(uuid, uuid, timestamptz), public.chat_can_post(uuid, uuid), public.chat_dm_key(uuid, uuid),
  public.chat_blocked_between(uuid, uuid), public.chat_knows(uuid, uuid), public.chat_office_manages(uuid), public.chat_limit(text)
  to authenticated;

-- Server-only.
revoke execute on function public.chat_broadcast(text, text, jsonb), public.chat_system(uuid, uuid, text, text, jsonb),
  public.chat_person_json(uuid), public.chat_message_json(public.messages, uuid), public.chat_clean_payload(public.message_kind, jsonb),
  public.chat_attachment_path(text, uuid, text), public.chat_summary(uuid, uuid), public.chat_members_before(),
  public.chat_members_count(), public.chat_message_check(), public.chat_message_saved(), public.chat_report_snapshot_guard()
  from public, anon, authenticated;

-- What the app calls.
revoke execute on function
  public.send_message(uuid, uuid, public.message_kind, text, jsonb, uuid, uuid[], boolean), public.edit_message(uuid, text),
  public.delete_message(uuid), public.hide_message(uuid, boolean), public.react(uuid, text), public.star_message(uuid, boolean),
  public.vote_poll(uuid, text[]), public.pin_message(uuid, uuid), public.mark_read(uuid, boolean), public.mark_delivered(uuid[]),
  public.chat_receipts(uuid), public.chat_heartbeat(), public.chat_presence(uuid[]),
  public.set_chat_privacy(text, text, boolean, text, text), public.my_chats(timestamptz),
  public.chat_history(uuid, timestamptz, uuid, int), public.chat_members_of(uuid),
  public.set_chat_prefs(uuid, boolean, boolean, boolean, boolean, boolean), public.clear_chat(uuid), public.hide_chat(uuid),
  public.accept_request(uuid)
  from public, anon;
grant execute on function
  public.send_message(uuid, uuid, public.message_kind, text, jsonb, uuid, uuid[], boolean), public.edit_message(uuid, text),
  public.delete_message(uuid), public.hide_message(uuid, boolean), public.react(uuid, text), public.star_message(uuid, boolean),
  public.vote_poll(uuid, text[]), public.pin_message(uuid, uuid), public.mark_read(uuid, boolean), public.mark_delivered(uuid[]),
  public.chat_receipts(uuid), public.chat_heartbeat(), public.chat_presence(uuid[]),
  public.set_chat_privacy(text, text, boolean, text, text), public.my_chats(timestamptz),
  public.chat_history(uuid, timestamptz, uuid, int), public.chat_members_of(uuid),
  public.set_chat_prefs(uuid, boolean, boolean, boolean, boolean, boolean), public.clear_chat(uuid), public.hide_chat(uuid),
  public.accept_request(uuid)
  to authenticated;
