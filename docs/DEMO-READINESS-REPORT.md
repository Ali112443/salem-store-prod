# تقرير جاهزية العرض التجريبي (Demo-Readiness Status Report — READ-ONLY)

## ملخص تنفيذي في 10 سطور
1. **اللي شغال فعليًا (`VERIFIED`):** المتجر مبني بـ Angular 22 ومرفوع على `https://gym-ecommerce-zcsq.vercel.app` (branch `demo` commit `594b0c3`) بـ 10 منتجات رياضية نشطة بصور `.webp` و120 variant بمخزون متاح، وProduction build ناجح و`22/22` Vitest و`15/15` contract tests و`tsc --noEmit` ناجحين، وصفر أخطاء Console أو CSP على كل المسارات العامة في فحص headless Chrome المحلي.
2. **اللي شغال في الكود ولم يُختبر تفاعليًا الآن (`READ ONLY`):** تدفق الـ Checkout و`create_order` RPC، إلغاء الطلبات، لوحة الأدمن (`/admin`, `/admin/statistics`, `/admin/settings` بما فيها `Create Bundle` و`Product Discounts`)، والتقييمات (`product_reviews`).
3. **اللي مكسور أو فيه تناقض مهم (`VERIFIED`):** رابط الديمو الحي **قابل للأرشفة في محركات البحث** لأن `X-Robots-Tag: noindex` اختفى من `vercel.json` على `demo` و`public/robots.txt` فيه `Allow: /` (تناقض مع تقارير سابقة).
4. **مشكلة بيانات حقيقية في الديمو (`VERIFIED`):** إعدادات المتجر العامة (`spider_store_settings`) المقروءة لـ `anon` تحتوي على رقم WhatsApp يبدو حقيقيًا (`0106***501`) وإيميل يبدو شخصيًا (`e***@gmail.com`) وتفاصيل InstaPay وVodafone Cash، كما يوجد `9` حسابات `@gmail.com` و`50` حساب load-test في `auth.users`.
5. **نقص بيانات يؤثر على الديمو (`VERIFIED`):** عدد الكوبونات = `0`، عدد التقييمات = `0`، والتصنيفات النشطة = تصنيف واحد فقط (`T-Shirts`)؛ يعني ما ينفعش تعرض كوبونات أو تقييمات حقيقية حاليًا.
6. **تعارض خطير لتسليم عملاء جدد (`VERIFIED`):** ملف `supabase/setup_new_client.sql` لا يطابق الـ schema الحية (يستخدم أسماء جداول قديمة مثل `categories`, `coupons`, `settings`, `order_items`) ولا يصلح لتشغيل عميل جديد بحالته الحالية.
7. **مخالفات/فجوات قاعدة البيانات (`VERIFIED`):** الهجرة `20261203000400_consolidate_permissive_policies.sql` غير مطبقة (4 جداول بها سياسات permissive مكررة)، والـ bucket `product-images.demo` بدون حد حجم أو MIME types، و`Leaked Password Protection` معطلة في Supabase Auth.
8. **اللي غير معروف / غير متحقق منه (`NOT VERIFIED`):** إعدادات Supabase Auth Dashboard (`Confirm email`, Custom SMTP, CAPTCHA, Rate limits, Password rules)، وجود Backups/PITR، إعدادات auto-approve داخل واجهة Antigravity IDE، وخطط/تاريخ إيقاف مشروع Supabase المجاني.
9. **أدوات MCP (`VERIFIED` / `NOT VERIFIED`):** `supabase_mcp` مقفول على `impwuikkkzjagpqmnuhp` فقط وبوضع `read_only=true` (`axkhrf...` غير قابل للوصول)، لكن `vercel-plugin_vercel` لا يزال بصلاحيات كتابة كاملة على حساب Vercel.
10. **أكبر خطر واحد لو عرضت الموقع لشخص اليوم:** كشف بيانات شخصية/مالية محتملة للعامة (`0106***501`، `e***@gmail.com`، وتفاصيل `instapay_details` و`vodafone_cash_details` المفتوحة لـ `anon`) مع كون رابط الديمو الحي قابلًا للأرشفة على Google بدون `X-Robots-Tag: noindex`.

---

## SECTION 1: SNAPSHOT

- **تاريخ التقرير:** `2026-12-04` (`VERIFIED`)
- **الـ Branch الحالي:** `demo` (`VERIFIED` — `git rev-parse --abbrev-ref HEAD`)
- **آخر Commit:** `594b0c3c7dc216fade07b26da1e8f852a3d1ec71` (`594b0c3`, `2026-12-04 20:50:41 +0200`) — `fix: disable inlineCritical styles so CSP never blocks styles.css` (`VERIFIED`)
- **ملخص `git status --short`:** شجرة العمل نظيفة تمامًا (لا توجد تعديلات غير محفوظة قبل إنشاء هذا التقرير) (`VERIFIED`).

### مقارنة كل الـ Branches (المحلية والبعيدة) مع `main` وحالة `vercel.json` (`VERIFIED`)
الأمر المُشغّل: `git for-each-ref` + `git rev-list --left-right --count "main...$b"` + `git show "${b}:vercel.json"`

| Branch | آخر Commit | التاريخ | العلاقة مع `main` (behind / ahead) | `vercel.json` موجود؟ | `X-Robots-Tag: noindex` | `'unsafe-inline'` في `script-src` |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: |
| `main` | `1c6224c` | 2026-11-22 | 0 behind / 0 ahead | لا | لا | لا |
| `origin/main` | `923df42` | 2026-11-19 | 1 behind / 0 ahead | لا | لا | لا |
| `backend-phase` | `1c6224c` | 2026-11-22 | 0 behind / 0 ahead | لا | لا | لا |
| `release-candidate-1` | `e17a813` | 2026-12-01 | 0 behind / 8 ahead | نعم | لا | **نعم** |
| `origin/release-candidate-1` | `87a9cdb` | 2026-11-29 | 0 behind / 2 ahead | نعم | لا | **نعم** |
| `ui-redesign` | `ef64fee` | 2026-12-02 | 0 behind / 10 ahead | نعم | لا | **نعم** |
| `performance-tuning` | `f1679b2` | 2026-12-02 | 0 behind / 13 ahead | نعم | **نعم** | **نعم** |
| `security-hardening` | `f1679b2` | 2026-12-02 | 0 behind / 13 ahead | نعم | **نعم** | **نعم** |
| **`demo`** | **`594b0c3`** | **2026-12-04** | **0 behind / 15 ahead** | **نعم** | **لا** | **لا (`script-src 'self'`)** |
| **`origin/demo`** | **`594b0c3`** | **2026-12-04** | **0 behind / 15 ahead** | **نعم** | **لا** | **لا (`script-src 'self'`)** |

- **أي Branch يحتوي أحدث كود؟** `demo` (و`origin/demo`) عند commit `594b0c3` (`VERIFIED`).
- **أي Branch منشور حاليًا؟** `demo` (commit `594b0c3`) منشور على Production في مشروع Vercel `gym-ecommerce-zcsq` (`VERIFIED`).
- **تناقض صريح مع تقارير سابقة:** على `performance-tuning` و`security-hardening` (`f1679b2`) كان `vercel.json` يحتوي على `X-Robots-Tag: noindex` وكان فيه `script-src 'self' 'unsafe-inline'`. في commit `afde754` على `demo` تم تشديد `script-src` إلى `'self'` لكن تم فقدان هيدر `X-Robots-Tag: noindex` (`VERIFIED`).

