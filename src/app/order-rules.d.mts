import type { ProductVariant } from './store.service';
export function variantIsAvailable(variants: ProductVariant[], size: string, color: string): boolean;
export function variantQuantityLimit(variants: ProductVariant[], size: string, color: string): number;
export function variantOptionHasAvailability(variants: ProductVariant[], key: 'size' | 'color', value: string): boolean;
export function orderProgressIndex(status: string): number;
export function canShipOrder(paymentMethod: string | null, paymentStatus: string | null): boolean;
export function canCancelAndRestoreStock(status: string): boolean;
