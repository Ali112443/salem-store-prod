-- ============================================================================
-- Quick Add: 10 Demo Products + Variant Stock (Idempotent — Run in SQL Editor)
-- Safe to run standalone on any existing Spider Store database.
-- ============================================================================

begin;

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
             image = case
               when image is not null and image ~ '^https://' then image
               else rec.placeholder_image
             end,
             active = true,
             updated_at = now()
       where id = v_product_id;
    end if;

    update public.product_variants
       set stock = rec.default_stock,
           active = true,
           updated_at = now()
     where product_id = v_product_id
       and active = true;
  end loop;
end $$;

commit;
