# Security, QA & Handoff Final Report

**Target Supabase Project:** `impwuikkkzjagpqmnuhp` (`spider-staging`, `eu-central-1`, Postgres 17.12)  
**Production/Client Project Touched:** None (`axkhrfkrdhdzmvgqmukw` was never queried or modified)  
**Git Branch:** `security-hardening` (local only — not pushed, not deployed)  
**Pre-Change Backup Location:** `backups/staging-snapshot-2026-12-03/` (gitignored; contains `data-snapshot.json`, `tables-snapshot.json`, `constraints-snapshot.json`, `functions-snapshot.json`, `all-functions.sql`, `column-grants-snapshot.json`, `phase4-browser-report.json`, `phase4-perf-metrics.json`, and `screenshots/`)

---

## 1. Executive Summary

- **Overall Status:** **Staging Hardened & Verified** — all critical/high security controls enforced at the database/RLS/RPC layer, Task A (non-sequential public order reference code) implemented and verified, `npm run typecheck` (0 errors), `npm run test:all` (37/37 tests passing), `npm run build` (clean production bundle), `npm audit --omit=dev` (0 vulnerabilities), and 38/38 SQL security/abuse assertions passing inside `ROLLBACK` transactions.
- **Findings by Severity:**
  - **Critical:** 0
  - **High:** 1 (Fixed: 1, Remaining: 0)
  - **Medium:** 5 (Fixed: 3, Deferred/Needs Decision: 2)
  - **Low:** 6 (Fixed: 4, Deferred/Needs Decision: 2)

---

## 2. Findings Table

