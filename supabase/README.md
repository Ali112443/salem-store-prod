# White-Label Supabase Production Baseline

This directory initializes a **brand-new, empty Supabase project for one client**. Each client receives an isolated Supabase project, database, Auth tenant, `product-images` Storage bucket, and frontend deployment.

The baseline contains **zero** demo products, coupons, users, or client-specific branding.

## Directory Inventory

| Path | Purpose |
| --- | --- |
| `baseline/00_baseline.sql` | **Core production baseline** (tables, views, `app_private` helpers, RPCs, triggers, consolidated RLS policies, column-level grants, `product-images` bucket/policies, `auth.users` trigger, and blank singleton rows). Idempotent and self-contained. |
| `baseline/01_supplements.sql` | **Supplements store additive baseline** (run after `00_baseline.sql`): adds per-scoop variant `image` exposed via `product_variant_availability`, `spider_store_bundles` + `spider_store_bundle_items` with RLS/grants/audit triggers, HTTPS social link columns on `spider_store_settings`, `old_price > price` offer validation, and pagination index. |
| `setup_new_client.sql` | Identical copy of `baseline/00_baseline.sql` kept at the root of `supabase/` for backwards compatibility and contract tests. |
| `bootstrap/first-admin.sql` | One-time manual promotion of the verified store owner account to `role = 'admin'`. Uses `REPLACE_WITH_ADMIN_EMAIL` sentinel. |
| `bootstrap/shipping-areas-egypt.sql` | **Optional** idempotent seed of the 28 Egyptian delivery areas (27 governorates with Gharbia split into Tanta and El Mahalla El Kubra), all inserted with `delivery_fee = 0.00` and `active = false` (`ON CONFLICT (code) DO NOTHING`) so the owner can set real fees and activate areas in `/admin/settings`. |
| `bootstrap/cron-expire-unpaid.sql` | **Optional** `pg_cron` schedule (`*/15 * * * *`) for `public.expire_unpaid_orders()`. Not part of the main run order; requires `pg_cron` enabled first. |
| `tests/post_install_security_check.sql` | **Read-only** post-install security audit: verifies RLS on all 14 tables, `anon` column grants, function execute ACLs, live `SET LOCAL ROLE anon` allow/deny checks, `security_invoker` views, and storage bucket/policies. |
| `tests/supplements_phase1_model.sql` | Rollback-scoped (`BEGIN ... ROLLBACK`) test suite verifying scoop variants, variant `image` view exposure, stock hiding, bundles RLS/audit, social URL checks, and pagination counts. |
| `tests/stock_alerts_crossing.sql` | Rollback-scoped (`BEGIN ... ROLLBACK`) functional test covering `create_order`, `cancel_own_order`, and low/out-of-stock alert threshold crossings. |
| `preflight.sql` | Read-only catalog, constraint, foreign-key, identity-sequence, privilege, and onboarding-readiness inspection script for the current baseline. |
| `functions/notify-stock-alert/` | Optional Edge Function for delivering `public.stock_alerts` notifications via Telegram or WhatsApp webhook. |
| `legacy/setup_new_client.old.sql` | Archived stale setup script from the drifted migration history. **Do not run.** |
| `migrations/` | Historical development migrations (drifted from the live schema — see `../docs/SCHEMA-AUDIT.md`). **Do not run on new client projects.** |
| `demo/`, `seed_*.sql` | Demo/QA fixtures only. **Never run on a client production project.** |

---

## Client Onboarding Runbook

