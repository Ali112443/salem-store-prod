# Stock fixes: report (2026-12-14)

Branch **`perf-fixes`**, not pushed. **No SQL was run against production.** Migrations are written, not applied.

| Commit | What |
|---|---|
| `479dc4f` | test+migration: stock race checks and admin compare-and-set (`20261214000300` + rollback, Playwright race test) |
| `190e82b` | feat(admin): race-safe stock editor (compare-and-set + "Adjust (+/−)") |
| *this commit* | Stock-holding gaps: unpaid expiry pre-check, failed-payment choice, returns/restock (`20261214000400` + rollback) |

---

## A) Unpaid orders hold stock forever

**What `expire_unpaid_orders()` does** (live definition = `supabase/baseline/00_baseline.sql:1176`, same as `migrations/20261129000200`):

```sql
update public.orders set status = 'Cancelled'
where status = 'Processing'
  and payment_status = 'pending'
  and payment_method in ('instapay', 'vodafone_cash')
  and created_at < now() - make_interval(mins => <spider_store_settings.unpaid_order_expiry_minutes>)
```

- **Touches only:** open (`Processing`) orders, paid by **InstaPay or Vodafone Cash**, whose payment is still **`pending`**, older than the window.
- **Never touches:** cash-on-delivery (excluded by `payment_method in (...)`), `confirmed` payments (excluded by `payment_status = 'pending'`), already `failed` payments, and Shipped/Delivered/Cancelled orders. ✅ Confirmed from the code.
- Setting `status = 'Cancelled'` fires `enforce_order_transitions()`, which sets `payment_status` pending → `failed`, adds each line's quantity back **once**, and clears `stock_deducted`.
- **Window:** `spider_store_settings.unpaid_order_expiry_minutes`, default **1440 (24 h)**, allowed 15–43,200. This is **already a store setting**, editable in **Admin → Settings → "Unpaid order expiry (minutes)"**. The `1440` inside the function is only a fallback if the settings row is missing. So A3 needed **no code or migration change**.
- **Why it never runs today:** `pg_cron` is not installed on production (seen in the earlier read-only review), so the job was never scheduled.

### Enable it (step by step)
1. **Review first (read-only):** Supabase Dashboard → **SQL Editor** → paste `supabase/bootstrap/preview-expire-unpaid.sql` → Run. It lists exactly the orders the job **would** cancel right now (same WHERE clause and setting), with age in hours and units to restock. It is `SELECT` only.
   - If anything in that list must *not* be cancelled, mark its payment received (Admin → Orders) or extend the window in Admin → Settings first.
2. **Enable pg_cron:** Dashboard → **Integrations → Cron** → *Enable* (older UI: **Database → Extensions** → search `pg_cron` → toggle on, schema `extensions`/default).
3. **Schedule the job:** SQL Editor → paste `supabase/bootstrap/cron-expire-unpaid.sql` → Run. It refuses to run if pg_cron is missing, replaces an existing job of the same name, and schedules `select public.expire_unpaid_orders();` **every 15 minutes**. The last statement shows the job row (`active = true`).
4. **Check after ~15 min:** Integrations → Cron → *spider-expire-unpaid-orders* → run history, or
   `select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname='spider-expire-unpaid-orders') order by start_time desc limit 5;`
5. **To stop it:** `select cron.unschedule('spider-expire-unpaid-orders');`

---

## B) Failed payment should free the stock

**How it worked before:**
- The admin UI had **no "payment failed" action at all**. Admin → Orders offered "Mark payment received", "Mark shipped", "Cancel order" and "Mark delivered".
- A direct `payment_status = 'failed'` update (SQL, or a future button) keeps the order `Processing` and **keeps the stock reserved**. The trigger allows `failed → confirmed` later, so this is a legitimate "payment may still arrive" state.
- Only `status → Cancelled` restocks, via `enforce_order_transitions()`, exactly once (`stock_deducted` flag, and Processing → Cancelled is one-way).

**Behaviour now** (your preference, implemented):
- New **"Mark payment failed"** button, shown only for `Processing` orders whose payment is `pending`. It opens an inline dialog: **"Payment failed. Cancel this order and return stock?"**
  - **Yes, cancel & return stock** sends **one** update: `status = 'Cancelled'`. The existing trigger then sets payment `failed` and restocks exactly once.
  - **No, only mark payment failed** sends `payment_status = 'failed'`. The order stays open and stock stays reserved; the payment can still be confirmed later.
  - **Back** does nothing.
- Nothing happens automatically, and nothing is sent until the admin picks an option.
- Orders that are `Processing` with a `failed` payment now show the note *"Payment failed, but this order still reserves its stock. Use "Cancel order" to return it to stock."*
- **No migration needed** for B (it uses existing transitions).

---

## C) Returns after Shipped / Delivered

**Migration `20261214000400_order_returns_restock.sql`** (not applied):
- **`public.order_returns`**: `order_id` **PRIMARY KEY** (references orders), `reason` (3–500 characters), `restocked_lines` (what was added back, with `stock_after`), `created_by`, `created_at`. RLS is on; admins can read; nobody can write directly (only the RPC).
- **`public.admin_return_restock_order(p_order_id, p_reason)`**: `SECURITY DEFINER`, admin only (`is_admin()`).
  - Locks the order row (`FOR UPDATE`). If it was **already returned it returns the existing row without touching stock** (idempotent; two concurrent clicks restock once).
  - Allows only `Shipped`/`Delivered` orders whose stock was deducted.
  - Sums quantities per variant (same mapping as the cancel trigger), adds them back in variant-id order, then inserts the `order_returns` row and an **`admin_audit_log` row** (`table_name = 'order_returns'`). Each variant change is also logged by the existing variant audit trigger.
  - The order's status is **not** changed (there is no "Returned" status).
