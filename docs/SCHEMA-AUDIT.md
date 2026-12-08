# Schema Audit: Angular Code vs Staging Dump vs Migrations

Generated from the three sources of truth (in priority order):
1. **Angular code (`in-code`)**: `src/app/**/*.ts` and `supabase/functions/notify-stock-alert/index.ts`.
2. **Staging schema (`in-staging`)**: `_reference/staging-schema.sql` (fresh `pg_dump 17.12` schema-only dump of `public`, 2,955 lines).
   - *Note:* `_reference/staging-extras.txt` was not present in `_reference/`, so `storage.buckets`, `storage.objects` policies, and the `auth.users` trigger were audited from `supabase/migrations/` and `src/`.
3. **Migrations (`in-migrations`)**: `supabase/migrations/20261122*` through `20261203*`.

---

## 1. Executive Summary of Drift

The root cause of `supabase/setup_new_client.sql` failing on an empty database (`ERROR 42P01: relation "public.spider_store_settings" does not exist`) is that `20261122000100_initial_schema.sql` and `20261122000200_security_and_business_logic.sql` were written for an **older/alternate normalized schema** (`settings`, `categories`, `coupons`, `order_items`, lowercase order statuses, `products.category_id`, `products.stock`, `product_reviews.title/body`), whereas the real staging database and Angular app evolved on a **Spider Store schema** (`spider_store_settings`, `spider_store_shipping_areas`, `spider_store_coupons`, `spider_product_categories` view, `product_variants` + `product_variant_availability` view, `orders.lines` JSONB, `coupon_redemptions`, `admin_audit_log`, Title-Case order statuses). Later migrations (`20261129*`–`20261203*`) were written directly against the live staging schema, never against `20261122000100`.

### Key Conflicts Resolved (Staging Preferred)
1. **Table naming & structure (`20261122000100` vs Staging + Code):**
   - `public.settings` → `public.spider_store_settings`
   - `public.categories` (table) → `public.spider_product_categories` (view over `public.products`)
   - `public.coupons` → `public.spider_store_coupons`
   - `public.order_items` → removed; line items live in `public.orders.lines` (`jsonb`)
   - Added tables missing from `20261122000100`: `public.spider_store_shipping_areas`, `public.product_variants`, `public.coupon_redemptions`, `public.admin_audit_log`, plus view `public.product_variant_availability`.
2. **Column drift on shared tables:**
   - `products`: Staging/Code use `category text` (not `category_id`), nullable `image`, no `stock` column (stock is per-variant in `product_variants`).
   - `orders`: Staging/Code use Title-Case status (`Processing`, `Shipped`, `Delivered`, `Cancelled`), `shipping jsonb` (not `shipping_details`), `lines jsonb`, `shipping_fee` (not `shipping_total`), `payment_status`, `payment_details`, `idempotency_key`, `public_code`, `currency_code`, and FK `user_id -> auth.users(id)`.
   - `product_reviews`: Staging/Code use `comment` (length 3..1000) instead of `title`/`body`, and FK `user_id -> auth.users(id)`.
3. **`app_private` schema missing from `--schema=public` dump:**
   - Staging's `orders_set_public_code` trigger calls `app_private.set_order_public_code()` (which calls `app_private.generate_order_public_code()` using `extensions.gen_random_bytes(8)`), and `public.product_variant_availability` calls `app_private.get_product_variant_availability()`.
   - Definitions are taken from `20261203000100_public_order_reference_code.sql` and `20261203000200_rls_variants_and_profiles_hardening.sql`.
4. **Overlapping permissive RLS policies (`20261203000400` not applied on staging):**
   - Staging still has overlapping `FOR ALL` + `FOR SELECT` policies on `product_variants`, `products`, `spider_store_settings`, and `spider_store_shipping_areas`.
   - The baseline consolidates them cleanly (per `20261203000400`) **with one critical security fix**: on `products` and `spider_store_shipping_areas`, `SELECT` is split into separate `TO anon` (`USING (active)`) and `TO authenticated` (`USING (active OR public.is_admin())`) policies so `anon` never invokes `public.is_admin()` (which is revoked from `PUBLIC` and `anon`), while still keeping 1 permissive policy per role+action.
5. **Proposed / load-test indexes (`20261201000200`, `20261201000300`):**
   - `orders_created_at_idx`, `orders_status_idx`, `orders_user_status_payment_idx` were NOT applied on staging and are excluded from the baseline.
   - `coupon_redemptions_code_user_idx` and `orders_status_created_at_idx` ARE present in staging and used by `create_order` / `spider_admin_statistics`, so they are included.
6. **Singleton rows (`spider_store_settings`, `stock_alert_settings`):**
   - `StoreConfigService.saveConfig()` runs `.update(...).eq('id', 1)` (not `upsert`) and `supabase/tests/stock_alerts_crossing.sql` requires `spider_store_settings.id = 1`.
   - The baseline inserts blank/default singleton rows (`spider_store_settings(id) values (1)` with empty/null branding/currency fields, and `stock_alert_settings(id, low_stock_threshold) values (1, 5)`) with `ON CONFLICT DO NOTHING` — zero demo or client-specific data.
