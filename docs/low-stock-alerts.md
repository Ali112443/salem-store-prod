# Low-Stock Alerts Setup & Operations Guide

> **CRITICAL SAFETY RULE:** Do **NOT** enable the `stock_alerts` Database Webhook on **production** before deploying, configuring secrets, and passing the full end-to-end verification on **staging**.

## Architecture Overview

1. **Threshold Crossing Trigger (`public.enqueue_stock_alert_on_variant_update`):**
   - Runs `AFTER UPDATE OF stock ON public.product_variants` inside an exception-safe `SECURITY DEFINER` block (`SET search_path = ''`).
   - Inserts `'low'` only when `OLD.stock > threshold AND NEW.stock <= threshold AND NEW.stock > 0`.
   - Inserts `'out'` only when `OLD.stock > 0 AND NEW.stock = 0`.
   - Uses `threshold = coalesce(product_variants.low_stock_threshold, stock_alert_settings.low_stock_threshold, 5)`.
   - Skips `[LOADTEST]%` products and never performs HTTP calls inside the checkout transaction.
2. **Asynchronous Delivery (`pg_net` Database Webhook -> `notify-stock-alert` Edge Function):**
   - Fires asynchronously **after commit** on `INSERT` into `public.stock_alerts`.
   - Verifies `x-webhook-secret` in constant time, skips rows already `'sent'` (idempotent on retries), caps delivery at 3 attempts, and dispatches via a swappable `StockAlertNotifier` (`telegram` default, `whatsapp`, or `console`).

---

## Option A (Default & Recommended First): Telegram Bot Setup

Telegram is free, instant, and requires no business verification.

1. Open Telegram and message **`@BotFather`**.
2. Send `/newbot`, choose a display name (e.g., `Store Stock Alerts`) and a username ending in `bot`.
3. Copy the HTTP API token (`123456789:AA...`) — this is your **`TELEGRAM_BOT_TOKEN`**.
4. Open a chat with your new bot and send `/start` (or add the bot to a private store-ops group and send a message).
5. Fetch your chat ID by visiting or running `curl` (replace `<TOKEN>`):
   ```bash
   curl -s "https://api.telegram.org/bot<TOKEN>/getUpdates"
   ```
6. Copy `result[0].message.chat.id` (e.g., `987654321` or `-1001234567890` for a group) — this is your **`TELEGRAM_CHAT_ID`**.

---

## Option B: WhatsApp Cloud API Setup (Meta Graph API `v23.0`)

> **Privacy boundary:** Never put the store owner's personal alert number in `spider_store_settings.whatsapp_number` — that column is publicly readable by storefront customers for checkout WhatsApp links. Always store the owner alert recipient exclusively in the **`OWNER_WHATSAPP_NUMBER`** Edge Function secret.

