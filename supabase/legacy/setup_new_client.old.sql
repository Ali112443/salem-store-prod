-- ============================================================================
-- Spider Store — Single Idempotent New-Client Setup Script
-- Generated directly from supabase/migrations/ (single source of truth)
-- Run once in Supabase SQL Editor on a brand-new empty Supabase project.
-- ============================================================================

-- >>> BEGIN MIGRATION: 20261122000100_initial_schema.sql <<<
-- Reusable baseline for a completely fresh Supabase project.
-- No client-specific branding, currency, shipping values, coupons, or users are seeded here.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role text not null default 'customer'
    check (role in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text not null default '',
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id bigint generated always as identity primary key,
  category_id bigint not null references public.categories (id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 200),
  price numeric(12, 2) not null check (price > 0),
  old_price numeric(12, 2) check (old_price is null or old_price > price),
  rating numeric(3, 2) not null default 0 check (rating between 0 and 5),
  reviews integer not null default 0 check (reviews >= 0),
  image text not null check (length(trim(image)) > 0),
  badge text,
  description text not null default '',
  colors text[] not null check (cardinality(colors) > 0 and array_position(colors, '') is null),
  sizes text[] not null check (cardinality(sizes) > 0 and array_position(sizes, '') is null),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.coupons (
  id bigint generated always as identity primary key,
  code text not null unique check (code = upper(trim(code)) and code ~ '^[A-Z0-9_-]{1,64}$'),
  percent integer not null check (percent between 1 and 100),
  active boolean not null default true,
  starts_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at is null or starts_at is null or expires_at > starts_at)
);

-- One row per independent client project. Public columns contain display values only;
-- provider secrets belong in Supabase Edge Function secrets or Vault.
create table public.settings (
  id smallint primary key default 1 check (id = 1),
  store_name text not null check (length(trim(store_name)) between 1 and 120),
  logo_path text,
  primary_color text not null check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  accent_color text not null check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  background_color text not null check (background_color ~ '^#[0-9A-Fa-f]{6}$'),
  text_color text not null check (text_color ~ '^#[0-9A-Fa-f]{6}$'),
  contact_email text,
  contact_phone text,
  whatsapp_number text,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  shipping_fee numeric(12, 2) not null check (shipping_fee >= 0),
  free_shipping_threshold numeric(12, 2) check (free_shipping_threshold is null or free_shipping_threshold >= 0),
  payment_methods jsonb not null default '[]'::jsonb check (jsonb_typeof(payment_methods) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.orders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  coupon_id bigint references public.coupons (id) on delete set null,
  coupon_code text,
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  discount_total numeric(12, 2) not null default 0 check (discount_total >= 0 and discount_total <= subtotal),
  shipping_total numeric(12, 2) not null check (shipping_total >= 0),
  total numeric(12, 2) not null check (total = subtotal - discount_total + shipping_total),
  status text not null default 'processing'
    check (status in ('processing', 'shipped', 'delivered', 'cancelled')),
  shipping_details jsonb not null check (jsonb_typeof(shipping_details) = 'object'),
  payment_method text not null check (length(trim(payment_method)) between 1 and 80),
  stock_deducted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders (id) on delete cascade,
  product_id bigint not null references public.products (id) on delete restrict,
  product_name text not null,
  unit_price numeric(12, 2) not null check (unit_price > 0),
  quantity integer not null check (quantity between 1 and 20),
  size text not null check (length(trim(size)) > 0),
  color text not null check (length(trim(color)) > 0),
  image text not null,
  line_total numeric(12, 2) not null check (line_total = unit_price * quantity),
  created_at timestamptz not null default now()
);

create table public.product_reviews (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.products (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  rating integer not null check (rating between 1 and 5),
  title text not null default '' check (length(title) <= 160),
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, user_id)
);

create index products_category_active_idx on public.products (category_id, id) where active;
create index products_active_created_idx on public.products (created_at desc) where active;
create index coupons_active_code_idx on public.coupons (code) where active;
create index orders_user_created_idx on public.orders (user_id, created_at desc);
create index orders_status_created_idx on public.orders (status, created_at desc);
create index order_items_order_idx on public.order_items (order_id, id);
create index order_items_product_idx on public.order_items (product_id);
create index product_reviews_product_created_idx on public.product_reviews (product_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.coupons enable row level security;
alter table public.settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.product_reviews enable row level security;
-- >>> END MIGRATION: 20261122000100_initial_schema.sql <<<

-- >>> BEGIN MIGRATION: 20261122000200_security_and_business_logic.sql <<<
-- RLS helpers, authentication profile trigger, admin role management,
-- reviews, order status/cancellation rules, and server-authoritative checkout.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$function$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''));
  return new;
end;
$function$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger categories_set_updated_at before update on public.categories
  for each row execute function public.set_updated_at();
create trigger products_set_updated_at before update on public.products
  for each row execute function public.set_updated_at();
create trigger coupons_set_updated_at before update on public.coupons
  for each row execute function public.set_updated_at();
create trigger settings_set_updated_at before update on public.settings
  for each row execute function public.set_updated_at();
create trigger orders_set_updated_at before update on public.orders
  for each row execute function public.set_updated_at();
create trigger product_reviews_set_updated_at before update on public.product_reviews
  for each row execute function public.set_updated_at();

create or replace function public.admin_set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_existing_role text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('customer', 'admin') then
    raise exception 'Unsupported profile role';
  end if;

  -- Serialize role changes so concurrent demotions cannot remove the last admin.
  perform pg_catalog.pg_advisory_xact_lock(18421, 1);
  select role into v_existing_role
  from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Profile not found';
  end if;
  if v_existing_role = 'admin' and p_role <> 'admin'
     and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'The last administrator cannot be demoted';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
end;
$function$;