7. **Legacy `supabase/preflight.sql`:**
   - References the obsolete `20261122000100` tables (`categories`, `coupons`, `settings`, `order_items`) and is flagged as drifted.

---

## 2. Tables & Views

| Object | Kind | in-code | in-staging | in-migrations | Notes / Drift |
|---|---|---|---|---|---|
| `public.profiles` | TABLE | Yes (`auth.service.ts`) | Yes | Yes (`20261122000100`, `20261203000200`) | Matches staging (`id`, `display_name`, `role`, `created_at`, `updated_at`, length<=80 check). |
| `public.products` | TABLE | Yes (`product.service.ts`) | Yes | Drifted (`20261122000100`) | Staging uses `category text`, nullable `image`, no `stock`. |
| `public.product_variants` | TABLE | Yes (`product.service.ts`) | Yes | Partial (`20261201000500` alters it; never created in migrations) | Created in baseline from staging. Has generated column `available = (active and stock > 0)`. |
| `public.product_variant_availability` | VIEW | Yes (`product.service.ts`) | Yes | Yes (`20261129000300`, `20261203000200`) | `security_invoker = true`, reads `app_private.get_product_variant_availability()`. |
| `public.spider_product_categories` | VIEW | Yes (`product.service.ts`) | Yes | Partial (`20261129000300` alters it; never created in migrations) | `security_invoker = true`, distinct active non-empty `products.category`. |
| `public.spider_store_settings` | TABLE | Yes (`store-config.service.ts`) | Yes | Partial (`20261129000100` alters it; never created in migrations) | Singleton `id = 1`. Replaces `public.settings`. |
| `public.spider_store_shipping_areas` | TABLE | Yes (`store-config.service.ts`) | Yes | No (never created in migrations) | Created in baseline from staging. |
| `public.spider_store_coupons` | TABLE | Yes (`store-config.service.ts`) | Yes | Partial (`20261129000100` alters it; never created in migrations) | Replaces `public.coupons`. PK is `code text`. |
| `public.orders` | TABLE | Yes (`store.service.ts`) | Yes | Drifted (`20261122000100`, altered by `20261129*`, `20261203000100`) | Uses `lines jsonb`, `shipping jsonb`, `public_code`, `idempotency_key`, Title-Case status. |
| `public.coupon_redemptions` | TABLE | Indirect (via `create_order`) | Yes | Yes (`20261129000100`) | Tracks per-user coupon redemptions. |
| `public.product_reviews` | TABLE | Yes (`review.service.ts`) | Yes | Drifted (`20261122000100`, grants in `20261129000300`) | Staging uses `comment` (not `title`/`body`). |
| `public.admin_audit_log` | TABLE | No direct query (trigger-populated) | Yes | Partial (`20261129000100` references it; never created in migrations) | Created in baseline from staging. |
| `public.stock_alert_settings` | TABLE | Yes (`store-config.service.ts`) | Yes | Yes (`20261201000500`) | Singleton `id = 1`, `low_stock_threshold` default `5`. |
| `public.stock_alerts` | TABLE | Yes (`product.service.ts`, Edge Function `notify-stock-alert`) | Yes | Yes (`20261201000500`) | Outbox table for low/out-of-stock notifications. |
| `public.categories` | TABLE | **No** | **No** | Yes (`20261122000100`) | **OBSOLETE — omitted from baseline.** |
| `public.coupons` | TABLE | **No** | **No** | Yes (`20261122000100`) | **OBSOLETE — omitted from baseline.** |
| `public.settings` | TABLE | **No** | **No** | Yes (`20261122000100`) | **OBSOLETE — omitted from baseline.** |
| `public.order_items` | TABLE | **No** | **No** | Yes (`20261122000100`) | **OBSOLETE — omitted from baseline.** |

---

## 3. Columns by Table/View (Staging & Code Alignment)

### `public.profiles`
| Column | Type / Default / Constraints | in-code | in-staging | in-migrations |
|---|---|---|---|---|
| `id` | `uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE` | Yes (`.eq('id', ...)`) | Yes | Yes |
| `display_name` | `text NOT NULL DEFAULT '' CHECK (length(display_name) <= 80)` | Indirect (RPC/trigger) | Yes | Yes |
| `role` | `text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin'))` | Yes (`.select('role')`) | Yes | Yes |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | No | Yes | Yes |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | No | Yes | Yes |

