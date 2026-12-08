-- ============================================================================
-- Read-only preflight verification for a freshly initialized Supabase project.
-- Target schema: supabase/baseline/00_baseline.sql (Spider Store baseline).
-- This script only inspects catalogs and data; it never modifies rows, grants,
-- policies, or schema objects.
-- ============================================================================

-- 1. Required baseline tables (14) and views (2) in public.
-- EXPECTED: exists = true and actual_kind matches expected_kind for all 16 rows.
select expected.object_name,
       expected.expected_kind,
       c.relkind as actual_kind,
       (c.oid is not null) as exists
from (values
  ('admin_audit_log', 'r'),
  ('coupon_redemptions', 'r'),
  ('orders', 'r'),
  ('product_reviews', 'r'),
  ('product_variant_availability', 'v'),
  ('product_variants', 'r'),
  ('products', 'r'),
  ('profiles', 'r'),
  ('spider_product_categories', 'v'),
  ('spider_store_bundle_items', 'r'),
  ('spider_store_bundles', 'r'),
  ('spider_store_coupons', 'r'),
  ('spider_store_settings', 'r'),
  ('spider_store_shipping_areas', 'r'),
  ('stock_alert_settings', 'r'),
  ('stock_alerts', 'r')
) as expected(object_name, expected_kind)
left join pg_class c
  on c.oid = to_regclass(format('public.%I', expected.object_name))
order by expected.object_name;

-- 2. Verify orders.public_code column, format check, unique constraint, and trigger.
-- EXPECTED: 1 row with all booleans = true.
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders'
      and column_name = 'public_code' and is_nullable = 'NO'
  ) as public_code_not_null,
  exists (
    select 1 from pg_constraint
    where conrelid = to_regclass('public.orders')
      and conname = 'orders_public_code_format_check' and contype = 'c'
  ) as has_format_check,
  exists (
    select 1 from pg_constraint
    where conrelid = to_regclass('public.orders')
      and conname = 'orders_public_code_key' and contype = 'u'
  ) as has_unique_key,
  exists (
    select 1 from pg_trigger
    where tgrelid = to_regclass('public.orders')
      and tgname = 'orders_set_public_code' and not tgisinternal
  ) as has_before_insert_trigger;

-- 3. Required RPCs and helper functions in public and app_private.
-- EXPECTED: exists = true for every signature listed.
select expected.signature,
       (to_regprocedure(expected.signature) is not null) as exists
from (values
  ('app_private.generate_order_public_code()'),
  ('app_private.set_order_public_code()'),
  ('app_private.get_product_variant_availability()'),
  ('app_private.validate_bundle_item_variant()'),
  ('public.is_admin()'),
  ('public.handle_new_user()'),
  ('public.has_delivered_purchase(bigint)'),
  ('public.update_own_display_name(text)'),
  ('public.admin_set_user_role(uuid,text)'),
  ('public.create_order(jsonb,jsonb,text,text,uuid)'),
  ('public.cancel_own_order(bigint)'),
  ('public.cancel_own_order_by_code(text)'),
  ('public.expire_unpaid_orders()'),
  ('public.spider_admin_dashboard(integer)'),
  ('public._spider_admin_statistics_period(timestamp with time zone,timestamp with time zone)'),
  ('public.spider_admin_statistics(timestamp with time zone,timestamp with time zone)')
) as expected(signature)
order by expected.signature;

-- 4. Verify every baseline primary/unique key.
-- EXPECTED: key_present = true for all rows.
with expected_keys(table_name, key_columns, constraint_type) as (
  values
    ('admin_audit_log', array['id']::text[], 'p'),
    ('coupon_redemptions', array['id']::text[], 'p'),
    ('coupon_redemptions', array['order_id']::text[], 'u'),
    ('orders', array['id']::text[], 'p'),
    ('orders', array['public_code']::text[], 'u'),
    ('product_reviews', array['id']::text[], 'p'),
    ('product_reviews', array['product_id', 'user_id']::text[], 'u'),
    ('product_variants', array['id']::text[], 'p'),
    ('product_variants', array['product_id', 'size', 'color']::text[], 'u'),
    ('products', array['id']::text[], 'p'),
    ('profiles', array['id']::text[], 'p'),
    ('spider_store_bundle_items', array['id']::text[], 'p'),
    ('spider_store_bundles', array['id']::text[], 'p'),
    ('spider_store_coupons', array['code']::text[], 'p'),
    ('spider_store_settings', array['id']::text[], 'p'),
    ('spider_store_shipping_areas', array['code']::text[], 'p'),
    ('stock_alert_settings', array['id']::text[], 'p'),
    ('stock_alerts', array['id']::text[], 'p')
)
select expected.table_name, expected.key_columns, expected.constraint_type,
       exists (
         select 1
         from pg_constraint con
         where con.conrelid = to_regclass(format('public.%I', expected.table_name))
           and con.contype = expected.constraint_type
           and (
             select array_agg(a.attname::text order by k.ordinality)
             from unnest(con.conkey) with ordinality as k(attnum, ordinality)
             join pg_attribute a
               on a.attrelid = con.conrelid and a.attnum = k.attnum
           ) = expected.key_columns
       ) as key_present
from expected_keys expected
order by expected.table_name, expected.constraint_type, expected.key_columns;

-- 5. Data sanity checks (EXPECTED: 0 rows returned by each query).
select id, name, price, old_price, rating, reviews
from public.products
where price <= 0
   or (old_price is not null and old_price <= 0)
   or rating < 0 or rating > 5
   or reviews < 0
order by id;

select id, product_id, size, color, stock, low_stock_threshold
from public.product_variants
where stock < 0
   or (low_stock_threshold is not null and (low_stock_threshold < 0 or low_stock_threshold > 10000))
