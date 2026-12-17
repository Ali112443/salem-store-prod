/**
 * Pure bundle cart + bundle order-line logic (no Angular, no Supabase) so it can be unit tested.
 *
 * Bundles live in their own cart list next to the product cart (StoreService.bundleCart). The server
 * prices them: create_order receives only {bundle_id, quantity}; the price stored here is a display
 * snapshot, exactly like product prices in the product cart.
 */

/** Same per-line cap the server enforces for products and bundles. */
export const MAX_BUNDLE_QUANTITY = 20;

export interface BundleCartComponent {
  productId: number;
  variantId: number | null;
  productName: string;
  /** Scoop size of the included variant, e.g. "80". */
  size: string | null;
  /** Units of this product in ONE bundle. */
  quantity: number;
}

export interface BundleCartItem {
  bundleId: number;
  name: string;
  image: string;
  /** Display snapshot; the order total always comes from the server. */
  price: number;
  /** Old price shown struck through when it is above `price`. */
  compareAtPrice: number;
  quantity: number;
  items: BundleCartComponent[];
  /** false when the bundle or one of its included variants can no longer be bought. */
  available: boolean;
}

/** The fields of a storefront bundle the cart needs (SupplementBundle satisfies this). */
export interface BundleSnapshotSource {
  id: number;
  name: string;
  image: string;
  price: number;
  compareAtPrice: number;
  available: boolean;
  items: ReadonlyArray<{
    productId: number;
    variantId: number | null;
    productName: string;
    variantSize: string | null;
    quantity: number;
  }>;
}

export function bundleCartSnapshot(bundle: BundleSnapshotSource, quantity: number): BundleCartItem {
  return {
    bundleId: bundle.id,
    name: bundle.name,
    image: bundle.image,
    price: bundle.price,
    compareAtPrice: bundle.compareAtPrice,
    quantity: clampBundleQuantity(quantity),
    available: bundle.available,
    items: bundle.items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId,
      productName: item.productName,
      size: item.variantSize,
      quantity: item.quantity,
    })),
  };
}

export function clampBundleQuantity(quantity: number): number {
  const n = Math.floor(Number(quantity));
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_BUNDLE_QUANTITY, Math.max(1, n));
}

/**
 * Adds `quantity` of a bundle. An existing line for the same bundle is merged (and refreshed with the
 * latest snapshot); the merged quantity never exceeds MAX_BUNDLE_QUANTITY. Unavailable bundles are
 * not added. Returns the new list and how many units were actually added.
 */
export function addBundleToCart(
  lines: readonly BundleCartItem[],
  bundle: BundleSnapshotSource,
  quantity: number,
): { lines: BundleCartItem[]; added: number } {
  const wanted = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!bundle.available || wanted < 1) return { lines: [...lines], added: 0 };
  const index = lines.findIndex((line) => line.bundleId === bundle.id);
  const current = index >= 0 ? lines[index].quantity : 0;
  const next = Math.min(MAX_BUNDLE_QUANTITY, current + wanted);
  const added = next - current;
  if (added < 1) return { lines: [...lines], added: 0 };
  const updated = bundleCartSnapshot(bundle, next);
  const result = [...lines];
  if (index >= 0) result[index] = updated;
  else result.push(updated);
  return { lines: result, added };
}

export function setBundleQuantity(
  lines: readonly BundleCartItem[],
  bundleId: number,
  quantity: number,
): BundleCartItem[] {
  return lines.map((line) =>
    line.bundleId === bundleId ? { ...line, quantity: clampBundleQuantity(quantity) } : line,
  );
}

export function removeBundleFromCart(lines: readonly BundleCartItem[], bundleId: number): BundleCartItem[] {
  return lines.filter((line) => line.bundleId !== bundleId);
}

