-- Run these read-only diagnostics in STAGING SQL Editor during/after load tests
-- to inspect query plans, buffer hits, and lock wait events.

-- 1. Pending orders cap count query inside create_order
explain (analyze, buffers)
select count(*)
from public.orders o
where o.user_id = '00000000-0000-0000-0000-000000000000'::uuid
  and o.status = 'Processing'
  and o.payment_status = 'pending';

-- 2. Hourly rate-limit count query inside create_order
explain (analyze, buffers)
select count(*)
from public.orders o
where o.user_id = '00000000-0000-0000-0000-000000000000'::uuid
  and o.created_at >= now() - interval '1 hour';

-- 3. Per-user coupon redemption count query inside create_order
explain (analyze, buffers)
select count(*)
from public.coupon_redemptions cr
where cr.coupon_code = 'SAVE10'
  and cr.user_id = '00000000-0000-0000-0000-000000000000'::uuid;

-- 4. Storefront catalog listing query
explain (analyze, buffers)
select id, name, category, price, old_price, rating, reviews, image, badge, description, colors, sizes, active, created_at
from public.products
where active = true
order by id desc
limit 24;

-- 5. Active lock waits during concurrency tests
select
  pid,
  usename,
  state,
  wait_event_type,
  wait_event,
  now() - query_start as duration,
  left(query, 120) as query_preview
from pg_stat_activity
where datname = current_database()
  and state <> 'idle'
order by duration desc;
