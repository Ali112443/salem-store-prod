# Spider Store — Vercel Demo Deployment Guide (`demo` Branch)

This guide covers deploying the white-label **Spider Store** showcase on Vercel from the `demo` branch while keeping `main` clean for client production deliveries.

---

## 1. Supabase Project Strategy

- **Use the existing `spider-staging` Supabase project for the demo** (after completing the cleanup steps in Section 2 below).
- **Keep your second free Supabase project reserved for your first real client** (or have each client create their own Supabase organization/project and invite you—see Section 8).

---

## 2. Clean `spider-staging` Before Demo

Run through these steps once before pointing Vercel at `spider-staging`:

1. **Clean load-test users & `[LOADTEST]` fixtures:**
   - Run `node load-tests/correctness.mjs --cleanup` locally against staging so all `[LOADTEST]` products, coupons, orders, `stock_alerts`, and `loadtest+NN@example.test` Auth accounts are removed.
   - Delete any local cached tokens: `rm -f load-tests/.session-cache.json`.
2. **Clean old test/demo orders:**
   - Open **Supabase Dashboard -> SQL Editor**, uncomment Section 6 (`COMMENTED CLEANUP / DEMO RESET`) at the bottom of `supabase/demo/seed_demo.sql`, and run it to clear old staging orders, reviews, redemptions, and `stock_alerts`.
3. **Restore Supabase Auth rate limits:**
   - Go to **Authentication -> Rate Limits** and restore sign-in / sign-up rate limits from the temporary load-test values back to the standard Supabase baseline.
4. **Revoke temporary `service_role` grants:**
   - Revoke any manual `service_role` table privileges granted ad-hoc during load testing, keeping only migration-defined grants.
5. **Do NOT enable the low-stock Database Webhook:**
   - Leave the `public.stock_alerts` `INSERT` webhook (`notify-stock-alert`) **disabled** on `spider-staging` so demo checkouts and stock edits never trigger Telegram/WhatsApp notifications.
6. **Replace personal WhatsApp & phone numbers:**
   - Ensure `spider_store_settings.whatsapp_number` and `contact_phone` contain neutral placeholders (`20XXXXXXXXXXX` or empty) rather than a personal phone number (`seed_demo.sql` sets this automatically).
7. **Apply pending migrations & seed demo catalog:**
   - Ensure `supabase/migrations/20261201000400_admin_statistics_rpc.sql` and `20261201000500_low_stock_alerts.sql` are applied on `spider-staging`.
   - Paste and run `supabase/demo/seed_demo.sql` in **SQL Editor** (seeds 20 apparel & accessory items, variants, 6 shipping areas, neutral payment instructions, and coupon `DEMO10`)—or run `supabase/demo/add_10_products.sql` if you only want to insert 10 extra products without touching store settings.
   - *(Optional)* Sign in at `/admin` and upload real apparel photos into the `product-images` Storage bucket for each seeded item.

---

## 3. Vercel Project Setup (`demo` Branch)

1. Push the `demo` branch to GitHub:
   ```bash
   git push -u origin demo
   ```
2. In **Vercel Dashboard -> Add New -> Project**, import the `ng-ecommerce` repository:
   - **Framework Preset:** `Angular`
   - **Root Directory:** `./`
   - **Build Command:** `npm run build` *(automatically runs `prebuild` -> `node scripts/generate-store-config.mjs`)*
   - **Output Directory:** `dist/ng-ecommerce/browser` *(exact browser bundle path produced by `@angular/build:application` in `angular.json`)*
3. Set the **Production Branch** to `demo`:
   - After importing (or under **Project -> Settings -> Git -> Production Branch**), change Production Branch from `main` to `demo` so pushes to `demo` update your primary demo URL.
4. Configure **Environment Variables** (**Project -> Settings -> Environment Variables**, enabled for Production & Preview):

   | Variable Name | Value | Where to Find It |
   | :--- | :--- | :--- |
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Supabase (`spider-staging`) -> **Project Settings -> API -> Project URL** |
   | `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` *(or `anon` public JWT)* | Supabase (`spider-staging`) -> **Project Settings -> API -> Project API keys -> Publishable / anon public** *(NEVER use `sb_secret_` or `service_role`—the build will abort)* |
   | `DEMO_MODE` | `true` | Enables the top dismissible `"Demo store. Orders are not real."` notice bar |

5. Click **Deploy** (or **Redeploy** if variables were edited after initial import).

---

## 4. Supabase Auth Settings for Demo

1. **URL Configuration (`Authentication -> URL Configuration`):**
   - **Site URL:** `https://<your-demo-project>.vercel.app`
   - **Redirect URLs:** Add:
     - `https://<your-demo-project>.vercel.app/**`
     - `https://*-<your-vercel-team>.vercel.app/**` *(optional, for branch preview URLs)*
     - `http://localhost:4200/**` *(for local dev)*
