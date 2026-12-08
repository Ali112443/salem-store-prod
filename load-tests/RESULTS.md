# Staging Concurrency & Load Test Results

> **Environment Disclaimer:** All tests target **STAGING** only (Supabase Nano / Free staging compute). Latency and throughput numbers are **not production-representative** and are used solely to verify concurrency correctness and spot missing indexes/lock bottlenecks.

## Prerequisites & Staging Setup Notes
1. Create `.env.staging` (gitignored via `.env.*`) with:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`)
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `STAGING_PROJECT_REF`
   - `PROD_PROJECT_REF` (optional extra safety guard)
2. Ensure migrations `20261201000100` and `20261201000200` are applied on STAGING.
3. **Fixture price vs `min_order_total`:** Initial staging runs rejected orders because a static fixture price (`100`) fell below staging `min_order_total` (`332`) once shipping/free-shipping rules were applied. `readStoreRuntimeSetup()` in `load-tests/fixtures.mjs` now reads `min_order_total`, `max_order_total`, `shipping_fee`, `free_shipping_threshold`, and active area `delivery_fee`, computing `fixturePrice = max(500, min_order_total + delivery_fee + margin)` while keeping order totals below `max_order_total`. `load.mjs` also runs a single happy-path preflight order before starting the VU ramp and aborts immediately on any config mismatch.
4. **Session cache file (`load-tests/.session-cache.json`):** `ensureLoadTestUsers()` caches user access/refresh tokens in `load-tests/.session-cache.json` (gitignored) and reuses valid sessions via `setSession()` with 60s retry backoff on rate limits. No sign-ins happen inside the load loop. Delete `.session-cache.json` after testing is complete.
5. **Temporary Supabase Auth rate-limit raise (MUST RESTORE):** Staging Auth sign-in rate limits were temporarily raised to allow initial seeding of the 50 `loadtest+NN@example.test` sessions. **Restore the Auth rate limit to its original production-safe value before go-live** (tracked in `docs/pre-sale-checklist.md`).

## Exact Commands to Run

```bash
# Test A: Concurrency correctness (10/10 scenarios)
node load-tests/correctness.mjs

# Test A + delete loadtest+NN@example.test users afterwards
node load-tests/correctness.mjs --cleanup

# Test B: Modest ramp (5 -> 10 -> 25 -> 50 VUs, 60s/stage; preflight + classified rejections)
node load-tests/load.mjs

# Quick smoke ramp (10s/stage)
node load-tests/load.mjs --stage-seconds=10
```

## Test A — Concurrency Correctness Matrix (10/10 PASS on Staging)

| ID | Scenario | Expected | Staging Run Status |
|---|---|---|---|
| CTRL | Positive control (happy path) | 1 order created, stock decremented by 1 | **PASS** |
| A1-10 | `stock=1`, 10 concurrent orders | 1 success, 9 `OUT_OF_STOCK:<id>`, stock = 0 | **PASS** |
| A1-50 | `stock=1`, 50 concurrent orders | 1 success, 49 `OUT_OF_STOCK:<id>`, stock = 0 | **PASS** |
| A2 | `stock=5`, 20 concurrent single-qty orders | 5 succeed, 15 `OUT_OF_STOCK:<id>`, stock = 0 | **PASS** |
| A3 | `stock=3`, 5 concurrent `qty=2` orders | 1 succeeds, 4 `OUT_OF_STOCK:<id>`, stock = 1 | **PASS** |
| A4 | Opposite item order (`A+B` vs `B+A`, 20 concurrent) + partial OOS rollback | 0 deadlocks (`40P01`), 20 succeed; OOS rolls back other variant & coupon redemption | **PASS** |
| A5 | Coupon `max_uses=1` (20 users) + `max_uses_per_user=1` (same user) | 1 redemption, `used_count=1`; 19 rejected | **PASS** |
| A6 | Same user + same `idempotency_key` (10 concurrent) | Exactly 1 order row, all return same `order.id` | **PASS** |
| A7 | Customer & admin cancel stock restoration | Stock restored once; second cancel rejected / no-op | **PASS** |
| CAPS | `max_pending_orders_per_user` / hourly cap | Rejects excess orders cleanly | **PASS** |

## Test B — Load Ramp (`5 -> 10 -> 25 -> 50` VUs, ~85% browse / ~15% checkout)

Rejections are classified separately and excluded from the 20% unexpected-error abort threshold:
- `cap_rejected`: `"Too many pending orders"`, `"Order rate limit exceeded"`
- `auth_throttled`: `"rate limit reached"` / HTTP `429`
- `expected_business`: `"OUT_OF_STOCK:"`, `"Coupon usage limit reached"`
- `unexpected`: all other errors (only these count toward the 20% abort threshold and the first-5 uniform config-error abort).

| Stage (VUs) | Req/s | Overall p50 (ms) | Overall p95 (ms) | Overall p99 (ms) | `create_order` p95 (ms) | Unexpected Error Rate (%) | Notes |
|---|---|---|---|---|---|---|---|
| 5 | — | — | — | — | — | — | Ready for staging run (`node load-tests/load.mjs`) |
| 10 | — | — | — | — | — | — | Ready for staging run |
| 25 | — | — | — | — | — | — | Ready for staging run |
| 50 | — | — | — | — | — | — | Ready for staging run |

## Bottleneck Hunt & Proposed Indexes
- Run `load-tests/bottleneck-queries.sql` in the Staging SQL Editor to capture `EXPLAIN (ANALYZE, BUFFERS)` and `pg_stat_activity` wait events.
- Proposed index migration (waiting for review, not applied): `supabase/migrations/20261201000300_load_test_proposed_indexes.sql` (`orders(user_id, status, payment_status)`, `coupon_redemptions(coupon_code, user_id)`, `orders(status, created_at desc)`).
