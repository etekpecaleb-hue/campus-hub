-- Campus Hub · fix: balances are private.
--
-- available_balance() (20261204000005_security.sql) is security definer, so it read the ledger for
-- any party: any signed-in user could ask for any store's or runner's balance. Now a signed-in user
-- only gets their own runner balance, a store they own or manage, or (the campus team) anything on
-- their campus. The server (service role, where auth.uid() is null) and request_payout(), which
-- already checks who is asking, keep working. Guests can't call it at all.

create or replace function public.available_balance(p_party_type text, p_party_id uuid) returns bigint
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not (
    (p_party_type = 'runner' and p_party_id = auth.uid())
    or (p_party_type = 'vendor' and is_vendor_member(p_party_id, array['owner', 'manager']::vendor_role[]))
    or is_ops()
  ) then
    raise exception 'not_yours';
  end if;
  return (select coalesce(sum(amount_kobo), 0)::bigint from ledger_entries
          where account = p_party_type and party_id = p_party_id);
end $$;

revoke execute on function public.available_balance(text, uuid) from public, anon;
grant execute on function public.available_balance(text, uuid) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.available_balance(text, uuid) to service_role;
  end if;
end $$;
