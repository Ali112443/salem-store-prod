# Site Audit — salem-store-prod

**Target:** https://salem-store-prod.emaraaali5.workers.dev/ (Cloudflare Workers static assets, Angular 22 SPA, Supabase project `isatwxkifuinzxykczoz`)
**Date:** 2026-12-14 · **Mode:** read-only (no source, DB rows or Storage objects modified, no load testing)

---

## 1. Summary scorecard

### Lighthouse 12 — median of 3 runs (per metric)

Mobile = Lighthouse default (Moto G Power emulation, simulated slow 4G, 4× CPU). Desktop = Lighthouse desktop preset.
INP can't be measured in a lab navigation run, so **TBT is the interactivity proxy**.

| Page | Form | Perf | A11y | Best Pr. | SEO | LCP | CLS | TBT | FCP | Speed Idx | Transfer |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Home `/` | mobile | **61** | 99 | 100 | 100 | **14.5 s** | 0.000 | 336 ms | 2.9 s | 4.8 s | **6,140 KB** |
| Home `/` | desktop | 82 | 99 | 100 | 100 | 2.75 s | 0.005 | 0 ms | 1.2 s | 1.5 s | **6,140 KB** |
| Product `/product/153` (10 flavour variants) | mobile | 69 | 99 | 100 | 100 | 6.7 s | 0.000 | 132 ms | 3.3 s | 3.3 s | 522 KB |
| Product `/product/153` | desktop | 89 | 99 | 100 | 100 | 1.8 s | 0.001 | 0 ms | 1.2 s | 1.2 s | 522 KB |
| Cart `/cart` (1 item seeded) | mobile | 74 | 99 | 100 | 100 | 5.0 s | 0.000 | 131 ms | 3.2 s | 3.2 s | 502 KB |
| Cart `/cart` | desktop | 89 | 99 | 100 | 100 | 1.8 s | 0.001 | 0 ms | 1.2 s | 1.2 s | 502 KB |
| Checkout `/checkout` → `/sign-in?returnUrl=/checkout`¹ | mobile | 74 | 99 | 100 | 66² | 5.3 s | 0.000 | 111 ms | 3.2 s | 3.3 s | 424 KB |
| Checkout → sign-in | desktop | 93 | 99 | 100 | 66² | 1.5 s | 0.001 | 0 ms | 1.1 s | 1.1 s | 424 KB |

¹ `/checkout` is behind `authGuard`. No test account was created (that would write to `auth.users`), so the audited checkout is the real anonymous path: cart → checkout → sign-in.
² SEO 66 is only `is-crawlable`: the sign-in page is intentionally `noindex`. That's expected.

Per-run Performance scores: home-mobile 52/63/61, home-desktop 75/82/82, product-mobile 69/65/70, product-desktop 89/89/89, cart-mobile 73/74/76, cart-desktop 90/89/89, checkout-mobile 75/74/72, checkout-desktop 93/91/95.

### Other headline numbers

| Area | Result |
|---|---|
| Initial JS (main) | **584 kB raw / ~142 kB brotli**; styles 14 kB / 3 kB |
| Supabase SDK share of `main` | **~279 kB (≈49 %)** |
| Routes lazy-loaded | **All 19 routes** use `loadComponent` ✅ |
| Home page images | 24 requests, **5.8 MB**; Lighthouse estimates 5.7 MB of savings |
| Product images on Supabase Storage | 136/137 WebP ✅ · `Cache-Control: max-age=3600` only |
| Static assets (hashed JS/CSS) | `max-age=31536000, immutable` + brotli ✅ |
| Supabase calls on home | 8 logical queries → **16 requests** (CORS preflight each), 3-deep waterfall |
| E2E (Playwright) | **23 passed, 1 skipped** (signed-in checkout, needs creds), 0 console errors, 0 failed requests |
| Security headers | CSP, XFO DENY, HSTS, nosniff, Referrer-Policy, Permissions-Policy ✅ |
| Secrets in bundle | **None**. Only an `sb_publishable_` key in runtime config. `service_role`/`sb_secret_` strings are guard code that *rejects* them |
| DB size | 150 products, 204 variants, 9 orders, so the DB is not a bottleneck today |

