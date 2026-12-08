# Pre-Sale Production Readiness Checklist

Run through every item below before launching a live sale or enabling traffic on production.

## 1. Auth & Role Privileges
- [ ] **Restore Supabase Auth rate limits:** Revert the temporary staging Auth sign-in rate-limit increase back to the production-safe baseline in **Authentication -> Rate Limits**.
- [ ] **Revoke temporary `service_role` grants:** Revoke any ad-hoc `service_role` table grants added manually during staging load testing, keeping only explicit migration-defined grants (`select, update(status, attempts, last_error, sent_at), delete` on `public.stock_alerts`).
- [ ] **Verify admin count & RLS:** Confirm only intended staff accounts have `profiles.role = 'admin'` and run `node tests/security/run-security-tests.mjs` against staging (0 failures).

## 2. Secrets & Edge Functions
- [ ] **Set & rotate Edge Function secrets:** Generate a fresh production `WEBHOOK_SECRET` (`openssl rand -hex 32` — never reuse staging's secret) and set `NOTIFIER` + channel credentials (`TELEGRAM_*` or `WHATSAPP_*` + `OWNER_WHATSAPP_NUMBER`) via `supabase secrets set`.
- [ ] **Confirm zero secrets in public config/tables:** Verify `public/config/store.config.json` contains only `supabaseUrl` + `supabasePublishableKey`, and `spider_store_settings.whatsapp_number` holds the public store contact (never the owner's private alert number).

## 3. Database Migrations & Index Decision
- [ ] **Review & apply pending migrations in order:** Apply `20261201000400_admin_statistics_rpc.sql` and `20261201000500_low_stock_alerts.sql` on staging first, verify, then apply on production.
- [ ] **Decide on `20261201000300_load_test_proposed_indexes.sql`:** Run `load-tests/bottleneck-queries.sql` (`EXPLAIN (ANALYZE, BUFFERS)`) on staging; explicitly apply `20261201000300` if sequential scans appear on `orders` / `coupon_redemptions`, or archive/skip if covered (`orders_status_created_at_idx` is already created idempotently in `000400`).

## 4. Test Artifacts & Staging Hygiene
- [ ] **Clean load-test users & fixtures:** Run `node load-tests/correctness.mjs --cleanup` on staging so all `[LOADTEST]` products, coupons, orders, `stock_alerts`, and `loadtest+NN@example.test` Auth users are deleted.
- [ ] **Delete cached session tokens:** Remove `load-tests/.session-cache.json` from local disk (`rm -f load-tests/.session-cache.json`) and confirm `git status` shows no `.env*` or `.session-cache.json` files.

## 5. Low-Stock Webhook Cutover
- [ ] **Staging pass before production webhook:** Confirm `supabase/tests/stock_alerts_crossing.sql` passes all 6 cases and a real staging stock crossing delivers a Telegram/WhatsApp message (`stock_alerts.status = 'sent'`).
- [ ] **Enable production webhook last:** Deploy `notify-stock-alert --no-verify-jwt` to production and enable the `public.stock_alerts` `INSERT` Database Webhook **only after** the staging end-to-end check passes.
