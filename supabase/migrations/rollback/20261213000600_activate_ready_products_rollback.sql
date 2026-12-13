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
    -- ids here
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
