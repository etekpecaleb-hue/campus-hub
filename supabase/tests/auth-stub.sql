-- Stand-in for Supabase's auth schema, for local tests only (never applied to a real project).
-- auth.uid() reads the same JWT claim setting Supabase does.
create schema if not exists auth;

create table auth.users (
  id                 uuid primary key,
  email              text,
  phone              text,
  email_confirmed_at timestamptz,
  phone_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'
);

create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
