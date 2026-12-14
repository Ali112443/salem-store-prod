-- Manual product ordering for the storefront.
--
-- Adds public.products.sort_priority (integer, NOT NULL, default 0).
-- The storefront lists products by sort_priority DESC, then newest first, so a
-- higher number is shown first. Every existing and new product starts at 0.
--
-- Only ADDs a column. No column is dropped, renamed or rewritten, and no row
-- data changes: a constant default is stored as table metadata (PostgreSQL 11+),
-- so the table is not rewritten.
--
-- public.products uses COLUMN-LEVEL grants (see baseline), so the new column is
-- also granted to the same roles as the existing columns:
--   * SELECT to anon, authenticated: the storefront reads and orders by it.
--   * INSERT/UPDATE to authenticated: the admin form writes it. The existing
--     RLS policies still allow writes for admins only.
--
-- Apply BEFORE deploying the frontend that selects sort_priority.
-- Rollback: rollback/20261215000100_products_sort_priority_rollback.sql
begin;

alter table public.products
  add column if not exists sort_priority integer not null default 0;

comment on column public.products.sort_priority is
  'Manual display order: higher is shown first in the storefront. Ties fall back to newest first. Default 0.';

grant select (sort_priority) on table public.products to anon, authenticated;
grant insert (sort_priority), update (sort_priority) on table public.products to authenticated;

commit;