order by id;

select id, public_code, subtotal, discount_total, shipping_fee, total, status
from public.orders
where total < 0
   or (subtotal is not null and (
        subtotal < 0
        or discount_total < 0 or discount_total > subtotal
        or shipping_fee < 0
        or total <> (subtotal - discount_total) + shipping_fee
      ))
   or status not in ('Processing', 'Shipped', 'Delivered', 'Cancelled')
   or public_code !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$'
   or jsonb_typeof(lines) is distinct from 'array'
order by id;

-- 6. Auth relationship orphan checks (EXPECTED: 0 rows returned).
select p.id as orphan_profile_user_id
from public.profiles p
left join auth.users u on u.id = p.id
where u.id is null;

select o.id as orphan_order_id, o.user_id
from public.orders o
left join auth.users u on u.id = o.user_id
where u.id is null;

-- 7. Foreign-key violation scan across all installed public FKs (EXPECTED: 0 violations in NOTICEs).
do $fk_check$
declare
  fk record;
  v_join text;
  v_nonnull text;
  v_count bigint;
begin
  for fk in
    select conname, conrelid, confrelid, conkey, confkey
    from pg_constraint
    where contype = 'f'
      and connamespace = 'public'::regnamespace
    order by conrelid, conname
  loop
    select string_agg(format('child.%I = parent.%I', child_col.attname, parent_col.attname), ' AND ' order by key_pair.ordinality),
           string_agg(format('child.%I IS NOT NULL', child_col.attname), ' AND ' order by key_pair.ordinality)
    into v_join, v_nonnull
    from unnest(fk.conkey) with ordinality as key_pair(attnum, ordinality)
    join pg_attribute child_col
      on child_col.attrelid = fk.conrelid and child_col.attnum = key_pair.attnum
    join pg_attribute parent_col
      on parent_col.attrelid = fk.confrelid
     and parent_col.attnum = fk.confkey[key_pair.ordinality];

    execute format(
      'select count(*) from %s child where %s and not exists (select 1 from %s parent where %s)',
      fk.conrelid::regclass, v_nonnull, fk.confrelid::regclass, v_join
    ) into v_count;
    raise notice 'Foreign key % on %: % violating row(s)',
      fk.conname, fk.conrelid::regclass, v_count;
  end loop;
end;
$fk_check$;

-- 8. Identity sequence health for all bigint identity tables (EXPECTED: behind_or_collision = false).
do $identity_check$
declare
  target record;
  v_relation regclass;
  v_sequence_name text;
  v_max_id bigint;
  v_last_value bigint;
  v_is_called boolean;
  v_next_value numeric;
begin
  for target in
    select * from (values
      ('admin_audit_log'),
      ('coupon_redemptions'),
      ('orders'),
      ('product_reviews'),
      ('product_variants'),
      ('products'),
      ('spider_store_bundle_items'),
      ('spider_store_bundles'),
      ('stock_alerts')
    ) as ids(table_name)
  loop
    v_relation := to_regclass(format('public.%I', target.table_name));
    if v_relation is null then
      raise notice 'Identity check skipped: public.% is missing', target.table_name;
      continue;
    end if;

    v_sequence_name := pg_get_serial_sequence(format('public.%I', target.table_name), 'id');
    if v_sequence_name is null then
      raise notice 'Identity sequence missing: %.id', v_relation;
      continue;
    end if;

    execute format('select max(id) from %s', v_relation) into v_max_id;
    execute format('select last_value, is_called from %s', v_sequence_name::regclass)
      into v_last_value, v_is_called;
    v_next_value := case when v_is_called then v_last_value + 1 else v_last_value end;

    raise notice 'Identity %.id: max_id=%, last_value=%, is_called=%, next_value=%, behind_or_collision=%',
      v_relation, v_max_id, v_last_value, v_is_called, v_next_value,
      (v_max_id is not null and v_next_value <= v_max_id);
  end loop;
end;
$identity_check$;

-- 9. Role, policy, routine, and RLS inventory.
select table_schema, table_name, grantee, privilege_type, is_grantable
from information_schema.table_privileges
where table_schema in ('public', 'storage')
  and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
order by table_schema, table_name, grantee, privilege_type;

select table_schema, table_name, column_name, grantee, privilege_type, is_grantable
from information_schema.column_privileges
where table_schema = 'public'
  and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
order by table_name, column_name, grantee, privilege_type;

select routine_schema, routine_name, grantee, privilege_type, is_grantable
from information_schema.routine_privileges
where routine_schema in ('public', 'app_private', 'storage')
  and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
order by routine_schema, routine_name, grantee, privilege_type;

select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname in ('public', 'storage')
order by schemaname, tablename, policyname;

select n.nspname as schema_name, c.relname as table_name,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and n.nspname in ('public', 'storage')
order by n.nspname, c.relname;

-- 10. Storage bucket check (EXPECTED: 1 row for 'product-images', public=true, file_size_limit=5242880).
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'product-images';

-- 11. Bootstrap & onboarding readiness check.
-- EXPECTED right after 00_baseline.sql:
--   spider_store_settings row id=1 exists with empty store_name/currency_code and 0 payment_methods
--   until configured in /admin/settings; stock_alert_settings row id=1 has low_stock_threshold=5.
select id,
       store_name,
       currency_code,
       shipping_fee,
       free_shipping_threshold,
       coalesce(cardinality(payment_methods), 0) as configured_payment_methods
from public.spider_store_settings;

select id, low_stock_threshold
from public.stock_alert_settings;

select count(*) filter (where active) as active_shipping_areas,
       count(*) as total_shipping_areas
from public.spider_store_shipping_areas;

select count(*) as current_admin_count
from public.profiles
where role = 'admin';