---

## 2. Findings by area

### 2.1 Lighthouse: what drives the scores
- **Mobile home LCP (14.5 s)** is a **bundle banner image** in the carousel at the top of the home page. The LCP breakdown is TTFB 452 ms · *load delay 8.8 s* · load 1.9 s · render 0.3 s. The image is only discovered after JS boots and 3 sequential Supabase round trips finish, and then it's a 1.2 MB file.
- **Desktop home LCP (2.75 s)** is `/brand/splash-logo.png` (869 KB PNG).
- **Cart and sign-in LCP** is text (render delay ≈4.6 s on mobile): pure client-side rendering means nothing paints until `main.js` (170 KB transferred) + render-blocking CSS have loaded.
- **Render-blocking:** the Google Fonts stylesheet (`Inter` with 5 weights) and `styles.css`, about 490–680 ms on mobile.
- **Unused JS:** about 85 KiB on every page.
- **The only accessibility failure** on all pages is `image-redundant-alt`: the footer logo `alt="Dr. Salem Store"` sits next to the same visible text.

### 2.2 Bundle analysis (`ng build --stats-json`)

Initial: `main` 584.08 kB (142.03 kB est. transfer) + `styles` 14.40 kB. Lazy chunks range from 2 to 85 kB.

**Top 10 contributors (bytes in output):**

| # | Module | Size | Chunk |
|---|---|---|---|
| 1 | `@angular/core` | 164.5 kB | initial |
| 2 | `@supabase/auth-js` | 128.6 kB | initial |
| 3 | `@angular/router` | 99.3 kB | initial |
| 4 | `src/app/admin/admin-products/admin-products.ts` | 99.2 kB | lazy (admin) |
| 5 | `src/app/pages/home/home.ts` (+ inline template/styles) | 67.5 kB | lazy, but it is the landing route and `/products` |
| 6 | `@angular/forms` | 60.8 kB | lazy (shared: checkout, auth, admin) |
| 7 | `src/app/admin/admin-statistics/admin-statistics.ts` | 58.8 kB | lazy (admin) |
| 8 | `src/app/admin/admin-settings/admin-settings.ts` | 44.8 kB | lazy (admin) |
| 9 | `@supabase/realtime-js` (+ `@supabase/phoenix` 31.9 kB) | 41.7 kB | **initial, never used** |
| 10 | `src/app/layout/header/header.ts` | 35.7 kB | initial |

Also in `main`: `@supabase/storage-js` 29.0 kB (used only by admin upload), `@supabase/postgrest-js` 22.0 kB, `footer.ts` 23.4 kB, `rxjs` 19.8 kB, `iceberg-js` 6.6 kB (unused), `@supabase/functions-js` 3.6 kB (unused).

- **Lazy loading:** every route in `src/app/app.routes.ts` uses `loadComponent`, and admin code is fully split out ✅. The app is zoneless (no zone.js in the bundle) ✅.
- **Problem:** `createClient()` in `src/app/supabase.service.ts:11` pulls the whole SDK into `main`. Realtime/phoenix/storage/functions/iceberg (≈113 kB raw) are dead weight on the storefront: there is no `.channel()` usage anywhere.

### 2.3 Images