| ID | Severity | Area | Description | Proof | Fix Applied | Re-Test Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | **High** | DB / RLS (`product_variants`) | `authenticated` customers had `SELECT` on all columns of `product_variants` (including exact `stock` & `low_stock_threshold`) via `variants_public_read`. | `information_schema.column_privileges` + `pg_policies` showed `authenticated` could read `stock` directly. | `20261203000200_rls_variants_and_profiles_hardening.sql`: restricted `product_variants` `SELECT` to `is_admin()`, revoked `anon` `SELECT`, backed `product_variant_availability` (`security_invoker=true`) with `app_private.get_product_variant_availability()`. | `anon` -> `42501` blocked; customer -> `0 rows` on `product_variants`, `109 rows` on `product_variant_availability`; admin -> `109 rows`; storefront `/product/48` loads HTTP 200. | **Fixed** |
| **SEC-02** | **Medium** | Privacy / UX (Task A) | Sequential numeric `orders.id` (`Order #N`) was exposed to customers on checkout confirmation, `/orders`, and WhatsApp messages, leaking total store order volume. | Inspected `checkout.html`, `checkout.ts`, `orders.html`, `store.service.ts`. | `20261203000100_public_order_reference_code.sql` + minimal Task A template/TS edits: added unique 8-char non-sequential `orders.public_code`, backfilled 13/13 orders, added `cancel_own_order_by_code`, updated customer UI & WhatsApp. | New orders generate 8-char unambiguous code (e.g., `K97H895G`); 13/13 existing orders backfilled (`0` nulls); customer UI hides `#id`, admin sees both `CODE (#id)`. | **Fixed** |
| **SEC-03** | **Medium** | DB / Auth (`profiles`) | Customers had no mechanism to update their own `display_name` without risking a broad `UPDATE` policy on `profiles` (which houses `role`). Also `profiles.display_name` had no length CHECK. | `pg_policies` showed only `SELECT` on `profiles`; `handle_new_user()` did not truncate `name`. | `20261203000200_rls_variants_and_profiles_hardening.sql`: added `profiles_display_name_length_check` (`<= 80`), truncated in `handle_new_user()`, added narrow `public.update_own_display_name(text)` RPC (`authenticated` only). | Customer can update own `display_name` while `role` remains `'customer'`; `anon` blocked (`42501`); direct `UPDATE profiles SET role='admin'` blocked (`42501`). | **Fixed** |
| **SEC-04** | **Medium** | RPC (`create_order`) | `create_order` locked `product_variants` `FOR UPDATE` and deducted stock *before* validating coupons, allowing invalid coupon spam to cause lock contention on hot variants. Additionally, rolled-back failed attempts do not increment Postgres order rate-limit counters. | Audited `public.create_order` lines 385–495. | `20261203000300_indexes_triggers_audit_and_rpc_hardening.sql`: moved coupon format check, `FOR UPDATE` coupon lock, `min_subtotal`, `max_uses`, and `max_uses_per_user` checks *before* `product_variants` `FOR UPDATE` locking. | Invalid/expired/inactive/below-minimum/over-limit coupons all rejected before variant stock locking; valid coupon + `OUT_OF_STOCK` verified. *(API-layer rate limiting for brute-force coupon guessing remains a WAF/Edge decision).* | **Fixed** *(WAF rate limit recommended)* |
| **SEC-05** | **Medium** | Performance / RLS Advisor | 4 Supabase Performance Advisor `multiple_permissive_policies` WARNs on `product_variants`, `products`, `spider_store_settings`, `spider_store_shipping_areas` due to overlapping `FOR ALL` admin policies + `FOR SELECT` policies. | `get_advisors(type='performance')` reported 4 WARNs. | Authored idempotent `supabase/migrations/20261203000400_consolidate_permissive_policies.sql`. *(Not auto-applied because Supabase MCP cancels `DROP POLICY` in autonomous mode).* | Ready to run once in Supabase SQL Editor. | **Deferred** (manual SQL Editor) |
| **SEC-06** | **Medium** | CSP Header (`vercel.json`) | `Content-Security-Policy` contains `script-src 'self' 'unsafe-inline'`. | Inspected `vercel.json` + built `dist/ng-ecommerce/browser/index.html`. Angular Beasties critical-CSS inliner emits 1 inline `<script>` (`sha256-LMY6wYoFV9I4wWzxaq1N/dTpl4iurQktw706UCHK3vM=`). | Kept safe default to avoid breaking stylesheets; documented 2 safe removal options in Section 8. | Storefront CSS loads cleanly with 0 console/CSP errors. | **Needs Decision** |
| **SEC-07** | **Low** | Edge Function (`notify-stock-alert`) | `supabase/config.toml` sets `verify_jwt = false`. Code checked `x-webhook-secret` via `constantTimeEqual`, but accepted short secrets and leaked raw `readErr.message` on DB read errors. | Audited `supabase/functions/notify-stock-alert/index.ts` & `notifiers.ts`. | Hardened `index.ts` to fail closed (`500`) if `WEBHOOK_SECRET.length < 32` and return generic DB error message. Function is not deployed on staging (`list_edge_functions` = `[]`). | Unit tests (`stock-alerts-notifier.spec.ts`) 5/5 pass. | **Fixed** |
| **SEC-08** | **Low** | DB Triggers | Missing `set_updated_at` triggers on `product_variants` and `spider_store_shipping_areas`. | `pg_trigger` audit in Phase 0. | `20261203000300_indexes_triggers_audit_and_rpc_hardening.sql`: added `product_variants_set_updated_at` and `shipping_areas_set_updated_at`. | Applied cleanly on staging. | **Fixed** |
| **SEC-09** | **Low** | DB Indexes | Missing indexes on FKs (`product_reviews.user_id`, `coupon_redemptions.user_id`, `stock_alerts.variant_id`) and filter columns (`orders.coupon_code`, unpaid pending `orders.created_at`). | `get_advisors(type='performance')` reported 3 `unindexed_foreign_keys` INFOs. | `20261203000300_indexes_triggers_audit_and_rpc_hardening.sql`: added all 5 indexes. | Re-ran Performance Advisor: **0 `unindexed_foreign_keys` warnings remain**. | **Fixed** |
| **SEC-10** | **Low** | Audit Logging | `admin_audit_log` did not record changes to `spider_store_settings` (WhatsApp/payment details/fees) or `spider_store_shipping_areas`. | `pg_trigger` & `log_admin_audit()` audit. | `20261203000300_indexes_triggers_audit_and_rpc_hardening.sql`: extended `log_admin_audit()` and added `audit_settings_changes` + `audit_shipping_areas_changes`. | Applied cleanly on staging. | **Fixed** |
| **SEC-11** | **Low** | Frontend TS (`store.service.ts:339`) | After `OUT_OF_STOCK:<id>`, `store.service.ts` queries `product_variants.select('id, stock, active')` as a customer. With `SEC-01` fixed, this returns `null` and safely falls back to `availableStock = 0`, removing the unavailable line, but makes an unnecessary query. | Code review of `src/app/store.service.ts:335-350`. | Left TS untouched per Safety Rule 7; minimal snippet provided below. | Does not break checkout; falls back cleanly. | **Needs Decision** (TS snippet) |
| **SEC-12** | **Low** | Auth / SEO (`Auth` + `vercel.json`) | Supabase Security Advisor flags `auth_leaked_password_protection` disabled (Pro plan feature). `vercel.json` has `X-Robots-Tag: noindex, nofollow` (intentional for `demo`, must be removed for client production). | `get_advisors(type='security')` + `vercel.json`. | Added both to `HANDOFF_CHECKLIST.md` and Section 9. | Tracked for production go-live. | **Deferred** (prod dashboard/branch) |

