-- ============================================================================
-- Spider Store — Phase 1 Supplements Store Additive Schema (Idempotent)
-- ============================================================================
-- Run AFTER supabase/baseline/00_baseline.sql in the Supabase SQL Editor.
-- Safe to re-run (IF NOT EXISTS / CREATE OR REPLACE / DROP IF EXISTS).
-- Preserves all spider_* names and the create_order RPC contract untouched.
-- Seeds ZERO demo products, bundles, or client data.
-- ============================================================================

begin;

-- ============================================================================
-- 1. VARIANTS: Scoop-Size Defaults + Per-Variant Image + Availability View
-- ============================================================================
-- Package size in scoops (e.g. '30', '60', '90') is stored in size / sizes[].
-- Because create_order requires a non-empty color matching products.colors[],
-- set a neutral default ('Standard') so clothing colors are eliminated without
-- modifying create_order.

alter table public.products
  alter column colors set default array['Standard']::text[];

alter table public.product_variants
  alter column color set default 'Standard';

alter table public.product_variants
  add column if not exists image text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'product_variants_image_check'
      and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint product_variants_image_check
      check (
        image is null
        or (
          length(trim(image)) between 1 and 2048
          and (
            image ~ '^https://\S+$'
            or (
              image !~ '^[A-Za-z][A-Za-z0-9+.-]*:'
              and image !~ '^//'
              and image ~ '^[A-Za-z0-9/_\.-]+$'
            )
          )
        )
      );
  end if;
end $$;

-- Re-assert zero direct anon access to public.product_variants (hides stock & low_stock_threshold)
revoke all on table public.product_variants from public, anon;

-- Expose variant image ONLY through public.product_variant_availability (security_invoker = true).
-- Drop and recreate cleanly so the expanded return table signature is idempotent across runs.
drop view if exists public.product_variant_availability;
drop function if exists app_private.get_product_variant_availability();