---

## SECTION 2: WHAT THE PRODUCT DOES TODAY

المسارات المعرفة في `src/app/app.routes.ts:6-70` (`READ ONLY` + بعض المسارات `VERIFIED` بالمتصفح المحلي):

### 1. واجهة المتجر (Storefront)
- الصفحة الرئيسية `/` (`src/app/pages/home/home.ts`, `home.html`): Hero banner، شريط مزايا، بحث وفلترة بالتصنيف والسعر، شبكة المنتجات مع ألوان (`colors`) وشارات الخصم (`-X%`)، وزر `Quick add` (`VERIFIED` عرضًا في headless Chrome؛ `Quick add` نفسه `READ ONLY`).
- صفحة الكتالوج `/products` (`src/app/pages/products-grid/products-grid.ts`) مع `/home` كـ redirect إلى `/` (`VERIFIED` تحميلًا).
- صفحة تفاصيل المنتج `/product/:id` (`src/app/pages/product-detail/product-detail.ts`): اختيار المقاس واللون، فحص التوفر من `product_variant_availability`، إضافة للسلة والمفضلة (`VERIFIED` تحميلًا؛ التفاعل `READ ONLY`).
- تبديل الوضع الليلي/النهاري (`src/app/theme.service/theme.service.ts`)، الهيدر والفوتر (`src/app/layout/header/header.ts`, `src/app/pages/footer/footer.ts`), شريط Demo Banner عند تفعيل `DEMO_MODE` (`src/app/app.ts`) (`READ ONLY` / `VERIFIED` بصريًا على `/`).
- أي مسار غير معروف `**` يعيد التوجيه إلى `/` (`src/app/app.routes.ts:69`) (`VERIFIED`).

### 2. حساب العميل (Customer Account)
- تسجيل الدخول `/sign-in`، إنشاء حساب `/sign-up`، نسيت كلمة المرور `/forgot-password`، إعادة التعيين `/reset-password` (`src/app/auth/auth.ts`, `src/app/auth.service.ts`) (`VERIFIED` تحميل `/sign-in` و`/sign-up`؛ التسجيل/الاسترجاع `READ ONLY`).
- الملف الشخصي `/profile` محمي بـ `authGuard` (`src/app/pages/my-profile/my-profile.ts`, `src/app/auth.guard.ts`) — تعديل الاسم المعروض عبر `update_own_display_name` RPC (`READ ONLY`).
- المفضلة `/wishlist` (`src/app/pages/my-wishlist/my-wishlist.ts`, `src/app/store.service.ts`) — محفوظة محليًا في `localStorage` فقط (`READ ONLY`).

### 3. السلة والـ Checkout والطلبات (Cart / Checkout / Orders)
- السلة `/cart` (`src/app/pages/cart/cart.ts`, `src/app/store.service.ts`) — محفوظة محليًا في `localStorage` (`VERIFIED` تحميلًا؛ التعديل `READ ONLY`).
- إتمام الطلب `/checkout` محمي بـ `authGuard` (`src/app/checkout/checkout.ts`): اختيار منطقة التوصيل، طريقة الدفع (COD / InstaPay / Vodafone Cash حسب الإعدادات)، كود كوبون، إنشاء الطلب عبر `create_order` RPC مع `idempotency_key` (`READ ONLY`).
- طلبات العميل `/orders` محمي بـ `authGuard` (`src/app/orders/orders.ts`): عرض الطلبات برقم مرجعي `public_code`، وإلغاء الطلب في حالة `Processing` عبر `cancel_own_order` / `cancel_own_order_by_code` (`READ ONLY`).

### 4. التقييمات (Reviews)
- خدمة التقييمات (`src/app/review.service.ts`) ومربوطة بصفحة المنتج (`product-detail.ts`): قراءة التقييمات العامة وإضافة تقييم للمشترين الموثقين فقط (`has_delivered_purchase`) وحذف التقييم لصاحبه أو الأدمن (`READ ONLY` — عدد التقييمات الحية `0`).

### 5. إدارة المنتجات والـ Variants (Admin Products)
- `/admin` محمي بـ `adminGuard` (`src/app/admin/admin-products/admin-products.ts`, `src/app/product.service.ts`): إضافة/تعديل/إيقاف المنتجات، رفع الصور إلى Storage، وإدارة مخزون `product_variants` لكل مقاس ولون (`READ ONLY`).

### 6. إعدادات الأدمن، مناطق الشحن، الكوبونات، الـ Bundles والخصومات (Admin Settings)
- `/admin/settings` محمي بـ `adminGuard` (`src/app/admin/admin-settings/admin-settings.ts`, `src/app/store-config.service.ts`):
  - إعدادات المتجر (الاسم، العملة، الشحن، وسائل الدفع، بيانات التواصل/التحويل) (`READ ONLY`).
  - مناطق التوصيل `spider_store_shipping_areas` (`READ ONLY`).
  - الكوبونات `spider_store_coupons` (`READ ONLY`).
  - **جديد:** قسم `Create Bundle` (ينشئ منتجًا في `products` بتصنيف `Bundles` وشارة `Bundle` ويضبط مخزون `product_variants`) (`READ ONLY` — مبني ومترجم بلا أخطاء، لم يُختبر تفاعليًا على الديمو).
  - **جديد:** قسم `Product Discounts` (يحدّث `price`, `old_price`, `badge` مباشرة على `products`) (`READ ONLY`).

### 7. طلبات الأدمن والإحصائيات (Admin Orders & Statistics)
- `/admin/statistics` محمي بـ `adminGuard` (`src/app/admin/admin-statistics/admin-statistics.ts`): لوحة إحصائيات المبيعات والطلبات عبر `spider_admin_statistics` و`spider_admin_dashboard` RPCs، وتحديث حالة الطلبات (`READ ONLY` — دوال المساعدة `statistics-helpers.spec.ts` `VERIFIED`).

### 8. تنبيهات نقص المخزون (Stock Alerts) — **مبني جزئيًا**
- الجداول والـ Trigger (`stock_alerts`, `stock_alert_settings`, `product_variants_stock_alert_trigger`) موجودة في قاعدة البيانات (`VERIFIED`، وعدد السجلات `2`).
- كود Edge Function موجود في `supabase/functions/notify-stock-alert/index.ts` و`notifiers.ts` (`READ ONLY`؛ اختبار الوحدة `stock-alerts-notifier.spec.ts` `VERIFIED`).
- **غير منشور (`VERIFIED` / `NOT VERIFIED`):** لا توجد Edge Function منشورة أو webhook مفعل للإرسال الفعلي (Telegram/WhatsApp) على staging.

---

## SECTION 3: ENVIRONMENTS (what is live where)

### Supabase Staging (`impwuikkkzjagpqmnuhp`)
- **اتصال التطبيق (`VERIFIED`):**
  - `public/config/store.config.json:2` يشير إلى `https://impwuikkkzjagpqmnuhp.supabase.co`.
  - متغير البيئة `SUPABASE_URL` في Vercel لمشروع `gym-ecommerce-zcsq` يشير إلى `https://impwuikkkzjagpqmnuhp.supabase.co`.
