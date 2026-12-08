import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';

export const LOADTEST_MARKER = '[LOADTEST]';
export const LOADTEST_COUPON_PREFIX = 'LOADTEST_';
const CLIENT_OPTS = { auth: { persistSession: false, autoRefreshToken: false } };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createServiceClient(cfg) {
  return createClient(cfg.url, cfg.serviceRoleKey, CLIENT_OPTS);
}

export function createAnonClient(cfg) {
  return createClient(cfg.url, cfg.anonKey, CLIENT_OPTS);
}

const CACHE_FILE = new URL('./.session-cache.json', import.meta.url);

function loadSessionCache(file = CACHE_FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function saveSessionCache(file, cache) {
  fs.writeFileSync(file, JSON.stringify(cache, null, 2));
}

export async function signInWithSessionCache(cfg, email, password, cacheObj = null) {
  const normalizedEmail = email.trim().toLowerCase();
  const cached = cacheObj ?? loadSessionCache(CACHE_FILE);
  const client = createAnonClient(cfg);

  const c = cached[normalizedEmail];
  if (c && c.expiresAt * 1000 > Date.now() + 5 * 60_000) {
    const { data, error } = await client.auth.setSession({
      access_token: c.accessToken,
      refresh_token: c.refreshToken,
    });
    if (!error && data.session) {
      return {
        email: normalizedEmail,
        userId: data.user.id,
        user: data.user,
        accessToken: data.session.access_token,
        client,
        fromCache: true,
      };
    }
  }

  let data;
  let error;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    ({ data, error } = await client.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    }));
    if (!error) break;
    if (!String(error.message).toLowerCase().includes('rate limit')) break;
    console.log(`Rate limited at ${normalizedEmail}, waiting 60s (attempt ${attempt}/5)...`);
    await sleep(60_000);
  }
  if (error || !data?.session) {
    saveSessionCache(CACHE_FILE, cached);
    throw new Error(`signIn(${normalizedEmail}) failed: ${error?.message ?? 'no session'}`);
  }

  cached[normalizedEmail] = {
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt: data.session.expires_at,
  };
  saveSessionCache(CACHE_FILE, cached);
  return {
    email: normalizedEmail,
    userId: data.user.id,
    user: data.user,
    accessToken: data.session.access_token,
    client,
    fromCache: false,
  };
}

export async function ensureLoadTestUsers(service, cfg, count = 50) {
  const existingByEmail = new Map();
  let page = 1;
  while (true) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const users = data?.users ?? [];
    for (const u of users) {
      if (u.email) existingByEmail.set(u.email.toLowerCase(), u);
    }
    if (users.length < 200) break;
    page += 1;
  }

  const cached = loadSessionCache(CACHE_FILE);
  const sessions = [];

  for (let i = 1; i <= count; i += 1) {
    const email = `loadtest+${String(i).padStart(2, '0')}@example.test`;

    if (!existingByEmail.has(email)) {
      const { error } = await service.auth.admin.createUser({
        email,
        password: cfg.testPassword,
        email_confirm: true,
        user_metadata: { loadtest: true },
      });
      if (error && !String(error.message).toLowerCase().includes('already')) {
        throw new Error(`createUser(${email}) failed: ${error.message}`);
      }
      await sleep(100);
    }

    const signed = await signInWithSessionCache(cfg, email, cfg.testPassword, cached);
    sessions.push({
      index: i,
      email,
      userId: signed.userId,
      accessToken: signed.accessToken,
      client: signed.client,
    });
    if (!signed.fromCache) {
      await sleep(120);
    }
  }
  return sessions;
}

export async function cleanupLoadTestUsers(service) {
  let deleted = 0;
  let page = 1;
  while (true) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const users = data?.users ?? [];
    for (const u of users) {
      const isLoadTest =
        u.user_metadata?.loadtest === true || /^loadtest\+\d+@example\.test$/i.test(u.email ?? '');
      if (isLoadTest) {
        await service.from('orders').delete().eq('user_id', u.id);
        await service.auth.admin.deleteUser(u.id);
        deleted += 1;
        await sleep(60);
      }
    }
    if (users.length < 200) break;
    page += 1;
  }
  return deleted;
}

export function computeFixturePrice({ minOrderTotal = 0, maxOrderTotal = 100000, deliveryFee = 0, freeShippingThreshold = Infinity }) {
  const orderTotalFor = (subtotal) => subtotal + (subtotal >= freeShippingThreshold ? 0 : deliveryFee);
  // Margin keeps subtotal comfortably above minOrderTotal even if free_shipping_threshold zeroes shipping or a 15% test coupon applies.
  const margin = Math.max(50, Math.ceil(minOrderTotal * 0.2));
  let price = Math.max(500, Math.ceil(minOrderTotal + deliveryFee + margin));

  // Keep 3x item carts (used in multi-line correctness tests) below maxOrderTotal when possible.
  const threeItemCap = Math.floor((maxOrderTotal - deliveryFee) / 3);
  if (price > threeItemCap && threeItemCap >= Math.max(500, Math.ceil(minOrderTotal + deliveryFee + margin))) {
    price = threeItemCap;
  }

  // Clamp single-item order total below maxOrderTotal while accounting for free_shipping_threshold.
  if (orderTotalFor(price) > maxOrderTotal) {
    price = maxOrderTotal >= freeShippingThreshold
      ? Math.floor(maxOrderTotal)
      : Math.floor(maxOrderTotal - deliveryFee);
  }

  if (price <= 0 || orderTotalFor(price) < minOrderTotal || orderTotalFor(price) > maxOrderTotal) {
    throw new Error(
      `Cannot compute valid fixture price for min_order_total=${minOrderTotal}, max_order_total=${maxOrderTotal}, delivery_fee=${deliveryFee}, free_shipping_threshold=${freeShippingThreshold}`,
    );
  }
  return price;
}