| Check | Status |
|---|---|
| Product images WebP | ✅ 136/137 (product 153 `b88b2e95-…jpg` is JPEG, 82 KB) |
| **Bundle banners** | ❌ `085/086/087-bundle-*.jpg` are actually **1920×600 PNGs** misnamed `.jpg` and served as `image/jpeg`, 1.17–1.22 MB each; displayed at 1600×500 max |
| **Hero** `/brand/splash-logo.png` | ❌ 959×540 PNG, 869 KB; `fetchpriority="high"` ✅ |
| **Logo** `/brand/logo.png` | ❌ 512×512 PNG, 134 KB, displayed at 38×38 (header) / 40×40 (footer) / 34×34 (drawer) on every page |
| `favicon.svg` | ❌ 57 KB: an SVG wrapping an embedded raster |
| `public/images/auth.png` | ❌ 2.0 MB, 1097×1434, **not referenced anywhere** (dead asset) |
| Product images natural vs displayed | 1080×1080 source shown at ≤ 800 (grid) / 720 (PDP) / 116 (cart) / 56 (checkout); no `srcset` |
| `width`/`height` attributes | ✅ on every storefront `<img>` (CLS ≈ 0 everywhere) |
| `loading="lazy"` | ✅ grid items idx > 3, offers, bundles idx > 1, footer logo. Cart/checkout thumbnails have none (minor) |
| `fetchpriority="high"` on LCP | ✅ hero and PDP main image; ⚠️ grid uses it for idx < 2. ❌ **missing on the bundle banner that is the actual mobile LCP** |
| `NgOptimizedImage` | ❌ not used anywhere |
| Storage cache headers | ⚠️ `Cache-Control: public, max-age=3600` (Supabase default; `upload()` in `src/app/product.service.ts:669` passes no `cacheControl`). CF edge `HIT` ✅ |
| `/brand/*` cache headers | ❌ `max-age=0, must-revalidate` (no rule in `public/_headers`) |

### 2.4 Supabase review (read-only)

**Query patterns**
- **No true N+1:** variants, bundle items and bundle products are batch-fetched with `.in(...)` ✅.
- **Sequential waterfalls on home:** `bundle.service.ts` bundles → items → (products ‖ variants) = 3 round trips. `product.service.ts` `loadOffers()` and `loadCatalogPage()` = products → variants, 2 round trips each. Combined with `store-config.service.ts` (settings + shipping areas from `app.ts:24` on *every* page), that is **8 logical queries = 16 HTTP requests**, because each distinct URL needs a CORS preflight (supabase-js sends `apikey`/`authorization`/`x-client-info`; preflight cache is per URL).
- **Repeated queries:** `fetchPublicVariantsByProductIds` (`product.service.ts:101-120`) and `loadAdminStock` (`:292-310`) retry the whole query without the `image` column on *any* error, which doubles calls on failure. Offers and catalog both query `products` separately on home.
- **Shipping areas** (`store-config.service.ts:88`) are loaded globally but only needed on checkout/admin.
- **`select('*')`:** `src/app/store.service.ts:229` (orders list with `count: 'exact'`) and `:276` (order update `.select('*')`). Everything else uses explicit column lists ✅.
- **`count: 'exact'`** on every catalog page (`product.service.ts:210`): fine at 150 rows; switch to `planned`/`estimated` if the catalog grows a lot.

**Indexes**
- Catalog filters/sorts are well covered: `products_active_category_created_at_idx`, `products_active_price_idx`, `products_active_created_at_idx`, `product_variants_product_idx`, `product_reviews_product_idx`, `orders_user_created_at_idx`, `orders_status_created_at_idx`, bundle sort indexes ✅.
- **Missing:** a trigram index for the search `name.ilike.%q%` / `category.ilike.%q%` (`product.service.ts:219`), and for admin order search on `public_code`/`shipping->>email|phone` (`store.service.ts:236`). The leading wildcard can't use a B-tree.
- **Possibly redundant:** `products_active_category_idx (active, category, id DESC)` overlaps `products_active_category_created_at_idx`. The advisor reports 4 unused indexes (`admin_audit_log_table_record_idx`, `coupon_redemptions_user_id_idx`, `orders_coupon_code_idx`, `product_reviews_user_id_idx`). Keep the FK ones; they are cheap at this size.

**RLS / functions that can slow queries**
- `public.product_variant_availability` is a `security_invoker` view over `app_private.get_product_variant_availability()`, which is **`SECURITY DEFINER` and therefore not inlinable**. Every `?product_id=in.(…)` call materializes *all* active variants and then filters, so the index on `product_id` is never used. It's negligible at 204 rows, but it scales linearly.
- Policies call `is_admin()` directly (e.g. `products_authenticated_select: (active OR is_admin())`, `bundle_items_*_select`, all admin write policies), so it is evaluated per row for signed-in users. Wrap it as `(select public.is_admin())` so Postgres caches it once per statement (initPlan). `auth.uid()` is already wrapped correctly ✅.
- `bundle_items_anon_select` runs two `EXISTS` sub-queries per row (bundle active + product active). It's fine with the existing PK/FK indexes.