2. **Disable `"Confirm email"` for the Demo (`Authentication -> Providers -> Email`):**
   - Toggle **Confirm email = OFF** and click **Save**.
   - **Why:** Supabase's default built-in SMTP is strictly rate-limited (~2–4 emails/hour) and restricted on free projects. Turning confirmation OFF lets prospective clients sign up with any test email during a live call and immediately complete checkout without hitting email rate limits or inbox delays.

---

## 5. Keeping the Free Supabase Project Awake Before Meetings

Free-tier Supabase projects automatically pause after **7 days of inactivity**, and cold resumption takes 1–3 minutes.

- **20–30 minutes before every sales demo:**
  1. Open the `spider-staging` **Supabase Dashboard**; if paused, click **Restore project** and wait until status is green (`Active`).
  2. Open your Vercel demo URL once in a browser tab so PostgREST and Auth warm up.
  3. Verify products and categories appear on `/` and `/products`.

---

## 6. Resetting Demo Data Between Calls

Whenever test orders accumulate or variant stock runs low:

1. Open **Supabase Dashboard -> SQL Editor**.
2. Run the commented cleanup block in **Section 6** at the bottom of `supabase/demo/seed_demo.sql` (restores deducted stock, clears `orders`, `coupon_redemptions`, `product_reviews`, `stock_alerts`, and resets `DEMO10` `used_count = 0`).
3. Optionally re-run `supabase/demo/seed_demo.sql` (Sections 1–5) to reset store settings, prices, and default stock counts idempotently.

---

## 7. 10-Item Post-Deploy Smoke Test Checklist

1. [ ] **Incognito load & demo banner:** Open `https://<demo>.vercel.app` in an Incognito window; confirm `"Demo store. Orders are not real."` appears at the top without overlapping the transparent home header, and dismisses cleanly.
2. [ ] **Search-engine blocking:** Confirm `/robots.txt` serves `Disallow: /` and DevTools Network shows `X-Robots-Tag: noindex, nofollow` on HTML responses.
3. [ ] **Theme & navigation:** Toggle Light/Dark mode on `/`, scroll past `24px` to verify the header transitions from transparent to blurred solid, and filter `/products` via header `?q=` search and category pills.
4. [ ] **SPA deep-link refresh (`/cart`):** Add two variants to the bag, open `/cart`, and press **F5 / hard refresh**—confirm HTTP `200` (no Vercel `404`).
5. [ ] **Instant customer sign-up:** Register a new test customer (`prospect1@example.com`) at `/sign-up` and verify immediate session login (`Confirm email = OFF`).
6. [ ] **Checkout + `DEMO10` coupon:** Complete an order at `/checkout` using coupon `DEMO10` (10% discount) and verify neutral demo InstaPay/Vodafone instructions and **no** personal WhatsApp link.
7. [ ] **Customer order cancellation:** Open `/orders`, cancel the `Processing` order, and confirm status changes to `Cancelled` with stock restored.
8. [ ] **Admin deep-link refresh (`/admin/settings`):** Sign in with your Admin account, verify the `Admin` header dropdown appears, open `/admin`, `/admin/statistics`, and `/admin/settings`, then **hard-refresh `/admin/settings`**—confirm HTTP `200`.
9. [ ] **Zero CSP or console errors:** Open Browser DevTools -> Console & Network; confirm `0` Content-Security-Policy errors for Supabase REST/Auth, Google Fonts, Storage images, and hero SVG grain.
10. [ ] **Mobile cellular check:** Open the demo URL on a physical phone over **mobile data** (`360px–430px` viewport, off Wi-Fi) and test the mobile drawer, `100svh` hero, and add-to-bag flow.

---

## 8. Client Handoff Notes (Real Production Store)

When onboarding a paying client onto their production deployment (`main` branch):

- **Client-owned Supabase project:** Have the client create their own Supabase account/project (or provision on your reserved second project only temporarily and transfer organization ownership). **Recommend the Supabase Pro (paid) plan** for live stores so the database never pauses after inactivity and includes automated daily backups.
- **Custom SMTP + `Confirm email = ON` before launch:** Configure a dedicated SMTP provider (Resend, Postmark, AWS SES, or SendGrid) in **Project Settings -> Authentication -> SMTP Settings**, enable **Confirm email = ON**, and verify production Auth rate limits.
- **Apply migrations in canonical order:** Run `supabase/canonical/migrations/20261124000100_canonical_schema.sql`, then `supabase/canonical/migrations/20261124000200_storage.sql`, then promote the owner account via `supabase/bootstrap/first-admin.sql`.
- **Production Vercel environment:** Deploy from `main` (without demo `robots.txt` / `noindex`), set the client's `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, omit `DEMO_MODE` (or set `DEMO_MODE=false`), and configure real store WhatsApp/payment details in `/admin/settings`.
