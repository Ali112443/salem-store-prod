-- ============================================================================
-- Spider Store — Phase 1 Supplements Data Model & RLS Verification Suite
-- ============================================================================
-- Run AFTER 00_baseline.sql and 01_supplements.sql.
-- Wrapped in BEGIN ... ROLLBACK so zero test fixtures persist.
-- ============================================================================

begin;

do $$
declare
  v_admin_id uuid := gen_random_uuid();
  v_customer_id uuid := gen_random_uuid();
  v_cfg public.spider_store_settings%rowtype;
  v_area_code text;
  v_payment_method text;
  v_price numeric(12,2);
  v_product_id bigint;
  v_other_product_id bigint;
  v_var_30_id bigint;
  v_var_60_id bigint;
  v_other_var_id bigint;
  v_active_bundle_id bigint;
  v_inactive_bundle_id bigint;
  v_order public.orders%rowtype;
  v_cnt integer;
  v_img text;
  v_avail boolean;
  v_rows integer;
begin
  -- 1. Prepare transaction-local store settings & shipping area for create_order
  update public.spider_store_settings
  set store_name = coalesce(nullif(trim(store_name), ''), 'Supplements Test Store'),
      currency_code = case when currency_code ~ '^[A-Z]{3}$' then currency_code else 'EGP' end,
      shipping_fee = coalesce(shipping_fee, 50),
      free_shipping_threshold = coalesce(free_shipping_threshold, 3000),
      payment_methods = case when coalesce(array_length(payment_methods, 1), 0) = 0 then array['cash_on_delivery']::text[] else payment_methods end,
      whatsapp_url = 'https://wa.me/201000000000',
      tiktok_url = 'https://www.tiktok.com/@supplements.test',
      instagram_url = 'https://www.instagram.com/supplements.test',
      facebook_url = 'https://www.facebook.com/supplements.test',
      max_pending_orders_per_user = greatest(max_pending_orders_per_user, 10),
      max_orders_per_hour_per_user = greatest(max_orders_per_hour_per_user, 10)
  where id = 1
  returning * into v_cfg;

  select a.code into v_area_code
  from public.spider_store_shipping_areas a
  where a.active
  limit 1;

  if v_area_code is null then
    v_area_code := 'cairo_supp_test';
    insert into public.spider_store_shipping_areas (code, name, delivery_fee, active)
    values (v_area_code, 'Cairo Supplements Test', 50, true);
  end if;

  v_payment_method := case
    when 'cash_on_delivery' = any(v_cfg.payment_methods) then 'cash_on_delivery'
    else v_cfg.payment_methods[1]
  end;
  if v_payment_method = 'instapay' and trim(v_cfg.instapay_details) = '' then
    update public.spider_store_settings set instapay_details = 'test@instapay' where id = 1;
  elsif v_payment_method = 'vodafone_cash' and trim(v_cfg.vodafone_cash_details) = '' then
    update public.spider_store_settings set vodafone_cash_details = '01000000000' where id = 1;
  end if;

  v_price := greatest(600, ceil(v_cfg.min_order_total + 100));
  if v_price + 50 > v_cfg.max_order_total then
    v_price := floor(v_cfg.max_order_total - 50);
  end if;

  -- Create rollback-scoped admin & customer auth users
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'supp-admin@example.test', 'not_used', now(), '{"provider":"email"}'::jsonb, '{"name":"Supp Admin"}'::jsonb, now(), now()),
    (v_customer_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'supp-buyer@example.test', 'not_used', now(), '{"provider":"email"}'::jsonb, '{"name":"Supp Buyer"}'::jsonb, now(), now());

  update public.profiles set role = 'admin' where id = v_admin_id;

  -- ==========================================================================
  -- CASE 1: Scoop variants + neutral 'Standard' color default + CHECKs + create_order
  -- ==========================================================================
  -- Omit colors so default ARRAY['Standard'] applies; pass scoop counts in sizes
  insert into public.products (name, category, price, old_price, description, sizes, active)
  values ('Iso Gold Whey', 'protein', v_price, v_price + 200, 'Pure whey isolate', array['30', '60'], true)
  returning id into v_product_id;

  insert into public.products (name, category, price, description, sizes, active)
  values ('Micronized Creatine', 'creatine', v_price, 'Pure monohydrate', array['60'], true)
  returning id into v_other_product_id;

  select id into v_var_30_id from public.product_variants where product_id = v_product_id and size = '30' and color = 'Standard';
  select id into v_var_60_id from public.product_variants where product_id = v_product_id and size = '60' and color = 'Standard';
  select id into v_other_var_id from public.product_variants where product_id = v_other_product_id and size = '60' and color = 'Standard';

  if v_var_30_id is null or v_var_60_id is null or v_other_var_id is null then
    raise exception 'CASE 1 FAILED: expected sync_product_variants to create Standard scoop variants';
  end if;

  update public.product_variants
  set stock = 8, image = 'https://cdn.example.test/products/whey-30-scoops.webp'
  where id = v_var_30_id;

  update public.product_variants
  set stock = 0, image = 'product-images/whey-60-scoops.webp'
  where id = v_var_60_id;

  -- Invalid variant image formats (http://, javascript:, empty string) MUST fail check constraint
  begin
    update public.product_variants set image = 'http://insecure.example.test/x.png' where id = v_var_30_id;
    raise exception 'CASE 1 FAILED: http:// variant image should have been rejected';
  exception when check_violation then null;
  end;

  begin
    update public.product_variants set image = 'javascript:alert(1)' where id = v_var_30_id;
    raise exception 'CASE 1 FAILED: javascript: variant image should have been rejected';
  exception when check_violation then null;
  end;

  begin
    update public.product_variants set image = '   ' where id = v_var_30_id;
    raise exception 'CASE 1 FAILED: blank variant image should have been rejected';
  exception when check_violation then null;
  end;

  -- Invalid offer (old_price <= price) MUST fail products_old_price_gt_price_check
  begin
    insert into public.products (name, category, price, old_price, sizes, active)
    values ('Bad Offer', 'carb', 500, 500, array['30'], true);
    raise exception 'CASE 1 FAILED: old_price <= price should have been rejected';
  exception when check_violation then null;
  end;

  -- Invalid non-HTTPS social URL MUST fail check constraint
  begin
    update public.spider_store_settings set instagram_url = 'http://instagram.com/bad' where id = 1;
    raise exception 'CASE 1 FAILED: http:// instagram_url should have been rejected';
  exception when check_violation then null;
  end;

  -- Verify create_order contract works untouched with scoop size + 'Standard' color
  perform set_config('request.jwt.claim.sub', v_customer_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_customer_id::text, 'role', 'authenticated')::text, true);

  execute 'set local role authenticated';
  v_order := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1, 'size', '30', 'color', 'Standard')),
    jsonb_build_object(
      'firstName', 'Supp', 'lastName', 'Buyer', 'email', 'supp-buyer@example.test',
      'phone', '+201000000088', 'address', '12 Gym St', 'city', 'Cairo',
      'governorate', v_area_code, 'notes', ''
    ),
    v_payment_method,
    null,
    gen_random_uuid()
  );
  execute 'reset role';

  if v_order.id is null or (select stock from public.product_variants where id = v_var_30_id) <> 7 then
    raise exception 'CASE 1 FAILED: create_order did not deduct stock for 30-scoop Standard variant';
  end if;
  raise notice '[PASS] Case 1: Scoop variants, Standard color default, image/offer/social CHECKs, and create_order verified';

  -- ==========================================================================
  -- CASE 2: Admin creates active & inactive bundles + variant mismatch protection + audit log
  -- ==========================================================================
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  execute 'set local role authenticated';

  insert into public.spider_store_bundles (name, description, image, price, active, sort_order)
  values ('Lean Mass Stack', 'Whey 30 scoops + Creatine 60 scoops', 'https://cdn.example.test/bundles/lean-stack.webp', v_price * 1.75, true, 1)
  returning id into v_active_bundle_id;

  insert into public.spider_store_bundles (name, description, image, price, active, sort_order)
  values ('Hidden Draft Stack', 'Not yet public', null, v_price * 1.5, false, 2)
  returning id into v_inactive_bundle_id;

  insert into public.spider_store_bundle_items (bundle_id, product_id, variant_id, quantity, sort_order)
  values
    (v_active_bundle_id, v_product_id, v_var_30_id, 1, 1),
    (v_active_bundle_id, v_other_product_id, null, 1, 2),
    (v_inactive_bundle_id, v_product_id, v_var_30_id, 1, 1);

  -- Cross-product variant_id MUST fail validate_bundle_item_variant trigger
  begin
    insert into public.spider_store_bundle_items (bundle_id, product_id, variant_id, quantity, sort_order)
    values (v_active_bundle_id, v_product_id, v_other_var_id, 1, 3);
    raise exception 'CASE 2 FAILED: mismatched product_id/variant_id should have been rejected';
  exception when check_violation then null;
  end;

  execute 'reset role';

  select count(*) into v_cnt
  from public.admin_audit_log
  where table_name in ('spider_store_bundles', 'spider_store_bundle_items')
    and actor_id = v_admin_id;
  if v_cnt < 5 then
    raise exception 'CASE 2 FAILED: expected >= 5 audit log rows for bundles & bundle items, got %', v_cnt;
  end if;
  raise notice '[PASS] Case 2: Admin bundle creation, variant-product integrity trigger, and audit log verified';

  -- ==========================================================================
  -- CASE 3: anon visibility & strict column/row isolation
  -- ==========================================================================
  execute 'set local role anon';

  -- 3a. Variant image visible through product_variant_availability
  select image, available into v_img, v_avail
  from public.product_variant_availability
  where id = v_var_30_id;
  if v_img <> 'https://cdn.example.test/products/whey-30-scoops.webp' or v_avail is not true then
    raise exception 'CASE 3a FAILED: anon could not read 30-scoop variant image/availability';
  end if;

  select image, available into v_img, v_avail
  from public.product_variant_availability
  where id = v_var_60_id;
  if v_img <> 'product-images/whey-60-scoops.webp' or v_avail is not false then
    raise exception 'CASE 3a FAILED: anon could not read 60-scoop out-of-stock variant image/availability';
  end if;

  -- 3b. Direct product_variants access (stock, low_stock_threshold, image) DENIED to anon
  begin
    execute 'select stock from public.product_variants limit 1';
    raise exception 'CASE 3b FAILED: anon read product_variants.stock';
  exception when insufficient_privilege then null;
  end;

  begin
    execute 'select low_stock_threshold from public.product_variants limit 1';
    raise exception 'CASE 3b FAILED: anon read product_variants.low_stock_threshold';
  exception when insufficient_privilege then null;
  end;

  begin
    execute 'select image from public.product_variants limit 1';
    raise exception 'CASE 3b FAILED: anon read product_variants.image directly';
  exception when insufficient_privilege then null;
  end;

  -- 3c. Social links readable by anon; updates DENIED
  perform whatsapp_url, tiktok_url, instagram_url, facebook_url
  from public.spider_store_settings
  where id = 1;

  begin
    execute $q$update public.spider_store_settings set whatsapp_url = 'https://wa.me/1' where id = 1$q$;
    raise exception 'CASE 3c FAILED: anon updated spider_store_settings';
  exception when insufficient_privilege then null;
  end;

  -- 3d. Bundles: anon sees ONLY active bundle & its items, cannot read updated_at, cannot write
  select count(*) into v_cnt
  from public.spider_store_bundles
  where id in (v_active_bundle_id, v_inactive_bundle_id);
  if v_cnt <> 1 then
    raise exception 'CASE 3d FAILED: expected anon to see 1 active bundle, got %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.spider_store_bundle_items
  where bundle_id in (v_active_bundle_id, v_inactive_bundle_id);
  if v_cnt <> 2 then
    raise exception 'CASE 3d FAILED: expected anon to see 2 items of active bundle only, got %', v_cnt;
  end if;

  begin
    execute 'select updated_at from public.spider_store_bundles limit 1';
    raise exception 'CASE 3d FAILED: anon read spider_store_bundles.updated_at';
  exception when insufficient_privilege then null;
  end;

  begin
    execute 'select created_at from public.spider_store_bundle_items limit 1';
    raise exception 'CASE 3d FAILED: anon read spider_store_bundle_items.created_at';
  exception when insufficient_privilege then null;
  end;

  begin
    execute $q$insert into public.spider_store_bundles (name, price) values ('Hack', 10)$q$;
    raise exception 'CASE 3d FAILED: anon inserted bundle';
  exception when insufficient_privilege then null;
  end;

  -- 3e. Server-side pagination (exact count + range) and offers filter work for anon
  select count(*) into v_cnt
  from public.products
  where active = true;
  if v_cnt < 2 then
    raise exception 'CASE 3e FAILED: anon exact count on active products returned %', v_cnt;
  end if;

  select count(*) into v_cnt
  from public.products
  where active = true and old_price is not null and old_price > price and id = v_product_id;
  if v_cnt <> 1 then
    raise exception 'CASE 3e FAILED: anon offer filter returned %', v_cnt;
  end if;

  execute 'reset role';
  raise notice '[PASS] Case 3: anon variant image view, stock hiding, inactive bundle hiding, social links, and pagination count verified';

  -- ==========================================================================
  -- CASE 4: Non-admin authenticated customer cannot see inactive bundles or mutate bundles/settings
  -- ==========================================================================
  perform set_config('request.jwt.claim.sub', v_customer_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_customer_id::text, 'role', 'authenticated')::text, true);

  execute 'set local role authenticated';

  select count(*) into v_cnt
  from public.spider_store_bundles
  where id in (v_active_bundle_id, v_inactive_bundle_id);
  if v_cnt <> 1 then
    raise exception 'CASE 4 FAILED: non-admin customer saw inactive bundle (count=%)', v_cnt;
  end if;

  update public.spider_store_bundles set price = 1 where id = v_active_bundle_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'CASE 4 FAILED: non-admin customer updated bundle';
  end if;

  begin
    insert into public.spider_store_bundles (name, price) values ('Customer Bundle', 100);
    raise exception 'CASE 4 FAILED: non-admin customer inserted bundle';
  exception when insufficient_privilege then null;
  end;

  update public.spider_store_settings set tiktok_url = 'https://www.tiktok.com/@hacked' where id = 1;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'CASE 4 FAILED: non-admin customer updated spider_store_settings';
  end if;

  execute 'reset role';
  raise notice '[PASS] Case 4: Non-admin authenticated customer RLS isolation verified';
end $$;

rollback;