### `public.products`
| Column | Type / Default / Constraints | in-code | in-staging | in-migrations |
|---|---|---|---|---|
| `id` | `bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY` | Yes | Yes | Yes (ALWAYS in 20261122) |
| `name` | `text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160)` | Yes | Yes | Drifted (1..200) |
| `category` | `text NOT NULL CHECK (length(trim(category)) BETWEEN 1 AND 80)` | Yes | Yes | Missing (`category_id` in 20261122) |
| `price` | `numeric(12,2) NOT NULL CHECK (price > 0)` | Yes | Yes | Yes |
| `old_price` | `numeric(12,2) CHECK (old_price IS NULL OR old_price > 0)` | Yes | Yes | Drifted (`> price`) |
| `rating` | `numeric(3,2) NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5)` | Yes | Yes | Yes |
| `reviews` | `integer NOT NULL DEFAULT 0 CHECK (reviews >= 0)` | Yes | Yes | Yes |
| `image` | `text` | Yes | Yes | Drifted (`NOT NULL`) |
| `badge` | `text` | Yes | Yes | Yes |
| `description` | `text NOT NULL DEFAULT ''` | Yes | Yes | Yes |
| `colors` | `text[] NOT NULL DEFAULT '{}'` | Yes | Yes | Drifted (non-empty check) |
| `sizes` | `text[] NOT NULL DEFAULT '{}'` | Yes | Yes | Drifted (non-empty check) |
| `active` | `boolean NOT NULL DEFAULT true` | Yes | Yes | Yes |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Yes | Yes | Yes |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | No | Yes | Yes |

### `public.product_variants`
| Column | Type / Default / Constraints | in-code | in-staging | in-migrations |
|---|---|---|---|---|
| `id` | `bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY` | Yes | Yes | No |
| `product_id` | `bigint NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT` | Yes | Yes | No |
| `size` | `text NOT NULL CHECK (length(trim(size)) BETWEEN 1 AND 40)` | Yes | Yes | No |
| `color` | `text NOT NULL CHECK (length(trim(color)) BETWEEN 1 AND 60)` | Yes | Yes | No |
| `stock` | `integer NOT NULL DEFAULT 0 CHECK (stock >= 0)` | Yes (admin only) | Yes | No |
| `active` | `boolean NOT NULL DEFAULT true` | Yes | Yes | No |
| `available` | `boolean GENERATED ALWAYS AS (active AND stock > 0) STORED` | Yes (via view) | Yes | No |
| `low_stock_threshold` | `integer CHECK (low_stock_threshold IS NULL OR low_stock_threshold BETWEEN 0 AND 10000)` | Yes (admin only) | Yes | Yes (`20261201000500`) |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | No | Yes | No |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Yes (admin update) | Yes | No |

### `public.product_variant_availability` (VIEW)
Columns: `id`, `product_id`, `size`, `color`, `active`, `available` — all `in-code`, `in-staging`, `in-migrations` (`20261203000200`). Never exposes `stock` or `low_stock_threshold`.

### `public.spider_product_categories` (VIEW)
Columns: `category` — `in-code`, `in-staging`, `in-migrations` (`20261129000300` alter only).

### `public.spider_store_settings`
| Column | Type / Default / Constraints | in-code | in-staging | in-migrations |
|---|---|---|---|---|
| `id` | `smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1)` | Yes | Yes | No |
| `store_name` | `text NOT NULL DEFAULT '' CHECK (length(store_name) <= 120)` | Yes | Yes | No |
| `logo_url` | `text NOT NULL DEFAULT '' CHECK (length(logo_url) <= 2048 AND (logo_url = '' OR logo_url ~ '^https://'))` | Yes | Yes | No |
| `primary_color` | `text NOT NULL DEFAULT '' CHECK (primary_color = '' OR primary_color ~ '^#[0-9A-Fa-f]{6}$')` | Yes | Yes | No |
| `accent_color` | `text NOT NULL DEFAULT '' CHECK (accent_color = '' OR accent_color ~ '^#[0-9A-Fa-f]{6}$')` | Yes | Yes | No |
| `background_color` | `text NOT NULL DEFAULT '' CHECK (background_color = '' OR background_color ~ '^#[0-9A-Fa-f]{6}$')` | Yes | Yes | No |
| `text_color` | `text NOT NULL DEFAULT '' CHECK (text_color = '' OR text_color ~ '^#[0-9A-Fa-f]{6}$')` | Yes | Yes | No |
| `contact_email` | `text NOT NULL DEFAULT '' CHECK (length <= 254 AND ('' OR email regex))` | Yes | Yes | No |
| `contact_phone` | `text NOT NULL DEFAULT '' CHECK (length <= 32)` | Yes | Yes | No |
| `whatsapp_number` | `text NOT NULL DEFAULT '' CHECK (length <= 32)` | Yes | Yes | No |
| `instapay_details` | `text NOT NULL DEFAULT '' CHECK (length <= 200)` | Yes | Yes | No |
| `vodafone_cash_details` | `text NOT NULL DEFAULT '' CHECK (length <= 200)` | Yes | Yes | No |
| `payment_methods` | `text[] NOT NULL DEFAULT '{}' CHECK (payment_methods <@ ARRAY['instapay','vodafone_cash','cash_on_delivery'])` | Yes | Yes | No |
| `currency_code` | `text NOT NULL DEFAULT '' CHECK (currency_code = '' OR currency_code ~ '^[A-Z]{3}$')` | Yes | Yes | No |
| `shipping_fee` | `numeric(12,2) CHECK (shipping_fee IS NULL OR shipping_fee >= 0)` | Yes | Yes | No |
| `free_shipping_threshold` | `numeric(12,2) CHECK (free_shipping_threshold IS NULL OR free_shipping_threshold >= 0)` | Yes | Yes | No |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | No | Yes | No |
| `min_order_total` | `numeric(12,2) NOT NULL DEFAULT 0 CHECK (min_order_total >= 0)` | Yes (admin) | Yes | Yes (`20261129000100`) |
| `max_order_total` | `numeric(12,2) NOT NULL DEFAULT 100000 CHECK (max_order_total > 0 AND max_order_total >= min_order_total)` | Yes (admin) | Yes | Yes (`20261129000100`) |
| `max_pending_orders_per_user` | `integer NOT NULL DEFAULT 3 CHECK (BETWEEN 1 AND 100)` | Yes (admin) | Yes | Yes (`20261129000100`) |
| `max_orders_per_hour_per_user` | `integer NOT NULL DEFAULT 5 CHECK (BETWEEN 1 AND 100)` | Yes (admin) | Yes | Yes (`20261129000100`) |
| `unpaid_order_expiry_minutes` | `integer NOT NULL DEFAULT 1440 CHECK (BETWEEN 15 AND 43200)` | Yes (admin) | Yes | Yes (`20261129000100`) |

