/**
 * Stock race test: N simultaneous create_order calls for ONE variant with stock = 1.
 * Asserts exactly one order succeeds, the rest fail with OUT_OF_STOCK:<variantId>, stock ends at 0
 * (never negative), and cancelling the winning order restores exactly 1 unit (even if two cancels race).
 *
 * LOCAL OR STAGING ONLY. It creates users, products and orders. It refuses to run against production.
 *
 *   cd e2e
 *   # local stack (`supabase start`), or a staging project:
 *   STOCK_RACE_SUPABASE_URL=http://127.0.0.1:54321 \
 *   STOCK_RACE_ANON_KEY=... STOCK_RACE_SERVICE_ROLE_KEY=... \
 *   npx playwright test -c concurrency.config.ts
 *
 *   # staging: also set STAGING_PROJECT_REF=<ref>; the URL must contain it.
 *
 * Re-uses the existing staging fixtures in ../load-tests/fixtures.mjs (loadtest+NN@example.test users,
 * [LOADTEST]-tagged products/orders, cleanupLoadTestData()).
 */
import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** ../load-tests/fixtures.mjs, loaded only after the production guard has passed (it is ESM-only). */
let fx: any;

/** Production project ref. Hard-coded so a missing PROD_PROJECT_REF can never let this run on prod. */
const PRODUCTION_REFS = ['isatwxkifuinzxykczoz', process.env.PROD_PROJECT_REF].filter(Boolean) as string[];
const CONCURRENCY_LEVELS = [2, 5, 10];

const url = (process.env.STOCK_RACE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const anonKey = (process.env.STOCK_RACE_ANON_KEY ?? '').trim();
const serviceRoleKey = (process.env.STOCK_RACE_SERVICE_ROLE_KEY ?? '').trim();
const stagingRef = (process.env.STAGING_PROJECT_REF ?? '').trim();

function assertSafeTarget(): void {
  if (PRODUCTION_REFS.some((ref) => url.includes(ref))) {
    throw new Error('REFUSING TO RUN: target is the PRODUCTION Supabase project. Local/staging only.');
  }
  const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url);
  const isStaging = !!stagingRef && url.startsWith(`https://${stagingRef}.supabase.co`);
  if (!isLocal && !isStaging) {
    throw new Error('REFUSING TO RUN: STOCK_RACE_SUPABASE_URL must be a local stack or contain STAGING_PROJECT_REF.');
  }
}

test.describe.configure({ mode: 'serial' });

test.describe('create_order stock race (stock = 1)', () => {
  test.skip(!url || !anonKey || !serviceRoleKey, 'Set STOCK_RACE_SUPABASE_URL / _ANON_KEY / _SERVICE_ROLE_KEY');

  // Shared state for the serial tests below.
  let service: any;
  let users: any[];
  let setup: any;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    assertSafeTarget();
    fx = await import(pathToFileURL(resolve(__dirname, '../../load-tests/fixtures.mjs')).href);
    const cfg = { url, anonKey, serviceRoleKey, testPassword: process.env.LOADTEST_USER_PASSWORD || 'LoadTest!2026#Staging' };
    service = fx.createServiceClient(cfg);
    await fx.cleanupLoadTestData(service);
    setup = await fx.readStoreRuntimeSetup(service);
    // Separate users: create_order serializes and rate-limits per user, so one user can't race itself.
    users = await fx.ensureLoadTestUsers(service, cfg, Math.max(...CONCURRENCY_LEVELS));
  });

  test.afterAll(async () => {
    if (service) await fx.cleanupLoadTestData(service);
  });

  async function stockOf(variantId: number): Promise<number> {
    const { data, error } = await service.from('product_variants').select('stock').eq('id', variantId).single();
    if (error) throw new Error(error.message);
    return Number(data.stock);
  }

  for (const n of CONCURRENCY_LEVELS) {
    test(`${n} simultaneous orders -> exactly 1 succeeds, stock 1 -> 0, cancel restores exactly 1`, async () => {
      const product = await fx.createFixtureProduct(service, { name: `RACE-${n}-${Date.now()}`, price: setup.fixturePrice, stock: 1 });
      const line = [{ product_id: product.productId, quantity: 1, size: product.size, color: product.color }];

      // Fire all RPCs at once (no await between them).
      const settled = await Promise.all(
        users.slice(0, n).map((u) =>
          u.client.rpc('create_order', {
            p_items: line,
            p_shipping: fx.buildShipping(setup.areaCode, u.index),
            p_payment_method: setup.paymentMethod,
            p_coupon_code: null,
            p_idempotency_key: crypto.randomUUID(),
          }),
        ),
      );

      const winners = settled.filter((r) => !r.error);
      const losers = settled.filter((r) => r.error);
      expect(winners, `errors: ${losers.map((l) => l.error.message).join(' | ')}`).toHaveLength(1);
      expect(losers).toHaveLength(n - 1);
      for (const l of losers) expect(l.error.message).toContain(`OUT_OF_STOCK:${product.variantId}`);
      expect(await stockOf(product.variantId)).toBe(0);

      // Exactly one persisted order references this variant.
      const { data: orders, error } = await service
        .from('orders')
        .select('id,stock_deducted,lines')
        .ilike('shipping->>notes', '%[LOADTEST]%')
        .contains('lines', [{ variant_id: product.variantId }]);
      expect(error).toBeNull();
      expect(orders).toHaveLength(1);
      expect(orders[0].stock_deducted).toBe(true);

      // Cancellation (as admin/service would) restores stock exactly once, even with two racing cancels.
      const winnerId = winners[0].data.id;
      await Promise.all([0, 1].map(() => service.from('orders').update({ status: 'Cancelled' }).eq('id', winnerId).eq('status', 'Processing')));
      expect(await stockOf(product.variantId)).toBe(1);
      const { data: cancelled } = await service.from('orders').select('status,payment_status,stock_deducted').eq('id', winnerId).single();
      expect(cancelled).toMatchObject({ status: 'Cancelled', stock_deducted: false });
    });
  }
});
