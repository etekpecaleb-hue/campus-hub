-- Campus Hub · calls, part 2 of 2: the provider's rooms, who may listen live, and housekeeping.
--
-- Each call is one room at the provider (LiveKit), named `call-<call id>`. Phones get into it only
-- with a short-lived token from the call-token edge function, which asks call_token_grant() first:
-- you must be in the call, the caller or someone who answered, still allowed to call (a block or a
-- long-closed order stops it) and the call not full. The provider's webhook (call-webhook) reports
-- who joined and left and when the room closed (call_room_event), so answered and ended times,
-- durations and missed calls are what really happened. Nothing is recorded, ever.
--
-- Listening. Call changes (ringing, answered, declined, joined, left, ended) go out as Broadcast on
-- the private Realtime channel `call:<call id>`, which only the call's people may join. A call
-- ringing for you (and the signal to stop ringing) arrives on `call-inbox:<user id>`, which only
-- you may join. Only the server sends on both. The rules go on realtime.messages (Supabase
-- Realtime Authorization), next to the chat engine's.

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- The provider (service role: the call-token and call-webhook functions)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- May p_user have a token for this call's room? Errors: not_found, call_ended, answer_first,
-- call_full, and the call_refusal reasons.
create function public.call_token_grant(p_user uuid, p_call uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c calls;
  p call_participants;
  v_why text;
begin
  select * into c from calls where id = p_call;
  if not found then raise exception 'not_found'; end if;
  select * into p from call_participants where call_id = c.id and user_id = p_user;
  if not found then raise exception 'not_found'; end if;
  if c.status = 'ended' or p.declined_at is not null then raise exception 'call_ended'; end if;
  -- Callees get in by answering (answer_call), never before: no listening in while it rings.
  if p_user <> c.started_by and p.joined_at is null then raise exception 'answer_first'; end if;
  v_why := call_refusal(p_user, c.chat_id, c.order_id);
  if v_why is not null then raise exception '%', v_why; end if;
  if (select count(*) from call_participants
       where call_id = c.id and user_id <> p_user and joined_at is not null and left_at is null) >= call_limit('call_size') then
    raise exception 'call_full';
  end if;
  return jsonb_build_object(
    'room', 'call-' || c.id,
    'identity', p_user,
    'name', chat_name(p_user),
    'kind', c.kind,
    'max_participants', call_limit('call_size'),
    -- The room closes this long after the last person leaves (or if nobody comes).
    'empty_timeout', call_limit('ring_seconds') + 15
  );
end $$;

-- One event from the provider's webhook: participant_joined, participant_left, room_finished.
-- p_identity is the participant's identity (their profile id); p_at the event's time. Returns what
-- it did (joined, left, finished, ignored, unknown), for the function's log.
create function public.call_room_event(p_room text, p_event text, p_identity text, p_at timestamptz) returns text
language plpgsql security definer set search_path = public as $$
declare
  c calls;
  v_user uuid;
  v_at timestamptz := least(coalesce(p_at, now()), now());
begin
  if p_room is null or p_room !~ '^call-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return 'ignored'; end if;
  select * into c from calls where id = substr(p_room, 6)::uuid for update;
  if not found then return 'unknown'; end if;

  if p_event = 'room_finished' then
    if c.status = 'ended' then return 'ignored'; end if;
    perform call_finish(c.id, case when c.answered_at is null then 'missed' else 'completed' end, v_at);
    return 'finished';
  end if;

  if p_identity is null or p_identity !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return 'ignored'; end if;
  v_user := p_identity::uuid;
  if not exists (select 1 from call_participants where call_id = c.id and user_id = v_user) then return 'unknown'; end if;
  if c.status = 'ended' then return 'ignored'; end if;

  if p_event = 'participant_joined' then
    -- A callee in the room has answered, even if their answer_call never arrived.
    update call_participants set joined_at = coalesce(joined_at, v_at), left_at = null, rang_at = coalesce(rang_at, v_at)
     where call_id = c.id and user_id = v_user and declined_at is null;
    if v_user <> c.started_by and c.answered_at is null then
      update calls set status = 'active', answered_at = v_at where id = c.id;
      delete from notifications where user_id = v_user and dedupe_key = 'call:ring:' || c.id;
    end if;
    perform chat_broadcast('call:' || c.id, 'joined', jsonb_build_object('user_id', v_user));
    return 'joined';
  elsif p_event = 'participant_left' then
    perform call_leave(c.id, v_user, v_at);
    return 'left';
  end if;
  return 'ignored';
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Housekeeping (scheduled: Supabase Cron, every minute; supabase/README.md → Calls)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- Calls the phones and the webhook didn't close: ringing past its time (the caller's app died) is
-- a missed call; a call with nobody left in it for two minutes (a webhook that never came), a
-- group call with one person left and nobody still being rung, or one open longer than four hours
-- has ended.
create function public.call_housekeeping() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_missed int := 0;
  v_ended int := 0;
begin
  for v_id in select id from calls where status = 'ringing' and ring_until < now() - interval '10 seconds' loop
    perform call_finish(v_id, 'missed');
    v_missed := v_missed + 1;
  end loop;
  for v_id in
    select c.id from calls c
     where c.status = 'active' and (
       c.answered_at < now() - make_interval(hours => call_limit('max_hours'))
       or ((select count(*) from call_participants p where p.call_id = c.id and p.joined_at is not null and p.left_at is null) = 0
           and coalesce((select max(p.left_at) from call_participants p where p.call_id = c.id), c.answered_at) < now() - interval '2 minutes')
       or ((select count(*) from call_participants p where p.call_id = c.id and p.joined_at is not null and p.left_at is null) = 1
           and c.ring_until < now() - interval '1 minute'))
  loop
    perform call_finish(v_id, 'completed');
    v_ended := v_ended + 1;
  end loop;
  return jsonb_build_object('missed', v_missed, 'ended', v_ended);
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Live channels (Supabase Realtime Authorization)
-- ════════════════════════════════════════════════════════════════════════════════════════════

-- `call:<call id>`: the call's people listen. `call-inbox:<user id>`: only that person listens.
-- Nobody sends from a phone; the server writes everything (chat_broadcast).
create function public.call_topic_allowed(p_topic text, p_extension text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or p_topic is null or coalesce(p_extension, '') <> 'broadcast' then return false; end if;
  if p_topic ~ '^call:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return exists (select 1 from call_participants where call_id = substr(p_topic, 6)::uuid and user_id = me);
  end if;
  return p_topic = 'call-inbox:' || me::text;
end $$;

do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute $p$create policy "calls: the call's people listen" on realtime.messages for select to authenticated
      using (public.call_topic_allowed((select realtime.topic()), extension))$p$;
  end if;
end $$;

-- ════════════════════════════════════════════════════════════════════════════════════════════
-- Grants
-- ════════════════════════════════════════════════════════════════════════════════════════════

revoke execute on function
  public.call_token_grant(uuid, uuid), public.call_room_event(text, text, text, timestamptz), public.call_housekeeping()
  from public, anon, authenticated;
revoke execute on function public.call_topic_allowed(text, text) from public, anon;
grant execute on function public.call_topic_allowed(text, text) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function
      public.call_token_grant(uuid, uuid), public.call_room_event(text, text, text, timestamptz), public.call_housekeeping()
      to service_role;
  end if;
end $$;