### Step 1 — Exact SQL Run Order (Supabase SQL Editor)
On a **new, empty** Supabase project, execute in the SQL Editor:
1. **`supabase/baseline/00_baseline.sql`** — builds the core schema, RLS policies, grants, storage bucket, and blank singleton config rows (`spider_store_settings.id = 1`, `stock_alert_settings.id = 1`).
2. **`supabase/baseline/01_supplements.sql`** — applies the idempotent supplements store schema extension (variant `image` column + view update, `spider_store_bundles` & `spider_store_bundle_items`, social URLs on `spider_store_settings`, offer check, and pagination index).
3. *(Complete Step 2 & Step 4 below so the store owner signs up and confirms their email.)*
4. **`supabase/bootstrap/first-admin.sql`** — replace `REPLACE_WITH_ADMIN_EMAIL` with the owner's verified email and run once.
5. **`supabase/tests/post_install_security_check.sql`** *(read-only, can also be run right after Step 2)* — run all sections `(a)` through `(f)` and confirm every output matches its `-- EXPECTED:` comment, including `NOTICE: [PASS] All anon allow/deny runtime checks succeeded`.

*(Optional, separate from main run order)*:
- Run `supabase/bootstrap/shipping-areas-egypt.sql` to pre-load the 28 Egyptian delivery areas (`delivery_fee = 0.00`, `active = false`), then set each fee and activate served areas from `/admin/settings`.
- Enable `pg_cron` under **Database -> Extensions**, then run `supabase/bootstrap/cron-expire-unpaid.sql`.

### Step 2 — Supabase Auth Settings to Check
In the Supabase Dashboard under **Authentication**:
- **Providers -> Email**:
  - **Enable Email Signup** (`Allow new users to sign up`): **ON**
  - **Confirm email**: **ON** (`public.create_order` enforces `email_confirmed_at IS NOT NULL`)
- **URL Configuration**:
  - **Site URL**: `https://<client-domain>`
  - **Redirect URLs**: `https://<client-domain>/**` (remove localhost URLs in production)
- **SMTP Settings**: Configure custom SMTP for the client domain so confirmation and password-reset emails deliver reliably.

### Step 3 — Storage Bucket Check
In **Storage -> Buckets** (or via section `(f)` of `tests/post_install_security_check.sql`), confirm:
- Bucket `product-images` exists with `public = true`, `file_size_limit = 5242880` (5 MiB), and `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp', 'image/avif']`.
- `storage.objects` has the 4 `product_images_*` policies (public read; `public.is_admin()` required for upload, update, and delete).

### Step 4 — Hosting Environment Variables (Frontend)
Set these environment variables in Vercel or Cloudflare Pages before building/deploying:
- `SUPABASE_URL` = `https://<client-project-ref>.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY` = client project's **Publishable (`sb_publishable_...`) or `anon`** key
- `DEMO_MODE` = `false` *(optional; defaults to `false`)*

> **Security Rule:** **NEVER** pass a `sb_secret_...` key or `service_role` JWT to frontend environment variables or `public/config/store.config.json`. Both `scripts/generate-store-config.mjs` and `src/app/runtime-config.ts` reject privileged keys and fail closed.

During `npm run build`, `prebuild` (`scripts/generate-store-config.mjs`) generates `public/config/store.config.json` from those environment variables.

### Step 5 — First Admin & Store Configuration
1. Have the client owner sign up on the deployed storefront and verify their email.
2. Run `supabase/bootstrap/first-admin.sql` with their verified email.
3. Log into `/admin/settings` as the owner and configure store branding, currency (`EGP`, `SAR`, etc.), payment methods, shipping fees, and active shipping areas. Checkout remains blocked by `create_order` until store settings and at least one active shipping area and payment method are configured.

### Step 6 — Post-Install Checklist
- [ ] `supabase/tests/post_install_security_check.sql` passes all 6 checks (`rowsecurity = true` on all 14 tables, `anon` restricted to explicit public columns/views, `product_variants`/`orders`/`profiles`/`stock_alerts`/`spider_store_coupons`/`is_admin()` denied with `42501` for `anon`, `security_invoker = true` on both views, and `product-images` bucket + 4 policies present).
- [ ] `supabase/preflight.sql` reports all 16 public relations, `orders.public_code` constraints/trigger, all 16 functions, 0 FK violations, healthy identity sequences, and `current_admin_count >= 1`.
- [ ] End-to-end test order placed and cancelled on the live domain verifies `orders.public_code` generation and variant stock restoration.
