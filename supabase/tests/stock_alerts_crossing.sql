-- Staging SQL verification suite for Task 4: Low-stock alert threshold crossings
-- Run in the Staging Supabase SQL Editor AFTER applying 20261201000500_low_stock_alerts.sql.
-- Runs inside a single transaction and ends with ROLLBACK so zero test data persists.

begin;

-- Helper function created inside the rollback block solely to test Case 6 (simulated alert insert failure)
create or replace function pg_temp.fail_stock_alert_insert()
returns trigger language plpgsql as $$
begin
  raise exception 'Simulated stock_alerts failure';
end;
$$;

do $$
declare
  v_user_id uuid := gen_random_uuid();
  v_email text := 'stock-alert-crossing@example.test';
  v_cfg public.spider_store_settings%rowtype;
  v_area_code text;
  v_area_fee numeric(12,2);
  v_delivery_fee numeric(12,2);
  v_free_threshold numeric(12,2);
  v_payment_method text;
  v_margin numeric(12,2);
  v_price numeric(12,2);
  v_order_total_check numeric(12,2);
  v_product_id bigint;
  v_variant_id bigint;
  v_shipping jsonb;
  v_items_1 jsonb;
  v_items_3 jsonb;
  v_order public.orders%rowtype;
  v_alert_count integer;
  v_last_alert public.stock_alerts%rowtype;
  v_stock_now integer;
