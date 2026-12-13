-- Move the two fat burner products from 'pre workout' to the new 'fat burner' category.
-- Data-only change: products.category is plain text; no schema change.
--   109  Black spider fat burner 100 capsule
--   110  Lipo 6
-- 'fat burner' must match SUPPLEMENT_CATEGORIES in src/app/supplement-catalog.ts.
-- Run manually in Supabase SQL Editor after a backup. Rollback:
--   rollback/20261213000100_move_fat_burners_category_rollback.sql

begin;

-- Before: both rows should show category = 'pre workout'.
select id, name, category, active
from public.products
where id in (109, 110)
order by id;

-- Update by explicit IDs only; fail and roll back unless exactly 2 rows change.
do $$
declare
  v_updated integer;
begin
  update public.products
  set category = 'fat burner'
  where id in (109, 110)
    and category = 'pre workout';

  get diagnostics v_updated = row_count;

  if v_updated <> 2 then
    raise exception 'Expected to move exactly 2 products to fat burner, but % rows matched. Nothing was changed.', v_updated;
  end if;
end
$$;

commit;

-- Verification 1: both products now in 'fat burner'.
select id, name, category, active, price
from public.products
where id in (109, 110)
order by id;

-- Verification 2: product count per category ('fat burner' = 2, 'pre workout' down by 2).
select category,
       count(*) filter (where active) as active_count,
       count(*) as total_count
from public.products
group by category
order by category;