- **المشروع القديم (`axkhrf...`) (`VERIFIED`):**
  - وفق `docs/MCP-LOCKDOWN-REPORT.md:29` واختبار أدوات `supabase_mcp` المتاحة حاليًا، لا توجد أداة `list_projects`، والاتصال مقيد بمشروع `impwuikkkzjagpqmnuhp` فقط بوضع `read_only=true`، لذا المشروع القديم غير قابل للوصول من MCP.

### Vercel (قراءة فقط عبر `list_projects`, `get_project`, `list_deployments`, `filter_project_envs`)
توجد 20+ مشاريع على حساب الفريق (`team_oFOZ0aeHu5jWSn2qfdphLFVu`)، منها 12 مشروعًا باسم `gym-ecommerce*` (معظمها تجارب سابقة قديمة) بجانب مشاريع أخرى (`clinic-booking*`, `ziad-workout*`). أبرز مشروعي المتجر (`VERIFIED`):

| المشروع | Project ID | الـ Production Branch الفعلي | آخر Deployment | Commit / Branch | الحالة | الدومينات المرفقة | متغيرات البيئة (الأسماء فقط) |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| **`gym-ecommerce-zcsq`** (الديمو الحي) | `prj_c3jqEfx4omCFCX5SYm8StMwaqsvF` | `demo` (منشور يدويًا كـ production من `demo`) | `dpl_FQewZi9X8whUgk8GkTTdB2hmM7VC` (`https://gym-ecommerce-zcsq-9ac70t28r-loloos.vercel.app`) | `594b0c3` / `demo` (يطابق `origin/demo`) | `READY` (`production`) | `gym-ecommerce-zcsq.vercel.app`, `gym-ecommerce-zcsq-loloos.vercel.app`, `gym-ecommerce-zcsq-git-demo-loloos.vercel.app` (لا يوجد Custom Domain) | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DEMO_MODE` |
| `gym-ecommerce` (قديم) | `prj_6MupKQsY9vsYwTwmryFtjKayNGFk` | `main` (SSO Protection مفعلة) | `dpl_G8pikqTVhgTnq7Fos4Mfb13prBHE` | `ERROR` (فاشل لعدم وجود env vars) | `ERROR` (`preview`) | `gym-ecommerce-woad.vercel.app`, `gym-ecommerce-loloos.vercel.app`, `gym-ecommerce-git-main-loloos.vercel.app` | لا يوجد (`0` متغيرات) |

- **هل الديمو منشور من Branch متأخر عن أحدث كود؟** **لا** — الديمو الحي (`dpl_FQewZi9X8whUgk8GkTTdB2hmM7VC`) يطابق أحدث commit `594b0c3` على `demo` (`VERIFIED`).
- **هل رابط الديمو الحي قابل للأرشفة (Indexable)؟** **نعم (`VERIFIED`)**:
  - `curl.exe -sI https://gym-ecommerce-zcsq.vercel.app` لا يرجع هيدر `X-Robots-Tag` إطلاقًا.
  - `curl.exe -s https://gym-ecommerce-zcsq.vercel.app/robots.txt` يرجع `User-agent: *` ثم `Allow: /` (ويحجب فقط `/admin`, `/checkout`, `/orders`, `/profile`).

---

## SECTION 4: DATABASE STATE vs MIGRATIONS (staging, read-only SQL)

### جدول سجل الهجرات في Supabase (`list_migrations`) (`VERIFIED`)
السجل الرسمي `supabase_migrations.schema_migrations` يحتوي فقط على 3 صفوف (لأن الهجرات الأقدم طُبّقت يدويًا قبل تتبعها):
1. `20261203144402` (`public_order_reference_code`)
2. `20261203144557` (`rls_variants_and_profiles_hardening`)
3. `20261203144559` (`indexes_triggers_audit_and_rpc_hardening`)

### فحص ملفات `supabase/migrations/` ملفًا بملف ضد الـ Catalog الحي (`VERIFIED`)

| # | ملف الهجرة | مطبق على staging؟ | الدليل من Catalog Queries |
| :-: | :--- | :---: | :--- |
| 1 | `20261122000100_initial_schema.sql` | **نعم (`VERIFIED`)** | الجداول الأساسية `products`, `profiles`, `orders`, `spider_store_settings`, `spider_store_shipping_areas`, `spider_store_coupons`, `product_variants`, `product_reviews` موجودة. |
| 2 | `20261122000200_security_and_business_logic.sql` | **نعم (`VERIFIED`)** | الدوال `is_admin`, `handle_new_user`, `create_order`, `enforce_order_transitions`, `cancel_own_order`, `sync_product_variants`, `has_delivered_purchase`, `refresh_product_review_stats` موجودة. |
| 3 | `20261122000300_storage.sql` | **نعم (`VERIFIED`)** | الـ bucket `product-images` (`5242880 B`, `jpeg/png/webp/avif`) و4 سياسات `spider_product_images_*` موجودة في `storage.buckets` / `pg_policies`. |
| 4 | `20261129000100_phase1_money_and_order_hardening.sql` | **نعم (`VERIFIED`)** | جدول `coupon_redemptions`، عمود `orders.idempotency_key`، فهرس `orders_user_idempotency_key_uidx`، وفحص `idempotency_key` داخل `create_order` موجودة. |
| 5 | `20261129000200_phase1_unpaid_order_expiry.sql` | **نعم (`VERIFIED`)** | دالة `expire_unpaid_orders` وفهرس `orders_unpaid_pending_idx` ومهمة cron `spider-expire-unpaid-orders` موجودة. |
| 6 | `20261129000300_phase2_api_surface_hardening.sql` | **نعم (`VERIFIED`)** | صلاحيات الأعمدة (column-level grants) مفعلة: `anon` له `0` أعمدة على `orders`, `profiles`, `product_variants`, `spider_store_coupons`، و`14/15` على `products`، و`18/22` على `spider_store_settings`. |
| 7 | `20261201000100_atomic_stock_out_of_stock_code.sql` | **نعم (`VERIFIED`)** | `pg_get_functiondef` يؤكد وجود `'OUT_OF_STOCK'` داخل `public.create_order`. |
| 8 | `20261201000200_orders_integrity_indexes.sql` | **نعم (`VERIFIED`)** | الفهارس `orders_coupon_code_idx` و`orders_status_created_at_idx` موجودة. |
| 9 | `20261201000300_load_test_proposed_indexes.sql` | **نعم (`VERIFIED`)** | الفهارس `products_active_category_idx`, `products_active_created_at_idx`, `products_active_price_idx`, `orders_user_created_at_idx` موجودة. |
| 10 | `20261201000400_admin_statistics_rpc.sql` | **نعم (`VERIFIED`)** | الدوال `spider_admin_statistics` و`_spider_admin_statistics_period` و`spider_admin_dashboard` موجودة. |
| 11 | `20261201000500_low_stock_alerts.sql` | **نعم (`VERIFIED`)** | جداول `stock_alerts`, `stock_alert_settings` ودالة `enqueue_stock_alert_on_variant_update` والـ trigger `product_variants_stock_alert_trigger@product_variants` موجودة. |
| 12 | `20261203000100_public_order_reference_code.sql` | **نعم (`VERIFIED`)** | مسجلة في `schema_migrations` (`20261203144402`)؛ عمود `orders.public_code`، فهرس `orders_public_code_key`، الـ trigger `orders_set_public_code@orders`، ودالة `cancel_own_order_by_code` موجودة. |
| 13 | `20261203000200_rls_variants_and_profiles_hardening.sql` | **نعم (`VERIFIED`)** | مسجلة في `schema_migrations` (`20261203144557`)؛ الـ view `product_variant_availability` (مفتوح لـ `anon`)، و`product_variants` محجوب عن `anon`، ودالة `update_own_display_name` موجودة. |
| 14 | `20261203000300_indexes_triggers_audit_and_rpc_hardening.sql` | **نعم (`VERIFIED`)** | مسجلة في `schema_migrations` (`20261203144559`)؛ جدول `admin_audit_log`، دالة `log_admin_audit`، وكل triggers `audit_*` و`products_prevent_id_update`, `products_prevent_ordered_delete`, `variants_prevent_ordered_delete` موجودة. |
| 15 | **`20261203000400_consolidate_permissive_policies.sql`** | **لا — غير مطبقة (`VERIFIED`)** | **مؤكد أنها غير مطبقة:** الجداول الأربعة (`products`, `product_variants`, `spider_store_settings`, `spider_store_shipping_areas`) لا تزال تحتوي على سياسات `FOR ALL` القديمة (`spider_admin_writes_products`, `variants_admin_manage`, `settings_admin_manage`, `shipping_areas_admin_manage`) بدل السياسات المفصولة (`products_select`, `variants_admin_select`, إلخ). |