**Advisors**
- Security WARN: `public.rls_auto_enable()` is `SECURITY DEFINER` and **executable by `anon`** via `/rest/v1/rpc/rls_auto_enable`.
- Security WARN: leaked-password protection (HaveIBeenPwned) is disabled.
- INFO: other SECURITY DEFINER RPCs are callable by `authenticated` (`create_order`, `cancel_own_order`, `is_admin`, `admin_set_user_role`, `spider_admin_*`). That's by design for most; verify each checks `is_admin()` internally.
- Access control verified from outside: anon gets `permission denied` on `orders` and `product_variants` (stock), and inactive products return `[]` ✅.

### 2.5 Network / caching

| Resource | Cache-Control | Compression | Verdict |
|---|---|---|---|
| `index.html` / SPA routes | `public, max-age=0, must-revalidate` + ETag | br | ✅ |
| `main-*.js`, `chunk-*.js`, `styles-*.css` | `public, max-age=31536000, immutable` | br | ✅ |
| `/images/*`, favicons, manifest | `max-age=86400, stale-while-revalidate=604800` | br | ✅ |
| **`/brand/logo.png`, `/brand/splash-logo.png`** | **`max-age=0, must-revalidate`** | — | ❌ revalidated on every visit |
| `/config/store.config.json` | `no-store` (preloaded) | br | ✅ (intentional) |
| `robots.txt` | `max-age=0` | br | OK |
| `/sitemap.xml` | returns **index.html with 200** (SPA fallback) | — | ❌ no sitemap; soft-404 |
| Supabase REST | **no Cache-Control**, `CF-Cache-Status: DYNAMIC` | gzip | ⚠️ every visitor hits Postgres; preflight `max-age=3600` but per-URL |
| Supabase Storage | `public, max-age=3600`, CF HIT | — (WebP) | ⚠️ short TTL |
| Google Fonts CSS | `private, max-age=86400`; 5 weights; `font-display: swap` ✅ | — | ⚠️ render-blocking third-party; 2 extra origins |

Brotli is served for all text assets ✅. HTTP/3 is advertised (`alt-svc h3`) ✅.

### 2.6 Security / headers

| Check | Result |
|---|---|
| HTTPS | ✅ valid. ⚠️ **`http://` returns 200 and serves the site** (no redirect to HTTPS) |
| HSTS | ✅ `max-age=63072000; includeSubDomains; preload` (`preload` is not applicable to `*.workers.dev`) |
| CSP | ✅ `default-src 'self'; script-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`, connect limited to `*.supabase.co`. ⚠️ `style-src 'unsafe-inline'`; `img-src https:` is broad; no `report-to` |
| X-Frame-Options | ✅ `DENY` |
| X-Content-Type-Options / Referrer-Policy / Permissions-Policy | ✅ |
| Secrets in built JS | ✅ none. Scanned all 19 live JS chunks + local build for `service_role`, `sb_secret_`, JWTs, AWS/Stripe keys, bot tokens, PEM. The only hits are the runtime guard in `src/app/runtime-config.ts` that refuses secret keys/`service_role` JWTs, plus SDK prefix checks |
| Source maps | ✅ not deployed (`*.map` falls back to HTML) |
| `.env`, `.env.local` | ✅ not deployed (SPA fallback HTML) |

### 2.7 E2E suite (new `e2e/` folder)

```
cd e2e && npm install && npx playwright test        # uses local Chrome (PW_CHANNEL=chrome)
E2E_EMAIL=… E2E_PASSWORD=… npx playwright test      # also runs signed-in checkout up to (not incl.) placing the order
```

