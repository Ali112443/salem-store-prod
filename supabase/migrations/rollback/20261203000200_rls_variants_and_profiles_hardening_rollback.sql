-- Rollback for 20261203000200_rls_variants_and_profiles_hardening.sql
begin;

drop function if exists public.update_own_display_name(text);
alter table public.profiles drop constraint if exists profiles_display_name_length_check;

create or replace view public.product_variant_availability
with (security_invoker = true)
as
  select id, product_id, size, color, active, available
  from public.product_variants
  where active;

grant select (id, product_id, size, color, active, available) on public.product_variants to anon;

drop policy if exists variants_admin_select on public.product_variants;
drop policy if exists variants_admin_insert on public.product_variants;
drop policy if exists variants_admin_update on public.product_variants;
drop policy if exists variants_admin_delete on public.product_variants;

create policy variants_public_read on public.product_variants
  for select to anon, authenticated
  using (active and exists (select 1 from public.products p where p.id = product_variants.product_id and p.active));

create policy variants_admin_manage on public.product_variants
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop function if exists app_private.get_product_variant_availability();

drop policy if exists products_select on public.products;
drop policy if exists products_admin_insert on public.products;
drop policy if exists products_admin_update on public.products;
drop policy if exists products_admin_delete on public.products;

create policy spider_public_reads_products on public.products
  for select to anon, authenticated
  using (active);

create policy spider_admin_writes_products on public.products
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists settings_admin_insert on public.spider_store_settings;
drop policy if exists settings_admin_update on public.spider_store_settings;
drop policy if exists settings_admin_delete on public.spider_store_settings;

create policy settings_admin_manage on public.spider_store_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists shipping_areas_select on public.spider_store_shipping_areas;
drop policy if exists shipping_areas_admin_insert on public.spider_store_shipping_areas;
drop policy if exists shipping_areas_admin_update on public.spider_store_shipping_areas;
drop policy if exists shipping_areas_admin_delete on public.spider_store_shipping_areas;

create policy shipping_areas_public_read on public.spider_store_shipping_areas
  for select to anon, authenticated
  using (active);

create policy shipping_areas_admin_manage on public.spider_store_shipping_areas
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;
