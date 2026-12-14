# Perf fixes: report

Branch **`perf-fixes`** (from `main` @ `c4e873b`), worktree `C:\Users\emara\salem-store-prod\.claude\worktrees\site-audit`.
**Nothing is committed, pushed or merged.** No SQL or migration was run against production. Nothing was deleted from Supabase Storage.
Based on `report.md` (audit of 2026-12-14).

---

## 1. Before / after

### Bundle (`ng build`, production config)

| | Before | After | Δ |
|---|---|---|---|
| `main` (initial JS), raw | 584.08 kB | **481.34 kB** | **−102.7 kB (−17.6 %)** |
| `main`, est. transfer (brotli) | 142.03 kB | **118.67 kB** | **−23.4 kB (−16.4 %)** |
| `styles` raw / transfer | 14.40 / 3.12 kB | 15.20 / 3.38 kB | +0.8 / +0.3 kB (`@font-face` rules) |
| Initial total raw / transfer | 598.48 / 145.15 kB | **497.01 / 122.51 kB** | −101.5 / −22.6 kB |
| Supabase code in initial chunk | auth 128.6 + realtime 41.7 + phoenix 31.9 + storage 29.0 + postgrest 22.0 + supabase-js 15.4 + iceberg 6.6 + functions 3.6 kB | **auth 130.2 + postgrest 22.2 kB** | storage + iceberg (34.5 kB) and functions (4.0 kB) moved to lazy admin-only chunks; realtime/phoenix removed |
| Deploy output (`dist/.../browser`) | 9,690 KB | 7,901 KB | −1.8 MB (2 MB `auth.png` gone, small WebPs added) |

### Home page weight (real Chrome, fresh profile, measured 2026-12-14)

| Viewport | Production today | This branch (banner rows unchanged) | This branch + `update-bundle-banners.sql` (simulated) |
|---|---|---|---|
| Mobile (Pixel 7) | 4,265 KB | 3,271 KB | **1,052 KB (−75 %)** |
| Desktop (1350×940) | 6,139 KB | 4,767 KB | **1,391 KB (−77 %)** |
| of which images (desktop) | 5,829 KB | 4,495 KB | 1,119 KB |
| of which JS (desktop, incl. lazy chunks) | 197 KB | 162 KB | 162 KB |
| Third-party font requests | fonts.googleapis.com CSS + fonts.gstatic.com woff2 | 0 (self-hosted, 48 KB) | 0 |

### Expected LCP impact (Lighthouse 12 mobile, median of 3)

"After" = local `wrangler dev` preview of this branch with the new banner URLs substituted (as if the SQL had run). Supabase data still comes from production. Local TTFB is lower than at the edge, so treat these as **estimates**; re-measure after deploying (section 6).

| Page | Perf before → after | LCP before → after | FCP before → after | TBT before → after |
|---|---|---|---|---|
| Home `/` | 61 → **79** | 14.5 s → **5.2 s** | 2.9 s → 2.0 s | 336 → 71 ms |
| Product `/product/153` | 69 → **83** | 6.7 s → **4.2 s** | 3.3 s → 2.0 s | 132 → 113 ms |
| Cart `/cart` | 74 → **90** | 5.0 s → **3.25 s** | 3.2 s → 1.9 s | 131 → 159 ms |

Desktop home LCP element changes from `splash-logo.png` (869 KB) to `splash-logo-640.webp` (25 KB). Accessibility, best practices and SEO are unchanged (99/100/100); CLS stays ≈ 0.

