-- PLACEHOLDER stock for the 64 products imported from the master index (ids 111-174).
--
-- Sets stock = 5 on their 121 variants, only where stock is currently 0.
-- 5 is a PLACEHOLDER decided by the owner, NOT a counted quantity: the real quantities must be
-- set in Admin before these products go live.
--
-- Touches nothing else: no price, no active flag, no image, no other product.
-- Stops and changes nothing unless exactly 121 variants of products 111-174 exist and all have stock 0.
-- Raising stock creates no stock alert (the alert trigger only reacts when stock goes DOWN).
-- Run AFTER 20261213000500_set_new_product_images.sql.
-- Rollback: rollback/20261213000700_set_placeholder_stock_rollback.sql

begin;

do $$
declare
  v_expected constant integer := 121;
  v_total integer;
  v_zero integer;
  v_updated integer;
begin
  select count(*), count(*) filter (where stock = 0)
  into v_total, v_zero
  from public.product_variants
  where product_id between 111 and 174;

  if v_total <> v_expected then
    raise exception 'Expected % variants for products 111-174, found %. Nothing was changed.', v_expected, v_total;
  end if;
  if v_zero <> v_expected then
    raise exception 'Expected all % variants at stock 0, but % are. Stock was already edited; nothing was changed.', v_expected, v_zero;
  end if;

  update public.product_variants
  set stock = 5
  where product_id between 111 and 174
    and stock = 0;
  get diagnostics v_updated = row_count;

  if v_updated <> v_expected then
    raise exception 'Updated % variants instead of %. Nothing was changed.', v_updated, v_expected;
  end if;

  raise notice 'Set placeholder stock 5 on % variants.', v_updated;
end
$$;

-- Verification 1 (expected: 121 variants, 121 with stock 5, 0 with other stock).
select count(*) as variants,
       count(*) filter (where stock = 5) as stock_5,
       count(*) filter (where stock <> 5) as other_stock
from public.product_variants
where product_id between 111 and 174;

-- Verification 2 (expected: 0 imported products active, 64 inactive).
select count(*) filter (where active) as imported_active,
       count(*) filter (where not active) as imported_inactive
from public.products
where id between 111 and 174;

-- Verification 3 (expected: 0 rows): no new stock alert for these variants.
select a.id, a.label, a.kind
from public.stock_alerts a
join public.product_variants v on v.id = a.variant_id
where v.product_id between 111 and 174 and a.created_at = now();

commit;
