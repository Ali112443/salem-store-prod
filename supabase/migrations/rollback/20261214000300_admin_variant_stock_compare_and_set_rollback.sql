-- Rollback for 20261214000300_admin_variant_stock_compare_and_set.sql
-- Removes the two admin stock RPCs. Switch the app back to direct product_variants updates
-- (ProductService.setVariantStock) BEFORE running this, or admin stock edits will fail.
-- The stock >= 0 CHECK constraint is intentionally left in place (it pre-dates this migration).
begin;

drop function if exists public.admin_adjust_variant_stock(bigint, integer);
drop function if exists public.admin_set_variant_stock(bigint, integer, integer);

commit;