### الانحراف (Drift) بين الـ Schema الحية و`supabase/setup_new_client.sql` (`VERIFIED`)
فحص `supabase/setup_new_client.sql` أظهر انحرافًا حادًا:
- ينشئ جداول بأسماء مختلفة عن الـ schema الحية والتطبيق: `public.categories` (الحي: view `spider_product_categories`)، `public.coupons` (الحي: `spider_store_coupons`)، `public.settings` (الحي: `spider_store_settings`)، `public.order_items` (الحي: `orders.lines` jsonb بدون جدول `order_items`).
- يفتقد جداول حية أساسية: `product_variants`، `spider_store_shipping_areas`، `stock_alerts`، `stock_alert_settings`، والـ view `product_variant_availability`.
- يفتقد دوال وأعمدة حية: `orders.public_code`، `cancel_own_order_by_code`، `spider_admin_statistics`، `expire_unpaid_orders`، `update_own_display_name`.
- يحتوي تعريفين متضاربين لـ `create_order` في نفس الملف (السطر `387` والسطر `927`).

### جدول بجدول: RLS والسياسات وصلاحيات `anon` / `authenticated` (`VERIFIED`)

| الجدول / الـ View | RLS | السياسات الحية (`pg_policies`) | أعمدة `anon` (SELECT) | أعمدة `authenticated` (S / I / U) | إجمالي الأعمدة |
| :--- | :---: | :--- | :---: | :---: | :---: |
| `admin_audit_log` | مفعل | `admin_audit_log_admin_read` (SELECT, auth) | 0 | 8 / 0 / 0 | 8 |
| `coupon_redemptions` | مفعل | `coupon_redemptions_read_own_or_admin` (SELECT, auth) | 0 | 5 / 0 / 0 | 5 |
| `orders` | مفعل | `spider_read_own_orders` (SELECT, auth), `spider_admin_updates_orders` (UPDATE, auth) | 0 | 19 / 0 / 2 | 19 |
| `product_reviews` | مفعل | `reviews_public_read` (SELECT, anon+auth), `reviews_verified_buyer_insert` (INSERT, auth), `reviews_owner_or_admin_delete` (DELETE, auth) | 7 | 7 / 3 / 0 (+DELETE) | 8 |
| `product_variants` | مفعل | `variants_admin_manage` (ALL, auth), `variants_public_read` (SELECT, auth) | 0 | 10 / 10 / 10 (+DELETE) | 10 |
| `products` | مفعل | `spider_public_reads_products` (SELECT, anon+auth), `spider_admin_writes_products` (ALL, auth) | 14 | 14 / 10 / 10 (+DELETE) | 15 |
| `profiles` | مفعل | `spider_read_own_profile` (SELECT, auth) | 0 | 5 / 0 / 0 | 5 |
| `spider_store_coupons` | مفعل | `coupons_admin_manage` (ALL, auth) | 0 | 9 / 9 / 9 (+DELETE) | 9 |
| `spider_store_settings` | مفعل | `settings_public_read` (SELECT, anon+auth), `settings_admin_manage` (ALL, auth) | 18 | 22 / 22 / 22 (+DELETE) | 22 |
| `spider_store_shipping_areas` | مفعل | `shipping_areas_public_read` (SELECT, anon+auth), `shipping_areas_admin_manage` (ALL, auth) | 4 | 5 / 5 / 5 (+DELETE) | 5 |
| `stock_alert_settings` | مفعل | `stock_alert_settings_admin_manage` (ALL, auth) | 0 | 3 / 3 / 3 | 3 |
| `stock_alerts` | مفعل | `stock_alerts_admin_read` (SELECT, auth) | 0 | 11 / 0 / 0 | 11 |
| `product_variant_availability` (view) | N/A | view آمن للتوفر بدون كشف كمية المخزون | 6 | 6 / 0 / 0 | 6 |
| `spider_product_categories` (view) | N/A | view لقائمة التصنيفات النشطة | 1 | 1 / 0 / 0 | 1 |

- **مهام `pg_cron` (`VERIFIED`):** مهمة واحدة نشطة: `spider-expire-unpaid-orders` بالجدول `*/15 * * * *` (`active: true`).
- **Edge Functions المنشورة:** `NOT VERIFIED` عبر MCP (ميزة `functions` معطلة عمدًا في MCP lockdown؛ المتوقع `0` منشورة — يجب التأكد يدويًا من Supabase Dashboard → Edge Functions).

---

## SECTION 5: DEMO DATA STATE (أعداد فقط، بدون بيانات شخصية) (`VERIFIED`)

- **المنتجات:** الإجمالي `22` (`10` نشطة، `12` غير نشطة من منتجات اختبار قديمة).
  - منتجات نشطة بدون صورة: `0`.
  - منتجات نشطة بدون وصف: `0` (أطوال الأوصاف بين `127` و`171` حرفًا).
  - منتجات نشطة بسعر `<= 0`: `0` (الأسعار بين `550` و`950` EGP، و4 منتجات عليها `old_price` وشارة `Sale`).
  - التصنيفات النشطة: `["T-Shirts"]` (تصنيف واحد فقط).
  - الـ Variants بمخزون `> 0`: `120` (و`0` out-of-stock بين الـ variants النشطة).
