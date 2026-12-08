-- Rollback for 20261203000300_indexes_triggers_audit_and_rpc_hardening.sql
begin;

drop trigger if exists product_variants_set_updated_at on public.product_variants;
drop trigger if exists shipping_areas_set_updated_at on public.spider_store_shipping_areas;
drop trigger if exists audit_settings_changes on public.spider_store_settings;
drop trigger if exists audit_shipping_areas_changes on public.spider_store_shipping_areas;

drop index if exists public.orders_coupon_code_idx;
drop index if exists public.orders_unpaid_pending_idx;
drop index if exists public.product_reviews_user_id_idx;
drop index if exists public.coupon_redemptions_user_id_idx;
drop index if exists public.stock_alerts_variant_id_idx;

commit;