create or replace function public.has_delivered_purchase(p_product_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null and exists (
    select 1
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    where o.user_id = auth.uid()
      and o.status = 'delivered'
      and oi.product_id = p_product_id
  );
$function$;

create or replace function public.attach_review_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_display_name text;
begin
  new.user_id := auth.uid();
  select nullif(trim(display_name), '') into v_display_name
  from public.profiles where id = new.user_id;
  new.display_name := coalesce(v_display_name, 'Customer');
  return new;
end;
$function$;

create trigger product_reviews_attach_author
  before insert on public.product_reviews
  for each row execute function public.attach_review_author();

create or replace function public.refresh_product_review_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_product_id bigint;
begin
  if tg_op = 'DELETE' then
    v_product_id := old.product_id;
  else
    v_product_id := new.product_id;
  end if;

  -- Serialize aggregate refreshes for one product. The following SELECT gets
  -- a fresh READ COMMITTED snapshot after any concurrent review writer commits.
  perform 1 from public.products p where p.id = v_product_id for update;
  update public.products p
  set rating = coalesce((select round(avg(r.rating)::numeric, 2)
                         from public.product_reviews r where r.product_id = v_product_id), 0),
      reviews = (select count(*)::integer
                 from public.product_reviews r where r.product_id = v_product_id)
  where p.id = v_product_id;

  if tg_op = 'UPDATE' and old.product_id is distinct from new.product_id then
    update public.products p
    set rating = coalesce((select round(avg(r.rating)::numeric, 2)
                           from public.product_reviews r where r.product_id = old.product_id), 0),
        reviews = (select count(*)::integer
                   from public.product_reviews r where r.product_id = old.product_id)
    where p.id = old.product_id;
  end if;
  return null;
end;
$function$;

create trigger product_reviews_refresh_stats
  after insert or update or delete on public.product_reviews
  for each row execute function public.refresh_product_review_stats();

create or replace function public.enforce_order_update()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_product_id bigint;
  v_quantity integer;
  v_stock integer;
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.coupon_id is distinct from old.coupon_id
     or new.coupon_code is distinct from old.coupon_code
     or new.subtotal is distinct from old.subtotal
     or new.discount_total is distinct from old.discount_total
     or new.shipping_total is distinct from old.shipping_total
     or new.total is distinct from old.total
     or new.shipping_details is distinct from old.shipping_details
     or new.payment_method is distinct from old.payment_method
     or new.created_at is distinct from old.created_at then
    raise exception 'Only order status changes are allowed';
  end if;

  if new.stock_deducted is distinct from old.stock_deducted
     and not (old.status <> 'cancelled' and new.status = 'cancelled'
              and old.stock_deducted and not new.stock_deducted) then
    raise exception 'Stock state is managed by the database';
  end if;

  if new.status is distinct from old.status and not (
    (old.status = 'processing' and new.status in ('shipped', 'cancelled'))
    or (old.status = 'shipped' and new.status in ('delivered', 'cancelled'))
  ) then
    raise exception 'Invalid order status transition';
  end if;

  if new.status = 'cancelled' and old.status <> 'cancelled' and old.stock_deducted then
    -- Product locks are acquired in ascending ID order. The order status and
    -- all stock increments commit or roll back in the same transaction.
    for v_product_id in
      select oi.product_id
      from public.order_items oi
      where oi.order_id = old.id
      group by oi.product_id
      order by oi.product_id
    loop
      select sum(oi.quantity)::integer into v_quantity
      from public.order_items oi
      where oi.order_id = old.id and oi.product_id = v_product_id;

      update public.products
      set stock = stock + v_quantity
      where id = v_product_id
      returning stock into v_stock;
      if not found then
        raise exception 'Cannot restore stock for missing product %', v_product_id;
      end if;
    end loop;
    new.stock_deducted := false;
  end if;

  return new;
end;
$function$;

create trigger orders_enforce_update
  before update on public.orders
  for each row execute function public.enforce_order_update();

create or replace function public.create_order(
  p_items jsonb,
  p_shipping_details jsonb,
  p_payment_method text,
  p_coupon_code text default null
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_item jsonb;
  v_product public.products%rowtype;
  v_settings public.settings%rowtype;
  v_order public.orders%rowtype;
  v_coupon_id bigint;
  v_coupon_code text;
  v_coupon_percent integer;
  v_product_id bigint;
  v_quantity integer;
  v_size text;
  v_color text;
  v_stock integer;
  v_subtotal numeric(12, 2) := 0;
  v_discount_total numeric(12, 2) := 0;
  v_shipping_total numeric(12, 2);
  v_total numeric(12, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Cart must be a JSON array';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'Cart must contain at least one item';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'Cart cannot contain more than 50 lines';
  end if;
  if p_shipping_details is null
     or jsonb_typeof(p_shipping_details) is distinct from 'object' then
    raise exception 'Shipping details are required';
  end if;
  if octet_length(p_shipping_details::text) > 10000 then
    raise exception 'Shipping details are too large';
  end if;
  if coalesce(trim(p_shipping_details->>'first_name'), '') = ''
     or coalesce(trim(p_shipping_details->>'last_name'), '') = ''
     or coalesce(trim(p_shipping_details->>'phone'), '') = ''
     or coalesce(trim(p_shipping_details->>'address'), '') = ''
     or coalesce(trim(p_shipping_details->>'city'), '') = ''
     or coalesce(trim(p_shipping_details->>'region'), '') = '' then
    raise exception 'Complete the required shipping details';
  end if;
  if p_payment_method is null or length(trim(p_payment_method)) = 0 then
    raise exception 'Choose an enabled payment method';
  end if;

  select * into v_settings from public.settings where id = 1;
  if not found then
    raise exception 'Store settings have not been configured';
  end if;
  if not exists (
    select 1
    from jsonb_array_elements(v_settings.payment_methods) as method(value)
    where value->>'code' = p_payment_method
      and value->'enabled' = 'true'::jsonb
  ) then
    raise exception 'Payment method is not enabled';
  end if;

  -- Validate raw lines before casts used for grouping and locking.
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or coalesce(v_item->>'product_id', '') = ''
       or coalesce(v_item->>'quantity', '') = ''
       or coalesce(trim(v_item->>'size'), '') = ''
       or coalesce(trim(v_item->>'color'), '') = '' then
      raise exception 'Each cart line needs product_id, quantity, size and color';
    end if;
    v_product_id := (v_item->>'product_id')::bigint;
    v_quantity := (v_item->>'quantity')::integer;
    if v_product_id <= 0 or v_quantity < 1 or v_quantity > 20 then
      raise exception 'Product IDs must be positive and line quantities must be 1..20';
    end if;
  end loop;

  -- Duplicate variants are combined; splitting a line cannot bypass the limit.
  if exists (
    select 1
    from jsonb_array_elements(p_items) as line(value)
    group by (value->>'product_id')::bigint, value->>'size', value->>'color'
    having sum((value->>'quantity')::integer) > 20
  ) then
    raise exception 'Combined quantity per product, size and color must be at most 20';
  end if;

  -- Acquire product locks in stable ID order to avoid cart-order deadlocks.
  for v_product_id in
    select distinct (value->>'product_id')::bigint
    from jsonb_array_elements(p_items) as line(value)
    order by 1
  loop
    select * into v_product
    from public.products
    where id = v_product_id and active
    for update;
    if not found then
      raise exception 'Product % is unavailable', v_product_id;
    end if;
  end loop;

  if nullif(trim(coalesce(p_coupon_code, '')), '') is not null then
    v_coupon_code := upper(trim(p_coupon_code));
    select id, percent into v_coupon_id, v_coupon_percent
    from public.coupons
    where code = v_coupon_code and active
      and (starts_at is null or starts_at <= now())
      and (expires_at is null or expires_at > now())
    for share;
    if not found then
      raise exception 'Coupon is invalid, inactive, or expired';
    end if;
  end if;

  for v_item in
    select jsonb_build_object(
      'product_id', (value->>'product_id')::bigint,
      'quantity', sum((value->>'quantity')::integer)::integer,
      'size', value->>'size',
      'color', value->>'color'
    )
    from jsonb_array_elements(p_items) as line(value)
    group by (value->>'product_id')::bigint, value->>'size', value->>'color'
    order by (value->>'product_id')::bigint, value->>'size', value->>'color'
  loop
    v_product_id := (v_item->>'product_id')::bigint;
    v_quantity := (v_item->>'quantity')::integer;
    v_size := v_item->>'size';
    v_color := v_item->>'color';

    select * into v_product from public.products
    where id = v_product_id and active;
    if not found then
      raise exception 'Product % is unavailable', v_product_id;
    end if;
    if not (v_size = any(v_product.sizes)) then
      raise exception 'Invalid size for product %', v_product_id;
    end if;
    if not (v_color = any(v_product.colors)) then
      raise exception 'Invalid color for product %', v_product_id;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product_id and active and stock >= v_quantity
    returning stock into v_stock;
    if not found then
      raise exception 'Insufficient stock for product %', v_product_id;
    end if;

    v_subtotal := v_subtotal + (v_product.price * v_quantity);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'product_name', v_product.name,
      'unit_price', v_product.price,
      'quantity', v_quantity,
      'size', v_size,
      'color', v_color,
      'image', v_product.image,
      'line_total', v_product.price * v_quantity
    ));
  end loop;

  if v_coupon_id is not null then
    v_discount_total := round(v_subtotal * v_coupon_percent / 100.0, 2);
  end if;
  -- Shipping threshold uses the pre-discount subtotal; NULL means no free shipping.
  if v_settings.free_shipping_threshold is not null
     and v_subtotal >= v_settings.free_shipping_threshold then
    v_shipping_total := 0;
  else
    v_shipping_total := v_settings.shipping_fee;
  end if;
  v_total := v_subtotal - v_discount_total + v_shipping_total;

  insert into public.orders (
    user_id, coupon_id, coupon_code, subtotal, discount_total,
    shipping_total, total, status, shipping_details, payment_method, stock_deducted
  ) values (
    v_user_id, v_coupon_id, v_coupon_code, v_subtotal, v_discount_total,
    v_shipping_total, v_total, 'processing', p_shipping_details,
    p_payment_method, true
  ) returning * into v_order;

  insert into public.order_items (
    order_id, product_id, product_name, unit_price, quantity,
    size, color, image, line_total
  )
  select v_order.id,
         (line.value->>'product_id')::bigint,
         line.value->>'product_name',
         (line.value->>'unit_price')::numeric,
         (line.value->>'quantity')::integer,
         line.value->>'size',
         line.value->>'color',
         line.value->>'image',
         (line.value->>'line_total')::numeric
  from jsonb_array_elements(v_lines) as line(value);

  return v_order;
end;
$function$;

-- Explicit function ACLs; internal trigger functions cannot be called as RPCs.
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin;
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.admin_set_user_role(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;
revoke all on function public.has_delivered_purchase(bigint) from public, anon, authenticated;
grant execute on function public.has_delivered_purchase(bigint) to authenticated;
revoke all on function public.attach_review_author() from public, anon, authenticated;
revoke all on function public.refresh_product_review_stats() from public, anon, authenticated;
revoke all on function public.enforce_order_update() from public, anon, authenticated;
revoke all on function public.create_order(jsonb, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.create_order(jsonb, jsonb, text, text) to authenticated;

-- RLS: public catalog/configuration; customer data stays private.
create policy profiles_read_self_or_admin on public.profiles
  for select to authenticated using (id = (select auth.uid()) or public.is_admin());
create policy profiles_update_self on public.profiles
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy categories_public_active on public.categories
  for select to anon using (active);
create policy categories_authenticated_read on public.categories
  for select to authenticated using (active or public.is_admin());
create policy categories_admin_manage on public.categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy products_public_active on public.products
  for select to anon using (active);
create policy products_authenticated_read on public.products
  for select to authenticated using (active or public.is_admin());
create policy products_admin_manage on public.products
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy coupons_admin_manage on public.coupons
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy settings_public_read on public.settings
  for select to anon, authenticated using (true);
create policy settings_admin_manage on public.settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy orders_read_self_or_admin on public.orders
  for select to authenticated using (user_id = (select auth.uid()) or public.is_admin());
create policy orders_admin_update on public.orders
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy order_items_read_own_orders on public.order_items
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and (o.user_id = (select auth.uid()) or public.is_admin())
    )
  );

create policy reviews_public_read on public.product_reviews
  for select to anon, authenticated using (true);
create policy reviews_verified_insert on public.product_reviews
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.has_delivered_purchase(product_id));
create policy reviews_owner_update on public.product_reviews
  for update to authenticated
  using (user_id = (select auth.uid()) and public.has_delivered_purchase(product_id))
  with check (user_id = (select auth.uid()) and public.has_delivered_purchase(product_id));