- **إعدادات المتجر (`spider_store_settings`):**
  - `store_name`: `spider store` | `currency_code`: `EGP`
  - الشحن: `shipping_fee = 50` | `free_shipping_threshold = 2000`
  - وسائل الدفع المفعلة: `["cash_on_delivery", "instapay"]`
  - تفاصيل `instapay_details`: **موجودة (`true`)** | تفاصيل `vodafone_cash_details`: **موجودة (`true`)**
  - `whatsapp_number`: **موجود (`true`)** — `0106***501` (طول `11` رقمًا — **يبدو رقمًا مصريًا حقيقيًا وليس رقم اختبار وهمي، وبدون كود الدولة `20`**).
  - `contact_email`: **موجود (`true`)** — `e***@gmail.com` (يبدو بريدًا شخصيًا حقيقيًا) | `contact_phone`: **موجود (`true`)**.
- **مناطق التوصيل (`spider_store_shipping_areas`):** `4` إجمالي، `4` نشطة.
- **الكوبونات (`spider_store_coupons`):** `0` إجمالي، `0` نشطة.
- **المستخدمون (`auth.users` / `profiles`):**
  - الإجمالي: `60` مستخدمًا (`1` admin: `e***@gmail.com`، و`59` customer).
  - التفصيل: `50` حساب load-test (`l***@example.test`)، `1` حساب اختبار (`z***@example.com`)، و**`9` حسابات `@gmail.com`** (`a***@gmail.com` ×5 أحدها غير مؤكد، `e***@gmail.com` admin، `z***@gmail.com`، `f***@gmail.com`، `h***@gmail.com`).
- **الطلبات (`orders`):** الإجمالي `14` (`Processing: 6`, `Cancelled: 4`, `Delivered: 3`, `Shipped: 1`).
- **التقييمات وسجل التدقيق:** `0` تقييمات في `product_reviews`، `2` سجل في `stock_alerts`، و`1030` سجل في `admin_audit_log`.
- **بيانات قد تبدو سيئة في الديمو (`VERIFIED`):**
  - وجود `0` كوبونات (لن يعمل عرض الكوبون في Checkout).
  - وجود `0` تقييمات (كل المنتجات بلا تقييمات).
  - تصنيف واحد فقط (`T-Shirts`) — قسم التصنيفات مخفي تلقائيًا لأنه يظهر فقط عند وجود أكثر من تصنيف.
  - وجود `12` منتجًا قديمًا معطلًا و`50` حساب `example.test` و`14` طلب اختبار سابق داخل لوحة الأدمن (`AdminProducts` / `AdminStatistics`).

---

## SECTION 6: VERIFICATION RESULTS (مُشغّلة الآن)

### 1. أوامر البناء والاختبار (`VERIFIED`)
- **`node ./node_modules/@angular/cli/bin/ng.js build --configuration production`** (exit code `0`, `9.921s`):
  - Initial chunks: `chunk-DxV-EmW_.js` (`491.10 kB` raw / `122.03 kB` transfer) + `main-6NVMMVJV.js` (`79.89 kB` / `17.93 kB`) + `styles-5AMT2X7C.css` (`14.00 kB` / `2.96 kB`) = **`584.99 kB` raw / `142.92 kB` transfer**.
  - Lazy chunks: `admin-statistics` (`52.73 kB`), `admin-products` (`50.41 kB`), `admin-settings` (`41.31 kB`), `orders` (`27.87 kB`), `checkout` (`27.63 kB`), `product-detail` (`27.14 kB`), `cart` (`18.73 kB`), `auth` (`10.63 kB`), `my-wishlist` (`7.19 kB`), `my-profile` (`6.48 kB`).
- **`node ./node_modules/vitest/vitest.mjs run`** (exit code `0`, `1.32s`): `3 passed (3)` test files, **`22 passed (22)`** tests (`statistics-helpers.spec.ts`, `stock-alerts-notifier.spec.ts`, `integration-contracts.spec.ts`).
- **`node --test tests/*.test.mjs`** (exit code `0`, `144.3 ms`): **`15 pass, 0 fail`** (`integration-contracts.test.mjs`, `order-rules.test.mjs`).
- **`node ./node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit`** (exit code `0`): `0` أخطاء.
- **Lint:** غير مهيأ (`package.json` لا يحتوي على script باسم `lint`) (`VERIFIED`).

### 2. فحص Headless Chrome على Local Production Build مع هيدرز `vercel.json` (`VERIFIED`)
*(مقاس محليًا بدون throttling مع تعطيل الكاش على `dist/ng-ecommerce/browser` مع CSP الحقيقي من `vercel.json`)*

| المسار | المسار النهائي | Console Errors | CSP Violations | Failed Requests | JS / CSS / Image / Font (Bytes) | FCP | LCP (Tag) | TBT | CLS |
| :--- | :--- | :-: | :-: | :-: | :--- | :---: | :---: | :---: | :---: |
| `/` | `/` | 0 | 0 | 0 | `610.7 KB` / `16.0 KB` / `123.5 KB` / `48.3 KB` | `548 ms` | `616 ms` (`H1`) | `0 ms` | `0.0006` |
| `/products` | `/products` | 0 | 0 | 0 | `611.0 KB` / `15.7 KB` / `123.5 KB` / `48.3 KB` | `140 ms` | `928 ms` (`IMG`) | `0 ms` | `0.0868` |
| `/product/58` | `/product/58` | 0 | 0 | 0 | `650.9 KB` / `15.6 KB` / `29.3 KB` / `48.3 KB` | `172 ms` | `824 ms` (`IMG`) | `0 ms` | `0.0868` |
| `/cart` | `/cart` | 0 | 0 | 0 | `592.2 KB` / `15.6 KB` / `0 B` / `48.3 KB` | `128 ms` | `156 ms` (`P`) | `0 ms` | `0.0881` |
| `/sign-in` | `/sign-in` | 0 | 0 | 0 | `634.4 KB` / `15.6 KB` / `0 B` / `48.3 KB` | `260 ms` | `312 ms` (`P`) | `0 ms` | `0.0868` |
| `/sign-up` | `/sign-up` | 0 | 0 | 0 | `634.4 KB` / `15.6 KB` / `0 B` / `48.3 KB` | `188 ms` | `224 ms` (`P`) | `0 ms` | `0.0868` |
| `/unknown-route-404-test` | `/` | 0 | 0 | 0 | `610.7 KB` / `15.6 KB` / `123.5 KB` / `48.3 KB` | `180 ms` | `228 ms` (`H1`) | `0 ms` | `0.0006` |

### 3. أسباب الأداء بالأدلة (`VERIFIED`)
- **سلسلة الطلبات عند البدء (Request Waterfall على `/`):**
  1. `53–70 ms`: `/config/store.config.json` (`937 B`) + `styles-5AMT2X7C.css` (`14.8 KB`) + `main-6NVMMVJV.js` (`80.7 KB`)
  2. `541–1423 ms`: `spider_store_settings`, `spider_store_shipping_areas`, `spider_product_categories`, `products` (تعمل بالتوازي بعد boot التطبيق)
  3. `1424–1773 ms`: `product_variant_availability` (متسلسلة بعد انتهاء `products` — تضيف ~350 ms قبل بدء تحميل الصور)
  4. `1780–2224 ms`: أول 4 صور منتجات `.webp` من Supabase Storage.
