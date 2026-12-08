-- Proposed composite indexes from Task 2 bottleneck analysis (NOT APPLIED).
-- Covers per-user pending-order count, per-user coupon redemption count,
-- and admin/statistics status + date-range aggregations.
-- Target: STAGING (review before applying).

begin;

create index if not exists orders_user_status_payment_idx
  on public.orders (user_id, status, payment_status);

create index if not exists coupon_redemptions_code_user_idx
  on public.coupon_redemptions (coupon_code, user_id);

create index if not exists orders_status_created_at_idx
  on public.orders (status, created_at desc);

commit;
