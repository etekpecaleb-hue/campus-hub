-- Campus Hub · calls, part 1 of 2: voice and video calls from chats, and between a student and
-- the runner carrying their order. The app's side is src/lib/calls; the audio and video go over
-- WebRTC through a provider (LiveKit; part 2 and supabase/functions/call-token). Calls are never
-- recorded: nothing here, in the functions or in the app keeps what was said or shown.
--
--   calls               one row per call: voice or video, the chat or order it belongs to, who
--                       started it, when it was answered and ended, and why it ended
--   call_participants   everyone in it: invited, rang (their app got the call), joined, left,
--                       declined
--
-- Who may call (call_refusal / can_call):
--   · the two people in a direct chat, if neither has blocked the other and no message request is
--     waiting;
--   · members of a group of up to 32 (announcement channels never ring; bigger groups post);
--   · the buyer of a delivery and the runner carrying it, from when the runner takes it until 15
--     minutes after it closes. Each sees the other's first name and photo, never a phone number.
-- Never strangers. Starting a call is rate-limited. Phones change calls only through the functions
-- here; the provider's webhook (part 2) records who really joined and left, so durations and
-- missed calls come out right.
--
-- Ringing: a push through notify_user(…, 'calls') (a new alert category, below) and a Broadcast on
-- the callee's private channel `call-inbox:<user id>` for apps that are open. A call nobody answers
-- in 45 seconds is a missed call: it's logged in the chat ("📞 Missed voice call", next to the
-- "📞 Voice call · 2:14" a finished call leaves) and the people it rang get a missed-call alert.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Alerts: a `calls` category for notify_user (ringing, missed calls)
-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Adds 'calls' to whatever categories the inbox and the push queue allow now, rather than
-- rewriting the list (the feed added 'social' the same way), so every migration's categories
-- survive whichever runs first.
do $$
declare
  t text;
  def text;
  cats text[];
begin
  foreach t in array array['notifications', 'notification_outbox'] loop
    select pg_get_constraintdef(c.oid) into def
      from pg_constraint c
     where c.conrelid = format('public.%I', t)::regclass and c.contype = 'c' and c.conname = t || '_category_check';
    if def is null then raise exception 'calls: %.category has no check constraint to extend', t; end if;
    -- The list reads either ARRAY['orders'::text, …] (as first written) or '{orders,…}'::text[]
    -- (as the feed rewrote it): take every word between the first and last quote.
    cats := array(select m[1] from regexp_matches(replace(substring(def from '''(.*)'''), '::text', ''), '([a-z_]+)', 'g') m);
    if cardinality(cats) < 5 then raise exception 'calls: couldn''t read %.category''s list from %', t, def; end if;
    if 'calls' = any (cats) then continue; end if;
    execute format('alter table public.%I drop constraint %I', t, t || '_category_check');
    execute format('alter table public.%I add constraint %I check (category = any (%L::text[]))', t, t || '_category_check', cats || array['calls']);
  end loop;
end $$;

-- The "Calls" switch in alert settings. Off: no call pushes (the app still rings while it's open,
-- and missed calls still reach the inbox).
alter table public.notification_prefs add column calls boolean not null default true;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Tables
-- ════════════════════════════════════════════════════════════════════════════════════════════

create table public.calls (
  id          uuid primary key,                -- chosen by the phone, so a retried start is the same call
  campus_id   text not null references public.campuses (id),
  kind        text not null check (kind in ('voice', 'video')),
  chat_id     uuid references public.chats (id) on delete cascade,
  order_id    uuid references public.orders (id) on delete cascade,
  started_by  uuid not null references public.profiles (id) on delete cascade,
  status      text not null default 'ringing' check (status in ('ringing', 'active', 'ended')),
  started_at  timestamptz not null default now(),
  ring_until  timestamptz not null,            -- nobody answered by then: a missed call
  answered_at timestamptz,
  ended_at    timestamptz,
  end_reason  text check (end_reason in ('completed', 'missed', 'cancelled', 'declined', 'failed')),
  constraint calls_one_place check (num_nonnulls(chat_id, order_id) = 1),
  constraint calls_ended check ((status = 'ended') = (ended_at is not null) and (ended_at is null) = (end_reason is null))
);
create index calls_chat_idx on public.calls (chat_id, started_at desc) where chat_id is not null;
create index calls_order_idx on public.calls (order_id) where order_id is not null;
create index calls_started_by_idx on public.calls (started_by, started_at desc);
create index calls_open_idx on public.calls (status, ring_until) where status <> 'ended';

