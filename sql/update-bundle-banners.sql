-- perf-fixes step 1: point bundles 2, 3, 4 at the re-encoded WebP banners.
--
-- Old images were 1920x600 PNGs saved with a .jpg name (1.17-1.22 MB each, served as image/jpeg).
-- New images: 1600x500 WebP q82 (65-66 KB each), Cache-Control: public, max-age=31536000.
-- The old Storage objects are NOT deleted, so sql/update-bundle-banners.rollback.sql restores them.
--
-- Safety: each row is matched on BOTH id and its current (old) image URL; the block aborts
-- unless exactly 3 rows change. Re-running after success changes nothing and aborts (0 rows).
-- Review first, then run in the Supabase SQL editor (prod). NOT applied by Claude.

begin;

do $$
declare
  v_updated integer;
begin
  update public.spider_store_bundles as b
  set image = m.new_image
  from (values
    (2::bigint,
     'https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/085-bundle-creapower-30-scoop-gift.jpg',
     'https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/cleaned-banners/085-bundle-creapower-30-scoop-gift-1600x500.webp'),
    (3::bigint,
     'https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/086-bundle-creapower-50scoop-gift.jpg',
     'https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/cleaned-banners/086-bundle-creapower-50scoop-gift-1600x500.webp'),
    (4::bigint,
     'https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/087-bundle-creapower-80scoop-gift.jpg',
     'https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/cleaned-banners/087-bundle-creapower-80scoop-gift-1600x500.webp')
  ) as m(id, old_image, new_image)
  where b.id = m.id
    and b.image = m.old_image;

  get diagnostics v_updated = row_count;
  if v_updated <> 3 then
    raise exception 'Expected to update 3 bundles, updated %. Nothing changed (rolled back).', v_updated;
  end if;
end $$;

-- Check before committing:
select id, image from public.spider_store_bundles where id in (2, 3, 4) order by id;

commit;
