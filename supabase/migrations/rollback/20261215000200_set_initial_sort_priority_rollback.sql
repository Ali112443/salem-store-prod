-- Rollback for 20261215000200_set_initial_sort_priority.sql
-- Puts the 15 products back to sort_priority 0, but only rows still at 100, so
-- priorities changed later in Admin are kept.
begin;

update public.products
set sort_priority = 0
where id = any(array[30, 31, 56, 59, 60, 65, 89, 114, 128, 129, 139, 150, 163, 165, 166]::bigint[])
  and sort_priority = 100;

commit;
