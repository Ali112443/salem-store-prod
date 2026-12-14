-- Initial display priorities (owner request 2026-12-15): sort_priority = 100 for
-- the brands MuscleTech, Muscle Add and Farah Secret. Everything else stays 0.
--
-- The products table has no brand column. A product belongs to a brand when its
-- description has that "Brand:" line, or its name starts with the brand name:
--   MuscleTech   (Brand: Muscle Tech, or name "MuscleTech ...")    65, 89, 128, 129, 139, 166
--   Muscle Add   (Brand: Muscle Add, or name "Muscle Add ...")     30, 31, 59, 60, 114, 165
--   Farah Secret (Brand: Farah Secrets, or name "Farah Secret(s)") 56, 150, 163
-- Similar but different brands are NOT included: Muscle Seeds, Muscle Show,
-- Muscle Dose, Max Muscle, Strong Muscle.
--
-- "Pure Organic" was requested too but is NOT set: no brand has that name. The
-- closest are "Pureganic" and "Organic Nation", so the owner must choose.
--
-- Touches only sort_priority on these 15 rows. Stops and changes nothing unless
-- all 15 exist and are still at 0. #102 (Pre premium) is not in the list.
-- Run AFTER 20261215000100_products_sort_priority.sql.
-- Rollback: rollback/20261215000200_set_initial_sort_priority_rollback.sql
begin;

do $$
declare
  v_ids constant bigint[] := array[30, 31, 56, 59, 60, 65, 89, 114, 128, 129, 139, 150, 163, 165, 166];
  v_found integer;
  v_updated integer;
begin
  select count(*) into v_found
  from public.products
  where id = any(v_ids) and sort_priority = 0;

  if v_found <> cardinality(v_ids) then
    raise exception 'Expected % products at sort_priority 0, found %. Nothing was changed.', cardinality(v_ids), v_found;
  end if;

  update public.products
  set sort_priority = 100
  where id = any(v_ids)
    and sort_priority = 0;

  get diagnostics v_updated = row_count;
  if v_updated <> cardinality(v_ids) then
    raise exception 'Updated % rows, expected %. Rolled back.', v_updated, cardinality(v_ids);
  end if;
end;
$$;

commit;
