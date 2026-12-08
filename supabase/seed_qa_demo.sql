-- ============================================================================
-- Spider Store — Lightweight QA Seed File (QA / Staging Only — NOT Production)
-- Seeds default store settings, 3 shipping areas, 3 sample products + stock,
-- and 1 QA coupon (QA10OFF). Safe to re-run (idempotent).
-- Contains ZERO staging user data or real contact numbers.
-- ============================================================================

begin;

-- 1. Neutral QA Store Settings
insert into public.spider_store_settings (
  id, store_name, logo_url, primary_color, accent_color, background_color, text_color,
  contact_email, contact_phone, whatsapp_number, instapay_details, vodafone_cash_details,
  payment_methods, currency_code, shipping_fee, free_shipping_threshold,
  min_order_total, max_order_total, max_pending_orders_per_user,
  max_orders_per_hour_per_user, unpaid_order_expiry_minutes
) values (
  1, 'QA Demo Store', '', '#0F4C5C', '#6FBDC4', '', '',
  'qa@example.test', '200000000000', '200000000000',
  'qa@instapay (QA only)', '01000000000 (QA only)',
  array['cash_on_delivery', 'instapay', 'vodafone_cash']::text[],
  'EGP', 60.00, 1200.00, 200.00, 100000.00, 5, 10, 1440
)
on conflict (id) do update set
  store_name = excluded.store_name,
  contact_email = excluded.contact_email,
  payment_methods = excluded.payment_methods,
  currency_code = excluded.currency_code,
  shipping_fee = excluded.shipping_fee,
  free_shipping_threshold = excluded.free_shipping_threshold,
  updated_at = now();

insert into public.stock_alert_settings (id, low_stock_threshold)
values (1, 5)
on conflict (id) do nothing;

-- 2. QA Shipping Areas
insert into public.spider_store_shipping_areas (code, name, delivery_fee, active)
values
  ('cairo', 'Cairo', 55.00, true),
  ('giza', 'Giza', 60.00, true),
  ('alexandria', 'Alexandria', 75.00, true)
on conflict (code) do update set
  name = excluded.name,
  delivery_fee = excluded.delivery_fee,
  active = excluded.active;

-- 3. QA Sample Products (only inserted if not already present by name)
do $$
declare
  v_pid bigint;
begin
  if not exists (select 1 from public.products where name = 'QA Essential Cotton Tee') then
    insert into public.products (name, category, price, old_price, image, badge, description, colors, sizes, active)
    values (
      'QA Essential Cotton Tee', 'Tops', 450.00, 550.00, '/images/product-placeholder.svg', 'New',
      'Heavyweight combed cotton crewneck tee for QA verification.',
      array['Black', 'White'], array['M', 'L'], true
    ) returning id into v_pid;
    update public.product_variants set stock = 20 where product_id = v_pid;
  end if;

  if not exists (select 1 from public.products where name = 'QA Relaxed Fleece Hoodie') then
    insert into public.products (name, category, price, old_price, image, badge, description, colors, sizes, active)
    values (
      'QA Relaxed Fleece Hoodie', 'Outerwear', 950.00, null, '/images/product-placeholder.svg', 'Bestseller',
      'Brushed fleece hoodie for checkout and discount testing.',
      array['Charcoal', 'Navy'], array['M', 'L', 'XL'], true
    ) returning id into v_pid;
    update public.product_variants set stock = 15 where product_id = v_pid;
  end if;

  if not exists (select 1 from public.products where name = 'QA Performance Cap') then
    insert into public.products (name, category, price, old_price, image, badge, description, colors, sizes, active)
    values (
      'QA Performance Cap', 'Accessories', 320.00, null, '/images/product-placeholder.svg', null,
      'Lightweight structured cap for low-stock and single-variant testing.',
      array['Black'], array['One Size'], true
    ) returning id into v_pid;
    update public.product_variants set stock = 3 where product_id = v_pid;
  end if;
end $$;

-- 4. QA Sample Coupon (10% off, min subtotal 400, 1 use per user, max 50 uses)
insert into public.spider_store_coupons (
  code, percent, active, starts_at, expires_at, min_subtotal, max_uses, max_uses_per_user, used_count
) values (
  'QA10OFF', 10, true, now() - interval '1 day', now() + interval '90 days', 400.00, 50, 1, 0
)
on conflict (code) do update set
  percent = excluded.percent,
  active = excluded.active,
  expires_at = excluded.expires_at,
  min_subtotal = excluded.min_subtotal,
  max_uses = excluded.max_uses,
  max_uses_per_user = excluded.max_uses_per_user;

commit;
