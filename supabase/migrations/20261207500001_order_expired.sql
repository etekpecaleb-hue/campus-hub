-- Delivery dispatch, part 1: a status for unpaid orders whose stock hold ran out
-- (campuses.order_hold_minutes, set in the next migration).
--
-- It has a migration of its own because Postgres can't use a new enum value in the transaction
-- that adds it (the same reason hq_role is apart from hq_console).
alter type public.order_status add value if not exists 'expired';
