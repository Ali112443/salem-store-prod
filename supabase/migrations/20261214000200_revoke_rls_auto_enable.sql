-- perf-fixes step 7a: stop exposing public.rls_auto_enable() through the Data API.
--
-- Supabase security advisor (2026-12-14): "Function public.rls_auto_enable() can be executed by the
-- anon role as a SECURITY DEFINER function via /rest/v1/rpc/rls_auto_enable" (and by authenticated).
--
-- Who calls it: nothing in this repository (app, scripts, edge functions, migrations) references it.
-- It is not created by any migration here; it is most likely the helper behind Supabase's
-- "automatically enable RLS on new tables" option, invoked by an EVENT TRIGGER on DDL.
-- PostgreSQL checks EXECUTE on a trigger function only when the trigger is created, not when it
-- fires, so revoking EXECUTE from the API roles does not stop that event trigger from working.
-- postgres / service_role / supabase_admin keep EXECUTE.
--
-- READ-ONLY PRE-CHECK (run first, in the SQL editor):
--   select p.oid::regprocedure as function, p.prosecdef as security_definer,
--          pg_get_function_result(p.oid) as returns,
--          array(select e.evtname from pg_event_trigger e where e.evtfoid = p.oid) as event_triggers,
--          has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
--          has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname = 'rls_auto_enable';
--
-- Expected: one row; returns "event_trigger" and/or listed event_triggers; both *_can_execute = true.
-- After this migration both *_can_execute = false.
--
-- NOT applied by Claude. Rollback: supabase/migrations/rollback/20261214000200_revoke_rls_auto_enable_rollback.sql

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is null then
    raise notice 'public.rls_auto_enable() does not exist; nothing to revoke.';
    return;
  end if;

  revoke execute on function public.rls_auto_enable() from public;
  revoke execute on function public.rls_auto_enable() from anon;
  revoke execute on function public.rls_auto_enable() from authenticated;
end $$;
