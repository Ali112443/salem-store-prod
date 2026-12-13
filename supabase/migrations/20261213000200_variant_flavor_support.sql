-- Flavor support for product variants (size + flavor).
--
-- No new column is needed. Variants already have a second axis next to size:
--   products.colors[]          -> list of flavors of a product
--   product_variants.color     -> the flavor of one variant
-- The existing machinery already handles it end to end:
--   * products_sync_variants trigger creates one variant per size x flavor (stock 0),
--     and deactivates (never deletes) variants whose flavor is removed;
--   * unique (product_id, size, color) keeps one row per size + flavor;
--   * create_order validates size and color against the product, locks and decrements
--     the exact variant, and stores 'color' on every order line;
--   * stock alerts label variants "(color / size)".
-- Unflavored products keep the internal value 'Standard', which the storefront hides.
-- So existing products, carts and orders behave exactly as before.
--
-- This migration is additive and only documents that meaning on the columns.
-- Rollback: rollback/20261213000200_variant_flavor_support_rollback.sql

begin;

comment on column public.products.colors is
  'Flavors of the product (one variant per size x flavor). Unflavored products use the internal value ''Standard'', hidden in the storefront.';

comment on column public.product_variants.color is
  'Flavor of this variant. ''Standard'' = unflavored (hidden in the storefront). Sent as "color" to create_order and stored on order lines.';

commit;

-- Verification: both comments are set.
select
  col_description('public.products'::regclass,
    (select attnum from pg_attribute where attrelid = 'public.products'::regclass and attname = 'colors')) as products_colors_comment,
  col_description('public.product_variants'::regclass,
    (select attnum from pg_attribute where attrelid = 'public.product_variants'::regclass and attname = 'color')) as variants_color_comment;
