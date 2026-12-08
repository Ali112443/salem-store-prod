-- Phase 2: API Surface, Views, and Column-Level Grant Hardening
-- Target: STAGING (apply via Supabase SQL Editor after Phase 1 migrations)
begin;

-- ============================================================================
-- 1. Views: enable security_invoker = true & revoke stray table-level grants
-- ============================================================================
-- Allow anon and authenticated to read active variants of active products
-- (column-level grants below ensure anon cannot read stock).
drop policy if exists variants_public_read on public.product_variants;
create policy variants_public_read on public.product_variants
  for select to anon, authenticated
  using (
    active
    and exists (
      select 1 from public.products p
      where p.id = product_id and p.active
    )
  );

grant select(id, product_id, size, color, active, available)
  on public.product_variants to anon;

alter view public.product_variant_availability set (security_invoker = true);
alter view public.spider_product_categories set (security_invoker = true);

revoke all on public.product_variant_availability from public, anon, authenticated;
revoke all on public.spider_product_categories from public, anon, authenticated;

grant select on public.product_variant_availability to anon, authenticated;
grant select(category) on public.spider_product_categories to anon, authenticated;

-- ============================================================================
-- 2. Product Reviews: hide user_id from public SELECT & restrict INSERT columns
-- ============================================================================
revoke select, insert on public.product_reviews from public, anon, authenticated;

grant select(id, product_id, display_name, rating, comment, created_at, updated_at)
  on public.product_reviews to anon, authenticated;

-- attach_review_author() trigger sets user_id := auth.uid() and display_name
grant insert(product_id, rating, comment)
  on public.product_reviews to authenticated;

commit;