### Minimal TypeScript Snippets (for your manual practice — Safety Rule 7)

1. **Remove redundant `product_variants` lookup in `src/app/store.service.ts` (lines 335–350):**
```ts
if (outOfStockVariantId !== null) {
  const { cart: updatedCart, message } = applyOutOfStockToCart(cart, outOfStockVariantId, 0);
  this.saveCart(updatedCart);
  this.memoryOrderAttempt = null;
  try { sessionStorage.removeItem('spider-order-attempt'); } catch {}
  throw new Error(message);
}
```

2. **Optional: Use `cancel_own_order_by_code` in `src/app/store.service.ts` (line 257) so even network payloads avoid numeric IDs:**
```ts
async cancelOrderByCode(publicCode: string) {
  const { data, error } = await this.supabase.rpc('cancel_own_order_by_code', { p_public_code: publicCode });
  if (error) throw new Error(error.message);
  const row = orderRecordFromRpc(data);
  if (!row) throw new Error('The server did not return the cancelled order');
  const updated = toOrder(row as unknown as OrderRow);
  this.orders.update((items) => items.map((order) => order.id === updated.id ? updated : order));
  return updated;
}
```

---

## 3. Permission Matrix (`anon` vs `customer` vs `admin`)

### Tables & Views (`public` schema — RLS enabled on all 12 tables, `security_invoker=true` on both views)

