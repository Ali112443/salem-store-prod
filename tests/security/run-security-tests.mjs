import crypto from 'node:crypto';
import { createRoleClients, loadStagingEnv, ResultTracker } from './helpers.mjs';

const env = loadStagingEnv();
const tracker = new ResultTracker();
const { anon, customer1, customer2, admin } = await createRoleClients(env);

const validShipping = (email) => ({
  firstName: 'Test',
  lastName: 'Buyer',
  email,
  phone: '+201000000001',
  address: '123 Staging St',
  city: 'Cairo',
  governorate: 'cairo',
  notes: '',
});

// Ensure at least one active product, variant, and shipping area exist for tests
let testProduct = null;
let testVariant = null;
let testAreaCode = null;
let originalSettings = null;
const createdOrderIds = [];
const createdCouponCodes = [];

async function setupFixtures() {
  const { data: settings } = await admin.client
    .from('spider_store_settings')
    .select('*')
    .eq('id', 1)
    .single();
  originalSettings = settings;

  // Ensure store settings are valid for checkout
  await admin.client
    .from('spider_store_settings')
    .update({
      store_name: settings?.store_name || 'Spider Staging',
      currency_code: settings?.currency_code || 'EGP',
      shipping_fee: settings?.shipping_fee ?? 50,
      free_shipping_threshold: settings?.free_shipping_threshold ?? 5000,
      payment_methods: settings?.payment_methods?.length ? settings.payment_methods : ['instapay', 'cash_on_delivery'],
      instapay_details: settings?.instapay_details || 'staging@instapay',
      min_order_total: 0,
      max_order_total: 100000,
      max_pending_orders_per_user: 50,
      max_orders_per_hour_per_user: 50,
    })
    .eq('id', 1);

  const { data: areas } = await admin.client
    .from('spider_store_shipping_areas')
    .select('code')
    .eq('active', true)
    .limit(1);
  if (areas?.length) {
    testAreaCode = areas[0].code;
  } else {
    testAreaCode = 'cairo';
    await admin.client.from('spider_store_shipping_areas').upsert({
      code: 'cairo',
      name: 'Cairo',
      delivery_fee: 50,
      active: true,
    });
  }

  const { data: prods } = await admin.client
    .from('products')
    .select('id,price,sizes,colors')
    .eq('active', true)
    .limit(1);
  if (!prods?.length) throw new Error('Staging needs at least 1 active product to run security tests.');
  testProduct = prods[0];

  const { data: vars } = await admin.client
    .from('product_variants')
    .select('id,size,color,stock')
    .eq('product_id', testProduct.id)
    .eq('active', true)
    .limit(1);
  if (!vars?.length) throw new Error('Test product needs at least 1 active variant.');
  testVariant = vars[0];
}

async function cleanupFixtures() {
  for (const oid of createdOrderIds) {
    await admin.client.from('orders').update({ status: 'Cancelled' }).eq('id', oid);
  }
  for (const code of createdCouponCodes) {
    await admin.client.from('spider_store_coupons').delete().eq('code', code);
  }
  if (originalSettings) {
    await admin.client
      .from('spider_store_settings')
      .update({
        min_order_total: originalSettings.min_order_total ?? 0,
        max_order_total: originalSettings.max_order_total ?? 100000,
        max_pending_orders_per_user: originalSettings.max_pending_orders_per_user ?? 3,
        max_orders_per_hour_per_user: originalSettings.max_orders_per_hour_per_user ?? 5,
      })
      .eq('id', 1);
  }
  if (testVariant) {
    await admin.client.from('product_variants').update({ stock: testVariant.stock }).eq('id', testVariant.id);
  }
}

