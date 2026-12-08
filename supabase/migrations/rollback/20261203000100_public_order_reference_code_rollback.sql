-- Rollback for 20261203000100_public_order_reference_code.sql
begin;

drop trigger if exists orders_set_public_code on public.orders;
drop function if exists public.cancel_own_order_by_code(text);
drop function if exists app_private.set_order_public_code();
drop function if exists app_private.generate_order_public_code();

alter table public.orders drop constraint if exists orders_public_code_key;
alter table public.orders drop constraint if exists orders_public_code_format_check;
alter table public.orders drop column if exists public_code;

create or replace function public.spider_admin_dashboard(p_low_stock_threshold integer default null::integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare result jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_low_stock_threshold is not null and p_low_stock_threshold < 0 then
    raise exception 'Invalid low-stock threshold';
  end if;
  select jsonb_build_object(
    'total_orders', (select count(*) from public.orders),
    'pending_orders', (select count(*) from public.orders where status = 'Processing'),
    'completed_orders', (select count(*) from public.orders where status = 'Delivered'),
    'eligible_revenue', (select coalesce(sum(total), 0) from public.orders where status <> 'Cancelled' and payment_status = 'confirmed'),
    'recent_orders', coalesce((select jsonb_agg(to_jsonb(r)) from (select id, total, status, payment_status, created_at from public.orders order by created_at desc limit 5) r), '[]'::jsonb),
    'low_stock_threshold', p_low_stock_threshold,
    'low_stock_variants', case when p_low_stock_threshold is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(v)) from (select id, product_id, size, color, stock from public.product_variants where active and stock <= p_low_stock_threshold order by stock, product_id, size, color limit 50) v), '[]'::jsonb) end,
    'low_stock_count', case when p_low_stock_threshold is null then null else (select count(*) from public.product_variants where active and stock <= p_low_stock_threshold) end
  ) into result;
  return result;
end;
$$;

commit;