create table public.call_participants (
  call_id     uuid not null references public.calls (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  -- Which app rings: a runner is called in the runner app, a buyer in the account they ordered
  -- with. Null for chat calls: the shared student/staff app.
  portal      text check (portal in ('student', 'staff', 'runner')),
  invited_at  timestamptz not null default now(),
  rang_at     timestamptz,                     -- their app got the call and rang
  joined_at   timestamptz,                     -- in the call: the caller from the start, others on answering (the provider confirms it)
  left_at     timestamptz,
  declined_at timestamptz,
  primary key (call_id, user_id)
);
create index call_participants_user_idx on public.call_participants (user_id, call_id);

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Limits and rules
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Every limit in one place. The app says "You're calling too often" for slow_down.
create function public.call_limit(p_name text) returns int language sql immutable as $$
  select case p_name
    when 'ring_seconds' then 45            -- unanswered by then: a missed call
    when 'call_size' then 6                -- people in one call: you and five others, as the call screen shows
    when 'group_max' then 32               -- bigger groups (classes, departments) post instead of ringing everyone
    when 'starts_per_10_minutes' then 10
    when 'starts_per_day' then 100
    when 'order_grace_minutes' then 15     -- the buyer and the runner can still call after the order closes
    when 'max_hours' then 4                -- a call left open is ended after this
  end
$$;

-- The buyer and the runner may call each other while the runner has the order, and for a short
-- while after it closes (delivered, refused or cancelled) to sort out anything left over.
create function public.call_order_open(o public.orders) returns boolean
language sql stable security definer set search_path = public as $$
  select o.runner_id is not null and o.fulfillment = 'delivery' and (
    o.status in ('accepted', 'preparing', 'ready', 'on_the_way')
    or exists (select 1 from deliveries d
                where d.order_id = o.id
                  and d.closed_at > now() - make_interval(mins => call_limit('order_grace_minutes'))))
$$;

-- Why p_user may not call in this chat or about this order, or null when they may. Exactly one
-- of p_chat and p_order.
create function public.call_refusal(p_user uuid, p_chat uuid, p_order uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  c chats;
  o orders;
  v_other uuid;
begin
  if p_user is null then return 'sign_in_required'; end if;
  if num_nonnulls(p_chat, p_order) <> 1 then return 'bad_request'; end if;
  if is_suspended(p_user) then return 'suspended'; end if;

  if p_chat is not null then
    select * into c from chats where id = p_chat;
    if not found then return 'not_found'; end if;
    if not exists (select 1 from chat_members m where m.chat_id = c.id and m.user_id = p_user and m.left_at is null) then
      return 'not_a_member';
    end if;
    if c.kind = 'announcement' then return 'announcements_dont_ring'; end if;
    if c.kind = 'dm' then
      select m.user_id into v_other from chat_members m where m.chat_id = c.id and m.user_id <> p_user and m.left_at is null limit 1;
      if v_other is null then return 'not_a_member'; end if;
      if chat_blocked_between(p_user, v_other) then return 'blocked'; end if;
      if exists (select 1 from chat_members m where m.chat_id = c.id and m.request) then return 'request_pending'; end if;
      return null;
    end if;
    if c.member_count > call_limit('group_max') then return 'group_too_big'; end if;
    return null;
  end if;

  select * into o from orders where id = p_order;
  if not found then return 'not_found'; end if;
  if p_user <> o.buyer_id and p_user is distinct from o.runner_id then return 'not_your_order'; end if;
  if not call_order_open(o) then return 'order_closed'; end if;
  if chat_blocked_between(o.buyer_id, o.runner_id) then return 'blocked'; end if;
  return null;
end $$;

-- For the app and the tests: may I call in this chat, or about this order?
create function public.can_call(p_chat uuid default null, p_order uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select call_refusal(auth.uid(), p_chat, p_order) is null
$$;

create function public.is_call_participant(p_call uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from call_participants where call_id = p_call and user_id = auth.uid())
$$;

-- A one-to-one call: a direct chat, or the buyer and their runner.
create function public.call_one_to_one(c public.calls) returns boolean
language sql stable security definer set search_path = public as $$
  select c.order_id is not null or exists (select 1 from chats ch where ch.id = c.chat_id and ch.kind = 'dm')
$$;

-- What the app sees of a call. People show by first name and photo only (and which app rings them).
create function public.call_json(p_call uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'status', c.status, 'chat_id', c.chat_id, 'order_id', c.order_id,
    'started_by', c.started_by, 'started_at', c.started_at, 'ring_until', c.ring_until,
    'answered_at', c.answered_at, 'ended_at', c.ended_at, 'end_reason', c.end_reason,
    'room', 'call-' || c.id,
    'title', case when ch.kind = 'group' then ch.title end,
    'people', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                  'id', p.user_id, 'first_name', nullif(btrim(pr.first_name), ''), 'avatar', pr.avatar_url, 'portal', p.portal,
                  'rang_at', p.rang_at, 'joined_at', p.joined_at, 'left_at', p.left_at, 'declined_at', p.declined_at))
                order by p.invited_at, p.user_id)
                 from call_participants p join profiles pr on pr.id = p.user_id
                where p.call_id = c.id)))
  from calls c
  left join chats ch on ch.id = c.chat_id
  where c.id = p_call