### `public.spider_store_shipping_areas`
Columns: `code` (PK, `^[a-z0-9_-]{1,64}$`), `name` (1..120), `delivery_fee` (`numeric(12,2) >= 0`), `active` (`boolean NOT NULL DEFAULT true`), `updated_at` (`timestamptz`). All `in-code` (`code,name,delivery_fee,active`), `in-staging`, not in migrations.

### `public.spider_store_coupons`
Columns: `code` (PK, uppercase `^[A-Z0-9_-]{1,64}$`), `percent` (1..100), `active`, `starts_at`, `expires_at`, `min_subtotal` (`>= 0`), `max_uses` (`>= 1`), `max_uses_per_user` (`>= 1`), `used_count` (`>= 0`). All `in-code`, `in-staging`, partial in migrations (`20261129000100`).

### `public.orders`
Columns: `id` (identity PK), `user_id` (FK `auth.users(id)` RESTRICT), `total`, `status` (`Processing|Shipped|Delivered|Cancelled`), `shipping` (`jsonb`), `lines` (`jsonb`), `stock_deducted`, `idempotency_key` (`uuid`), `payment_method` (`instapay|vodafone_cash|cash_on_delivery`), `payment_status` (`pending|confirmed|failed`), `subtotal`, `discount_total`, `shipping_fee`, `coupon_code`, `payment_details`, `currency_code`, `created_at`, `updated_at`, `public_code` (`NOT NULL UNIQUE`, `^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$`). Selected via `*` in `store.service.ts`; updated via `(status, payment_status)`. All `in-code`, `in-staging`, drifted in `20261122000100`.

### `public.coupon_redemptions`
Columns: `id` (identity PK), `coupon_code` (FK `spider_store_coupons(code)` CASCADE), `user_id` (FK `auth.users(id)` CASCADE), `order_id` (UNIQUE FK `orders(id)` CASCADE), `redeemed_at`. Indirect `in-code` (via `create_order`), `in-staging`, `in-migrations` (`20261129000100`).

### `public.product_reviews`
Columns: `id`, `product_id` (FK `products(id)` CASCADE), `user_id` (FK `auth.users(id)` CASCADE, UNIQUE with `product_id`), `display_name`, `rating` (1..5), `comment` (3..1000), `created_at`, `updated_at`. `in-code` (`review.service.ts` selects `id,product_id,display_name,rating,comment,created_at`, inserts `product_id,rating,comment`), `in-staging`, drifted in `20261122000100`.

### `public.admin_audit_log`
Columns: `id` (identity PK), `actor_id` (`uuid`), `action` (`INSERT|UPDATE|DELETE`), `table_name`, `record_id`, `old_data` (`jsonb`), `new_data` (`jsonb`), `created_at`. `in-staging`, trigger-only (no direct client query).

### `public.stock_alert_settings`
Columns: `id` (PK `= 1`), `low_stock_threshold` (`0..10000`, default `5`), `updated_at`. `in-code` (`store-config.service.ts`), `in-staging`, `in-migrations` (`20261201000500`).

### `public.stock_alerts`
Columns: `id` (identity PK), `variant_id` (FK `product_variants(id)` ON DELETE SET NULL), `label` (1..300), `kind` (`low|out`), `stock_after` (`>= 0`), `threshold` (`>= 0`), `created_at`, `status` (`pending|sent|failed`), `attempts` (`>= 0`), `last_error`, `sent_at`. `in-code` (`product.service.ts` + `notify-stock-alert` Edge Function), `in-staging`, `in-migrations` (`20261201000500`).

---

## 4. Functions & RPCs

