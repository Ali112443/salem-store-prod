# Spider Store — White-Label Business Model & Client Workflow Guide

This guide explains how **Spider Store** works as a reusable commercial e-commerce template that you can sell and deploy to multiple independent clients without duplicating or rewriting the core application.

---

## 1. Core Architecture: How the White-Label Model Works

### What Makes Spider Store a White-Label Template?
Spider Store separates **application code** (storefront, cart, checkout, orders, admin dashboard) from **client-specific connection config** (`/config/store.config.json`) and **store data/branding** (stored in each client's own Supabase database).

```text
+-------------------------------------------------------------------+
| Shared Angular Codebase (Git Repository: 1 core template)         |
+-------------------------------------------------------------------+
         |                               |
         v (Deploy A + config A)         v (Deploy B + config B)
+-------------------------+     +-------------------------+
| Client A Storefront     |     | Client B Storefront     |
| Domain: shop-a.com      |     | Domain: shop-b.com      |
| /config/store.config.json|    | /config/store.config.json|
+-------------------------+     +-------------------------+
         |                               |
         v                               v
+-------------------------+     +-------------------------+
| Supabase Project A      |     | Supabase Project B      |
| - Client A Branding     |     | - Client B Branding     |
| - Client A Products     |     | - Client B Products     |
| - Client A Orders/Users |     | - Client B Orders/Users |
+-------------------------+     +-------------------------+
```

### Shared Across All Clients vs. Independent Per Client

| Shared (Core Template) | Independent Per Client |
|---|---|
| Angular components, routes, and services (`src/app/`) | Supabase project, PostgreSQL database, and Storage bucket |
| Security rules, RLS policies, and RPCs (`supabase/canonical/`) | Store name, logo, colors, currency, and contact info (`/admin/settings`) |
| Cart, checkout, order tracking, and admin workflows | Products, variants, stock, categories, and product images (`/admin`) |
| Runtime config loader (`src/app/runtime-config.ts`) | Delivery areas, shipping fees, payment methods, and coupons |
| Hosting/SPA routing config (`vercel.json`) | Users, customer accounts, order history, and admin accounts |
| | Custom domain & `/config/store.config.json` |

### Why Every Client Gets Their Own Supabase Project
- **Complete data isolation:** Client A's customers, orders, revenue, and admin users never exist in Client B's database.
- **Independent billing & scaling:** Each client can own or pay for their own Supabase project.
- **Zero cross-tenant risk:** A bug or admin mistake in Store A cannot affect Store B.
- **Clean handover:** If a client wants full ownership later, you only hand over their Supabase project and deployment.

### What Requires Code Changes vs. Admin Dashboard
- **Configurable in `/admin/settings` & `/admin` (no code changes):** Store name, logo URL, theme colors, contact email/phone, WhatsApp number, currency, payment methods, payment instructions, shipping fees, free-shipping threshold, delivery areas, coupons, products, variants, stock, and product images.
- **Requires a code/template update:** Adding new payment gateways (e.g., Stripe/Paymob), changing page layouts, or adding new storefront features.

---

## 2. Step-by-Step Client Onboarding Workflow

### Step 1: Client Purchases the Template
- **What you do:** Collect the client's requirements (business name, domain name, currency, delivery areas, preferred payment methods).
- **Automated or manual?** Manual.

### Step 2: Create a Separate Supabase Project for the Client
- **Where:** [Supabase Dashboard](https://supabase.com/dashboard).
- **What you do:** Create a new project (e.g., `client-a-store`), choose a strong database password, and copy the **Project URL** and **Publishable Key** (`sb_publishable_...` or `anon` key).
- **Keep private:** Database password and **Secret / `service_role` key** (never put these in the frontend).
- **Automated or manual?** Manual.

### Step 3: Apply the Canonical Database & Storage Migrations
- **Where:** Client's Supabase Dashboard → **SQL Editor**.
- **What you do:** Run the two canonical fresh-install files in exact order:
  1. `supabase/canonical/migrations/20261124000100_canonical_schema.sql`
  2. `supabase/canonical/migrations/20261124000200_storage.sql`
- **Automated or manual?** Manual (or via Supabase CLI if linked).

### Step 4: Configure Supabase Authentication & Email (SMTP)
- **Where:** Client's Supabase Dashboard → **Authentication** → **URL Configuration** & **SMTP Settings**.
- **What you do:**
  - Set **Site URL** to `https://<client-domain>`.
  - Add **Redirect URLs**: `https://<client-domain>/**` and `https://<client-domain>/reset-password`.
  - Configure the client's custom SMTP server so signup confirmation and password reset emails deliver reliably.
- **What you need from client:** Domain name and SMTP credentials (stored only in Supabase Auth settings, never in frontend code).
- **Automated or manual?** Manual.

### Step 5: Create the First Admin Account
- **What you do:**
  1. Have the client (or you) sign up on the storefront `/sign-up` and confirm their email address.
  2. Open `supabase/bootstrap/first-admin.sql`, replace `REPLACE_WITH_VERIFIED_ADMIN_EMAIL` with that verified email, and run it once in the Supabase SQL Editor.
- **Why this is safe:** The script fails if the email is not confirmed in `auth.users` or has no profile, and it is never part of automatic migrations.
- **Automated or manual?** Manual (one-time per client).

### Step 6: Configure the Client's `store.config.json`
- **Where:** Deployment environment or `public/config/store.config.json` (gitignored, based on `public/config/store.config.example.json`).
- **What you put in it:**
  ```json
  {
    "supabaseUrl": "https://<client-project-ref>.supabase.co",
    "supabasePublishableKey": "<client-publishable-key>"
  }
  ```
- **Automated or manual?** Manual per client deployment (or generated by a future deploy script).

### Step 7: Build & Deploy the Storefront + Connect Custom Domain
- **Where:** Vercel, Netlify, or static hosting.
- **What you do:** Run `npm run build`, deploy `dist/ng-ecommerce/browser` with SPA fallback (`vercel.json` is included), ensure `/config/store.config.json` is served for that client, and attach the client's custom domain.
- **Automated or manual?** Build is automated; hosting setup/domain DNS is manual.

### Step 8: Configure Store Settings, Products, and Inventory
- **Where:** Client's live `/admin/settings` and `/admin` pages (logged in as the admin created in Step 5).
- **What you do:** Enter store name, logo, colors, currency, contact info, payment methods, delivery areas, products, and variant stock.
- **Automated or manual?** Manual via the Admin UI.

### Step 9: Test & Hand Over
- **What you test:** Product browsing, cart, checkout with an active delivery area, `create_order` confirmation, order cancellation, admin payment confirmation, and admin status updates.
- **Handover:** Deliver admin login, Supabase project access (if client-owned), and usage instructions.

---

## 3. Selling to Multiple Clients Without Mixing Data

### Multi-Client Example

| Client | Deployed Storefront | Runtime Config | Supabase Project | Custom Domain |
|---|---|---|---|---|
| **Client A (Fitness)** | Vercel Project A | `store.config.json` → Project A | Supabase Project A | `shop.fitbrand-a.com` |
| **Client B (Apparel)** | Vercel Project B | `store.config.json` → Project B | Supabase Project B | `store.brand-b.com` |
| **Client C (Gear)** | Vercel Project C | `store.config.json` → Project C | Supabase Project C | `gear-c.com` |

### Maintaining Central Updates Safely
- All clients share the same Angular codebase (`main` / release branch).
- Because `public/config/store.config.json` is **gitignored** and store settings/products live inside each client's **Supabase database**, pulling template updates and redeploying Client A, B, and C updates the app code **without overwriting any client's database, branding, products, or connection keys**.

### Current Support Matrix

| Capability | Current Status |
|---|---|
| Separate deployments per client | **Supported** |
| Separate runtime config (`/config/store.config.json`) | **Supported** (fails closed in production if missing) |
| Separate Supabase databases | **Supported** (`supabase/canonical/migrations/`) |
| Independent admin accounts | **Supported** (`first-admin.sql` + `profiles.role`) |
| Independent custom domains | **Supported** (via host + Supabase Auth Redirect URLs) |
| Updating shared template without overwriting client settings | **Supported** |
| Automated 1-click CLI/SaaS provisioning | **Not implemented** (onboarding steps are manual) |

---

## 4. Configuration Files Explained

| File | Role | Client-Specific? | Committed to Git? |
|---|---|---|---|
| `src/environments/environment.ts` | Production fallback (`production: true`, empty URL/key so prod never silently uses dev DB) | No | Yes |
| `src/environments/environment.development.ts` | Local `ng serve` development credentials (`production: false`) | Local dev only | Yes (dev placeholder/project) |
| `src/app/runtime-config.ts` | Loads & validates `/config/store.config.json` before Angular starts; blocks secret keys | No | Yes |
| `public/config/store.config.example.json` | Safe template showing the JSON structure for a new client | No | Yes |
| `public/config/store.config.json` | Actual client Supabase URL + Publishable Key for a deployment | **Yes** | **No (gitignored)** |
| `supabase/canonical/migrations/` | Fresh-install SQL for every **new** commercial client | No | Yes |
| `supabase/spider-store/migrations/` | Additive upgrade SQL for the existing Spider Store database | Spider Store only | Yes |
| `supabase/migrations/` | Historical baseline kept for reference only | No | Yes |

### Publishable Key vs. Secret / `service_role` Key
- **Publishable Key (`sb_publishable_...` / `anon`):** Safe for browsers. All access is restricted by PostgreSQL Row Level Security (RLS).
- **Secret / `service_role` Key (`sb_secret_...` / `role: service_role`):** Bypasses all RLS and grants full database access. **Never** put this in `store.config.json`, `environment.ts`, or any Angular file. (`runtime-config.ts` actively rejects it if detected.)

---

## 5. Every Setting in `/admin/settings` Explained

All settings below are stored in the client's Supabase database (`spider_store_settings`, `spider_store_shipping_areas`, `spider_store_coupons`) — **not** in frontend code.

1. **Store name** (`spider_store_settings.store_name`)
   - *What it does:* Sets the brand name in the header, mobile menu, browser tab title, product detail eyebrow, and WhatsApp order messages.
   - *Required for checkout?* **Yes** (`create_order` rejects orders if blank).
2. **Logo URL** (`spider_store_settings.logo_url`)
   - *What it does:* Optional `https://` image displayed in the header; if empty, the first letter of the store name is shown as a badge.
3. **Theme colors: Primary, Accent, Background, Text** (`primary_color`, `accent_color`, `background_color`, `text_color`)
   - *What it does:* Overrides CSS theme variables across the entire storefront at runtime.
4. **Store contact email** (`contact_email`)
   - *What it does:* Displayed in the storefront header/footer for customer support. Separate from your admin login email; **no automated emails are sent to this address**.
5. **Contact phone** (`contact_phone`)
   - *What it does:* Optional customer support phone number.
6. **WhatsApp number** (`whatsapp_number`)
   - *What it does:* After checkout, generates a pre-filled "Contact Store on WhatsApp" button containing the order number, items, and total.
7. **Currency code** (`currency_code`)
   - *What it does:* 3-letter ISO code (e.g., `EGP`, `USD`) shown next to all prices and stored on new orders.
   - *Required for checkout?* **Yes**.
8. **Payment methods & details** (`payment_methods`, `instapay_details`, `vodafone_cash_details`)
   - *What it does:* Controls which of `InstaPay`, `Vodafone Cash`, and `Cash on delivery` appear at checkout. InstaPay/Vodafone Cash details are shown to customers when selected. Transfers are confirmed manually by an admin on `/orders`.
   - *Required for checkout?* At least one enabled method (and details filled if InstaPay/Vodafone Cash is enabled).
9. **Default shipping fee & Free shipping threshold** (`shipping_fee`, `free_shipping_threshold`)
   - *What it does:* Default shipping cost (when an area has no custom fee) and the order subtotal above which shipping becomes `0`.
   - *Required for checkout?* **Yes** (both must be set, e.g., `0` or higher).
10. **Delivery areas & fees** (`spider_store_shipping_areas`)
    - *What it does:* Defines the regions customers can choose in the checkout dropdown (`name` shown to shopper, `code` stored on order, `delivery_fee` optional override).
    - *Required for checkout?* **Yes** — at least one active delivery area must exist.
11. **Discount coupons** (`spider_store_coupons`)
    - *What it does:* Optional uppercase coupon codes with percentage discount (`1–100%`), active flag, and optional start/expiration timestamps, validated server-side inside `create_order`.

### Recommended Initial Setup Sequence for a New Store
1. Open `/admin/settings` → Fill **Store name**, **Currency code**, **Default shipping fee**, and **Free shipping threshold**.
2. Enable at least one **Payment method** (plus details if using InstaPay or Vodafone Cash) → Click **Save Store Settings**.
3. Add at least one **Delivery area** (e.g., `code: cairo`, `name: Cairo`, `delivery_fee: 50`) → Click **Save Delivery Area**.
4. Open `/admin` → Add products with images, sizes, and colors, then set stock quantities (> 0) for each variant.
