-- Campus Hub · chat engine, part 4 of 5: alerts for new messages, who may listen live, and
-- housekeeping.
--
-- Alerts. A new message alerts the members who aren't looking (the chat isn't open on their screen),
-- haven't muted it (or its community), haven't blocked the sender, and haven't read it yet. They
-- arrive through notify_user(…, 'chats') like every other notification, so the person's alert
-- settings, quiet hours and the push builder's code scrubbing all apply; a chat marked read skips
-- pushes still waiting. Direct messages and channel posts alert each time; groups once per unread
-- streak (plus @mentions and replies to you); a message request once. Previews never carry codes:
-- runs of 4 to 8 digits, seal-shaped tokens and long hex strings become ••••.
--
-- Small chats are alerted with the message. Bigger ones (over 200 members) are queued and fanned
-- out by expand_chat_alerts(), which a scheduled job runs every minute (supabase/README.md → Chat).
--
-- Listening. Messages, edits, reactions, votes, read receipts and member changes go out as
-- Broadcast on the private Realtime channel `chat:<chat id>`, which only current members may join;
-- phones send typing and presence there too (not to someone who blocked them). Each person also
-- has `chat-inbox:<user id>`, which only they may join and only the server sends on: it says a
-- chat is new to them. The rules below go on realtime.messages (Supabase Realtime Authorization).

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Alerts
-- ════════════════════════════════════════════════════════════════════════════════════════════

create table public.chat_alert_jobs (
  message_id  uuid primary key references public.messages (id) on delete cascade,
  cursor_user uuid,                                   -- members are reached in id order; the last one reached
  status      text not null default 'queued' check (status in ('queued', 'done')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index chat_alert_jobs_queued_idx on public.chat_alert_jobs (created_at) where status = 'queued';
alter table public.chat_alert_jobs enable row level security;
revoke all on public.chat_alert_jobs from anon, authenticated;

create function public.chat_alert_inline_limit() returns int language sql immutable as $$ select 200 $$;

-- Lock screens: no codes. Whatever follows "code", "PIN", "OTP", "seal" or "password"; runs of 5 to
-- 8 digits and 4-digit ones that aren't years; seal-shaped tokens (ABC-123); long hex strings.
create function public.chat_scrub(p_text text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''),
    '((code|pin|otp|seal|passcode|password)s?([[:space:]]+(is|was))?[[:space:]:=#-]{0,3})[[:alnum:]-]{3,}', '\1••••', 'gi'),
    '(?<![[:alnum:]])([0-9]{5,8}|(?!19|20)[0-9]{4})(?![[:alnum:]])', '••••', 'g'),
    '(?<![[:alnum:]])[A-Za-z]{2,4}-[0-9]{3,}(?![[:alnum:]])', '••••', 'g'),
    '(?<![[:alnum:]])[0-9A-Fa-f]{12,}(?![[:alnum:]])', '••••', 'g')
$$;