| Spec | Covers |
|---|---|
| `tests/catalog.spec.ts` | home render, catalog pagination → PDP, search, category pills (Protein / Creatine / Pre-Workout) + URL sync, `?category=` deep link |
| `tests/product.spec.ts` | variant (flavour) switching on product 153, LCP image loaded with dimensions, unknown id doesn't crash |
| `tests/cart-checkout.spec.ts` | add 2 variants, increase/decrease qty, remove → empty state, persistence across reload; checkout → sign-in redirect; optional signed-in form fill **without submitting** |
| `tests/footer.spec.ts` | "Powered by" credit toggle (`aria-expanded`), portfolio link (`target=_blank`, `rel=noopener`, https), owner + store WhatsApp/tel links |
| `tests/mobile.spec.ts` (Pixel 7) | no horizontal overflow on 5 routes, hamburger drawer open/close (button + Escape), sticky mobile checkout bar, variant tap targets ≥ 24 px |

`tests/fixtures.ts` auto-fails any test on `console.error`, `pageerror`, `requestfailed` (except self-cancelled `net::ERR_ABORTED`) or any HTTP ≥ 400.
**Result: 23 passed, 1 skipped (signed-in checkout: no credentials provided), 0 console errors, 0 failed requests.**

---

## 3. Issues ranked

### 🔴 Critical

**C1. Bundle banner images are 1.2 MB PNGs misnamed `.jpg`, and they are the mobile LCP (14.5 s)**
- Evidence: `085-bundle-creapower-30-scoop-gift.jpg`, `086-…50scoop…`, `087-…80scoop…` are 1920×600 PNG, 1,167–1,223 KB each. They load eagerly (idx ≤ 1) on `/` and make up most of the 6.1 MB home weight.
- Fix:
  1. Re-encode to WebP (q≈75–80) at 1600×500 and 800×250 (expect ~60–120 KB / ~25–40 KB), upload with new names, and update `spider_store_bundles.image` for ids 2, 3, 4 through the admin UI.
  2. Prevent recurrence: in `src/app/product.service.ts` `uploadImage()` (~line 660), resize/convert client-side before upload. Draw to a `<canvas>` capped at 1600 px and `canvas.toBlob(cb, 'image/webp', 0.8)`, then upload with the correct `contentType`. Reject files over ~500 KB after conversion.
  3. In `src/app/pages/home/home.html:89`, add `[attr.fetchpriority]="idx === 0 ? 'high' : null"` and `sizes="(max-width: 768px) 100vw, 1200px"` plus a `srcset` once two sizes exist.

**C2. Home hero `/brand/splash-logo.png` is 869 KB and never cached (desktop LCP 2.75 s)**
- Fix:
  1. Convert `public/brand/splash-logo.png` → `splash-logo.webp` (959×540, ~50–80 KB) + `splash-logo-480.webp`, and update `BRAND_SPLASH_LOGO_PATH` in `src/app/supplement-catalog.ts:52`. Add `srcset`/`sizes` in `src/app/pages/home/home.html:196`.
  2. Add to `public/_headers`:
     ```
     /brand/*
       Cache-Control: public, max-age=604800, stale-while-revalidate=2592000
     ```
     (or fingerprint the filenames and use `max-age=31536000, immutable`).

### 🟠 Medium

**M1. Initial JS 584 kB (142 kB br), with the Supabase SDK at ~49 %**
- Fix (in order of effort):
  1. In `src/app/supabase.service.ts`, stop importing `@supabase/supabase-js` and compose only what the storefront uses: `PostgrestClient` from `@supabase/postgrest-js` + `AuthClient` from `@supabase/auth-js`. Load `@supabase/storage-js` via dynamic `import()` only in admin upload (`product.service.ts:669`, `:456`). This drops realtime, phoenix, storage, functions and iceberg (≈113 kB raw, ~30 kB br).
  2. Defer auth: `auth-js` (129 kB) is needed eagerly only to know whether the user is signed in. Read the persisted session from `localStorage` synchronously for the header badge, and `import()` auth-js after first render / on `/sign-in`, `/checkout`, `/orders`.
  3. Check why `header.ts` (36 kB) and `footer.ts` (23 kB) are so large (inline SVGs/styles). Move the large SVG set to a sprite in `public/` and the admin dropdown into a `@defer` block.

