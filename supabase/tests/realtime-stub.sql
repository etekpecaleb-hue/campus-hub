-- Stand-in for Supabase Realtime's schema, for local tests only (never applied to a real project,
-- where Realtime owns it). Just enough for the dispatch migration's live-location policies:
-- Realtime Authorization checks a phone joining a private channel against row-level security on
-- realtime.messages, where realtime.topic() is the channel being joined. Tests set the topic with
-- set_config('realtime.topic', 'delivery:<order id>', false).
create schema if not exists realtime;

create table realtime.messages (
  id          uuid primary key default gen_random_uuid(),
  topic       text not null,
  extension   text not null,
  event       text,
  payload     jsonb,
  private     boolean not null default true,
  inserted_at timestamptz not null default now()
);

create function realtime.topic() returns text language sql stable as $$
  select nullif(current_setting('realtime.topic', true), '')
$$;

alter table realtime.messages enable row level security;

grant usage on schema realtime to anon, authenticated, service_role;
grant select, insert on realtime.messages to anon, authenticated, service_role;
grant execute on function realtime.topic() to anon, authenticated, service_role;