export async function readStoreRuntimeSetup(service) {
  const [{ data: settings, error: sErr }, { data: areas, error: aErr }] = await Promise.all([
    service
      .from('spider_store_settings')
      .select(
        'payment_methods, currency_code, shipping_fee, free_shipping_threshold, min_order_total, max_order_total, max_pending_orders_per_user, max_orders_per_hour_per_user',
      )
      .eq('id', 1)
      .single(),
    service.from('spider_store_shipping_areas').select('code, name, delivery_fee').eq('active', true).limit(1),
  ]);
  if (sErr || !settings) throw new Error(`Could not read spider_store_settings: ${sErr?.message}`);
  if (aErr || !areas?.length) throw new Error('No active delivery area found in spider_store_shipping_areas');

  const paymentMethod = settings.payment_methods.includes('cash_on_delivery')
    ? 'cash_on_delivery'
    : settings.payment_methods[0];
  if (!paymentMethod) throw new Error('No enabled payment method found in spider_store_settings');

  const minOrderTotal = Number(settings.min_order_total ?? 0);
  const maxOrderTotal = Number(settings.max_order_total ?? 100000);
  const defaultShippingFee = Number(settings.shipping_fee ?? 0);
  const deliveryFee = areas[0].delivery_fee == null ? defaultShippingFee : Number(areas[0].delivery_fee);
  const freeShippingThreshold =
    settings.free_shipping_threshold == null ? Infinity : Number(settings.free_shipping_threshold);
  const fixturePrice = computeFixturePrice({
    minOrderTotal,
    maxOrderTotal,
    deliveryFee,
    freeShippingThreshold,
  });

  return {
    paymentMethod,
    areaCode: areas[0].code,
    deliveryFee,
    freeShippingThreshold,
    minOrderTotal,
    maxOrderTotal,
    fixturePrice,
    maxPendingPerUser: settings.max_pending_orders_per_user ?? 5,
    maxHourlyPerUser: settings.max_orders_per_hour_per_user ?? 20,
  };
}

export async function createFixtureProduct(service, { name, price = 500, stock = 10, size = 'M', color = 'Black' }) {
  const { data: prod, error: pErr } = await service
    .from('products')
    .insert({
      name: `${LOADTEST_MARKER} ${name}`,
      category: 'LoadTest',
      price,
      description: 'Automated staging loadtest fixture',
      colors: [color],
      sizes: [size],
      active: true,
    })
    .select('id')
    .single();
  if (pErr || !prod) throw new Error(`Fixture product insert failed: ${pErr?.message}`);

  const { data: variant, error: vErr } = await service
    .from('product_variants')
    .update({ stock })
    .eq('product_id', prod.id)
    .eq('size', size)
    .eq('color', color)
    .select('id, stock')
    .single();
  if (vErr || !variant) throw new Error(`Fixture variant update failed: ${vErr?.message}`);

  return { productId: prod.id, variantId: variant.id, size, color, price, stock: Number(variant.stock) };
}

export async function createFixtureCoupon(service, { suffix, percent = 10, maxUses = null, maxUsesPerUser = 1 }) {
  const code = `${LOADTEST_COUPON_PREFIX}${suffix}`.toUpperCase();
  const { error } = await service.from('spider_store_coupons').upsert({
    code,
    percent,
    active: true,
    min_subtotal: 0,
    max_uses: maxUses,
    max_uses_per_user: maxUsesPerUser,
    used_count: 0,
  });
  if (error) throw new Error(`Fixture coupon insert failed: ${error.message}`);
  return code;
}

export async function cleanupLoadTestData(service) {
  // Delete stock_alerts, coupon redemptions & orders tagged with LOADTEST_MARKER first so variant/product delete triggers succeed.
  await service.from('stock_alerts').delete().ilike('label', `${LOADTEST_MARKER}%`).then(() => {}, () => {});
  await service.from('coupon_redemptions').delete().ilike('coupon_code', `${LOADTEST_COUPON_PREFIX}%`);
  await service.from('orders').delete().ilike('shipping->>notes', `%${LOADTEST_MARKER}%`);
  await service.from('spider_store_coupons').delete().ilike('code', `${LOADTEST_COUPON_PREFIX}%`);

  const { data: prods } = await service.from('products').select('id').ilike('name', `${LOADTEST_MARKER}%`);
  const ids = (prods ?? []).map((p) => p.id);
  if (ids.length) {
    await service.from('product_variants').delete().in('product_id', ids);
    await service.from('products').delete().in('id', ids);
  }
}

export function buildShipping(areaCode, userIndex) {
  return {
    firstName: 'Load',
    lastName: `Tester${userIndex}`,
    email: `loadtest+${String(userIndex).padStart(2, '0')}@example.test`,
    phone: '+201000000000',
    address: '10 Staging Test Street',
    city: 'Cairo',
    governorate: areaCode,
    notes: `${LOADTEST_MARKER} automated test`,
  };
}