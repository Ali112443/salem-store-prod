import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { loadStagingConfig } from './env.mjs';
import {
  buildShipping,
  cleanupLoadTestData,
  cleanupLoadTestUsers,
  createAnonClient,
  createFixtureProduct,
  createServiceClient,
  ensureLoadTestUsers,
  readStoreRuntimeSetup,
} from './fixtures.mjs';

const cfg = loadStagingConfig();
const service = createServiceClient(cfg);
const anon = createAnonClient(cfg);
const shouldCleanupUsers = process.argv.includes('--cleanup');

const stageArg = process.argv.find((a) => a.startsWith('--stage-seconds='));
const STAGE_SECONDS = stageArg ? Math.max(5, Number(stageArg.split('=')[1]) || 60) : 60;
const STAGES = [5, 10, 25, 50];
const ABORT_ERROR_RATE = 0.2;
const EARLY_CONFIG_ABORT_COUNT = 5;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(1));
}

export function classifyRejection(error) {
  const msg = String(error?.message ?? error ?? '');
  const code = String(error?.code ?? error?.status ?? '');
  if (/Too many pending orders|Order rate limit exceeded/i.test(msg)) {
    return { category: 'cap_rejected', message: msg };
  }
  if (code === '429' || /rate limit reached|too many requests/i.test(msg)) {
    return { category: 'auth_throttled', message: msg };
  }
  if (/OUT_OF_STOCK:|Coupon usage limit reached/i.test(msg)) {
    return { category: 'expected_business', message: msg };
  }
  return { category: 'unexpected', message: msg || code || 'unknown_error', code };
}

function summarize(latencies, totalSeconds, unexpectedErrors, counts) {
  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    requests: sorted.length,
    rps: Number((sorted.length / Math.max(0.1, totalSeconds)).toFixed(2)),
    unexpectedErrors,
    capRejected: counts.cap_rejected,
    authThrottled: counts.auth_throttled,
    expectedBusiness: counts.expected_business,
    unexpectedErrorRatePct: Number(((unexpectedErrors / Math.max(1, sorted.length)) * 100).toFixed(2)),
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
  };
}

async function runBrowsingOp(sampleProductId) {
  const roll = Math.random();
  if (roll < 0.35) {
    return anon.from('products').select('id,name,category,price,image,active').eq('active', true).order('id', { ascending: false }).limit(24);
  }
  if (roll < 0.6) {
    return anon.from('products').select('id,name,category,price,description,colors,sizes').eq('id', sampleProductId).maybeSingle();
  }
  if (roll < 0.85) {
    return anon.from('product_variant_availability').select('id,product_id,size,color,active,available').eq('product_id', sampleProductId);
  }
  return anon.from('spider_store_settings').select('id,store_name,currency_code,payment_methods,shipping_fee,free_shipping_threshold').eq('id', 1).single();
}

async function runPreflight(user, fixture, setup) {
  console.log(
    `Running preflight order (price=${fixture.price}, min_order_total=${setup.minOrderTotal}, max_order_total=${setup.maxOrderTotal}, delivery_fee=${setup.deliveryFee})...`,
  );
  const { data, error } = await user.client.rpc('create_order', {
    p_items: [{ product_id: fixture.productId, quantity: 1, size: fixture.size, color: fixture.color }],
    p_shipping: buildShipping(setup.areaCode, user.index),
    p_payment_method: setup.paymentMethod,
    p_coupon_code: null,
    p_idempotency_key: crypto.randomUUID(),
  });
  if (error || !data?.id) {
    console.error(`PREFLIGHT FAILED — aborting before load ramp. Exact error: ${error?.message ?? JSON.stringify(error ?? data)}`);
    await cleanupLoadTestData(service).catch(() => {});
    process.exit(1);
  }
  // Remove preflight order & restore stock so user[0] starts the ramp with clean pending/hourly counters.
  await service.from('orders').delete().eq('id', data.id);
  await service.from('product_variants').update({ stock: fixture.stock }).eq('id', fixture.variantId);
  console.log(`Preflight order #${data.id} succeeded (total=${data.total}). Starting ramp...`);
}

