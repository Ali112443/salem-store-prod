-- Rollback for 20261213000600_activate_ready_products.sql
-- Sets the listed products back to INACTIVE. Nothing else is changed (images, descriptions, stock and
-- orders are untouched; carts that contain these products will show them as unavailable).
--
-- ============================================================================
-- >>> PASTE THE SAME IDS you put in 20261213000600_activate_ready_products.sql <<<
-- ============================================================================

begin;

create temp table _deactivate on commit drop as
select distinct unnest(
  array[
    -- 49 products, READY once 20261213000800_set_product_descriptions.sql has been run.
    -- Excluded: #166 (already active), #111-114, #127, #146-152, #154 (no description), #153 (no image, no description).
    115, 116, 117, 118, 119, 120, 121, 122, 123, 124,
    125, 126, 128, 129, 130, 131, 132, 133, 134, 135,
    136, 137, 138, 139, 140, 141, 142, 143, 144, 145,
    155, 156, 157, 158, 159, 160, 161, 162, 163, 164,
    165, 167, 168, 169, 170, 171, 172, 173, 174
  ]::bigint[]
) as id;

do $$
declare
  v_listed integer;
  v_outside integer;
  v_updated integer;
begin
  select count(*) into v_listed from _deactivate where id is not null;
  if v_listed = 0 then
    raise exception 'The id list is empty: nothing to deactivate.';
  end if;

  -- Same safety as the activation: only the imported products (ids 111-174).
  select count(*) into v_outside from _deactivate where id < 111 or id > 174;
  if v_outside > 0 then
    raise exception '% id(s) are not imported products (111-174). Nothing was changed.', v_outside;
  end if;

  update public.products p
  set active = false
  from _deactivate d
  where p.id = d.id and p.active = true;
  get diagnostics v_updated = row_count;
  raise notice 'Deactivated % of % listed products (the others were already inactive or do not exist).', v_updated, v_listed;
end
$$;

-- Verification: expected active = false for every row.
select p.id, p.name, p.active
from _deactivate d
join public.products p on p.id = d.id
order by p.id;

commit;