- **أكبر 5 صور محمّلة على الصفحة الرئيسية (`/`):**
  1. `thermoflex-long-sleeve-training-tee.webp?v=2` — `33,457 B`
  2. `street-gym-drop-shoulder-tee.webp?v=2` — `31,726 B`
  3. `sculpt-muscle-fit-performance-polo.webp?v=2` — `29,340 B`
  4. `core-heavyweight-cotton-gym-tee.webp?v=2` — `29,010 B`
  5. Inline SVG noise background (`data:image/svg+xml...`) — `0 B` شبكة (باقي الـ 6 صور مؤجلة بـ `loading="lazy"`).
- **أولوية الصور وأبعادها (`VERIFIED` في `home.html:252-260` و`product-detail.html:36-45`):**
  - لا توجد صورة في الـ Hero حاليًا (نص فقط؛ الـ LCP على `/` هو `H1`).
  - صور الكتالوج في `home.html` تستخدم `width="800" height="1000" decoding="async"` مع `fetchpriority="high"` لأول صورتين و`loading="lazy"` لما بعد أول 4 صور.
  - صورة صفحة المنتج في `product-detail.html` تستخدم `width="640" height="800" fetchpriority="high" decoding="async"`.
- **سبب الـ `CLS ~0.087` على `/products`, `/cart`, `/sign-in`, `/sign-up`, `/product/58`:** تحميل بيانات الهيدر/الإعدادات والـ fonts بعد الـ initial paint يسبب إزاحة طفيفة في العناصر.

### 4. حالة الـ SEO (`VERIFIED`)
- `<title>` في كل المسارات: ثابت (`spider store`) — لا يتغير حسب الصفحة أو المنتج.
- `<meta name="description">`: ثابت في كل المسارات (`Online storefront — browse our collection and order directly.`).
- `<link rel="canonical">`: **غير موجود (`null`)** على كل المسارات.
- `public/sitemap.xml`: **غير موجود (`False`)**.
- `public/robots.txt`: موجود ويسمح بالفهرسة (`Allow: /`)، و`X-Robots-Tag: noindex` **غير موجود** على `demo` والرابط الحي (موجود فقط على `performance-tuning` و`security-hardening`).
- المسارات غير الموجودة ترجع `200 OK` وتعيد التوجيه إلى `/` بدل `404` حقيقي (سلوك SPA بدون SSR).

### 5. الاختبارات الموجودة التي لم تُشغّل الآن ولماذا
- `tests/security/run-security-tests.mjs`: لم يُشغّل لأنه يكتب ويعدّل على `spider_store_settings` في قاعدة البيانات الحية (مخالف لقاعدة READ-ONLY، كما أنه يفتقر لحارس `STAGING_PROJECT_REF` وفق `docs/MCP-LOCKDOWN-REPORT.md:35`).
- `load-tests/*`: لم تُشغّل لأنها تستخدم `SUPABASE_SERVICE_ROLE_KEY` وتنشئ بيانات/طلبات حقيقية.

---

## SECTION 7: SECURITY POSTURE

| العنصر | التصنيف | الدليل |
| :--- | :---: | :--- |
| **حالة MCP Lockdown (Supabase)** | `VERIFIED` | `docs/MCP-LOCKDOWN-REPORT.md:64` + اختبار `supabase_mcp`: مقيد بمشروع `impwuikkkzjagpqmnuhp` فقط، `read_only=true`، والميزات `database,docs,debugging` فقط. المشروع `axkhrf...` غير قابل للوصول. |
| **صلاحيات MCPs الأخرى وAuto-Approve** | `VERIFIED` / `NOT VERIFIED` | `vercel-plugin_vercel` لديه أدوات كتابة كاملة على حساب Vercel (`create_deployment`, `update_project`, إلخ). ملفات `mcp_config.json` لا تحتوي قواعد auto-approve، لكن إعدادات Antigravity IDE (`config.json`) `NOT VERIFIED` (تحقق يدويًا في Antigravity Settings → Permissions). |
| **فحص الأسرار في الـ Repo** | `VERIFIED` | `git grep` على `sb_secret_|service_role|SUPABASE_ACCESS_TOKEN|eyJhbGciOi...` أرجع `0` أسرار حقيقية (كل التطابقات فحوصات دفاعية في `runtime-config.ts`, `generate-store-config.mjs` واختبارات وهمية وتوثيق). `.env.staging` و`store.config.json` داخل `.gitignore`. |
| **RLS وGrants الحية** | `VERIFIED` | RLS مفعل على كل الجداول الـ 12 في `public`. `anon` لا يرى `orders`, `profiles`, `product_variants`, `spider_store_coupons`, `admin_audit_log`, `stock_alerts`. لكن `20261203000400` غير مطبقة (4 جداول بها سياسات permissive مكررة). |
| **إنشاء الطلبات عبر RPC فقط** | `VERIFIED` | `anon` و`authenticated` لديهم `0` صلاحيات `INSERT` على `orders`؛ الإنشاء يتم فقط عبر `SECURITY DEFINER` RPC `public.create_order`. |
| **فرض الأسعار والمخزون على السيرفر** | `READ ONLY` | `checkout.ts` يرسل فقط `product_id`, `size`, `color`, `qty` (مختبر بـ `tests/integration-contracts.test.mjs`)؛ `create_order` يحسب الأسعار ويخصم المخزون ذريًا (`OUT_OF_STOCK`). لم يُختبر حيًا اليوم التزامًا بـ READ-ONLY. |
| **تخمين الكوبونات (Enumeration / Brute-force)** | `READ ONLY` / `NOT VERIFIED` | جدول `spider_store_coupons` محجوب عن `anon` وغير الأدمن، لكن فحص الكوبون يتم داخل `create_order` ولا يوجد Rate Limit مخصص على مستوى التطبيق لتخمين الأكواد (تحقق من Supabase Rate Limits يدويًا). |
| **Rate Limits & Auth Dashboard** | `NOT VERIFIED` | `Confirm email`, Custom SMTP, CAPTCHA, Rate limits, Password rules لا تُقرأ بـ SQL — يجب فحصها يدويًا في Supabase Dashboard → Authentication. (ملاحظة: `get_advisors` أثبت أن **Leaked Password Protection معطلة** `VERIFIED`). |
| **قيود رفع الملفات (Storage)** | `VERIFIED` | `product-images` مقيد بـ `5 MB` و`jpeg/png/webp/avif` مع سياسات كتابة للأدمن فقط. لكن **`product-images.demo` بدون `file_size_limit` (`null`) وبدون `allowed_mime_types` (`null`)**. |
| **CSP والهيدرز على الموقع الحي** | `VERIFIED` | `curl.exe -sI https://gym-ecommerce-zcsq.vercel.app`: `CSP` بـ `script-src 'self'`، `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`. **ينقصه `X-Robots-Tag: noindex`**. |
| **أمان دالة `notify-stock-alert`** | `READ ONLY` | `supabase/functions/notify-stock-alert/index.ts:31-38`: تشترط `WEBHOOK_SECRET` بطول `>= 32` مع مقارنة `constantTimeEqual` وتنقية التوكنات من رسائل الخطأ؛ لكنها غير منشورة حاليًا. |