begin
  -- 1. Read live store settings & active shipping area dynamically (never hard-code fixture price)
  select * into v_cfg from public.spider_store_settings where id = 1;
  if not found then
    raise exception 'spider_store_settings row id=1 missing';
  end if;

  -- Ensure store caps inside this transaction allow placing 8 sequential test orders for 1 user
  update public.spider_store_settings
  set store_name = coalesce(nullif(trim(store_name), ''), 'Staging Test Store'),
      currency_code = case when currency_code ~ '^[A-Z]{3}$' then currency_code else 'EGP' end,
      shipping_fee = coalesce(shipping_fee, 50),
      free_shipping_threshold = coalesce(free_shipping_threshold, 5000),
      payment_methods = case when coalesce(array_length(payment_methods, 1), 0) = 0 then array['cash_on_delivery']::text[] else payment_methods end,
      max_pending_orders_per_user = greatest(max_pending_orders_per_user, 25),
      max_orders_per_hour_per_user = greatest(max_orders_per_hour_per_user, 25)
  where id = 1
  returning * into v_cfg;

  select a.code, a.delivery_fee into v_area_code, v_area_fee
  from public.spider_store_shipping_areas a
  where a.active
  limit 1;

  if v_area_code is null then
    v_area_code := 'cairo_test';
    v_area_fee := v_cfg.shipping_fee;
    insert into public.spider_store_shipping_areas (code, name, delivery_fee, active)
    values (v_area_code, 'Cairo Test', v_area_fee, true);
  end if;

  v_delivery_fee := coalesce(v_area_fee, v_cfg.shipping_fee, 0);
  v_free_threshold := coalesce(v_cfg.free_shipping_threshold, 999999999);
  v_payment_method := case
    when 'cash_on_delivery' = any(v_cfg.payment_methods) then 'cash_on_delivery'
    else v_cfg.payment_methods[1]
  end;

  if v_payment_method = 'instapay' and trim(v_cfg.instapay_details) = '' then
    update public.spider_store_settings set instapay_details = 'test@instapay' where id = 1;
  elsif v_payment_method = 'vodafone_cash' and trim(v_cfg.vodafone_cash_details) = '' then
    update public.spider_store_settings set vodafone_cash_details = '01000000000' where id = 1;
  end if;

  -- Compute dynamic fixture price from min_order_total, max_order_total, free_shipping_threshold & delivery_fee
  v_margin := greatest(50, ceil(v_cfg.min_order_total * 0.20));
  v_price := greatest(500, ceil(v_cfg.min_order_total + v_delivery_fee + v_margin));

  v_order_total_check := v_price + case when v_price >= v_free_threshold then 0 else v_delivery_fee end;
  if v_order_total_check > v_cfg.max_order_total then
    v_price := case
      when v_cfg.max_order_total >= v_free_threshold then floor(v_cfg.max_order_total)
      else floor(v_cfg.max_order_total - v_delivery_fee)
    end;
  end if;

  if v_price <= 0 then
    raise exception 'Could not derive valid fixture price from min_order_total=% and max_order_total=%',
      v_cfg.min_order_total, v_cfg.max_order_total;
  end if;

  raise notice 'Using dynamic fixture price=% (min=%, max=%, delivery_fee=%)',
    v_price, v_cfg.min_order_total, v_cfg.max_order_total, v_delivery_fee;

  -- 2. Create rollback-scoped confirmed auth user so create_order(auth.uid()) works cleanly
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    v_user_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    v_email, 'not_used', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"name":"Alert Tester"}'::jsonb, now(), now()
  );

  -- 3. Create non-[LOADTEST] fixture product & variant with threshold = 2, initial stock = 3
  insert into public.stock_alert_settings (id, low_stock_threshold)
  values (1, 5)
  on conflict (id) do update set low_stock_threshold = 5;

  insert into public.products (name, category, price, description, colors, sizes, active)
  values ('Alert Crossing Verification Tee', 'Apparel', v_price, 'Rollback-scoped SQL test item', array['Black'], array['M'], true)
  returning id into v_product_id;

  update public.product_variants
  set stock = 3, low_stock_threshold = 2
  where product_id = v_product_id and size = 'M' and color = 'Black'
  returning id into v_variant_id;

  -- Clear any pre-existing alerts for this brand-new variant (should already be 0)
  delete from public.stock_alerts where variant_id = v_variant_id;

  v_shipping := jsonb_build_object(
    'firstName', 'Alert',
    'lastName', 'Tester',
    'email', v_email,
    'phone', '+201000000099',
    'address', '10 Verification St',
    'city', 'Cairo',
    'governorate', v_area_code,
    'notes', 'stock_alerts_crossing.sql'
  );
  v_items_1 := jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1, 'size', 'M', 'color', 'Black'));
  v_items_3 := jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 3, 'size', 'M', 'color', 'Black'));

  -- Simulate authenticated JWT claims for create_order / cancel_own_order
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_id::text, 'role', 'authenticated', 'email', v_email)::text,
    true
  );

  -- ==========================================================================
  -- CASE 1: 3 -> 2 crosses threshold (2) -> fires 'low'
  -- ==========================================================================
  execute 'set local role authenticated';
  v_order := public.create_order(v_items_1, v_shipping, v_payment_method, null, gen_random_uuid());
  execute 'reset role';

  select count(*) into v_alert_count from public.stock_alerts where variant_id = v_variant_id;
  select * into v_last_alert from public.stock_alerts where variant_id = v_variant_id order by id desc limit 1;
  if v_alert_count <> 1 or v_last_alert.kind <> 'low' or v_last_alert.stock_after <> 2 or v_last_alert.threshold <> 2 then
    raise exception 'CASE 1 FAILED: expected 1 low alert at stock_after=2, got count=%, kind=%, stock_after=%',
      v_alert_count, v_last_alert.kind, v_last_alert.stock_after;
  end if;
  raise notice '[PASS] Case 1: 3 -> 2 fired kind=low (stock_after=2, threshold=2)';

  -- ==========================================================================
  -- CASE 2: 2 -> 1 stays below threshold -> does NOT fire
  -- ==========================================================================
  execute 'set local role authenticated';
  v_order := public.create_order(v_items_1, v_shipping, v_payment_method, null, gen_random_uuid());
  execute 'reset role';

  select count(*) into v_alert_count from public.stock_alerts where variant_id = v_variant_id;
  if v_alert_count <> 1 then
    raise exception 'CASE 2 FAILED: expected alert count to remain 1 on 2->1, got %', v_alert_count;
  end if;
  raise notice '[PASS] Case 2: 2 -> 1 did not fire duplicate low alert';

  -- ==========================================================================
  -- CASE 3: 1 -> 0 hits zero -> fires 'out'
  -- ==========================================================================
  execute 'set local role authenticated';
  v_order := public.create_order(v_items_1, v_shipping, v_payment_method, null, gen_random_uuid());
  execute 'reset role';

  select count(*) into v_alert_count from public.stock_alerts where variant_id = v_variant_id;
  select * into v_last_alert from public.stock_alerts where variant_id = v_variant_id order by id desc limit 1;
  if v_alert_count <> 2 or v_last_alert.kind <> 'out' or v_last_alert.stock_after <> 0 then
    raise exception 'CASE 3 FAILED: expected 2nd alert kind=out at stock_after=0, got count=%, kind=%, stock_after=%',
      v_alert_count, v_last_alert.kind, v_last_alert.stock_after;
  end if;
  raise notice '[PASS] Case 3: 1 -> 0 fired kind=out (stock_after=0)';

  -- ==========================================================================
  -- CASE 4: Restock 0 -> 5 does NOT fire; subsequent 5 -> 2 fires 'low' again
  -- ==========================================================================
  update public.product_variants set stock = 5 where id = v_variant_id;
  select count(*) into v_alert_count from public.stock_alerts where variant_id = v_variant_id;
  if v_alert_count <> 2 then
    raise exception 'CASE 4a FAILED: restock 0->5 should not fire alert, got count=%', v_alert_count;
  end if;

  if (v_price * 3 + case when v_price * 3 >= v_free_threshold then 0 else v_delivery_fee end) <= v_cfg.max_order_total then
    execute 'set local role authenticated';
    v_order := public.create_order(v_items_3, v_shipping, v_payment_method, null, gen_random_uuid());
    execute 'reset role';
  else
    -- If store max_order_total is below 3x price, step 5->4->3->2 via three single-item orders
    execute 'set local role authenticated';
    perform public.create_order(v_items_1, v_shipping, v_payment_method, null, gen_random_uuid());
    perform public.create_order(v_items_1, v_shipping, v_payment_method, null, gen_random_uuid());
    v_order := public.create_order(v_items_1, v_shipping, v_payment_method, null, gen_random_uuid());
    execute 'reset role';
  end if;

  select count(*) into v_alert_count from public.stock_alerts where variant_id = v_variant_id;
  select * into v_last_alert from public.stock_alerts where variant_id = v_variant_id order by id desc limit 1;
  if v_alert_count <> 3 or v_last_alert.kind <> 'low' or v_last_alert.stock_after <> 2 then
    raise exception 'CASE 4b FAILED: expected 3rd alert kind=low after restock 0->5->2, got count=%, kind=%, stock_after=%',
      v_alert_count, v_last_alert.kind, v_last_alert.stock_after;
  end if;
  raise notice '[PASS] Case 4: Restock 0 -> 5 quiet, then 5 -> 2 fired kind=low again';

  -- ==========================================================================
  -- CASE 5: Cancellation restock does NOT fire
  -- ==========================================================================
  execute 'set local role authenticated';
  perform public.cancel_own_order(v_order.id);
  execute 'reset role';

  select stock into v_stock_now from public.product_variants where id = v_variant_id;
  select count(*) into v_alert_count from public.stock_alerts where variant_id = v_variant_id;
  if v_stock_now <= 2 or v_alert_count <> 3 then
    raise exception 'CASE 5 FAILED: expected stock restored (>2, got %) and alert count unchanged (3, got %)',
      v_stock_now, v_alert_count;
  end if;
  raise notice '[PASS] Case 5: Order cancellation restored stock to % without firing an alert', v_stock_now;

  -- ==========================================================================
  -- CASE 6: Failing stock_alerts INSERT never breaks create_order
  -- ==========================================================================
  update public.product_variants set stock = 3 where id = v_variant_id;

  create trigger z_simulate_stock_alert_failure
    before insert on public.stock_alerts
    for each row execute function pg_temp.fail_stock_alert_insert();

  execute 'set local role authenticated';
  v_order := public.create_order(v_items_1, v_shipping, v_payment_method, null, gen_random_uuid());
  execute 'reset role';

  select stock into v_stock_now from public.product_variants where id = v_variant_id;
  select count(*) into v_alert_count from public.stock_alerts where variant_id = v_variant_id;
  if v_order.id is null or v_stock_now <> 2 or v_alert_count <> 3 then
    raise exception 'CASE 6 FAILED: expected create_order to succeed (order_id=%) with stock=2 (got %) and alerts=3 (got %)',
      v_order.id, v_stock_now, v_alert_count;
  end if;
  raise notice '[PASS] Case 6: Failing stock_alerts insert caught safely; create_order succeeded (order_id=%, stock=%)',
    v_order.id, v_stock_now;
end;
$$;

rollback;
