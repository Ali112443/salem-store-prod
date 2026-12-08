import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCancelAndRestoreStock,
  canShipOrder,
  orderProgressIndex,
  variantIsAvailable,
  variantOptionHasAvailability,
  variantQuantityLimit,
} from '../src/app/order-rules.mjs';

const variants = [
  { id: 1, size: 'S', color: 'Black', stock: 0, available: false, active: true },
  { id: 2, size: 'M', color: 'Black', stock: 2, available: true, active: true },
  { id: 3, size: 'M', color: 'Olive', stock: null, available: true, active: true },
  { id: 4, size: 'L', color: 'Black', stock: 9, available: true, active: false },
];

test('variant availability respects exact size/color and retired variants', () => {
  assert.equal(variantIsAvailable(variants, 'S', 'Black'), false);
  assert.equal(variantIsAvailable(variants, 'M', 'Black'), true);
  assert.equal(variantIsAvailable(variants, 'L', 'Black'), false);
  assert.equal(variantOptionHasAvailability(variants, 'size', 'M'), true);
  assert.equal(variantOptionHasAvailability(variants, 'color', 'Olive'), true);
});

test('cart quantity is capped by known variant stock and by the server line cap', () => {
  assert.equal(variantQuantityLimit(variants, 'S', 'Black'), 0);
  assert.equal(variantQuantityLimit(variants, 'M', 'Black'), 2);
  assert.equal(variantQuantityLimit(variants, 'M', 'Olive'), 20);
  assert.equal(variantQuantityLimit(variants, 'L', 'Black'), 0);
});

test('order progress follows current server status', () => {
  assert.equal(orderProgressIndex('Processing'), 1);
  assert.equal(orderProgressIndex('Shipped'), 2);
  assert.equal(orderProgressIndex('Delivered'), 3);
  assert.equal(orderProgressIndex('Cancelled'), -1);
});

test('manual transfers require confirmation before shipment; COD allows pending or confirmed', () => {
  assert.equal(canShipOrder('instapay', 'pending'), false);
  assert.equal(canShipOrder('instapay', 'failed'), false);
  assert.equal(canShipOrder('vodafone_cash', 'pending'), false);
  assert.equal(canShipOrder('instapay', 'confirmed'), true);
  assert.equal(canShipOrder('cash_on_delivery', 'pending'), true);
  assert.equal(canShipOrder('cash_on_delivery', 'confirmed'), true);
  assert.equal(canShipOrder('cash_on_delivery', 'failed'), false);
  assert.equal(canShipOrder(null, null), false);
});

test('only processing orders can be cancelled with immediate stock restoration', () => {
  assert.equal(canCancelAndRestoreStock('Processing'), true);
  assert.equal(canCancelAndRestoreStock('Shipped'), false);
  assert.equal(canCancelAndRestoreStock('Delivered'), false);
  assert.equal(canCancelAndRestoreStock('Cancelled'), false);
});
