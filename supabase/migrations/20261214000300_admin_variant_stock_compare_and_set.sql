-- ============================================================================
-- Admin stock edits: compare-and-set instead of blind absolute overwrite.
-- NOT APPLIED. Review, then apply to staging first, then production.
-- ============================================================================
--
-- Context (stock race review, 2026-12-14):
--   * Checkout (public.create_order) is already race-safe: it locks every variant FOR UPDATE in id
--     order, then runs `update ... set stock = stock - qty where id = ... and stock >= qty`, and raises
--     OUT_OF_STOCK:<id> when 0 rows change, all inside one transaction. product_variants also carries
--     CHECK (stock >= 0) (twice: product_variants_stock_check and stock_non_negative). Nothing to fix there.
--   * The remaining race is the ADMIN editor: ProductService.setVariantStock() sends
--     PATCH product_variants?id=eq.X  {stock: <number typed in the form>}. The number is based on a
--     value loaded earlier, so any order placed (or cancelled) in between is silently overwritten:
--       admin loads stock 5 -> customer buys 1 (stock 4) -> admin types 5+10=15 and saves -> stock 15
--       although only 14 units exist => one unit can be oversold later. (The reverse direction loses
--       a cancellation's restock.)
--
-- Fix: an admin-only RPC that applies the new value ONLY if stock still equals the value the admin
-- saw (optimistic concurrency), and reports a conflict otherwise. Optionally also a relative
-- adjustment RPC (+N / -N received/damaged), which can never clobber concurrent orders.
--
-- This migration only ADDS functions. Behaviour changes only once the app calls them, e.g.:
--   const { data, error } = await supabase.rpc('admin_set_variant_stock',
--     { p_variant_id: id, p_expected_stock: variant.stock, p_new_stock: parsed });
--   // error.message starts with 'STOCK_CHANGED:' -> reload the row and ask the admin to re-enter.
-- After the app is switched over, direct UPDATE of product_variants.stock by admins can be revoked
-- in a follow-up migration (not done here to keep this change non-breaking).
-- ============================================================================

begin;

create or replace function public.admin_set_variant_stock(
  p_variant_id bigint,
  p_expected_stock integer,
  p_new_stock integer
)
returns public.product_variants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.product_variants%rowtype;
  v_current integer;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_variant_id is null or p_expected_stock is null or p_new_stock is null then
    raise exception 'Variant id, expected stock and new stock are required';
  end if;
  if p_new_stock < 0 or p_new_stock > 1000000 then
    raise exception 'Stock must be between 0 and 1,000,000';
  end if;

  -- Atomic compare-and-set: one statement, row-locked by the UPDATE itself.
  update public.product_variants pv
  set stock = p_new_stock, updated_at = now()
  where pv.id = p_variant_id and pv.stock = p_expected_stock
  returning * into v_row;

  if not found then
    select pv.stock into v_current from public.product_variants pv where pv.id = p_variant_id;
    if not found then
      raise exception 'Variant not found';
    end if;
    raise exception 'STOCK_CHANGED:%:%', p_variant_id, v_current
      using hint = 'Stock changed since it was loaded (an order or cancellation happened). Reload and retry.';
  end if;

  return v_row;
end;
$$;

create or replace function public.admin_adjust_variant_stock(
  p_variant_id bigint,
  p_delta integer
)
returns public.product_variants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.product_variants%rowtype;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_variant_id is null or p_delta is null or p_delta = 0 or abs(p_delta) > 1000000 then
    raise exception 'Delta must be a non-zero whole number';
  end if;

  -- Relative, conditional update: never clobbers concurrent orders and never goes below 0.
  update public.product_variants pv
  set stock = pv.stock + p_delta, updated_at = now()
  where pv.id = p_variant_id and pv.stock + p_delta >= 0
  returning * into v_row;

  if not found then
    if not exists (select 1 from public.product_variants pv where pv.id = p_variant_id) then
      raise exception 'Variant not found';
    end if;
    raise exception 'OUT_OF_STOCK:%', p_variant_id using hint = 'Adjustment would make stock negative.';
  end if;

  return v_row;
end;
$$;

revoke all on function public.admin_set_variant_stock(bigint, integer, integer) from public, anon;
revoke all on function public.admin_adjust_variant_stock(bigint, integer) from public, anon;
grant execute on function public.admin_set_variant_stock(bigint, integer, integer) to authenticated;
grant execute on function public.admin_adjust_variant_stock(bigint, integer) to authenticated;

-- Safety net (no-op today): make sure a non-negative stock CHECK exists. Production already has two.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.product_variants'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) = 'CHECK ((stock >= 0))'
  ) then
    if exists (select 1 from public.product_variants where stock < 0) then
      raise exception 'Cannot add stock >= 0 check: negative stock rows exist; fix them first.';
    end if;
    alter table public.product_variants add constraint stock_non_negative check (stock >= 0);
  end if;
end;
$$;

commit;
