/**
 * Pure admin order-action rules (framework-free, unit-tested in order-admin-actions.spec.ts).
 *
 * B) Failed payment: the admin chooses between
 *    - 'cancel-restock': status -> Cancelled. The DB trigger enforce_order_transitions() then sets
 *      payment_status pending -> failed and adds the stock back exactly once.
 *    - 'mark-failed-only': payment_status -> failed, order stays Processing and stock stays reserved
 *      (the payment can still be confirmed later).
 *    Never both in one update, and never automatically.
 * C) Return / restock after Shipped/Delivered: admin_return_restock_order() RPC
 *    (supabase/migrations/20261214000400_order_returns_restock.sql).
 */
import type { OrderBundleLine } from '../bundle-cart';
import { formatVariantLabel } from '../supplement-catalog';

export const RETURN_RESTOCK_RPC = 'admin_return_restock_order';
export const RETURNS_MIGRATION_MISSING_MESSAGE =
  'Returns migration not applied yet (20261214000400). Nothing was changed.';

export type FailedPaymentChoice = 'cancel-restock' | 'mark-failed-only';

export interface AdminOrderLike {
  status: string;
  paymentStatus: string | null;
  paymentMethod?: string | null;
}

export interface OrderLineLike {
  product: { id: number; name: string };
  quantity: number;
  size: string;
  color: string;
}

/** "Mark payment failed" is offered only while the order is open and the payment is unresolved. */
export function canMarkPaymentFailed(order: AdminOrderLike): boolean {
  return order.status === 'Processing' && order.paymentStatus === 'pending';
}

/** The single update to send for the admin's choice. */
export function failedPaymentChange(choice: FailedPaymentChoice): { status?: string; payment_status?: string } {
  return choice === 'cancel-restock' ? { status: 'Cancelled' } : { payment_status: 'failed' };
}

/** Processing + failed payment: stock is still reserved; the admin should be nudged to cancel. */
export function holdsStockAfterFailedPayment(order: AdminOrderLike): boolean {
  return order.status === 'Processing' && order.paymentStatus === 'failed';
}

export function canReturnRestock(order: AdminOrderLike, alreadyReturned: boolean): boolean {
  return !alreadyReturned && (order.status === 'Shipped' || order.status === 'Delivered');
}

export interface RestockPreviewLine {
  key: string;
  label: string;
  quantity: number;
}

/** Exactly what the return will add back, merged per product/variant (mirrors the RPC's per-variant sum). */
/**
 * What a return/restock will add back. Bundle lines restock their included supplements
 * (bundle quantity x item quantity), merged with product lines for the same variant — the same
 * expansion admin_return_restock_order() does through order_line_stock_rows().
 */
export function restockPreview(
  lines: readonly OrderLineLike[],
  bundles: readonly OrderBundleLine[] = [],
): RestockPreviewLine[] {
  const merged = new Map<string, RestockPreviewLine>();
  const add = (productId: number, name: string, size: string, color: string, quantity: number) => {
    if (!Number.isInteger(quantity) || quantity < 1) return;
    const key = `${productId}:${size}:${color}`;
    const existing = merged.get(key);
    if (existing) existing.quantity += quantity;
    else merged.set(key, { key, label: `${name} (${formatVariantLabel(size, color)})`, quantity });
  };
  for (const line of lines) add(line.product.id, line.product.name, line.size, line.color, Number(line.quantity));
  for (const bundle of bundles) {
    for (const item of bundle.items) {
      add(item.productId, item.productName, item.size, item.color, item.quantity * bundle.quantity);
    }
  }
  return [...merged.values()];
}

export function validateReturnReason(reason: string): string | null {
  const length = reason.trim().length;
  if (length < 3) return 'Enter a reason (at least 3 characters).';
  if (length > 500) return 'Keep the reason under 500 characters.';
  return null;
}

/** PostgREST PGRST202 / Postgres 42883 / PGRST205 (table missing) -> migration not applied. */
export function isMissingReturnsMigration(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === 'PGRST205' || error.code === '42883' || error.code === '42P01') return true;
  return /(could not find the (function|table)|does not exist|schema cache)/i.test(error.message ?? '') &&
    /(admin_return_restock_order|order_returns)/.test(error.message ?? '');
}

/** Admin-facing text for a return error. */
export function returnErrorMessage(error: { code?: string | null; message?: string | null }): string {
  if (isMissingReturnsMigration(error)) return RETURNS_MIGRATION_MISSING_MESSAGE;
  const message = error.message ?? '';
  const known = /(ORDER_NOT_RETURNABLE|RETURN_REASON_REQUIRED):\s*(.*)$/.exec(message);
  if (known) return known[2].charAt(0).toUpperCase() + known[2].slice(1) + '.';
  return message || 'Return failed';
}
