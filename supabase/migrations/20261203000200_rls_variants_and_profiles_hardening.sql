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
