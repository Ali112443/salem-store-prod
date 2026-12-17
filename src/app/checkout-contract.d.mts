import type { CartItem } from './store.service';
export function buildCreateOrderArgs(cart: CartItem[], shipping: unknown, paymentMethod: string, couponCode: string,
  idempotencyKey: string, bundleLines?: ReadonlyArray<{ bundle_id: number; quantity: number }>): {
  p_items: Array<{ product_id: number; quantity: number; size: string; color: string } | { bundle_id: number; quantity: number }>;
  p_shipping: unknown; p_payment_method: string; p_coupon_code: string | null; p_idempotency_key: string };
export function orderRecordFromRpc(data: unknown): Record<string, unknown> | null;
export function parseOutOfStockVariantId(error: { code?: string; message?: string } | null | undefined): number | null;
export function isAvailabilityError(error: { code?: string; message?: string } | null | undefined): boolean;
export function applyOutOfStockToCart(cart: CartItem[], variantId: number, availableStock: number): { cart: CartItem[]; message: string };
export function checkoutErrorMessage(error: { code?: string; message?: string } | null | undefined, cart?: CartItem[]): string;
