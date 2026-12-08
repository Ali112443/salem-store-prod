-- Atomic stock decrement with stable OUT_OF_STOCK:<variant_id> error code,
-- unambiguous PL/pgSQL variable names, FOR SHARE product locks, and CHECK (stock >= 0).
-- Target: STAGING (apply via Supabase SQL Editor; do not edit applied migrations).

begin;

-- 1. Pre-check for negative stock & idempotently ensure a CHECK (stock >= 0) constraint exists.
--    Staging already has `product_variants_stock_check` with the same condition, so we skip
--    creating a duplicate when ANY equivalent constraint (by name or by definition) exists.
do $$
declare
  v_negative_count bigint;
begin
  -- Fail loudly if existing data violates stock >= 0; never silently mutate inventory.
  select count(*) into v_negative_count
  from public.product_variants
  where stock < 0;

  if v_negative_count > 0 then
    raise exception 'Cannot add stock >= 0 constraint: % row(s) have stock < 0. Fix those rows before applying.', v_negative_count;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.product_variants'::regclass
      and contype = 'c'
      and (
        conname = 'product_variants_stock_nonnegative'
        or pg_get_constraintdef(oid) = 'CHECK ((stock >= 0))'
      )
  ) then
    alter table public.product_variants
      add constraint product_variants_stock_nonnegative check (stock >= 0);
  end if;
end;
$$;

