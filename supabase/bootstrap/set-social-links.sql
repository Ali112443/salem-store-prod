-- ============================================================================
-- DR. Salem Store — Footer Social Media Links Bootstrap (Idempotent)
-- ============================================================================
-- Run in the Supabase SQL Editor AFTER:
--   1. supabase/baseline/00_baseline.sql
--   2. supabase/baseline/01_supplements.sql
--
-- Updates ONLY whatsapp_url, tiktok_url, instagram_url, and facebook_url on the
-- singleton row public.spider_store_settings (id = 1).
-- Leaves whatsapp_number (the checkout order summary number) and all other
-- store configuration columns untouched.
-- ============================================================================

begin;

insert into public.spider_store_settings (
  id,
  whatsapp_url,
  tiktok_url,
  instagram_url,
  facebook_url
)
values (
  1,
  'https://chat.whatsapp.com/Dz7mbOrh7ca8fzEWLCP6a0',
  'https://www.tiktok.com/@dr.salem.store',
  'https://www.instagram.com/dr_salem_store',
  ''
)
on conflict (id) do update
set whatsapp_url  = excluded.whatsapp_url,
    tiktok_url    = excluded.tiktok_url,
    instagram_url = excluded.instagram_url,
    facebook_url  = excluded.facebook_url,
    updated_at    = now();

commit;
