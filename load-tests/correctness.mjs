import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadStagingConfig } from './env.mjs';
import {
  buildShipping,
  cleanupLoadTestData,
  cleanupLoadTestUsers,
  createFixtureCoupon,
  createFixtureProduct,
  createServiceClient,
  ensureLoadTestUsers,
  readStoreRuntimeSetup,
} from './fixtures.mjs';

const cfg = loadStagingConfig();
const service = createServiceClient(cfg);
const shouldCleanupUsers = process.argv.includes('--cleanup');

async function callCreateOrder(userSession, items, setup, couponCode = null, idempotencyKey = crypto.randomUUID()) {
  const { data, error } = await userSession.client.rpc('create_order', {
    p_items: items,
    p_shipping: buildShipping(setup.areaCode, userSession.index),
    p_payment_method: setup.paymentMethod,
    p_coupon_code: couponCode,
    p_idempotency_key: idempotencyKey,
  });
  return { data, error };
}

async function getVariantStock(variantId) {
  const { data, error } = await service.from('product_variants').select('stock').eq('id', variantId).single();
  if (error) throw new Error(`getVariantStock(${variantId}) failed: ${error.message}`);
  return Number(data.stock);
}

const results = [];
function record(id, name, fn) {
  return fn()
    .then(() => {
      results.push({ id, name, status: 'PASS' });
      console.log(`[PASS] ${id}: ${name}`);
    })
    .catch((err) => {
      results.push({ id, name, status: 'FAIL', error: err.message });
      console.error(`[FAIL] ${id}: ${name} -> ${err.message}`);
    });
}

