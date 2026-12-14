-- Rollback for 20261215000100_products_sort_priority.sql
--
-- Deploy a frontend that no longer selects sort_priority FIRST: the current
-- storefront and admin read this column, and would fail without it.
--
-- Dropping the column loses the priorities that were set. Export them first:
--   select id, name, sort_priority from public.products where sort_priority <> 0 order by id;
begin;

revoke select (sort_priority) on table public.products from anon, authenticated;
revoke insert (sort_priority), update (sort_priority) on table public.products from authenticated;
alter table public.products drop column if exists sort_priority;

commit;