-- What a message says in an alert, as the chat list shows it (components/chat/chat-list messageSummary).
create function public.chat_preview(m public.messages) returns text language sql immutable as $$
  select left(public.chat_scrub(case m.kind
    when 'text' then m.body
    when 'image' then '📷 ' || coalesce(m.body, 'Photo')
    when 'voice' then '🎤 Voice note'
    when 'doc' then '📄 Document'
    when 'order' then '🛵 Order'
    when 'poll' then '📊 ' || coalesce(m.payload #>> '{poll,question}', 'Poll')
    when 'file' then '📎 ' || coalesce(m.payload #>> '{file,name}', 'File')
    when 'location' then '📍 ' || coalesce(nullif(m.payload #>> '{location,name}', ''), 'Location')
    else coalesce(m.body, '')
  end), 160)
$$;

-- Alerts one batch of a message's members (in id order, after p_after). Returns the last member
-- reached, or null when everyone has been.
create function public.chat_alert_send(p_msg public.messages, p_after uuid, p_limit int) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_chat chats%rowtype;
  v_sender text;
  v_photo text;
  v_preview text;
  v_member record;
  v_last uuid;
  v_count int := 0;
  v_dedupe text;
  v_title text;
  v_body text;
begin
  select * into v_chat from chats where id = p_msg.chat_id;
  select btrim(first_name || ' ' || last_name), avatar_url into v_sender, v_photo from profiles where id = p_msg.sender_id;
  v_preview := chat_preview(p_msg);
  for v_member in
    select m.user_id, m.last_read_at, m.alerted_at, m.request, m.muted, m.viewing_until
      from chat_members m
     where m.chat_id = p_msg.chat_id and m.left_at is null and m.user_id <> p_msg.sender_id
       and (p_after is null or m.user_id > p_after)
     order by m.user_id
     limit p_limit
  loop
    v_last := v_member.user_id;
    v_count := v_count + 1;
    continue when v_member.muted
      or coalesce(v_member.viewing_until > now(), false)
      or p_msg.created_at <= coalesce(v_member.last_read_at, '-infinity'::timestamptz)
      or exists (select 1 from blocks b where b.blocker_id = v_member.user_id and b.blocked_id = p_msg.sender_id)
      or (v_chat.community_id is not null and exists (
            select 1 from community_members cm where cm.community_id = v_chat.community_id and cm.user_id = v_member.user_id and cm.muted));
    v_dedupe := case
      when v_chat.kind = 'dm' and v_member.request then 'chat:request:' || v_chat.id
      when v_chat.kind in ('dm', 'announcement') or v_member.user_id = any (p_msg.mentions)
        or exists (select 1 from messages q where q.id = p_msg.reply_to and q.sender_id = v_member.user_id) then 'chat:msg:' || p_msg.id
      when v_member.alerted_at is null or v_member.alerted_at < coalesce(v_member.last_read_at, '-infinity'::timestamptz) then
        'chat:' || v_chat.id || ':' || (extract(epoch from coalesce(v_member.last_read_at, 'epoch'::timestamptz)) * 1000000)::bigint
    end;
    continue when v_dedupe is null;
    if v_chat.kind = 'dm' then
      v_title := coalesce(nullif(v_sender, ''), 'New message');
      v_body := case when v_member.request then 'Sent you a message request' else v_preview end;
    else
      v_title := coalesce(v_chat.title, 'Group');
      v_body := chat_name(p_msg.sender_id) || ': ' || v_preview;
    end if;
    perform notify_user(v_member.user_id, 'chats', 'social', 'chatbubble-ellipses', v_title, v_body, '/chat/' || v_chat.id, v_dedupe,
                        null, 'normal', null, null, v_photo, p_msg.sender_id);
    update chat_members set alerted_at = now() where chat_id = v_chat.id and user_id = v_member.user_id;
  end loop;
  return case when v_count < p_limit then null else v_last end;
end $$;

create function public.chat_message_alerts() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_members int;
begin
  if new.kind = 'system' then return null; end if;
  select member_count into v_members from chats where id = new.chat_id;
  if coalesce(v_members, 0) - 1 > chat_alert_inline_limit() then
    insert into chat_alert_jobs (message_id) values (new.id) on conflict do nothing;
  else
    perform chat_alert_send(new, null, chat_alert_inline_limit() + 1);
  end if;
  return null;
end $$;

create trigger messages_alerts after insert on public.messages
  for each row execute function public.chat_message_alerts();

-- Fans out alerts for big chats, a batch per message at a time (scheduled every minute). A message
-- deleted or more than a day old by then isn't alerted any more.
create function public.expand_chat_alerts(p_batch int default 1000) returns int
language plpgsql security definer set search_path = public as $$
declare v_job chat_alert_jobs%rowtype; v_msg messages%rowtype; v_last uuid; v_done int := 0;
begin
  for v_job in select * from chat_alert_jobs where status = 'queued' order by created_at limit 5 for update skip locked loop
    select * into v_msg from messages where id = v_job.message_id;
    if not found or v_msg.deleted_at is not null or v_msg.created_at < now() - interval '1 day' then
      update chat_alert_jobs set status = 'done', updated_at = now() where message_id = v_job.message_id;
      continue;
    end if;
    v_last := chat_alert_send(v_msg, v_job.cursor_user, p_batch);
    update chat_alert_jobs
       set cursor_user = coalesce(v_last, cursor_user), status = case when v_last is null then 'done' else 'queued' end, updated_at = now()
     where message_id = v_job.message_id;
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Who may listen live (Realtime Authorization)
-- ════════════════════════════════════════════════════════════════════════════════════════════

create function public.chat_topic_allowed(p_topic text, p_extension text, p_send boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); v_chat uuid;
begin
  if me is null or p_topic is null then return false; end if;
  if p_topic ~ '^chat:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_chat := substr(p_topic, 6)::uuid;
    if not exists (select 1 from chat_members where chat_id = v_chat and user_id = me and left_at is null) then return false; end if;
    if not p_send then return true; end if;
    return coalesce(p_extension, '') in ('broadcast', 'presence')
       and not is_suspended(me)
       and not exists (select 1 from chats c join chat_members o on o.chat_id = c.id and o.user_id <> me
                        where c.id = v_chat and c.kind = 'dm' and chat_blocked_between(me, o.user_id));
  end if;
  return p_topic = 'chat-inbox:' || me::text and not p_send;
end $$;

do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute $p$create policy "chat: members listen" on realtime.messages for select to authenticated
      using (public.chat_topic_allowed((select realtime.topic()), extension, false))$p$;
    execute $p$create policy "chat: members send typing and presence" on realtime.messages for insert to authenticated
      with check (public.chat_topic_allowed((select realtime.topic()), extension, true))$p$;
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Housekeeping (scheduled)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Disappearing messages go for good once they're due (5,000 at a time), and finished alert jobs
-- are cleared after a day. Their files stay in Storage until a Storage sweep (README → Chat).
create function public.chat_housekeeping() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_expired int; v_jobs int;
begin
  with due as (select id from messages where expires_at < now() order by expires_at limit 5000),
  gone as (delete from messages m using due where m.id = due.id returning 1)
  select count(*) into v_expired from gone;
  with gone as (delete from chat_alert_jobs where status = 'done' and updated_at < now() - interval '1 day' returning 1)
  select count(*) into v_jobs from gone;
  return jsonb_build_object('expired_messages', v_expired, 'alert_jobs', v_jobs);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

revoke execute on function public.chat_alert_inline_limit(), public.chat_scrub(text), public.chat_preview(public.messages),
  public.chat_alert_send(public.messages, uuid, int), public.chat_message_alerts(), public.expand_chat_alerts(int),
  public.chat_housekeeping()
  from public, anon, authenticated;
revoke execute on function public.chat_topic_allowed(text, text, boolean) from public, anon;
grant execute on function public.chat_topic_allowed(text, text, boolean) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.expand_chat_alerts(int), public.chat_housekeeping() to service_role;
  end if;
end $$;