create policy reviews_owner_or_admin_delete on public.product_reviews
  for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

-- Remove any inherited/default client grants, then grant the minimum API surface.
revoke all on table public.profiles, public.categories, public.products,
  public.coupons, public.settings, public.orders, public.order_items,
  public.product_reviews from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

grant select on public.categories, public.products, public.settings to anon;
grant select on public.profiles, public.categories, public.products,
  public.coupons, public.settings, public.orders, public.order_items to authenticated;
grant select (id, product_id, display_name, rating, title, body, created_at, updated_at)
  on public.product_reviews to anon, authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert (name, slug, description, active, sort_order),
  update (name, slug, description, active, sort_order), delete
  on public.categories to authenticated;
grant insert (category_id, name, price, old_price, image, badge, description,
  colors, sizes, stock, active),
  update (category_id, name, price, old_price, image, badge, description,
  colors, sizes, stock, active), delete
  on public.products to authenticated;
grant insert (code, percent, active, starts_at, expires_at),
  update (code, percent, active, starts_at, expires_at), delete
  on public.coupons to authenticated;
grant insert (store_name, logo_path, primary_color, accent_color,
  background_color, text_color, contact_email, contact_phone, whatsapp_number,
  currency_code, shipping_fee, free_shipping_threshold, payment_methods),
  update (store_name, logo_path, primary_color, accent_color,
  background_color, text_color, contact_email, contact_phone, whatsapp_number,
  currency_code, shipping_fee, free_shipping_threshold, payment_methods)
  on public.settings to authenticated;
grant update on public.orders to authenticated;
grant insert (product_id, rating, title, body), update (rating, title, body), delete
  on public.product_reviews to authenticated;

-- Direct client inserts/updates/deletes to orders and order_items remain revoked.
-- >>> END MIGRATION: 20261122000200_security_and_business_logic.sql <<<

-- >>> BEGIN MIGRATION: 20261122000300_storage.sql <<<
-- Product images are public to read. Only database admins can create, replace, or delete objects.
-- The bucket enforces the same media limits as the browser should enforce later.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']::text[]
)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists product_images_public_read on storage.objects;
create policy product_images_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'product-images');

drop policy if exists product_images_admin_upload on storage.objects;
create policy product_images_admin_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists product_images_admin_update on storage.objects;
create policy product_images_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists product_images_admin_delete on storage.objects;
create policy product_images_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'product-images' and public.is_admin());
-- >>> END MIGRATION: 20261122000300_storage.sql <<<

-- >>> BEGIN MIGRATION: 20261129000100_phase1_money_and_order_hardening.sql <<<
-- Phase 1: Money, Order, Coupon, Anti-Spam, and Audit Log Hardening
-- Target: STAGING (apply via Supabase SQL Editor after review)
begin;

-- ============================================================================
-- 1. Store settings: configurable order limits, anti-spam caps, expiry window
-- ============================================================================
alter table public.spider_store_settings
  add column if not exists min_order_total numeric(12,2) not null default 0,
  add column if not exists max_order_total numeric(12,2) not null default 100000,
  add column if not exists max_pending_orders_per_user integer not null default 3,
  add column if not exists max_orders_per_hour_per_user integer not null default 5,
  add column if not exists unpaid_order_expiry_minutes integer not null default 1440;

