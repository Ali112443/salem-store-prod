-- Ordered product images: images[1] = main image, images[2] = hover image
-- (usually the Nutrition Facts label). Postgres arrays are 1-based; in the
-- app (JavaScript) these are images[0] and images[1].
--
-- The old single `image` column stays and is kept equal to images[1] by the
-- app, because orders, cart, bundles and admin_delete_product still read it.
--
-- public.products uses COLUMN-LEVEL grants (see baseline), so the new column is
-- granted to the same roles as `image`:
--   * SELECT to anon, authenticated: the storefront reads it.
--   * INSERT/UPDATE to authenticated: the admin form writes it. The existing
--     RLS policies still allow writes for admins only.
--
-- Product #102 is edited manually by the owner and is NOT backfilled; the app
-- falls back to its `image` column, so it keeps working unchanged.
--
-- Run AFTER 20261215000100 and 20261215000200, and BEFORE deploying the
-- frontend that selects `images`. Safe to run twice.
-- Rollback: rollback/20261215000300_product_images_array_rollback.sql

begin;

alter table public.products
  add column if not exists images text[] not null default '{}';

grant select (images) on table public.products to anon, authenticated;
grant insert (images), update (images) on table public.products to authenticated;

-- Backfill: every existing product (except #102) gets its current image as images[1].
-- Fires no variant sync and no audit row (only `images` and `updated_at` change).
update public.products
set images = array[image]
where cardinality(images) = 0
  and image is not null
  and length(trim(image)) > 0
  and id <> 102;

-- No blank entries in the array.
alter table public.products
  drop constraint if exists products_images_no_blank;
alter table public.products
  add constraint products_images_no_blank
  check (array_position(images, '') is null);

commit;

-- Check: should return 0 (#102 is excluded on purpose).
-- select count(*) from public.products
-- where id <> 102 and (cardinality(images) = 0 or images[1] is distinct from image);
