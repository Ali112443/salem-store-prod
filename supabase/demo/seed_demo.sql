-- ============================================================================
-- Spider Store — Idempotent Demo Seed Script (WRITE ONLY — Run manually in SQL Editor)
-- Target: spider-staging (cleaned before demo; see docs/demo-deploy.md)
-- Safe to re-run multiple times without duplicating products, areas, or coupons.
-- ============================================================================
-- PRODUCT IMAGES NOTE:
-- By default, seeded products use '/images/product-placeholder.svg' (the app's
-- built-in SVG placeholder) unless an https:// Supabase Storage image URL is
-- already set on that product row. To display real apparel photography:
--   Option A (Easiest): Sign in as Admin at /admin, edit each product, and upload
--            photos directly to the public 'product-images' Storage bucket.
--   Option B: Upload images to Storage bucket 'product-images' and replace the
--            placeholder paths below with:
--            'https://<YOUR_PROJECT_REF>.supabase.co/storage/v1/object/public/product-images/<file>.webp'
-- ============================================================================

begin;

-- 1. Store Settings (neutral demo contact/payment details, realistic EGP bounds)
insert into public.spider_store_settings (
  id,
  store_name,
  logo_url,
  primary_color,
  accent_color,
  background_color,
  text_color,
  contact_email,
  contact_phone,
  whatsapp_number,
  instapay_details,
  vodafone_cash_details,
  payment_methods,
  currency_code,
  shipping_fee,
  free_shipping_threshold,
  min_order_total,
  max_order_total,
  max_pending_orders_per_user,
  max_orders_per_hour_per_user,
  unpaid_order_expiry_minutes
)
values (
  1,
  'Spider Store',
  '',
  '#0F4C5C',
  '#6FBDC4',
  '',
  '',
  'demo@spiderstore.example',
  '20XXXXXXXXXXX',
  '20XXXXXXXXXXX',
  'demo@instapay (Demo store — do not transfer)',
  '0100 000 0000 (Demo store — do not transfer)',
  array['cash_on_delivery', 'instapay', 'vodafone_cash']::text[],
  'EGP',
  60.00,
  1200.00,
  350.00,
  100000.00,
  10,
  20,
  1440
)
on conflict (id) do update set
  store_name = excluded.store_name,
  primary_color = excluded.primary_color,
  accent_color = excluded.accent_color,
  background_color = excluded.background_color,
  text_color = excluded.text_color,
  contact_email = excluded.contact_email,
  contact_phone = excluded.contact_phone,
  whatsapp_number = excluded.whatsapp_number,
  instapay_details = excluded.instapay_details,
  vodafone_cash_details = excluded.vodafone_cash_details,
  payment_methods = excluded.payment_methods,
  currency_code = excluded.currency_code,
  shipping_fee = excluded.shipping_fee,
  free_shipping_threshold = excluded.free_shipping_threshold,
  min_order_total = excluded.min_order_total,
  max_order_total = excluded.max_order_total,
  max_pending_orders_per_user = excluded.max_pending_orders_per_user,
  max_orders_per_hour_per_user = excluded.max_orders_per_hour_per_user,
  unpaid_order_expiry_minutes = excluded.unpaid_order_expiry_minutes,
  updated_at = now();

-- 2. Global Low-Stock Alert Threshold (if migration 20261201000500 is applied)
do $$
begin
  if to_regclass('public.stock_alert_settings') is not null then
    insert into public.stock_alert_settings (id, low_stock_threshold)
    values (1, 5)
    on conflict (id) do update set
      low_stock_threshold = excluded.low_stock_threshold,
      updated_at = now();
  end if;
end $$;

-- 3. Delivery Areas (active governorates with realistic EGP fees)
insert into public.spider_store_shipping_areas (code, name, delivery_fee, active)
values
  ('cairo', 'Cairo', 55.00, true),
  ('giza', 'Giza', 60.00, true),
  ('alexandria', 'Alexandria', 75.00, true),
  ('delta', 'Delta Governorate Cities', 80.00, true),
  ('canal', 'Canal Cities (Ismailia / Port Said / Suez)', 85.00, true),
  ('upper_egypt', 'Upper Egypt', 110.00, true)