**M2. Supabase request waterfall + CORS preflights (16 requests, 3-deep chain, ~1.4 s desktop / several seconds mobile before bundle images are discovered)**
- Fix options:
  - **A (recommended):** one read-only RPC per page, e.g. `public.storefront_home(p_page int, p_category text, …) returns jsonb`, that returns bundles + items + offers + catalog page + variants in one call (SECURITY INVOKER, `stable`). Call it from `home.ts` instead of `BundleService.loadActiveBundles()` + `ProductService.loadOffers()` + `loadCatalogPage()`.
  - **B:** add a small Worker `main` script to `wrangler.jsonc` that proxies `GET /api/catalog/*` to PostgREST with the publishable key server-side and caches responses at the edge (`caches.default`, 60 s + SWR). This removes CORS preflights (same origin) and makes catalog reads cacheable. Then tighten CSP `connect-src`.
  - Also: move `spider_store_shipping_areas` loading out of `app.ts:24` / `store-config.service.ts:88` into checkout/admin only.

**M3. Render-blocking Google Fonts (2 extra origins, 5 weights)**
- Fix: self-host Inter as one variable `woff2` (latin subset, ~45 KB) in `public/fonts/`. Declare `@font-face` with `font-display: swap` in `src/styles.css` and `<link rel="preload" as="font" type="font/woff2" crossorigin>` in `src/index.html`. Remove the three Google Fonts `<link>`s. `_headers` already caches `*.woff2` immutably. Drop `fonts.googleapis.com`/`fonts.gstatic.com` from the CSP in `public/_headers`. Saves about 300–600 ms of mobile FCP.

**M4. Logo 512×512 / 134 KB rendered at 38 px on every page, uncached**
- Fix: export `public/brand/logo.webp` at 96×96 (2× of 40 px, ~4–6 KB) and update `BRAND_LOGO_PATH` (`src/app/supplement-catalog.ts:51`). The `/brand/*` cache rule from C2 also covers it.

**M5. Storage images cached for only 1 hour**
- Fix: in `src/app/product.service.ts:669`, use `upload(path, file, { contentType, cacheControl: '31536000', upsert: false })`. Paths are already unique (UUID), so long TTLs are safe. For existing objects, re-upload them (or copy to new keys) via the admin flow. Storage metadata can't be changed in place.

**M6. Client-side rendering only: no sitemap, soft-404s**
- Evidence: `/sitemap.xml` returns the SPA HTML with 200. Crawlers and link previews see an empty `<app-root>`. Product pages have no per-product `<title>`/description/OG tags in the initial HTML.
- Fix: enable Angular SSR with build-time prerendering for `/`, `/products`, policy pages and `/product/:id` (`@angular/ssr`, `outputMode: 'static'`, `getPrerenderParams` fetching active product ids). Alternatively, at minimum generate `public/sitemap.xml` in `scripts/generate-store-config.mjs` and set `Title`/`Meta` in `product-detail.ts`. Prerendering also fixes the 4.6 s "render delay" LCP on cart/sign-in.

**M7. `public.rls_auto_enable()` is SECURITY DEFINER and executable by `anon`/`authenticated`**
- Fix (new migration in `supabase/migrations/`):
  ```sql
  revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  -- or move it to a non-exposed schema: alter function public.rls_auto_enable() set schema app_private;
  ```

**M8. Plain HTTP is served, not redirected**
- `http://salem-store-prod.emaraaali5.workers.dev/` returns 200. HSTS only protects returning visitors.
- Fix: serve production from a custom domain on a Cloudflare zone and enable **Always Use HTTPS** + HSTS there. Or add a Worker `main` script (same one as M2-B) that 301s when `request.url` starts with `http:`.

### 🟡 Low

