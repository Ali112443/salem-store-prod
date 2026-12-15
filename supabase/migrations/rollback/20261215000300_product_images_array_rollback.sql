-- Rollback for 20261215000300_product_images_array.sql.
-- Deploy the app version without `images` in PUBLIC_PRODUCT_COLS FIRST,
-- otherwise product queries fail once the column is gone.
-- Hover images stored in images[2] are lost (their files stay in storage).

begin;
alter table public.products drop constraint if exists products_images_no_blank;
alter table public.products drop column if exists images;
commit;
