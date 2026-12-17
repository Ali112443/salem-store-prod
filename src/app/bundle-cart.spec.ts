import { describe, expect, it } from 'vitest';
import {
  MAX_BUNDLE_QUANTITY,
  addBundleToCart,
  bundleCartCount,
  bundleCartSnapshot,
  bundleCartSubtotal,
  bundleOrderRequestLines,
  isBundleOrderLine,
  orderBundleLineFromRow,
  parseUnavailableBundleId,
  removeBundleFromCart,
  removeBundlesWithVariant,
  sanitizeStoredBundleCart,
  setBundleQuantity,
  type BundleCartItem,
  type BundleSnapshotSource,
} from './bundle-cart';
import { buildCreateOrderArgs, isAvailabilityError } from './checkout-contract.mjs';
import { restockPreview } from './orders/order-admin-actions';

const stack: BundleSnapshotSource = {
  id: 5,
  name: 'Creatine & Citrulline Stack',
  image: 'https://cdn.example.com/stack.webp',
  price: 1400,
  compareAtPrice: 1600,
  available: true,
  items: [
    { productId: 11, variantId: 101, productName: 'Creatine', variantSize: '80', quantity: 1 },
    { productId: 12, variantId: 102, productName: 'Citrulline', variantSize: '60', quantity: 2 },
  ],
};

const gift: BundleSnapshotSource = {
  ...stack,
  id: 4,
  name: 'CreaPower + Gift',
  price: 1150,
  compareAtPrice: 1100,
  items: [{ productId: 13, variantId: 103, productName: 'CreaPower', variantSize: '80', quantity: 1 }],
};

describe('bundle cart', () => {
  it('adds a bundle as one line at the bundle price (not the sum of its products)', () => {
    const { lines, added } = addBundleToCart([], stack, 2);
    expect(added).toBe(2);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ bundleId: 5, price: 1400, quantity: 2, available: true });
    expect(lines[0].items.map((i) => [i.productName, i.size, i.quantity])).toEqual([
      ['Creatine', '80', 1],
      ['Citrulline', '60', 2],
    ]);
    expect(bundleCartSubtotal(lines)).toBe(2800);
    expect(bundleCartCount(lines)).toBe(2);
  });

  it('merges repeat adds of the same bundle, refreshes the snapshot, and caps at 20', () => {
    let { lines } = addBundleToCart([], stack, 15);
    const repriced = { ...stack, price: 1350 };
    const second = addBundleToCart(lines, repriced, 10);
    expect(second.added).toBe(MAX_BUNDLE_QUANTITY - 15);
    expect(second.lines).toHaveLength(1);
    expect(second.lines[0]).toMatchObject({ quantity: 20, price: 1350 });

    const third = addBundleToCart(second.lines, stack, 1);
    expect(third.added).toBe(0);
    expect(third.lines[0].quantity).toBe(20);
    lines = third.lines;
    expect(bundleCartCount(lines)).toBe(20);
  });

  it('keeps different bundles as separate lines and sums them', () => {
    const a = addBundleToCart([], stack, 1).lines;
    const b = addBundleToCart(a, gift, 3).lines;
    expect(b.map((l) => l.bundleId)).toEqual([5, 4]);
    expect(bundleCartSubtotal(b)).toBe(1400 + 3 * 1150);
    expect(bundleCartCount(b)).toBe(4);
  });

  it('refuses unavailable bundles and zero quantities', () => {
    expect(addBundleToCart([], { ...stack, available: false }, 1)).toEqual({ lines: [], added: 0 });
    expect(addBundleToCart([], stack, 0)).toEqual({ lines: [], added: 0 });
  });

  it('clamps quantity changes to 1..20 and removes lines', () => {
    const lines = addBundleToCart([], stack, 3).lines;
    expect(setBundleQuantity(lines, 5, 0)[0].quantity).toBe(1);
    expect(setBundleQuantity(lines, 5, 99)[0].quantity).toBe(20);
    expect(setBundleQuantity(lines, 5, 7)[0].quantity).toBe(7);
    expect(removeBundleFromCart(lines, 5)).toEqual([]);
  });

  it('sends only {bundle_id, quantity} to create_order — never a client price', () => {
    const lines = addBundleToCart(addBundleToCart([], stack, 2).lines, gift, 1).lines;
    expect(bundleOrderRequestLines(lines)).toEqual([
      { bundle_id: 5, quantity: 2 },
      { bundle_id: 4, quantity: 1 },
    ]);
  });

  it('builds mixed create_order items; product-only requests are unchanged', () => {
    const product = { id: 7, price: 500 } as never;
    const cart = [{ product, quantity: 2, size: '30', color: 'Standard' }];
    const productOnly = buildCreateOrderArgs(cart, {}, 'cash_on_delivery', '', 'key');
    expect(productOnly.p_items).toEqual([{ product_id: 7, quantity: 2, size: '30', color: 'Standard' }]);

    const mixed = buildCreateOrderArgs(cart, {}, 'cash_on_delivery', 'save10', 'key', [{ bundle_id: 5, quantity: 1 }]);
    expect(mixed.p_items).toEqual([
      { product_id: 7, quantity: 2, size: '30', color: 'Standard' },
      { bundle_id: 5, quantity: 1 },
    ]);
    expect(mixed.p_coupon_code).toBe('SAVE10');
  });

  it('reads BUNDLE_UNAVAILABLE:<id> and treats it as an availability error', () => {
    expect(parseUnavailableBundleId({ message: 'BUNDLE_UNAVAILABLE:5' })).toBe(5);
    expect(parseUnavailableBundleId({ message: 'Product unavailable' })).toBeNull();
    expect(parseUnavailableBundleId({ message: 'BUNDLE_UNAVAILABLE:0' })).toBeNull();
    expect(isAvailabilityError({ message: 'BUNDLE_UNAVAILABLE:5' })).toBe(true);
  });

  it('removes every bundle that contains an out-of-stock variant, with a clear message', () => {
    const lines = addBundleToCart(addBundleToCart([], stack, 1).lines, gift, 1).lines;
    const result = removeBundlesWithVariant(lines, 102);
    expect(result.lines.map((l) => l.bundleId)).toEqual([4]);
    expect(result.removed.map((l) => l.bundleId)).toEqual([5]);
    expect(result.message).toContain('Creatine & Citrulline Stack');
    expect(result.message).toContain('out of stock');

    const untouched = removeBundlesWithVariant(lines, 999);
    expect(untouched.lines).toHaveLength(2);
  });

  it('restores a stored bundle cart defensively', () => {
    const good = bundleCartSnapshot(stack, 2);
    const restored = sanitizeStoredBundleCart([
      good,
      { ...good }, // duplicate bundle id is dropped
      { bundleId: 'x', price: 10 },
      { bundleId: 9, price: -1 },
      null,
      { bundleId: 8, price: 100, quantity: 500, name: 'Big', items: 'nope' },
    ]);
    expect(restored.map((l) => l.bundleId)).toEqual([5, 8]);
    expect(restored[1]).toMatchObject({ quantity: 20, items: [], available: true });
    expect(sanitizeStoredBundleCart('garbage')).toEqual([]);
  });
});

