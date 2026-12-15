-- Ordered product images: images[1] = main image, images[2] = hover image
-- (usually the Nutrition Facts label). Postgres arrays are 1-based; in the
-- app (JavaScript) these are images[0] and images[1].
--
-- The old single `image` column stays and is kept equal to images[1] by the
-- app, because orders, cart, bundles and admin_delete_product still read it.
--
-- Run manually in the Supabase SQL editor. Safe to run twice.

begin;

alter table public.products
  add column if not exists images text[] not null default '{}';

-- Backfill: every existing product gets its current image as images[1].
update public.products
set images = array[image]
where cardinality(images) = 0
  and image is not null
  and length(trim(image)) > 0;

-- No blank entries in the array.
alter table public.products
  drop constraint if exists products_images_no_blank;
alter table public.products
  add constraint products_images_no_blank
  check (array_position(images, '') is null);

commit;

-- Check: should return 0.
-- select count(*) from public.products where cardinality(images) = 0 or images[1] is distinct from image;
