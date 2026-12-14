// Partially compiled Angular libraries (e.g. @angular/common) need the JIT compiler in plain Node.
import '@angular/compiler';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { ProductService } from '../product.service';
import { AdminProducts } from './admin-products/admin-products';
import {
  STOCK_MIGRATION_MISSING_MESSAGE,
  StockRpcError,
  classifyStockRpcError,
  isMissingRpcError,
  parseStockChanged,
  stockChangedMessage,
  validateStockAdjustment,
} from './stock-rpc';

const VARIANT_ID = 7;
const PRODUCT_ID = 3;

/** Minimal stand-in for ProductService state + a scripted Supabase rpc(). */
function fakeService(rpcResult: { data?: unknown; error?: unknown }, serverStockAfterReload = 4) {
  const products = signal<any[]>([{ id: PRODUCT_ID, variants: [{ id: VARIANT_ID, stock: 5, active: true }] }]);
  const rpc = vi.fn(async () => ({ data: rpcResult.data ?? null, error: rpcResult.error ?? null }));
  const from = vi.fn(() => {
    throw new Error('direct table write attempted');
  });
  const ctx: any = {
    supabase: { rpc, from },
    products,
    loadAdminStock: vi.fn(async () =>
      products.update((items) =>
        items.map((p) => ({ ...p, variants: p.variants.map((v: any) => ({ ...v, stock: serverStockAfterReload })) })),
      ),
    ),
    loadRecentStockAlerts: vi.fn(async () => undefined),
  };
  ctx.reloadVariantStock = ProductService.prototype.reloadVariantStock.bind(ctx);
  ctx.afterVariantStockWrite = (ProductService.prototype as any).afterVariantStockWrite.bind(ctx);
  return { ctx, rpc, from, products };
}

describe('stock-rpc helpers', () => {
  it('parses STOCK_CHANGED:<id>:<current>', () => {
    expect(parseStockChanged('STOCK_CHANGED:7:4')).toEqual({ variantId: 7, current: 4 });
    expect(parseStockChanged('ERROR: STOCK_CHANGED:12:0 (hint)')).toEqual({ variantId: 12, current: 0 });
    expect(parseStockChanged('OUT_OF_STOCK:7')).toBeNull();
    expect(parseStockChanged(undefined)).toBeNull();
  });

  it('detects a missing RPC (migration not applied) from PostgREST and Postgres errors', () => {
    expect(isMissingRpcError({ code: 'PGRST202', message: 'Could not find the function public.admin_set_variant_stock(p_expected_stock, p_new_stock, p_variant_id) in the schema cache' }, 'admin_set_variant_stock')).toBe(true);
    expect(isMissingRpcError({ code: '42883', message: 'function public.admin_adjust_variant_stock(bigint, integer) does not exist' }, 'admin_adjust_variant_stock')).toBe(true);
    expect(isMissingRpcError({ code: 'P0001', message: 'STOCK_CHANGED:7:4' }, 'admin_set_variant_stock')).toBe(false);
    expect(isMissingRpcError(null, 'admin_set_variant_stock')).toBe(false);
  });

  it('classifies errors into admin-facing messages', () => {
    const changed = classifyStockRpcError({ code: 'P0001', message: 'STOCK_CHANGED:7:4' }, 'admin_set_variant_stock', { variantId: 7 });
    expect(changed.kind).toBe('stock_changed');
    expect(changed.current).toBe(4);
    expect(changed.message).toBe('Stock changed while you were editing (now 4). Review and save again.');

    const missing = classifyStockRpcError({ code: 'PGRST202', message: 'Could not find the function' }, 'admin_set_variant_stock', { variantId: 7 });
    expect(missing.kind).toBe('migration_missing');
    expect(missing.message).toBe(STOCK_MIGRATION_MISSING_MESSAGE);

    const below = classifyStockRpcError({ code: 'P0001', message: 'OUT_OF_STOCK:7' }, 'admin_adjust_variant_stock', { variantId: 7, delta: -9, knownStock: 2 });
    expect(below.kind).toBe('below_zero');
    expect(below.message).toContain("can't go below 0");

    // STOCK_CHANGED for a different variant is not misattributed.
    expect(classifyStockRpcError({ message: 'STOCK_CHANGED:99:1' }, 'admin_set_variant_stock', { variantId: 7 }).kind).toBe('other');
  });

  it('validates adjustments and blocks results below 0', () => {
    expect(validateStockAdjustment(5, 3)).toBeNull();
    expect(validateStockAdjustment(5, -5)).toBeNull();
    expect(validateStockAdjustment(5, -6)).toContain('only 5 in stock');
    expect(validateStockAdjustment(5, 0)).not.toBeNull();
    expect(validateStockAdjustment(5, 1.5)).not.toBeNull();
  });
});

