-- Rollback for supabase/migrations/20261214000200_revoke_rls_auto_enable.sql
-- Restores the previous (default) EXECUTE grants on public.rls_auto_enable().
-- Note: this re-opens /rest/v1/rpc/rls_auto_enable to anon and authenticated, as before.

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is null then
    raise notice 'public.rls_auto_enable() does not exist; nothing to restore.';
    return;
  end if;

  grant execute on function public.rls_auto_enable() to public;
  grant execute on function public.rls_auto_enable() to anon;
  grant execute on function public.rls_auto_enable() to authenticated;
end $$;
