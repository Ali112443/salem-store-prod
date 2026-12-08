-- Rollback script for 20261201000100_atomic_stock_out_of_stock_code.sql
-- Restores public.create_order(jsonb, jsonb, text, text, uuid) to the prior canonical definition.

begin;

create or replace function public.create_order(
  p_items jsonb,
  p_shipping jsonb,
  p_payment_method text,
  p_coupon_code text,
  p_idempotency_key uuid
) returns public.orders language plpgsql security definer set search_path = ''
as $function$
declare
  u uuid := auth.uid();
  item jsonb;
  p public.products%rowtype;
  v public.product_variants%rowtype;
  cfg public.spider_store_settings%rowtype;
  o public.orders%rowtype;
  pid bigint;
  qty integer;
  sz text;
  clr text;
  pct integer := 0;
  sub numeric(12,2) := 0;
  disc numeric(12,2) := 0;
  ship numeric(12,2);
  total numeric(12,2);
  lines jsonb := '[]'::jsonb;
  area_fee numeric(12,2);
  area_code text;
  area_name text;
  pay_state text;
  coupon_code text;
begin
  if u is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text || ':' || p_idempotency_key::text, 0));
  select * into o from public.orders where user_id = u and idempotency_key = p_idempotency_key;
  if found then return o; end if;

  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 or octet_length(p_items::text) > 20000 then
    raise exception 'Cart must contain 1 to 50 reasonably sized lines';
  end if;
  if p_shipping is null or jsonb_typeof(p_shipping) is distinct from 'object' or octet_length(p_shipping::text) > 6000 then
    raise exception 'Shipping details invalid';
  end if;
  if coalesce(trim(p_shipping->>'firstName'), '') = '' or length(p_shipping->>'firstName') > 80
     or coalesce(trim(p_shipping->>'lastName'), '') = '' or length(p_shipping->>'lastName') > 80
     or coalesce(p_shipping->>'email', '') !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' or length(p_shipping->>'email') > 254
     or coalesce(p_shipping->>'phone', '') !~ '^\+?[0-9][0-9 ()-]{6,23}$'
     or coalesce(trim(p_shipping->>'address'), '') = '' or length(p_shipping->>'address') > 240
     or coalesce(trim(p_shipping->>'city'), '') = '' or length(p_shipping->>'city') > 100
     or coalesce(trim(p_shipping->>'governorate'), '') = '' or length(p_shipping->>'governorate') > 64
     or length(coalesce(p_shipping->>'notes', '')) > 1000 then
    raise exception 'One or more shipping fields are invalid';
  end if;
  if p_payment_method is null or p_payment_method not in ('instapay', 'vodafone_cash', 'cash_on_delivery') then
    raise exception 'Unsupported payment method';
  end if;

  select * into cfg from public.spider_store_settings where id = 1 for share;
  if not found or trim(cfg.store_name) = '' or cfg.currency_code = '' or cfg.shipping_fee is null or cfg.free_shipping_threshold is null then
    raise exception 'Store settings are incomplete';
  end if;
  if not (p_payment_method = any(cfg.payment_methods)) then raise exception 'Payment method not enabled'; end if;
  if p_payment_method = 'instapay' and trim(cfg.instapay_details) = '' then raise exception 'InstaPay details not configured'; end if;
  if p_payment_method = 'vodafone_cash' and trim(cfg.vodafone_cash_details) = '' then raise exception 'Vodafone Cash details not configured'; end if;

  area_code := p_shipping->>'governorate';
  select name, delivery_fee into area_name, area_fee from public.spider_store_shipping_areas where code = area_code and active for share;
  if not found then raise exception 'Delivery area unavailable'; end if;

  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'product_id') not in ('number', 'string')
       or jsonb_typeof(item->'quantity') not in ('number', 'string')
       or jsonb_typeof(item->'size') is distinct from 'string'
       or jsonb_typeof(item->'color') is distinct from 'string'
       or coalesce(item->>'product_id', '') !~ '^[1-9][0-9]{0,18}$'
       or coalesce(item->>'quantity', '') !~ '^[1-9][0-9]{0,2}$'
       or (item->>'quantity')::integer > 20
       or length(trim(coalesce(item->>'size', ''))) = 0 or length(item->>'size') > 40
       or length(trim(coalesce(item->>'color', ''))) = 0 or length(item->>'color') > 60 then
      raise exception 'Invalid cart line';
    end if;
  end loop;
  if exists (
    select 1 from jsonb_array_elements(p_items) l(value)
    group by (value->>'product_id')::bigint, value->>'size', value->>'color'
    having sum((value->>'quantity')::integer) > 20
  ) then
    raise exception 'Combined variant quantity exceeds 20';
  end if;

  for pid in select distinct (value->>'product_id')::bigint from jsonb_array_elements(p_items) l(value) order by 1 loop
    select * into p from public.products where id = pid for update;
    if not found or p.price <= 0 or not p.active then raise exception 'Product unavailable'; end if;
  end loop;
  for pid in
    select distinct pv.id
    from jsonb_array_elements(p_items) l(value)
    join public.product_variants pv
      on pv.product_id = (value->>'product_id')::bigint and pv.size = value->>'size' and pv.color = value->>'color' and pv.active
    order by pv.id
  loop
    perform 1 from public.product_variants where id = pid for update;
  end loop;

  if length(coalesce(p_coupon_code, '')) > 64 or (nullif(trim(coalesce(p_coupon_code, '')), '') is not null and trim(p_coupon_code) !~* '^[A-Z0-9_-]{1,64}$') then
    raise exception 'Coupon code format is invalid';
  end if;
  coupon_code := nullif(upper(trim(coalesce(p_coupon_code, ''))), '');
  if coupon_code is not null then
    select c.percent into pct from public.spider_store_coupons c
    where c.code = coupon_code and c.active
      and (c.starts_at is null or c.starts_at <= now())
      and (c.expires_at is null or c.expires_at > now())
    for share;
    if not found then raise exception 'Coupon invalid or expired'; end if;
  end if;

  for item in
    select jsonb_build_object(
      'product_id', (value->>'product_id')::bigint,
      'quantity', sum((value->>'quantity')::integer)::integer,
      'size', value->>'size',
      'color', value->>'color'
    )
    from jsonb_array_elements(p_items) l(value)
    group by (value->>'product_id')::bigint, value->>'size', value->>'color'
    order by (value->>'product_id')::bigint, value->>'size', value->>'color'
  loop
    pid := (item->>'product_id')::bigint;
    qty := (item->>'quantity')::integer;
    sz := item->>'size';
    clr := item->>'color';
    select * into p from public.products where id = pid;
    if not (sz = any(p.sizes)) or not (clr = any(p.colors)) then raise exception 'Product variant unavailable'; end if;
    select * into v from public.product_variants where product_id = pid and size = sz and color = clr and active for update;
    if not found then raise exception 'Variant unavailable'; end if;
    update public.product_variants set stock = stock - qty, updated_at = now() where id = v.id and stock >= qty;
    if not found then raise exception 'Insufficient variant stock'; end if;
    sub := sub + p.price * qty;
    lines := lines || jsonb_build_array(jsonb_build_object(
      'product_id', p.id, 'variant_id', v.id,
      'product', jsonb_build_object(
        'id', p.id, 'name', p.name, 'category', p.category, 'price', p.price, 'old_price', p.old_price,
        'rating', p.rating, 'reviews', p.reviews, 'image', p.image, 'badge', p.badge,
        'description', p.description, 'colors', p.colors, 'sizes', p.sizes
      ),
      'product_name', p.name, 'unit_price', p.price, 'quantity', qty, 'size', sz, 'color', clr, 'image', p.image, 'line_total', p.price * qty
    ));
  end loop;

  disc := round(sub * pct / 100.0, 2);
  ship := case when sub >= cfg.free_shipping_threshold then 0 else coalesce(area_fee, cfg.shipping_fee) end;
  total := sub - disc + ship;
  pay_state := case when p_payment_method = 'cash_on_delivery' then 'unpaid' else 'pending' end;

  insert into public.orders (
    user_id, total, status, shipping, lines, stock_deducted, idempotency_key,
    payment_method, payment_status, subtotal, discount_total, shipping_fee, coupon_code, payment_details, currency_code
  ) values (
    u, total, 'Processing',
    jsonb_build_object(
      'email', trim(p_shipping->>'email'), 'phone', trim(p_shipping->>'phone'),
      'firstName', trim(p_shipping->>'firstName'), 'lastName', trim(p_shipping->>'lastName'),
      'address', trim(p_shipping->>'address'), 'city', trim(p_shipping->>'city'),
      'governorate', area_code, 'governorateName', area_name, 'notes', coalesce(p_shipping->>'notes', '')
    ),
    lines, true, p_idempotency_key, p_payment_method, pay_state, sub, disc, ship, coupon_code,
    case when p_payment_method = 'instapay' then cfg.instapay_details
         when p_payment_method = 'vodafone_cash' then cfg.vodafone_cash_details else null end,
    cfg.currency_code
  ) returning * into o;
  return o;
end;
$function$;

revoke all on function public.create_order(jsonb, jsonb, text, text, uuid) from public, anon, authenticated;
grant execute on function public.create_order(jsonb, jsonb, text, text, uuid) to authenticated;

commit;
