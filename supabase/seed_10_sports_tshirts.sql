-- ============================================================================
-- Spider Store — Seed 10 Demo Athletic / Sports T-Shirts + Variants
-- Idempotent: safe to re-run in the Supabase SQL Editor.
--
-- What this script does:
--   1. Deactivates all previous demo/test/placeholder products (e.g. "iiiiiii",
--      "iron basic shirt", and placeholder items) without violating the
--      products_prevent_ordered_delete trigger.
--   2. Upserts 10 realistic athletic/sports t-shirts into public.products
--      (category = 'T-Shirts', EGP 550–950, 4 Sale items, sizes S/M/L/XL,
--      active = true, and Supabase Storage WebP URLs).
--   3. Upserts matching public.product_variants rows for every product/color/size
--      combination with realistic stock (10–25) and active = true.
-- ============================================================================

begin;

-- 1. Deactivate all existing products outside our 10 sports t-shirts catalog
update public.products
   set active = false,
       updated_at = now()
 where lower(trim(name)) not in (
   'apex compression training tee',
   'oversized pump cover gym tee',
   'aero seamless performance tee',
   'velocity dry-fit running tee',
   'pro raglan athletic tee',
   'ventmesh breathable gym tee',
   'core heavyweight cotton gym tee',
   'thermoflex long-sleeve training tee',
   'street-gym drop-shoulder tee',
   'sculpt muscle-fit performance polo'
 );

update public.product_variants pv
   set active = false,
       updated_at = now()
  from public.products p
 where pv.product_id = p.id
   and p.active = false
   and pv.active = true;

-- 2. Upsert the 10 athletic/sports t-shirts + every color/size variant
do $$
declare
  rec record;
  v_product_id bigint;
  v_color text;
  v_size text;
  v_color_idx integer;
  v_size_idx integer;
  v_stock integer;
begin
  for rec in
    select *
    from (
      values
        (
          'Apex Compression Training Tee',
          'T-Shirts',
          690.00::numeric(12,2),
          820.00::numeric(12,2),
          'Sale',
          'Second-skin 4-way stretch compression tee engineered with flatlock contour seams and sweat-wicking matte nylon-elastane knit for heavy lifting and HIIT sessions.',
          array['Black', 'Charcoal', 'Navy']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/apex-compression-training-tee.webp?v=2',
          14
        ),
        (
          'Oversized Pump Cover Gym Tee',
          'T-Shirts',
          750.00::numeric(12,2),
          null::numeric(12,2),
          'Best Seller',
          'Heavyweight 290 GSM washed cotton-blend pump cover with dropped shoulders, thick ribbed crew collar, and a structured boxy drape built for warm-ups and street-to-gym wear.',
          array['Washed Charcoal', 'Black', 'Stone']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/oversized-pump-cover-gym-tee.webp?v=2',
          18
        ),
        (
          'Aero Seamless Performance Tee',
          'T-Shirts',
          780.00::numeric(12,2),
          null::numeric(12,2),
          'New',
          'Body-mapped seamless knit training tee with engineered micro-ventilation zones across the chest and lats for zero-chafe comfort through high-output workouts.',
          array['Slate', 'Black', 'Petrol']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/aero-seamless-performance-tee.webp?v=2',
          13
        ),
        (
          'Velocity Dry-Fit Running Tee',
          'T-Shirts',
          590.00::numeric(12,2),
          690.00::numeric(12,2),
          'Sale',
          'Featherweight 145 GSM moisture-wicking dry-fit jersey with quick-dry yarn, athletic curved hem, and unrestricted shoulder mobility for tempo runs and cardio.',
          array['Petrol', 'Black', 'Cobalt']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/velocity-dry-fit-running-tee.webp?v=2',
          19
        ),
        (
          'Pro Raglan Athletic Tee',
          'T-Shirts',
          650.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'Two-tone athletic raglan tee pairing a breathable heather torso with contrast matte stretch sleeves for full overhead range of motion.',
          array['Charcoal / Black', 'Grey / Black', 'Olive / Black']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/pro-raglan-athletic-tee.webp?v=2',
          16
        ),
        (
          'VentMesh Breathable Gym Tee',
          'T-Shirts',
          620.00::numeric(12,2),
          null::numeric(12,2),
          null,
          'High-airflow pinhole technical mesh tee designed to dump heat fast in warm gyms, finished with anti-odor treatment and a clean athletic taper.',
          array['Olive', 'Black', 'Charcoal']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/ventmesh-breathable-gym-tee.webp?v=2',
          15
        ),
        (
          'Core Heavyweight Cotton Gym Tee',
          'T-Shirts',
          550.00::numeric(12,2),
          null::numeric(12,2),
          'Best Seller',
          'Everyday 280 GSM combed cotton training tee with a reinforced stay-flat collar, pre-shrunk finish, and clean boxy athletic fit.',
          array['Off-White', 'Black', 'Ash Grey']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/core-heavyweight-cotton-gym-tee.webp?v=2',
          20
        ),
        (
          'ThermoFlex Long-Sleeve Training Tee',
          'T-Shirts',
          890.00::numeric(12,2),
          990.00::numeric(12,2),
          'Sale',
          'Brushed-interior thermal stretch long-sleeve training tee with ergonomic shoulder seams and fitted rib cuffs for cool-weather sessions and outdoor conditioning.',
          array['Black', 'Charcoal', 'Navy']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/thermoflex-long-sleeve-training-tee.webp?v=2',
          11
        ),
        (
          'Street-Gym Drop-Shoulder Tee',
          'T-Shirts',
          720.00::numeric(12,2),
          null::numeric(12,2),
          'New',
          'Smooth cotton-poly interlock drop-shoulder tee with relaxed wide sleeves and a clean minimal drape that transitions effortlessly from training floor to street.',
          array['Steel Blue', 'Black', 'Washed Grey']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/street-gym-drop-shoulder-tee.webp?v=2',
          14
        ),
        (
          'Sculpt Muscle-Fit Performance Polo',
          'T-Shirts',
          950.00::numeric(12,2),
          1100.00::numeric(12,2),
          'Sale',
          'Tailored muscle-fit athletic polo crafted from breathable 4-way stretch technical pique with a concealed matte snap placket and structured collar.',
          array['Navy', 'Black', 'Charcoal']::text[],
          array['S', 'M', 'L', 'XL']::text[],
          'https://impwuikkkzjagpqmnuhp.supabase.co/storage/v1/object/public/product-images.demo/sculpt-muscle-fit-performance-polo.webp?v=2',
          12
        )
    ) as t(name, category, price, old_price, badge, description, colors, sizes, image, base_stock)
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
        rec.image,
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
             image = rec.image,
             active = true,
             updated_at = now()
       where id = v_product_id;
    end if;

    -- Explicitly upsert every color x size variant with realistic stock (10..25)
    v_color_idx := 0;
    foreach v_color in array rec.colors loop
      v_color_idx := v_color_idx + 1;
      v_size_idx := 0;
      foreach v_size in array rec.sizes loop
        v_size_idx := v_size_idx + 1;
        -- Deterministic stock between 10 and 25, slightly higher on M/L
        v_stock := least(
          25,
          greatest(
            10,
            rec.base_stock
            + case v_size when 'M' then 4 when 'L' then 5 when 'S' then 1 else 2 end
            - (v_color_idx - 1)
          )
        );

        insert into public.product_variants (product_id, size, color, stock, active)
        values (v_product_id, v_size, v_color, v_stock, true)
        on conflict (product_id, size, color)
        do update set
          stock = excluded.stock,
          active = true,
          updated_at = now();
      end loop;
    end loop;
  end loop;
end $$;

commit;
