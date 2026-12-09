# Client Handoff & Onboarding Runbook

Use this runbook when provisioning a brand-new production store for a client. Always create an isolated Supabase project per client — never reuse a staging or demo Supabase project.

## 1. Create Production Supabase Project
- [ ] Create a new empty Supabase project in the client's organization (closest region to target customers, e.g., `eu-central-1`).
- [ ] Store the database password in a password manager (never in the repository or frontend env vars).

## 2. Exact SQL Run Order (Supabase SQL Editor)
Run these in the new project's **SQL Editor** in this exact order:
1. [ ] **Core schema baseline:** Run [supabase/baseline/00_baseline.sql](supabase/baseline/00_baseline.sql). Idempotent, self-contained, seeds zero demo data.
2. [ ] **Supplements store schema extension:** Run [supabase/baseline/01_supplements.sql](supabase/baseline/01_supplements.sql) (adds per-scoop variant images via `product_variant_availability`, `spider_store_bundles` + `spider_store_bundle_items`, social URL columns on `spider_store_settings`, offer price validation, and pagination index).
3. [ ] **Owner signup & email verification (after Step 3 Auth setup below):** Have the store owner sign up and confirm their email.
4. [ ] **First admin bootstrap:** Replace `REPLACE_WITH_ADMIN_EMAIL` in [supabase/bootstrap/first-admin.sql](supabase/bootstrap/first-admin.sql) with the owner's verified email and run it once.
5. [ ] **Post-install security & schema verification (read-only):**
   - Run [supabase/tests/post_install_security_check.sql](supabase/tests/post_install_security_check.sql) (all 6 sections `(a)`–`(f)` must match their `-- EXPECTED:` comments, including 14 RLS-enabled tables and `[PASS] All anon allow/deny runtime checks succeeded`).
   - Optionally run [supabase/preflight.sql](supabase/preflight.sql) to inspect catalog/key/sequence health.

### Optional SQL (Not Part of Main Run Order)
- *(Optional — Egyptian Governorate Shipping Areas)*: Run [supabase/bootstrap/shipping-areas-egypt.sql](supabase/bootstrap/shipping-areas-egypt.sql) to pre-populate the 28 Egyptian delivery areas (27 governorates with Gharbia split into `gharbia-tanta` and `gharbia-el-mahalla`), all with `delivery_fee = 0.00` and `active = false` (`ON CONFLICT (code) DO NOTHING`). Then set real delivery fees and activate served areas in `/admin/settings`.
- *(Optional — Unpaid Order Auto-Expiry)*: Enable `pg_cron` (**Database -> Extensions -> pg_cron**), then run [supabase/bootstrap/cron-expire-unpaid.sql](supabase/bootstrap/cron-expire-unpaid.sql) to schedule `public.expire_unpaid_orders()` every 15 minutes.
- *(Optional — Rollback-Scoped Functional Regression Suites)*: Run [supabase/tests/stock_alerts_crossing.sql](supabase/tests/stock_alerts_crossing.sql) and [supabase/tests/supplements_phase1_model.sql](supabase/tests/supplements_phase1_model.sql) (both run inside `BEGIN ... ROLLBACK` and persist zero rows).
- *(Do NOT run on live client production)*: Never run `supabase/demo/*`, `supabase/seed_*.sql`, `supabase/legacy/*`, or `supabase/migrations/*`.

## 3. Configure Supabase Authentication
- [ ] **Authentication -> Providers -> Email**:
  - Ensure **Enable Email provider / Allow new users to sign up** is **ON**.
  - Ensure **Confirm email** is **ON** (`public.create_order` rejects unconfirmed accounts).
- [ ] **Authentication -> URL Configuration**:
  - **Site URL**: `https://<client-domain>`
  - **Redirect URLs**: `https://<client-domain>/**` (remove `http://localhost:4200/**` for production).