### عناصر خطرة للعرض أو التسليم لعميل اليوم
1. **كشف بيانات شخصية/مالية في `spider_store_settings` للعامة (`anon`)**: `0106***501`, `e***@gmail.com`, `instapay_details`, `vodafone_cash_details`.
2. **فهرسة الديمو في محركات البحث**: غياب `X-Robots-Tag: noindex` ووجود `Allow: /` في `robots.txt`.
3. **تعطيل `Leaked Password Protection`** في Supabase Auth (`get_advisors` WARN).
4. **ملف `supabase/setup_new_client.sql` معطوب/متقادم**: لا يصلح لتنصيب متجر لعميل جديد.
5. **غياب حارس `STAGING_PROJECT_REF` في `tests/security/helpers.mjs`**: خطر تشغيل اختبار أمني على قاعدة عميل بالخطأ.
6. **غياب قيود الحجم والنوع على bucket `product-images.demo`**.

---

## SECTION 8: DEMO SAFETY CHECKLIST

| البند | الإجابة | الدليل |
| :--- | :---: | :--- |
| رقم WhatsApp في الإعدادات رقم اختبار آمن؟ | **no** (`VERIFIED`) | `0106***501` (11 رقمًا — يبدو رقم موبايل مصري حقيقي وليس رقمًا وهميًا مثل `201000000000`). |
| لا توجد بيانات عملاء حقيقية؟ | **no** (`VERIFIED`) | يوجد `9` حسابات `@gmail.com` في `auth.users` و`14` طلبًا وإيميل/رقم حقيقيان في `spider_store_settings`. |
| حسابات اختبار موجودة؟ | **yes** (`VERIFIED`) | `1` admin (`e***@gmail.com`) + `50` customer (`l***@example.test`) + `1` customer (`z***@example.com`) + `8` عملاء `@gmail.com`. |
| `Confirm email` مقفول للديمو؟ | **unknown** (`NOT VERIFIED`) | غير قابل للقراءة عبر SQL (ملاحظة: يوجد حساب واحد `a***@gmail.com` غير مؤكد `email_confirmed: false`). تحقق يدويًا في Supabase Dashboard → Auth → Providers → Email. |
| الديمو عليه `noindex`؟ | **no** (`VERIFIED`) | `curl.exe -sI https://gym-ecommerce-zcsq.vercel.app` لا يحتوي `X-Robots-Tag` و`/robots.txt` فيه `Allow: /`. |
| الموقع المنشور يطابق أحدث كود مختبَر؟ | **yes** (`VERIFIED`) | `dpl_FQewZi9X8whUgk8GkTTdB2hmM7VC` مبني من `594b0c3` على `demo`. |
| مشروع Staging لن يتوقف (pause) قريبًا؟ | **unknown** (`NOT VERIFIED`) | خطة المشروع (Free vs Pro) غير مقروءة من SQL؛ مشاريع Supabase Free تتوقف بعد 7 أيام بدون نشاط. تحقق يدويًا في Supabase Dashboard → Organization → Billing. |
| بيانات دخول الأدمن غير محفوظة في Git؟ | **yes** (`VERIFIED`) | `git grep` لم يجد أي كلمات مرور أو مفاتيح سرية في الملفات المتتبعة. |
| رابط الديمو غير محمي بكلمة مرور من Vercel؟ | **yes** (`VERIFIED`) | `get_project` لـ `gym-ecommerce-zcsq`: `passwordProtection.enabled: false`, `ssoProtection.enabled: false`, `trustedIps.enabled: false`. |

---

## SECTION 9: HONEST LIMITATIONS (ما لا يفعله المتجر اليوم)

| المجال | الواقع الحالي (ما ستقوله للعميل بصراحة لو سأل) |
| :--- | :--- |
| **المدفوعات الإلكترونية** | لا يوجد ربط ببوابة دفع (Paymob / Stripe / Fawry). الدفع حاليًا: الدفع عند الاستلام (COD) أو تحويل يدوي (InstaPay / Vodafone Cash) يؤكده الأدمن يدويًا. |
| **الإيميلات التلقائية** | لا توجد إيميلات تأكيد طلب أو تحديث حالة شحن؛ فقط إيميلات Auth الأساسية من Supabase (وبدون Custom SMTP متحقق منه). |
| **SEO وSSR** | التطبيق Angular SPA فقط بدون SSR/Prerendering، وبعنوان ووصف ثابتين لكل الصفحات، بدون `sitemap.xml` أو `canonical` أو OpenGraph per product. |
| **اللغة العربية وRTL** | واجهة المتجر ولوحة الأدمن بالإنجليزية LTR فقط؛ لا يوجد تبديل لغة عربي/إنجليزي أو دعم RTL حاليًا. |
| **مزامنة السلة والمفضلة** | السلة والمفضلة محفوظتان في `localStorage` على المتصفح فقط — لا تنتقلان بين الموبايل واللاب توب. |
| **شركات الشحن** | لا يوجد ربط API مع Bosta / Aramex أو تتبع شحنات تلقائي؛ رسوم الشحن تحسب بجدول مناطق ثابت يديره الأدمن. |
| **المرتجعات والفواتير** | العميل يمكنه إلغاء الطلب في حالة `Processing` فقط؛ لا يوجد نظام مرتجعات (RMA) ولا توليد فواتير PDF. |
| **النسخ الاحتياطي (Backups)** | غير متحقق منه (`NOT VERIFIED`) — يعتمد على خطة Supabase (الخطة المجانية بلا نسخ احتياطية تلقائية أو PITR). |
| **المراقبة وتتبع الأخطاء (Monitoring)** | لا يوجد Sentry أو Vercel Log Drains مفعلة؛ الأخطاء تسجل في Console المتصفح فقط (`global-error-handler.ts`). |
| **اختبارات الضغط والتزامن** | يوجد كود `load-tests/` في الـ repo لكن لم تُشغّل اختبارات ضغط جديدة على النسخة الحالية (`594b0c3`). |

---

## SECTION 10: DEMO SCRIPT AND CLAIMS

### سكريبت عرض مدته 10 دقائق (مقتصر على العناصر `VERIFIED` فقط)
- **الحساب المستخدم:** تصفح كزائر (`anon`) أولًا. (إذا أردت إظهار تسجيل الدخول/الأدمن لاحقًا، جرّبه بنفسك أولًا قبل الجلسة لأن تدفق الدخول التفاعلي مصنف `READ ONLY` في هذا التقرير).
- **الدقيقة 0–2 (الصفحة الرئيسية `/`):** افتح `https://gym-ecommerce-zcsq.vercel.app`، اعرض الهيدر، الـ Hero، و10 منتجات التيرشتات الرياضية بشارات `Sale` / `New` / `Best Seller` وألوان كل منتج.
- **الدقيقة 2–4 (البحث والكتالوج `/products`):** جرّب شريط البحث والترتيب والانتقال إلى `/products`.
- **الدقيقة 4–6 (صفحة المنتج `/product/58`):** افتح منتجًا، اعرض الصور السريعة (`.webp` تحت `34 KB`)، المقاسات (`S/M/L/XL`)، والألوان المتاحة.
- **الدقيقة 6–8 (السلة `/cart` وواجهات الحساب `/sign-in`, `/sign-up`):** أضف منتجًا للسلة واعرض صفحة `/cart`، ثم افتح `/sign-in` و`/sign-up` لإظهار نظافة الواجهة وسرعة التنقل (بدون أخطاء Console أو CSP).
- **الدقيقة 8–10 (الموبايل والوضع الفاتح/الداكن):** بدّل بين Dark/Light mode واعرض استجابة التصميم على شاشة موبايل.

