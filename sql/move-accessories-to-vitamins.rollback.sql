-- Rollback for sql/move-accessories-to-vitamins.sql
-- Puts each moved product back in its original category, by ID.
-- All three came from 'other' (shown on the site as "Accessories").
--   143  Skeleton Nutrition Zinc Gluconate   -> 'other'
--   144  Nutrex Research EAA + Hydration     -> 'other'
--   145  Muscle Seeds Amino-Seed             -> 'other'

begin;

do $$
declare
  v_updated integer;
begin
  update public.products as p
  set category = o.original_category
  from (values
    (143::bigint, 'other'::text),
    (144::bigint, 'other'::text),
    (145::bigint, 'other'::text)
  ) as o(id, original_category)
  where p.id = o.id
    and p.category = 'vitamins';

  get diagnostics v_updated = row_count;

  if v_updated <> 3 then
    raise exception 'Expected to restore exactly 3 products to their original category, but % rows matched. Nothing was changed.', v_updated;
  end if;
end
$$;

commit;

select id, name, category, active
from public.products
where id in (143, 144, 145)
order by id;