on conflict (code) do update set
  name = excluded.name,
  delivery_fee = excluded.delivery_fee,
  active = excluded.active,
  updated_at = now();

-- 4. Demo Coupon: DEMO10 (10% off, generous demo limits, satisfies min_order_total)
insert into public.spider_store_coupons (
  code,
  percent,
  active,
  starts_at,
  expires_at,
  min_subtotal,
  max_uses,
  max_uses_per_user
)
values (
  'DEMO10',
  10,
  true,
  now() - interval '1 day',
  now() + interval '365 days',
  350.00,
  10000,
  50
)
on conflict (code) do update set
  percent = excluded.percent,
  active = excluded.active,
  starts_at = excluded.starts_at,
  expires_at = excluded.expires_at,
  min_subtotal = excluded.min_subtotal,
  max_uses = excluded.max_uses,
  max_uses_per_user = excluded.max_uses_per_user;

-- 5. Demo Apparel Catalog (20 clothing & accessory products + variant stock)
-- Every item price (550–1,650 EGP) exceeds min_order_total (350 EGP) even after DEMO10.
do $$
declare
  rec record;
  v_product_id bigint;
begin
  for rec in
    select *
    from (
      values
        (
          'Core Heavyweight Oversize Tee',
          'T-Shirts',
          650.00::numeric(12,2),
          null::numeric(12,2),
          'New',
          '280 GSM combed Egyptian cotton jersey with dropped shoulders, ribbed collar, and clean architectural drape.',
          array['Black', 'Off-White', 'Slate']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg', -- Replace with Storage URL if uploaded: https://<PROJECT_REF>.supabase.co/storage/v1/object/public/product-images/core-tee.webp
          24
        ),
        (
          'Aero-Knit Performance Tee',
          'Activewear',
          690.00::numeric(12,2),
          790.00::numeric(12,2),
          'Sale',
          'Lightweight moisture-wicking micro-mesh tee engineered with flatlock seams for high-output training sessions.',
          array['Black', 'Petrol', 'Charcoal']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          22
        ),
        (
          'Essential Ribbed Tank',
          'Activewear',
          550.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Structured 2x2 stretch-rib training tank cut for unrestricted shoulder mobility and daily layering.',
          array['Black', 'Off-White']::text[],
          array['S', 'M', 'L']::text[],
          '/images/product-placeholder.svg',
          20
        ),
        (
          'Apex Loopback Pullover Hoodie',
          'Hoodies & Sweatshirts',
          1290.00::numeric(12,2),
          null::numeric(12,2),
          'Best Seller',
          '430 GSM French terry pullover hoodie with double-lined structured hood, kangaroo pocket, and tonal embroidery.',
          array['Black', 'Ash Grey', 'Petrol']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          18
        ),
        (
          'Studio Quarter-Zip Sweatshirt',
          'Hoodies & Sweatshirts',
          1190.00::numeric(12,2),
          1350.00::numeric(12,2),
          'Sale',
          'Minimalist stand-collar quarter-zip in brushed cotton fleece with matte metal zipper hardware.',
          array['Charcoal', 'Off-White']::text[],
          array['M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          16
        ),
        (
          'Kinetic 7-Inch Training Shorts',
          'Activewear',
          780.00::numeric(12,2),
          null::numeric(12,2),
          'New',
          'Four-way stretch woven training shorts featuring laser-perforated ventilation panels and zip phone pocket.',
          array['Black', 'Slate', 'Petrol']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          25
        ),
        (
          'Transit Tapered Tech Joggers',
          'Bottoms',
          1050.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Tailored gusseted joggers in abrasion-resistant stretch nylon with concealed ankle zips and drawcord waist.',
          array['Black', 'Charcoal']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          20
        ),
        (
          'Relaxed Heavyweight Sweatpants',
          'Bottoms',
          990.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Straight-leg 400 GSM loopback cotton sweatpants with deep welt pockets and elasticated cuffs.',
          array['Black', 'Ash Grey']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          18
        ),
        (
          'Meridian Long-Sleeve Compression Top',
          'T-Shirts',
          740.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Second-skin breathable base layer with raglan sleeves designed for cool-weather runs and gym warmups.',
          array['Black', 'Petrol']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          19
        ),
        (
          'Storm-Shield Lightweight Windbreaker',
          'Hoodies & Sweatshirts',
          1650.00::numeric(12,2),
          1850.00::numeric(12,2),
          'Limited',
          'Water-repellent ripstop shell jacket with packable hood, two-way front zip, and underarm venting.',
          array['Black', 'Slate']::text[],
          array['M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          14
        ),
        (
          'Boxy Pique Polo Shirt',
          'T-Shirts',
          790.00::numeric(12,2),
          null::numeric(12,2),
          'New',
          'Breathable 260 GSM cotton pique polo with concealed placket, structured collar, and relaxed boxy fit.',
          array['Black', 'Off-White', 'Petrol']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          20
        ),
        (
          'Seamless Raglan Training Tee',
          'Activewear',
          680.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Engineered seamless knit tee with body-mapped ventilation zones for zero-chafe workouts.',
          array['Charcoal', 'Petrol', 'Black']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          26
        ),
        (
          'Thermal Waffle Henley Long-Sleeve',
          'T-Shirts',
          850.00::numeric(12,2),
          950.00::numeric(12,2),
          'Sale',
          'Textured waffle-knit cotton Henley featuring matte tonal snaps and ribbed cuffs.',
          array['Off-White', 'Charcoal', 'Black']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          17
        ),
        (
          'Heavyweight Full-Zip Hoodie',
          'Hoodies & Sweatshirts',
          1390.00::numeric(12,2),
          null::numeric(12,2),
          'Best Seller',
          '450 GSM brushed fleece zip-through hoodie with two-way metal zipper and reinforced seams.',
          array['Black', 'Ash Grey', 'Slate']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          19
        ),
        (
          'Mock-Neck Studio Crewneck',
          'Hoodies & Sweatshirts',
          1090.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Clean raglan-sleeve sweatshirt with elevated mock-neck rib collar and soft loopback interior.',
          array['Black', 'Off-White']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          15
        ),
        (
          'Dual-Layer 5-Inch Running Shorts',
          'Activewear',
          820.00::numeric(12,2),
          null::numeric(12,2),
          'New',
          'Ultralight outer shell paired with a supportive inner compression liner and bounce-free phone sleeve.',
          array['Black', 'Petrol']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          23
        ),
        (
          'Utility Ripstop Cargo Pants',
          'Bottoms',
          1280.00::numeric(12,2),
          1450.00::numeric(12,2),
          'Sale',
          'Articulated-knee stretch cotton ripstop cargo pants with low-profile bellows pockets and toggle hems.',
          array['Black', 'Slate', 'Charcoal']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          16
        ),
        (
          'Wide-Leg Tailored Track Pants',
          'Bottoms',
          1120.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Fluid heavyweight tricot track pants finished with pintuck front seams and zipped side pockets.',
          array['Black', 'Petrol']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          18
        ),
        (
          'Insulated Quilted Training Gilet',
          'Outerwear',
          1550.00::numeric(12,2),
          null::numeric(12,2),
          'New',
          'Lightweight recycled-fill quilted vest with matte water-resistant shell and fleece-lined hand pockets.',
          array['Black', 'Charcoal']::text[],
          array['M', 'L', 'XL']::text[],
          '/images/product-placeholder.svg',
          12
        ),
        (
          'Structured 6-Panel Performance Cap',
          'Accessories',
          590.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Laser-perforated water-repellent technical cap with internal sweatband and matte metal strap closure.',
          array['Black', 'Slate', 'Off-White']::text[],
          array['One Size']::text[],
          '/images/product-placeholder.svg',
          30
        )
    ) as t(name, category, price, old_price, badge, description, colors, sizes, placeholder_image, default_stock)
  loop
    select p.id
      into v_product_id
      from public.products p
     where lower(trim(p.name)) = lower(trim(rec.name))
     order by p.id
     limit 1;

    if v_product_id is null then
      insert into public.products (
        name, category, price, old_price, badge, description, colors, sizes, image, active
      )
      values (
        rec.name,
        rec.category,
        rec.price,
        rec.old_price,
        rec.badge,
        rec.description,
        rec.colors,
        rec.sizes,
        rec.placeholder_image,
        true
      )
      returning id into v_product_id;
    else
      update public.products
         set category = rec.category,
             price = rec.price,
             old_price = rec.old_price,
             badge = rec.badge,
             description = rec.description,
             colors = rec.colors,
             sizes = rec.sizes,
             -- Preserve any real https:// Supabase Storage image already uploaded via /admin
             image = case
               when image is not null and image ~ '^https://' then image
               else rec.placeholder_image
             end,
             active = true,
             updated_at = now()
       where id = v_product_id;
    end if;

    -- Populate healthy stock on synced variants (products_sync_variants trigger creates the rows)
    update public.product_variants
       set stock = rec.default_stock,
           active = true,
           updated_at = now()
     where product_id = v_product_id
       and active = true;
  end loop;

  -- Leave two specific variants near the low-stock threshold (<= 5) so Admin Products & Statistics showcase low-stock badges realistically
  update public.product_variants pv
     set stock = 3,
         updated_at = now()
    from public.products p
   where pv.product_id = p.id
     and p.name = 'Storm-Shield Lightweight Windbreaker'
     and pv.size = 'XL'
     and pv.color = 'Black';
end $$;

commit;

-- ============================================================================
-- 6. COMMENTED CLEANUP / DEMO RESET SECTION
-- Run the block below in Supabase SQL Editor whenever you want to wipe demo
-- orders/reviews and restore full variant stock (then re-run Sections 1–5 above
-- or execute this standalone block which restores deducted stock directly).
-- ============================================================================
/*
begin;

-- A) Restore variant stock for any uncancelled demo orders that deducted stock
do $$
declare
  ord record;
  line_item jsonb;
  v_qty integer;
  v_vid bigint;
begin
  for ord in
    select id, lines
      from public.orders
     where stock_deducted = true
  loop
    if jsonb_typeof(ord.lines) = 'array' then
      for line_item in select value from jsonb_array_elements(ord.lines) loop
        v_qty := coalesce((line_item->>'quantity')::integer, 0);
        v_vid := nullif(line_item->>'variant_id', '')::bigint;
        if v_vid is null then
          select pv.id into v_vid
            from public.product_variants pv
           where pv.product_id = coalesce(line_item->>'product_id', line_item#>>'{product,id}')::bigint
             and pv.size = line_item->>'size'
             and pv.color = line_item->>'color'
           limit 1;
        end if;
        if v_vid is not null and v_qty > 0 then
          update public.product_variants
             set stock = stock + v_qty,
                 updated_at = now()
           where id = v_vid;
        end if;
      end loop;
    end if;
  end loop;
end $$;

-- B) Clear demo orders, coupon redemptions, reviews, and queued stock alerts
delete from public.coupon_redemptions;
delete from public.product_reviews;
delete from public.orders;

do $$
begin
  if to_regclass('public.stock_alerts') is not null then
    delete from public.stock_alerts;
  end if;
end $$;

-- C) Reset DEMO10 redemption counter
update public.spider_store_coupons
   set used_count = 0
 where code = 'DEMO10';

commit;
*/