| Object | `anon` | `customer` (`authenticated`) | `admin` (`authenticated` + `is_admin()`) |
| :--- | :--- | :--- | :--- |
| `products` | `SELECT` active only | `SELECT` active only | `SELECT` all, `INSERT`, `UPDATE`, `DELETE` (blocked if ordered) |
| `product_variants` | **DENIED** (`42501`) | **0 rows** (`SELECT` blocked by RLS; writes blocked) | `SELECT` all (incl. `stock`), `INSERT`, `UPDATE`, `DELETE` (blocked if ordered) |
| `product_variant_availability` *(view)* | `SELECT` active variants of active products (no `stock`) | `SELECT` active variants of active products (no `stock`) | `SELECT` active variants of active products |
| `spider_product_categories` *(view)* | `SELECT` active categories | `SELECT` active categories | `SELECT` active categories |
| `profiles` | **DENIED** | `SELECT` own row only; `UPDATE` denied (use `update_own_display_name` RPC) | `SELECT` all; role changes via `admin_set_user_role` |
| `orders` | **DENIED** | `SELECT` own orders only; direct `INSERT`/`UPDATE`/`DELETE` denied | `SELECT` all; `UPDATE` `status`/`payment_status` only (enforced by trigger) |
| `product_reviews` | `SELECT` all (public fields only, no `user_id`) | `SELECT` all; `INSERT` only if `has_delivered_purchase(product_id)`; `DELETE` own | `SELECT` all; `DELETE` any |
| `spider_store_settings` | `SELECT` public storefront columns | `SELECT` all; writes denied | `SELECT`, `INSERT`, `UPDATE`, `DELETE` |
| `spider_store_shipping_areas` | `SELECT` active areas | `SELECT` active areas; writes denied | `SELECT` all, `INSERT`, `UPDATE`, `DELETE` |
| `spider_store_coupons` | **DENIED** | **0 rows** (writes denied) | `SELECT`, `INSERT`, `UPDATE`, `DELETE` |
| `coupon_redemptions` | **DENIED** | `SELECT` own rows only; writes denied | `SELECT` all; writes via `create_order` only |
| `admin_audit_log` | **DENIED** | **0 rows** (writes denied) | `SELECT` all; writes via triggers only |
| `stock_alert_settings` | **DENIED** | **0 rows** (writes denied) | `SELECT`, `INSERT`, `UPDATE` |
| `stock_alerts` | **DENIED** | **0 rows** (writes denied) | `SELECT` all; writes via trigger/service_role only |

### Functions (`public` & `app_private`)

| Function | Security | `search_path` | `anon` | `customer` | `admin` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `create_order` | `DEFINER` | `""` | Denied | Allowed (own user, confirmed email) | Allowed |
| `cancel_own_order` / `cancel_own_order_by_code` | `DEFINER` | `""` | Denied | Allowed (own `Processing` orders only) | Allowed (own) |
| `update_own_display_name` | `DEFINER` | `""` | Denied | Allowed (own `display_name` only, 1–80 chars) | Allowed (own) |
| `has_delivered_purchase` | `DEFINER` | `""` | Denied | Allowed (scoped to `auth.uid()`) | Allowed |
| `is_admin` | `DEFINER` | `""` | Denied | Allowed (returns `false`) | Allowed (returns `true`) |
| `admin_set_user_role` | `DEFINER` | `""` | Denied | Rejected (`42501`) | Allowed (protects last admin) |
| `spider_admin_dashboard` | `DEFINER` | `""` | Denied | Rejected (`42501`) | Allowed |
| `spider_admin_statistics` | `DEFINER` | `""` | Denied | Rejected (`42501`) | Allowed |
| `expire_unpaid_orders` & all 12 trigger/internal helpers | Mixed | `""` | Denied | Denied (`postgres` / `pg_cron` only) | Denied (cron/triggers only) |
| `app_private.get_product_variant_availability` | `DEFINER` | `""` | Allowed (via view) | Allowed (via view) | Allowed (via view) |

### Storage Buckets & Realtime
- **`storage.buckets` (`product-images`):** Public read (`5 MiB` max, `image/jpeg|png|webp|avif`); `INSERT`/`UPDATE`/`DELETE` restricted to `authenticated` AND `public.is_admin()`.
- **Realtime (`supabase_realtime` publication):** `tables: null` (0 tables published; customers cannot subscribe to any table stream).

---

## 4. Task A Result: Non-Sequential Public Order Reference Code

- **Database (`20261203000100_public_order_reference_code.sql`):**
  - Added `orders.public_code text NOT NULL UNIQUE CHECK (public_code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$')`.
  - Server-side `BEFORE INSERT` trigger `orders_set_public_code` generates an 8-char random code via `extensions.gen_random_bytes(8)` with collision checking, ignoring any client input.
  - Backfilled all 13 existing staging orders (`null_codes = 0`, `unique_codes = 13`, e.g., `RNJBF773`, `UT5WMUQ4`).
  - Added `cancel_own_order_by_code(p_public_code text)` and added `public_code` to `spider_admin_dashboard().recent_orders`.