| Function | Schema | Type | in-code | in-staging | in-migrations | ACL (Baseline) |
|---|---|---|---|---|---|---|
| `generate_order_public_code()` | `app_private` | Helper (`SECURITY DEFINER`) | Indirect | Referenced | `20261203000100` | Revoked from `PUBLIC, anon, authenticated` |
| `set_order_public_code()` | `app_private` | Trigger (`SECURITY DEFINER`) | Indirect | Referenced | `20261203000100` | Revoked from `PUBLIC, anon, authenticated` |
| `get_product_variant_availability()` | `app_private` | View helper (`SECURITY DEFINER`) | Indirect (via view) | Referenced | `20261203000200` | `GRANT EXECUTE TO anon, authenticated` |
| `is_admin()` | `public` | Helper (`SECURITY DEFINER`) | Indirect (RLS/RPC) | Yes | `20261122000200` | `GRANT EXECUTE TO authenticated` (revoked from `PUBLIC, anon`) |
| `handle_new_user()` | `public` | Auth trigger (`SECURITY DEFINER`) | Indirect | Yes | `20261203000200` | Revoked from `PUBLIC, anon, authenticated` (+ grant to `supabase_auth_admin` if role exists) |
| `set_updated_at()` | `public` | Trigger | Indirect | Yes | `20261122000200` | Revoked from `PUBLIC, anon, authenticated` |
| `create_order(jsonb,jsonb,text,text,uuid)` | `public` | RPC (`SECURITY DEFINER`) | Yes (`store.service.ts`) | Yes | `20261203000300` | `GRANT EXECUTE TO authenticated` |
| `cancel_own_order(bigint)` | `public` | RPC (`SECURITY DEFINER`) | Yes (`store.service.ts`) | Yes | `20261122000200` | `GRANT EXECUTE TO authenticated` |
| `cancel_own_order_by_code(text)` | `public` | RPC (`SECURITY DEFINER`) | Ready for UI | Yes | `20261203000100` | `GRANT EXECUTE TO authenticated` |
| `spider_admin_dashboard(integer)` | `public` | RPC (`SECURITY DEFINER`) | Yes (`store.service.ts`) | Yes | `20261203000100` | `GRANT EXECUTE TO authenticated` |
| `spider_admin_statistics(timestamptz,timestamptz)` | `public` | RPC (`SECURITY DEFINER`) | Yes (`admin-statistics.ts`) | Yes | `20261201000500` | `GRANT EXECUTE TO authenticated` |
| `_spider_admin_statistics_period(timestamptz,timestamptz)` | `public` | Internal helper (`SECURITY DEFINER`) | Indirect | Yes | `20261201000400` | Revoked from `PUBLIC, anon, authenticated` |
| `admin_set_user_role(uuid,text)` | `public` | RPC (`SECURITY DEFINER`) | Ops / Admin | Yes | `20261122000200` | `GRANT EXECUTE TO authenticated` |
| `update_own_display_name(text)` | `public` | RPC (`SECURITY DEFINER`) | Account | Yes | `20261203000200` | `GRANT EXECUTE TO authenticated` |
| `has_delivered_purchase(bigint)` | `public` | RLS helper (`SECURITY DEFINER`) | Indirect (reviews RLS) | Yes | `20261122000200` | `GRANT EXECUTE TO authenticated` |
| `expire_unpaid_orders()` | `public` | Ops/Cron (`SECURITY DEFINER`) | Scheduled job | Yes | `20261129000200` | Revoked from `PUBLIC, anon, authenticated` (`service_role` only) |
| `enforce_order_transitions()` | `public` | Trigger | Indirect | Yes | `20261129000100` | Revoked from `PUBLIC, anon, authenticated` |
| `enqueue_stock_alert_on_variant_update()` | `public` | Trigger (`SECURITY DEFINER`) | Indirect | Yes | `20261201000500` | Revoked from `PUBLIC, anon, authenticated` |
| `log_admin_audit()` | `public` | Trigger (`SECURITY DEFINER`) | Indirect | Yes | `20261203000300` | Revoked from `PUBLIC, anon, authenticated` |
| `attach_review_author()` | `public` | Trigger (`SECURITY DEFINER`) | Indirect | Yes | Staging only | Revoked from `PUBLIC, anon, authenticated` |
| `refresh_product_review_stats()` | `public` | Trigger (`SECURITY DEFINER`) | Indirect | Yes | `20261122000200` | Revoked from `PUBLIC, anon, authenticated` |
| `sync_product_variants()` | `public` | Trigger | Indirect | Yes | Staging only | Revoked from `PUBLIC, anon, authenticated` |
| `prevent_ordered_product_delete()` | `public` | Trigger | Indirect | Yes | Staging only | Revoked from `PUBLIC, anon, authenticated` |
| `prevent_ordered_variant_delete()` | `public` | Trigger | Indirect | Yes | Staging only | Revoked from `PUBLIC, anon, authenticated` |
| `prevent_product_id_update()` | `public` | Trigger | Indirect | Yes | Staging only | Revoked from `PUBLIC, anon, authenticated` |

---

## 5. Triggers (23 on `public.*` + 1 on `auth.users`)

