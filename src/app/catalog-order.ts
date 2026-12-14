/** One ORDER BY term for the storefront catalog query. */
export interface CatalogOrderTerm {
  column: 'sort_priority' | 'created_at' | 'price' | 'id';
  ascending: boolean;
  nullsFirst?: boolean;
}

const NEWEST: CatalogOrderTerm[] = [
  { column: 'created_at', ascending: false, nullsFirst: false },
  { column: 'id', ascending: false },
];

/**
 * ORDER BY for a catalog sort option.
 * - 'featured' (the default, used by the products page and every category): manual
 *   display priority first (higher = shown first), then newest first.
 * - 'newest': newest first only, so the option means what it says.
 * - 'low' / 'high': price, newest first on ties.
 */
export function catalogOrder(sort: string | null | undefined): CatalogOrderTerm[] {
  if (sort === 'low') return [{ column: 'price', ascending: true }, { column: 'id', ascending: false }];
  if (sort === 'high') return [{ column: 'price', ascending: false }, { column: 'id', ascending: false }];
  if (sort === 'newest') return NEWEST;
  return [{ column: 'sort_priority', ascending: false }, ...NEWEST];
}

/** Display priority typed in the admin form: a whole number, 0 when empty or invalid. */
export function parseSortPriority(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(n)) return 0;
  return Math.max(-1_000_000, Math.min(1_000_000, Math.trunc(n)));
}
