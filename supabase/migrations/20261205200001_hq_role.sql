-- CaChi HQ · the company's own role, above every campus.
--
-- On its own file because Postgres won't use a new enum value in the same transaction that adds it;
-- 20261205200002_hq_console.sql builds the HQ tables and rules on top of it.

alter type public.app_role add value if not exists 'hq';
