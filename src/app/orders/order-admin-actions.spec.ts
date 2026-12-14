// Partially compiled Angular libraries (e.g. @angular/common) need the JIT compiler in plain Node.
import '@angular/compiler';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { StoreService } from '../store.service';
import { Orders } from './orders';
import {
  RETURNS_MIGRATION_MISSING_MESSAGE,
  canMarkPaymentFailed,
  canReturnRestock,
  failedPaymentChange,
  holdsStockAfterFailedPayment,
  isMissingReturnsMigration,
  restockPreview,
  returnErrorMessage,
  validateReturnReason,
} from './order-admin-actions';

const line = (id: number, qty: number, size = '1kg', color = 'Chocolate') => ({
  product: { id, name: `Product ${id}` },
  quantity: qty,
  size,
  color,
});

describe('order admin rules', () => {
  it('offers "payment failed" only for open orders with a pending payment', () => {
    expect(canMarkPaymentFailed({ status: 'Processing', paymentStatus: 'pending' })).toBe(true);
    expect(canMarkPaymentFailed({ status: 'Processing', paymentStatus: 'confirmed' })).toBe(false);
    expect(canMarkPaymentFailed({ status: 'Processing', paymentStatus: 'failed' })).toBe(false);
    expect(canMarkPaymentFailed({ status: 'Shipped', paymentStatus: 'pending' })).toBe(false);
    expect(canMarkPaymentFailed({ status: 'Cancelled', paymentStatus: 'pending' })).toBe(false);
  });

  it('maps each choice to exactly ONE update; cancelling lets the trigger set failed + restock', () => {
    expect(failedPaymentChange('cancel-restock')).toEqual({ status: 'Cancelled' });
    expect(failedPaymentChange('mark-failed-only')).toEqual({ payment_status: 'failed' });
  });

  it('flags Processing + failed orders as still holding stock', () => {
    expect(holdsStockAfterFailedPayment({ status: 'Processing', paymentStatus: 'failed' })).toBe(true);
    expect(holdsStockAfterFailedPayment({ status: 'Cancelled', paymentStatus: 'failed' })).toBe(false);
  });

  it('allows return/restock only for Shipped/Delivered orders not yet returned', () => {
    expect(canReturnRestock({ status: 'Delivered', paymentStatus: 'confirmed' }, false)).toBe(true);
    expect(canReturnRestock({ status: 'Shipped', paymentStatus: 'pending' }, false)).toBe(true);
    expect(canReturnRestock({ status: 'Delivered', paymentStatus: 'confirmed' }, true)).toBe(false);
    expect(canReturnRestock({ status: 'Processing', paymentStatus: 'pending' }, false)).toBe(false);
    expect(canReturnRestock({ status: 'Cancelled', paymentStatus: 'failed' }, false)).toBe(false);
  });

  it('previews exactly the quantities to add back, merged per variant', () => {
    const preview = restockPreview([line(1, 2), line(2, 1, '500g', 'Vanilla'), line(1, 3)]);
    expect(preview.map((p) => [p.key, p.quantity])).toEqual([
      ['1:1kg:Chocolate', 5],
      ['2:500g:Vanilla', 1],
    ]);
    expect(preview[0].label).toContain('Product 1');
  });

  it('requires a return reason of 3 to 500 characters', () => {
    expect(validateReturnReason('  ')).not.toBeNull();
    expect(validateReturnReason('ok')).not.toBeNull();
    expect(validateReturnReason('Customer returned it')).toBeNull();
    expect(validateReturnReason('x'.repeat(501))).not.toBeNull();
  });

  it('turns RPC errors into admin messages, including "migration not applied"', () => {
    expect(isMissingReturnsMigration({ code: 'PGRST202', message: 'Could not find the function public.admin_return_restock_order' })).toBe(true);
    expect(isMissingReturnsMigration({ code: 'PGRST205', message: "Could not find the table 'public.order_returns'" })).toBe(true);
    expect(returnErrorMessage({ code: 'PGRST202', message: 'x' })).toBe(RETURNS_MIGRATION_MISSING_MESSAGE);
    expect(returnErrorMessage({ code: 'P0001', message: 'ORDER_NOT_RETURNABLE: only Shipped or Delivered orders can be returned (this one is Processing)' }))
      .toBe('Only Shipped or Delivered orders can be returned (this one is Processing).');
  });
});