> Remaining mobile home LCP element: bundle **084** (`084-bundle-2-tractor-creatine160-surv.jpg`, a genuine 170 KB 1600×500 JPEG; not in this task's scope). Converting 084 and 088 the same way (≈ 40–60 KB each) is the next easy win (optional checklist item).

---

## 2. Per-step status

| Step | Status | Summary |
|---|---|---|
| 1. Bundle banners 085–087 | ✅ **Done**, ⚠️ SQL needs you | Verified by magic bytes: all three are **PNG 1920×600** (alpha channel, fully opaque) named `.jpg`. Re-encoded to WebP 1600×500 q82: 1,167/1,182/1,222 KB → **66/65/66 KB**. Uploaded to **new** paths `product-images/cleaned-banners/*-1600x500.webp` with `upsert:false`; verified live: `200 image/webp`, `Cache-Control: public, max-age=31536000`. Old objects untouched. `sql/update-bundle-banners.sql` + rollback written, **not run**. |
| 2. Brand images + cache rule | ✅ Done | `splash-logo.png` 868 KB → `splash-logo-{480,640,959}.webp` 17/25/43 KB with `srcset`/`sizes` (displayed ≤ 640 CSS px). `logo.png` 133 KB → `logo-40.webp`/`logo-80.webp` ≈ 1 KB each (1x/2x, covers the 34/38/40 px spots; a custom `logo_url` from settings still wins, without srcset). `/brand/*` → `max-age=31536000, immutable`. `fetchpriority="high"`: hero (already) + first bundle banner. `loading="lazy"`: cart rows after the 3rd, checkout summary thumbnails, PDP gallery thumbnails (wishlist/orders/grid/offers/footer were already lazy). Original PNGs kept in `public/brand/`. |
| 3. Supabase round trips | ✅ Done (client-side, no migration) | Least-risky option chosen: **PostgREST resource embedding** loads bundles + bundle items in one request (FK `bundle_items.bundle_id → bundles.id`), so the home chain is 2 round trips deep instead of 3, with one request + its CORS preflight fewer. Verified against the live API that old vs new rows are identical. A single home RPC was **not** written: it needs a deploy-ordering dependency (migration before code) for a smaller extra gain. Proposed as a follow-up in §4. Both `select('*')` on `orders` replaced by the 14 columns `toOrder()` reads (all verified to exist). |
| 4. JavaScript size | ✅ Done, ⚠️ manual auth check | `createClient()` replaced by `StoreSupabaseClient` (PostgREST + Auth eager; Storage/Functions via dynamic `import()`; no Realtime). Same auth `storageKey` (`sb-<ref>-auth-token`, so existing sessions survive) and options (`autoRefreshToken`, `persistSession`, `detectSessionInUrl`, `flowType: 'implicit'`), same `apikey`/`Authorization` fetch behaviour as supabase-js 2.119.2. `main` −102.7 kB raw / −23.4 kB brotli. Typecheck, 15 rule tests, 47 + 6 unit tests, and all public-query E2E pass. Sign-in/sign-up/reset and admin upload/delete need one manual check with a real account (no test credentials were available). |
| 5. Fonts | ✅ Done | Inter variable woff2 self-hosted (`@fontsource-variable/inter` 5.3.2, OFL licence included): latin 48 KB **preloaded**, latin-ext 85 KB only fetched for characters in its `unicode-range`. `font-display: swap`. Google Fonts links removed; CSP tightened (`style-src 'self' 'unsafe-inline'; font-src 'self' data:`). Covered by the existing immutable `*.woff2` rule; file names carry the version. |
| 6. Image caching on upload | ✅ Done, ⚠️ manual admin check | `uploadImage()` keeps its validation, then resizes (longest side ≤ 1600 px) and converts to WebP q0.82 in the browser (`createImageBitmap` + `OffscreenCanvas`/canvas). Uploads with `cacheControl: '31536000'`, `upsert: false`, and the correct extension/content type. Falls back to the original file if decoding/WebP encoding is unsupported or doesn't help, so the admin flow can't break. Bucket already allows `image/webp`. |
| 7a. Revoke `rls_auto_enable()` | 📝 Written, **needs you** | **Nothing in the repo calls it** (no migration creates it; no app/script/edge-function reference). It is most likely the helper behind Supabase's "auto-enable RLS on new tables" option, run by an **event trigger**. Postgres checks EXECUTE only when a trigger is created, not when it fires, so revoking from `public/anon/authenticated` should not affect it. A read-only pre-check query is at the top of the migration. Not applied. |
| 7b. HTTP → HTTPS | ⏭️ **Skipped (not a code change)**, needs you | `http://…workers.dev` serves 200. "Always Use HTTPS" is a **zone** setting; `workers.dev` is Cloudflare's zone, so it can't be enabled there. The code-only option needs `run_worker_first` on every path. Per Cloudflare docs, every static request then becomes a billed Worker invocation, and on the free plan requests over the daily limit get **429** instead of the asset. Not worth it. **Right fix:** serve production from a custom domain on your Cloudflare zone and enable *SSL/TLS → Edge Certificates → Always Use HTTPS* (+ HSTS). |
| 7c. sitemap.xml + robots.txt | ✅ Done | `scripts/generate-sitemap.mjs` runs as **`postbuild`**. It writes `sitemap.xml` (6 static pages + every active product; 143 URLs today) **into the build output**, so nothing generated lands in `src/`/`public/`. Reads product ids with the publishable key (refuses secret keys); never fails the build (static pages only if Supabase is unreachable). `robots.txt` has a `Sitemap:` line (re-written from `SITE_URL` at build time). `/sitemap.xml` cached 1 h. Verified on the local preview: `/sitemap.xml` → `200 application/xml`, not the SPA HTML. |
| 8. Remove `auth.png` | ✅ Done | Actual path is `public/images/auth.png` (2.0 MB). No references in `src`, `index.html`, CSS, `_headers`, `public`, scripts, migrations or configs (only the audit `report.md`). Deleted (unstaged); copy in backups. |

**Verification**
- `ng build` passed after every step. `npm run typecheck` is clean. `npm run test:all` passes (15 + 47), plus 6 new optimizer tests.
- **Playwright E2E against a local `wrangler dev` preview of this branch (not production): 23 passed, 1 skipped** (signed-in checkout, needs `E2E_EMAIL`/`E2E_PASSWORD`). No console errors, no failed requests.

---

## 3. Files changed or created

**Modified (22)**
- `package.json`: explicit `@supabase/{auth,functions,postgrest,storage}-js@^2.119.2`; `postbuild` → sitemap
- `package-lock.json`: +4 lines (same versions already installed)
- `public/_headers`: `/brand/*` immutable, `/sitemap.xml` 1 h, CSP without Google Fonts
- `public/robots.txt`: `Sitemap:` line
- `public/images/auth.png`: **deleted**
- `src/index.html`: Google Fonts links → font preload
- `src/styles.css`: `@font-face` (Inter, self-hosted)
- `src/app/supplement-catalog.ts`: WebP brand paths + srcset/sizes constants
- `src/app/layout/header/header.ts`, `header.html`: logo srcset
- `src/app/pages/footer/footer.ts`, `footer.html`: logo srcset
- `src/app/pages/home/home.ts`, `home.html`: hero srcset/sizes, first banner `fetchpriority`
- `src/app/pages/cart/cart.html`, `src/app/checkout/checkout.html`, `src/app/pages/product-detail/product-detail.html`: lazy/async thumbnails
- `src/app/bundle.service.ts`: embedded bundle items (one request)
- `src/app/store.service.ts`: `ORDER_COLS` instead of `select('*')`
- `src/app/supabase.service.ts`: slim client
- `src/app/product.service.ts`: lazy storage/functions; `uploadImage()` optimisation + cacheControl
- `src/app/auth.service.ts`: `User` type from `@supabase/auth-js`

**Created**
- `public/brand/logo-40.webp`, `logo-80.webp`, `splash-logo-480.webp`, `splash-logo-640.webp`, `splash-logo-959.webp`
- `public/fonts/inter-latin-wght-v5.3.2.woff2`, `inter-latin-ext-wght-v5.3.2.woff2`, `Inter-OFL.txt`
- `src/app/image-upload-optimizer.ts`, `src/app/image-upload-optimizer.spec.ts`
- `scripts/upload-cleaned-banners.mjs`, `scripts/generate-sitemap.mjs`
- `sql/update-bundle-banners.sql`, `sql/update-bundle-banners.rollback.sql`
- `supabase/migrations/20261214000200_revoke_rls_auto_enable.sql`
- `supabase/migrations/rollback/20261214000200_revoke_rls_auto_enable_rollback.sql`
- `e2e/` (Playwright suite from the audit), `report.md` (audit), `perf-fixes-report.md` (this file)

**Backups (git-ignored)** in `backups/perf-fixes/`:
- `original/…`: every modified file as it was before, plus `auth.png`
- `brand-original/`: the two PNGs
- `bundle-banners-original/`: the three original banners, downloaded
- `cleaned-banners/`: the three uploaded WebPs

**Outside the repo (not changed by git):** 3 new objects in Supabase Storage `product-images/cleaned-banners/`.
`report.md` and `e2e/` were also copied into the main checkout (`C:\Users\emara\salem-store-prod\`) as untracked files.

---

## 4. Needs my action ✅ checklist

- [ ] **Review the diff** (`git diff` on `perf-fixes`), then approve the commit.
- [ ] **Look at the 3 new banners** before switching:
  - https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/cleaned-banners/085-bundle-creapower-30-scoop-gift-1600x500.webp
  - https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/cleaned-banners/086-bundle-creapower-50scoop-gift-1600x500.webp
  - https://isatwxkifuinzxykczoz.supabase.co/storage/v1/object/public/product-images/cleaned-banners/087-bundle-creapower-80scoop-gift-1600x500.webp
- [ ] **Run `sql/update-bundle-banners.sql`** in the Supabase SQL editor (prod). It updates bundles 2/3/4 only if each still has its old URL, and aborts unless exactly 3 rows change. Independent of the code deploy; can run before or after.
- [ ] **Run the read-only pre-check** at the top of `supabase/migrations/20261214000200_revoke_rls_auto_enable.sql`, then **apply that migration** (SQL editor or `supabase db push`). Afterwards the security advisor's `rls_auto_enable` warnings should clear. Optional: create a scratch table and confirm RLS is still auto-enabled, then drop it.
- [ ] **Cloudflare:** move production to a custom domain on your zone (Workers → *salem-store-prod* → Domains), then enable **Always Use HTTPS** and HSTS on that zone. Set `SITE_URL=https://<your-domain>` in Workers Builds env so the sitemap/robots use it. Until then the `workers.dev` URL stays HTTP-reachable.
- [ ] **Cloudflare Workers Builds env:** make sure `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are set (they already are if prebuild works); the sitemap uses them for product URLs.
- [ ] **Manual smoke test after deploy (real account):** sign in, sign out, password-reset email link, sign-up. Confirm an already-signed-in browser stays signed in across the deploy.
- [ ] **Manual admin test:** upload a product photo (JPEG/PNG > 1600 px): the stored file should be `…uuid.webp`, ≤ 1600 px, `Cache-Control: max-age=31536000`. Upload a bundle banner, delete a test product (edge function path), and check admin statistics.
- [ ] **Optional:** convert bundle banners **084** (current mobile LCP element, 170 KB JPEG) and **088** (186 KB) the same way: drop the originals into `backups/perf-fixes/bundle-banners-original/` and reuse the conversion and upload scripts (the upload script currently expects exactly 3 files; adjust that check).
- [ ] **Optional follow-up for Step 3:** a single read-only `storefront_home()` RPC (bundles + items + offers + first catalog page + variants) would cut the home page to one Supabase round trip. Do it as a migration first, code second.
- [ ] **Note when merging:** your main checkout has uncommitted changes to `.gitignore` and untracked `import-data/`, `scripts/clean-product-images.py`. This branch does **not** touch `.gitignore`, `image-cleanup/` or the image-processing job.

---

## 5. Rollback per step

| Step | Rollback |
|---|---|
| 1 | Run `sql/update-bundle-banners.rollback.sql` (restores the old URLs; the old objects were never deleted). The new `cleaned-banners/` objects can stay (unused) or be removed manually later. |
| 2 | Restore from `backups/perf-fixes/original/`: `src/app/supplement-catalog.ts`, `header.*`, `footer.*`, `home.*`, `cart.html`, `checkout.html`, `product-detail.html`, `public/_headers`; delete `public/brand/*.webp`. (Or `git checkout main -- <files>`.) |
| 3 | Restore `src/app/bundle.service.ts` and `src/app/store.service.ts` from backups. No DB change to undo. |
| 4 | Restore `src/app/supabase.service.ts`, `src/app/product.service.ts`, `src/app/auth.service.ts`, `package.json`, `package-lock.json` from backups, then `npm ci`. |
| 5 | Restore `src/index.html`, `src/styles.css`, `public/_headers` from backups; delete `public/fonts/`. |
| 6 | Restore `src/app/product.service.ts` (the step-4 version keeps lazy storage; or take the original from backups together with step 4); delete `src/app/image-upload-optimizer*.ts`. Images already uploaded as WebP remain valid. |
| 7a | Run `supabase/migrations/rollback/20261214000200_revoke_rls_auto_enable_rollback.sql`. |
| 7c | Remove the `postbuild` line from `package.json`, delete `scripts/generate-sitemap.mjs`, restore `public/robots.txt` and the `/sitemap.xml` block in `public/_headers`. |
| 8 | `cp backups/perf-fixes/original/public/images/auth.png public/images/` (or `git checkout main -- public/images/auth.png`). |
| Everything | Don't merge `perf-fixes` (`git branch -D perf-fixes` after removing the worktree). After a deploy: redeploy `main`, then run the step-1 and step-7a rollback SQL if those were applied. |

---

## 6. Re-measure after deploying

1. Lighthouse **mobile and desktop, 3 runs each, median**, on `/`, `/product/153`, `/cart` (seed a cart) and `/checkout` (→ sign-in), with the same method as `report.md` §Appendix, so the numbers are comparable to the "before" column above. Targets: home mobile Perf ≥ 75 / LCP ≤ 6 s; desktop home LCP ≤ 1.5 s.
2. Check the mobile LCP element on `/`. If it is still bundle 084, do the optional 084/088 conversion.
3. Headers check:
   ```
   curl -sI https://<site>/brand/logo-40.webp     # Cache-Control: public, max-age=31536000, immutable
   curl -sI https://<site>/fonts/inter-latin-wght-v5.3.2.woff2
   curl -sI https://<site>/sitemap.xml            # 200 application/xml, max-age=3600
   curl -s  https://<site>/robots.txt             # ends with "Sitemap: …"
   curl -sI http://<site>/                        # 301 → https once the custom domain + Always Use HTTPS is on
   ```
4. Run the E2E suite against production: `cd e2e && npx playwright test`. Optionally add `E2E_EMAIL`/`E2E_PASSWORD` to cover signed-in checkout (it never places an order).
5. Supabase → Advisors → Security: `rls_auto_enable` warnings gone after 7a.
6. In the browser network panel on `/`: no `fonts.googleapis.com`/`fonts.gstatic.com`, no `realtime`, and bundles load in one `spider_store_bundles?select=…spider_store_bundle_items(…)` request.
