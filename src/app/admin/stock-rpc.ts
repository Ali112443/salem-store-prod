/**
 * Admin stock RPC helpers (pure, framework-free so they can be unit-tested).
 *
 * Server side: supabase/migrations/20261214000300_admin_variant_stock_compare_and_set.sql
 *   admin_set_variant_stock(p_variant_id, p_expected_stock, p_new_stock)
 *     -> raises 'STOCK_CHANGED:<id>:<current>' if stock no longer equals p_expected_stock
 *   admin_adjust_variant_stock(p_variant_id, p_delta)
 *     -> raises 'OUT_OF_STOCK:<id>' if the result would be below 0
 */

export const SET_STOCK_RPC = 'admin_set_variant_stock';
export const ADJUST_STOCK_RPC = 'admin_adjust_variant_stock';

export const STOCK_MIGRATION_MISSING_MESSAGE =
  'Stock migration not applied yet (20261214000300). Stock was NOT changed. Apply the migration, then try again.';

export type StockRpcErrorKind = 'stock_changed' | 'migration_missing' | 'below_zero' | 'other';

export interface RpcErrorLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

/** Error thrown by ProductService stock methods. `current` is the server's stock when known. */
export class StockRpcError extends Error {
  constructor(
    readonly kind: StockRpcErrorKind,
    message: string,
    readonly current: number | null = null,
  ) {
    super(message);
    this.name = 'StockRpcError';
  }
}

/** Parses 'STOCK_CHANGED:<variantId>:<current>' anywhere in the message. */
export function parseStockChanged(message: string | null | undefined): { variantId: number; current: number } | null {
  const match = /STOCK_CHANGED:(\d+):(-?\d+)/.exec(message ?? '');
  if (!match) return null;
  const variantId = Number(match[1]);
  const current = Number(match[2]);
  return Number.isSafeInteger(variantId) && Number.isSafeInteger(current) ? { variantId, current } : null;
}

/**
 * True when the RPC itself does not exist yet (migration not applied).
 * PostgREST: PGRST202 "Could not find the function public.x(...) in the schema cache".
 * Postgres:  42883 "function public.x(...) does not exist".
 */
export function isMissingRpcError(error: RpcErrorLike | null | undefined, rpcName: string): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202') return true;
  const text = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`;
  if (error.code === '42883' && text.includes(rpcName)) return true;
  return (
    text.includes(rpcName) &&
    /(could not find the function|function .* does not exist|schema cache)/i.test(text)
  );
}

export function stockChangedMessage(current: number): string {
  return `Stock changed while you were editing (now ${current}). Review and save again.`;
}

export function belowZeroMessage(current: number, delta: number): string {
  return `Cannot remove ${Math.abs(delta)}: only ${current} in stock. Stock can't go below 0.`;
}

/** Maps a Supabase RPC error to a StockRpcError with an admin-facing message. */
export function classifyStockRpcError(
  error: RpcErrorLike,
  rpcName: string,
  context: { variantId: number; delta?: number; knownStock?: number | null },
): StockRpcError {
  if (isMissingRpcError(error, rpcName)) {
    return new StockRpcError('migration_missing', STOCK_MIGRATION_MISSING_MESSAGE);
  }
  const changed = parseStockChanged(error.message);
  if (changed && changed.variantId === context.variantId) {
    return new StockRpcError('stock_changed', stockChangedMessage(changed.current), changed.current);
  }
  if ((error.message ?? '').includes(`OUT_OF_STOCK:${context.variantId}`)) {
    const current = context.knownStock ?? null;
    return new StockRpcError(
      'below_zero',
      current !== null && context.delta !== undefined
        ? belowZeroMessage(current, context.delta)
        : "This change would make stock negative. Stock can't go below 0.",
      current,
    );
  }
  return new StockRpcError('other', error.message || 'Could not save stock');
}

/** Client-side validation for an adjustment; returns an error message or null. */
export function validateStockAdjustment(current: number, delta: number): string | null {
  if (!Number.isInteger(delta) || delta === 0) return 'Enter a whole number greater than 0.';
  if (Math.abs(delta) > 1_000_000) return 'Adjustment is too large.';
  if (current + delta < 0) return belowZeroMessage(current, delta);
  return null;
}
