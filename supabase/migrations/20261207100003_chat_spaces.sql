-- Campus Hub · chat engine, part 3 of 5: spaces students join automatically.
--
-- A space is a chat or community with a rule in auto_join saying who belongs, read from the
-- university's records (student_records: faculty, department, level, programme) and the
-- student's profile (profiles.hostel_place_id). Keys are ANDed; each takes one value or a list:
--   {"faculty_id": "<uuid>"}                                 everyone in a faculty
--   {"department_id": "<uuid>", "level": "300L"}             a class
--   {"hostel_place_id": ["hostel-a", "hostel-b"]}            a hostel (map place ids, placeholders for now)
--   {"programme": "postgraduate"}
-- "staff_role": "member" | "moderator" | "admin" also brings in verified staff of the same
-- department (or faculty), so lecturers can post in announcement channels.
-- Only verified students (a record with verified_at, and the student role) are matched.
--
-- People join when a space is made or its rule changes, when their record arrives or changes (a
-- new level each session) and when they change hostel. Members a rule no longer takes move out
-- (left_reason 'moved') and come back if it takes them again; anyone who left on their own or was
-- removed stays out. ensure_record_spaces() makes the standard spaces from the records (a
-- community per faculty with its announcement channel, a group per department and per class).
-- Hostels are made by hand with create_space_community() while the map's place ids are
-- placeholders. The hostel on a profile is the student's own say, not a record.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Rules
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- A rule value (one string or a list of strings) takes this value.
create function public.chat_rule_has(p_value jsonb, p_x text) returns boolean language sql immutable as $$
  select p_x is not null and case jsonb_typeof(p_value)
    when 'string' then p_value #>> '{}' = p_x
    when 'array' then p_value ? p_x
    else false
  end
$$;

create function public.chat_valid_rule(p_rule jsonb) returns jsonb language plpgsql immutable as $$
declare v_key text;
begin
  if p_rule is null then return null; end if;
  if jsonb_typeof(p_rule) <> 'object' or not (p_rule ?| array['faculty_id', 'department_id', 'level', 'programme', 'hostel_place_id']) then
    raise exception 'bad_rule';
  end if;
  for v_key in select jsonb_object_keys(p_rule) loop
    if v_key = 'staff_role' then
      if coalesce(p_rule ->> v_key, '') not in ('member', 'moderator', 'admin') then raise exception 'bad_rule'; end if;
    elsif v_key in ('faculty_id', 'department_id', 'level', 'programme', 'hostel_place_id') then
      if jsonb_typeof(p_rule -> v_key) not in ('string', 'array')
         or (jsonb_typeof(p_rule -> v_key) = 'array' and exists (select 1 from jsonb_array_elements(p_rule -> v_key) x where jsonb_typeof(x.value) <> 'string')) then
        raise exception 'bad_rule';
      end if;
    else
      raise exception 'bad_rule';
    end if;
  end loop;
  return p_rule;
end $$;

create function public.space_takes_student(p_rule jsonb, p_faculty uuid, p_department uuid, p_level text, p_programme text, p_hostel text)
returns boolean language sql immutable as $$
  select p_rule is not null
     and (p_rule ?| array['faculty_id', 'department_id', 'level', 'programme', 'hostel_place_id'])
     and (not p_rule ? 'faculty_id' or public.chat_rule_has(p_rule -> 'faculty_id', p_faculty::text))
     and (not p_rule ? 'department_id' or public.chat_rule_has(p_rule -> 'department_id', p_department::text))
     and (not p_rule ? 'level' or public.chat_rule_has(p_rule -> 'level', p_level))
     and (not p_rule ? 'programme' or public.chat_rule_has(p_rule -> 'programme', p_programme))
     and (not p_rule ? 'hostel_place_id' or public.chat_rule_has(p_rule -> 'hostel_place_id', p_hostel))
$$;

-- Staff come in only when the rule asks for them, matched on department (or its faculty).
create function public.space_takes_staff(p_rule jsonb, p_department uuid, p_faculty uuid) returns boolean
language sql immutable as $$
  select p_rule is not null and p_rule ? 'staff_role'
     and (p_rule ? 'department_id' or p_rule ? 'faculty_id')
     and (not p_rule ? 'department_id' or public.chat_rule_has(p_rule -> 'department_id', p_department::text))
     and (not p_rule ? 'faculty_id' or public.chat_rule_has(p_rule -> 'faculty_id', p_faculty::text))