alter table public.spider_store_settings
  drop constraint if exists spider_store_settings_min_order_total_check,
  drop constraint if exists spider_store_settings_max_order_total_check,
  drop constraint if exists spider_store_settings_order_total_bounds_check,
  drop constraint if exists spider_store_settings_max_pending_orders_check,
  drop constraint if exists spider_store_settings_max_orders_per_hour_check,
  drop constraint if exists spider_store_settings_unpaid_expiry_check;

alter table public.spider_store_settings
  add constraint spider_store_settings_min_order_total_check check (min_order_total >= 0),
  add constraint spider_store_settings_max_order_total_check check (max_order_total > 0),
  add constraint spider_store_settings_order_total_bounds_check check (max_order_total >= min_order_total),
  add constraint spider_store_settings_max_pending_orders_check check (max_pending_orders_per_user between 1 and 100),
  add constraint spider_store_settings_max_orders_per_hour_check check (max_orders_per_hour_per_user between 1 and 100),
  add constraint spider_store_settings_unpaid_expiry_check check (unpaid_order_expiry_minutes between 15 and 43200);

grant select(min_order_total, max_order_total) on public.spider_store_settings to anon;

-- ============================================================================
-- 2. Coupons: min_subtotal, max_uses, max_uses_per_user, used_count & redemptions
-- ============================================================================
alter table public.spider_store_coupons
  add column if not exists min_subtotal numeric(12,2) not null default 0,
  add column if not exists max_uses integer,
  add column if not exists max_uses_per_user integer not null default 1,
  add column if not exists used_count integer not null default 0;

alter table public.spider_store_coupons
  drop constraint if exists spider_store_coupons_min_subtotal_check,
  drop constraint if exists spider_store_coupons_max_uses_check,
  drop constraint if exists spider_store_coupons_max_uses_per_user_check,
  drop constraint if exists spider_store_coupons_used_count_check;

alter table public.spider_store_coupons
  add constraint spider_store_coupons_min_subtotal_check check (min_subtotal >= 0),
  add constraint spider_store_coupons_max_uses_check check (max_uses is null or max_uses >= 1),
  add constraint spider_store_coupons_max_uses_per_user_check check (max_uses_per_user >= 1),
  add constraint spider_store_coupons_used_count_check check (used_count >= 0);

