-- Phase 1 (part 2): Unpaid-Order Auto-Expiry via Supabase Cron (pg_cron)
-- Note: pg_cron is supported on Supabase (Integrations -> Cron).
-- Target: STAGING (apply via Supabase SQL Editor after 20261129000100_phase1_money_and_order_hardening.sql)
begin;

create or replace function public.expire_unpaid_orders()
returns integer language plpgsql security definer set search_path = ''
as $function$
declare
  v_expiry_minutes integer := 1440;
  v_cancelled_count integer := 0;
begin
  select unpaid_order_expiry_minutes into v_expiry_minutes
  from public.spider_store_settings
  where id = 1;

  v_expiry_minutes := coalesce(v_expiry_minutes, 1440);

  -- Updating status to 'Cancelled' triggers enforce_order_transitions(),
  -- which restores variant stock once (stock_deducted: true -> false)
  -- and sets payment_status from 'pending' to 'failed'.
  with expired as (
    update public.orders
    set status = 'Cancelled'
    where status = 'Processing'
      and payment_status = 'pending'
      and payment_method in ('instapay', 'vodafone_cash')
      and created_at < now() - pg_catalog.make_interval(mins => v_expiry_minutes)
    returning id
  )
  select count(*)::integer into v_cancelled_count from expired;

  return v_cancelled_count;
end;
$function$;

revoke all on function public.expire_unpaid_orders() from public, anon, authenticated;

-- Enable pg_cron if not already enabled and schedule every 15 minutes
create extension if not exists pg_cron with schema extensions;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'spider-expire-unpaid-orders';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'spider-expire-unpaid-orders',
    '*/15 * * * *',
    $cron$select public.expire_unpaid_orders();$cron$
  );
end;
$$;

commit;
