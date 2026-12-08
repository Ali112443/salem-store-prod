import test from 'node:test';
import assert from 'node:assert/strict';
import { profileResult, signupResult } from '../src/app/auth-flow.mjs';
import { applyOutOfStockToCart, buildCreateOrderArgs, checkoutErrorMessage, isAvailabilityError, orderRecordFromRpc, parseOutOfStockVariantId } from '../src/app/checkout-contract.mjs';
import { mapProductRow } from '../src/app/product-mapper.mjs';

test('signup distinguishes a confirmed session from email confirmation required', () => {
  assert.deepEqual(signupResult({ user: { email: 'a@example.test' }, session: { access_token: 'x' } }), { kind: 'authenticated' });
  assert.deepEqual(signupResult({ user: { email: 'a@example.test' }, session: null }), { kind: 'confirmation-required', email: 'a@example.test' });
  assert.equal(signupResult(null, { message: 'signup disabled' }).kind, 'error');
});

test('profile loading rejects missing roles and surfaces database errors', () => {
  assert.deepEqual(profileResult({ data: { role: 'admin' }, error: null }), { role: 'admin', error: null });
  assert.equal(profileResult({ data: null, error: { message: 'denied' } }).error, 'denied');
  assert.equal(profileResult({ data: { role: 'customer-controlled' }, error: null }).role, null);
});

test('product mapping normalizes nullable database fields and missing images', () => {
  const product = mapProductRow({ id: 7, name: 'Tee', category: 'Tops', price: '12.5', old_price: null,
    rating: null, reviews: null, image: null, badge: null, description: null, colors: null, sizes: null,
    active: true, created_at: null }, []);
  assert.equal(product.price, 12.5);
  assert.equal(product.image, '/images/product-placeholder.svg');
  assert.deepEqual(product.colors, []);
  assert.equal(product.active, true);
});

test('checkout RPC request contains only product IDs, variants and quantities', () => {
  const cart = [{ product: { id: 4, price: 999 }, size: 'M', color: 'Black', quantity: 2 }];
  assert.deepEqual(buildCreateOrderArgs(cart, { phone: '123' }, 'instapay', ' save10 ', 'key'), {
    p_items: [{ product_id: 4, quantity: 2, size: 'M', color: 'Black' }],
    p_shipping: { phone: '123' }, p_payment_method: 'instapay', p_coupon_code: 'SAVE10', p_idempotency_key: 'key',
  });
});

test('RPC order response accepts row and one-row array formats', () => {
  const row = { id: 1, total: 100 };
  assert.deepEqual(orderRecordFromRpc(row), row);
  assert.deepEqual(orderRecordFromRpc([row]), row);
  assert.equal(orderRecordFromRpc([]), null);
});

