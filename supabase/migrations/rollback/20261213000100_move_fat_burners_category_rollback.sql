-- Rollback for 20261213000100_move_fat_burners_category.sql
-- Moves products 109 (Black spider fat burner 100 capsule) and 110 (Lipo 6)
-- back from 'fat burner' to 'pre workout'. Explicit IDs only.

begin;

do $$
declare
  v_updated integer;
begin
  update public.products
  set category = 'pre workout'
  where id in (109, 110)
    and category = 'fat burner';

  get diagnostics v_updated = row_count;

  if v_updated <> 2 then
    raise exception 'Expected to move exactly 2 products back to pre workout, but % rows matched. Nothing was changed.', v_updated;
  end if;
end
$$;

commit;

-- Verification 1: both products back in 'pre workout'.
select id, name, category, active, price
from public.products
where id in (109, 110)
order by id;

-- Verification 2: product count per category.
select category,
       count(*) filter (where active) as active_count,
       count(*) as total_count
from public.products
group by category
order by category;
