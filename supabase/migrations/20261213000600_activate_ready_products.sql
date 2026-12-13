-- Activate imported products, ONLY the ids listed below, ONLY if every one of them is ready.
--
-- ============================================================================
-- >>> IDS TO ACTIVATE: edit this list, nothing else <<<
--
-- Put the product ids between the brackets, separated by commas, e.g.
--     array[ 120, 123, 161 ]::bigint[]
-- Take them from the READY column of import-data/activation-readiness.md
-- (re-run the read-only query at the bottom of that file first: readiness changes as you edit products).
-- Copy the SAME list into rollback/20261213000600_activate_ready_products_rollback.sql.
-- While the list is empty the script stops with an error and changes nothing.
-- ============================================================================

begin;

create temp table _activate on commit drop as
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
  v_problems text;
  v_updated integer;
begin
  select count(*) into v_listed from _activate where id is not null;
  if v_listed = 0 then
    raise exception 'The id list is empty: nothing to activate. Edit the list at the top of this file.';
  end if;

  -- Every check must pass for every listed id; otherwise abort and change nothing.
  select string_agg(format('#%s: %s', a.id, r.reasons), E'\n' order by a.id)
  into v_problems
  from _activate a
  cross join lateral (
    select concat_ws(', ',
      case when p.id is null then 'does not exist' end,
      -- Safety: this file is only for the 64 products imported from the master index (ids 111-174).
      case when p.id is not null and (a.id < 111 or a.id > 174) then 'not one of the imported products (111-174)' end,
      case when p.active then 'already active' end,
      case when p.id is not null and coalesce(trim(p.image), '') = '' then 'no image' end,
      case when p.id is not null and coalesce(trim(p.description), '') = '' then 'no description' end,
      case when p.id is not null and (p.price is null or p.price <= 0) then 'no price' end,
      case when p.id is not null and not exists (
        select 1 from public.product_variants v
        where v.product_id = p.id and v.active and v.stock > 0
      ) then 'no stock on any active variant' end
    ) as reasons
    from (select 1) one
    left join public.products p on p.id = a.id
  ) r
  where r.reasons <> '';

  if v_problems is not null then
    raise exception E'Activation aborted, nothing was changed. Not ready:\n%', v_problems;
  end if;

  update public.products p
  set active = true
  from _activate a
  where p.id = a.id and p.active = false;
  get diagnostics v_updated = row_count;

  if v_updated <> v_listed then
    raise exception 'Expected to activate % products but activated %. Nothing was changed.', v_listed, v_updated;
  end if;

  raise notice 'Activated % products.', v_updated;
end
$$;

-- Verification 1: the listed products, now active, with their stock.
select p.id, p.name, p.category, p.price, p.active,
       count(v.id) filter (where v.active) as variants,
       coalesce(sum(v.stock) filter (where v.active), 0) as total_stock
from _activate a
join public.products p on p.id = a.id
left join public.product_variants v on v.product_id = p.id
group by p.id
order by p.id;

-- Verification 2: what the storefront will show (active variants of active products only).
select pva.*
from public.product_variant_availability pva
where pva.product_id in (select id from _activate)
order by pva.product_id;

commit;

-- Verification 3 (after commit): imported products still inactive.
select count(*) filter (where active) as imported_active,
       count(*) filter (where not active) as imported_inactive
from public.products
where id between 111 and 174;
