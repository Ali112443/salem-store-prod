-- ============================================================================
-- Spider Store — Post-Install Security Verification Suite (READ-ONLY)
-- ============================================================================
-- Safe to run as a whole file or one query/block at a time in the Supabase SQL
-- Editor after applying supabase/baseline/00_baseline.sql and
-- supabase/baseline/01_supplements.sql.
-- Modifies ZERO rows, policies, grants, or schema objects.
-- ============================================================================


-- ============================================================================
-- (a) Row-Level Security (rowsecurity) on every public table
-- ============================================================================
-- EXPECTED:
--   14 rows (admin_audit_log, coupon_redemptions, orders, product_reviews,
--   product_variants, products, profiles, spider_store_bundle_items,
--   spider_store_bundles, spider_store_coupons, spider_store_settings,
--   spider_store_shipping_areas, stock_alert_settings, stock_alerts),
--   EVERY row having rowsecurity = true.
select schemaname,
       tablename,
       rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;


-- ============================================================================
-- (b) anon table-level and column-level grants in public
-- ============================================================================
-- EXPECTED (table-level):
--   ONLY 1 row: SELECT on public.product_variant_availability (view).
--   No table-level grants for anon on any base table (including orders,
--   product_variants, profiles, stock_alerts, stock_alert_settings,
--   spider_store_coupons, spider_store_bundles, spider_store_bundle_items,
--   admin_audit_log, coupon_redemptions, products, product_reviews,
--   spider_store_settings, or spider_store_shipping_areas).
select table_name,
       privilege_type,
       is_grantable
from information_schema.table_privileges
where table_schema = 'public'
  and grantee in ('anon', 'PUBLIC')
order by table_name, privilege_type;

-- EXPECTED (column-level for anon):
--   - product_reviews (7 cols): comment, created_at, display_name, id, product_id, rating, updated_at (NO user_id)
--   - product_variant_availability (7 cols): active, available, color, id, image, product_id, size (NO stock or low_stock_threshold)
--   - products (14 cols): active, badge, category, colors, created_at, description, id, image, name, old_price, price, rating, reviews, sizes (NO updated_at)
--   - spider_product_categories (1 col): category
--   - spider_store_bundle_items (6 cols): bundle_id, id, product_id, quantity, sort_order, variant_id (NO created_at)
--   - spider_store_bundles (8 cols): active, created_at, description, id, image, name, price, sort_order (NO updated_at)
--   - spider_store_settings (22 cols): accent_color, background_color, contact_email, contact_phone, currency_code, facebook_url, free_shipping_threshold, id, instagram_url, instapay_details, logo_url, max_order_total, min_order_total, payment_methods, primary_color, shipping_fee, store_name, text_color, tiktok_url, vodafone_cash_details, whatsapp_number, whatsapp_url (NO max_orders_per_hour_per_user, max_pending_orders_per_user, unpaid_order_expiry_minutes, updated_at)
--   - spider_store_shipping_areas (4 cols): active, code, delivery_fee, name (NO updated_at)
--   - ZERO columns on product_variants, orders, profiles, stock_alerts, stock_alert_settings, spider_store_coupons, coupon_redemptions, admin_audit_log.
select table_name,
       column_name,
       privilege_type
from information_schema.column_privileges
where table_schema = 'public'
  and grantee in ('anon', 'PUBLIC')
order by table_name, column_name;


-- ============================================================================
-- (c) Functions in public and app_private executable by anon / authenticated
-- ============================================================================
-- EXPECTED:
--   - can_public_exec = false for EVERY function in public and app_private.
--   - can_anon_exec = true ONLY for app_private.get_product_variant_availability()
--     (required because public.product_variant_availability has security_invoker=true;
--     app_private is not exposed via PostgREST, and the function omits stock/threshold).
--     can_anon_exec = false for app_private.validate_bundle_item_variant() and ALL
--     functions in public (including public.is_admin()).
--   - can_authenticated_exec = true ONLY for:
--       app_private.get_product_variant_availability()
--       public.admin_set_user_role(uuid, text)
--       public.cancel_own_order(bigint)
--       public.cancel_own_order_by_code(text)
--       public.create_order(jsonb, jsonb, text, text, uuid)
--       public.has_delivered_purchase(bigint)
--       public.is_admin()
--       public.spider_admin_dashboard(integer)
--       public.spider_admin_statistics(timestamp with time zone, timestamp with time zone)
--       public.update_own_display_name(text)
--     can_authenticated_exec = false for all trigger functions (including
--     validate_bundle_item_variant), expire_unpaid_orders(),
--     _spider_admin_statistics_period(), generate_order_public_code(), set_order_public_code().
select n.nspname as schema_name,
       p.oid::regprocedure::text as function_signature,
       p.prosecdef as security_definer,
       has_function_privilege('public', p.oid, 'EXECUTE') as can_public_exec,
       has_function_privilege('anon', p.oid, 'EXECUTE') as can_anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as can_authenticated_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'app_private')