All 23 `public.*` triggers in staging are preserved verbatim:
- `auth.users`: `on_auth_user_created` (`AFTER INSERT` → `public.handle_new_user()`) — `in-migrations` (`20261122000200`), required for signup profile creation.
- `public.orders`: `orders_set_public_code`, `enforce_order_status_transition`, `orders_set_updated_at`, `audit_orders_changes`.
- `public.products`: `products_prevent_id_update`, `products_prevent_ordered_delete`, `products_set_updated_at`, `products_sync_variants`, `audit_products_changes`.
- `public.product_variants`: `product_variants_set_updated_at`, `product_variants_stock_alert_trigger`, `variants_prevent_ordered_delete`, `audit_product_variants_changes`.
- `public.product_reviews`: `product_reviews_attach_author`, `product_reviews_refresh_stats`, `product_reviews_set_updated_at`.
- `public.profiles`: `profiles_set_updated_at`, `audit_profiles_role_changes`.
- `public.spider_store_coupons`: `audit_coupons_changes`.
- `public.spider_store_settings`: `audit_settings_changes`. Staging has no `set_updated_at` trigger on `public.spider_store_settings`, so none is included in the baseline.
- `public.spider_store_shipping_areas`: `shipping_areas_set_updated_at`, `audit_shipping_areas_changes`.
- `public.stock_alert_settings`: `stock_alert_settings_set_updated_at`.

---

## 6. RLS Policies & Consolidation

RLS is enabled on **all 12 `public` tables**.
- Staging had 19 policies, with 4 tables (`product_variants`, `products`, `spider_store_settings`, `spider_store_shipping_areas`) having overlapping `FOR ALL` + `FOR SELECT` permissive policies because `20261203000400_consolidate_permissive_policies.sql` was not yet applied.
- Baseline applies `20261203000400` consolidation, splitting `SELECT` by `anon` vs `authenticated` on `products` and `spider_store_shipping_areas` so `anon` never executes `public.is_admin()`.

| Table | Baseline Policies |
|---|---|
| `admin_audit_log` | `admin_audit_log_admin_read` (`SELECT`, `authenticated`, `is_admin()`) |
| `coupon_redemptions` | `coupon_redemptions_read_own_or_admin` (`SELECT`, `authenticated`, `user_id = (select auth.uid()) OR is_admin()`) |
| `orders` | `spider_read_own_orders` (`SELECT`, `authenticated`, `user_id = (select auth.uid()) OR is_admin()`); `spider_admin_updates_orders` (`UPDATE`, `authenticated`, `is_admin()`) |
| `product_reviews` | `reviews_public_read` (`SELECT`, `anon, authenticated`, `true`); `reviews_verified_buyer_insert` (`INSERT`, `authenticated`, `user_id = (select auth.uid()) AND has_delivered_purchase(product_id)`); `reviews_owner_or_admin_delete` (`DELETE`, `authenticated`, `user_id = (select auth.uid()) OR is_admin()`) |
| `product_variants` | `variants_admin_select`, `variants_admin_insert`, `variants_admin_update`, `variants_admin_delete` (all `authenticated`, `is_admin()`) |
| `products` | `products_anon_select` (`SELECT`, `anon`, `active`); `products_authenticated_select` (`SELECT`, `authenticated`, `active OR is_admin()`); `products_admin_insert`, `products_admin_update`, `products_admin_delete` (`authenticated`, `is_admin()`) |
| `profiles` | `spider_read_own_profile` (`SELECT`, `authenticated`, `id = (select auth.uid()) OR is_admin()`) |
| `spider_store_coupons` | `coupons_admin_manage` (`ALL`, `authenticated`, `is_admin()`) |
| `spider_store_settings` | `settings_public_read` (`SELECT`, `anon, authenticated`, `true`); `settings_admin_insert`, `settings_admin_update`, `settings_admin_delete` (`authenticated`, `is_admin()`) |
| `spider_store_shipping_areas` | `shipping_areas_anon_select` (`SELECT`, `anon`, `active`); `shipping_areas_authenticated_select` (`SELECT`, `authenticated`, `active OR is_admin()`); `shipping_areas_admin_insert`, `shipping_areas_admin_update`, `shipping_areas_admin_delete` (`authenticated`, `is_admin()`) |
| `stock_alert_settings` | `stock_alert_settings_admin_manage` (`ALL`, `authenticated`, `is_admin()`) |
| `stock_alerts` | `stock_alerts_admin_read` (`SELECT`, `authenticated`, `is_admin()`) |

---

## 7. Grants (Column-Level & Table-Level Hardening)

