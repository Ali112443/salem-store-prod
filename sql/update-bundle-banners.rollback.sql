-- Rollback for sql/update-bundle-banners.sql
-- Restores the original banner URLs for bundles 2, 3, 4. The original Storage objects were never
-- deleted, so these URLs still resolve. Matched on id AND the new URL; aborts unless exactly 3 rows change.

begin;

do $$
declare
  v_updated integer;
begin
  update public.spider_store_bundles as b
  set image = m.old_image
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
    and b.image = m.new_image;

  get diagnostics v_updated = row_count;
  if v_updated <> 3 then
    raise exception 'Expected to restore 3 bundles, restored %. Nothing changed (rolled back).', v_updated;
  end if;
end $$;

select id, image from public.spider_store_bundles where id in (2, 3, 4) order by id;

commit;