$$;

-- What a finished call leaves in its chat, in the prototype's words.
create function public.call_log_text(p_kind text, p_reason text, p_seconds int) returns text
language sql immutable as $$
  select case
    when p_reason = 'completed' then
      case p_kind when 'video' then '📹 Video call · ' else '📞 Voice call · ' end
        || (greatest(p_seconds, 0) / 60) || ':' || lpad((greatest(p_seconds, 0) % 60)::text, 2, '0')
    when p_reason = 'declined' then case p_kind when 'video' then '📹 Video call — declined' else '📞 Voice call — declined' end
    when p_reason = 'failed' then case p_kind when 'video' then '📹 Video call — couldn’t connect' else '📞 Voice call — couldn’t connect' end
    else case p_kind when 'video' then '📹 Missed video call' else '📞 Missed voice call' end
  end
$$;

-- The call's link in a notification: the chat, the buyer's order, or the runner app.
create function public.call_href(c public.calls, p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when c.chat_id is not null then '/chat/' || c.chat_id
    when exists (select 1 from orders o where o.id = c.order_id and o.runner_id = p_user) then '/runner'
    else '/order/' || (select o.code from orders o where o.id = c.order_id)
  end
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Ending a call
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Ends the call once: stops every phone still ringing, logs it in the chat and tells the people
-- it rang and who never answered that they missed it.
create function public.call_finish(p_call uuid, p_reason text, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare
  c calls;
  ch chats;
  p record;
  v_secs int;
  v_from text;
  v_one boolean;
begin
  update calls set status = 'ended', ended_at = greatest(p_at, started_at), end_reason = p_reason
   where id = p_call and status <> 'ended'
  returning * into c;
  if not found then return; end if;

  update call_participants set left_at = coalesce(left_at, c.ended_at) where call_id = c.id and joined_at is not null;
  -- Rings still waiting to be sent go nowhere now (the missed-call alert takes their place).
  delete from notifications where dedupe_key = 'call:ring:' || c.id;
  v_secs := coalesce(extract(epoch from (c.ended_at - c.answered_at))::int, 0);
  perform chat_broadcast('call:' || c.id, 'ended', jsonb_build_object('call_id', c.id, 'reason', c.end_reason, 'seconds', v_secs));
  for p in select user_id from call_participants where call_id = c.id and user_id <> c.started_by loop
    perform chat_broadcast('call-inbox:' || p.user_id, 'stop', jsonb_build_object('call_id', c.id));
  end loop;

  if c.chat_id is not null then
    perform chat_system(c.chat_id, c.started_by, 'call', call_log_text(c.kind, c.end_reason, v_secs),
      jsonb_build_object('call_id', c.id, 'call_kind', c.kind, 'outcome', c.end_reason, 'seconds', v_secs));
    select * into ch from chats where id = c.chat_id;
  end if;

  -- Missed: everyone it rang who neither answered nor declined.
  if c.end_reason in ('completed', 'missed', 'cancelled') then
    v_from := chat_name(c.started_by);
    v_one := call_one_to_one(c);
    for p in
      select cp.user_id, cp.portal from call_participants cp
       where cp.call_id = c.id and cp.user_id <> c.started_by and cp.joined_at is null and cp.declined_at is null
    loop
      perform notify_user(p.user_id, 'calls', 'social', case c.kind when 'video' then 'videocam-outline' else 'call-outline' end,
        case c.kind when 'video' then 'Missed video call' else 'Missed voice call' end,
        case
          when c.order_id is not null and exists (select 1 from orders o where o.id = c.order_id and o.runner_id = c.started_by)
            then v_from || ' · your runner'
          when c.order_id is not null then v_from || ' · the order you’re delivering'
          when not v_one then v_from || ' in ' || coalesce(ch.title, 'your group')
          else v_from
        end,
        call_href(c, p.user_id), 'call:missed:' || c.id, p.portal, 'normal', p_actor => c.started_by);
    end loop;
  end if;
end $$;

-- Someone leaves (or hangs up). A one-to-one call ends; a group call ends when fewer than two are
-- left and nobody is still being rung. The caller hanging up before anyone answers is a missed
-- call for the people it rang.
create function public.call_leave(p_call uuid, p_user uuid, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare
  c calls;
  v_in int;
  v_pending boolean;
begin
  select * into c from calls where id = p_call for update;
  if not found or c.status = 'ended' then return; end if;

  if p_user <> c.started_by and not exists (select 1 from call_participants where call_id = c.id and user_id = p_user and joined_at is not null) then
    -- Hanging up a call you never answered is declining it.
    perform call_decline(c.id, p_user);
    return;
  end if;

  update call_participants set left_at = coalesce(left_at, p_at) where call_id = c.id and user_id = p_user;
  perform chat_broadcast('call:' || c.id, 'left', jsonb_build_object('user_id', p_user));

  if c.answered_at is null then
    if p_user = c.started_by then perform call_finish(c.id, case when p_at >= c.ring_until then 'missed' else 'cancelled' end, p_at); end if;
    return;
  end if;
  select count(*) into v_in from call_participants where call_id = c.id and joined_at is not null and left_at is null;
  v_pending := now() < c.ring_until and exists (
    select 1 from call_participants where call_id = c.id and joined_at is null and declined_at is null);
  if call_one_to_one(c) or v_in = 0 or (v_in < 2 and not v_pending) then
    perform call_finish(c.id, 'completed', p_at);
  end if;
end $$;

-- A callee says no. A one-to-one call ends there; a group call rings on for the others (and ends
-- once everyone has said no).
create function public.call_decline(p_call uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c calls;
begin
  select * into c from calls where id = p_call for update;
  if not found or c.status = 'ended' then return; end if;
  update call_participants set declined_at = now()
   where call_id = c.id and user_id = p_user and user_id <> c.started_by and joined_at is null and declined_at is null;
  if not found then return; end if;
  delete from notifications where user_id = p_user and dedupe_key = 'call:ring:' || c.id;
  perform chat_broadcast('call:' || c.id, 'declined', jsonb_build_object('user_id', p_user));
  perform chat_broadcast('call-inbox:' || p_user, 'stop', jsonb_build_object('call_id', c.id));
  if call_one_to_one(c) then
    perform call_finish(c.id, 'declined');
  elsif c.answered_at is null and not exists (
      select 1 from call_participants where call_id = c.id and user_id <> c.started_by and declined_at is null) then
    perform call_finish(c.id, 'declined');
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- What the app calls
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Start a call in a chat or about an order. Rings everyone it should (never yourself): the other
-- person in a direct chat, the group's members who haven't blocked you or been blocked by you, or
-- the other side of the order. Starting a call ends any other call you're in (one at a time, as
-- the app shows). Errors: the call_refusal reasons, bad_kind, slow_down, busy (they're in another
-- call), nobody_to_ring.
create function public.start_call(p_id uuid, p_kind text, p_chat uuid default null, p_order uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_why text;
  c calls;
  ch chats;
  o orders;
  v_mine text;
  v_users uuid[];
  v_portals text[];
  v_first text;
  v_photo text;
  v_other record;
  v_old uuid;
  v_title text;
  v_body text;
  v_kind text := case p_kind when 'video' then 'video call' else 'voice call' end;
begin
  if p_id is null then raise exception 'bad_request'; end if;
  if p_kind is null or p_kind not in ('voice', 'video') then raise exception 'bad_kind'; end if;

  -- The same id again (a retry after a dropped connection) is the same call.
  select * into c from calls where id = p_id;
  if found then
    if c.started_by is distinct from me then raise exception 'not_found'; end if;
    return call_json(c.id);
  end if;

  v_why := call_refusal(me, p_chat, p_order);
  if v_why is not null then raise exception '%', v_why; end if;
  if (select count(*) from calls where started_by = me and started_at > now() - interval '10 minutes') >= call_limit('starts_per_10_minutes')
     or (select count(*) from calls where started_by = me and started_at > now() - interval '1 day') >= call_limit('starts_per_day') then
    raise exception 'slow_down';
  end if;

  -- Who to ring, and in which app.
  if p_chat is not null then
    select * into ch from chats where id = p_chat;
    select coalesce(array_agg(m.user_id order by m.joined_at, m.user_id), '{}'), coalesce(array_agg(null::text), '{}')
      into v_users, v_portals
      from chat_members m
     where m.chat_id = p_chat and m.user_id <> me and m.left_at is null and not chat_blocked_between(me, m.user_id);
  else
    select * into o from orders where id = p_order;
    v_mine := case when me = o.runner_id then 'runner' else o.buyer_kind end;
    v_users := array[case when me = o.runner_id then o.buyer_id else o.runner_id end];
    v_portals := array[case when me = o.runner_id then o.buyer_kind else 'runner' end];
  end if;
  if cardinality(v_users) = 0 then raise exception 'nobody_to_ring'; end if;

  -- A one-to-one call to someone who's in another call: they're busy.
  if (p_order is not null or ch.kind = 'dm') and exists (
      select 1 from call_participants p join calls x on x.id = p.call_id and x.status <> 'ended'
       where p.user_id = any (v_users) and p.joined_at is not null and p.left_at is null) then
    raise exception 'busy';
  end if;

  -- One call at a time: starting this one leaves any other you're in or still ringing out.
  for v_old in
    select p.call_id from call_participants p join calls x on x.id = p.call_id
     where p.user_id = me and x.status <> 'ended' and p.left_at is null
       and (p.joined_at is not null or x.started_by = me)
  loop
    perform call_leave(v_old, me);
  end loop;

  insert into calls (id, campus_id, kind, chat_id, order_id, started_by, ring_until)
  select p_id, pr.campus_id, p_kind, p_chat, p_order, me, now() + make_interval(secs => call_limit('ring_seconds'))
    from profiles pr where pr.id = me
  returning * into c;
  -- The caller is in the call from the start (busy for anyone else, counted in its size).
  insert into call_participants (call_id, user_id, portal, joined_at) values (c.id, me, v_mine, now());
  insert into call_participants (call_id, user_id, portal) select c.id, t.u, t.p from unnest(v_users, v_portals) as t(u, p);

  -- Ring: a push (urgent, so it sounds even in quiet hours; it stops mattering when the ringing
  -- does) and the private inbox channel, for apps that are open.
  v_first := chat_name(me);
  select avatar_url into v_photo from profiles where id = me;
  for v_other in select t.u as user_id, t.p as portal from unnest(v_users, v_portals) as t(u, p) loop
    if p_order is not null then
      v_title := v_first;
      v_body := 'Incoming ' || v_kind || case when me = o.runner_id then ' · your runner' else ' · the order you’re delivering' end;
    elsif ch.kind = 'group' then
      v_title := coalesce(nullif(btrim(ch.title), ''), 'Group call');
      v_body := v_first || ' is calling · ' || v_kind;
    else
      v_title := v_first;
      v_body := 'Incoming ' || v_kind;
    end if;
    perform notify_user(v_other.user_id, 'calls', 'social', case p_kind when 'video' then 'videocam' else 'call' end,
      v_title, v_body, call_href(c, v_other.user_id), 'call:ring:' || c.id, v_other.portal, 'urgent',
      p_photo => v_photo, p_actor => me);
    perform chat_broadcast('call-inbox:' || v_other.user_id, 'ring', jsonb_build_object('call', call_json(c.id)));
  end loop;
  return call_json(c.id);
end $$;

-- The callee's app got the call and is ringing: the caller sees "Ringing…" instead of "Calling…".
create function public.call_ringing(p_call uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  update call_participants p set rang_at = coalesce(p.rang_at, now())
    from calls c
   where p.call_id = p_call and p.user_id = me and c.id = p.call_id and c.status <> 'ended' and c.started_by <> me;
  if found then perform chat_broadcast('call:' || p_call, 'ringing', jsonb_build_object('user_id', me)); end if;
end $$;

-- Answer. Your other phones stop ringing; the caller hears it was answered. A group call holds
-- six people (call_full after that). Errors: not_found, call_ended, call_full, and the
-- call_refusal reasons (a block since it started, an order long closed).
create function public.answer_call(p_call uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c calls;
  p call_participants;
  v_why text;
begin
  select * into c from calls where id = p_call for update;
  if not found then raise exception 'not_found'; end if;
  select * into p from call_participants where call_id = c.id and user_id = me;
  if not found or me = c.started_by then raise exception 'not_found'; end if;
  if c.status = 'ended' or p.declined_at is not null then raise exception 'call_ended'; end if;
  if p.joined_at is not null and p.left_at is null then return call_json(c.id); end if;
  v_why := call_refusal(me, c.chat_id, c.order_id);
  if v_why is not null then raise exception '%', v_why; end if;
  if (select count(*) from call_participants where call_id = c.id and joined_at is not null and left_at is null) >= call_limit('call_size') then
    raise exception 'call_full';
  end if;

  update call_participants set joined_at = now(), left_at = null, rang_at = coalesce(rang_at, now())
   where call_id = c.id and user_id = me;
  update calls set status = 'active', answered_at = coalesce(answered_at, now()) where id = c.id;
  delete from notifications where user_id = me and dedupe_key = 'call:ring:' || c.id;
  perform chat_broadcast('call:' || c.id, 'answered', jsonb_build_object('user_id', me));
  perform chat_broadcast('call-inbox:' || me, 'stop', jsonb_build_object('call_id', c.id));
  return call_json(c.id);
end $$;

create function public.decline_call(p_call uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_call_participant(p_call) then raise exception 'not_found'; end if;
  perform call_decline(p_call, auth.uid());
end $$;

-- Hang up: leave the call (and end it, when that's the rule).
create function public.end_call(p_call uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_call_participant(p_call) then raise exception 'not_found'; end if;
  perform call_leave(p_call, auth.uid());
  return call_json(p_call);
end $$;

-- One call, if you're in it.
create function public.call_state(p_call uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when is_call_participant(p_call) then call_json(p_call) end
$$;

-- Calls ringing for you now: what the app shows when it opens (a push tapped, the app restarted).
create function public.my_ringing_calls() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select call_json(c.id)
    from call_participants p
    join calls c on c.id = p.call_id
   where p.user_id = auth.uid() and c.started_by <> auth.uid()
     and c.status <> 'ended' and c.ring_until > now()
     and p.joined_at is null and p.declined_at is null
   order by c.started_at desc
$$;

-- The "Calls" switch in alert settings.
create function public.set_call_alerts(p_on boolean) returns boolean
language sql security invoker set search_path = public as $$
  insert into notification_prefs as np (user_id, calls) values (auth.uid(), coalesce(p_on, true))
  on conflict (user_id) do update set calls = coalesce(p_on, true), updated_at = now()
  returning np.calls
$$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Pushes
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- A ring is pointless once the call stops ringing (answering, declining or the call ending also
-- deletes it); a missed call waits a day. Anyone who turned Calls off gets neither as a push.
create function public.call_push_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_key text;
  v_until timestamptz;
begin
  if new.category is distinct from 'calls' then return new; end if;
  select n.dedupe_key into v_key from notifications n where n.id = new.notification_id;
  if v_key like 'call:ring:%' then
    select c.ring_until into v_until from calls c where c.id::text = substr(v_key, 11);
    new.expires_at := least(new.expires_at, coalesce(v_until, now() + make_interval(secs => call_limit('ring_seconds'))));
  else
    new.expires_at := least(new.expires_at, now() + interval '1 day');
  end if;
  if exists (select 1 from notification_prefs p where p.user_id = new.user_id and not p.calls) then
    new.status := 'skipped';
    new.outcome := 'muted';
  end if;
  return new;
end $$;

create trigger notification_outbox_calls before insert on public.notification_outbox
  for each row execute function public.call_push_rules();

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Row-level security and grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

alter table public.calls enable row level security;
alter table public.call_participants enable row level security;

create policy "calls: participants read" on public.calls for select to authenticated
  using (public.is_call_participant(id));
create policy "call participants: the call's people read" on public.call_participants for select to authenticated
  using (public.is_call_participant(call_id));

revoke all on public.calls, public.call_participants from anon, authenticated;
grant select on public.calls, public.call_participants to authenticated;

-- Internal: only the actions above use them.
revoke execute on function
  public.call_order_open(public.orders), public.call_refusal(uuid, uuid, uuid), public.call_one_to_one(public.calls),
  public.call_json(uuid), public.call_href(public.calls, uuid),
  public.call_finish(uuid, text, timestamptz), public.call_leave(uuid, uuid, timestamptz), public.call_decline(uuid, uuid),
  public.call_push_rules()
  from public, anon, authenticated;
revoke execute on function public.call_limit(text), public.call_log_text(text, text, int) from public, anon;
grant execute on function public.call_limit(text), public.call_log_text(text, text, int) to authenticated;

-- The app's actions (signed in only).
revoke execute on function
  public.can_call(uuid, uuid), public.is_call_participant(uuid), public.start_call(uuid, text, uuid, uuid),
  public.call_ringing(uuid), public.answer_call(uuid), public.decline_call(uuid), public.end_call(uuid),
  public.call_state(uuid), public.my_ringing_calls(), public.set_call_alerts(boolean)
  from public, anon;
grant execute on function
  public.can_call(uuid, uuid), public.is_call_participant(uuid), public.start_call(uuid, text, uuid, uuid),
  public.call_ringing(uuid), public.answer_call(uuid), public.decline_call(uuid), public.end_call(uuid),
  public.call_state(uuid), public.my_ringing_calls(), public.set_call_alerts(boolean)
  to authenticated;