1. **Meta Business & Developer App:**
   - Sign in to [Meta for Developers](https://developers.facebook.com/), create a **Business** app linked to your Meta Business Portfolio, and add the **WhatsApp** product.
2. **Sender Number (`WHATSAPP_PHONE_NUMBER_ID`):**
   - Under **WhatsApp -> API Setup** (or **Phone Numbers** in WhatsApp Manager), register/select your business sender phone number and copy its **Phone number ID** (`WHATSAPP_PHONE_NUMBER_ID`).
3. **Approved `UTILITY` Message Template:**
   - Open **WhatsApp Manager -> Account tools -> Message templates -> Create template**.
   - Category: **`UTILITY`** · Name: **`low_stock_alert`** · Language: **`en_US`** (configurable via `WHATSAPP_TEMPLATE_NAME` / `WHATSAPP_TEMPLATE_LANG` if customized).
   - Body text (4 positional parameters `{{1}}`–`{{4}}`):
     ```text
     Inventory alert ({{1}}): {{2}} now has {{3}} unit(s) remaining (alert threshold: {{4}}).
     ```
   - Provide sample values (`LOW STOCK`, `Classic Tee (Black / M)`, `2`, `5`) and submit for Meta approval. Wait until status is **Approved** before switching `NOTIFIER=whatsapp`.
4. **Permanent System User Token (`WHATSAPP_TOKEN`):**
   - In **Meta Business Settings -> Users -> System Users**, create an Admin System User, assign your WhatsApp App + WhatsApp Business Account with **`whatsapp_business_messaging`** permission, and generate a permanent token (`WHATSAPP_TOKEN`).

---

## Secrets Reference Table

All secrets live **only** in Supabase Edge Function Vault (`supabase secrets set`). Never commit them to `.env`, Angular files, or database tables.

| Secret Name | Required When | Where It Comes From | Owner |
|---|---|---|---|
| `NOTIFIER` | Optional (default `telegram`) | Set to `telegram`, `whatsapp`, or `console` | DevOps / Developer |
| `WEBHOOK_SECRET` | **Always** | 32-byte random hex (`openssl rand -hex 32`), matched in Database Webhook header | DevOps / Developer |
| `TELEGRAM_BOT_TOKEN` | `NOTIFIER=telegram` | `@BotFather` `/newbot` token | Store Owner / Ops |
| `TELEGRAM_CHAT_ID` | `NOTIFIER=telegram` | Telegram `getUpdates` `chat.id` for owner DM or ops group | Store Owner |
| `WHATSAPP_TOKEN` | `NOTIFIER=whatsapp` | Meta Business System User permanent token (`whatsapp_business_messaging`) | Store Owner / Meta Admin |
| `WHATSAPP_PHONE_NUMBER_ID` | `NOTIFIER=whatsapp` | Meta WhatsApp Manager -> Phone Numbers -> Phone Number ID | Store Owner / Meta Admin |
| `OWNER_WHATSAPP_NUMBER` | `NOTIFIER=whatsapp` | Owner's private WhatsApp number in international digits (e.g., `2010XXXXXXXX`) | Store Owner |
| `WHATSAPP_TEMPLATE_NAME` | Optional (`low_stock_alert`) | Approved Meta `UTILITY` template name | Store Owner / Meta Admin |
| `WHATSAPP_TEMPLATE_LANG` | Optional (`en_US`) | Approved Meta template language code | Store Owner / Meta Admin |

---

## Deploy & Webhook Configuration (Staging First!)

1. **Apply migration on Staging SQL Editor:**
   - Review and run `supabase/migrations/20261201000500_low_stock_alerts.sql`.
   - Run `supabase/tests/stock_alerts_crossing.sql` in the Staging SQL Editor and verify all 6 `[PASS]` notices (ends with `ROLLBACK`).

2. **Set Edge Function secrets on Staging:**
   ```bash
   # Generate a strong shared webhook secret first: openssl rand -hex 32
   supabase secrets set --project-ref <STAGING_PROJECT_REF> \
     NOTIFIER=telegram \
     WEBHOOK_SECRET=<GENERATED_32_BYTE_HEX> \
     TELEGRAM_BOT_TOKEN=<BOTFATHER_TOKEN> \
     TELEGRAM_CHAT_ID=<OWNER_CHAT_ID>
   ```
   *(For WhatsApp later, set `NOTIFIER=whatsapp WHATSAPP_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=... OWNER_WHATSAPP_NUMBER=...`.)*

3. **Deploy the Edge Function (`--no-verify-jwt` so `pg_net` authenticates via `x-webhook-secret`):**
   ```bash
   supabase functions deploy notify-stock-alert --no-verify-jwt --project-ref <STAGING_PROJECT_REF>
   ```

4. **Create the Database Webhook in Supabase Dashboard (Staging):**
   - Go to **Database -> Webhooks -> Create a new hook** (enable Webhooks / `pg_net` if prompted).
   - **Name:** `notify_stock_alert_on_insert`
   - **Table:** `public.stock_alerts`
   - **Events:** Check **`Insert`** only (leave Update/Delete unchecked).
   - **Type:** **Supabase Edge Functions** -> select `notify-stock-alert` (`POST`, timeout `5000` ms).
   - **HTTP Headers:** Add custom header:
     - Header name: `x-webhook-secret`
     - Header value: `<exact WEBHOOK_SECRET value set in step 2>`

---

## End-to-End Staging Verification

1. Sign in as an admin on the staging storefront and open **`/admin/settings`** -> set **Global low-stock threshold** to `2` and click **Save alert threshold**.
2. Open **`/admin`** (`Products Dashboard`), pick a non-`[LOADTEST]` test product variant, set its stock to `3`, then lower stock to `2` (or place a 1-unit customer order).
3. Confirm:
   - Your Telegram chat (or WhatsApp recipient) receives `[LOW STOCK] <Product> (<Color> / <Size>)` within seconds.
   - Refreshing **`/admin`** -> **Recent stock alerts** shows the alert row with status **`sent`**.
   - Lowering stock from `2` to `1` sends **no** duplicate alert; lowering from `1` to `0` sends **`[OUT OF STOCK]`**.
   - Calling the function URL without `x-webhook-secret` returns `401 Unauthorized`.
4. **Only after all steps above pass on staging**, repeat the migration, secrets (using a **separate** production `WEBHOOK_SECRET`), function deploy, and webhook creation on production.
