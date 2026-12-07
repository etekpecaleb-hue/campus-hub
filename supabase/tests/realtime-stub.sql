-- Stand-in for Supabase Realtime's schema, for local tests only (never applied to a real project,
-- where the Realtime service owns this schema). Shared by the chat and dispatch checks: realtime.send()
-- (Broadcast from the database) writes a row the tests can read, and realtime.topic() reads the
-- channel name the way Realtime Authorization sets it, so the rules on realtime.messages decide.
-- Dispatch's live-location tests set the topic with set_config('realtime.topic', 'delivery:<order id>', false).
create schema if not exists realtime;

create table realtime.messages (
  id          bigserial primary key,
  topic       text not null,
  extension   text not null,
  payload     jsonb,
  event       text,
  private     boolean default false,
  inserted_at timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create function realtime.topic() returns text language sql stable as $$
  select nullif(current_setting('realtime.topic', true), '')::text
$$;

create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
language plpgsql as $$
begin
  insert into realtime.messages (payload, event, topic, private, extension) values (payload, event, topic, private, 'broadcast');
exception when others then
  raise warning 'ErrorSendingBroadcastMessage: %', sqlerrm;
end $$;

alter table realtime.messages enable row level security;

grant usage on schema realtime to anon, authenticated, service_role;
grant select, insert on realtime.messages to anon, authenticated, service_role;
grant usage, select on sequence realtime.messages_id_seq to anon, authenticated, service_role;
grant execute on function realtime.topic() to anon, authenticated, service_role;