describe('ProductService.setVariantStock (compare-and-set)', () => {
  it('calls admin_set_variant_stock with the expected value and never writes the table directly', async () => {
    const { ctx, rpc, from } = fakeService({ data: { id: VARIANT_ID, product_id: PRODUCT_ID, stock: 9 } });
    await ProductService.prototype.setVariantStock.call(ctx, VARIANT_ID, 5, 9);
    expect(rpc).toHaveBeenCalledWith('admin_set_variant_stock', { p_variant_id: VARIANT_ID, p_expected_stock: 5, p_new_stock: 9 });
    expect(from).not.toHaveBeenCalled();
    expect(ctx.loadAdminStock).toHaveBeenCalledWith([PRODUCT_ID]);
  });

  it('on STOCK_CHANGED reloads the row into the signal, throws a clear message and does not retry', async () => {
    const { ctx, rpc, products } = fakeService({ error: { code: 'P0001', message: `STOCK_CHANGED:${VARIANT_ID}:4` } }, 4);
    const failure = await ProductService.prototype.setVariantStock.call(ctx, VARIANT_ID, 5, 15).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(StockRpcError);
    expect((failure as StockRpcError).kind).toBe('stock_changed');
    expect((failure as StockRpcError).message).toBe(stockChangedMessage(4));
    expect(rpc).toHaveBeenCalledTimes(1); // no silent retry
    expect(ctx.loadAdminStock).toHaveBeenCalledWith([PRODUCT_ID]);
    expect(products()[0].variants[0].stock).toBe(4); // UI signal now shows the server value
  });

  it('when the migration is missing: clear message and NO fallback to a direct write', async () => {
    const { ctx, rpc, from } = fakeService({ error: { code: 'PGRST202', message: 'Could not find the function public.admin_set_variant_stock in the schema cache' } });
    const failure = await ProductService.prototype.setVariantStock.call(ctx, VARIANT_ID, 5, 9).catch((e: unknown) => e);
    expect((failure as StockRpcError).kind).toBe('migration_missing');
    expect((failure as Error).message).toContain('Stock migration not applied yet');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalled();
  });

  it('adjustVariantStock blocks results below 0 before calling the server', async () => {
    const { ctx, rpc } = fakeService({});
    const failure = await ProductService.prototype.adjustVariantStock.call(ctx, VARIANT_ID, -6, 5).catch((e: unknown) => e);
    expect((failure as StockRpcError).kind).toBe('below_zero');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('adjustVariantStock reports the real stock when the server refuses (stock dropped meanwhile)', async () => {
    const { ctx, rpc } = fakeService({ error: { code: 'P0001', message: `OUT_OF_STOCK:${VARIANT_ID}` } }, 1);
    const failure = await ProductService.prototype.adjustVariantStock.call(ctx, VARIANT_ID, -3, 5).catch((e: unknown) => e);
    expect(rpc).toHaveBeenCalledWith('admin_adjust_variant_stock', { p_variant_id: VARIANT_ID, p_delta: -3 });
    expect((failure as StockRpcError).kind).toBe('below_zero');
    expect((failure as Error).message).toContain('only 1 in stock');
  });
});

describe('AdminProducts.commitVariantStock on STOCK_CHANGED', () => {
  it('drops the stale draft, shows the conflict message and keeps the error visible', async () => {
    const proto = AdminProducts.prototype as any;
    const variant = { id: VARIANT_ID, stock: 5, active: true };
    const ctx: any = {
      stockDrafts: signal<Record<number, number>>({ [VARIANT_ID]: 15 }),
      variantSaveState: signal<Record<number, string>>({}),
      variantErrorText: signal<Record<number, string>>({}),
      variantClearTimers: new Map(),
      productService: {
        setVariantStock: vi.fn(async () => {
          throw new StockRpcError('stock_changed', stockChangedMessage(4), 4);
        }),
      },
    };
    ctx.clearStockDraft = proto.clearStockDraft.bind(ctx);
    ctx.setVariantStatus = proto.setVariantStatus.bind(ctx);

    await proto.commitVariantStock.call(ctx, variant, '15');

    expect(ctx.productService.setVariantStock).toHaveBeenCalledWith(VARIANT_ID, 5, 15); // expected = loaded value
    expect(ctx.productService.setVariantStock).toHaveBeenCalledTimes(1);
    expect(ctx.stockDrafts()[VARIANT_ID]).toBeUndefined();
    expect(ctx.variantSaveState()[VARIANT_ID]).toBe('error');
    expect(ctx.variantErrorText()[VARIANT_ID]).toBe('Stock changed while you were editing (now 4). Review and save again.');
  });
});