- **Minimal Frontend Files & Lines Changed:**
  - `src/app/store.service.ts` (lines 55, 73, 97, 106, 242–243): added `publicCode` to `Order` / `OrderRow` / `AdminDashboardSummary` and enabled searching by `public_code`.
  - `src/app/checkout/checkout.ts` (lines 37, 105, 120): added `orderCode` signal set from `order.publicCode`; updated WhatsApp message to `Order reference: ${order.publicCode}`.
  - `src/app/checkout/checkout.html` (lines 21, 42): replaced `#{{ orderId() }}` with `{{ orderCode() }}`.
  - `src/app/orders/orders.html` (lines 87, 120, 190–191): replaced `#{{ order.id }}` with `{{ order.publicCode }}` for customers; admins see `{{ order.publicCode }} (#{{ order.id }})` on order cards and recent orders, and can search by order code or ID.
- **Proof:** Regex scan of `src/` confirms zero remaining customer-facing `Order #` or `#{{ order.id }}` renders; SQL tests confirm `create_order` returns 8-char `public_code` and other customers cannot read or cancel it; production build + 37/37 tests pass.

---

## 5. Performance Report

*Note: `npx --yes lighthouse` timed out downloading Lighthouse CLI on Windows (`ETIMEDOUT`), so real Core Web Vitals and transfer metrics were captured directly via headless Chrome DevTools Protocol (CDP) on the production build (`dist/ng-ecommerce/browser`) against `spider-staging` (desktop 1440×900 unthrottled & mobile 375×812 with 4× CPU throttle + Slow 4G network emulation).*

### Production Bundle (`npm run build`)
- **Initial Bundle:** `648.80 kB` raw / **`155.51 kB` estimated transfer** (`chunk-CgggRl6C.js` 123.08 kB, `main.js` 28.41 kB, `styles.css` 4.02 kB).
- **Lazy Routes:** All major pages (`admin-statistics`, `admin-products`, `orders`, `checkout`, `product-detail`, `admin-settings`, `cart`, `my-wishlist`, `my-profile`) are properly code-split.

### Measured Chrome CDP Core Web Vitals

| Page / Profile | FCP | LCP | CLS | DCL | Load | Transfer (uncompressed localhost) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Home — Desktop (1440px) | `392 ms` | `488 ms` | `0.4495` | `307 ms` | `395 ms` | `2,092 KB` (14 reqs) |
| Home — Mobile Slow 4G (375px, 4× CPU) | `4,252 ms` | `4,252 ms` | `0.3404` | `3,875 ms` | `3,876 ms` | `636 KB` (8 reqs) |
| Product Detail — Desktop (1440px) | `152 ms` | `740 ms` | `0.9424` | `116 ms` | `221 ms` | `663 KB` (12 reqs) |
| Product Detail — Mobile Slow 4G | `4,204 ms` | `4,204 ms` | `4.6808` | `3,854 ms` | `3,855 ms` | `663 KB` (8 reqs) |
| Cart — Desktop (1440px) | `184 ms` | `184 ms` | `0.2578` | `134 ms` | `257 ms` | `655 KB` (8 reqs) |
| Cart — Mobile Slow 4G | `4,236 ms` | `4,236 ms` | `4.8369` | `3,872 ms` | `3,873 ms` | `655 KB` (8 reqs) |