- [ ] **Authentication -> SMTP Settings**: Configure custom SMTP on the client's verified domain (SPF/DKIM/DMARC).
- [ ] **Authentication -> Attack Protection / Password Security**:
  - Minimum password length `>= 8` (recommend `10+`).
  - Enable **CAPTCHA** (Cloudflare Turnstile or hCaptcha) and **Leaked Password Protection** (if on a paid plan).

## 4. Verify Storage Bucket (`product-images`)
- [ ] Open **Storage -> Buckets** and confirm `product-images` exists with:
  - **Public**: `true`
  - **File size limit**: `5242880` bytes (5 MiB)
  - **Allowed MIME types**: `image/jpeg`, `image/png`, `image/webp`, `image/avif`
- [ ] Confirm section `(f)` of [supabase/tests/post_install_security_check.sql](supabase/tests/post_install_security_check.sql) shows the 4 `storage.objects` policies (`product_images_public_read`, `product_images_admin_upload`, `product_images_admin_update`, `product_images_admin_delete`).

## 5. Deploy Frontend & Hosting Environment Variables
- [ ] Remove the `X-Robots-Tag: noindex, nofollow` header from [vercel.json](vercel.json) if search-engine indexing is desired on the client domain.
- [ ] Configure hosting environment variables (Vercel / Cloudflare Pages):
  - `SUPABASE_URL` = `https://<client-project-ref>.supabase.co`
  - `SUPABASE_PUBLISHABLE_KEY` = client project's **Publishable (`sb_publishable_...`) or `anon`** key.
  - `DEMO_MODE` = `false` *(optional; defaults to `false`)*.
  - **CRITICAL RULE:** **NEVER** place a `sb_secret_...` key or `service_role` JWT in hosting environment variables or `public/config/store.config.json`. Both `scripts/generate-store-config.mjs` (build-time) and `src/app/runtime-config.ts` (runtime) strictly reject privileged keys.
- [ ] Deploy the frontend and connect the client's custom HTTPS domain.

## 6. Bootstrap First Admin & Configure Store Settings
- [ ] Have the store owner sign up on `https://<client-domain>` and click the confirmation link in their email.
- [ ] Run [supabase/bootstrap/first-admin.sql](supabase/bootstrap/first-admin.sql) in the Supabase SQL Editor with the owner's verified email.
- [ ] Sign in at `/admin/settings` and configure:
  - Store name, HTTPS logo URL, brand colors, currency code (`EGP`, `SAR`, etc.).
  - Contact email, contact phone, and **WhatsApp number** (international digits, e.g., `2010XXXXXXXX`).
  - Enabled payment methods (`cash_on_delivery`, `instapay`, `vodafone_cash`) and real transfer details.
  - Default shipping fee, free-shipping threshold, min/max order totals, operational caps, and active delivery areas (`spider_store_shipping_areas`).
- [ ] *(Optional — Low-Stock Alerts)*: If deploying the `notify-stock-alert` Edge Function, set `WEBHOOK_SECRET` (32+ random bytes), `NOTIFIER` (`telegram` or `whatsapp`), and notifier secrets via `supabase secrets set`, then create an `INSERT` Database Webhook on `public.stock_alerts` with header `x-webhook-secret`.

## 7. Post-Install Verification Checklist
- [ ] Re-run [supabase/tests/post_install_security_check.sql](supabase/tests/post_install_security_check.sql) in SQL Editor and confirm all checks pass.
- [ ] Run [supabase/preflight.sql](supabase/preflight.sql) Section 11 and confirm:
  - `spider_store_settings` has non-empty `store_name`, `currency_code`, and `>= 1` `configured_payment_methods`.
  - `active_shipping_areas >= 1`.
  - `current_admin_count >= 1`.
- [ ] Upload a test product image in `/admin`, create 1 product with sizes/colors and variant stock, place 1 live test order, verify the 8-character `public_code` on `/orders`, cancel the test order, and confirm variant stock is restored.
- [ ] Enable Supabase daily backups / PITR and hand over [ADMIN_GUIDE_AR.md](ADMIN_GUIDE_AR.md) to the client.