create table if not exists public.coupon_redemptions (
  id bigint generated by default as identity primary key,
  coupon_code text not null references public.spider_store_coupons(code) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  order_id bigint not null references public.orders(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  unique (order_id)
);

create index if not exists coupon_redemptions_code_user_idx
  on public.coupon_redemptions(coupon_code, user_id);

alter table public.coupon_redemptions enable row level security;

drop policy if exists coupon_redemptions_read_own_or_admin on public.coupon_redemptions;
create policy coupon_redemptions_read_own_or_admin on public.coupon_redemptions
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.coupon_redemptions from public, anon, authenticated;
grant select on public.coupon_redemptions to authenticated;

-- ============================================================================
-- 3. Orders: safely migrate payment_status to ('pending', 'confirmed', 'failed')
--    and tighten column-level UPDATE grants
-- ============================================================================
alter table public.orders drop constraint if exists orders_payment_status_check;

update public.orders
set payment_status = case
  when payment_status = 'manually_confirmed' then 'confirmed'
  when payment_status = 'unpaid' then 'pending'
  when payment_status in ('pending', 'confirmed', 'failed') then payment_status
  when payment_status is not null then 'pending'
  else null
end
where payment_status is not null
  and payment_status not in ('pending', 'confirmed', 'failed');

alter table public.orders
  add constraint orders_payment_status_check
  check (payment_status is null or payment_status in ('pending', 'confirmed', 'failed'));

-- Revoke broad UPDATE on orders and grant UPDATE only on status & payment_status
revoke insert, update, delete on public.orders from public, anon, authenticated;
grant update(status, payment_status) on public.orders to authenticated;

-- ============================================================================
-- 4. Order Transition Trigger: enforce payment confirmation before shipping/delivery
-- ============================================================================
create or replace function public.enforce_order_transitions()
returns trigger language plpgsql set search_path = ''
as $function$
declare
  l jsonb;
  vid bigint;
  qty integer;
begin
  if (to_jsonb(new) - 'status' - 'stock_deducted' - 'payment_status' - 'updated_at')
     is distinct from (to_jsonb(old) - 'status' - 'stock_deducted' - 'payment_status' - 'updated_at') then
    raise exception 'Only status/payment transitions are editable';
  end if;

  if new.stock_deducted is distinct from old.stock_deducted
     and not (old.status <> 'Cancelled' and new.status = 'Cancelled' and old.stock_deducted and not new.stock_deducted) then
    raise exception 'Stock flag controlled by cancellation';
  end if;

  if new.payment_status is distinct from old.payment_status
     and not ((old.payment_status = 'pending' and new.payment_status in ('confirmed', 'failed'))
       or (old.payment_status = 'failed' and new.payment_status = 'confirmed')) then
    raise exception 'Invalid payment transition';
  end if;

  if new.status is distinct from old.status
     and not ((old.status = 'Processing' and new.status in ('Shipped', 'Cancelled'))
       or (old.status = 'Shipped' and new.status = 'Delivered')) then
    raise exception 'Invalid order transition';
  end if;

  if new.status in ('Shipped', 'Delivered')
     and coalesce(old.payment_method, '') <> 'cash_on_delivery'
     and coalesce(new.payment_status, '') <> 'confirmed' then
    raise exception 'Payment must be confirmed before shipment or delivery';
  end if;

  if new.status = 'Cancelled' and old.status <> 'Cancelled' and old.payment_status = 'pending' then
    new.payment_status := 'failed';
  end if;

  if new.status = 'Cancelled' and old.status <> 'Cancelled' and old.stock_deducted then
    if jsonb_typeof(old.lines) is distinct from 'array' or jsonb_array_length(old.lines) = 0 then
      raise exception 'Invalid order lines; cannot restore stock';
    end if;
    for l in select value from jsonb_array_elements(old.lines) loop
      qty := (l->>'quantity')::integer;
      vid := nullif(l->>'variant_id', '')::bigint;
      if qty is null or qty < 1 then raise exception 'Malformed order line'; end if;
      if vid is null then
        select id into vid from public.product_variants
        where product_id = coalesce(l->>'product_id', l#>>'{product,id}')::bigint
          and size = l->>'size' and color = l->>'color' for update;
      end if;
      if vid is null then raise exception 'Cannot map order variant'; end if;
      update public.product_variants set stock = stock + qty, updated_at = now() where id = vid;
      if not found then raise exception 'Variant missing during stock restoration'; end if;
    end loop;
    new.stock_deducted := false;
  end if;

  return new;
end;
$function$;
revoke all on function public.enforce_order_transitions() from public, anon, authenticated;

-- ============================================================================
-- 5. Hardened create_order RPC
-- ============================================================================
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
  v_email_confirmed_at timestamptz;
  item jsonb;
  p public.products%rowtype;
  v public.product_variants%rowtype;
  cfg public.spider_store_settings%rowtype;
  c public.spider_store_coupons%rowtype;
  o public.orders%rowtype;
  pid bigint;
  qty integer;
  total_qty integer := 0;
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
  v_pending_count integer;
  v_hourly_count integer;
  v_user_coupon_uses integer;
begin
  if u is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_idempotency_key is null then
    raise exception 'Idempotency key required';
  end if;

  -- Serialize concurrent retries for the same (user, idempotency_key)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text || ':' || p_idempotency_key::text, 0));
  select * into o from public.orders where user_id = u and idempotency_key = p_idempotency_key;
  if found then return o; end if;

  -- Require confirmed email before ordering
  select email_confirmed_at into v_email_confirmed_at from auth.users where id = u;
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
  select * into cfg from public.spider_store_settings where id = 1 for share;
  if not found or trim(cfg.store_name) = '' or cfg.currency_code = '' or cfg.shipping_fee is null or cfg.free_shipping_threshold is null then
    raise exception 'Store settings are incomplete';
  end if;
  if not (p_payment_method = any(cfg.payment_methods)) then
    raise exception 'Payment method not enabled';
  end if;
  if p_payment_method = 'instapay' and trim(cfg.instapay_details) = '' then
    raise exception 'InstaPay details not configured';
  end if;
  if p_payment_method = 'vodafone_cash' and trim(cfg.vodafone_cash_details) = '' then
    raise exception 'Vodafone Cash details not configured';
  end if;

  -- Serialize per-user order creation to enforce pending & hourly caps safely
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('order_rate:' || u::text, 0));

  select count(*) into v_pending_count
  from public.orders
  where user_id = u and status = 'Processing' and payment_status = 'pending';
  if v_pending_count >= cfg.max_pending_orders_per_user then
    raise exception 'Too many pending orders. Complete or cancel an existing order first.';
  end if;

  select count(*) into v_hourly_count
  from public.orders
  where user_id = u and created_at >= now() - interval '1 hour';
  if v_hourly_count >= cfg.max_orders_per_hour_per_user then
    raise exception 'Order rate limit exceeded. Please try again later.';
  end if;

  area_code := p_shipping->>'governorate';
  select name, delivery_fee into area_name, area_fee
  from public.spider_store_shipping_areas
  where code = area_code and active
  for share;
  if not found then
    raise exception 'Delivery area unavailable';
  end if;

  -- Validate every cart line strictly (reject unknown keys, wrong types, negatives, huge numbers)
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) is distinct from 'object'
       or exists (select 1 from jsonb_object_keys(item) k where k not in ('product_id', 'quantity', 'size', 'color'))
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
    total_qty := total_qty + (item->>'quantity')::integer;
  end loop;

  if total_qty < 1 or total_qty > 100 then
    raise exception 'Total cart quantity must be between 1 and 100';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) l(value)
    group by (value->>'product_id')::bigint, value->>'size', value->>'color'
    having sum((value->>'quantity')::integer) > 20
  ) then
    raise exception 'Combined variant quantity exceeds 20';
  end if;

  -- Deterministic lock order on products and variants to prevent deadlocks
  for pid in select distinct (value->>'product_id')::bigint from jsonb_array_elements(p_items) l(value) order by 1 loop
    select * into p from public.products where id = pid for update;
    if not found or p.price <= 0 or not p.active then
      raise exception 'Product unavailable';
    end if;
  end loop;

  for pid in
    select distinct pv.id
    from jsonb_array_elements(p_items) l(value)
    join public.product_variants pv
      on pv.product_id = (value->>'product_id')::bigint
     and pv.size = value->>'size'
     and pv.color = value->>'color'
     and pv.active
    order by pv.id
  loop
    perform 1 from public.product_variants where id = pid for update;
  end loop;

  -- Deduct stock atomically and compute subtotal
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
    if not (sz = any(p.sizes)) or not (clr = any(p.colors)) then
      raise exception 'Product variant unavailable';
    end if;

    select * into v from public.product_variants
    where product_id = pid and size = sz and color = clr and active
    for update;
    if not found then
      raise exception 'Variant unavailable';
    end if;

    update public.product_variants
    set stock = stock - qty, updated_at = now()
    where id = v.id and stock >= qty;
    if not found then
      raise exception 'Insufficient variant stock';
    end if;

    sub := round(sub + round(p.price * qty, 2), 2);
    lines := lines || jsonb_build_array(jsonb_build_object(
      'product_id', p.id,
      'variant_id', v.id,
      'product', jsonb_build_object(
        'id', p.id, 'name', p.name, 'category', p.category, 'price', p.price, 'old_price', p.old_price,
        'rating', p.rating, 'reviews', p.reviews, 'image', p.image, 'badge', p.badge,
        'description', p.description, 'colors', p.colors, 'sizes', p.sizes
      ),
      'product_name', p.name,
      'unit_price', p.price,
      'quantity', qty,
      'size', sz,
      'color', clr,
      'image', p.image,
      'line_total', round(p.price * qty, 2)
    ));
  end loop;

  -- Coupon validation & atomic lock (after subtotal is known for min_subtotal check)
  if length(coalesce(p_coupon_code, '')) > 64
     or (nullif(trim(coalesce(p_coupon_code, '')), '') is not null and trim(p_coupon_code) !~* '^[A-Z0-9_-]{1,64}$') then
    raise exception 'Coupon code format is invalid';
  end if;
  coupon_code := nullif(upper(trim(coalesce(p_coupon_code, ''))), '');

  if coupon_code is not null then
    select * into c from public.spider_store_coupons
    where code = coupon_code
      and active
      and (starts_at is null or starts_at <= now())
      and (expires_at is null or expires_at > now())
    for update;
    if not found then
      raise exception 'Coupon invalid or expired';
    end if;
    if sub < c.min_subtotal then
      raise exception 'Order subtotal does not meet coupon minimum';
    end if;
    if c.max_uses is not null and c.used_count >= c.max_uses then
      raise exception 'Coupon usage limit reached';
    end if;
    select count(*) into v_user_coupon_uses
    from public.coupon_redemptions
    where coupon_code = c.code and user_id = u;
    if v_user_coupon_uses >= c.max_uses_per_user then
      raise exception 'You have already reached the usage limit for this coupon';
    end if;
    pct := c.percent;
  end if;

  disc := least(sub, round(sub * pct / 100.0, 2));
  ship := round(case when sub >= cfg.free_shipping_threshold then 0 else coalesce(area_fee, cfg.shipping_fee) end, 2);
  total := round(sub - disc + ship, 2);

  if total < cfg.min_order_total or total > cfg.max_order_total then
    raise exception 'Order total is outside allowed store limits';
  end if;

  pay_state := 'pending';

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

  if coupon_code is not null then
    update public.spider_store_coupons
    set used_count = used_count + 1
    where code = coupon_code;

    insert into public.coupon_redemptions (coupon_code, user_id, order_id)
    values (coupon_code, u, o.id);
  end if;

  return o;
end;
$function$;
revoke all on function public.create_order(jsonb, jsonb, text, text, uuid) from public, anon, authenticated;
grant execute on function public.create_order(jsonb, jsonb, text, text, uuid) to authenticated;

