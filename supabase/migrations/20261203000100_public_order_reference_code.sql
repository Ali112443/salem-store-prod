-- Task A: Non-sequential public order reference code (8 unambiguous uppercase chars)
-- Idempotent migration; preserves internal numeric orders.id for admin & DB joins.

begin;

create schema if not exists app_private;
revoke all on schema app_private from public;

create or replace function app_private.generate_order_public_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text;
  v_i integer;
  v_attempt integer := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    if v_attempt > 20 then
      raise exception 'Could not generate unique order reference code';
    end if;

    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for v_i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_i) % 32) + 1, 1);
    end loop;

    exit when not exists (
      select 1 from public.orders o where o.public_code = v_code
    );
  end loop;

  return v_code;
end;
$$;

revoke all on function app_private.generate_order_public_code() from public, anon, authenticated;

alter table public.orders
  add column if not exists public_code text;

-- Backfill existing orders safely while keeping enforce_order_status_transition intact afterwards
alter table public.orders disable trigger enforce_order_status_transition;

update public.orders
set public_code = app_private.generate_order_public_code()
where public_code is null;

alter table public.orders enable trigger enforce_order_status_transition;

alter table public.orders
  alter column public_code set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_public_code_format_check'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_public_code_format_check
      check (public_code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_public_code_key'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_public_code_key unique (public_code);
  end if;
end $$;

create or replace function app_private.set_order_public_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Always generate server-side; ignore any caller-supplied value
  new.public_code := app_private.generate_order_public_code();
  return new;
end;
$$;

revoke all on function app_private.set_order_public_code() from public, anon, authenticated;

drop trigger if exists orders_set_public_code on public.orders;
create trigger orders_set_public_code
  before insert on public.orders
  for each row
  execute function app_private.set_order_public_code();

-- Allow customers to cancel their own eligible order using public_code
create or replace function public.cancel_own_order_by_code(p_public_code text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_public_code, '')));
  o public.orders%rowtype;
begin
  if u is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if v_code !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$' then
    raise exception 'Order unavailable or no longer cancellable';
  end if;
  update public.orders
  set status = 'Cancelled'
  where public_code = v_code and user_id = u and status = 'Processing'
  returning * into o;
  if not found then
    raise exception 'Order unavailable or no longer cancellable';
  end if;
  return o;
end;
$$;

revoke all on function public.cancel_own_order_by_code(text) from public, anon;
grant execute on function public.cancel_own_order_by_code(text) to authenticated;

-- Include public_code in admin dashboard recent_orders alongside internal id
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
    'recent_orders', coalesce((select jsonb_agg(to_jsonb(r)) from (select id, public_code, total, status, payment_status, created_at from public.orders order by created_at desc limit 5) r), '[]'::jsonb),
    'low_stock_threshold', p_low_stock_threshold,
    'low_stock_variants', case when p_low_stock_threshold is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(v)) from (select id, product_id, size, color, stock from public.product_variants where active and stock <= p_low_stock_threshold order by stock, product_id, size, color limit 50) v), '[]'::jsonb) end,
    'low_stock_count', case when p_low_stock_threshold is null then null else (select count(*) from public.product_variants where active and stock <= p_low_stock_threshold) end
  ) into result;
  return result;
end;
$$;

revoke all on function public.spider_admin_dashboard(integer) from public, anon;
grant execute on function public.spider_admin_dashboard(integer) to authenticated;

commit;