async function main() {
  console.log(`Running correctness concurrency suite against STAGING (${cfg.stagingRef})...`);
  await cleanupLoadTestData(service);
  const setup = await readStoreRuntimeSetup(service);
  const users = await ensureLoadTestUsers(service, cfg, 50);
  const makeFixture = (opts) => createFixtureProduct(service, { price: setup.fixturePrice, ...opts });

  // Positive control: happy-path order succeeds
  await record('CTRL', 'Positive control happy-path order succeeds', async () => {
    const fx = await makeFixture({ name: 'CTRL-Tee', stock: 2 });
    const res = await callCreateOrder(users[0], [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup);
    assert.equal(res.error, null, res.error?.message);
    assert.ok(res.data?.id, 'Expected created order id');
    assert.equal(await getVariantStock(fx.variantId), 1);
    await cleanupLoadTestData(service);
  });

  // A1: stock = 1, 10 then 50 concurrent orders
  for (const concurrency of [10, 50]) {
    await record(`A1-${concurrency}`, `stock=1 with ${concurrency} concurrent orders -> exactly 1 succeeds`, async () => {
      const fx = await makeFixture({ name: `A1-${concurrency}`, stock: 1 });
      const calls = users.slice(0, concurrency).map((u) =>
        callCreateOrder(u, [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup),
      );
      const settled = await Promise.all(calls);
      const successes = settled.filter((r) => !r.error);
      const failures = settled.filter((r) => r.error);
      assert.equal(successes.length, 1, `Expected 1 success, got ${successes.length}`);
      assert.equal(failures.length, concurrency - 1);
      for (const f of failures) {
        assert.match(f.error.message, new RegExp(`OUT_OF_STOCK:${fx.variantId}`));
      }
      assert.equal(await getVariantStock(fx.variantId), 0);
      await cleanupLoadTestData(service);
    });
  }

  // A2: stock = 5, 20 concurrent single-qty orders
  await record('A2', 'stock=5 with 20 concurrent orders -> exactly 5 succeed, final stock 0', async () => {
    const fx = await makeFixture({ name: 'A2', stock: 5 });
    const settled = await Promise.all(
      users.slice(0, 20).map((u) =>
        callCreateOrder(u, [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup),
      ),
    );
    assert.equal(settled.filter((r) => !r.error).length, 5);
    assert.equal(settled.filter((r) => r.error && r.error.message.includes(`OUT_OF_STOCK:${fx.variantId}`)).length, 15);
    assert.equal(await getVariantStock(fx.variantId), 0);
    await cleanupLoadTestData(service);
  });

  // A3: stock = 3, 5 concurrent orders of qty 2 -> 1 succeeds, final stock 1
  await record('A3', 'stock=3 with 5 concurrent qty=2 orders -> 1 succeeds, final stock 1', async () => {
    const fx = await makeFixture({ name: 'A3', stock: 3 });
    const settled = await Promise.all(
      users.slice(0, 5).map((u) =>
        callCreateOrder(u, [{ product_id: fx.productId, quantity: 2, size: fx.size, color: fx.color }], setup),
      ),
    );
    assert.equal(settled.filter((r) => !r.error).length, 1);
    assert.equal(settled.filter((r) => r.error && r.error.message.includes(`OUT_OF_STOCK:${fx.variantId}`)).length, 4);
    assert.equal(await getVariantStock(fx.variantId), 1);
    await cleanupLoadTestData(service);
  });

  // A4: Multi-item carts in opposite order (A+B vs B+A), plus partial-OOS rollback
  await record('A4', 'Opposite item order (A+B vs B+A) has no deadlock + OOS rolls back whole order & coupon', async () => {
    const fxA = await makeFixture({ name: 'A4-A', stock: 50 });
    const fxB = await makeFixture({ name: 'A4-B', stock: 50 });
    const settled = await Promise.all(
      users.slice(0, 20).map((u, idx) => {
        const lineA = { product_id: fxA.productId, quantity: 1, size: fxA.size, color: fxA.color };
        const lineB = { product_id: fxB.productId, quantity: 1, size: fxB.size, color: fxB.color };
        return callCreateOrder(u, idx % 2 === 0 ? [lineA, lineB] : [lineB, lineA], setup);
      }),
    );
    const deadlocks = settled.filter((r) => r.error?.code === '40P01');
    assert.equal(deadlocks.length, 0, 'Detected deadlock 40P01');
    assert.equal(settled.filter((r) => !r.error).length, 20);
    assert.equal(await getVariantStock(fxA.variantId), 30);
    assert.equal(await getVariantStock(fxB.variantId), 30);

    // Now test rollback when one line is out of stock (even with a valid coupon)
    const fxZero = await makeFixture({ name: 'A4-Zero', stock: 0 });
    const coupon = await createFixtureCoupon(service, { suffix: 'A4_ROLLBACK', maxUses: 5, maxUsesPerUser: 1 });
    const failRes = await callCreateOrder(
      users[20],
      [
        { product_id: fxA.productId, quantity: 2, size: fxA.size, color: fxA.color },
        { product_id: fxZero.productId, quantity: 1, size: fxZero.size, color: fxZero.color },
      ],
      setup,
      coupon,
    );
    assert.ok(failRes.error, 'Expected failure when one line is OOS');
    assert.match(failRes.error.message, new RegExp(`OUT_OF_STOCK:${fxZero.variantId}`));
    assert.equal(await getVariantStock(fxA.variantId), 30, 'Other variant stock must remain unchanged after rollback');
    const { count: redemptionCount } = await service
      .from('coupon_redemptions')
      .select('*', { count: 'exact', head: true })
      .eq('coupon_code', coupon);
    assert.equal(redemptionCount, 0, 'No coupon redemption should be recorded on rollback');
    await cleanupLoadTestData(service);
  });

  // A5: Coupon concurrency (max_uses=1, 20 users) + max_uses_per_user=1 same user
  await record('A5', 'Coupon max_uses=1 (20 users) & max_uses_per_user=1 (same user)', async () => {
    const fx = await makeFixture({ name: 'A5', stock: 50 });
    const coupon = await createFixtureCoupon(service, { suffix: 'A5_GLOBAL1', maxUses: 1, maxUsesPerUser: 1 });
    const settled = await Promise.all(
      users.slice(0, 20).map((u) =>
        callCreateOrder(u, [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup, coupon),
      ),
    );
    assert.equal(settled.filter((r) => !r.error).length, 1);
    assert.equal(settled.filter((r) => r.error?.message.includes('Coupon usage limit reached')).length, 19);

    const { data: couponRow } = await service.from('spider_store_coupons').select('used_count').eq('code', coupon).single();
    assert.equal(couponRow.used_count, 1);

    const perUserCoupon = await createFixtureCoupon(service, { suffix: 'A5_PERUSER1', maxUses: 10, maxUsesPerUser: 1 });
    const sameUserSettled = await Promise.all([
      callCreateOrder(users[25], [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup, perUserCoupon),
      callCreateOrder(users[25], [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup, perUserCoupon),
    ]);
    assert.equal(sameUserSettled.filter((r) => !r.error).length, 1);
    assert.equal(sameUserSettled.filter((r) => r.error).length, 1);
    await cleanupLoadTestData(service);
  });

  // A6: Same user + same idempotency_key, 10 concurrent calls -> 1 order, same order id
  await record('A6', 'Same user + same idempotency_key (10 concurrent calls) -> 1 order', async () => {
    const fx = await makeFixture({ name: 'A6', stock: 10 });
    const key = crypto.randomUUID();
    const settled = await Promise.all(
      Array.from({ length: 10 }, () =>
        callCreateOrder(users[30], [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup, null, key),
      ),
    );
    const ids = new Set(settled.map((r) => {
      assert.equal(r.error, null, r.error?.message);
      return r.data.id;
    }));
    assert.equal(ids.size, 1);
    assert.equal(await getVariantStock(fx.variantId), 9);
    await cleanupLoadTestData(service);
  });

  // A7: Cancellation restores stock exactly once (customer cancel & admin cancel)
  await record('A7', 'Customer and admin cancel restore stock exactly once', async () => {
    const fx = await makeFixture({ name: 'A7', stock: 10 });
    const o1 = await callCreateOrder(users[31], [{ product_id: fx.productId, quantity: 2, size: fx.size, color: fx.color }], setup);
    assert.equal(o1.error, null, o1.error?.message);
    assert.equal(await getVariantStock(fx.variantId), 8);

    const c1 = await users[31].client.rpc('cancel_own_order', { p_order_id: o1.data.id });
    assert.equal(c1.error, null, c1.error?.message);
    assert.equal(await getVariantStock(fx.variantId), 10);

    // Second cancel must fail and never restore stock again
    const c2 = await users[31].client.rpc('cancel_own_order', { p_order_id: o1.data.id });
    assert.ok(c2.error, 'Second customer cancel must be rejected');
    assert.equal(await getVariantStock(fx.variantId), 10);

    // Admin cancel via service role (simulating admin update) restores once; second update blocked by trigger
    const o2 = await callCreateOrder(users[32], [{ product_id: fx.productId, quantity: 2, size: fx.size, color: fx.color }], setup);
    assert.equal(o2.error, null, o2.error?.message);
    assert.equal(await getVariantStock(fx.variantId), 8);
    const a1 = await service.from('orders').update({ status: 'Cancelled' }).eq('id', o2.data.id);
    assert.equal(a1.error, null, a1.error?.message);
    assert.equal(await getVariantStock(fx.variantId), 10);
    const a2 = await service.from('orders').update({ status: 'Cancelled', stock_deducted: false }).eq('id', o2.data.id);
    assert.equal(await getVariantStock(fx.variantId), 10);
    await cleanupLoadTestData(service);
  });

  // Rate-limit / pending-order cap test (proves caps reject cleanly)
  await record('CAPS', 'Per-user pending/hourly order cap rejects excess orders cleanly', async () => {
    const fx = await makeFixture({ name: 'CAPS', stock: 100 });
    const capUser = users[35];
    const limit = Math.min(setup.maxPendingPerUser, setup.maxHourlyPerUser);
    for (let i = 0; i < limit; i += 1) {
      const ok = await callCreateOrder(capUser, [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup);
      assert.equal(ok.error, null, ok.error?.message);
    }
    const rejected = await callCreateOrder(capUser, [{ product_id: fx.productId, quantity: 1, size: fx.size, color: fx.color }], setup);
    assert.ok(rejected.error, 'Expected cap rejection after reaching limit');
    assert.match(rejected.error.message, /Too many pending orders|Order rate limit exceeded/i);
    await cleanupLoadTestData(service);
  });

  if (shouldCleanupUsers) {
    const removed = await cleanupLoadTestUsers(service);
    console.log(`Cleaned up ${removed} loadtest users.`);
  }

  console.table(results);
  const failed = results.filter((r) => r.status === 'FAIL').length;
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await cleanupLoadTestData(service).catch(() => {});
  process.exit(1);
});
