-- ============================================================================
-- Returns after Shipped / Delivered: admin-only "Return / restock".
-- NOT APPLIED. Apply after 20261214000300. Staging first, then production.
-- ============================================================================
--
-- Why: a Shipped/Delivered order can't be Cancelled (enforce_order_transitions), so returned goods
-- were never added back to stock.
--
-- Design:
--   * public.order_returns: one row per returned order. PRIMARY KEY (order_id) is the
--     "can run only once per order" flag. It is a separate table instead of a new column on
--     public.orders because enforce_order_transitions() rejects any change to orders other than
--     status/payment fields; a column would mean rewriting that critical trigger.
--   * public.admin_return_restock_order(order_id, reason): SECURITY DEFINER, admin only, idempotent.
--     Locks the order, and if it was already returned, returns the existing row WITHOUT touching
--     stock. Otherwise it adds each line's quantity back (variants locked in id order), stores the
--     reason + exact quantities, and writes an admin_audit_log row. The order's status is not
--     changed (Shipped/Delivered stay as they are; there is no 'Returned' status).
--   * Each variant stock change is also logged by the existing product_variants audit trigger.
-- ============================================================================

begin;

create table if not exists public.order_returns (
  order_id bigint primary key references public.orders (id) on delete restrict,
  reason text not null,
  restocked_lines jsonb not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint order_returns_reason_check check (length(trim(reason)) between 3 and 500),
  constraint order_returns_lines_check check (jsonb_typeof(restocked_lines) = 'array')
);

comment on table public.order_returns is
  'One row per order returned after Shipped/Delivered; written only by admin_return_restock_order().';

alter table public.order_returns enable row level security;
revoke all on table public.order_returns from public, anon, authenticated;
grant select on table public.order_returns to authenticated;

drop policy if exists order_returns_admin_read on public.order_returns;
create policy order_returns_admin_read on public.order_returns
  for select to authenticated
  using (public.is_admin());

create or replace function public.admin_return_restock_order(p_order_id bigint, p_reason text)
returns public.order_returns
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
  v_order public.orders%rowtype;
  v_return public.order_returns%rowtype;
  v_line jsonb;
  v_vid bigint;
  v_qty integer;
  v_totals jsonb := '{}'::jsonb;
  v_key text;
  v_stock_after integer;
  v_restocked jsonb := '[]'::jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'RETURN_REASON_REQUIRED: enter a reason of 3 to 500 characters';
  end if;

  -- Serializes concurrent returns of the same order.
  select * into v_order from public.orders o where o.id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  -- Idempotent: a second call never adds stock again.
  select * into v_return from public.order_returns r where r.order_id = p_order_id;
  if found then
    return v_return;
  end if;

  if v_order.status not in ('Shipped', 'Delivered') then
    raise exception 'ORDER_NOT_RETURNABLE: only Shipped or Delivered orders can be returned (this one is %)', v_order.status;
  end if;
  if not v_order.stock_deducted then
    raise exception 'ORDER_NOT_RETURNABLE: stock was not deducted for this order';
  end if;
  if jsonb_typeof(v_order.lines) is distinct from 'array' or jsonb_array_length(v_order.lines) = 0 then
    raise exception 'Invalid order lines; cannot restore stock';
  end if;

  -- Sum quantities per variant (same mapping as enforce_order_transitions uses for cancellations).
  for v_line in select value from jsonb_array_elements(v_order.lines) loop
    v_qty := (v_line->>'quantity')::integer;
    if v_qty is null or v_qty < 1 then
      raise exception 'Malformed order line';
    end if;
    v_vid := nullif(v_line->>'variant_id', '')::bigint;
    if v_vid is null then
      select pv.id into v_vid
      from public.product_variants pv
      where pv.product_id = coalesce(v_line->>'product_id', v_line#>>'{product,id}')::bigint
        and pv.size = v_line->>'size'
        and pv.color = v_line->>'color';
    end if;
    if v_vid is null then
      raise exception 'Cannot map order line to a variant';
    end if;
    v_totals := jsonb_set(
      v_totals, array[v_vid::text],
      to_jsonb(coalesce((v_totals->>v_vid::text)::integer, 0) + v_qty)
    );
  end loop;

  -- Add stock back in deterministic variant-id order (same lock order as create_order).
  for v_key in select k from jsonb_object_keys(v_totals) k order by k::bigint loop
    v_vid := v_key::bigint;
    v_qty := (v_totals->>v_key)::integer;
    update public.product_variants pv
    set stock = pv.stock + v_qty, updated_at = now()
    where pv.id = v_vid
    returning pv.stock into v_stock_after;
    if not found then
      raise exception 'Variant % missing during return restock', v_vid;
    end if;
    v_restocked := v_restocked || jsonb_build_array(
      jsonb_build_object('variant_id', v_vid, 'quantity', v_qty, 'stock_after', v_stock_after)
    );
  end loop;

  insert into public.order_returns (order_id, reason, restocked_lines, created_by)
  values (p_order_id, v_reason, v_restocked, auth.uid())
  returning * into v_return;

  insert into public.admin_audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (
    auth.uid(), 'INSERT', 'order_returns', p_order_id::text,
    jsonb_build_object('order_status', v_order.status, 'payment_status', v_order.payment_status),
    to_jsonb(v_return)
  );

  return v_return;
end;
$$;

revoke all on function public.admin_return_restock_order(bigint, text) from public, anon;
grant execute on function public.admin_return_restock_order(bigint, text) to authenticated;

commit;

-- Verify (read-only):
--   select order_id, reason, restocked_lines, created_at from public.order_returns order by created_at desc limit 20;
--   select * from public.admin_audit_log where table_name = 'order_returns' order by created_at desc limit 20;