async function runStage(vuCount, durationSeconds, users, fixture, setup) {
  const allLatencies = [];
  const createOrderLatencies = [];
  const errorsByType = {};
  const counts = {
    ok: 0,
    cap_rejected: 0,
    auth_throttled: 0,
    expected_business: 0,
    unexpected: 0,
  };
  const firstOutcomes = [];
  const firstOrderOutcomes = [];
  const endTime = Date.now() + durationSeconds * 1000;
  let aborted = false;
  let abortReason = null;

  const checkUniformEarlyFailure = (outcomes, scopeLabel) => {
    if (outcomes.length !== EARLY_CONFIG_ABORT_COUNT) return;
    if (outcomes.every((o) => o.category === 'unexpected' && o.message === outcomes[0].message)) {
      aborted = true;
      abortReason = `Early config-error abort (${scopeLabel}): first ${EARLY_CONFIG_ABORT_COUNT} requests failed with "${outcomes[0].message}"`;
    }
  };

  const recordOutcome = (source, error, isCheckout) => {
    if (!error) {
      counts.ok += 1;
      if (firstOutcomes.length < EARLY_CONFIG_ABORT_COUNT) firstOutcomes.push({ category: 'ok', message: '' });
      if (isCheckout && firstOrderOutcomes.length < EARLY_CONFIG_ABORT_COUNT) {
        firstOrderOutcomes.push({ category: 'ok', message: '' });
      }
      return;
    }

    const classified = classifyRejection(error);
    counts[classified.category] += 1;

    if (classified.category === 'unexpected') {
      const key = `${source}:${classified.code || classified.message.slice(0, 60)}`;
      errorsByType[key] = (errorsByType[key] ?? 0) + 1;
    }

    if (firstOutcomes.length < EARLY_CONFIG_ABORT_COUNT) {
      firstOutcomes.push(classified);
      checkUniformEarlyFailure(firstOutcomes, 'all requests');
    }
    if (isCheckout && firstOrderOutcomes.length < EARLY_CONFIG_ABORT_COUNT) {
      firstOrderOutcomes.push(classified);
      checkUniformEarlyFailure(firstOrderOutcomes, 'create_order');
    }
  };

  async function worker(vuIndex) {
    const user = users[vuIndex % users.length];
    while (!aborted && Date.now() < endTime) {
      const isCheckout = Math.random() < 0.15;
      const t0 = performance.now();
      try {
        if (isCheckout) {
          const { error } = await user.client.rpc('create_order', {
            p_items: [{ product_id: fixture.productId, quantity: 1, size: fixture.size, color: fixture.color }],
            p_shipping: buildShipping(setup.areaCode, user.index),
            p_payment_method: setup.paymentMethod,
            p_coupon_code: null,
            p_idempotency_key: crypto.randomUUID(),
          });
          const elapsed = performance.now() - t0;
          allLatencies.push(elapsed);
          createOrderLatencies.push(elapsed);
          recordOutcome('create_order', error, true);
        } else {
          const { error } = await runBrowsingOp(fixture.productId);
          allLatencies.push(performance.now() - t0);
          recordOutcome('browse', error, false);
        }
      } catch (err) {
        allLatencies.push(performance.now() - t0);
        recordOutcome('network', err, isCheckout);
      }

      if (!aborted && allLatencies.length >= 25 && counts.unexpected / allLatencies.length > ABORT_ERROR_RATE) {
        aborted = true;
        abortReason = `Unexpected error rate exceeded ${ABORT_ERROR_RATE * 100}% (${counts.unexpected}/${allLatencies.length})`;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  const start = performance.now();
  await Promise.all(Array.from({ length: vuCount }, (_, i) => worker(i)));
  const elapsedSec = (performance.now() - start) / 1000;

  const outcomeRows = [
    { classification: 'ok', count: counts.ok, excludedFromAbortThreshold: true },
    { classification: 'cap_rejected', count: counts.cap_rejected, excludedFromAbortThreshold: true },
    { classification: 'auth_throttled', count: counts.auth_throttled, excludedFromAbortThreshold: true },
    { classification: 'expected_business', count: counts.expected_business, excludedFromAbortThreshold: true },
    { classification: 'unexpected', count: counts.unexpected, excludedFromAbortThreshold: false },
  ];

  console.log(`\nStage ${vuCount} VUs outcome classification:`);
  console.table(outcomeRows);

  return {
    vuCount,
    aborted,
    abortReason,
    overall: summarize(allLatencies, elapsedSec, counts.unexpected, counts),
    createOrder: summarize(createOrderLatencies, elapsedSec, 0, {
      cap_rejected: counts.cap_rejected,
      auth_throttled: counts.auth_throttled,
      expected_business: counts.expected_business,
    }),
    classifications: outcomeRows,
    errorsByType,
  };
}

async function main() {
  console.log(`Running STAGING load ramp (${STAGES.join(' -> ')} VUs, ${STAGE_SECONDS}s/stage) against ${cfg.stagingRef}`);
  console.log('NOTE: Staging runs on small/free compute; these numbers are NOT production-representative.');

  await cleanupLoadTestData(service);
  const setup = await readStoreRuntimeSetup(service);
  // Pre-authenticate all load-test users upfront via session cache (never sign in inside the load loop).
  const users = await ensureLoadTestUsers(service, cfg, 50);
  const fixture = await createFixtureProduct(service, {
    name: 'LoadRamp-HighStock',
    price: setup.fixturePrice,
    stock: 50000,
  });

  await runPreflight(users[0], fixture, setup);

  const stageReports = [];
  for (const vu of STAGES) {
    const report = await runStage(vu, STAGE_SECONDS, users, fixture, setup);
    stageReports.push(report);
    console.log(`Stage ${vu} VUs summary:`, JSON.stringify(report.overall));
    if (report.aborted) {
      console.error(`Aborted at ${vu} VUs: ${report.abortReason}`);
      break;
    }
  }

  await cleanupLoadTestData(service);
  if (shouldCleanupUsers) {
    await cleanupLoadTestUsers(service);
  }
  console.log('\nLoad ramp summary:', JSON.stringify(stageReports, null, 2));
}

main().catch(async (err) => {
  console.error(err);
  await cleanupLoadTestData(service).catch(() => {});
  process.exit(1);
});
