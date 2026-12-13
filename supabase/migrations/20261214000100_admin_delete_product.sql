-- Safe product delete for the admin CMS.
--
-- Before: the CMS deleted from public.products straight from the browser.
-- product_variants.product_id is ON DELETE RESTRICT and every product has at
-- least one variant, so that delete always failed, and variant images were
-- never cleaned up.
--
-- After:
--   * admin_product_delete_preview(id): what a delete would remove, and
--     whether orders block it. Read-only, used for the confirmation message.
--   * admin_delete_product(id): checks orders, then deletes the variants and
--     the product in one transaction (a single function call is atomic).
--     Returns the storage paths of images nothing else still uses, so the
--     Edge Function admin-delete-product can remove them after the commit.
--
-- Both functions run as the caller (SECURITY INVOKER) and require is_admin(),
-- so existing RLS still applies. No service_role key is needed.

create or replace function public.product_order_count(p_product_id bigint)
returns integer
language sql
stable
set search_path to ''
as $$
  select count(distinct o.id)::integer
  from public.orders o,
       jsonb_array_elements(case when jsonb_typeof(o.lines) = 'array' then o.lines else '[]'::jsonb end) l(value)
  where coalesce(l.value->>'product_id', l.value#>>'{product,id}') = p_product_id::text
     or (
       l.value->>'variant_id' ~ '^[0-9]+$'
       and (l.value->>'variant_id')::bigint in (
         select v.id from public.product_variants v where v.product_id = p_product_id
       )
     );
$$;

revoke all on function public.product_order_count(bigint) from public, anon;

create or replace function public.admin_product_delete_preview(p_product_id bigint)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  v_name text;
  v_variants integer;
  v_orders integer;
  v_bundles integer;
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete products' using errcode = '42501';
  end if;

  select p.name into v_name from public.products p where p.id = p_product_id;
  if v_name is null then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0002';
  end if;

  select count(*)::integer into v_variants
  from public.product_variants v where v.product_id = p_product_id;

  select count(distinct b.bundle_id)::integer into v_bundles
  from public.spider_store_bundle_items b where b.product_id = p_product_id;

  v_orders := public.product_order_count(p_product_id);

  return jsonb_build_object(
    'product_id', p_product_id,
    'name', v_name,
    'variant_count', v_variants,
    'bundle_count', v_bundles,
    'order_count', v_orders,
    'can_delete', v_orders = 0
  );
end;
$$;

create or replace function public.admin_delete_product(p_product_id bigint)
returns jsonb
language plpgsql
volatile
set search_path to ''
as $$
declare
  marker constant text := '/storage/v1/object/public/product-images/';
  v_orders integer;
  v_variants integer;
  v_images text[];
  v_paths text[];
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete products' using errcode = '42501';
  end if;

  -- Lock the product so a new order or edit cannot slip in mid-delete.
  perform 1 from public.products p where p.id = p_product_id for update;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_orders := public.product_order_count(p_product_id);
  if v_orders > 0 then
    raise exception 'PRODUCT_IN_ORDERS:%', v_orders using errcode = 'P0001';
  end if;

  select array_agg(distinct img) into v_images
  from (
    select p.image as img from public.products p where p.id = p_product_id
    union all
    select v.image from public.product_variants v where v.product_id = p_product_id
  ) s
  where img is not null and btrim(img) <> '';

  delete from public.product_variants v where v.product_id = p_product_id;
  get diagnostics v_variants = row_count;

  delete from public.products p where p.id = p_product_id;

  -- Keep any image another product, variant or past order still points at.
  select coalesce(array_agg(distinct split_part(substr(img, strpos(img, marker) + length(marker)), '?', 1)), '{}')
  into v_paths
  from unnest(coalesce(v_images, '{}')) img
  where strpos(img, marker) > 0
    and not exists (select 1 from public.products p where p.image = img)
    and not exists (select 1 from public.product_variants v where v.image = img)
    and not exists (select 1 from public.orders o where o.lines::text like '%' || img || '%');

  return jsonb_build_object(
    'product_id', p_product_id,
    'deleted_variants', v_variants,
    'image_paths', to_jsonb(v_paths)
  );
end;
$$;

revoke all on function public.admin_product_delete_preview(bigint) from public, anon;
revoke all on function public.admin_delete_product(bigint) from public, anon;
grant execute on function public.product_order_count(bigint) to authenticated;
grant execute on function public.admin_product_delete_preview(bigint) to authenticated;
grant execute on function public.admin_delete_product(bigint) to authenticated;