$$;

-- Everyone a rule takes on a campus, with their role (a lecturer who also studies gets the higher one).
create function public.space_people(p_rule jsonb, p_campus text) returns table (user_id uuid, role public.chat_role)
language sql stable security definer set search_path = public as $$
  select x.user_id, min(x.role) from (
    select r.user_id, 'member'::public.chat_role as role
      from student_records r
      join profiles p on p.id = r.user_id
     where r.campus_id = p_campus and r.verified_at is not null
       and exists (select 1 from user_roles ur where ur.user_id = r.user_id and ur.campus_id = p_campus and ur.role = 'student')
       and space_takes_student(p_rule, r.faculty_id, r.department_id, r.level, r.programme::text, p.hostel_place_id)
    union all
    select s.user_id, (p_rule ->> 'staff_role')::public.chat_role
      from staff_records s
      left join departments d on d.id = s.department_id
     where p_rule ? 'staff_role' and s.campus_id = p_campus and s.verified_at is not null
       and exists (select 1 from user_roles ur where ur.user_id = s.user_id and ur.campus_id = p_campus and ur.role = 'staff')
       and space_takes_staff(p_rule, s.department_id, d.faculty_id)
  ) x
  group by x.user_id
$$;

-- The role a rule gives one person, or null.
create function public.space_role_for(p_rule jsonb, p_campus text, p_user uuid) returns public.chat_role
language sql stable security definer set search_path = public as $$
  select min(x.role) from (
    select 'member'::public.chat_role as role
      from student_records r join profiles p on p.id = r.user_id
     where r.user_id = p_user and r.campus_id = p_campus and r.verified_at is not null
       and exists (select 1 from user_roles ur where ur.user_id = p_user and ur.campus_id = p_campus and ur.role = 'student')
       and space_takes_student(p_rule, r.faculty_id, r.department_id, r.level, r.programme::text, p.hostel_place_id)
    union all
    select (p_rule ->> 'staff_role')::public.chat_role
      from staff_records s left join departments d on d.id = s.department_id
     where s.user_id = p_user and p_rule ? 'staff_role' and s.campus_id = p_campus and s.verified_at is not null
       and exists (select 1 from user_roles ur where ur.user_id = p_user and ur.campus_id = p_campus and ur.role = 'staff')
       and space_takes_staff(p_rule, s.department_id, d.faculty_id)
  ) x
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Keeping spaces filled
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- One space against its rule: everyone it takes is in, auto members it no longer takes move out.
create function public.sync_space(p_chat uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_chat chats%rowtype; v_added int;
begin
  select * into v_chat from chats where id = p_chat;
  if not found then return 0; end if;
  if v_chat.auto_join is null then
    update chat_members set auto = false where chat_id = p_chat and auto;
    return 0;
  end if;
  with people as materialized (select * from space_people(v_chat.auto_join, v_chat.campus_id)),
  joined as (
    insert into chat_members as m (chat_id, user_id, role, auto)
    select p_chat, p.user_id, p.role, true from people p
    on conflict (chat_id, user_id) do update set
      left_at = null, left_reason = null, removed_by = null, joined_at = now(), auto = true, role = excluded.role, hidden = false
      where m.left_reason = 'moved'
    returning 1
  ), moved as (
    update chat_members m set left_at = now(), left_reason = 'moved', role = 'member'
     where m.chat_id = p_chat and m.auto and m.left_at is null
       and not exists (select 1 from people p where p.user_id = m.user_id)
    returning 1
  )
  select (select count(*) from joined) into v_added;
  return v_added;
end $$;

create function public.sync_space_community(p_community uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_co communities%rowtype; v_added int;
begin
  select * into v_co from communities where id = p_community;
  if not found then return 0; end if;
  if v_co.auto_join is null then
    update community_members set auto = false where community_id = p_community and auto;
    return 0;
  end if;
  with people as materialized (select * from space_people(v_co.auto_join, v_co.campus_id)),
  joined as (
    insert into community_members (community_id, user_id, auto, admin)
    select p_community, p.user_id, true, p.role = 'admin' from people p
    on conflict (community_id, user_id) do nothing
    returning 1
  ), gone as (
    delete from community_members m
     where m.community_id = p_community and m.auto and not exists (select 1 from people p where p.user_id = m.user_id)
    returning 1
  )
  select (select count(*) from joined) into v_added;
  return v_added;
end $$;

-- One person against every space on their campus (their record, roles or hostel changed). Their
-- details are read once and every rule is checked in one pass, so a records import stays quick.
create function public.sync_user_spaces(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_campus text;
  v_hostel text;
  v_student boolean;
  v_staff boolean;
  v_faculty uuid;
  v_department uuid;
  v_level text;
  v_programme text;
  v_staff_department uuid;
  v_staff_faculty uuid;
begin
  select campus_id, hostel_place_id into v_campus, v_hostel from profiles where id = p_user;
  if v_campus is null then return; end if;
  select r.faculty_id, r.department_id, r.level, r.programme::text into v_faculty, v_department, v_level, v_programme
    from student_records r
   where r.user_id = p_user and r.campus_id = v_campus and r.verified_at is not null;
  v_student := found and exists (select 1 from user_roles where user_id = p_user and campus_id = v_campus and role = 'student');
  select s.department_id, d.faculty_id into v_staff_department, v_staff_faculty
    from staff_records s left join departments d on d.id = s.department_id
   where s.user_id = p_user and s.campus_id = v_campus and s.verified_at is not null;
  v_staff := found and exists (select 1 from user_roles where user_id = p_user and campus_id = v_campus and role = 'staff');

  with rules as materialized (
    select c.id, least(
             case when v_student and space_takes_student(c.auto_join, v_faculty, v_department, v_level, v_programme, v_hostel) then 'member'::public.chat_role end,
             case when v_staff and space_takes_staff(c.auto_join, v_staff_department, v_staff_faculty) then (c.auto_join ->> 'staff_role')::public.chat_role end
           ) as role
      from chats c where c.campus_id = v_campus and c.auto_join is not null
  ), joined as (
    insert into chat_members as m (chat_id, user_id, role, auto)
    select r.id, p_user, r.role, true from rules r where r.role is not null
    on conflict (chat_id, user_id) do update set
      left_at = null, left_reason = null, removed_by = null, joined_at = now(), auto = true, role = excluded.role, hidden = false
      where m.left_reason = 'moved'
    returning 1
  )
  update chat_members m set left_at = now(), left_reason = 'moved', role = 'member'
   where m.user_id = p_user and m.auto and m.left_at is null
     and m.chat_id in (select r.id from rules r where r.role is null);

  with rules as materialized (
    select co.id, least(
             case when v_student and space_takes_student(co.auto_join, v_faculty, v_department, v_level, v_programme, v_hostel) then 'member'::public.chat_role end,
             case when v_staff and space_takes_staff(co.auto_join, v_staff_department, v_staff_faculty) then (co.auto_join ->> 'staff_role')::public.chat_role end
           ) as role
      from communities co where co.campus_id = v_campus and co.auto_join is not null
  ), joined as (
    insert into community_members (community_id, user_id, auto, admin)
    select r.id, p_user, true, r.role = 'admin' from rules r where r.role is not null
    on conflict (community_id, user_id) do nothing
    returning 1
  )
  delete from community_members m
   where m.user_id = p_user and m.auto and m.community_id in (select r.id from rules r where r.role is null);
end $$;

-- ── What starts a sync ──────────────────────────────────────────────────────────────────────

create function public.chat_spaces_follow_record() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sync_user_spaces(case when tg_op = 'DELETE' then old.user_id else new.user_id end);
  return null;
end $$;

create trigger student_records_spaces
  after insert or delete or update of level, programme, faculty_id, department_id, verified_at, campus_id on public.student_records
  for each row execute function public.chat_spaces_follow_record();
create trigger staff_records_spaces
  after insert or delete or update of department_id, verified_at, campus_id on public.staff_records
  for each row execute function public.chat_spaces_follow_record();

create function public.chat_spaces_follow_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (case when tg_op = 'DELETE' then old.role else new.role end) in ('student', 'staff') then
    perform sync_user_spaces(case when tg_op = 'DELETE' then old.user_id else new.user_id end);
  end if;
  return null;
end $$;

create trigger user_roles_spaces after insert or delete on public.user_roles
  for each row execute function public.chat_spaces_follow_role();

create function public.chat_spaces_follow_hostel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sync_user_spaces(new.id);
  return null;
end $$;

create trigger profiles_hostel_spaces after update of hostel_place_id on public.profiles
  for each row when (old.hostel_place_id is distinct from new.hostel_place_id)
  execute function public.chat_spaces_follow_hostel();

create function public.chat_space_rule_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'communities' then
    perform sync_space_community(new.id);
  else
    perform sync_space(new.id);
  end if;
  return null;
end $$;

create trigger chats_space_made after insert on public.chats
  for each row when (new.auto_join is not null) execute function public.chat_space_rule_changed();
create trigger chats_space_rule after update of auto_join on public.chats
  for each row when (old.auto_join is distinct from new.auto_join) execute function public.chat_space_rule_changed();
create trigger communities_space_made after insert on public.communities
  for each row when (new.auto_join is not null) execute function public.chat_space_rule_changed();
create trigger communities_space_rule after update of auto_join on public.communities
  for each row when (old.auto_join is distinct from new.auto_join) execute function public.chat_space_rule_changed();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Making spaces (the ICTC and the Campus Hub team)
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.chat_office_check(p_campus text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not ((has_role('ictc') or is_ops()) and p_campus = my_campus()) then raise exception 'ictc_only'; end if;
end $$;

-- The standard spaces from the records, for every faculty, department and class that has verified
-- students: a community per faculty with its announcement channel (its lecturers join as
-- moderators and post; students read), a group per department and per department-and-level class.
-- Safe to run again: only missing spaces are made. Names come from the records.
create function public.ensure_record_spaces(p_campus text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_campus text := coalesce(p_campus, my_campus());
  v_by uuid := auth.uid();
  v_communities int;
  v_channels int;
  v_departments int;
  v_classes int;
  v_settings jsonb := '{"send":"all","editInfo":"admins","addMembers":"admins","approveJoins":false}';
begin
  if v_campus is null then raise exception 'campus_required'; end if;
  perform chat_office_check(v_campus);

  with made as (
    insert into communities (campus_id, name, kind, emoji, description, auto_join, space_key, created_by)
    select f.campus_id, f.name, 'Official', '🎓', 'Everyone in ' || f.name || ', from the university''s records.',
           jsonb_build_object('faculty_id', f.id::text), 'faculty:' || f.id, v_by
      from faculties f
     where f.campus_id = v_campus
       and exists (select 1 from student_records r where r.faculty_id = f.id and r.verified_at is not null)
    on conflict (space_key) do nothing
    returning 1
  ) select count(*) into v_communities from made;

  with made as (
    insert into chats (campus_id, kind, title, emoji, community_id, auto_join, space_key, created_by)
    select co.campus_id, 'announcement', co.name, '📢', co.id, co.auto_join || '{"staff_role": "moderator"}', co.space_key || ':announcements', v_by
      from communities co
     where co.campus_id = v_campus and co.space_key like 'faculty:%'
    on conflict (space_key) do nothing
    returning 1
  ) select count(*) into v_channels from made;

  with made as (
    insert into chats (campus_id, kind, title, emoji, community_id, settings, auto_join, space_key, created_by)
    select d.campus_id, 'group', d.name, '🏛️', co.id, v_settings, jsonb_build_object('department_id', d.id::text), 'department:' || d.id, v_by
      from departments d
      left join communities co on co.space_key = 'faculty:' || d.faculty_id
     where d.campus_id = v_campus
       and exists (select 1 from student_records r where r.department_id = d.id and r.verified_at is not null)
    on conflict (space_key) do nothing
    returning 1
  ) select count(*) into v_departments from made;

  with made as (
    insert into chats (campus_id, kind, title, emoji, community_id, settings, auto_join, space_key, created_by)
    select x.campus_id, 'group', x.name || ' ' || x.level, '🎒', x.community_id, v_settings,
           jsonb_build_object('department_id', x.department_id::text, 'level', x.level), 'class:' || x.department_id || ':' || x.level, v_by
      from (select distinct d.campus_id, d.name, d.id as department_id, r.level, co.id as community_id
              from student_records r
              join departments d on d.id = r.department_id
              left join communities co on co.space_key = 'faculty:' || d.faculty_id
             where r.campus_id = v_campus and r.verified_at is not null) x
    on conflict (space_key) do nothing
    returning 1
  ) select count(*) into v_classes from made;

  return jsonb_build_object('communities', v_communities, 'channels', v_channels, 'departments', v_departments, 'classes', v_classes);
end $$;

-- A space by hand: a group or announcement channel for everyone a rule takes.
create function public.create_space(p_title text, p_rule jsonb, p_kind public.chat_kind default 'group', p_community uuid default null, p_emoji text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_campus text := my_campus(); v_id uuid;
begin
  perform chat_office_check(v_campus);
  if p_kind not in ('group', 'announcement') then raise exception 'bad_kind'; end if;
  if p_community is not null and not exists (select 1 from communities where id = p_community and campus_id = v_campus) then
    raise exception 'community_not_found';
  end if;
  insert into chats (campus_id, kind, title, emoji, community_id, settings, auto_join, created_by)
  values (v_campus, p_kind, chat_check_title(p_title), left(nullif(btrim(p_emoji), ''), 16), p_community,
          '{"send":"all","editInfo":"admins","addMembers":"admins","approveJoins":false}', chat_valid_rule(p_rule), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- An official community for everyone a rule takes (a hostel, say), with its announcement channel.
create function public.create_space_community(p_name text, p_rule jsonb, p_emoji text default null, p_description text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_campus text := my_campus(); v_rule jsonb := chat_valid_rule(p_rule); v_id uuid; v_news uuid;
begin
  perform chat_office_check(v_campus);
  if v_rule is null then raise exception 'bad_rule'; end if;
  insert into communities (campus_id, name, kind, emoji, description, auto_join, created_by)
  values (v_campus, chat_check_title(p_name), 'Official', left(nullif(btrim(p_emoji), ''), 16), left(nullif(btrim(p_description), ''), 500), v_rule, auth.uid())
  returning id into v_id;
  insert into chats (campus_id, kind, title, emoji, community_id, auto_join, created_by)
  values (v_campus, 'announcement', chat_check_title(p_name), left(nullif(btrim(p_emoji), ''), 16), v_id, v_rule, auth.uid())
  returning id into v_news;
  return jsonb_build_object('id', v_id, 'announcements', v_news);
end $$;

-- Change a space's rule (null makes it an ordinary chat; its members stay).
create function public.set_space_rule(p_chat uuid, p_rule jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_campus text;
begin
  select campus_id into v_campus from chats where id = p_chat and kind <> 'dm';
  if v_campus is null then raise exception 'chat_not_found'; end if;
  perform chat_office_check(v_campus);
  update chats set auto_join = chat_valid_rule(p_rule), updated_at = now() where id = p_chat;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

revoke execute on function public.chat_rule_has(jsonb, text), public.chat_valid_rule(jsonb),
  public.space_takes_student(jsonb, uuid, uuid, text, text, text), public.space_takes_staff(jsonb, uuid, uuid),
  public.space_people(jsonb, text), public.space_role_for(jsonb, text, uuid), public.sync_space(uuid),
  public.sync_space_community(uuid), public.sync_user_spaces(uuid), public.chat_spaces_follow_record(),
  public.chat_spaces_follow_role(), public.chat_spaces_follow_hostel(), public.chat_space_rule_changed(),
  public.chat_office_check(text)
  from public, anon, authenticated;

revoke execute on function public.ensure_record_spaces(text), public.create_space(text, jsonb, public.chat_kind, uuid, text),
  public.create_space_community(text, jsonb, text, text), public.set_space_rule(uuid, jsonb)
  from public, anon;
grant execute on function public.ensure_record_spaces(text), public.create_space(text, jsonb, public.chat_kind, uuid, text),
  public.create_space_community(text, jsonb, text, text), public.set_space_rule(uuid, jsonb)
  to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ensure_record_spaces(text), public.sync_space(uuid), public.sync_user_spaces(uuid) to service_role;
  end if;
end $$;