describe('StoreService.returnRestockOrder', () => {
  function fakeStore(result: { data?: unknown; error?: unknown }) {
    const rpc = vi.fn(async () => ({ data: result.data ?? null, error: result.error ?? null }));
    const ctx: any = { supabase: { rpc }, orderReturns: signal<Record<string, any>>({}) };
    return { ctx, rpc };
  }

  it('calls the RPC with the numeric id and trimmed reason and records the return', async () => {
    const { ctx, rpc } = fakeStore({ data: { order_id: 42, reason: 'Returned unopened', created_at: '2026-12-14T10:00:00Z' } });
    await StoreService.prototype.returnRestockOrder.call(ctx, '42', '  Returned unopened ');
    expect(rpc).toHaveBeenCalledWith('admin_return_restock_order', { p_order_id: 42, p_reason: 'Returned unopened' });
    expect(ctx.orderReturns()['42']).toEqual({ reason: 'Returned unopened', createdAt: '2026-12-14T10:00:00Z' });
  });

  it('reports "Returns migration not applied yet" and records nothing when the RPC is missing', async () => {
    const { ctx } = fakeStore({ error: { code: 'PGRST202', message: 'Could not find the function public.admin_return_restock_order(p_order_id, p_reason) in the schema cache' } });
    await expect(StoreService.prototype.returnRestockOrder.call(ctx, '42', 'Returned')).rejects.toThrow(RETURNS_MIGRATION_MISSING_MESSAGE);
    expect(ctx.orderReturns()).toEqual({});
  });
});

describe('Orders component admin flows', () => {
  const proto = Orders.prototype as any;
  const pendingOrder = { id: '7', status: 'Processing', paymentStatus: 'pending', paymentMethod: 'instapay', lines: [line(1, 2)] };

  function fakeOrders() {
    const ctx: any = {
      actionBusy: signal(''),
      actionError: signal(''),
      failPaymentFor: signal<string | null>(null),
      returnFor: signal<string | null>(null),
      returnReason: signal(''),
      returnError: signal(''),
      applyOrderChange: vi.fn(async () => true),
      auth: { isAdmin: () => true },
      store: {
        orderReturns: signal<Record<string, unknown>>({}),
        returnRestockOrder: vi.fn(async () => undefined),
        loadAdminDashboard: vi.fn(async () => undefined),
        adminDashboard: () => null,
      },
    };
    ctx.isReturned = proto.isReturned.bind(ctx);
    ctx.canReturn = proto.canReturn.bind(ctx);
    return ctx;
  }

  it('does nothing until the admin picks an option in the panel (no silent auto-cancel)', async () => {
    const ctx = fakeOrders();
    proto.openFailedPayment.call(ctx, pendingOrder);
    expect(ctx.failPaymentFor()).toBe('7');
    expect(ctx.applyOrderChange).not.toHaveBeenCalled();
    proto.closeFailedPayment.call(ctx);
    expect(ctx.failPaymentFor()).toBeNull();
    expect(ctx.applyOrderChange).not.toHaveBeenCalled();
  });

  it('"Yes" sends only status Cancelled (trigger restocks once); "No" only marks payment failed', async () => {
    const yes = fakeOrders();
    proto.openFailedPayment.call(yes, pendingOrder);
    await proto.resolveFailedPayment.call(yes, pendingOrder, 'cancel-restock');
    expect(yes.applyOrderChange).toHaveBeenCalledTimes(1);
    expect(yes.applyOrderChange).toHaveBeenCalledWith('7', { status: 'Cancelled' });
    expect(yes.failPaymentFor()).toBeNull();

    const no = fakeOrders();
    proto.openFailedPayment.call(no, pendingOrder);
    await proto.resolveFailedPayment.call(no, pendingOrder, 'mark-failed-only');
    expect(no.applyOrderChange).toHaveBeenCalledWith('7', { payment_status: 'failed' });
  });

  it('ignores a choice for an order whose panel is not open', async () => {
    const ctx = fakeOrders();
    await proto.resolveFailedPayment.call(ctx, pendingOrder, 'cancel-restock');
    expect(ctx.applyOrderChange).not.toHaveBeenCalled();
  });

  it('return requires a reason, then calls the store once and closes the panel', async () => {
    const delivered = { ...pendingOrder, id: '9', status: 'Delivered', paymentStatus: 'confirmed' };
    const ctx = fakeOrders();
    proto.openReturn.call(ctx, delivered);
    expect(ctx.returnFor()).toBe('9');

    await proto.confirmReturn.call(ctx, delivered);
    expect(ctx.returnError()).toContain('reason');
    expect(ctx.store.returnRestockOrder).not.toHaveBeenCalled();

    ctx.returnReason.set('Customer returned unopened');
    await proto.confirmReturn.call(ctx, delivered);
    expect(ctx.store.returnRestockOrder).toHaveBeenCalledTimes(1);
    expect(ctx.store.returnRestockOrder).toHaveBeenCalledWith('9', 'Customer returned unopened');
    expect(ctx.returnFor()).toBeNull();
  });

  it('does not open the return panel for an order that was already returned', () => {
    const delivered = { ...pendingOrder, id: '9', status: 'Delivered', paymentStatus: 'confirmed' };
    const ctx = fakeOrders();
    ctx.store.orderReturns.set({ '9': { reason: 'x', createdAt: '' } });
    proto.openReturn.call(ctx, delivered);
    expect(ctx.returnFor()).toBeNull();
  });
});