- **Deviation from "flag column":** the once-only flag is the `order_returns` primary key rather than a new column on `orders`. A new `orders` column would require rewriting `enforce_order_transitions()`, which blocks any change to orders other than status/payment fields; that trigger guards money and stock. The guarantee is the same: one return per order, enforced by the database. Say if you still want a column on `orders` and I'll write the trigger change as its own migration.

**UI** (Admin → Orders):
- **"Return / restock"** on Shipped/Delivered orders that weren't returned yet.
- The confirmation lists **exactly** what will be added back (`+2 Product X (1kg · Chocolate)`, merged per variant like the RPC) and requires a reason.
- After success the order shows *"Returned & restocked on <date>: <reason>"* and the button disappears.
- If the migration isn't applied yet: *"Returns migration not applied yet (20261214000400). Nothing was changed."* Loading return records also tolerates the missing table, so the orders page keeps working before the migration.

---

## Files touched (this commit)

| File | Change |
|---|---|
| `supabase/migrations/20261214000400_order_returns_restock.sql` | **new**: table + RPC |
| `supabase/migrations/rollback/20261214000400_order_returns_restock_rollback.sql` | **new** |
| `supabase/bootstrap/preview-expire-unpaid.sql` | **new**: read-only pre-check |
| `src/app/orders/order-admin-actions.ts` | **new**: pure rules (failed-payment choice, returnability, restock preview, error messages) |
| `src/app/orders/order-admin-actions.spec.ts` | **new**: 14 tests |
| `src/app/orders/orders.ts` / `orders.html` / `orders.css` | failed-payment dialog, return panel, notes |
| `src/app/store.service.ts` | `orderReturns` signal, `loadOrderReturns()`, `returnRestockOrder()` |
| `stock-fixes-report.md` | this report |

## Verification
- `npm run typecheck`: clean. Unit tests: **77/77** (vitest, including 10 stock-editor and 14 order-action tests); rule tests: **15/15**.
- `npm run build`: OK. Initial JS 499.50 kB raw / 123.17 kB transfer (+2.5 kB vs before this commit; the orders chunk is lazy, 35 kB).
- Playwright storefront suite against a **local `wrangler dev` preview** (not production): **23 passed, 1 skipped** (signed-in checkout needs credentials). The suite has no admin login, so the new admin panels are covered by unit tests only; see the manual tests below.
- All new SQL files **parse** with the Postgres parser (libpg_query 17). PL/pgSQL function bodies are only checked when the functions are created, so run the migrations on **staging** first.

---

## Needs my action ✅

**Deploy order: database first, then the app.** The app is safe either way: before the migrations it shows "migration not applied yet" and writes nothing. But the stock editor and returns only *work* once the migrations exist.

1. [ ] **Staging:** apply `20261214000300_admin_variant_stock_compare_and_set.sql`, then `20261214000400_order_returns_restock.sql`. Optionally run `cd e2e && npx playwright test -c concurrency.config.ts` with staging env vars.
2. [ ] **Production:** apply the same two migrations, in that order (SQL Editor or `supabase db push`).
3. [ ] **Deploy the app** (`perf-fixes` → main → Workers build).
4. [ ] **Unpaid expiry:** run `supabase/bootstrap/preview-expire-unpaid.sql` (read-only) and review the list, then enable pg_cron, then run `supabase/bootstrap/cron-expire-unpaid.sql` (section A).
5. [ ] **Manual admin tests** (production or staging, with an admin account):
   - Stock editor: change a value and save; then edit with a stale value (change the same variant in a second tab first) → "Stock changed while you were editing (now N)…", and the input shows N.
   - Adjust (+/−): Received +3 and Damaged −1 work; Damaged greater than the stock is blocked with a message.
   - On a test order with pending InstaPay: "Mark payment failed" → **No** (payment failed, stock unchanged) → "Mark payment received" still possible. On another: **Yes** → Cancelled, stock back.
   - On a Delivered test order: "Return / restock" → preview quantities match the order → reason → confirm → stock increases by exactly those quantities; clicking again isn't possible; `admin_audit_log` has an `order_returns` row.

## Rollback

| Part | Rollback |
|---|---|
| Returns (C) | Run `supabase/migrations/rollback/20261214000400_order_returns_restock_rollback.sql` (drops the RPC; keeps `order_returns` history; already-restocked units stay). App: the button then shows "Returns migration not applied yet". To remove the UI: `git revert <this commit>`. |
| Failed-payment choice (B) | App only: `git revert <this commit>` (or restore `src/app/orders/*` and `src/app/store.service.ts` from `190e82b`). No DB change. |
| Unpaid expiry (A) | `select cron.unschedule('spider-expire-unpaid-orders');` (orders already cancelled stay cancelled; their stock was restored). |
| Stock editor CAS | `git revert 190e82b`, deploy, **then** run `rollback/20261214000300_..._rollback.sql`. Reverting the app first matters, otherwise admin stock edits fail. |