order by n.nspname, p.proname;


-- ============================================================================
-- (d) Live anon role runtime simulation (wrapped in BEGIN / ROLLBACK)
-- ============================================================================
-- EXPECTED:
--   Completes with NOTICE: "[PASS] All anon allow/deny runtime checks succeeded"
--   and rolls back cleanly without modifying any state.
--   Note: anon has column-level SELECT on products, spider_store_bundles,
--   spider_store_bundle_items, spider_store_settings, and spider_store_shipping_areas,
--   so SELECT * on those tables is EXPECTED to fail with SQLSTATE 42501.
begin;

set local role anon;

do $$
begin
  -- 1. Allowed explicit-column reads for anon MUST succeed:
  perform id, name, category, price, old_price, rating, reviews, image, badge,
          description, colors, sizes, active, created_at
  from public.products
  limit 1;

  perform id, product_id, size, color, active, available, image
  from public.product_variant_availability
  limit 1;

  perform category
  from public.spider_product_categories
  limit 1;

  perform id, name, description, image, price, active, sort_order, created_at
  from public.spider_store_bundles
  limit 1;

  perform id, bundle_id, product_id, variant_id, quantity, sort_order
  from public.spider_store_bundle_items
  limit 1;

  perform id, store_name, currency_code, shipping_fee, free_shipping_threshold,
          whatsapp_url, tiktok_url, instagram_url, facebook_url
  from public.spider_store_settings
  where id = 1;

  perform code, name, delivery_fee, active
  from public.spider_store_shipping_areas
  limit 1;

  -- 2. Un-granted columns on partially-public tables MUST fail with 42501:
  begin
    execute 'select updated_at from public.products limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read products.updated_at';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select updated_at from public.spider_store_bundles limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read spider_store_bundles.updated_at';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select created_at from public.spider_store_bundle_items limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read spider_store_bundle_items.created_at';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select unpaid_order_expiry_minutes from public.spider_store_settings limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read spider_store_settings.unpaid_order_expiry_minutes';
  exception when insufficient_privilege then
    null;
  end;

  -- 3. Restricted tables & functions MUST fail with 42501 (permission denied):
  begin
    execute 'select id from public.product_variants limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read public.product_variants';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select image from public.product_variants limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read public.product_variants.image directly';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select id from public.orders limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read public.orders';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select id from public.profiles limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read public.profiles';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select id from public.stock_alerts limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read public.stock_alerts';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select code from public.spider_store_coupons limit 1';
    raise exception 'SECURITY FAILURE: anon was able to read public.spider_store_coupons';
  exception when insufficient_privilege then
    null;
  end;

  begin
    execute 'select public.is_admin()';
    raise exception 'SECURITY FAILURE: anon was able to execute public.is_admin()';
  exception when insufficient_privilege then
    null;
  end;

  raise notice '[PASS] All anon allow/deny runtime checks succeeded';
end $$;

rollback;


-- ============================================================================
-- (e) Public views have security_invoker enabled
-- ============================================================================
-- EXPECTED:
--   2 rows (product_variant_availability, spider_product_categories), both with
--   security_invoker_enabled = true.
select n.nspname as schema_name,
       c.relname as view_name,
       c.reloptions,
       coalesce('security_invoker=true' = any(c.reloptions), false) as security_invoker_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'v'
order by c.relname;


-- ============================================================================
-- (f) Storage buckets and storage.objects RLS policies
-- ============================================================================
-- EXPECTED (storage.buckets):
--   Row for id = 'product-images' with public = true, file_size_limit = 5242880,
--   allowed_mime_types = {image/jpeg,image/png,image/webp,image/avif}.
select id,
       name,
       public,
       file_size_limit,
       allowed_mime_types
from storage.buckets
order by id;

-- EXPECTED (storage.objects policies for product-images):
--   4 policies:
--     - product_images_public_read  (SELECT, {anon,authenticated}, bucket_id = 'product-images')
--     - product_images_admin_upload (INSERT, {authenticated}, bucket_id = 'product-images' AND public.is_admin())
--     - product_images_admin_update (UPDATE, {authenticated}, bucket_id = 'product-images' AND public.is_admin())
--     - product_images_admin_delete (DELETE, {authenticated}, bucket_id = 'product-images' AND public.is_admin())
select policyname,
       permissive,
       roles,
       cmd,
       qual,
       with_check
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
order by policyname;