### Top Performance Recommendations (Frontend CSS/Assets)
1. **Eliminate high CLS (`0.26–4.84`):** Give `<main>` a `min-height: 70vh` and reserve fixed aspect-ratio/height skeletons for hero, product detail gallery, and cart container so the footer does not jump downward when async Supabase data arrives.
2. **Compress product images to WebP/AVIF:** Two uploaded product photos on staging are large JPEGs (`~1.4 MB` total on Home). Converting uploads to WebP (`<= 120 KB`, `width="400" height="500"`) will cut Home transfer by >60%.
3. **Remove unused Angular Material theme:** `angular.json` imports `@angular/material/prebuilt-themes/azure-blue.css` (and has a duplicate `anyComponentStyle` budget entry). Removing unused Material CSS/CDK dependencies shrinks initial JS/CSS.
4. **Compression on hosting:** Vercel serves Brotli/gzip (`~155 KB` vs `636 KB` raw localhost), which will dramatically lower Mobile Slow 4G FCP/LCP.

---

## 6. Real-User Browser Simulation Results (Phase 4)

- **Journeys Verified (Headless Chrome CDP against `spider-staging`):**
  - Landed on Home (`/`) -> 12/12 images loaded (0 broken), 24 product links rendered.
  - Browsed `/products` -> opened `/product/48` (`Structured 6-Panel Performance Cap`) -> verified `product_variant_availability` returned HTTP 200 after locking down `product_variants` -> clicked Add to Cart -> verified `/cart` displays item & `EGP 590` subtotal.
  - Verified all 6 protected routes as logged-out user: `/checkout`, `/orders`, `/profile` redirected to `/sign-in?returnUrl=...`; `/admin`, `/admin/settings`, `/admin/statistics` redirected to `/`.
  - Verified responsive layout with **0 horizontal overflow (`overflowX: false`)** across all 5 widths: `320px`, `375px`, `768px`, `1024px`, `1440px`.
  - Verified `localStorage` contains only `theme` and `iron-cart` (no secrets, no PII), `sessionStorage` empty, `cookies` empty.
- **Console Errors / Warnings:** **0**
- **Network Failures (4xx/5xx):** **0**
- **Supabase Endpoints Observed:** `spider_product_categories`, `spider_store_settings`, `spider_store_shipping_areas`, `products`, `product_variant_availability`, `product_reviews`, `storage/v1/object/public/product-images/*` (zero calls to `product_variants` or `spider_store_coupons`).
- **Screenshots Saved:**
  - `backups/staging-snapshot-2026-12-03/screenshots/home-desktop-1440.png`
  - `backups/staging-snapshot-2026-12-03/screenshots/products-desktop-1440.png`
  - `backups/staging-snapshot-2026-12-03/screenshots/product-detail-desktop-1440.png`
  - `backups/staging-snapshot-2026-12-03/screenshots/cart-desktop-1440.png`
  - `backups/staging-snapshot-2026-12-03/screenshots/home-mobile-375.png`

---

## 7. Migrations, Rollbacks, Backup & Branch

- **Git Branch:** `security-hardening`
- **Staging Backup:** `backups/staging-snapshot-2026-12-03/` (gitignored)
- **Migrations Applied to `spider-staging` (`impwuikkkzjagpqmnuhp`):**
  1. `supabase/migrations/20261203000100_public_order_reference_code.sql` -> Rollback: `supabase/migrations/rollback/20261203000100_public_order_reference_code_rollback.sql`
  2. `supabase/migrations/20261203000200_rls_variants_and_profiles_hardening.sql` -> Rollback: `supabase/migrations/rollback/20261203000200_rls_variants_and_profiles_hardening_rollback.sql`
  3. `supabase/migrations/20261203000300_indexes_triggers_audit_and_rpc_hardening.sql` -> Rollback: `supabase/migrations/rollback/20261203000300_indexes_triggers_audit_and_rpc_hardening_rollback.sql`
- **Optional Migration (Manual SQL Editor):**
  4. `supabase/migrations/20261203000400_consolidate_permissive_policies.sql` (clears 4 `multiple_permissive_policies` Performance Advisor WARNs).
- **Phase 6 Handoff Artifacts Created:**
  - `supabase/setup_new_client.sql` (single idempotent setup script generated from all 14 files in `supabase/migrations/`)
  - `supabase/seed_qa_demo.sql` (lightweight QA-only seed; zero staging data)
  - `HANDOFF_CHECKLIST.md`
  - `ADMIN_GUIDE_AR.md`

