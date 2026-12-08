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