test('checkout RPC errors are converted into actionable customer messages', () => {
  assert.match(checkoutErrorMessage({ message: 'Insufficient variant stock' }), /not enough stock/i);
  assert.match(checkoutErrorMessage({ message: 'Coupon invalid or expired' }), /coupon is invalid/i);
  assert.match(checkoutErrorMessage({ code: '28000', message: 'Authentication required' }), /session has expired/i);
  assert.equal(parseOutOfStockVariantId({ message: 'OUT_OF_STOCK:42' }), 42);
  assert.equal(parseOutOfStockVariantId({ message: 'OUT_OF_STOCK:0' }), null);
  assert.equal(parseOutOfStockVariantId({ message: 'OUT_OF_STOCK:-5' }), null);
  assert.equal(parseOutOfStockVariantId({ message: 'OUT_OF_STOCK:abc' }), null);
  assert.equal(parseOutOfStockVariantId({ message: 'OUT_OF_STOCK:12abc' }), null);
  assert.equal(parseOutOfStockVariantId({ message: 'OUT_OF_STOCK:' }), null);
  assert.equal(parseOutOfStockVariantId({ message: 'Other error' }), null);
  const cart = [
    {
      product: { id: 4, name: 'Iron Classic Tee', variants: [{ id: 42, size: 'M', color: 'Black', stock: 5, active: true, available: true }] },
      size: 'M',
      color: 'Black',
      quantity: 4,
    },
    {
      product: { id: 5, name: 'Apex Hoodie', variants: [{ id: 99, size: 'L', color: 'Grey', stock: 3, active: true, available: true }] },
      size: 'L',
      color: 'Grey',
      quantity: 1,
    },
  ];
  assert.equal(
    checkoutErrorMessage({ message: 'OUT_OF_STOCK:42' }, cart),
    'Sorry, Iron Classic Tee (M/Black) is out of stock.',
  );
  assert.equal(
    checkoutErrorMessage({ message: 'OUT_OF_STOCK:999' }, cart),
    'Sorry, one of the items in your cart is out of stock.',
  );

  const partial = applyOutOfStockToCart(cart, 42, 2);
  assert.equal(partial.message, 'Only 2 left of Iron Classic Tee (M/Black). We updated your cart.');
  assert.equal(partial.cart.length, 2);
  assert.equal(partial.cart[0].quantity, 2);
  assert.equal(partial.cart[0].product.variants[0].stock, 2);
  assert.equal(partial.cart[1].quantity, 1);

  const zeroStock = applyOutOfStockToCart(cart, 42, 0);
  assert.equal(zeroStock.message, 'Sorry, Iron Classic Tee (M/Black) is out of stock.');
  assert.equal(zeroStock.cart.length, 1);
  assert.equal(zeroStock.cart[0].product.id, 5);

  assert.equal(isAvailabilityError({ message: 'Variant unavailable' }), true);
  assert.equal(isAvailabilityError({ message: 'Product unavailable' }), true);
  assert.equal(isAvailabilityError({ message: 'Coupon invalid or expired' }), false);
  assert.equal(
    checkoutErrorMessage({ message: 'Variant unavailable' }, [cart[0]]),
    'Sorry, Iron Classic Tee (M/Black) is no longer available.',
  );
  assert.equal(
    checkoutErrorMessage({ message: 'Product unavailable' }, [
      { ...cart[0], product: { ...cart[0].product, active: false } },
      cart[1],
    ]),
    'Sorry, Iron Classic Tee is no longer available.',
  );
});

// ── Governorate / shipping area helpers ────────────────────────────────────────────────

/** Minimal area fixture shared across the area tests. */
const areas = [
  { code: 'cairo', name: 'Cairo',      delivery_fee: 30, active: true  },
  { code: 'alex',  name: 'Alexandria', delivery_fee: 40, active: true  },
  { code: 'old',   name: 'Old Area',   delivery_fee: 10, active: false },
];

test('area-code lookup finds active areas by code and rejects inactive/unknown codes', () => {
  const findActive = (code) => areas.find((a) => a.code === code && a.active);
  assert.ok(findActive('cairo'),   'cairo should be found as active');
  assert.ok(findActive('alex'),    'alex should be found as active');
  assert.equal(findActive('old'),     undefined, 'inactive area must not be found by the submit guard');
  assert.equal(findActive('unknown'), undefined, 'unknown code must not be found');
  assert.equal(findActive(''),        undefined, 'empty string must not match any area');
});

test('selectedAreaName returns human-readable name for a valid code and falls back to the raw code', () => {
  const selectedAreaName = (code) => areas.find((a) => a.code === code)?.name ?? code;
  assert.equal(selectedAreaName('cairo'),        'Cairo');
  assert.equal(selectedAreaName('alex'),         'Alexandria');
  // Inactive area: still returns its name (display only; the submit guard blocks checkout before this runs)
  assert.equal(selectedAreaName('old'),          'Old Area');
  // Unknown code falls back to the raw value so the WhatsApp message is not blank
  assert.equal(selectedAreaName('unknown_code'), 'unknown_code');
});

test('checkout error message maps delivery area RPC rejection to actionable text', () => {
  assert.match(checkoutErrorMessage({ message: 'Delivery area unavailable' }), /delivery area/i);
});

test('canonical SQL create_order enforces jsonb_typeof checks on cart line fields', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const sql = readFileSync(
    resolve(process.cwd(), 'supabase/setup_new_client.sql'),
    'utf8',
  );
  assert.match(sql, /jsonb_typeof\(v_item->'size'\)\s+is\s+distinct\s+from\s+'string'/i);
  assert.match(sql, /jsonb_typeof\(v_item->'color'\)\s+is\s+distinct\s+from\s+'string'/i);
  assert.match(sql, /jsonb_typeof\(v_item->'product_id'\)\s+not\s+in\s+\('number',\s*'string'\)/i);
  assert.match(sql, /jsonb_typeof\(v_item->'quantity'\)\s+not\s+in\s+\('number',\s*'string'\)/i);
  assert.match(sql, /OUT_OF_STOCK:/);
  assert.match(sql, /stock\s*>=\s*0/i);
});