try {
  await setupFixtures();
  const baseShipping = { ...validShipping(customer1.user.email), governorate: testAreaCode };
  const baseItem = { product_id: testProduct.id, quantity: 1, size: testVariant.size, color: testVariant.color };

  // ==========================================================================
  // 1. Direct INSERT / UPDATE / DELETE on EVERY table as anon and customer
  // ==========================================================================
  const tables = [
    'profiles',
    'products',
    'product_variants',
    'spider_store_settings',
    'spider_store_shipping_areas',
    'spider_store_coupons',
    'orders',
    'coupon_redemptions',
    'admin_audit_log',
    'stock_alert_settings',
    'stock_alerts',
  ];

  for (const role of [
    { name: 'anon', client: anon },
    { name: 'customer1', client: customer1.client },
  ]) {
    for (const table of tables) {
      await tracker.expectRejected('1.DirectWrite', `${role.name} INSERT ${table}`, () =>
        role.client.from(table).insert({ id: 999999 }).select(),
      );
      await tracker.expectRejected('1.DirectWrite', `${role.name} UPDATE ${table}`, () =>
        role.client.from(table).update({ updated_at: new Date().toISOString() }).neq('id', -1).select(),
      );
      await tracker.expectRejected('1.DirectWrite', `${role.name} DELETE ${table}`, () =>
        role.client.from(table).delete().neq('id', -1).select(),
      );
    }
  }

  // ==========================================================================
  // 2. Calling RPCs as anon/customer & Privilege Escalation
  // ==========================================================================
  await tracker.expectRejected('2.RPC/PrivEsc', 'anon create_order', () =>
    anon.rpc('create_order', {
      p_items: [baseItem],
      p_shipping: baseShipping,
      p_payment_method: 'cash_on_delivery',
      p_coupon_code: null,
      p_idempotency_key: crypto.randomUUID(),
    }),
  );
  await tracker.expectRejected('2.RPC/PrivEsc', 'anon cancel_own_order', () =>
    anon.rpc('cancel_own_order', { p_order_id: 1 }),
  );
  await tracker.expectRejected('2.RPC/PrivEsc', 'anon spider_admin_dashboard', () =>
    anon.rpc('spider_admin_dashboard', { p_low_stock_threshold: 5 }),
  );
  await tracker.expectRejected('2.RPC/PrivEsc', 'customer1 spider_admin_dashboard', () =>
    customer1.client.rpc('spider_admin_dashboard', { p_low_stock_threshold: 5 }),
  );
  const statsFrom = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const statsTo = new Date().toISOString();
  await tracker.expectRejected('2.RPC/PrivEsc', 'anon spider_admin_statistics', () =>
    anon.rpc('spider_admin_statistics', { p_from: statsFrom, p_to: statsTo }),
  );
  await tracker.expectRejected('2.RPC/PrivEsc', 'customer1 spider_admin_statistics', () =>
    customer1.client.rpc('spider_admin_statistics', { p_from: statsFrom, p_to: statsTo }),
  );
  const adminStatsRes = await admin.client.rpc('spider_admin_statistics', {
    p_from: statsFrom,
    p_to: statsTo,
  });
  tracker.record(
    '2.RPC/PrivEsc',
    'admin spider_admin_statistics succeeds',
    !adminStatsRes.error && Boolean(adminStatsRes.data?.current) && Boolean(adminStatsRes.data?.previous) && Array.isArray(adminStatsRes.data?.low_stock),
    'current + previous + low_stock',
    adminStatsRes.error ? adminStatsRes.error.message : 'valid statistics jsonb',
  );
  await tracker.expectRejected('2.RPC/PrivEsc', 'customer1 admin_set_user_role(self -> admin)', () =>
    customer1.client.rpc('admin_set_user_role', { p_user_id: customer1.user.id, p_role: 'admin' }),
  );
  await tracker.expectRejected('2.RPC/PrivEsc', 'customer1 UPDATE profiles.role -> admin', () =>
    customer1.client.from('profiles').update({ role: 'admin' }).eq('id', customer1.user.id).select(),
  );
  await tracker.expectRejected('2.RPC/PrivEsc', 'customer1 expire_unpaid_orders', () =>
    customer1.client.rpc('expire_unpaid_orders'),
  );

  // ==========================================================================
  // 3. IDOR: Reading other users' data & restricted columns
  // ==========================================================================
  await admin.client.from('product_variants').update({ stock: 10 }).eq('id', testVariant.id);
  const c2OrderRes = await customer2.client.rpc('create_order', {
    p_items: [baseItem],
    p_shipping: { ...validShipping(customer2.user.email), governorate: testAreaCode },
    p_payment_method: 'instapay',
    p_coupon_code: null,
    p_idempotency_key: crypto.randomUUID(),
  });
  if (c2OrderRes.data?.id) createdOrderIds.push(c2OrderRes.data.id);

  await tracker.expectRejected('3.IDOR', 'customer1 read customer2 orders', () =>
    customer1.client.from('orders').select('*').eq('user_id', customer2.user.id),
  );
  await tracker.expectRejected('3.IDOR', 'customer1 read customer2 profile', () =>
    customer1.client.from('profiles').select('*').eq('id', customer2.user.id),
  );
  await tracker.expectRejected('3.IDOR', 'customer1 read admin_audit_log', () =>
    customer1.client.from('admin_audit_log').select('*').limit(5),
  );
  await tracker.expectRejected('3.IDOR', 'anon read stock_alerts', () =>
    anon.from('stock_alerts').select('*').limit(5),
  );
  await tracker.expectRejected('3.IDOR', 'customer1 read stock_alerts', () =>
    customer1.client.from('stock_alerts').select('*').limit(5),
  );
  await tracker.expectRejected('3.IDOR', 'anon read stock_alert_settings', () =>
    anon.from('stock_alert_settings').select('*').limit(1),
  );
  await tracker.expectRejected('3.IDOR', 'customer1 read stock_alert_settings', () =>
    customer1.client.from('stock_alert_settings').select('*').limit(1),
  );
  await tracker.expectRejected('3.IDOR', 'anon read product_variants.low_stock_threshold', () =>
    anon.from('product_variants').select('low_stock_threshold').limit(1),
  );
  await tracker.expectRejected('3.IDOR', 'anon read product_reviews.user_id', () =>
    anon.from('product_reviews').select('user_id').limit(1),
  );
  await tracker.expectRejected('3.IDOR', 'anon read product_variants.stock', () =>
    anon.from('product_variants').select('stock').limit(1),
  );
  await tracker.expectRejected('3.IDOR', 'anon read spider_store_coupons', () =>
    anon.from('spider_store_coupons').select('*').limit(1),
  );

  // ==========================================================================
  // 4. Order & Price Tampering
  // ==========================================================================
  const tamperPayloads = [
    ['extra key price in item', [{ ...baseItem, price: 0.01 }], baseShipping],
    ['extra key discount in item', [{ ...baseItem, discount: 9999 }], baseShipping],
    ['extra key total in shipping', [baseItem], { ...baseShipping, total: 0 }],
    ['negative quantity', [{ ...baseItem, quantity: -1 }], baseShipping],
    ['zero quantity', [{ ...baseItem, quantity: 0 }], baseShipping],
    ['fractional quantity', [{ ...baseItem, quantity: 1.5 }], baseShipping],
    ['huge quantity', [{ ...baseItem, quantity: 999999 }], baseShipping],
    ['NaN quantity', [{ ...baseItem, quantity: 'NaN' }], baseShipping],
    ['string quantity', [{ ...baseItem, quantity: 'abc' }], baseShipping],
    ['mismatched variant', [{ ...baseItem, size: '__NONEXISTENT__' }], baseShipping],
    ['inactive delivery area', [baseItem], { ...baseShipping, governorate: '__bad_area__' }],
  ];

  for (const [label, items, shipping] of tamperPayloads) {
    await tracker.expectRejected('4.Tamper', label, () =>
      customer1.client.rpc('create_order', {
        p_items: items,
        p_shipping: shipping,
        p_payment_method: 'cash_on_delivery',
        p_coupon_code: null,
        p_idempotency_key: crypto.randomUUID(),
      }),
    );
  }
  await tracker.expectRejected('4.Tamper', 'invalid idempotency UUID', () =>
    customer1.client.rpc('create_order', {
      p_items: [baseItem],
      p_shipping: baseShipping,
      p_payment_method: 'cash_on_delivery',
      p_coupon_code: null,
      p_idempotency_key: 'not-a-uuid',
    }),
  );

  // ==========================================================================
  // 5. Coupon Abuse (expired, inactive, max_uses, per-user, parallel race)
  // ==========================================================================
  const expCode = `EXP_${Date.now()}`;
  const inactCode = `INACT_${Date.now()}`;
  const raceCode = `RACE_${Date.now()}`;
  createdCouponCodes.push(expCode, inactCode, raceCode);

  await admin.client.from('spider_store_coupons').insert([
    { code: expCode, percent: 10, active: true, expires_at: new Date(Date.now() - 60000).toISOString(), min_subtotal: 0, max_uses: 10, max_uses_per_user: 1 },
    { code: inactCode, percent: 10, active: false, min_subtotal: 0, max_uses: 10, max_uses_per_user: 1 },
    { code: raceCode, percent: 15, active: true, min_subtotal: 0, max_uses: 1, max_uses_per_user: 1 },
  ]);

  await tracker.expectRejected('5.Coupon', 'expired coupon', () =>
    customer1.client.rpc('create_order', {
      p_items: [baseItem], p_shipping: baseShipping, p_payment_method: 'cash_on_delivery',
      p_coupon_code: expCode, p_idempotency_key: crypto.randomUUID(),
    }),
  );
  await tracker.expectRejected('5.Coupon', 'inactive coupon', () =>
    customer1.client.rpc('create_order', {
      p_items: [baseItem], p_shipping: baseShipping, p_payment_method: 'cash_on_delivery',
      p_coupon_code: inactCode, p_idempotency_key: crypto.randomUUID(),
    }),
  );

  // Parallel double-redeem race on max_uses = 1 coupon
  await admin.client.from('product_variants').update({ stock: 20 }).eq('id', testVariant.id);
  const raceCalls = Array.from({ length: 5 }, () =>
    customer1.client.rpc('create_order', {
      p_items: [baseItem], p_shipping: baseShipping, p_payment_method: 'cash_on_delivery',
      p_coupon_code: raceCode, p_idempotency_key: crypto.randomUUID(),
    }),
  );
  const raceResults = await Promise.all(raceCalls);
  const raceSuccesses = raceResults.filter((r) => !r.error && r.data?.id);
  for (const r of raceSuccesses) createdOrderIds.push(r.data.id);
  tracker.record(
    '5.Coupon',
    'parallel double-redeem race (max_uses=1)',
    raceSuccesses.length === 1,
    'exactly 1 success',
    `${raceSuccesses.length} successes`,
  );

  // ==========================================================================
  // 6. Concurrency (stock=5, 25 parallel orders) & Idempotency Replay
  // ==========================================================================
  await admin.client.from('product_variants').update({ stock: 5 }).eq('id', testVariant.id);
  const parallelOrders = Array.from({ length: 25 }, () =>
    customer1.client.rpc('create_order', {
      p_items: [baseItem], p_shipping: baseShipping, p_payment_method: 'cash_on_delivery',
      p_coupon_code: null, p_idempotency_key: crypto.randomUUID(),
    }),
  );
  const parallelResults = await Promise.all(parallelOrders);
  const parallelOk = parallelResults.filter((r) => !r.error && r.data?.id);
  for (const r of parallelOk) createdOrderIds.push(r.data.id);

  const { data: afterStockRow } = await admin.client
    .from('product_variants')
    .select('stock')
    .eq('id', testVariant.id)
    .single();
  tracker.record(
    '6.Concurrency',
    '25 parallel orders on stock=5',
    parallelOk.length === 5 && afterStockRow?.stock === 0,
    '5 successes & final stock=0',
    `${parallelOk.length} successes & final stock=${afterStockRow?.stock}`,
  );

  // Idempotency replay
  await admin.client.from('product_variants').update({ stock: 5 }).eq('id', testVariant.id);
  const idemKey = crypto.randomUUID();
  const firstIdem = await customer1.client.rpc('create_order', {
    p_items: [baseItem], p_shipping: baseShipping, p_payment_method: 'cash_on_delivery',
    p_coupon_code: null, p_idempotency_key: idemKey,
  });
  const secondIdem = await customer1.client.rpc('create_order', {
    p_items: [baseItem], p_shipping: baseShipping, p_payment_method: 'cash_on_delivery',
    p_coupon_code: null, p_idempotency_key: idemKey,
  });
  if (firstIdem.data?.id) createdOrderIds.push(firstIdem.data.id);
  tracker.record(
    '6.Idempotency',
    'replay returns same order',
    Boolean(firstIdem.data?.id && firstIdem.data.id === secondIdem.data?.id),
    'same order id',
    `first=${firstIdem.data?.id}, second=${secondIdem.data?.id}`,
  );

  // ==========================================================================
  // 7. Order Lifecycle Abuse
  // ==========================================================================
  if (c2OrderRes.data?.id) {
    const c2Id = c2OrderRes.data.id;
    await tracker.expectRejected('7.Lifecycle', 'admin skip Processing -> Delivered', () =>
      admin.client.from('orders').update({ status: 'Delivered' }).eq('id', c2Id).select(),
    );
    await tracker.expectRejected('7.Lifecycle', 'admin ship instapay before payment confirmed', () =>
      admin.client.from('orders').update({ status: 'Shipped' }).eq('id', c2Id).select(),
    );
    await tracker.expectRejected('7.Lifecycle', 'customer1 cancel customer2 order', () =>
      customer1.client.rpc('cancel_own_order', { p_order_id: c2Id }),
    );
  }

  if (firstIdem.data?.id) {
    const cancelId = firstIdem.data.id;
    const { data: stockBeforeCancel } = await admin.client.from('product_variants').select('stock').eq('id', testVariant.id).single();
    const c1Cancel1 = await customer1.client.rpc('cancel_own_order', { p_order_id: cancelId });
    const c1Cancel2 = await customer1.client.rpc('cancel_own_order', { p_order_id: cancelId });
    const { data: stockAfterCancel } = await admin.client.from('product_variants').select('stock').eq('id', testVariant.id).single();
    tracker.record(
      '7.Lifecycle',
      'double-cancel restores stock once',
      !c1Cancel1.error && Boolean(c1Cancel2.error) && stockAfterCancel.stock === stockBeforeCancel.stock + 1,
      '1st ok, 2nd rejected, stock +1',
      `1st=${!c1Cancel1.error}, 2ndErr=${Boolean(c1Cancel2.error)}, delta=${stockAfterCancel.stock - stockBeforeCancel.stock}`,
    );
  }

  // ==========================================================================
  // 8. Anti-Spam Caps
  // ==========================================================================
  await admin.client.from('spider_store_settings').update({ max_pending_orders_per_user: 1 }).eq('id', 1);
  await tracker.expectRejected('8.AntiSpam', 'pending order cap enforced', () =>
    customer2.client.rpc('create_order', {
      p_items: [baseItem],
      p_shipping: { ...validShipping(customer2.user.email), governorate: testAreaCode },
      p_payment_method: 'instapay',
      p_coupon_code: null,
      p_idempotency_key: crypto.randomUUID(),
    }),
  );

  // ==========================================================================
  // 9. Storage Abuse (customer upload, >5MB, SVG)
  // ==========================================================================
  const tinyPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  await tracker.expectRejected('9.Storage', 'customer1 upload to product-images', () =>
    customer1.client.storage.from('product-images').upload(`test-${Date.now()}.png`, tinyPng, { contentType: 'image/png' }),
  );
  const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  await tracker.expectRejected('9.Storage', 'admin upload SVG', () =>
    admin.client.storage.from('product-images').upload(`test-${Date.now()}.svg`, svgBytes, { contentType: 'image/svg+xml' }),
  );
  const bigBytes = new Uint8Array(5 * 1024 * 1024 + 1024);
  await tracker.expectRejected('9.Storage', 'admin upload >5MiB file', () =>
    admin.client.storage.from('product-images').upload(`test-big-${Date.now()}.png`, bigBytes, { contentType: 'image/png' }),
  );

  // ==========================================================================
  // 10. Oversized JSON Payloads
  // ==========================================================================
  const oversizedShipping = { ...baseShipping, notes: 'x'.repeat(7000) };
  await tracker.expectRejected('10.Oversized', 'oversized p_shipping (>6KB)', () =>
    customer1.client.rpc('create_order', {
      p_items: [baseItem],
      p_shipping: oversizedShipping,
      p_payment_method: 'cash_on_delivery',
      p_coupon_code: null,
      p_idempotency_key: crypto.randomUUID(),
    }),
  );

  // Raw fetch check on PostgREST without auth for orders
  const rawRes = await fetch(`${env.url}/rest/v1/orders?select=*`, {
    headers: { apikey: env.anonKey },
  });
  const rawBody = await rawRes.json().catch(() => []);
  tracker.record(
    '10.RawFetch',
    'anon raw fetch /rest/v1/orders',
    rawRes.status >= 400 || (Array.isArray(rawBody) && rawBody.length === 0),
    '401/403 or empty',
    `HTTP ${rawRes.status}`,
  );
} finally {
  await cleanupFixtures();
}

const allPassed = tracker.summary();
process.exit(allPassed ? 0 : 1);
