-- Task 3: Admin Statistics RPC (Africa/Cairo timezone, current vs previous period)
-- Target: STAGING (review before applying).

begin;

create index if not exists orders_status_created_at_idx
  on public.orders (status, created_at desc);

create or replace function public._spider_admin_statistics_period(
  p_start timestamptz,
  p_end timestamptz
) returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_start_day date := (p_start at time zone 'Africa/Cairo')::date;
  v_end_day date := ((p_end - interval '1 microsecond') at time zone 'Africa/Cairo')::date;
  v_summary jsonb;
  v_by_status jsonb;
  v_top_products jsonb;
  v_daily jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'revenue', coalesce(sum(o.total) filter (where o.status <> 'Cancelled'), 0),
    'delivered_revenue', coalesce(sum(o.total) filter (where o.status = 'Delivered'), 0),
    'order_count', count(*),
    'avg_order_value', case
      when count(*) filter (where o.status <> 'Cancelled') > 0
      then round(coalesce(sum(o.total) filter (where o.status <> 'Cancelled'), 0) / (count(*) filter (where o.status <> 'Cancelled')), 2)
      else 0
    end,
    'discount_total', coalesce(sum(coalesce(o.discount_total, 0)) filter (where o.status <> 'Cancelled'), 0),
    'cancelled_count', count(*) filter (where o.status = 'Cancelled')
  )
  into v_summary
  from public.orders o
  where o.created_at >= p_start and o.created_at < p_end;

  select jsonb_build_object(
    'Processing', count(*) filter (where o.status = 'Processing'),
    'Shipped', count(*) filter (where o.status = 'Shipped'),
    'Delivered', count(*) filter (where o.status = 'Delivered'),
    'Cancelled', count(*) filter (where o.status = 'Cancelled')
  )
  into v_by_status
  from public.orders o
  where o.created_at >= p_start and o.created_at < p_end;

  with line_rows as (
    select
      case
        when coalesce(l.value->>'product_id', l.value#>>'{product,id}', '') ~ '^[0-9]{1,18}$'
        then coalesce(l.value->>'product_id', l.value#>>'{product,id}')::bigint
        else null
      end as product_id,
      coalesce(
        nullif(trim(l.value->>'product_name'), ''),
        nullif(trim(l.value#>>'{product,name}'), ''),
        'Product #' || coalesce(l.value->>'product_id', l.value#>>'{product,id}', '?')
      ) as name,
      case
        when coalesce(l.value->>'quantity', '') ~ '^[0-9]{1,6}$'
        then greatest(0, (l.value->>'quantity')::integer)
        else 0
      end as units,
      case
        when coalesce(l.value->>'line_total', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then (l.value->>'line_total')::numeric
        else (
          case
            when coalesce(l.value->>'unit_price', l.value#>>'{product,price}', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
            then coalesce(l.value->>'unit_price', l.value#>>'{product,price}')::numeric
            else 0
          end
        ) * (
          case
            when coalesce(l.value->>'quantity', '') ~ '^[0-9]{1,6}$'
            then greatest(0, (l.value->>'quantity')::integer)
            else 0
          end
        )
      end as line_revenue
    from public.orders o
    cross join lateral jsonb_array_elements(o.lines) l(value)
    where o.created_at >= p_start
      and o.created_at < p_end
      and o.status <> 'Cancelled'
      and jsonb_typeof(o.lines) = 'array'
  ),
  units_total as (
    select coalesce(sum(units), 0) as total_units from line_rows
  ),
  top_rows as (
    select
      product_id,
      max(name) as name,
      sum(units) as units,
      round(sum(line_revenue), 2) as revenue
    from line_rows
    where product_id is not null
    group by product_id
    order by revenue desc, units desc, product_id asc
    limit 10
  )
  select
    jsonb_build_object(
      'units_sold', (select total_units from units_total),
      'top_products', coalesce((select jsonb_agg(to_jsonb(t)) from top_rows t), '[]'::jsonb)
    )
  into v_top_products;

  with days as (
    select d::date as day
    from generate_series(v_start_day, greatest(v_start_day, v_end_day), interval '1 day') d
  ),
  daily_agg as (
    select
      (o.created_at at time zone 'Africa/Cairo')::date as day,
      coalesce(sum(o.total) filter (where o.status <> 'Cancelled'), 0) as revenue,
      count(*) filter (where o.status <> 'Cancelled') as order_count
    from public.orders o
    where o.created_at >= p_start and o.created_at < p_end
    group by 1
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'day', to_char(days.day, 'YYYY-MM-DD'),
        'revenue', coalesce(daily_agg.revenue, 0),
        'order_count', coalesce(daily_agg.order_count, 0)
      )
      order by days.day
    ),
    '[]'::jsonb
  )
  into v_daily
  from days
  left join daily_agg on daily_agg.day = days.day;

  return v_summary
    || jsonb_build_object(
      'units_sold', coalesce((v_top_products->>'units_sold')::bigint, 0),
      'orders_by_status', v_by_status,
      'top_products', v_top_products->'top_products',
      'daily_series', v_daily
    );
end;
$function$;
revoke all on function public._spider_admin_statistics_period(timestamptz, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.spider_admin_statistics(
  p_from timestamptz,
  p_to timestamptz
) returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_cairo_from timestamp;
  v_cairo_to timestamp;
  v_prev_from timestamptz;
  v_prev_to timestamptz;
  v_low_stock jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'Invalid date range: p_from must be earlier than p_to';
  end if;
  if p_to - p_from > interval '366 days' then
    raise exception 'Date range cannot exceed 366 days';
  end if;

  -- Compute equal-length previous range in Africa/Cairo wall-clock time so DST transitions stay midnight-aligned.
  v_cairo_from := p_from at time zone 'Africa/Cairo';
  v_cairo_to := p_to at time zone 'Africa/Cairo';
  v_prev_to := p_from;
  v_prev_from := (v_cairo_from - (v_cairo_to - v_cairo_from)) at time zone 'Africa/Cairo';

  select coalesce(
    jsonb_agg(to_jsonb(v)),
    '[]'::jsonb
  )
  into v_low_stock
  from (
    select
      pv.id,
      pv.product_id,
      p.name as product_name,
      pv.size,
      pv.color,
      pv.stock,
      5 as threshold
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.active and p.active and pv.stock <= 5
    order by pv.stock asc, pv.product_id asc, pv.size asc, pv.color asc
    limit 20
  ) v;

  return jsonb_build_object(
    'range', jsonb_build_object(
      'from', p_from,
      'to', p_to,
      'previous_from', v_prev_from,
      'previous_to', v_prev_to,
      'timezone', 'Africa/Cairo'
    ),
    'current', public._spider_admin_statistics_period(p_from, p_to),
    'previous', public._spider_admin_statistics_period(v_prev_from, v_prev_to),
    'low_stock', v_low_stock
  );
end;
$function$;

revoke all on function public.spider_admin_statistics(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.spider_admin_statistics(timestamptz, timestamptz) to authenticated;

commit;

-- Performance EXPLAIN query (run manually in Staging SQL Editor; do NOT seed 50k rows):
-- explain (analyze, buffers)
-- select (o.created_at at time zone 'Africa/Cairo')::date as day,
--        coalesce(sum(o.total) filter (where o.status <> 'Cancelled'), 0) as revenue,
--        count(*) filter (where o.status <> 'Cancelled') as order_count
-- from public.orders o
-- where o.created_at >= date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'
--   and o.created_at < now()
-- group by 1
-- order by 1;