create function app_private.get_product_variant_availability()
returns table (
  id bigint,
  product_id bigint,
  size text,
  color text,
  active boolean,
  available boolean,
  image text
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
    pv.available,
    pv.image
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  where pv.active and p.active;
$$;

revoke all on function app_private.get_product_variant_availability() from public, anon, authenticated;
grant execute on function app_private.get_product_variant_availability() to anon, authenticated;

create view public.product_variant_availability
with (security_invoker = true)
as
  select id, product_id, size, color, active, available, image
  from app_private.get_product_variant_availability();

revoke all on table public.product_variant_availability from public, anon, authenticated, service_role;
grant select on table public.product_variant_availability to anon, authenticated, service_role;


-- ============================================================================
-- 2. OFFERS & PAGINATION SUPPORT ON public.products
-- ============================================================================
-- Offers are active products with old_price > price (no extra table).
-- Enforce old_price > price when old_price is present so PostgREST queries
-- (.eq('active', true).not('old_price', 'is', null)) strictly return valid offers.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'products_old_price_gt_price_check'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_old_price_gt_price_check
      check (old_price is null or old_price > price);
  end if;
end $$;

-- Pagination index for active products filtered by category and ordered by newest
-- (complements products_active_created_at_idx from 00_baseline.sql).
create index if not exists products_active_category_created_at_idx
  on public.products using btree (active, category, created_at desc nulls last, id desc);


-- ============================================================================
-- 3. SOCIAL LINKS ON public.spider_store_settings
-- ============================================================================
-- Existing whatsapp_number is preserved untouched for checkout/order links.
-- Adds HTTPS-only URL columns for footer social icons, readable by anon.

alter table public.spider_store_settings
  add column if not exists whatsapp_url text not null default '',
  add column if not exists tiktok_url text not null default '',
  add column if not exists instagram_url text not null default '',
  add column if not exists facebook_url text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'spider_store_settings_whatsapp_url_check'
      and conrelid = 'public.spider_store_settings'::regclass
  ) then
    alter table public.spider_store_settings
      add constraint spider_store_settings_whatsapp_url_check
      check (length(whatsapp_url) <= 2048 and (whatsapp_url = '' or whatsapp_url ~ '^https://\S+$'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'spider_store_settings_tiktok_url_check'
      and conrelid = 'public.spider_store_settings'::regclass
  ) then
    alter table public.spider_store_settings
      add constraint spider_store_settings_tiktok_url_check
      check (length(tiktok_url) <= 2048 and (tiktok_url = '' or tiktok_url ~ '^https://\S+$'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'spider_store_settings_instagram_url_check'
      and conrelid = 'public.spider_store_settings'::regclass
  ) then
    alter table public.spider_store_settings
      add constraint spider_store_settings_instagram_url_check
      check (length(instagram_url) <= 2048 and (instagram_url = '' or instagram_url ~ '^https://\S+$'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'spider_store_settings_facebook_url_check'
      and conrelid = 'public.spider_store_settings'::regclass
  ) then
    alter table public.spider_store_settings
      add constraint spider_store_settings_facebook_url_check
      check (length(facebook_url) <= 2048 and (facebook_url = '' or facebook_url ~ '^https://\S+$'));
  end if;
end $$;

grant select (whatsapp_url, tiktok_url, instagram_url, facebook_url)
  on table public.spider_store_settings to anon;


-- ============================================================================
-- 4. BUNDLES (spider_store_bundles & spider_store_bundle_items)
-- ============================================================================
-- Display & admin management tables for curated supplement bundles.
-- Direct bundle checkout through create_order is intentionally out of scope;
-- each bundle lists and links to its constituent products/variants.

create table if not exists public.spider_store_bundles (
  id bigint generated by default as identity primary key,
  name text not null,
  description text not null default '',
  image text,
  price numeric(12,2) not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint spider_store_bundles_name_check check (length(trim(name)) between 1 and 160),
  constraint spider_store_bundles_description_check check (length(description) <= 2000),
  constraint spider_store_bundles_price_check check (price > 0),
  constraint spider_store_bundles_sort_order_check check (sort_order between -10000 and 100000),
  constraint spider_store_bundles_image_check check (
    image is null
    or (
      length(trim(image)) between 1 and 2048
      and (
        image ~ '^https://\S+$'
        or (
          image !~ '^[A-Za-z][A-Za-z0-9+.-]*:'
          and image !~ '^//'
          and image ~ '^[A-Za-z0-9/_\.-]+$'
        )
      )
    )
  )
);

create table if not exists public.spider_store_bundle_items (
  id bigint generated by default as identity primary key,
  bundle_id bigint not null references public.spider_store_bundles (id) on delete cascade,
  product_id bigint not null references public.products (id) on delete cascade,
  variant_id bigint references public.product_variants (id) on delete set null,
  quantity integer not null default 1,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint spider_store_bundle_items_quantity_check check (quantity between 1 and 20),
  constraint spider_store_bundle_items_sort_order_check check (sort_order between -10000 and 100000)
);

create index if not exists spider_store_bundles_active_sort_idx
  on public.spider_store_bundles using btree (active, sort_order asc, id desc);

create unique index if not exists spider_store_bundle_items_bundle_product_variant_uidx
  on public.spider_store_bundle_items using btree (bundle_id, product_id, coalesce(variant_id, 0));

create index if not exists spider_store_bundle_items_bundle_sort_idx
  on public.spider_store_bundle_items using btree (bundle_id, sort_order asc, id asc);

create index if not exists spider_store_bundle_items_product_id_idx
  on public.spider_store_bundle_items using btree (product_id);

create index if not exists spider_store_bundle_items_variant_id_idx
  on public.spider_store_bundle_items using btree (variant_id) where (variant_id is not null);

-- Ensure any non-null variant_id on a bundle item belongs to that item's product_id
create or replace function app_private.validate_bundle_item_variant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.variant_id is not null then
    if not exists (
      select 1
      from public.product_variants pv
      where pv.id = new.variant_id
        and pv.product_id = new.product_id
    ) then
      raise exception 'Bundle item variant % does not belong to product %', new.variant_id, new.product_id
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function app_private.validate_bundle_item_variant() from public, anon, authenticated;

-- Extend admin audit logger to cover bundles, bundle items, and variant image/threshold edits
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
       and new.active is not distinct from old.active
       and new.image is not distinct from old.image
       and new.low_stock_threshold is not distinct from old.low_stock_threshold then
      return null;
    end if;
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'spider_store_coupons' then
    v_record_id := coalesce(new.code, old.code);
  elsif tg_table_name = 'spider_store_settings' then
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'spider_store_shipping_areas' then
    v_record_id := coalesce(new.code, old.code);
  elsif tg_table_name = 'spider_store_bundles' then
    v_record_id := coalesce(new.id, old.id)::text;
  elsif tg_table_name = 'spider_store_bundle_items' then
    v_record_id := coalesce(new.id, old.id)::text;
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

-- Bundle triggers
drop trigger if exists bundles_set_updated_at on public.spider_store_bundles;
create trigger bundles_set_updated_at
  before update on public.spider_store_bundles
  for each row execute function public.set_updated_at();

drop trigger if exists audit_bundles_changes on public.spider_store_bundles;
create trigger audit_bundles_changes
  after insert or delete or update on public.spider_store_bundles
  for each row execute function public.log_admin_audit();

drop trigger if exists bundle_items_validate_variant on public.spider_store_bundle_items;
create trigger bundle_items_validate_variant
  before insert or update on public.spider_store_bundle_items
  for each row execute function app_private.validate_bundle_item_variant();

drop trigger if exists audit_bundle_items_changes on public.spider_store_bundle_items;
create trigger audit_bundle_items_changes
  after insert or delete or update on public.spider_store_bundle_items
  for each row execute function public.log_admin_audit();

-- Bundle RLS (same anon vs authenticated split as products so anon never invokes is_admin())
alter table public.spider_store_bundles enable row level security;
alter table public.spider_store_bundle_items enable row level security;

drop policy if exists bundles_anon_select on public.spider_store_bundles;
drop policy if exists bundles_authenticated_select on public.spider_store_bundles;
drop policy if exists bundles_admin_insert on public.spider_store_bundles;
drop policy if exists bundles_admin_update on public.spider_store_bundles;
drop policy if exists bundles_admin_delete on public.spider_store_bundles;

create policy bundles_anon_select on public.spider_store_bundles
  for select to anon using (active);
create policy bundles_authenticated_select on public.spider_store_bundles
  for select to authenticated using (active or public.is_admin());
create policy bundles_admin_insert on public.spider_store_bundles
  for insert to authenticated with check (public.is_admin());
create policy bundles_admin_update on public.spider_store_bundles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy bundles_admin_delete on public.spider_store_bundles
  for delete to authenticated using (public.is_admin());

drop policy if exists bundle_items_anon_select on public.spider_store_bundle_items;
drop policy if exists bundle_items_authenticated_select on public.spider_store_bundle_items;
drop policy if exists bundle_items_admin_insert on public.spider_store_bundle_items;
drop policy if exists bundle_items_admin_update on public.spider_store_bundle_items;
drop policy if exists bundle_items_admin_delete on public.spider_store_bundle_items;

create policy bundle_items_anon_select on public.spider_store_bundle_items
  for select to anon
  using (
    exists (
      select 1 from public.spider_store_bundles b
      where b.id = bundle_id and b.active
    )
    and exists (
      select 1 from public.products p
      where p.id = product_id and p.active
    )
  );

create policy bundle_items_authenticated_select on public.spider_store_bundle_items
  for select to authenticated
  using (
    public.is_admin()
    or (
      exists (
        select 1 from public.spider_store_bundles b
        where b.id = bundle_id and b.active
      )
      and exists (
        select 1 from public.products p
        where p.id = product_id and p.active
      )
    )
  );

create policy bundle_items_admin_insert on public.spider_store_bundle_items
  for insert to authenticated with check (public.is_admin());
create policy bundle_items_admin_update on public.spider_store_bundle_items
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy bundle_items_admin_delete on public.spider_store_bundle_items
  for delete to authenticated using (public.is_admin());

-- Narrow column-level grants on bundles & bundle items (excludes updated_at / internal timestamps for anon)
revoke all on table public.spider_store_bundles from public, anon, authenticated, service_role;
grant all on table public.spider_store_bundles to service_role;
grant delete on table public.spider_store_bundles to authenticated;
grant select (
  id, name, description, image, price, active, sort_order, created_at
) on table public.spider_store_bundles to anon, authenticated;
grant insert (
  name, description, image, price, active, sort_order
) on table public.spider_store_bundles to authenticated;
grant update (
  name, description, image, price, active, sort_order
) on table public.spider_store_bundles to authenticated;

revoke all on table public.spider_store_bundle_items from public, anon, authenticated, service_role;
grant all on table public.spider_store_bundle_items to service_role;
grant delete on table public.spider_store_bundle_items to authenticated;
grant select (
  id, bundle_id, product_id, variant_id, quantity, sort_order
) on table public.spider_store_bundle_items to anon, authenticated;
grant insert (
  bundle_id, product_id, variant_id, quantity, sort_order
) on table public.spider_store_bundle_items to authenticated;
grant update (
  bundle_id, product_id, variant_id, quantity, sort_order
) on table public.spider_store_bundle_items to authenticated;

grant usage, select on sequence public.spider_store_bundles_id_seq to authenticated;
grant usage, select on sequence public.spider_store_bundle_items_id_seq to authenticated;

commit;