-- ============================================================================
-- 6. Update spider_admin_dashboard for payment_status = 'confirmed'
-- ============================================================================
create or replace function public.spider_admin_dashboard(p_low_stock_threshold integer default null)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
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
$function$;
revoke all on function public.spider_admin_dashboard(integer) from public, anon, authenticated;
grant execute on function public.spider_admin_dashboard(integer) to authenticated;

-- ============================================================================
-- 7. Admin Audit Log Table & Triggers
-- ============================================================================
create table if not exists public.admin_audit_log (
  id bigint generated by default as identity primary key,
  actor_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  table_name text not null,
  record_id text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_at_idx
  on public.admin_audit_log(created_at desc);
create index if not exists admin_audit_log_table_record_idx
  on public.admin_audit_log(table_name, record_id, created_at desc);

alter table public.admin_audit_log enable row level security;

drop policy if exists admin_audit_log_admin_read on public.admin_audit_log;
create policy admin_audit_log_admin_read on public.admin_audit_log
  for select to authenticated
  using (public.is_admin());

revoke all on public.admin_audit_log from public, anon, authenticated;
grant select on public.admin_audit_log to authenticated;

create or replace function public.log_admin_audit()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_record_id text;
  v_old jsonb;
  v_new jsonb;
begin
  if tg_table_name = 'profiles' then
    if tg_op = 'UPDATE' and new.role is not distinct from old.role then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'orders' then
    if tg_op = 'UPDATE'
       and new.status is not distinct from old.status
       and new.payment_status is not distinct from old.payment_status then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'products' then
    if tg_op = 'UPDATE'
       and new.price is not distinct from old.price
       and new.old_price is not distinct from old.old_price
       and new.active is not distinct from old.active then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'product_variants' then
    if tg_op = 'UPDATE'
       and new.stock is not distinct from old.stock
       and new.active is not distinct from old.active then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'spider_store_coupons' then
    v_record_id := coalesce(new.code, old.code);
  else
    v_record_id := '';
  end if;

  v_old := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end;
  v_new := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end;

  insert into public.admin_audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, v_record_id, v_old, v_new);

  return null;
end;
$function$;
revoke all on function public.log_admin_audit() from public, anon, authenticated;

drop trigger if exists audit_profiles_role_changes on public.profiles;
create trigger audit_profiles_role_changes
  after update of role on public.profiles
  for each row execute function public.log_admin_audit();

drop trigger if exists audit_orders_changes on public.orders;
create trigger audit_orders_changes
  after update of status, payment_status on public.orders
  for each row execute function public.log_admin_audit();

drop trigger if exists audit_products_changes on public.products;
create trigger audit_products_changes
  after insert or update or delete on public.products
  for each row execute function public.log_admin_audit();

drop trigger if exists audit_product_variants_changes on public.product_variants;
create trigger audit_product_variants_changes
  after insert or update or delete on public.product_variants
  for each row execute function public.log_admin_audit();

drop trigger if exists audit_coupons_changes on public.spider_store_coupons;
create trigger audit_coupons_changes
  after insert or update or delete on public.spider_store_coupons
  for each row execute function public.log_admin_audit();

commit;
-- >>> END MIGRATION: 20261129000100_phase1_money_and_order_hardening.sql <<<

-- >>> BEGIN MIGRATION: 20261129000200_phase1_unpaid_order_expiry.sql <<<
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
-- >>> END MIGRATION: 20261129000200_phase1_unpaid_order_expiry.sql <<<

-- >>> BEGIN MIGRATION: 20261129000300_phase2_api_surface_hardening.sql <<<
-- Phase 2: API Surface, Views, and Column-Level Grant Hardening
-- Target: STAGING (apply via Supabase SQL Editor after Phase 1 migrations)
begin;

-- ============================================================================
-- 1. Views: enable security_invoker = true & revoke stray table-level grants
-- ============================================================================
-- Allow anon and authenticated to read active variants of active products
-- (column-level grants below ensure anon cannot read stock).
drop policy if exists variants_public_read on public.product_variants;
create policy variants_public_read on public.product_variants
  for select to anon, authenticated
  using (
    active
    and exists (
      select 1 from public.products p
      where p.id = product_id and p.active
    )
  );

grant select(id, product_id, size, color, active, available)
  on public.product_variants to anon;

alter view public.product_variant_availability set (security_invoker = true);
alter view public.spider_product_categories set (security_invoker = true);

revoke all on public.product_variant_availability from public, anon, authenticated;
revoke all on public.spider_product_categories from public, anon, authenticated;

grant select on public.product_variant_availability to anon, authenticated;
grant select(category) on public.spider_product_categories to anon, authenticated;

-- ============================================================================
-- 2. Product Reviews: hide user_id from public SELECT & restrict INSERT columns
-- ============================================================================
revoke select, insert on public.product_reviews from public, anon, authenticated;

grant select(id, product_id, display_name, rating, comment, created_at, updated_at)
  on public.product_reviews to anon, authenticated;

-- attach_review_author() trigger sets user_id := auth.uid() and display_name
grant insert(product_id, rating, comment)
  on public.product_reviews to authenticated;

commit;
-- >>> END MIGRATION: 20261129000300_phase2_api_surface_hardening.sql <<<

-- >>> BEGIN MIGRATION: 20261201000100_atomic_stock_out_of_stock_code.sql <<<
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
-- >>> END MIGRATION: 20261201000100_atomic_stock_out_of_stock_code.sql <<<

-- >>> BEGIN MIGRATION: 20261201000200_orders_integrity_indexes.sql <<<
-- Proposed migration from DB integrity audit (ITEM 7)
-- Adds missing standalone indexes on public.orders(created_at desc) and public.orders(status)
-- for admin order listing and dashboard aggregations.
-- Target: STAGING (review before applying).

begin;

create index if not exists orders_created_at_idx
  on public.orders (created_at desc);

create index if not exists orders_status_idx
  on public.orders (status);

commit;
-- >>> END MIGRATION: 20261201000200_orders_integrity_indexes.sql <<<

-- >>> BEGIN MIGRATION: 20261201000300_load_test_proposed_indexes.sql <<<
-- Proposed composite indexes from Task 2 bottleneck analysis (NOT APPLIED).
-- Covers per-user pending-order count, per-user coupon redemption count,
-- and admin/statistics status + date-range aggregations.
-- Target: STAGING (review before applying).

begin;

create index if not exists orders_user_status_payment_idx
  on public.orders (user_id, status, payment_status);

create index if not exists coupon_redemptions_code_user_idx
  on public.coupon_redemptions (coupon_code, user_id);

create index if not exists orders_status_created_at_idx
  on public.orders (status, created_at desc);

commit;
-- >>> END MIGRATION: 20261201000300_load_test_proposed_indexes.sql <<<

-- >>> BEGIN MIGRATION: 20261201000400_admin_statistics_rpc.sql <<<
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
-- >>> END MIGRATION: 20261201000400_admin_statistics_rpc.sql <<<

-- >>> BEGIN MIGRATION: 20261201000500_low_stock_alerts.sql <<<
-- Task 4: Low-stock alerts (admin-only global threshold + per-variant override,
-- stock_alerts table, exception-safe crossing trigger, and updated low_stock query).
-- Target: STAGING (review before applying).

begin;

