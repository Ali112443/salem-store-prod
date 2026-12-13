-- Rollback for 20261213000200_variant_flavor_support.sql
-- That migration only added column comments; this removes them. No data is touched.

begin;

comment on column public.products.colors is null;
comment on column public.product_variants.color is null;

commit;
