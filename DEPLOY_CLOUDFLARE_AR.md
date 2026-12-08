# دليل النشر على Cloudflare (Workers Static Assets)

هذا الدليل يشرح خطوة بخطوة كيفية نشر متجر Angular هذا على **Cloudflare** باستخدام التوصية الرسمية الحالية من Cloudflare للمشاريع الجديدة: **Cloudflare Workers with Static Assets**.

---

## 1. لماذا Cloudflare Workers Static Assets وليس Cloudflare Pages؟

حسب التوثيق الرسمي الحالي لـ Cloudflare (`developers.cloudflare.com`):
- توصي Cloudflare باستخدام **Workers with Static Assets** لكل المشاريع الجديدة (سواء مواقع ثابتة، تطبيقات SPA مثل Angular، أو تطبيقات Full-stack).
- طلبات الملفات الثابتة (Static Assets) على Workers **مجانية وغير محدودة** مثل Pages تمامًا.
- يتم التحكم في المشروع عبر ملف واحد في جذر المشروع هو `wrangler.jsonc`:
  - يحدد مجلد الإخراج: `assets.directory = "./dist/ng-ecommerce/browser"`.
  - يفعّل SPA fallback تلقائيًا عبر `assets.not_found_handling = "single-page-application"` بحيث لا تعطي روابط مثل `/orders` أو `/checkout` أو `/admin` خطأ `404` عند عمل Refresh.
- ملف `public/_headers` يُنسخ تلقائيًا داخل `dist/ng-ecommerce/browser/_headers` أثناء `npm run build` ويطبّق كل هيدرز الأمان والـ CSP والكاش على الملفات الثابتة (ويعمل بنفس الصيغة أيضًا لو قررت استخدام Cloudflare Pages).

---

## 2. كيف يُنشئ الـ Build ملف `public/config/store.config.json`؟

ملف `public/config/store.config.json` غير محفوظ في Git (موجود في `.gitignore`) لحماية إعدادات كل بيئة أو عميل.
عند تشغيل `npm run build`:
1. يعمل سكربت `prebuild` تلقائيًا: `node scripts/generate-store-config.mjs`.
2. يقرأ السكربت متغيرات البيئة التالية من Cloudflare أثناء الـ Build:

| اسم المتغير (Name) | مطلوب؟ | الوصف / القيمة المسموحة |
| :--- | :---: | :--- |
| `SUPABASE_URL` | **نعم** | رابط مشروع Supabase بصيغة `https://<project-ref>.supabase.co` (يرفض `http://` على Cloudflare). |
| `SUPABASE_PUBLISHABLE_KEY` | **نعم** | المفتاح العام فقط (`sb_publishable_...` أو `anon` key). **ممنوع تمامًا** وضع `sb_secret_` أو `service_role` — السكربت سيفشل الـ build فورًا لحمايتك. |
| `DEMO_MODE` | اختياري | `true` لعرض شريط الديمو، أو `false` لمتجر عميل حقيقي (الافتراضي `false`). |

3. يكتب السكربت الملف `public/config/store.config.json` ثم يقوم Angular بنسخه إلى `dist/ng-ecommerce/browser/config/store.config.json`.
4. يفرض `public/_headers` هيدر `Cache-Control: no-store` على `/config/store.config.json` حتى لا يتخزن في الكاش عند تغيير إعدادات المتجر.

---

## 3. خطوات النشر لأول مرة على Cloudflare Dashboard (Workers Static Assets)