describe('bundle order lines', () => {
  const row = {
    kind: 'bundle',
    bundle_id: 5,
    bundle: { id: 5, name: 'Creatine & Citrulline Stack', price: 1400, old_price: 1600 },
    product_name: 'Creatine & Citrulline Stack',
    unit_price: 1400,
    quantity: 2,
    image: 'https://cdn.example.com/stack.webp',
    line_total: 2800,
    items: [
      { product_id: 11, variant_id: 101, product_name: 'Creatine', size: '80', color: 'Standard', quantity: 1 },
      { product_id: 12, variant_id: 102, product_name: 'Citrulline', size: '60', color: 'Standard', quantity: 2 },
    ],
  };

  it('recognises bundle lines and leaves old product lines alone', () => {
    expect(isBundleOrderLine(row)).toBe(true);
    expect(isBundleOrderLine({ product_id: 1, variant_id: 2, quantity: 1 })).toBe(false);
    expect(isBundleOrderLine(null)).toBe(false);
  });

  it('maps a stored bundle line to name, quantity, price and included items', () => {
    const line = orderBundleLineFromRow(row);
    expect(line).toMatchObject({ bundleId: 5, name: 'Creatine & Citrulline Stack', unitPrice: 1400, quantity: 2, lineTotal: 2800 });
    expect(line.items.map((i) => [i.productName, i.size, i.quantity])).toEqual([
      ['Creatine', '80', 1],
      ['Citrulline', '60', 2],
    ]);
  });

  it('restock preview adds bundle items (bundle qty x item qty) merged with product lines', () => {
    const productLine = {
      product: { id: 12, name: 'Citrulline' },
      quantity: 1,
      size: '60',
      color: 'Standard',
    } as never;
    const preview = restockPreview([productLine], [orderBundleLineFromRow(row)]);
    expect(preview.map((p) => [p.key, p.quantity])).toEqual([
      ['12:60:Standard', 1 + 2 * 2],
      ['11:80:Standard', 2],
    ]);
  });
});