-- 1. Admin-only global low-stock alert settings
create table if not exists public.stock_alert_settings (
  id smallint primary key default 1 check (id = 1),
  low_stock_threshold integer not null default 5
    constraint stock_alert_settings_threshold_check check (low_stock_threshold >= 0 and low_stock_threshold <= 10000),
  updated_at timestamptz not null default now()
);

insert into public.stock_alert_settings (id, low_stock_threshold)
values (1, 5)
on conflict (id) do nothing;

drop trigger if exists stock_alert_settings_set_updated_at on public.stock_alert_settings;
create trigger stock_alert_settings_set_updated_at
  before update on public.stock_alert_settings
  for each row execute function public.set_updated_at();

alter table public.stock_alert_settings enable row level security;

drop policy if exists stock_alert_settings_admin_manage on public.stock_alert_settings;
create policy stock_alert_settings_admin_manage on public.stock_alert_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.stock_alert_settings from public, anon, authenticated, service_role;
grant select, insert, update on public.stock_alert_settings to authenticated;

-- 2. Optional per-variant threshold override on product_variants (never exposed to anon)
alter table public.product_variants
  add column if not exists low_stock_threshold integer;

alter table public.product_variants
  drop constraint if exists product_variants_low_stock_threshold_check;

alter table public.product_variants
  add constraint product_variants_low_stock_threshold_check
  check (low_stock_threshold is null or (low_stock_threshold >= 0 and low_stock_threshold <= 10000));

-- Re-assert strict anon column grants on product_variants (excludes stock and low_stock_threshold)
revoke all on public.product_variants from public, anon;
grant select(id, product_id, size, color, active, available) on public.product_variants to anon;

-- 3. stock_alerts outbox table (variant_id ON DELETE SET NULL so product/variant deletes never fail)
create table if not exists public.stock_alerts (
  id bigint generated by default as identity primary key,
  variant_id bigint references public.product_variants(id) on delete set null,
  label text not null constraint stock_alerts_label_check check (length(trim(label)) between 1 and 300),
  kind text not null constraint stock_alerts_kind_check check (kind in ('low', 'out')),
  stock_after integer not null constraint stock_alerts_stock_after_check check (stock_after >= 0),
  threshold integer not null constraint stock_alerts_threshold_check check (threshold >= 0),
  created_at timestamptz not null default now(),
  status text not null default 'pending' constraint stock_alerts_status_check check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0 constraint stock_alerts_attempts_check check (attempts >= 0),
  last_error text,
  sent_at timestamptz
);

create index if not exists stock_alerts_created_at_idx
  on public.stock_alerts (created_at desc, id desc);

create index if not exists stock_alerts_pending_idx
  on public.stock_alerts (status, created_at asc)
  where status <> 'sent';

alter table public.stock_alerts enable row level security;

drop policy if exists stock_alerts_admin_read on public.stock_alerts;
create policy stock_alerts_admin_read on public.stock_alerts
  for select to authenticated
  using (public.is_admin());

-- Explicit locked-down grants:
-- - anon/public: nothing
-- - authenticated: select only (filtered to admins via stock_alerts_admin_read RLS; no client insert/update/delete)
-- - service_role: select + update (notify-stock-alert Edge Function) + delete (staging load-test cleanup)
revoke all on public.stock_alerts from public, anon, authenticated, service_role;
grant select on public.stock_alerts to authenticated;
grant select, update(status, attempts, last_error, sent_at), delete on public.stock_alerts to service_role;

-- 4. Exception-safe AFTER UPDATE OF stock trigger on product_variants
create or replace function public.enqueue_stock_alert_on_variant_update()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_product_name text;
  v_global_threshold integer;
  v_threshold integer;
  v_kind text;
  v_label text;
begin
  -- Never fire on restocks, no-ops, or order cancellation stock restorations
  if new.stock >= old.stock then
    return new;
  end if;

  begin
    select p.name into v_product_name
    from public.products p
    where p.id = new.product_id;

    -- Skip missing products and [LOADTEST] fixtures so load/correctness suites never spam notifiers
    if v_product_name is null or v_product_name like '[LOADTEST]%' then
      return new;
    end if;

    select s.low_stock_threshold into v_global_threshold
    from public.stock_alert_settings s
    where s.id = 1;

    v_threshold := coalesce(new.low_stock_threshold, v_global_threshold, 5);

    if old.stock > 0 and new.stock = 0 then
      v_kind := 'out';
    elsif old.stock > v_threshold and new.stock <= v_threshold and new.stock > 0 then
      v_kind := 'low';
    else
      return new;
    end if;

    v_label := left(trim(v_product_name) || ' (' || trim(new.color) || ' / ' || trim(new.size) || ')', 300);

    insert into public.stock_alerts (
      variant_id, label, kind, stock_after, threshold, status, attempts
    ) values (
      new.id, v_label, v_kind, new.stock, v_threshold, 'pending', 0
    );
  exception
    when others then
      -- Never allow an alert failure to abort create_order, stock edits, or order cancellations
      null;
  end;

  return new;
end;
$function$;

revoke all on function public.enqueue_stock_alert_on_variant_update() from public, anon, authenticated, service_role;

drop trigger if exists product_variants_stock_alert_trigger on public.product_variants;
create trigger product_variants_stock_alert_trigger
  after update of stock on public.product_variants
  for each row execute function public.enqueue_stock_alert_on_variant_update();

-- 5. Upgrade spider_admin_statistics low_stock query to honor per-variant + global threshold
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
  v_global_threshold integer;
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

  v_cairo_from := p_from at time zone 'Africa/Cairo';
  v_cairo_to := p_to at time zone 'Africa/Cairo';
  v_prev_to := p_from;
  v_prev_from := (v_cairo_from - (v_cairo_to - v_cairo_from)) at time zone 'Africa/Cairo';

  select coalesce(
    (select s.low_stock_threshold from public.stock_alert_settings s where s.id = 1),
    5
  ) into v_global_threshold;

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
      coalesce(pv.low_stock_threshold, v_global_threshold) as threshold
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.active
      and p.active
      and pv.stock <= coalesce(pv.low_stock_threshold, v_global_threshold)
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
-- >>> END MIGRATION: 20261201000500_low_stock_alerts.sql <<<

-- >>> BEGIN MIGRATION: 20261203000100_public_order_reference_code.sql <<<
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
-- >>> END MIGRATION: 20261203000100_public_order_reference_code.sql <<<

-- >>> BEGIN MIGRATION: 20261203000200_rls_variants_and_profiles_hardening.sql <<<
-- Phase 1 Hardening (applied on spider-staging):
-- 1. Hide exact stock & low_stock_threshold on product_variants from anon and normal customers,
--    while keeping public.product_variant_availability as security_invoker=true via app_private helper.
-- 2. Add narrow update_own_display_name RPC (no broad UPDATE policy on profiles) + length guard.

begin;

create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to anon, authenticated;