Preserved strictly from staging:
- `product_variants`: **Zero** grants to `anon` (no `stock` or `low_stock_threshold` exposure). `authenticated` gets `SELECT, INSERT, UPDATE, DELETE` (gated to admins by RLS). `service_role` gets `ALL`.
- `product_variant_availability`: `SELECT` to `anon, authenticated` (exposes only `id, product_id, size, color, active, available`).
- `products`: Column-level `SELECT` for `anon` (`id, name, category, price, old_price, rating, reviews, image, badge, description, colors, sizes, active, created_at`); `authenticated` adds `INSERT/UPDATE` on editable columns (excludes `id, rating, reviews, created_at, updated_at`) and `DELETE`.
- `product_reviews`: Column-level `SELECT` for `anon, authenticated` excluding `user_id`; `authenticated` gets `INSERT(product_id, rating, comment)` and `DELETE`.
- `spider_store_settings`: Column-level `SELECT` for `anon` (excludes `updated_at`, `max_pending_orders_per_user`, `max_orders_per_hour_per_user`, `unpaid_order_expiry_minutes`); `authenticated` gets `SELECT, INSERT, UPDATE, DELETE` (writes gated to admins by RLS).
- `spider_store_shipping_areas`: Column-level `SELECT(code, name, delivery_fee, active)` for `anon`; `authenticated` gets `SELECT, INSERT, UPDATE, DELETE`.
- `orders`: `authenticated` gets `SELECT` + `UPDATE(status, payment_status)` only (no direct `INSERT` or `DELETE`; creation is via `create_order` RPC).
- `profiles`: `authenticated` gets `SELECT` only (no direct `INSERT/UPDATE/DELETE`; display name via `update_own_display_name`, role via `admin_set_user_role`).
- `stock_alerts`: `authenticated` gets `SELECT` only (admin RLS); `service_role` gets `SELECT, UPDATE(status, attempts, last_error, sent_at), DELETE`.
- `stock_alert_settings`: `authenticated` gets `SELECT, INSERT, UPDATE` (admin RLS).
- `admin_audit_log`: `authenticated` gets `SELECT` only (admin RLS).
- `coupon_redemptions`: `authenticated` gets `SELECT` only; `service_role` gets `SELECT, DELETE`.

---

## 8. Indexes

| Index | Table | in-staging | in-migrations | Included in Baseline |
|---|---|---|---|---|
| `admin_audit_log_created_at_idx` | `admin_audit_log` | Yes | No | Yes |
| `admin_audit_log_table_record_idx` | `admin_audit_log` | Yes | No | Yes |
| `coupon_redemptions_code_user_idx` | `coupon_redemptions` | Yes | `20261201000300` | Yes (used by `create_order`) |
| `coupon_redemptions_user_id_idx` | `coupon_redemptions` | Yes | `20261203000300` | Yes |
| `orders_coupon_code_idx` | `orders` | Yes | `20261203000300` | Yes |
| `orders_status_created_at_idx` | `orders` | Yes | `20261201000300` | Yes (used by dashboard/stats) |
| `orders_unpaid_pending_idx` | `orders` | Yes | `20261203000300` | Yes (used by `expire_unpaid_orders`) |
| `orders_user_created_at_idx` | `orders` | Yes | `20261122000100` | Yes |
| `orders_user_idempotency_key_uidx` | `orders` | Yes | `20261129000100` | Yes (enforces idempotency) |
| `product_reviews_product_idx` | `product_reviews` | Yes | `20261122000100` | Yes |
| `product_reviews_user_id_idx` | `product_reviews` | Yes | `20261203000300` | Yes |
| `product_variants_product_idx` | `product_variants` | Yes | No | Yes |
| `products_active_category_idx` | `products` | Yes | No | Yes (catalog filter) |
| `products_active_created_at_idx` | `products` | Yes | No | Yes (catalog newest sort) |
| `products_active_price_idx` | `products` | Yes | No | Yes (catalog price sort) |
| `stock_alerts_created_at_idx` | `stock_alerts` | Yes | `20261201000500` | Yes |
| `stock_alerts_pending_idx` | `stock_alerts` | Yes | `20261201000500` | Yes |
| `stock_alerts_variant_id_idx` | `stock_alerts` | Yes | `20261203000300` | Yes |
| `orders_created_at_idx` | `orders` | **No** | `20261201000200` (proposed) | **No** (excluded) |
| `orders_status_idx` | `orders` | **No** | `20261201000200` (proposed) | **No** (excluded) |
| `orders_user_status_payment_idx` | `orders` | **No** | `20261201000300` (proposed) | **No** (excluded) |

---

## 9. Storage Buckets & Policies

| Bucket / Policy | in-code | in-staging | in-migrations | Notes |
|---|---|---|---|---|
| Bucket `product-images` (`public = true`, `file_size_limit = 5242880`, `allowed_mime_types = ['image/jpeg','image/png','image/webp','image/avif']`) | Yes (`product.service.ts`) | Not in public dump (`staging-extras.txt` missing) | Yes (`20261122000300`) | Matches client validation in `ProductService.uploadImage()` exactly. |
| `product_images_public_read` (`SELECT`, `anon, authenticated`) | Yes | Not in public dump | Yes (`20261122000300`) | `bucket_id = 'product-images'` |
| `product_images_admin_upload` (`INSERT`, `authenticated`) | Yes | Not in public dump | Yes (`20261122000300`) | `bucket_id = 'product-images' AND public.is_admin()` |
| `product_images_admin_update` (`UPDATE`, `authenticated`) | Yes | Not in public dump | Yes (`20261122000300`) | `bucket_id = 'product-images' AND public.is_admin()` |
| `product_images_admin_delete` (`DELETE`, `authenticated`) | Yes | Not in public dump | Yes (`20261122000300`) | `bucket_id = 'product-images' AND public.is_admin()` |

