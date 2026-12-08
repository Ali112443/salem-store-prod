-- Proposed migration from DB integrity audit (ITEM 7)
-- Adds missing standalone indexes on public.orders(created_at desc) and public.orders(status)
-- for admin order listing and dashboard aggregations.
-- Target: STAGING (review before applying).

begin;

create index if not exists orders_created_at_idx
  on public.orders (created_at desc);

create index if not exists orders_status_idx
  on public.orders (status);

commit;
