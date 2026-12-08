-- Optional Performance Advisor Cleanup (4 multiple_permissive_policies WARNs)
-- Run manually in Supabase SQL Editor (MCP auto-cancels DROP POLICY in autonomous mode).
-- Splits overlapping FOR ALL admin policies into INSERT/UPDATE/DELETE so each role/action has 1 policy.

begin;

-- 1. product_variants
drop policy if exists variants_public_read on public.product_variants;
drop policy if exists variants_admin_manage on public.product_variants;

create policy variants_admin_select on public.product_variants
  for select to authenticated using (public.is_admin());
create policy variants_admin_insert on public.product_variants
  for insert to authenticated with check (public.is_admin());
create policy variants_admin_update on public.product_variants
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy variants_admin_delete on public.product_variants
  for delete to authenticated using (public.is_admin());

-- 2. products
drop policy if exists spider_public_reads_products on public.products;
drop policy if exists spider_admin_writes_products on public.products;

create policy products_select on public.products
  for select to anon, authenticated using (active or public.is_admin());
create policy products_admin_insert on public.products
  for insert to authenticated with check (public.is_admin());
create policy products_admin_update on public.products
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy products_admin_delete on public.products
  for delete to authenticated using (public.is_admin());

-- 3. spider_store_settings
drop policy if exists settings_admin_manage on public.spider_store_settings;

create policy settings_admin_insert on public.spider_store_settings
  for insert to authenticated with check (public.is_admin());
create policy settings_admin_update on public.spider_store_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy settings_admin_delete on public.spider_store_settings
  for delete to authenticated using (public.is_admin());

-- 4. spider_store_shipping_areas
drop policy if exists shipping_areas_public_read on public.spider_store_shipping_areas;
drop policy if exists shipping_areas_admin_manage on public.spider_store_shipping_areas;

create policy shipping_areas_select on public.spider_store_shipping_areas
  for select to anon, authenticated using (active or public.is_admin());
create policy shipping_areas_admin_insert on public.spider_store_shipping_areas
  for insert to authenticated with check (public.is_admin());
create policy shipping_areas_admin_update on public.spider_store_shipping_areas
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy shipping_areas_admin_delete on public.spider_store_shipping_areas
  for delete to authenticated using (public.is_admin());

commit;
