import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { BUNDLE_PICKER_PAGE_SIZE, ProductService } from './product.service';

/** Fake PostgREST table with `total` rows; records every query it receives. */
function fakeSupabase(total: number, failAtFrom?: number) {
  const calls: { select: string; orders: string[]; from: number; to: number; filters: string[] }[] = [];
  const client = {
    from(table: string) {
      expect(table).toBe('products');
      const call = { select: '', orders: [] as string[], from: 0, to: 0, filters: [] as string[] };
      const q = {
        select(cols: string) { call.select = cols; return q; },
        order(col: string, opts?: { ascending?: boolean }) { call.orders.push(`${col}:${opts?.ascending === false ? 'desc' : 'asc'}`); return q; },
        eq(col: string) { call.filters.push(col); return q; },
        limit() { throw new Error('picker must not use .limit()'); },
        async range(from: number, to: number) {
          call.from = from; call.to = to; calls.push(call);
          if (failAtFrom === from) return { data: null, error: { message: 'boom' } };
          const rows = [];
          for (let i = from; i <= Math.min(to, total - 1); i++) rows.push({ id: i + 1, name: `P${i + 1}`, price: '10.5', image: null });
          return { data: rows, error: null };
        },
      };
      return q;
    },
  };
  return { client, calls };
}

const load = (supabase: unknown) =>
  ProductService.prototype.loadAllProductsForBundlePicker.call({ supabase } as unknown as ProductService);

describe('ProductService.loadAllProductsForBundlePicker', () => {
  it('returns every product, not just one admin page (24) or the storefront page (10)', async () => {
    const { client, calls } = fakeSupabase(87);
    const rows = await load(client);
    expect(rows).toHaveLength(87);
    expect(rows[0]).toEqual({ id: 1, name: 'P1', price: 10.5, image: null });
    expect(calls).toHaveLength(1);
    expect(calls[0].select).toBe('id,name,price,image');
    expect(calls[0].orders).toEqual(['name:asc', 'id:asc']);
    expect(calls[0].filters).toEqual([]); // no active/stock filter hides products
  });

  it('pages past the 1000-row response cap until a short page', async () => {
    const total = BUNDLE_PICKER_PAGE_SIZE * 2 + 5;
    const { client, calls } = fakeSupabase(total);
    const rows = await load(client);
    expect(rows).toHaveLength(total);
    expect(calls.map((c) => [c.from, c.to])).toEqual([
      [0, BUNDLE_PICKER_PAGE_SIZE - 1],
      [BUNDLE_PICKER_PAGE_SIZE, BUNDLE_PICKER_PAGE_SIZE * 2 - 1],
      [BUNDLE_PICKER_PAGE_SIZE * 2, BUNDLE_PICKER_PAGE_SIZE * 3 - 1],
    ]);
  });

  it('makes one extra request when the total is an exact multiple of the page size', async () => {
    const { client, calls } = fakeSupabase(BUNDLE_PICKER_PAGE_SIZE);
    expect(await load(client)).toHaveLength(BUNDLE_PICKER_PAGE_SIZE);
    expect(calls).toHaveLength(2);
  });

  it('throws on a query error instead of returning a partial list', async () => {
    const { client } = fakeSupabase(BUNDLE_PICKER_PAGE_SIZE + 10, BUNDLE_PICKER_PAGE_SIZE);
    await expect(load(client)).rejects.toThrow('boom');
  });
});
