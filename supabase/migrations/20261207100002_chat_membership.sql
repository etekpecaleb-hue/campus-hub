-- Campus Hub · chat engine, part 2 of 5: starting direct chats, running groups and communities,
-- and keeping people safe (block, report, remove, leave).
--
-- Direct chats with someone outside your chats arrive as message requests: they sit under
-- Requests until accepted, the sender can send a few messages only, and nobody sees the other's
-- ticks. Everyone chooses who may start one (store/privacy "requests") and who may add them to a
-- group without asking ("addToGroups"). A block, either way, stops new direct messages, group
-- invites and typing between the two.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Helpers
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.chat_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(btrim(first_name), '') from profiles where id = p_user), 'Someone')
$$;

create function public.chat_names(p_users uuid[]) returns text
language sql stable security definer set search_path = public as $$
  select case
    when cardinality(p_users) > 3 then
      (select string_agg(chat_name(u.id), ', ') from unnest(p_users[1:3]) u(id)) || ' and ' || (cardinality(p_users) - 3) || ' others'
    else (select string_agg(chat_name(u.id), ', ') from unnest(p_users) u(id))
  end
$$;

create function public.chat_check_title(p_title text) returns text
language plpgsql immutable as $$
begin
  if coalesce(btrim(p_title), '') = '' then raise exception 'title_required'; end if;
  if length(btrim(p_title)) > 100 then raise exception 'title_too_long'; end if;
  return btrim(p_title);
end $$;

-- People one person may add to a group without asking: on the campus, not blocked either way, not
-- suspended, and letting them (everyone, or only people they know).
create function public.chat_addable(p_adder uuid, p_users uuid[], p_campus text) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct p.id), '{}') from profiles p
   where p.id = any (p_users) and p.id <> p_adder and p.campus_id = p_campus
     and not chat_blocked_between(p_adder, p.id)
     and not is_suspended(p.id)
     and (coalesce((select add_to_groups from chat_privacy where user_id = p.id), 'everyone') = 'everyone' or chat_knows(p.id, p_adder))
$$;

