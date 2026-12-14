import { describe, expect, it } from 'vitest';
import { catalogOrder, parseSortPriority } from './catalog-order';
import { mapProductRow } from './product-mapper.mjs';

describe('catalogOrder', () => {
  it('featured (default) puts higher display priority first, then newest', () => {
    const expected = [
      { column: 'sort_priority', ascending: false },
      { column: 'created_at', ascending: false, nullsFirst: false },
      { column: 'id', ascending: false },
    ];
    expect(catalogOrder('featured')).toEqual(expected);
    expect(catalogOrder('')).toEqual(expected);
    expect(catalogOrder(undefined)).toEqual(expected);
  });

  it('newest ignores priority', () => {
    expect(catalogOrder('newest').map((t) => t.column)).toEqual(['created_at', 'id']);
  });

  it('price sorts stay pure price sorts', () => {
    expect(catalogOrder('low')).toEqual([{ column: 'price', ascending: true }, { column: 'id', ascending: false }]);
    expect(catalogOrder('high')).toEqual([{ column: 'price', ascending: false }, { column: 'id', ascending: false }]);
  });
});

describe('parseSortPriority', () => {
  it('defaults to 0 and keeps whole numbers', () => {
    expect(parseSortPriority('')).toBe(0);
    expect(parseSortPriority(null)).toBe(0);
    expect(parseSortPriority('abc')).toBe(0);
    expect(parseSortPriority('100')).toBe(100);
    expect(parseSortPriority(12.9)).toBe(12);
    expect(parseSortPriority('-5')).toBe(-5);
    expect(parseSortPriority(5e9)).toBe(1_000_000);
  });
});

describe('mapProductRow sort_priority', () => {
  const row = { id: 1, name: 'A', category: 'protein', price: 1, old_price: null, rating: 0, reviews: 0, image: null,
    badge: null, description: '', colors: [], sizes: [], active: true, created_at: null };
  it('maps sort_priority and defaults to 0 when missing', () => {
    expect(mapProductRow({ ...row, sort_priority: 100 }, []).sortPriority).toBe(100);
    expect(mapProductRow(row, []).sortPriority).toBe(0);
  });
});
