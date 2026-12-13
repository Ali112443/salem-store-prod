-- Move every product in the "Accessories" section to "Vitamins".
--
-- In the database, "Accessories" is stored as products.category = 'other'
-- (the label comes from SUPPLEMENT_CATEGORIES in src/app/supplement-catalog.ts).
-- "Vitamins" is stored as 'vitamins'.
-- product_variants has no category column, so variants are not touched.
--
-- Products affected (snapshot taken 2026-12-13, all active, 1 variant each):
--   143  Skeleton Nutrition Zinc Gluconate, 30 tablets / 30 servings
--   144  Nutrex Research EAA + Hydration, 390 g / 30 servings
--   145  Muscle Seeds Amino-Seed, 300 tablets / 50 servings
--
-- Data-only change, by explicit IDs. Run manually in the Supabase SQL Editor after a backup.
-- Rollback: sql/move-accessories-to-vitamins.rollback.sql

-- Before: all three rows should show category = 'other'.
-- Any other row still in 'other' would be listed here too and is NOT moved by this script.
select id, name, category, active
from public.products
where id in (143, 144, 145) or category = 'other'
order by id;

begin;

-- Fails and rolls back unless exactly 3 rows change.
do $$
declare
  v_updated integer;
begin
  update public.products
  set category = 'vitamins'
  where id in (143, 144, 145)
    and category = 'other';

  get diagnostics v_updated = row_count;

  if v_updated <> 3 then
    raise exception 'Expected to move exactly 3 products from other to vitamins, but % rows matched. Nothing was changed.', v_updated;
  end if;
end
$$;

commit;

-- Verification 1: the three products are now in 'vitamins'.
select id, name, category, active
from public.products
where id in (143, 144, 145)
order by id;

-- Verification 2: product count per category ('other' = 0, 'vitamins' up by 3).
select category,
       count(*) filter (where active) as active_count,
       count(*) as total_count
from public.products
group by category
order by category;
