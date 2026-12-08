-- One-time first-admin bootstrap for a fresh client project.
-- 1. Create/invite and verify the owner account in Supabase Auth.
-- 2. Replace the sentinel email below with that exact verified email.
-- 3. Run this manually in that project's SQL Editor as the project owner.
-- This file contains no credentials and is not part of automatic migrations.

do $bootstrap$
declare
  v_admin_email text := 'emaraaali5@gmail.com';
  v_user_id uuid;
begin
  if v_admin_email = 'emaraaali5@gmail.com'
     or length(trim(v_admin_email)) = 0 then
    raise exception 'Replace the admin email sentinel before running this script';
  end if;

  select id into strict v_user_id
  from auth.users
  where lower(email) = lower(trim(v_admin_email))
    and email_confirmed_at is not null;

  update public.profiles
  set role = 'admin'
  where id = v_user_id;

  if not found then
    raise exception 'Verified Auth user has no profile; confirm the profile trigger completed';
  end if;
end;
$bootstrap$;
