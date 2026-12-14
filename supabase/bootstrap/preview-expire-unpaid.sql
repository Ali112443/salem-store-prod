-- ============================================================================
-- READ-ONLY pre-check for cron-expire-unpaid.sql
-- Lists exactly the orders public.expire_unpaid_orders() WOULD cancel if it ran right now,
-- using the same WHERE clause and the same expiry setting. Changes nothing (SELECT only).
-- Run this in the Supabase SQL editor and review the list before scheduling the job.
-- ============================================================================

with cfg as (
  select coalesce(
           (select s.unpaid_order_expiry_minutes from public.spider_store_settings s where s.id = 1),
           1440
         ) as expiry_minutes
)
select
  o.id,
  o.public_code,
  o.created_at,
  round(extract(epoch from (now() - o.created_at)) / 3600.0, 1) as age_hours,
  o.payment_method,
  o.payment_status,
  o.status,
  o.total,
  o.currency_code,
  o.stock_deducted,
  (select coalesce(sum((l->>'quantity')::integer), 0) from jsonb_array_elements(o.lines) l) as units_to_restock,
  cfg.expiry_minutes
from public.orders o
cross join cfg
where o.status = 'Processing'
  and o.payment_status = 'pending'
  and o.payment_method in ('instapay', 'vodafone_cash')
  and o.created_at < now() - pg_catalog.make_interval(mins => cfg.expiry_minutes)
order by o.created_at;

-- Sanity check, should return 0 rows: cash-on-delivery, confirmed or already-failed orders are never touched.
-- select count(*) from public.orders o
-- where o.status = 'Processing' and (o.payment_method = 'cash_on_delivery' or o.payment_status <> 'pending')
--   and o.id in (<ids from the list above>);
