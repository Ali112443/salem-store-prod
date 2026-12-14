-- Rollback for 20261214000400_order_returns_restock.sql
--
-- Removes the RPC, so no further returns can be recorded. The "Return / restock" button then shows
-- "Returns migration not applied yet" and changes nothing.
--
-- Stock already added back by returns is NOT reversed (those goods were physically returned).
-- The public.order_returns table is KEPT by default because it is the history of what was restocked
-- and why. Drop it only if it is empty or you have exported it:
--   select count(*) from public.order_returns;
--   drop table if exists public.order_returns;
begin;

drop function if exists public.admin_return_restock_order(bigint, text);

commit;