-- 2. Update create_order (exact signature preserved: jsonb, jsonb, text, text, uuid)
create or replace function public.create_order(
  p_items jsonb,
  p_shipping jsonb,
  p_payment_method text,
  p_coupon_code text,
  p_idempotency_key uuid
) returns public.orders language plpgsql security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_email_confirmed_at timestamptz;
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_cfg public.spider_store_settings%rowtype;
  v_coupon public.spider_store_coupons%rowtype;
  v_order public.orders%rowtype;
  v_pid bigint;
  v_vid bigint;
  v_qty integer;
  v_total_qty integer := 0;
  v_size text;
  v_color text;
  v_pct integer := 0;
  v_subtotal numeric(12,2) := 0;
  v_discount numeric(12,2) := 0;
  v_shipping_fee numeric(12,2);
  v_total numeric(12,2);
  v_lines jsonb := '[]'::jsonb;
  v_area_fee numeric(12,2);
  v_area_code text;
  v_area_name text;
  v_pay_state text;
  v_coupon_code text;
  v_pending_count integer;
  v_hourly_count integer;
  v_user_coupon_uses integer;
  v_rows_updated integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_idempotency_key is null then
    raise exception 'Idempotency key required';
  end if;

  -- Serialize concurrent retries for the same (user, idempotency_key)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text || ':' || p_idempotency_key::text, 0));
  select * into v_order
  from public.orders o
  where o.user_id = v_user_id and o.idempotency_key = p_idempotency_key;
  if found then return v_order; end if;

  -- Require confirmed email before ordering
  select u.email_confirmed_at into v_email_confirmed_at
  from auth.users u
  where u.id = v_user_id;
  if v_email_confirmed_at is null then
    raise exception 'Email confirmation required before placing an order' using errcode = '42501';
  end if;

  -- Validate payload structure & size
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50
     or octet_length(p_items::text) > 20000 then
    raise exception 'Cart must contain 1 to 50 reasonably sized lines';
  end if;
  if p_shipping is null or jsonb_typeof(p_shipping) is distinct from 'object'
     or octet_length(p_shipping::text) > 6000 then
    raise exception 'Shipping details invalid';
  end if;

  -- Reject unknown keys in p_shipping
  if exists (
    select 1 from jsonb_object_keys(p_shipping) k
    where k not in ('firstName', 'lastName', 'email', 'phone', 'address', 'city', 'governorate', 'notes')
  ) then
    raise exception 'Unknown shipping fields are not allowed';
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

  -- Load store settings and enforce anti-spam caps
  select * into v_cfg from public.spider_store_settings s where s.id = 1 for share;
  if not found or trim(v_cfg.store_name) = '' or v_cfg.currency_code = '' or v_cfg.shipping_fee is null or v_cfg.free_shipping_threshold is null then
    raise exception 'Store settings are incomplete';
  end if;
  if not (p_payment_method = any(v_cfg.payment_methods)) then
    raise exception 'Payment method not enabled';
  end if;
  if p_payment_method = 'instapay' and trim(v_cfg.instapay_details) = '' then
    raise exception 'InstaPay details not configured';
  end if;
  if p_payment_method = 'vodafone_cash' and trim(v_cfg.vodafone_cash_details) = '' then
    raise exception 'Vodafone Cash details not configured';
  end if;

  -- Serialize per-user order creation to enforce pending & hourly caps safely
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('order_rate:' || v_user_id::text, 0));

  select count(*) into v_pending_count
  from public.orders o
  where o.user_id = v_user_id and o.status = 'Processing' and o.payment_status = 'pending';
  if v_pending_count >= v_cfg.max_pending_orders_per_user then
    raise exception 'Too many pending orders. Complete or cancel an existing order first.';
  end if;

  select count(*) into v_hourly_count
  from public.orders o
  where o.user_id = v_user_id and o.created_at >= now() - interval '1 hour';
  if v_hourly_count >= v_cfg.max_orders_per_hour_per_user then
    raise exception 'Order rate limit exceeded. Please try again later.';
  end if;

  v_area_code := p_shipping->>'governorate';
  select a.name, a.delivery_fee into v_area_name, v_area_fee
  from public.spider_store_shipping_areas a
  where a.code = v_area_code and a.active
  for share;
  if not found then
    raise exception 'Delivery area unavailable';
  end if;

  -- Validate every cart line strictly (reject unknown keys, wrong types, negatives, huge numbers)
  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or exists (select 1 from jsonb_object_keys(v_item) k where k not in ('product_id', 'quantity', 'size', 'color'))
       or jsonb_typeof(v_item->'product_id') not in ('number', 'string')
       or jsonb_typeof(v_item->'quantity') not in ('number', 'string')
       or jsonb_typeof(v_item->'size') is distinct from 'string'
       or jsonb_typeof(v_item->'color') is distinct from 'string'
       or coalesce(v_item->>'product_id', '') !~ '^[1-9][0-9]{0,18}$'
       or coalesce(v_item->>'quantity', '') !~ '^[1-9][0-9]{0,2}$'
       or (v_item->>'quantity')::integer > 20
       or length(trim(coalesce(v_item->>'size', ''))) = 0 or length(v_item->>'size') > 40
       or length(trim(coalesce(v_item->>'color', ''))) = 0 or length(v_item->>'color') > 60 then
      raise exception 'Invalid cart line';
    end if;
    v_total_qty := v_total_qty + (v_item->>'quantity')::integer;
  end loop;

  if v_total_qty < 1 or v_total_qty > 100 then
    raise exception 'Total cart quantity must be between 1 and 100';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) l(value)
    group by (value->>'product_id')::bigint, value->>'size', value->>'color'
    having sum((value->>'quantity')::integer) > 20
  ) then
    raise exception 'Combined variant quantity exceeds 20';
  end if;

  -- Deterministic lock order on products (FOR SHARE) and variants (FOR UPDATE) to prevent deadlocks.
  -- Trade-off: FOR SHARE keeps the product row (price, active, sizes, colors) stable during checkout
  -- without serializing concurrent orders for different variants of the same product; an admin
  -- updating a product's price/status waits for active checkouts to finish.
  for v_pid in select distinct (value->>'product_id')::bigint from jsonb_array_elements(p_items) l(value) order by 1 loop
    select * into v_product from public.products prod where prod.id = v_pid for share;
    if not found or v_product.price <= 0 or not v_product.active then
      raise exception 'Product unavailable';
    end if;
  end loop;

  for v_vid in
    select distinct pv.id
    from jsonb_array_elements(p_items) l(value)
    join public.product_variants pv
      on pv.product_id = (value->>'product_id')::bigint
     and pv.size = value->>'size'
     and pv.color = value->>'color'
     and pv.active
    order by pv.id
  loop
    perform 1 from public.product_variants pv where pv.id = v_vid for update;
  end loop;

  -- Deduct stock atomically and compute subtotal
  for v_item in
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
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := (v_item->>'quantity')::integer;
    v_size := v_item->>'size';
    v_color := v_item->>'color';

    select * into v_product from public.products prod where prod.id = v_pid;
    if not (v_size = any(v_product.sizes)) or not (v_color = any(v_product.colors)) then
      raise exception 'Product variant unavailable';
    end if;

    select * into v_variant
    from public.product_variants pv
    where pv.product_id = v_pid and pv.size = v_size and pv.color = v_color and pv.active
    for update;
    if not found then
      raise exception 'Variant unavailable';
    end if;

    update public.product_variants pv
    set stock = pv.stock - v_qty, updated_at = now()
    where pv.id = v_variant.id and pv.stock >= v_qty;
    get diagnostics v_rows_updated = row_count;
    if v_rows_updated = 0 then
      raise exception 'OUT_OF_STOCK:%', v_variant.id;
    end if;

    v_subtotal := round(v_subtotal + round(v_product.price * v_qty, 2), 2);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'variant_id', v_variant.id,
      'product', jsonb_build_object(
        'id', v_product.id, 'name', v_product.name, 'category', v_product.category,
        'price', v_product.price, 'old_price', v_product.old_price,
        'rating', v_product.rating, 'reviews', v_product.reviews, 'image', v_product.image,
        'badge', v_product.badge, 'description', v_product.description,
        'colors', v_product.colors, 'sizes', v_product.sizes
      ),
      'product_name', v_product.name,
      'unit_price', v_product.price,
      'quantity', v_qty,
      'size', v_size,
      'color', v_color,
      'image', v_product.image,
      'line_total', round(v_product.price * v_qty, 2)
    ));
  end loop;

  -- Coupon validation & atomic lock (after subtotal is known for min_subtotal check)
  if length(coalesce(p_coupon_code, '')) > 64
     or (nullif(trim(coalesce(p_coupon_code, '')), '') is not null and trim(p_coupon_code) !~* '^[A-Z0-9_-]{1,64}$') then
    raise exception 'Coupon code format is invalid';
  end if;
  v_coupon_code := nullif(upper(trim(coalesce(p_coupon_code, ''))), '');

  if v_coupon_code is not null then
    select * into v_coupon
    from public.spider_store_coupons sc
    where sc.code = v_coupon_code
      and sc.active
      and (sc.starts_at is null or sc.starts_at <= now())
      and (sc.expires_at is null or sc.expires_at > now())
    for update;
    if not found then
      raise exception 'Coupon invalid or expired';
    end if;
    if v_subtotal < v_coupon.min_subtotal then
      raise exception 'Order subtotal does not meet coupon minimum';
    end if;
    if v_coupon.max_uses is not null and v_coupon.used_count >= v_coupon.max_uses then
      raise exception 'Coupon usage limit reached';
    end if;
    select count(*) into v_user_coupon_uses
    from public.coupon_redemptions cr
    where cr.coupon_code = v_coupon.code and cr.user_id = v_user_id;
    if v_user_coupon_uses >= v_coupon.max_uses_per_user then
      raise exception 'You have already reached the usage limit for this coupon';
    end if;
    v_pct := v_coupon.percent;
  end if;

  v_discount := least(v_subtotal, round(v_subtotal * v_pct / 100.0, 2));
  v_shipping_fee := round(case when v_subtotal >= v_cfg.free_shipping_threshold then 0 else coalesce(v_area_fee, v_cfg.shipping_fee) end, 2);
  v_total := round(v_subtotal - v_discount + v_shipping_fee, 2);

  if v_total < v_cfg.min_order_total or v_total > v_cfg.max_order_total then
    raise exception 'Order total is outside allowed store limits';
  end if;

  v_pay_state := 'pending';

  insert into public.orders (
    user_id, total, status, shipping, lines, stock_deducted, idempotency_key,
    payment_method, payment_status, subtotal, discount_total, shipping_fee, coupon_code, payment_details, currency_code
  ) values (
    v_user_id, v_total, 'Processing',
    jsonb_build_object(
      'email', trim(p_shipping->>'email'), 'phone', trim(p_shipping->>'phone'),
      'firstName', trim(p_shipping->>'firstName'), 'lastName', trim(p_shipping->>'lastName'),
      'address', trim(p_shipping->>'address'), 'city', trim(p_shipping->>'city'),
      'governorate', v_area_code, 'governorateName', v_area_name, 'notes', coalesce(p_shipping->>'notes', '')
    ),
    v_lines, true, p_idempotency_key, p_payment_method, v_pay_state, v_subtotal, v_discount, v_shipping_fee, v_coupon_code,
    case when p_payment_method = 'instapay' then v_cfg.instapay_details
         when p_payment_method = 'vodafone_cash' then v_cfg.vodafone_cash_details else null end,
    v_cfg.currency_code
  ) returning * into v_order;

  if v_coupon_code is not null then
    update public.spider_store_coupons sc
    set used_count = sc.used_count + 1
    where sc.code = v_coupon_code;

    insert into public.coupon_redemptions (coupon_code, user_id, order_id)
    values (v_coupon_code, v_user_id, v_order.id);
  end if;

  return v_order;
end;
$function$;

revoke all on function public.create_order(jsonb, jsonb, text, text, uuid) from public, anon, authenticated;
grant execute on function public.create_order(jsonb, jsonb, text, text, uuid) to authenticated;

commit;

-- Verification query (run manually after applying to confirm single signature & proacl):
-- select
--   n.nspname as schema_name,
--   p.proname as function_name,
--   pg_get_function_identity_arguments(p.oid) as identity_args,
--   p.proacl
-- from pg_proc p
-- join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public' and p.proname = 'create_order';
--
-- And confirm only ONE stock >= 0 check exists:
-- select conname, pg_get_constraintdef(oid) from pg_constraint
-- where conrelid = 'public.product_variants'::regclass and contype = 'c';