create or replace function app_private.get_product_variant_availability()
returns table (
  id bigint,
  product_id bigint,
  size text,
  color text,
  active boolean,
  available boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    pv.id,
    pv.product_id,
    pv.size,
    pv.color,
    pv.active,
    pv.available
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  where pv.active and p.active;
$$;

revoke all on function app_private.get_product_variant_availability() from public;
grant execute on function app_private.get_product_variant_availability() to anon, authenticated;

create or replace view public.product_variant_availability
with (security_invoker = true)
as
  select id, product_id, size, color, active, available
  from app_private.get_product_variant_availability();

revoke all on public.product_variant_availability from public;
grant select on public.product_variant_availability to anon, authenticated;

revoke select on public.product_variants from anon;

alter policy variants_public_read on public.product_variants
  to authenticated
  using (public.is_admin());

update public.profiles
set display_name = left(trim(display_name), 80)
where length(display_name) > 80;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_display_name_length_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_display_name_length_check
      check (length(display_name) <= 80);
  end if;
end $$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(trim(coalesce(new.raw_user_meta_data ->> 'name', '')), 80));
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create or replace function public.update_own_display_name(p_display_name text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := trim(coalesce(p_display_name, ''));
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if length(v_clean) < 1 or length(v_clean) > 80 then
    raise exception 'Display name must be between 1 and 80 characters';
  end if;

  update public.profiles
  set display_name = v_clean
  where id = v_uid
  returning * into v_profile;

  if not found then
    raise exception 'Profile not found';
  end if;
  return v_profile;
end;
$$;

revoke all on function public.update_own_display_name(text) from public, anon;
grant execute on function public.update_own_display_name(text) to authenticated;

commit;
-- >>> END MIGRATION: 20261203000200_rls_variants_and_profiles_hardening.sql <<<

-- >>> BEGIN MIGRATION: 20261203000300_indexes_triggers_audit_and_rpc_hardening.sql <<<
-- Phase 1 & 2 Hardening:
-- 1. Missing updated_at triggers (product_variants, spider_store_shipping_areas)
-- 2. Missing indexes on foreign keys & frequently filtered columns
-- 3. Extend admin_audit_log to cover spider_store_settings and spider_store_shipping_areas
-- 4. Harden create_order lock ordering (validate coupon before locking product_variants FOR UPDATE)

begin;

-- 1. Missing updated_at triggers
drop trigger if exists product_variants_set_updated_at on public.product_variants;
create trigger product_variants_set_updated_at
  before update on public.product_variants
  for each row
  execute function public.set_updated_at();

drop trigger if exists shipping_areas_set_updated_at on public.spider_store_shipping_areas;
create trigger shipping_areas_set_updated_at
  before update on public.spider_store_shipping_areas
  for each row
  execute function public.set_updated_at();

-- 2. Missing indexes
create index if not exists orders_coupon_code_idx
  on public.orders (coupon_code)
  where coupon_code is not null;

create index if not exists orders_unpaid_pending_idx
  on public.orders (created_at)
  where status = 'Processing' and payment_status = 'pending';

create index if not exists product_reviews_user_id_idx
  on public.product_reviews (user_id);

create index if not exists coupon_redemptions_user_id_idx
  on public.coupon_redemptions (user_id);

create index if not exists stock_alerts_variant_id_idx
  on public.stock_alerts (variant_id)
  where variant_id is not null;

-- 3. Extend admin_audit_log to cover settings & shipping areas
create or replace function public.log_admin_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_record_id text;
  v_old jsonb;
  v_new jsonb;
begin
  if tg_table_name = 'profiles' then
    if tg_op = 'UPDATE' and new.role is not distinct from old.role then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'orders' then
    if tg_op = 'UPDATE'
       and new.status is not distinct from old.status
       and new.payment_status is not distinct from old.payment_status then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'products' then
    if tg_op = 'UPDATE'
       and new.price is not distinct from old.price
       and new.old_price is not distinct from old.old_price
       and new.active is not distinct from old.active then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'product_variants' then
    if tg_op = 'UPDATE'
       and new.stock is not distinct from old.stock
       and new.active is not distinct from old.active then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'spider_store_coupons' then
    v_record_id := coalesce(new.code, old.code);
  elsif tg_table_name = 'spider_store_settings' then
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'spider_store_shipping_areas' then
    v_record_id := coalesce(new.code, old.code);
  else
    v_record_id := '';
  end if;

  v_old := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end;
  v_new := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end;

  insert into public.admin_audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, v_record_id, v_old, v_new);

  return null;
end;
$$;

revoke all on function public.log_admin_audit() from public, anon, authenticated;

drop trigger if exists audit_settings_changes on public.spider_store_settings;
create trigger audit_settings_changes
  after insert or update or delete on public.spider_store_settings
  for each row
  execute function public.log_admin_audit();

drop trigger if exists audit_shipping_areas_changes on public.spider_store_shipping_areas;
create trigger audit_shipping_areas_changes
  after insert or update or delete on public.spider_store_shipping_areas
  for each row
  execute function public.log_admin_audit();

-- 4. Harden create_order: validate coupon BEFORE locking product_variants FOR UPDATE
--    to prevent lock-contention DoS via invalid coupon spam, while preserving deterministic locking.
create or replace function public.create_order(
  p_items jsonb,
  p_shipping jsonb,
  p_payment_method text,
  p_coupon_code text,
  p_idempotency_key uuid
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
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

  -- Validate coupon format early before acquiring locks
  if length(coalesce(p_coupon_code, '')) > 64
     or (nullif(trim(coalesce(p_coupon_code, '')), '') is not null and trim(p_coupon_code) !~* '^[A-Z0-9_-]{1,64}$') then
    raise exception 'Coupon code format is invalid';
  end if;
  v_coupon_code := nullif(upper(trim(coalesce(p_coupon_code, ''))), '');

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

  -- Lock products FOR SHARE in deterministic order and compute subtotal
  for v_pid in select distinct (value->>'product_id')::bigint from jsonb_array_elements(p_items) l(value) order by 1 loop
    select * into v_product from public.products prod where prod.id = v_pid for share;
    if not found or v_product.price <= 0 or not v_product.active then
      raise exception 'Product unavailable';
    end if;
  end loop;

  select coalesce(round(sum(round(prod.price * agg.qty, 2)), 2), 0)
  into v_subtotal
  from (
    select (value->>'product_id')::bigint as pid, sum((value->>'quantity')::integer) as qty
    from jsonb_array_elements(p_items) l(value)
    group by (value->>'product_id')::bigint
  ) agg
  join public.products prod on prod.id = agg.pid;

  -- Validate & lock coupon BEFORE locking product_variants FOR UPDATE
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

  -- Compute totals and verify store bounds before mutating stock
  v_discount := least(v_subtotal, round(v_subtotal * v_pct / 100.0, 2));
  v_shipping_fee := round(case when v_subtotal >= v_cfg.free_shipping_threshold then 0 else coalesce(v_area_fee, v_cfg.shipping_fee) end, 2);
  v_total := round(v_subtotal - v_discount + v_shipping_fee, 2);

  if v_total < v_cfg.min_order_total or v_total > v_cfg.max_order_total then
    raise exception 'Order total is outside allowed store limits';
  end if;

  -- Deterministic lock order on variants (FOR UPDATE) to prevent deadlocks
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

  -- Deduct stock atomically and build order lines snapshot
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
$$;

revoke all on function public.create_order(jsonb, jsonb, text, text, uuid) from public, anon;
grant execute on function public.create_order(jsonb, jsonb, text, text, uuid) to authenticated;

commit;
-- >>> END MIGRATION: 20261203000300_indexes_triggers_audit_and_rpc_hardening.sql <<<