1. افتح [Cloudflare Dashboard](https://dash.cloudflare.com/) واختر **Workers & Pages** من القائمة الجانبية.
2. اضغط **Create** ← اختر تبويب **Workers** ← اضغط **Import a repository** (ربط GitHub).
3. اختر مستودع المشروع (`Ali112443/gym-ecommerce`) واختر الفرع المطلوب (مثل `cloudflare-deploy` للتجربة أو `main`/`demo`).
4. في إعدادات الـ Build (Workers Builds):
   - **Project name:** اسم الـ Worker (يفضل يطابق `name` في `wrangler.jsonc` أو غيّره في `wrangler.jsonc` حسب اسم متجر العميل).
   - **Build command:**
     ```bash
     npm run build
     ```
   - **Deploy command:**
     ```bash
     npx wrangler deploy
     ```
   - **Root directory:** اتركه فارغًا (`/`).
5. قبل الضغط على Deploy، افتح قسم **Build variables and secrets** (أو **Environment Variables**) وأضف المتغيرات الثلاثة:
   - `SUPABASE_URL` = رابط مشروع Supabase (Type: Plaintext)
   - `SUPABASE_PUBLISHABLE_KEY` = المفتاح العام `sb_publishable_...` (Type: Plaintext — هذا مفتاح عام للمتصفح)
   - `DEMO_MODE` = `true` (للديمو) أو `false` (لعميل حقيقي)
   > **تنبيه أمني:** لا تضع أبدًا `SUPABASE_SERVICE_ROLE_KEY` أو أي مفتاح `sb_secret_` في متغيرات الواجهة الأمامية.
6. اضغط **Save and Deploy**.
7. بعد اكتمال البناء ستحصل على رابط مثل: `https://gym-ecommerce.<your-subdomain>.workers.dev`.

### ملاحظة لو أردت استخدام Cloudflare Pages بدل Workers:
- **Build command:** `npm run build`
- **Build output directory:** `dist/ng-ecommerce/browser`
- نفس متغيرات البيئة (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DEMO_MODE`).
- ملف `public/_headers` يعمل تلقائيًا على Pages، والـ SPA fallback يعمل تلقائيًا على Pages ما دام لا يوجد ملف `404.html`.

---

## 4. ربط دومين مخصص (Custom Domain)

1. في Cloudflare Dashboard افتح الـ Worker الخاص بالمتجر.
2. انتقل إلى **Settings** ← **Domains & Routes** ← اضغط **Add** ← اختر **Custom Domain**.
3. اكتب الدومين المطلوب (مثل `store.example.com` أو `example.com`) — يجب أن يكون الدومين مضافًا كـ Zone في حسابك على Cloudflare.
4. اضغط **Add domain**: ستقوم Cloudflare تلقائيًا بإنشاء سجل DNS وإصدار شهادة SSL/TLS (تستغرق عادةً دقيقة إلى بضع دقائق).

---

## 5. إعداد Supabase Auth (Site URL و Redirect URLs)

بعد الحصول على رابط Cloudflare (سواء `*.workers.dev` أو الدومين المخصص)، يجب تحديث إعدادات Supabase Auth وإلا ستفشل روابط إعادة تعيين كلمة المرور وتأكيد البريد:

1. افتح **Supabase Dashboard** ← اختر مشروعك ← **Authentication** ← **URL Configuration**.
2. عدّل **Site URL** إلى رابط الإنتاج الفعلي:
   - مثال: `https://store.example.com` (أو رابط `workers.dev` أثناء الديمو).
3. في **Redirect URLs** أضف الروابط التالية (اضغط Add URL لكل رابط):
   - `https://store.example.com/reset-password`
   - `https://store.example.com/**`
   - *(اختياري أثناء الاختبار فقط)* `https://gym-ecommerce.<your-subdomain>.workers.dev/**`
4. اضغط **Save**.
5. *(لإنتاج عميل حقيقي)* تأكد أيضًا في **Authentication** من:
   - تفعيل **Confirm email** وربط **Custom SMTP**.
   - تفعيل **Leaked Password Protection** (في Password Security).

---

## 6. تجهيز النسخة لإنتاج عميل حقيقي (إزالة `noindex`)

ملف `public/_headers` يحتوي افتراضيًا على السطر التالي لحماية روابط الديمو والتجربة من الفهرسة في Google:
```text
X-Robots-Tag: noindex, nofollow
```

**قبل إطلاق متجر عميل حقيقي على Production، نفّذ الخطوات الثلاثة التالية:**
1. افتح `public/_headers` واحذف سطر `X-Robots-Tag: noindex, nofollow`.
2. تأكد أن `public/robots.txt` يسمح بالفهرسة (`Allow: /` مع `Disallow` لـ `/admin`, `/checkout`, `/orders`, `/profile`).
3. في إعدادات Cloudflare Environment Variables غيّر `DEMO_MODE` إلى `false` ثم أعد النشر (Redeploy).

---

## 7. قائمة تحقق سريعة بعد النشر

نفّذ هذه الفحوصات على الرابط الحي بعد أول Deploy:
1. **فحص الهيدرز والـ CSP:**
   ```bash
   curl -sI https://<your-domain>/
   curl -sI https://<your-domain>/config/store.config.json
   ```
   - تأكد من وجود `Content-Security-Policy` و`Strict-Transport-Security` و`X-Frame-Options: DENY`.
   - تأكد من وجود `Cache-Control: no-store` على `/config/store.config.json`.
   - تأكد من وجود `Cache-Control: public, max-age=31536000, immutable` على ملفات `/*.js` و`/*.css`.
2. **فحص الروابط المباشرة (Deep Links):**
   - افتح `/orders` و`/checkout` و`/admin` و`/product/58` واضغط `F5` (Refresh) — يجب أن ترجع الصفحة بدون `404` (وتعيد توجيه الصفحات المحمية إلى `/sign-in` إذا لم تكن مسجلًا).
3. **فحص Console المتصفح:**
   - افتح DevTools ← Console وتأكد من عدم وجود أخطاء CSP أو أخطاء تحميل لملفات `.css`/`.js` أو صور المنتجات.