| # | Issue | Fix |
|---|---|---|
| L1 | `favicon.svg` is 57 KB (embedded raster) | Replace `public/favicon.svg` with a true vector or drop it and rely on `favicon-32x32.png` (`src/index.html`). |
| L2 | `public/images/auth.png` 2.0 MB unused; `public/images/labels/` is 5.3 MB of JPG | Delete `auth.png`. Convert labels to WebP ≤ 1200 px (only loaded on demand, so low impact). |
| L3 | A11y `image-redundant-alt` on footer logo | `src/app/pages/footer/footer.html:28`: `alt=""` (the brand name text is adjacent). |
| L4 | Variant view can't use `product_variants_product_idx` | Replace `app_private.get_product_variant_availability()` with a parameterized `(p_product_ids bigint[])` SQL function, or expose a plain `security_invoker` view with column-level `GRANT SELECT (id, product_id, size, color, active, available, image)` to `anon`. |
| L5 | `is_admin()` evaluated per row in RLS | Recreate policies with `(select public.is_admin())` in `supabase/migrations/` (products, product_variants, bundles, bundle_items, shipping_areas, settings, orders, coupons, stock_alerts). |
| L6 | `select('*')` on orders | `src/app/store.service.ts:229` and `:276`: list the columns the orders UI uses. |
| L7 | Leading-wildcard `ilike` search unindexed | `create extension if not exists pg_trgm with schema extensions; create index products_name_trgm on public.products using gin (name extensions.gin_trgm_ops);`: do this when the catalog passes ~1–2k rows. |
| L8 | Error-retry duplicate queries | `product.service.ts:101-120` and `:292-310`: retry without `image` only when `error.code === '42703'` (undefined column), or remove the fallback now that the column exists. |
| L9 | No `NgOptimizedImage`, no `srcset` | Adopt `NgOptimizedImage` with a custom loader once resized variants exist (C1/C5 pipeline). You get automatic `srcset`, lazy defaults and LCP warnings in dev. Add `loading="lazy"` to cart/checkout thumbnails (`cart.html:20`, `checkout.html:317`). |
| L10 | CSP `style-src 'unsafe-inline'`, no violation reporting | Enable Angular `autoCsp`/nonce support and add `report-to`. Narrow `img-src` to `'self' data: blob: https://isatwxkifuinzxykczoz.supabase.co`. |
| L11 | Leaked-password protection off | Supabase Dashboard → Auth → Password security → enable HaveIBeenPwned check. |
| L12 | Unused / overlapping indexes | Re-evaluate `products_active_category_idx` vs `products_active_category_created_at_idx` once traffic stats accumulate. No action needed now. |
| L13 | One product image is JPEG (product 153) | Re-upload as WebP via admin. |

---

## 4. Quick wins (top 5 by impact ÷ effort)

1. **Re-encode the 3 bundle banners to WebP (C1).** Removes ~3.4 MB from the home page and should bring mobile LCP from ~14.5 s down to roughly 4–5 s. Admin re-upload only, no code change.
2. **Convert `splash-logo.png` and `logo.png` to small WebP and add a `/brand/*` cache rule in `public/_headers` (C2 + M4).** About 1 MB less on every first visit, and no revalidation on repeat visits. Desktop home LCP should drop below 1.5 s.
3. **Self-host Inter as one variable woff2 (M3).** Removes 2 third-party origins and a render-blocking stylesheet: roughly 0.3–0.6 s off mobile FCP/LCP on every page.
4. **Set `cacheControl: '31536000'` on Storage uploads + resize/convert to WebP in `uploadImage()` (M5 + C1.2).** One small change in `src/app/product.service.ts` that stops oversized uploads for good.
5. **Slim the Supabase client (M1.1).** Use postgrest-js + auth-js directly and lazy-import storage-js: about 113 kB raw / ~30 kB brotli off `main` on every page, with less parse/compile time on mid-range phones (TBT 336 ms on mobile home).

Then: the single home RPC or edge-cached `/api` proxy (M2), prerendering (M6), and revoking `rls_auto_enable` (M7, a 1-line migration).

---

## Appendix — method & raw data
- Lighthouse 12 (Node API + puppeteer-core, local Chrome, fresh profile per run, storage reset; cart/checkout seeded with a real `iron-cart` captured by adding product 153 "Cola" via the UI).
- Build: `ng build --stats-json` (production config) to a scratch dir; sizes aggregated from `browser-stats.json` `outputs[].inputs[].bytesInOutput`.
- Supabase: `pg_indexes`, `pg_policies`, function/view definitions, `extensions.pg_stat_statements`, Supabase advisors (performance + security), anon REST probes with the public publishable key. SELECT-only, nothing written.
- Headers: `curl` against live URLs with `Accept-Encoding: br, gzip`.
- Not done (by instruction): load tests, any writes, real order placement.
