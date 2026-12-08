-- ============================================================================
-- Optional Bootstrap: Automatic Unpaid Order Expiry via pg_cron
-- ============================================================================
-- PREREQUISITES:
--   1. supabase/baseline/00_baseline.sql has already been applied.
--   2. Enable the pg_cron extension in the Supabase Dashboard first:
--      Database -> Extensions -> search "pg_cron" -> Enable.
--
-- BEHAVIOR:
--   Runs public.expire_unpaid_orders() every 15 minutes. Any 'Processing'
--   order with payment_status = 'pending' and payment_method in
--   ('instapay', 'vodafone_cash') older than
--   spider_store_settings.unpaid_order_expiry_minutes (default 1440 = 24h)
--   is transitioned to 'Cancelled', automatically restoring variant stock
--   and setting payment_status = 'failed' via enforce_order_transitions().
--
-- NOTE:
--   This file is OPTIONAL and is NOT part of the required baseline run order.
--   Run manually in the Supabase SQL Editor only after enabling pg_cron.
-- ============================================================================

do $cron_setup$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception 'pg_cron extension is not enabled. Enable it in Supabase Dashboard -> Database -> Extensions first.';
  end if;

  -- Remove any existing schedule with the same name so re-running is idempotent.
  if exists (select 1 from cron.job where jobname = 'spider-expire-unpaid-orders') then
    perform cron.unschedule('spider-expire-unpaid-orders');
  end if;

  -- Schedule unpaid-order expiry every 15 minutes.
  perform cron.schedule(
    'spider-expire-unpaid-orders',
    '*/15 * * * *',
    $job$select public.expire_unpaid_orders();$job$
  );
end;
$cron_setup$;

-- Verify scheduled job:
select jobid, jobname, schedule, command, active
from cron.job
where jobname = 'spider-expire-unpaid-orders';

-- ============================================================================
-- TO UNSCHEDULE LATER (run manually if you ever want to disable this job):
--   select cron.unschedule('spider-expire-unpaid-orders');
-- ============================================================================