-- People just added to a chat: their phones pick it up, and they get an alert.
create function public.chat_member_added(p_chat uuid, p_by uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_title text;
begin
  select coalesce(title, 'a group') into v_title from chats where id = p_chat;
  foreach v_user in array coalesce(p_users, '{}') loop
    perform chat_broadcast('chat-inbox:' || v_user, 'chat', jsonb_build_object('chat_id', p_chat));
    perform notify_user(v_user, 'chats', 'social', 'chatbubbles', chat_name(p_by) || ' added you to ' || v_title, null,
                        '/chat/' || p_chat, 'chat:added:' || p_chat || ':' || v_user || ':' || floor(extract(epoch from now())),
                        null, 'normal', null, null, null, p_by);
  end loop;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Direct chats
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Open (or start) the direct chat with someone on your campus. It reaches them with its first
-- message, as a request if they don't know you.
create function public.start_dm(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_campus text := my_campus();
  v_key text;
  v_chat uuid;
  v_knows boolean;
  v_from text;
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if p_user is null or p_user = me then raise exception 'bad_person'; end if;
  if not exists (select 1 from profiles where id = p_user and campus_id = v_campus) then raise exception 'person_not_found'; end if;
  if chat_blocked_between(me, p_user) then raise exception 'blocked'; end if;
  if is_suspended(me) then raise exception 'suspended'; end if;
  v_key := chat_dm_key(me, p_user);
  select id into v_chat from chats where dm_key = v_key;
  if v_chat is null then
    v_knows := chat_knows(p_user, me);
    if not v_knows then
      v_from := coalesce((select requests_from from chat_privacy where user_id = p_user), 'everyone');
      if v_from = 'nobody' or (v_from = 'verified' and not exists (
           select 1 from user_roles where user_id = me and campus_id = v_campus and role in ('student', 'staff'))) then
        raise exception 'requests_closed';
      end if;
      if (select count(*) from chats where created_by = me and kind = 'dm' and created_at > now() - interval '1 day') >= chat_limit('new_dms_per_day') then
        raise exception 'slow_down';
      end if;
    end if;
    begin
      insert into chats (campus_id, kind, dm_key, created_by) values (v_campus, 'dm', v_key, me) returning id into v_chat;
      insert into chat_members (chat_id, user_id, request, hidden) values (v_chat, me, false, false), (v_chat, p_user, not v_knows, true);
    exception when unique_violation then
      select id into v_chat from chats where dm_key = v_key;
    end;
  end if;
  update chat_members set hidden = false where chat_id = v_chat and user_id = me and hidden;
  return chat_summary(v_chat, me);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Groups
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- A new group (or, in a community you run, an announcement channel). Returns the chat and the
-- people who couldn't be added (their privacy, or a block) so the app can share an invite instead.
-- The app may choose the id (p_id) so the group shows at once; sending it again returns the same group.
create function public.create_group(
  p_title text, p_members uuid[] default '{}', p_emoji text default null, p_photo text default null,
  p_community uuid default null, p_announcements boolean default false, p_description text default null,
  p_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_campus text := my_campus();
  v_title text := chat_check_title(p_title);
  v_chat uuid;
  v_add uuid[];
  v_skipped uuid[];
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if p_id is not null and exists (select 1 from chats where id = p_id) then
    if exists (select 1 from chats where id = p_id and created_by = me and kind <> 'dm') then
      return jsonb_build_object('chat', chat_summary(p_id, me), 'skipped', '[]'::jsonb);
    end if;
    raise exception 'id_taken';
  end if;
  if not (has_role('student') or has_role('staff')) then raise exception 'verified_students_and_staff_only'; end if;
  if is_suspended(me) then raise exception 'suspended'; end if;
  if p_community is not null then
    if not exists (select 1 from communities where id = p_community and campus_id = v_campus) then raise exception 'community_not_found'; end if;
    if not is_community_admin(p_community) then raise exception 'community_admins_only'; end if;
  end if;
  if p_announcements and p_community is null then raise exception 'announcements_need_a_community'; end if;
  if p_photo is not null and p_photo !~ '^avatars/' then raise exception 'bad_photo'; end if;
  if (select count(*) from chats where created_by = me and kind <> 'dm' and created_at > now() - interval '1 day') >= chat_limit('groups_per_day') then
    raise exception 'slow_down';
  end if;
  if cardinality(coalesce(p_members, '{}')) > 256 then raise exception 'too_many_people'; end if;
  v_add := chat_addable(me, coalesce(p_members, '{}'), v_campus);
  v_skipped := array(select distinct u.id from unnest(coalesce(p_members, '{}')) u(id) where u.id <> me and u.id <> all (v_add));
  insert into chats (id, campus_id, kind, title, emoji, photo_url, community_id, description, created_by)
  values (coalesce(p_id, gen_random_uuid()), v_campus, case when p_announcements then 'announcement'::chat_kind else 'group'::chat_kind end,
          v_title, left(p_emoji, 16), p_photo, p_community, left(nullif(btrim(p_description), ''), 500), me)
  returning id into v_chat;
  insert into chat_members (chat_id, user_id, role) values (v_chat, me, 'admin');
  insert into chat_members (chat_id, user_id) select v_chat, u.id from unnest(v_add) u(id);
  perform chat_system(v_chat, me, 'created', chat_name(me) || ' created “' || v_title || '”', jsonb_build_object('actor', me, 'title', v_title));
  if cardinality(v_add) > 0 then
    perform chat_system(v_chat, me, 'added', chat_name(me) || ' added ' || chat_names(v_add), jsonb_build_object('actor', me, 'targets', to_jsonb(v_add)));
    perform chat_member_added(v_chat, me, v_add);
  end if;
  return jsonb_build_object('chat', chat_summary(v_chat, me), 'skipped', to_jsonb(v_skipped));
end $$;

-- Add people (the group's "who can add members"; admins and moderators in channels).
create function public.add_members(p_chat uuid, p_users uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_chat chats%rowtype;
  v_role public.chat_role := chat_my_role(p_chat);
  v_add uuid[];
  v_skipped uuid[];
begin
  select * into v_chat from chats where id = p_chat;
  if not found or v_role is null then raise exception 'not_a_member'; end if;
  if v_chat.kind = 'dm' then raise exception 'not_a_group'; end if;
  if v_role = 'member' and (v_chat.kind = 'announcement' or coalesce(v_chat.settings ->> 'addMembers', 'all') <> 'all') then
    raise exception 'admins_only';
  end if;
  if cardinality(coalesce(p_users, '{}')) > 256 then raise exception 'too_many_people'; end if;
  v_add := array(select u.id from unnest(chat_addable(me, coalesce(p_users, '{}'), v_chat.campus_id)) u(id)
                  where not exists (select 1 from chat_members m where m.chat_id = p_chat and m.user_id = u.id and m.left_at is null));
  v_skipped := array(select distinct u.id from unnest(coalesce(p_users, '{}')) u(id)
                      where u.id <> me and u.id <> all (v_add)
                        and not exists (select 1 from chat_members m where m.chat_id = p_chat and m.user_id = u.id and m.left_at is null));
  if v_chat.auto_join is null and v_chat.member_count + cardinality(v_add) > chat_limit('group_size') then raise exception 'group_full'; end if;
  insert into chat_members as m (chat_id, user_id) select p_chat, u.id from unnest(v_add) u(id)
  on conflict (chat_id, user_id) do update set
    left_at = null, left_reason = null, removed_by = null, role = 'member', joined_at = now(),
    hidden = false, cleared_at = null, request = false, auto = false, muted = false;
  delete from chat_join_requests where chat_id = p_chat and user_id = any (v_add);
  if cardinality(v_add) > 0 then
    perform chat_system(p_chat, me, 'added', chat_name(me) || ' added ' || chat_names(v_add), jsonb_build_object('actor', me, 'targets', to_jsonb(v_add)));
    perform chat_member_added(p_chat, me, v_add);
  end if;
  return jsonb_build_object('added', to_jsonb(v_add), 'skipped', to_jsonb(v_skipped));
end $$;

-- Remove someone: admins remove anyone, moderators remove members; for spaces made from records,
-- the ICTC and the Campus Hub team too. Removed people aren't added back by space rules.
create function public.remove_member(p_chat uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_chat chats%rowtype;
  v_mine public.chat_role := chat_my_role(p_chat);
  v_theirs public.chat_role;
begin
  select * into v_chat from chats where id = p_chat;
  if not found then raise exception 'chat_not_found'; end if;
  if v_chat.kind = 'dm' then raise exception 'not_a_group'; end if;
  if p_user = me then raise exception 'use_leave'; end if;
  select role into v_theirs from chat_members where chat_id = p_chat and user_id = p_user and left_at is null;
  if not found then raise exception 'not_a_member'; end if;
  if not (v_mine = 'admin' or (v_mine = 'moderator' and v_theirs = 'member') or chat_office_manages(p_chat)) then
    raise exception 'admins_only';
  end if;
  update chat_members set left_at = now(), left_reason = 'removed', removed_by = me, role = 'member', pinned = false
   where chat_id = p_chat and user_id = p_user;
  perform chat_system(p_chat, me, 'removed', chat_name(me) || ' removed ' || chat_name(p_user),
                      jsonb_build_object('actor', me, 'targets', jsonb_build_array(p_user)));
  perform chat_broadcast('chat:' || p_chat, 'member', jsonb_build_object('user_id', p_user, 'left', 'removed'));
  perform chat_broadcast('chat-inbox:' || p_user, 'chat', jsonb_build_object('chat_id', p_chat));
end $$;

-- Make someone an admin, a moderator (class reps, lecturers) or a member again.
create function public.set_member_role(p_chat uuid, p_user uuid, p_role public.chat_role) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat chats%rowtype;
begin
  select * into v_chat from chats where id = p_chat;
  if not found then raise exception 'chat_not_found'; end if;
  if v_chat.kind = 'dm' then raise exception 'not_a_group'; end if;
  if p_role is null then raise exception 'bad_role'; end if;
  if not (is_chat_admin(p_chat) or chat_office_manages(p_chat)) then raise exception 'admins_only'; end if;
  if not exists (select 1 from chat_members where chat_id = p_chat and user_id = p_user and left_at is null) then raise exception 'not_a_member'; end if;
  if p_user = me and p_role <> 'admin' and not chat_office_manages(p_chat)
     and not exists (select 1 from chat_members where chat_id = p_chat and user_id <> me and role = 'admin' and left_at is null) then
    raise exception 'last_admin';
  end if;
  update chat_members set role = p_role where chat_id = p_chat and user_id = p_user;
  perform chat_broadcast('chat:' || p_chat, 'member', jsonb_build_object('user_id', p_user, 'role', p_role));
end $$;

-- Leave a group. The last admin hands over to the longest-standing moderator or member. A
-- community's announcement channel goes with the community: leave the community instead.
create function public.leave_chat(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat chats%rowtype; v_mine chat_members%rowtype; v_next uuid;
begin
  select * into v_chat from chats where id = p_chat;
  select * into v_mine from chat_members where chat_id = p_chat and user_id = me and left_at is null;
  if v_chat.id is null or v_mine.user_id is null then raise exception 'not_a_member'; end if;
  if v_chat.kind = 'dm' then raise exception 'not_a_group'; end if;
  if v_chat.kind = 'announcement' and v_chat.community_id is not null
     and exists (select 1 from community_members where community_id = v_chat.community_id and user_id = me) then
    raise exception 'leave_the_community';
  end if;
  if v_mine.role = 'admin' and not exists (select 1 from chat_members where chat_id = p_chat and user_id <> me and role = 'admin' and left_at is null) then
    select user_id into v_next from chat_members where chat_id = p_chat and user_id <> me and left_at is null
     order by (role = 'moderator') desc, joined_at limit 1;
    if v_next is not null then update chat_members set role = 'admin' where chat_id = p_chat and user_id = v_next; end if;
  end if;
  update chat_members set left_at = now(), left_reason = 'left', role = 'member', pinned = false, muted = true
   where chat_id = p_chat and user_id = me;
  perform chat_system(p_chat, me, 'left', chat_name(me) || ' left', jsonb_build_object('actor', me));
  perform chat_broadcast('chat:' || p_chat, 'member', jsonb_build_object('user_id', me, 'left', 'left'));
end $$;

-- Join a group in a community you're in, a space meant for you that you'd left, or a group whose
-- invite link you have. Groups that approve new people get a request instead.
create function public.join_group(p_chat uuid default null, p_code text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat chats%rowtype; v_mine chat_members%rowtype; v_ok boolean;
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if p_code is not null then
    select * into v_chat from chats where invite_code = btrim(p_code);
  else
    select * into v_chat from chats where id = p_chat;
  end if;
  if not found or v_chat.campus_id is distinct from my_campus() or v_chat.kind = 'dm' then raise exception 'chat_not_found'; end if;
  if is_suspended(me) then raise exception 'suspended'; end if;
  select * into v_mine from chat_members where chat_id = v_chat.id and user_id = me;
  if found and v_mine.left_at is null then return jsonb_build_object('status', 'joined', 'chat', chat_summary(v_chat.id, me)); end if;
  if found and v_mine.left_reason = 'removed' then raise exception 'removed_by_admin'; end if;
  v_ok := p_code is not null
       or (v_chat.community_id is not null and exists (select 1 from community_members where community_id = v_chat.community_id and user_id = me))
       or (v_chat.auto_join is not null and space_role_for(v_chat.auto_join, v_chat.campus_id, me) is not null);
  if not v_ok then raise exception 'invite_only'; end if;
  if v_chat.auto_join is null and coalesce((v_chat.settings ->> 'approveJoins')::boolean, false) then
    insert into chat_join_requests (chat_id, user_id) values (v_chat.id, me) on conflict do nothing;
    return jsonb_build_object('status', 'requested', 'chat_id', v_chat.id);
  end if;
  if v_chat.auto_join is null and v_chat.member_count >= chat_limit('group_size') then raise exception 'group_full'; end if;
  insert into chat_members as m (chat_id, user_id, auto) values (v_chat.id, me, v_chat.auto_join is not null)
  on conflict (chat_id, user_id) do update set
    left_at = null, left_reason = null, removed_by = null, role = 'member', joined_at = now(), hidden = false,
    muted = false, auto = excluded.auto;
  perform chat_system(v_chat.id, me, 'joined', chat_name(me) || ' joined', jsonb_build_object('actor', me));
  return jsonb_build_object('status', 'joined', 'chat', chat_summary(v_chat.id, me));
end $$;

-- People waiting to be let in (admins and moderators).
create function public.chat_join_requests_of(p_chat uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', r.user_id, 'person', chat_person_json(r.user_id), 'created_at', r.created_at)
                            order by r.created_at), '[]'::jsonb)
    from chat_join_requests r
   where r.chat_id = p_chat and public.chat_my_role(p_chat) in ('admin', 'moderator')
$$;

create function public.decide_join_request(p_chat uuid, p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if chat_my_role(p_chat) is distinct from 'admin' and chat_my_role(p_chat) is distinct from 'moderator' then raise exception 'admins_only'; end if;
  delete from chat_join_requests where chat_id = p_chat and user_id = p_user;
  if not found then raise exception 'no_request'; end if;
  if p_approve and not chat_blocked_between(me, p_user) then
    insert into chat_members as m (chat_id, user_id) values (p_chat, p_user)
    on conflict (chat_id, user_id) do update set left_at = null, left_reason = null, removed_by = null, role = 'member',
      joined_at = now(), hidden = false, muted = false;
    perform chat_system(p_chat, me, 'added', chat_name(me) || ' added ' || chat_name(p_user), jsonb_build_object('actor', me, 'targets', jsonb_build_array(p_user)));
    perform chat_member_added(p_chat, me, array[p_user]);
  end if;
end $$;

-- The group's invite link code (made once; p_reset makes a new one and the old link stops working).
create function public.chat_invite_code(p_chat uuid, p_reset boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare v_chat chats%rowtype; v_role public.chat_role := chat_my_role(p_chat); v_code text;
begin
  select * into v_chat from chats where id = p_chat;
  if not found or v_role is null then raise exception 'not_a_member'; end if;
  if v_chat.kind = 'dm' then raise exception 'not_a_group'; end if;
  if v_role = 'member' and (v_chat.kind = 'announcement' or coalesce(v_chat.settings ->> 'addMembers', 'all') <> 'all') then
    raise exception 'admins_only';
  end if;
  if v_chat.invite_code is not null and not p_reset then return v_chat.invite_code; end if;
  v_code := translate(encode(gen_random_bytes(9), 'base64'), '+/', '-_');
  update chats set invite_code = v_code, updated_at = now() where id = p_chat;
  return v_code;
end $$;

-- Change a group's name, emoji, photo, description or disappearing messages (the group's "who can
-- edit info"); in a direct chat, disappearing messages only. An empty photo removes it.
create function public.update_chat(
  p_chat uuid, p_title text default null, p_emoji text default null, p_photo text default null,
  p_description text default null, p_disappearing text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat chats%rowtype; v_role public.chat_role := chat_my_role(p_chat); v_title text;
begin
  select * into v_chat from chats where id = p_chat;
  if not found or v_role is null then raise exception 'not_a_member'; end if;
  if v_chat.kind = 'dm' and (p_title is not null or p_emoji is not null or p_photo is not null or p_description is not null) then
    raise exception 'not_a_group';
  end if;
  if v_chat.kind <> 'dm' and v_role = 'member' and coalesce(v_chat.settings ->> 'editInfo', 'admins') <> 'all' then raise exception 'admins_only'; end if;
  if nullif(p_photo, '') is not null and p_photo !~ '^avatars/' then raise exception 'bad_photo'; end if;
  if p_disappearing is not null and p_disappearing not in ('off', '24h', '7d', '90d') then raise exception 'bad_setting'; end if;
  if p_title is not null then v_title := chat_check_title(p_title); end if;
  update chats set
    title = coalesce(v_title, title),
    emoji = case when p_emoji is null then emoji else left(nullif(btrim(p_emoji), ''), 16) end,
    photo_url = case when p_photo is null then photo_url else nullif(p_photo, '') end,
    description = case when p_description is null then description else left(nullif(btrim(p_description), ''), 500) end,
    disappearing = coalesce(p_disappearing, disappearing),
    updated_at = now()
   where id = p_chat
  returning * into v_chat;
  if v_title is not null then
    perform chat_system(p_chat, me, 'title', chat_name(me) || ' changed the name to “' || v_title || '”', jsonb_build_object('actor', me, 'title', v_title));
  end if;
  if p_disappearing is not null then
    perform chat_system(p_chat, me, 'disappearing',
      case p_disappearing when 'off' then chat_name(me) || ' turned off disappearing messages'
        else chat_name(me) || ' turned on disappearing messages (' || p_disappearing || ')' end,
      jsonb_build_object('actor', me, 'value', p_disappearing));
  end if;
  perform chat_broadcast('chat:' || p_chat, 'chat', jsonb_strip_nulls(jsonb_build_object(
    'id', p_chat, 'title', v_chat.title, 'emoji', v_chat.emoji, 'photo', v_chat.photo_url, 'description', v_chat.description,
    'disappearing', v_chat.disappearing)));
  return chat_summary(p_chat, me);
end $$;

-- Group permissions (admins): who sends, edits info and adds members; approve new people.
create function public.set_group_settings(p_chat uuid, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat chats%rowtype; v_clean jsonb := '{}'; v_key text;
begin
  select * into v_chat from chats where id = p_chat;
  if not found then raise exception 'chat_not_found'; end if;
  if v_chat.kind = 'dm' then raise exception 'not_a_group'; end if;
  if not (is_chat_admin(p_chat) or chat_office_manages(p_chat)) then raise exception 'admins_only'; end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'bad_setting'; end if;
  for v_key in select jsonb_object_keys(p_settings) loop
    if v_key in ('send', 'editInfo', 'addMembers') and p_settings ->> v_key in ('all', 'admins') then
      v_clean := v_clean || jsonb_build_object(v_key, p_settings ->> v_key);
    elsif v_key = 'approveJoins' and jsonb_typeof(p_settings -> v_key) = 'boolean' then
      v_clean := v_clean || jsonb_build_object(v_key, p_settings -> v_key);
    else
      raise exception 'bad_setting';
    end if;
  end loop;
  update chats set settings = settings || v_clean, updated_at = now() where id = p_chat returning * into v_chat;
  if v_clean ? 'send' then
    perform chat_system(p_chat, me, 'settings',
      case v_clean ->> 'send' when 'admins' then chat_name(me) || ' changed this group so only admins can send messages'
        else chat_name(me) || ' changed this group so everyone can send messages' end,
      jsonb_build_object('actor', me, 'send', v_clean ->> 'send'));
  end if;
  perform chat_broadcast('chat:' || p_chat, 'chat', jsonb_build_object('id', p_chat, 'settings', v_chat.settings));
  return v_chat.settings;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Communities
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Every community on your campus, what you are in it, and its groups (no invite codes).
create function public.community_directory() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', co.id, 'name', co.name, 'kind', co.kind, 'emoji', co.emoji, 'photo', co.photo_url, 'description', co.description,
      'space', case when co.auto_join is not null then true end,
      'member', case when cm.user_id is not null then true end,
      'admin', case when cm.admin then true end,
      'muted', case when cm.muted then true end,
      'auto', case when cm.auto then true end,
      'members', (select count(*) from community_members x where x.community_id = co.id),
      'admins', (select jsonb_agg(x.user_id) from community_members x where x.community_id = co.id and x.admin),
      'groups', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                    'chat_id', c.id, 'name', c.title, 'emoji', c.emoji, 'members', c.member_count,
                    'announcements', case when c.kind = 'announcement' then true end,
                    'joined', case when exists (select 1 from chat_members m where m.chat_id = c.id and m.user_id = auth.uid() and m.left_at is null) then true end))
                   order by (c.kind = 'announcement') desc, c.created_at)
                   from chats c where c.community_id = co.id)))
    order by (cm.user_id is not null) desc, co.name), '[]'::jsonb)
    from communities co
    left join community_members cm on cm.community_id = co.id and cm.user_id = auth.uid()
   where co.campus_id = my_campus()
$$;

-- A new interest group or organisation: you run it, with an announcements channel (admins post)
-- and a general group, as the app makes them. The app may choose the three ids so they show at once;
-- sending them again returns the same community.
create function public.create_community(
  p_name text, p_kind text default 'Interest', p_emoji text default null, p_description text default null,
  p_id uuid default null, p_announcements_id uuid default null, p_general_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_campus text := my_campus();
  v_name text := chat_check_title(p_name);
  v_id uuid;
  v_news uuid;
  v_general uuid;
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if p_id is not null and exists (select 1 from communities where id = p_id) then
    select id into v_news from chats where community_id = p_id and kind = 'announcement' and created_by = me order by created_at limit 1;
    select id into v_general from chats where community_id = p_id and kind = 'group' and created_by = me order by created_at limit 1;
    if exists (select 1 from communities where id = p_id and created_by = me) then
      return jsonb_build_object('id', p_id, 'announcements', v_news, 'general', v_general);
    end if;
    raise exception 'id_taken';
  end if;
  if exists (select 1 from chats where id in (p_announcements_id, p_general_id)) then raise exception 'id_taken'; end if;
  if not (has_role('student') or has_role('staff')) then raise exception 'verified_students_and_staff_only'; end if;
  if is_suspended(me) then raise exception 'suspended'; end if;
  if p_kind not in ('Interest', 'Organization') then raise exception 'bad_kind'; end if;
  if (select count(*) from communities where created_by = me and created_at > now() - interval '1 day') >= chat_limit('communities_per_day') then
    raise exception 'slow_down';
  end if;
  insert into communities (id, campus_id, name, kind, emoji, description, created_by)
  values (coalesce(p_id, gen_random_uuid()), v_campus, v_name, p_kind, left(nullif(btrim(p_emoji), ''), 16), left(nullif(btrim(p_description), ''), 500), me)
  returning id into v_id;
  insert into community_members (community_id, user_id, admin) values (v_id, me, true);
  -- Named as the app names them: "Announcements" (📣) and "<Name> · General".
  insert into chats (id, campus_id, kind, title, emoji, community_id, created_by)
  values (coalesce(p_announcements_id, gen_random_uuid()), v_campus, 'announcement', 'Announcements', '📣', v_id, me)
  returning id into v_news;
  insert into chats (id, campus_id, kind, title, emoji, community_id, created_by)
  values (coalesce(p_general_id, gen_random_uuid()), v_campus, 'group', left(v_name, 88) || ' · General', coalesce(left(nullif(btrim(p_emoji), ''), 16), '💬'), v_id, me)
  returning id into v_general;
  insert into chat_members (chat_id, user_id, role) values (v_news, me, 'admin'), (v_general, me, 'admin');
  perform chat_system(v_news, me, 'community_created', 'Post updates here — only admins can.', jsonb_build_object('actor', me, 'title', v_name));
  perform chat_system(v_general, me, 'community_general', 'Say hi 👋🏾 Share the invite link from community info to bring people in.', jsonb_build_object('actor', me));
  return jsonb_build_object('id', v_id, 'announcements', v_news, 'general', v_general);
end $$;

-- Join a community on your campus (its announcement channel comes with it). Official communities
-- with a records rule fill themselves and can't be joined by hand.
create function public.join_community(p_community uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_co communities%rowtype;
begin
  select * into v_co from communities where id = p_community;
  if not found or v_co.campus_id is distinct from my_campus() then raise exception 'community_not_found'; end if;
  if v_co.auto_join is not null then raise exception 'auto_space'; end if;
  if is_suspended(me) then raise exception 'suspended'; end if;
  insert into community_members (community_id, user_id) values (p_community, me) on conflict do nothing;
  insert into chat_members as m (chat_id, user_id)
  select c.id, me from chats c where c.community_id = p_community and c.kind = 'announcement'
  on conflict (chat_id, user_id) do update set left_at = null, left_reason = null, removed_by = null, role = 'member', joined_at = now(),
    hidden = false, muted = false
    where m.left_reason is distinct from 'removed';
end $$;

-- Leave a community and every chat in it. Not one you're in because of your records.
create function public.leave_community(p_community uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_mine community_members%rowtype; v_chat chats%rowtype;
begin
  select * into v_mine from community_members where community_id = p_community and user_id = me;
  if not found then raise exception 'not_a_member'; end if;
  if v_mine.auto then raise exception 'auto_space'; end if;
  delete from community_members where community_id = p_community and user_id = me;
  for v_chat in select c.* from chats c join chat_members m on m.chat_id = c.id and m.user_id = me and m.left_at is null
                 where c.community_id = p_community loop
    update chat_members set left_at = now(), left_reason = 'left', role = 'member', pinned = false, muted = true
     where chat_id = v_chat.id and user_id = me;
    if v_chat.kind = 'group' then
      perform chat_system(v_chat.id, me, 'left', chat_name(me) || ' left', jsonb_build_object('actor', me));
    end if;
  end loop;
end $$;

create function public.set_community_muted(p_community uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update community_members set muted = coalesce(p_muted, false) where community_id = p_community and user_id = auth.uid();
  if not found then raise exception 'not_a_member'; end if;
end $$;

-- Community admins (and the ICTC or team, for official communities on their campus).
create function public.set_community_admin(p_community uuid, p_user uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_co communities%rowtype;
begin
  select * into v_co from communities where id = p_community;
  if not found then raise exception 'community_not_found'; end if;
  if not (is_community_admin(p_community) or ((has_role('ictc') or is_ops()) and v_co.campus_id = my_campus() and v_co.kind = 'Official')) then
    raise exception 'admins_only';
  end if;
  update community_members set admin = coalesce(p_admin, false) where community_id = p_community and user_id = p_user;
  if not found then raise exception 'not_a_member'; end if;
end $$;

create function public.update_community(p_community uuid, p_name text default null, p_emoji text default null, p_description text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_community_admin(p_community) then raise exception 'admins_only'; end if;
  update communities set
    name = case when p_name is null then name else chat_check_title(p_name) end,
    emoji = case when p_emoji is null then emoji else left(nullif(btrim(p_emoji), ''), 16) end,
    description = case when p_description is null then description else left(nullif(btrim(p_description), ''), 500) end
   where id = p_community;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Safety
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.set_block(p_user uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in_required'; end if;
  if p_user is null or p_user = me then raise exception 'bad_person'; end if;
  if p_blocked then
    insert into blocks (blocker_id, blocked_id) values (me, p_user) on conflict do nothing;
  else
    delete from blocks where blocker_id = me and blocked_id = p_user;
  end if;
end $$;

-- Reports go to the Campus Hub team with what the server saw: the message and the five before it
-- (that you could read), so a sender deleting it afterwards doesn't erase the evidence.
create function public.chat_report_allowed(p_reason text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if (select count(*) from reports where reporter_id = auth.uid() and created_at > now() - interval '1 day') >= chat_limit('reports_per_day') then
    raise exception 'slow_down';
  end if;
end $$;

create function public.chat_report_context(p_user uuid, p_chat uuid, p_upto timestamptz, p_from uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x.id, 'sender_id', x.sender_id, 'kind', x.kind, 'body', x.body,
                                                                 'payload', x.payload, 'created_at', x.created_at)) order by x.created_at), '[]'::jsonb)
    from (select m.* from messages m
           where m.chat_id = p_chat and m.created_at <= p_upto and m.deleted_at is null and m.kind <> 'system'
             and (p_from is null or m.sender_id = p_from)
             and chat_can_read_as(p_user, p_chat, m.created_at)
           order by m.created_at desc, m.id desc limit 5) x
$$;

create function public.report_message(p_message uuid, p_reason text, p_details text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_msg messages%rowtype; v_id uuid;
begin
  select * into v_msg from messages where id = p_message;
  if not found or not chat_can_read_as(me, v_msg.chat_id, v_msg.created_at) then raise exception 'message_not_found'; end if;
  perform chat_report_allowed(p_reason);
  perform set_config('chat.trusted', 'on', true);
  insert into reports (campus_id, reporter_id, target_type, target_id, reason, details, snapshot)
  values (my_campus(), me, 'message', v_msg.id::text, left(btrim(p_reason), 100), left(nullif(btrim(p_details), ''), 1000),
          jsonb_build_object('chat_id', v_msg.chat_id, 'sender_id', v_msg.sender_id,
            'message', jsonb_strip_nulls(jsonb_build_object('id', v_msg.id, 'kind', v_msg.kind, 'body', v_msg.body, 'payload', v_msg.payload,
                                                            'created_at', v_msg.created_at, 'deleted', v_msg.deleted_at is not null)),
            'context', chat_report_context(me, v_msg.chat_id, v_msg.created_at)))
  returning id into v_id;
  perform set_config('chat.trusted', 'off', true);
  return v_id;
end $$;

-- Report a person; from a chat, their last five messages there come with it.
create function public.report_person(p_user uuid, p_reason text, p_details text default null, p_chat uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_id uuid;
begin
  if p_user is null or p_user = me or not exists (select 1 from profiles where id = p_user and campus_id = my_campus()) then
    raise exception 'person_not_found';
  end if;
  perform chat_report_allowed(p_reason);
  perform set_config('chat.trusted', 'on', true);
  insert into reports (campus_id, reporter_id, target_type, target_id, reason, details, snapshot)
  values (my_campus(), me, 'person', p_user::text, left(btrim(p_reason), 100), left(nullif(btrim(p_details), ''), 1000),
          case when p_chat is not null and chat_was_member(p_chat) then
            jsonb_build_object('chat_id', p_chat, 'context', chat_report_context(me, p_chat, now(), p_user)) end)
  returning id into v_id;
  perform set_config('chat.trusted', 'off', true);
  return v_id;
end $$;

create function public.report_chat(p_chat uuid, p_reason text, p_details text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat chats%rowtype; v_id uuid;
begin
  select * into v_chat from chats where id = p_chat;
  if not found or not chat_was_member(p_chat) then raise exception 'chat_not_found'; end if;
  perform chat_report_allowed(p_reason);
  perform set_config('chat.trusted', 'on', true);
  insert into reports (campus_id, reporter_id, target_type, target_id, reason, details, snapshot)
  values (my_campus(), me, 'chat', p_chat::text, left(btrim(p_reason), 100), left(nullif(btrim(p_details), ''), 1000),
          jsonb_build_object('chat_id', p_chat, 'kind', v_chat.kind, 'title', v_chat.title, 'context', chat_report_context(me, p_chat, now())))
  returning id into v_id;
  perform set_config('chat.trusted', 'off', true);
  return v_id;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

revoke execute on function public.chat_name(uuid), public.chat_names(uuid[]), public.chat_check_title(text),
  public.chat_addable(uuid, uuid[], text), public.chat_member_added(uuid, uuid, uuid[]), public.chat_report_allowed(text),
  public.chat_report_context(uuid, uuid, timestamptz, uuid)
  from public, anon, authenticated;

revoke execute on function
  public.start_dm(uuid), public.create_group(text, uuid[], text, text, uuid, boolean, text, uuid), public.add_members(uuid, uuid[]),
  public.remove_member(uuid, uuid), public.set_member_role(uuid, uuid, public.chat_role), public.leave_chat(uuid),
  public.join_group(uuid, text), public.chat_join_requests_of(uuid), public.decide_join_request(uuid, uuid, boolean),
  public.chat_invite_code(uuid, boolean), public.update_chat(uuid, text, text, text, text, text), public.set_group_settings(uuid, jsonb),
  public.community_directory(), public.create_community(text, text, text, text, uuid, uuid, uuid), public.join_community(uuid),
  public.leave_community(uuid), public.set_community_muted(uuid, boolean), public.set_community_admin(uuid, uuid, boolean),
  public.update_community(uuid, text, text, text), public.set_block(uuid, boolean), public.report_message(uuid, text, text),
  public.report_person(uuid, text, text, uuid), public.report_chat(uuid, text, text)
  from public, anon;
grant execute on function
  public.start_dm(uuid), public.create_group(text, uuid[], text, text, uuid, boolean, text, uuid), public.add_members(uuid, uuid[]),
  public.remove_member(uuid, uuid), public.set_member_role(uuid, uuid, public.chat_role), public.leave_chat(uuid),
  public.join_group(uuid, text), public.chat_join_requests_of(uuid), public.decide_join_request(uuid, uuid, boolean),
  public.chat_invite_code(uuid, boolean), public.update_chat(uuid, text, text, text, text, text), public.set_group_settings(uuid, jsonb),
  public.community_directory(), public.create_community(text, text, text, text, uuid, uuid, uuid), public.join_community(uuid),
  public.leave_community(uuid), public.set_community_muted(uuid, boolean), public.set_community_admin(uuid, uuid, boolean),
  public.update_community(uuid, text, text, text), public.set_block(uuid, boolean), public.report_message(uuid, text, text),
  public.report_person(uuid, text, text, uuid), public.report_chat(uuid, text, text)
  to authenticated;
