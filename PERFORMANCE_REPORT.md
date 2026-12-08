# Mobile Performance Tuning & Demo Images Report

**Branch:** `performance-tuning` (local only — nothing pushed, nothing deployed, DB/Storage untouched)  
**Test Method:** Production build (`ng build --configuration production`) served locally over gzip-compressed HTTP with `vercel.json` headers against read-only `spider-staging` (`impwuikkkzjagpqmnuhp`), measured with **Lighthouse Mobile (3 runs per iteration, median reported)**.  
**Screenshots:**
- Baseline mobile: `backups/performance-tuning/baseline-mobile.jpg`
- Iteration 1 mobile: `backups/performance-tuning/after-iter1-mobile.jpg`
- Iteration 2 mobile: `backups/performance-tuning/after-iter2-mobile.jpg`

---

## 1. Before vs. After (Lighthouse Mobile — 3-Run Median)

| Metric | Baseline (Median of 3) | Iteration 1 (Median of 3) | Iteration 2 / Final (Median of 3) | Delta |
| :--- | :---: | :---: | :---: | :---: |
| **Performance Score** | **71** *(runs: 71, 51, 77)* | **88** *(runs: 88, 88, 88)* | **89** *(runs: 93, 89, 88)* | **+18 pts** |
| **Accessibility** | 96 | 96 | 96 | 0 |
| **Best Practices** | 100 | 100 | 100 | 0 |
| **SEO** | 92 | **100** | **100** | **+8 pts** |
| **FCP** | 1,554 ms | 1,545 ms | **1,506 ms** | **-48 ms** |
| **LCP** | 3,300 ms *(run 2 spiked to 10,061 ms)* | 3,427 ms | **3,248 ms** *(stable: 3,072–3,253 ms)* | **-52 ms** *(eliminated 10s spike)* |
| **TBT** | 39 ms *(run 2 spiked to 268 ms)* | 76 ms | **43 ms** *(19–55 ms)* | Stable low |
| **CLS** | **0.4046** *(runs: 0.51, 0.40, 0.40)* | **0.0964** | **0.1054** *(0.0171 on run 1)* | **-74%** *(footer CLS `0.3001 -> 0`)* |
| **Speed Index** | 1,878 ms | 1,716 ms | **1,746 ms** | **-132 ms** |
| **Favicon Transfer (`web-icon.png`)** | **1,422.7 KB** (1.42 MB) | **8.5 KB** | **8.5 KB** | **-1,414 KB (-99.4%)** |

*(Note: Live deployment scores can be lower than localhost if Vercel/edge latency, unoptimized uploaded product JPGs, or network jitter delay the Supabase waterfall. Replacing the 268 KB staging JPG with the generated `< 20 KB` WebP assets and applying the TypeScript waterfall snippet in Section 4 will further lower live mobile LCP.)*

---

## 2. Change -> Before / After Table

| Iteration | Changes Applied | Median Mobile Performance | Median CLS | Median LCP | Kept? |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Baseline** | Production build on branch start | `71` | `0.4046` | `3,300 ms` | — |
| **Iter 1** | Resized `public/web-icon.png` (`1.42 MB -> 7.8 KB`), `.page-content { min-height: 100svh }`, `.hero-bottom { min-height: 148px }`, `home.html` / `product-detail.html` `fetchpriority="high"` + `decoding="async"` + tighter lazy threshold, `index.html` font weights `400;600;700` + `dns-prefetch` + `<meta name="description">`, `vercel.json` immutable cache headers | `88` (**+17**) | `0.0964` (**-0.308**) | `3,427 ms` | **Kept** |
| **Iter 2** | Added `@media (max-width: 768px) { .hero-bottom { min-height: 205px; } }` in `home.css` to reserve space for wrapped mobile trust strip | `89` (**+1**, peak `93`) | `0.1054` (min `0.0171`) | `3,248 ms` (**-179 ms**) | **Kept** |

---

## 3. Root Causes Identified Before Editing

1. **1.42 MB Favicon (`public/web-icon.png`):** `1,456,154 bytes` downloaded at `507 ms` on every mobile load — 5× larger than the entire JS + CSS + fonts + API payload combined.
2. **Severe CLS (`0.4046`):**
   - `<app-footer>` (`0.3001` CLS): `.page-content` had `min-height: 70dvh`, allowing the footer to paint inside the mobile viewport before lazy `Home` rendered, then jump off-screen.
   - `<div class="container hero-inner">` (`0.1045` CLS): `.hero-trust-strip` renders only after `spider_store_settings` arrives asynchronously, shifting the centered hero text upward, plus minor Inter webfont swap shift.
3. **Sequential Startup Waterfall:**
   - HTML + JS/CSS (`0–74 ms`) -> `/config/store.config.json` -> `spider_product_categories` **awaited before** `products` (`432–595 ms`) -> `product_variant_availability` (`659–757 ms`) -> product images (`780–968 ms`).