### خطوات يجب تجنبها أثناء العرض اليوم
- **تجنب** تجربة كوبون خصم في Checkout (لا توجد كوبونات في القاعدة: `0`).
- **تجنب** عرض قسم التقييمات على المنتجات (لا توجد تقييمات: `0`).
- **تجنب** فتح `/admin/settings` أمام الغرباء قبل استبدال رقم WhatsApp وتفاصيل InstaPay/Vodafone Cash ببيانات تجريبية وهمية.
- **تجنب** إنشاء حساب جديد حيًا أمام العميل قبل التأكد يدويًا من حالة `Confirm email` في Supabase Dashboard.
- **تجنب** تجربة `Create Bundle` أو `Product Discounts` لأول مرة أمام عميل قبل تجربتها بنفسك مرة واحدة على الأقل.

### آمن تقوله اليوم (Safe to claim today — مدعوم بـ `VERIFIED`)
- المتجر شغال Live على Vercel + Supabase بـ 10 منتجات رياضية و120 variant متاح.
- الواجهة مبنية بـ Angular 22 production build (`142.92 kB` initial transfer) وصفر أخطاء Console أو CSP على كل المسارات العامة.
- كل الجداول محمية بـ Row Level Security (RLS) وصلاحيات أعمدة دقيقة، وإنشاء الطلبات مقصور على Server-side RPC فقط.
- توجد اختبارات آلية ناجحة (`22/22` Vitest + `15/15` contract tests + `tsc` نظيف) وفحص أسرار نظيف في الكود.
- يوجد جدول `pg_cron` شغال تلقائيًا كل 15 دقيقة لإلغاء الطلبات غير المدفوعة المنتهية.

### لا تقله بعد (Do not claim yet)
- لا تقل "الديمو محمي من فهرسة Google" (حاليًا غير محمي).
- لا تقل "المتجر يدعم الدفع بالفيزا/فوري أو إيميلات تأكيد الطلبات أو الشحن التلقائي".
- لا تقل "نقدر نطلق لعميل جديد في 5 دقائق باستخدام `setup_new_client.sql`" (الملف فيه drift ويحتاج إعادة بناء).
- لا تقل "المتجر جاهز لـ SEO أو يظهر في Google بكل منتج" (SPA بدون SSR/Meta ديناميكية/Sitemap).
- لا تقل "النظام مختبر تحت ضغط عالٍ على النسخة الحالية" أو "فيه مراقبة أخطاء ونسخ احتياطي تلقائي".

---

## SECTION 11: TOP 10 NEXT ACTIONS

### أولًا: قبل عرض الديمو لأي شخص (أصدقاء أو عملاء محتملين)
1. **استبدال البيانات الشخصية في `spider_store_settings` ببيانات ديمو وهمية** (WhatsApp، الإيميل، الهاتف، InstaPay، Vodafone Cash).
   - **من ينفذها:** أنت يدويًا من `/admin/settings` أو Supabase Dashboard.
   - **التحقق:** استعلام `SELECT whatsapp_number, contact_email FROM spider_store_settings` للتأكد من عدم وجود بيانات شخصية.
2. **إعادة `X-Robots-Tag: noindex, nofollow` في `vercel.json` وتعديل `public/robots.txt` للديمو إلى `Disallow: /`**.
   - **من ينفذها:** أنا في الـ repo ثم deploy على `demo`.
   - **التحقق:** `curl.exe -sI https://gym-ecommerce-zcsq.vercel.app` يُظهر `X-Robots-Tag: noindex, nofollow`.
3. **إضافة 1–2 كوبون ديمو (مثل `DEMO10`) وتقييمين تجريبيين + تجربة Checkout و`Create Bundle` و`Product Discounts` يدويًا**.
   - **من ينفذها:** أنت من `/admin/settings` (أو SQL seed على staging).
   - **التحقق:** ظهور الكوبون والتقييم بنجاح على المتجر الحي.
4. **مراجعة إعدادات Supabase Auth Dashboard (`Confirm email`, `Leaked Password Protection`, Redirect URLs لـ `gym-ecommerce-zcsq.vercel.app`)**.
   - **من ينفذها:** أنت يدويًا في Supabase Dashboard → Authentication.
   - **التحقق:** اختفاء تحذير `auth_leaked_password_protection` في `get_advisors` ونجاح تسجيل الدخول/إنشاء الحساب.
5. **تنظيف حسابات `@gmail.com` الشخصية وحسابات `example.test` (50 حساب) والـ 12 منتجًا المعطلة إن كنت ستعرض لوحة الأدمن**.
   - **من ينفذها:** أنت يدويًا من Supabase Dashboard (Auth + Table Editor).
   - **التحقق:** بقاء حساب Admin واحد وحساب عميل تجريبي واحد فقط.

### ثانيًا: قبل البيع والتسليم لعميل دافع (Paying Client)
6. **إعادة بناء `supabase/setup_new_client.sql` من الهجرات الحقيقية الـ 15 وتجربته على مشروع Supabase فارغ**.
   - **من ينفذها:** أنا في الـ repo + أنت في مشروع اختبار فارغ.
   - **التحقق:** تشغيل الملف بدون أخطاء ومطابقة الجداول والدوال والسياسات مع staging.
7. **تطبيق الهجرة `20261203000400_consolidate_permissive_policies.sql` وضبط قيود الحجم والـ MIME على كل storage buckets**.
   - **من ينفذها:** أنت في Supabase SQL Editor / Storage Settings.
   - **التحقق:** `pg_policies` يُظهر سياسة `SELECT` واحدة فقط لكل role على الجداول الأربعة، و`storage.buckets` يُظهر `file_size_limit` و`allowed_mime_types` غير فارغين.
8. **إضافة حارس `STAGING_PROJECT_REF` في `tests/security/helpers.mjs` وإضافة `.agents/` و`*mcp_config.json` إلى `.gitignore`**.
   - **من ينفذها:** أنا في الـ repo.
   - **التحقق:** تشغيل `run-security-tests.mjs` بدون `STAGING_PROJECT_REF` يرفض التنفيذ فورًا.
9. **تفعيل SEO أساسي لكل مسار (تغيير `Title` و`Meta` ديناميكيًا في `product-detail` وباقي الصفحات، `canonical`, و`sitemap.xml`) + صفحة `404` حقيقية**.
   - **من ينفذها:** أنا في الـ repo.
   - **التحقق:** فحص headless Chrome يُظهر عنوانًا ووصفًا مميزين لـ `/product/:id`.
10. **تجهيز حزمة الإنتاج للعميل: Custom SMTP، ترقية Supabase لـ Pro (للنسخ الاحتياطي وعدم التوقف)، تفعيل Monitoring (Sentry/Vercel Drains)، وتقييد أو فصل `vercel-plugin_vercel` MCP عن مشاريع العملاء**.
    - **من ينفذها:** أنت يدويًا في Supabase & Vercel Dashboards (وأنا لدمج Sentry إن رغبت).
    - **التحقق:** وصول إيميل تجريبي من Custom SMTP، ظهور Backup schedule، ووصول خطأ تجريبي إلى لوحة المراقبة.