---

## 8. "Needs My Decision", "Risks I Could Not Test" & Staging Cleanup Notes

### Needs Your Decision
1. **CSP `script-src 'unsafe-inline'`:** Either set `"inlineCritical": false` in `angular.json` (allowing pure `script-src 'self'`, `styles.css` is only 4.02 kB gzipped) OR replace `'unsafe-inline'` with `'sha256-LMY6wYoFV9I4wWzxaq1N/dTpl4iurQktw706UCHK3vM='` (must be re-hashed if Angular updates Beasties).
2. **Apply `20261203000400_consolidate_permissive_policies.sql`** in Supabase SQL Editor to clear the 4 `multiple_permissive_policies` performance warnings.
3. **Optional TypeScript cleanups (Section 2 snippets):** Remove the now-redundant `product_variants` query on `OUT_OF_STOCK` in `src/app/store.service.ts:339`, and optionally switch customer cancellation to `cancel_own_order_by_code`.
4. **Coupon brute-force protection:** Since rolled-back Postgres exceptions cannot persist attempt counters, consider using 8+ random-character coupon codes and adding Cloudflare/Vercel WAF rate limiting if public promo codes are heavily used.
5. **Vercel Demo Deploy:** Because Safety Rule 6 forbids deploying/pushing while your final note asked to deploy if everything is ready, nothing was pushed or deployed yet. Confirm if you want `security-hardening` merged/deployed to Vercel.

### Risks I Could Not Test Directly
- **Live Supabase Auth Dashboard Settings** (Confirm email toggle, custom SMTP, redirect URL allowlist, CAPTCHA, Auth rate limits, and PITR/backup status) cannot be read via Postgres SQL; verify manually in the Supabase Dashboard.
- **Full Throwaway Local DB Rebuild:** Local `psql.exe` 17.12 is installed, but Windows Service Control Manager / local Postgres credentials were not available in the sandbox to spin up a throwaway instance; `supabase/setup_new_client.sql` was assembled directly from the 14 ordered migrations and verified against `spider-staging`. Test it once on the brand-new client project before go-live.
- **Authenticated Live Browser Checkout & Full Lighthouse CLI Score:** Authenticated order creation/cancellation/expiry/stock-restore and coupon limits were thoroughly tested via SQL (`38/38` assertions passed), while headless Chrome verified the unauthenticated storefront, `product_variant_availability`, Add-to-Cart, route guards, responsive widths, and CDP Core Web Vitals.

### Staging Data to Clean Before Any Demo/Handoff (Not Deleted)
- `spider-staging` currently holds **60 `auth.users`** (including load-test accounts), **13 test orders**, and **12 products**. Never copy staging data into production; use `supabase/setup_new_client.sql` on a fresh client Supabase project.

---

## 9. Remaining Before Go-Live

- [ ] Deploy to hosting (Vercel)
- [ ] Connect the custom domain (HTTPS)
- [ ] Production Supabase setup from `supabase/setup_new_client.sql` (+ optional `20261203000400_consolidate_permissive_policies.sql`)
- [ ] Configure custom SMTP (SPF/DKIM/DMARC)
- [ ] Enable Confirm email ON (+ Leaked Password Protection & CAPTCHA in Supabase Auth dashboard)
- [ ] Remove `X-Robots-Tag: noindex, nofollow` from `vercel.json` on the client production branch
- [ ] Client handoff (`HANDOFF_CHECKLIST.md` + `ADMIN_GUIDE_AR.md`)
- [ ] *(Open items noted explicitly)*: Decide on CSP `script-src` (`inlineCritical: false`), optionally apply the 2 small TS snippets in `store.service.ts`, and verify `setup_new_client.sql` on the brand-new empty client Supabase project during provisioning.