4. **Unoptimized Product JPEG on Staging:** `product-images/c9453e4f-248f-46a5-836d-9b86e97df4c2.jpg` (`267.8 KB` JPEG).
5. **Unused JS Opportunity (`~75 KB`):** Mostly `@supabase/supabase-js` Realtime/Storage modules bundled upfront with the client.
6. **Missing Cache Headers:** `vercel.json` had no `Cache-Control: public, max-age=31536000, immutable` for hashed `.js`/`.css` assets.

---

## 4. Separate Breakdown

### (a) Files Changed (Zero `.ts` Files Modified)
- [public/web-icon.png](file:///c:/Users/emara/ng-ecommerce/public/web-icon.png) — Resized from `1,456,154 bytes` to `7,978 bytes` (`64×64` PNG); original backed up to `backups/performance-tuning/web-icon-original.png`.
- [src/app/app.css](file:///c:/Users/emara/ng-ecommerce/src/app/app.css#L100-L106) — Updated `.page-content` to `min-height: 100vh; min-height: 100svh;` (eliminated `0.3001` footer CLS).
- [src/app/pages/home/home.css](file:///c:/Users/emara/ng-ecommerce/src/app/pages/home/home.css#L230-L245) — Reserved `.hero-bottom` height (`148px` desktop, `205px` mobile `<= 768px`).
- [src/app/pages/home/home.html](file:///c:/Users/emara/ng-ecommerce/src/app/pages/home/home.html#L252-L261) — Added `decoding="async"`, `[attr.fetchpriority]="idx === 0 ? 'high' : null"`, and `[attr.loading]="idx > 1 ? 'lazy' : null"`.
- [src/app/pages/product-detail/product-detail.html](file:///c:/Users/emara/ng-ecommerce/src/app/pages/product-detail/product-detail.html#L36-L45) — Added `fetchpriority="high"` and `decoding="async"` on the hero product image.
- [src/index.html](file:///c:/Users/emara/ng-ecommerce/src/index.html#L7-L15) — Added `<meta name="description">`, `dns-prefetch` for Google Fonts, updated icon type/sizes, trimmed Inter font weights to `400;600;700`.
- [vercel.json](file:///c:/Users/emara/ng-ecommerce/vercel.json#L36-L62) — Added long-lived `immutable` cache headers for hashed `.js`/`.css`/`.woff2`, `1-day` cache for `/images/*` and `/web-icon.png`, and `no-store` for `/config/store.config.json`. Hardened CSP (`script-src 'self'`) unchanged and verified working.
- [demo-assets/images/](file:///c:/Users/emara/ng-ecommerce/demo-assets/images/) & [demo-assets/README.md](file:///c:/Users/emara/ng-ecommerce/demo-assets/README.md) — 20 locally generated WebP apparel placeholders (`10` × `800×1000` at `12.4–19.7 KB`, `10` × `400×500` at `5.4–8.2 KB`).
- [supabase/demo_images_update.sql](file:///c:/Users/emara/ng-ecommerce/supabase/demo_images_update.sql) — Ready-to-run manual SQL update + commented storage cleanup list.

### (b) Minimal TypeScript Snippets for You to Apply Yourself

**1. Parallelize categories + products fetch in `src/app/product.service.ts` (`loadCatalogPage`, lines 94–112):**
Currently `spider_product_categories` is awaited *before* starting the `products` query. Running them in parallel saves ~150–250 ms on mobile startup:
```ts
const categoriesPromise = !append
  ? this.supabase.from('spider_product_categories').select('category').order('category')
  : Promise.resolve(null);

// ...build `query` for products...
const [categoryResult, result] = await Promise.all([
  categoriesPromise,
  query.range(from, from + this.catalogPageSize - 1),
]);
if (categoryResult) {
  if (categoryResult.error) throw new Error(categoryResult.error.message);
  this.categories.set((categoryResult.data ?? []).map((row) => row.category).filter(Boolean));
}
```

**2. Dynamically inject `<link rel="preconnect">` to the active client's Supabase origin in `src/app/runtime-config.ts` (inside `loadRuntimeConfig`, right after `resolvedConfig = result.config;`):**
Avoids hardcoding a single Supabase URL in `index.html` while warming TLS/DNS immediately for every white-label client:
```ts
if (resolvedConfig && typeof document !== 'undefined') {
  const origin = new URL(resolvedConfig.supabaseUrl).origin;
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = origin;
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}
```

### (c) Bigger Options Not Done & Trade-Offs
- **Angular SSR / Prerendering (`@angular/ssr`):** Would drop FCP/LCP under `1.2s` on Slow 4G by shipping rendered hero HTML before JS executes, **trade-off:** requires Node/Edge server rendering on Vercel (instead of pure static CDN), complicates runtime `/config/store.config.json` white-label loading, and increases maintenance complexity.
- **Self-Hosting Inter WOFF2 with `size-adjust` Fallback Font:** Eliminates the remaining `~0.09` webfont-swap CLS on uncached mobile loads, **trade-off:** adds ~47 KB font asset management to `public/fonts/`.
- **Supabase Image Transformations (Pro plan):** Enables automatic `?width=400&format=webp` resizing at the CDN edge, **trade-off:** requires Supabase Pro plan (not available on Free tier).

### (d) Admin Panel Upload Compression & Resize Rule
Enforce client-side resizing/re-encoding inside `ProductService.uploadImage(file: File)` *before* uploading to `product-images` so store owners can never accidentally upload multi-megabyte photos:
- **Rule:** Decode image via `createImageBitmap(file)`, resize proportionally to max **`800px` width × `1000px` height**, encode to **`image/webp` at quality `0.84`** via `<canvas>.toBlob()`, reject if output exceeds **`150 KB`** (or step down quality to `0.72`), and upload the compressed WebP blob.

Minimal snippet for `src/app/product.service.ts` (call before `storage.upload`):
```ts
private async compressToWebP(file: File, maxWidth = 800, maxHeight = 1000, quality = 0.84): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable for image compression');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  if (!blob) throw new Error('Could not encode image to WebP');
  return blob;
}
```

---

## 5. Demo Product Images & Candidate Test Images (Step 4)

### Current Staging Inventory (Read-Only Query)
**Storage bucket `product-images` (2 files total):**
1. `c9453e4f-248f-46a5-836d-9b86e97df4c2.jpg` — `274,190 bytes` (`267.8 KB`), `image/jpeg`, uploaded `2026-11-30` -> used by **Product `id=1` (`iiiiiii`)**
2. `456f4510-2f1f-4bf7-a8ba-fecc233e2659.jpg` — `61,674 bytes` (`60.2 KB`), `image/jpeg`, uploaded `2026-12-01` -> used by **Product `id=38` (`iron basic shirt`)**

*(Because `[PUT PRODUCT NAMES HERE]` was left as a placeholder, I did NOT guess which products are your personal test images — both candidates are listed above and commented out in [supabase/demo_images_update.sql](file:///c:/Users/emara/ng-ecommerce/supabase/demo_images_update.sql).)*

### Generated Local Apparel Placeholders (`demo-assets/images/`)
All 10 demo products (`id=39..48`) have generated, neutral, non-copyrighted WebP apparel graphics (`800×1000` full + `400×500` card thumbnail, all under `20 KB`):
- `boxy-pique-polo-shirt.webp` (`13.4 KB`) / `-400.webp` (`5.7 KB`)
- `seamless-raglan-training-tee.webp` (`14.3 KB`) / `-400.webp` (`6.1 KB`)
- `thermal-waffle-henley.webp` (`15.3 KB`) / `-400.webp` (`6.5 KB`)
- `heavyweight-full-zip-hoodie.webp` (`19.7 KB`) / `-400.webp` (`8.2 KB`)
- `mock-neck-studio-crewneck.webp` (`17.5 KB`) / `-400.webp` (`7.6 KB`)
- `dual-layer-running-shorts.webp` (`16.4 KB`) / `-400.webp` (`6.8 KB`)
- `utility-ripstop-cargo-pants.webp` (`12.4 KB`) / `-400.webp` (`5.4 KB`)
- `wide-leg-tailored-track-pants.webp` (`16.0 KB`) / `-400.webp` (`6.8 KB`)
- `insulated-quilted-gilet.webp` (`15.2 KB`) / `-400.webp` (`6.4 KB`)
- `structured-6-panel-cap.webp` (`16.5 KB`) / `-400.webp` (`6.8 KB`)

### خطوات تحديث صور الديمو يدوياً (Arabic Steps)
1. **رفع الصور الجديدة:** افتح **Supabase Dashboard -> Storage -> `product-images`** (أو من لوحة التحكم `/admin`) وارفع ملفات `.webp` العشرة من مجلد `demo-assets/images/`.
2. **تحديث الروابط في قاعدة البيانات:** افتح ملف [supabase/demo_images_update.sql](file:///c:/Users/emara/ng-ecommerce/supabase/demo_images_update.sql)، استبدل `REPLACE_WITH_PROJECT_REF` بـ `impwuikkkzjagpqmnuhp` (أو Project Ref الخاص ببيئتك)، ثم شغّله في **SQL Editor**.
3. **حذف الصور القديمة يدوياً:** بعد التأكد أن المنتجات `id=1` (`iiiiiii`) و `id=38` (`iron basic shirt`) لم تعد تستخدم الصور القديمة (أو بعد تعطيلها)، احذف الملفين القديمين يدوياً من **Storage -> `product-images`**:
   - `c9453e4f-248f-46a5-836d-9b86e97df4c2.jpg` (`267.8 KB`)
   - `456f4510-2f1f-4bf7-a8ba-fecc233e2659.jpg` (`60.2 KB`)
