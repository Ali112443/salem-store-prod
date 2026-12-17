-- ============================================================================
-- Bundle orders — verification for 20261217000100_supplement_bundles_in_orders.sql
-- ============================================================================
-- Run the WHOLE file in the Supabase SQL Editor after applying the migration.
-- Everything happens inside one transaction that ends in ROLLBACK: no order, product, stock,
-- coupon or setting change survives. Test products are named "[LOADTEST] …", which the
-- stock-alert trigger ignores.
--
-- It acts as the first confirmed admin user (needed for the return/restock step) and
-- temporarily (inside the rolled-back transaction) relaxes order rate limits and min/max totals.
--
-- EXPECTED: a list of "PASS …" notices ending with "ALL BUNDLE ORDER TESTS PASSED", then ROLLBACK.
-- Any failure stops with "FAIL …" and still rolls everything back.
-- ============================================================================

begin;

do $test$
declare
  v_user uuid;
  v_area text;
  v_ship jsonb;
  pa bigint; pb bigint;           -- test products
  va bigint; vb bigint;           -- their variants
  bt bigint;                      -- test bundle: 1x A + 2x B, price 120, old price 150
  o_prod public.orders; o_bundle public.orders; o_mixed public.orders; o_ret public.orders; o_cpn public.orders;
  v_err text;
  v_line jsonb;
  v_old_order bigint;

  -- helpers
  stock_a int; stock_b int;
