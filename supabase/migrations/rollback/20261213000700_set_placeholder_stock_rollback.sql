-- Rollback for 20261213000700_set_placeholder_stock.sql
--
-- Sets stock back to 0 on variants of products 111-174, ONLY where stock is still exactly 5
-- (a quantity changed afterwards in Admin, or reduced by an order, is left alone).
--
-- Lowering stock to 0 makes the stock-alert trigger queue an "out of stock" alert per variant.
-- Those alerts are deleted again inside this same transaction (they all carry this transaction's
-- created_at), so the notifier never sends them. Alerts that existed before are not touched.

begin;

-- Before
select count(*) filter (where stock = 5) as variants_to_reset
from public.product_variants
where product_id between 111 and 174;

do $$
declare
  v_reset integer;
  v_alerts integer;
begin
  update public.product_variants
  set stock = 0
  where product_id between 111 and 174
    and stock = 5;
  get diagnostics v_reset = row_count;

  delete from public.stock_alerts a
  using public.product_variants v
  where v.id = a.variant_id
    and v.product_id between 111 and 174
    and a.created_at = now()
    and a.status = 'pending';
  get diagnostics v_alerts = row_count;

  raise notice 'Reset % variants to stock 0; removed % alerts queued by this rollback.', v_reset, v_alerts;
end
$$;

-- Verification (expected: stock_5 = 0, imported_active unchanged).
select count(*) filter (where stock = 5) as stock_5,
       count(*) filter (where stock = 0) as stock_0
from public.product_variants
where product_id between 111 and 174;

select count(*) filter (where active) as imported_active
from public.products
where id between 111 and 174;

commit;