---

## 10. Phase 1 Supplements Store Additive Schema (`supabase/baseline/01_supplements.sql`)

Applied **after** `supabase/baseline/00_baseline.sql` (idempotent, additive, preserves all `spider_*` names and the `create_order` contract):

### Schema Additions & Column Extensions
- **`public.products`**:
  - `colors` default updated to `ARRAY['Standard']::text[]` so scoop-only supplement products work seamlessly with `sync_product_variants()` and `create_order` without clothing-color UI.
  - Added constraint `products_old_price_gt_price_check CHECK (old_price IS NULL OR old_price > price)` so Offers (`active AND old_price > price`) are strictly valid.
  - Added index `products_active_category_created_at_idx (active, category, created_at DESC NULLS LAST, id DESC)` for server-side category + newest pagination (`range` + `count: 'exact'`).
- **`public.product_variants`**:
  - `color` default updated to `'Standard'`; `size` stores scoop count (e.g., `'30'`, `'60'`, `'90'`).
  - Added nullable `image text` (`product_variants_image_check`: `NULL`, `https://...` URL, or safe relative storage path `<= 2048` chars). Direct `product_variants` access remains **completely revoked** from `anon`.
- **`public.product_variant_availability` (VIEW) & `app_private.get_product_variant_availability()`**:
  - Extended return columns to `(id, product_id, size, color, active, available, image)`. Keeps `security_invoker = true` on the view and hides `stock` and `low_stock_threshold` from `anon`.
- **`public.spider_store_settings`**:
  - Added `whatsapp_url`, `tiktok_url`, `instagram_url`, `facebook_url` (`text NOT NULL DEFAULT ''`, HTTPS-only check `<= 2048` chars). Existing `whatsapp_number` preserved untouched.
  - Granted `SELECT (whatsapp_url, tiktok_url, instagram_url, facebook_url)` to `anon`; writes remain admin-only via RLS.
- **`public.spider_store_bundles` (NEW TABLE)**:
  - Columns: `id` (identity PK), `name` (1..160), `description` (`<= 2000`), `image` (nullable HTTPS URL or safe path), `price` (`numeric(12,2) > 0`), `active` (`boolean DEFAULT true`), `sort_order` (`integer DEFAULT 0`), `created_at`, `updated_at`.
  - Index: `spider_store_bundles_active_sort_idx (active, sort_order ASC, id DESC)`.
  - RLS enabled: `bundles_anon_select` (`TO anon USING (active)`), `bundles_authenticated_select` (`TO authenticated USING (active OR public.is_admin())`), `bundles_admin_insert` / `bundles_admin_update` / `bundles_admin_delete` (`public.is_admin()`).
  - Column grants: `anon, authenticated` get `SELECT (id, name, description, image, price, active, sort_order, created_at)` (no `updated_at`); `authenticated` gets `INSERT/UPDATE (name, description, image, price, active, sort_order)` + `DELETE` (gated by admin RLS).
  - Triggers: `bundles_set_updated_at` (`public.set_updated_at()`), `audit_bundles_changes` (`public.log_admin_audit()`).
- **`public.spider_store_bundle_items` (NEW TABLE)**:
  - Columns: `id` (identity PK), `bundle_id` (FK `spider_store_bundles(id)` ON DELETE CASCADE), `product_id` (FK `products(id)` ON DELETE CASCADE), `variant_id` (nullable FK `product_variants(id)` ON DELETE SET NULL), `quantity` (`1..20`), `sort_order` (`integer DEFAULT 0`), `created_at`.
  - Indexes: `spider_store_bundle_items_bundle_product_variant_uidx`, `spider_store_bundle_items_bundle_sort_idx`, `spider_store_bundle_items_product_id_idx`, `spider_store_bundle_items_variant_id_idx`.
  - RLS enabled: `bundle_items_anon_select` (`TO anon`, requires active parent bundle AND active product), `bundle_items_authenticated_select` (`TO authenticated`, admin OR active bundle + active product), `bundle_items_admin_insert` / `bundle_items_admin_update` / `bundle_items_admin_delete` (`public.is_admin()`).
  - Column grants: `anon, authenticated` get `SELECT (id, bundle_id, product_id, variant_id, quantity, sort_order)` (no `created_at`); `authenticated` gets `INSERT/UPDATE (bundle_id, product_id, variant_id, quantity, sort_order)` + `DELETE` (admin RLS).
  - Triggers: `bundle_items_validate_variant` (`app_private.validate_bundle_item_variant()`, revoked from `PUBLIC, anon, authenticated`), `audit_bundle_items_changes` (`public.log_admin_audit()`).
