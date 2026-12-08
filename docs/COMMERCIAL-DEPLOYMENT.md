# Spider Store — Commercial White-Label Deployment Guide

This guide explains how to deploy **Spider Store** as an independent, white-label e-commerce storefront for a new client without modifying core Angular application logic.

---

## 1. Architecture Overview

- **Frontend:** Standalone Angular application (`src/app/`) with dynamic runtime theming (`StoreConfigService.applyBranding()`).
- **Runtime Connection Config:** Loaded at startup from `/config/store.config.json` (`src/app/runtime-config.ts`) before Angular bootstraps, falling back to `src/environments/environment.ts` when not provided.
- **Backend (BaaS):** Supabase (PostgreSQL, Row Level Security, RPCs, Supabase Auth, Supabase Storage).
- **Security Boundary:** Only the client's **Supabase URL** and **Publishable (anon) Key** are placed in frontend config. Never place a `service_role` key or database password in frontend files.

---

## 2. Database Migration Tracks

| Track | Path | When to Use |
|---|---|---|
| **Canonical Fresh-Install (New Clients)** | `supabase/canonical/migrations/` | **Recommended for all new commercial deployments.** Matches 100% of the Angular app (`product_variants`, `spider_store_settings`, `spider_store_shipping_areas`, `spider_store_coupons`, `orders.lines`, `product_reviews`, RPCs, and `product-images` storage). |
| **Spider Store Upgrade** | `supabase/spider-store/migrations/` | Additive migration for the existing Spider Store database (includes preflight checks). |
| **Historical Baseline** | `supabase/migrations/` | Legacy initial schema preserved for reference only; do not use for new deployments. |

---

## 3. Step-by-Step Client Onboarding

### Step 1: Create Client Supabase Project
1. Create a new Supabase project for the client.
2. Record the project's **Project URL** (`https://<ref>.supabase.co`) and **Publishable Key** (`sb_publishable_...` or `anon` key).

### Step 2: Install Canonical Database & Storage
Run the canonical migrations in order inside the client project's SQL Editor (or via Supabase CLI):
1. `supabase/canonical/migrations/20261124000100_canonical_schema.sql`
2. `supabase/canonical/migrations/20261124000200_storage.sql`

### Step 3: Configure Auth & SMTP
In the Supabase Dashboard under **Authentication**:
1. Set **Site URL** to the client's production domain (e.g., `https://shop.clientdomain.com`).
2. Add **Redirect URLs**:
   - `https://shop.clientdomain.com/**`
   - `https://shop.clientdomain.com/reset-password`
3. Configure **Custom SMTP** so signup confirmation and password reset emails deliver reliably.

### Step 4: Bootstrap the First Admin User
1. Have the store owner sign up through the storefront (or invite + confirm their email in Supabase Auth).
2. Open `supabase/bootstrap/first-admin.sql`, replace `REPLACE_WITH_VERIFIED_ADMIN_EMAIL` with their verified email, and execute it once in the SQL Editor.

### Step 5: Configure Client Runtime File (No Code Changes)
Create `public/config/store.config.json` (or inject `/config/store.config.json` at deploy time) based on `public/config/store.config.example.json`:
```json
{
  "supabaseUrl": "https://<client-project-ref>.supabase.co",
  "supabasePublishableKey": "<client-publishable-key>"
}
```

### Step 6: Deploy Frontend
1. Build production bundle: `npm run build`.
2. Deploy `dist/ng-ecommerce/browser` to Vercel, Netlify, or any static host with SPA fallback enabled (`vercel.json` is included in the repository root for Vercel).

### Step 7: Complete In-App Store Setup
Sign in as the admin user and configure:
1. **`/admin/settings`:**
   - Store name, `https://` logo URL, brand hex colors (`primary`, `accent`, `background`, `text`).
   - Contact email, phone, WhatsApp number.
   - 3-letter currency code (e.g., `EGP`, `USD`), default shipping fee, free-shipping threshold.
   - Enabled payment methods (`instapay`, `vodafone_cash`, `cash_on_delivery`) and manual payment instructions.
   - Active delivery areas (`code`, human-readable `name`, optional area `delivery_fee`).
   - Optional discount coupons.
2. **`/admin`:**
   - Add products with images, sizes, and colors.
   - Set per-variant stock counts (all new variants initialize at `0`).

---

## 4. Client Onboarding Checklist
- [ ] Dedicated Supabase project created
- [ ] `20261124000100_canonical_schema.sql` & `20261124000200_storage.sql` applied
- [ ] Production Site URL + `/reset-password` redirect URL configured
- [ ] Custom SMTP configured
- [ ] First admin promoted via `supabase/bootstrap/first-admin.sql`
- [ ] `/config/store.config.json` populated with client URL + publishable key (zero secrets)
- [ ] Deployed with SPA fallback (`vercel.json`)
- [ ] Store settings, delivery areas, payment methods, and variant stock configured in `/admin/settings` and `/admin`