begin
  -- ---------- setup ----------
  select p.id into v_user
  from public.profiles p join auth.users u on u.id = p.id
  where p.role = 'admin' and u.email_confirmed_at is not null
  order by p.id limit 1;
  if v_user is null then raise exception 'SETUP: needs one confirmed admin user'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  select a.code into v_area from public.spider_store_shipping_areas a where a.active order by a.code limit 1;
  if v_area is null then raise exception 'SETUP: needs one active shipping area'; end if;

  update public.spider_store_settings
  set max_pending_orders_per_user = 100, max_orders_per_hour_per_user = 100,
      min_order_total = 0, max_order_total = 100000000,
      payment_methods = case when 'cash_on_delivery' = any(payment_methods) then payment_methods
                             else array_append(payment_methods, 'cash_on_delivery') end
  where id = 1;

  v_ship := jsonb_build_object(
    'firstName', 'Bundle', 'lastName', 'Test', 'email', 'bundle-test@example.com', 'phone', '01000000000',
    'address', '1 Test Street', 'city', 'Test', 'governorate', v_area, 'notes', ''
  );

  insert into public.products (name, category, price, colors, sizes, active, description)
  values ('[LOADTEST] Bundle test A', 'test', 100, '{Standard}', '{30}', true, '') returning id into pa;
  insert into public.products (name, category, price, colors, sizes, active, description)
  values ('[LOADTEST] Bundle test B', 'test', 50, '{Standard}', '{60}', true, '') returning id into pb;
  -- products_sync_variants creates the variants; make sure they exist and set stock.
  insert into public.product_variants (product_id, size, color, stock, active)
  values (pa, '30', 'Standard', 0, true), (pb, '60', 'Standard', 0, true)
  on conflict (product_id, size, color) do nothing;
  select id into va from public.product_variants where product_id = pa and size = '30' and color = 'Standard';
  select id into vb from public.product_variants where product_id = pb and size = '60' and color = 'Standard';
  update public.product_variants set stock = 20, active = true where id = va;
  update public.product_variants set stock = 10, active = true where id = vb;

  insert into public.spider_store_bundles (name, description, price, old_price, active, sort_order)
  values ('[LOADTEST] Bundle test stack', 'Free gift: shaker', 120, 150, true, 99999) returning id into bt;
  insert into public.spider_store_bundle_items (bundle_id, product_id, variant_id, quantity, sort_order)
  values (bt, pa, va, 1, 1), (bt, pb, vb, 2, 2);

  -- ---------- 1. product-only order (unchanged behaviour) ----------
  o_prod := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', pa, 'quantity', 2, 'size', '30', 'color', 'Standard')),
    v_ship, 'cash_on_delivery', null, gen_random_uuid());
  select stock into stock_a from public.product_variants where id = va;
  if stock_a <> 18 then raise exception 'FAIL 1: A stock % (expected 18)', stock_a; end if;
  if o_prod.subtotal <> 200 then raise exception 'FAIL 1: subtotal % (expected 200)', o_prod.subtotal; end if;
  v_line := o_prod.lines->0;
  if v_line ? 'kind' or (v_line->>'variant_id')::bigint <> va or (v_line->>'line_total')::numeric <> 200 then
    raise exception 'FAIL 1: product line shape changed: %', v_line;
  end if;
  raise notice 'PASS 1  product-only order: stock A 20 -> 18, subtotal 200, line format unchanged';

  -- ---------- 2. bundle-only order ----------
  o_bundle := public.create_order(
    jsonb_build_array(jsonb_build_object('bundle_id', bt, 'quantity', 2)),
    v_ship, 'cash_on_delivery', null, gen_random_uuid());
  select stock into stock_a from public.product_variants where id = va;
  select stock into stock_b from public.product_variants where id = vb;
  if stock_a <> 16 or stock_b <> 6 then raise exception 'FAIL 2: stock A % B % (expected 16 / 6)', stock_a, stock_b; end if;
  if o_bundle.subtotal <> 240 then raise exception 'FAIL 2: subtotal % (expected 240 = 2 x bundle price)', o_bundle.subtotal; end if;
  v_line := o_bundle.lines->0;
  if v_line->>'kind' <> 'bundle' or (v_line->>'bundle_id')::bigint <> bt or (v_line->>'quantity')::int <> 2
     or (v_line->>'unit_price')::numeric <> 120 or (v_line->>'line_total')::numeric <> 240
     or jsonb_array_length(v_line->'items') <> 2 or (v_line #>> '{bundle,old_price}')::numeric <> 150
     or v_line ? 'product_id' or v_line ? 'variant_id' then
    raise exception 'FAIL 2: bundle line shape: %', v_line;
  end if;
  raise notice 'PASS 2  bundle-only order: priced 2 x 120 = 240; A -2, B -4 (2 x item qty 2)';

  -- ---------- 3. mixed order ----------
  o_mixed := public.create_order(
    jsonb_build_array(
      jsonb_build_object('product_id', pa, 'quantity', 1, 'size', '30', 'color', 'Standard'),
      jsonb_build_object('bundle_id', bt, 'quantity', 1)),
    v_ship, 'cash_on_delivery', null, gen_random_uuid());
  select stock into stock_a from public.product_variants where id = va;
  select stock into stock_b from public.product_variants where id = vb;
  if stock_a <> 14 or stock_b <> 4 then raise exception 'FAIL 3: stock A % B % (expected 14 / 4)', stock_a, stock_b; end if;
  if o_mixed.subtotal <> 220 or jsonb_array_length(o_mixed.lines) <> 2 then
    raise exception 'FAIL 3: subtotal % lines % (expected 220 / 2)', o_mixed.subtotal, jsonb_array_length(o_mixed.lines);
  end if;
  raise notice 'PASS 3  mixed order: 100 + 120 = 220; A -2 (1 product + 1 in bundle), B -2';

  -- ---------- 4. out-of-stock bundle: nothing is deducted ----------
  update public.product_variants set stock = 1 where id = vb;   -- bundle needs 2 of B
  begin
    perform public.create_order(
      jsonb_build_array(
        jsonb_build_object('product_id', pa, 'quantity', 1, 'size', '30', 'color', 'Standard'),
        jsonb_build_object('bundle_id', bt, 'quantity', 1)),
      v_ship, 'cash_on_delivery', null, gen_random_uuid());
    raise exception 'FAIL 4: order with an out-of-stock bundle item was accepted';
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err <> 'OUT_OF_STOCK:' || vb then raise exception 'FAIL 4: error "%" (expected OUT_OF_STOCK:%)', v_err, vb; end if;
  select stock into stock_a from public.product_variants where id = va;
  if stock_a <> 14 then raise exception 'FAIL 4: A stock % changed (expected 14)', stock_a; end if;
  update public.product_variants set stock = 4 where id = vb;
  raise notice 'PASS 4  out-of-stock bundle rejected with OUT_OF_STOCK:% and no stock deducted', vb;

  -- ---------- 5. unavailable bundle ----------
  update public.spider_store_bundles set active = false where id = bt;
  v_err := null;
  begin
    perform public.create_order(jsonb_build_array(jsonb_build_object('bundle_id', bt, 'quantity', 1)),
      v_ship, 'cash_on_delivery', null, gen_random_uuid());
  exception when others then v_err := sqlerrm;
  end;
  if v_err is distinct from 'BUNDLE_UNAVAILABLE:' || bt then raise exception 'FAIL 5: error "%"', v_err; end if;
  update public.spider_store_bundles set active = true where id = bt;
  raise notice 'PASS 5  inactive bundle rejected with BUNDLE_UNAVAILABLE:%', bt;

  -- ---------- 6. cancel a bundle order restores the included variants ----------
  update public.orders set status = 'Cancelled' where id = o_bundle.id;
  select stock into stock_a from public.product_variants where id = va;
  select stock into stock_b from public.product_variants where id = vb;
  if stock_a <> 16 or stock_b <> 8 then raise exception 'FAIL 6: stock A % B % (expected 16 / 8)', stock_a, stock_b; end if;
  raise notice 'PASS 6  cancel bundle order: A +2, B +4 restored';

  -- ---------- 7. cancel a mixed order ----------
  update public.orders set status = 'Cancelled' where id = o_mixed.id;
  select stock into stock_a from public.product_variants where id = va;
  select stock into stock_b from public.product_variants where id = vb;
  if stock_a <> 18 or stock_b <> 10 then raise exception 'FAIL 7: stock A % B % (expected 18 / 10)', stock_a, stock_b; end if;
  raise notice 'PASS 7  cancel mixed order: A +2, B +2 restored';

  -- ---------- 8. cancel a product-only order (unchanged behaviour) ----------
  update public.orders set status = 'Cancelled' where id = o_prod.id;
  select stock into stock_a from public.product_variants where id = va;
  if stock_a <> 20 then raise exception 'FAIL 8: A stock % (expected 20)', stock_a; end if;
  raise notice 'PASS 8  cancel product-only order: A back to 20';

  -- ---------- 9. old-format lines (no "kind", with and without variant_id) still restock ----------
  insert into public.orders (user_id, total, status, shipping, lines, stock_deducted, payment_method, payment_status,
                             subtotal, discount_total, shipping_fee, currency_code)
  values (v_user, 150, 'Processing', v_ship,
    jsonb_build_array(
      jsonb_build_object('product_id', pa, 'variant_id', va, 'quantity', 1, 'size', '30', 'color', 'Standard', 'unit_price', 100),
      jsonb_build_object('product', jsonb_build_object('id', pa), 'quantity', 1, 'size', '30', 'color', 'Standard', 'unit_price', 50)),
    true, 'cash_on_delivery', 'pending', 150, 0, 0, 'EGP')
  returning id into v_old_order;
  update public.orders set status = 'Cancelled' where id = v_old_order;
  select stock into stock_a from public.product_variants where id = va;
  select stock into stock_b from public.product_variants where id = vb;
  if stock_a <> 22 or stock_b <> 10 then raise exception 'FAIL 9: stock A % B % (expected 22 / 10)', stock_a, stock_b; end if;
  update public.product_variants set stock = 20 where id = va;
  raise notice 'PASS 9  old-format order lines still restock on cancel';

  -- ---------- 10. admin return / restock of a shipped bundle order ----------
  o_ret := public.create_order(jsonb_build_array(jsonb_build_object('bundle_id', bt, 'quantity', 1)),
    v_ship, 'cash_on_delivery', null, gen_random_uuid());
  update public.orders set status = 'Shipped' where id = o_ret.id;
  perform public.admin_return_restock_order(o_ret.id, 'bundle test return');
  select stock into stock_a from public.product_variants where id = va;
  select stock into stock_b from public.product_variants where id = vb;
  if stock_a <> 20 or stock_b <> 10 then raise exception 'FAIL 10: stock A % B % (expected 20 / 10)', stock_a, stock_b; end if;
  raise notice 'PASS 10 return/restock of a shipped bundle order restores A +1, B +2';

  -- ---------- 11. coupon applies to bundles ----------
  insert into public.spider_store_coupons (code, percent, active, min_subtotal, max_uses, max_uses_per_user, used_count)
  values ('LOADTESTBUNDLE10', 10, true, 100, null, 1000, 0);
  o_cpn := public.create_order(jsonb_build_array(jsonb_build_object('bundle_id', bt, 'quantity', 1)),
    v_ship, 'cash_on_delivery', 'LOADTESTBUNDLE10', gen_random_uuid());
  if o_cpn.subtotal <> 120 or o_cpn.discount_total <> 12 then
    raise exception 'FAIL 11: subtotal % discount % (expected 120 / 12)', o_cpn.subtotal, o_cpn.discount_total;
  end if;
  raise notice 'PASS 11 10%% coupon on a bundle order: discount 12 of 120';

  -- ---------- 12. order history guards and counts see products sold inside bundles ----------
  if public.product_order_count(pb) < 1 then raise exception 'FAIL 12: product_order_count(B) = 0'; end if;
  v_err := null;
  begin
    delete from public.products where id = pb;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is distinct from 'Product is part of order history' then raise exception 'FAIL 12: delete product B: "%"', v_err; end if;
  v_err := null;
  begin
    delete from public.product_variants where id = vb;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is distinct from 'Variant is part of order history' then raise exception 'FAIL 12: delete variant B: "%"', v_err; end if;
  raise notice 'PASS 12 product B (only sold inside bundles) is protected from delete and counted';

  -- ---------- 13. malformed requests ----------
  v_err := null;
  begin
    perform public.create_order(jsonb_build_array(jsonb_build_object('bundle_id', bt, 'quantity', 1, 'price', 1)),
      v_ship, 'cash_on_delivery', null, gen_random_uuid());
  exception when others then v_err := sqlerrm;
  end;
  if v_err is distinct from 'Invalid cart line' then raise exception 'FAIL 13: extra key on bundle line: "%"', v_err; end if;
  v_err := null;
  begin
    perform public.create_order(jsonb_build_array(jsonb_build_object('bundle_id', bt, 'quantity', 21)),
      v_ship, 'cash_on_delivery', null, gen_random_uuid());
  exception when others then v_err := sqlerrm;
  end;
  if v_err is distinct from 'Invalid cart line' then raise exception 'FAIL 13: bundle quantity 21: "%"', v_err; end if;
  raise notice 'PASS 13 bundle lines with extra keys (e.g. a client price) or quantity > 20 are rejected';

  raise notice 'ALL BUNDLE ORDER TESTS PASSED';
end;
$test$;

rollback;