export function bundleCartCount(lines: readonly BundleCartItem[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

export function bundleCartSubtotal(lines: readonly BundleCartItem[]): number {
  return lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
}

/** The only bundle fields create_order accepts: the server looks up the price itself. */
export function bundleOrderRequestLines(
  lines: readonly BundleCartItem[],
): Array<{ bundle_id: number; quantity: number }> {
  return lines.map((line) => ({ bundle_id: line.bundleId, quantity: line.quantity }));
}

/** `BUNDLE_UNAVAILABLE:<id>` raised by create_order. */
export function parseUnavailableBundleId(error: { message?: string } | null | undefined): number | null {
  const match = String(error?.message ?? '').match(/BUNDLE_UNAVAILABLE:([1-9]\d{0,18})(?=$|[\s.,;:!?])/i);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Drops every bundle that includes `variantId` (create_order raised OUT_OF_STOCK for it). */
export function removeBundlesWithVariant(
  lines: readonly BundleCartItem[],
  variantId: number,
): { lines: BundleCartItem[]; removed: BundleCartItem[]; message: string } {
  const removed = lines.filter((line) => line.items.some((item) => item.variantId === variantId));
  const kept = lines.filter((line) => !removed.includes(line));
  const names = removed.map((line) => line.name).join(', ');
  return {
    lines: kept,
    removed,
    message: removed.length
      ? `Sorry, ${names} ${removed.length === 1 ? 'is' : 'are'} out of stock. We removed it from your cart.`
      : 'Sorry, one of the items in your cart is out of stock.',
  };
}

/** Reads a stored bundle cart defensively (localStorage may hold anything). */
export function sanitizeStoredBundleCart(raw: unknown): BundleCartItem[] {
  if (!Array.isArray(raw)) return [];
  const result: BundleCartItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const line = entry as Partial<BundleCartItem>;
    const bundleId = Number(line.bundleId);
    const price = Number(line.price);
    if (!Number.isSafeInteger(bundleId) || bundleId < 1 || !Number.isFinite(price) || price <= 0) continue;
    if (result.some((existing) => existing.bundleId === bundleId)) continue;
    result.push({
      bundleId,
      name: String(line.name ?? ''),
      image: String(line.image ?? ''),
      price,
      compareAtPrice: Number.isFinite(Number(line.compareAtPrice)) ? Number(line.compareAtPrice) : price,
      quantity: clampBundleQuantity(Number(line.quantity)),
      available: line.available !== false,
      items: Array.isArray(line.items)
        ? line.items.map((item) => ({
            productId: Number(item?.productId),
            variantId: item?.variantId == null ? null : Number(item.variantId),
            productName: String(item?.productName ?? ''),
            size: item?.size == null ? null : String(item.size),
            quantity: Math.max(1, Number(item?.quantity) || 1),
          }))
        : [],
    });
  }
  return result;
}

// ------------------------------------------------------------------------------------------------
// Bundle lines inside a saved order (orders.lines, written by create_order)
// ------------------------------------------------------------------------------------------------

export interface OrderBundleComponent {
  productId: number;
  variantId: number | null;
  productName: string;
  size: string;
  color: string;
  /** Units of this product in ONE bundle. */
  quantity: number;
}

export interface OrderBundleLine {
  bundleId: number;
  name: string;
  image: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  items: OrderBundleComponent[];
}

type RawLine = Record<string, unknown> | null | undefined;

export function isBundleOrderLine(line: unknown): boolean {
  return !!line && typeof line === 'object' && (line as Record<string, unknown>)['kind'] === 'bundle';
}

export function orderBundleLineFromRow(row: RawLine): OrderBundleLine {
  const line = (row ?? {}) as Record<string, unknown>;
  const bundle = (line['bundle'] ?? {}) as Record<string, unknown>;
  const quantity = Math.max(0, Number(line['quantity']) || 0);
  const unitPrice = Number(line['unit_price'] ?? bundle['price'] ?? 0) || 0;
  const items = Array.isArray(line['items']) ? (line['items'] as Record<string, unknown>[]) : [];
  return {
    bundleId: Number(line['bundle_id'] ?? bundle['id'] ?? 0),
    name: String(line['product_name'] ?? bundle['name'] ?? 'Bundle'),
    image: String(line['image'] ?? bundle['image'] ?? ''),
    unitPrice,
    quantity,
    lineTotal: Number(line['line_total'] ?? unitPrice * quantity) || 0,
    items: items.map((item) => ({
      productId: Number(item?.['product_id'] ?? 0),
      variantId: item?.['variant_id'] == null ? null : Number(item['variant_id']),
      productName: String(item?.['product_name'] ?? ''),
      size: String(item?.['size'] ?? ''),
      color: String(item?.['color'] ?? ''),
      quantity: Math.max(1, Number(item?.['quantity']) || 1),
    })),
  };
}
