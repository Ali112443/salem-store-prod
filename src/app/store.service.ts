import { Injectable, signal, computed, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { variantQuantityLimit } from './order-rules.mjs';
import {
  applyOutOfStockToCart,
  buildCreateOrderArgs,
  checkoutErrorMessage,
  isAvailabilityError,
  orderRecordFromRpc,
  parseOutOfStockVariantId,
} from './checkout-contract.mjs';
import { RETURN_RESTOCK_RPC, isMissingReturnsMigration, returnErrorMessage } from './orders/order-admin-actions';
import {
  BundleCartItem,
  BundleSnapshotSource,
  OrderBundleLine,
  addBundleToCart,
  bundleCartCount,
  bundleCartSubtotal,
  bundleOrderRequestLines,
  isBundleOrderLine,
  orderBundleLineFromRow,
  parseUnavailableBundleId,
  removeBundleFromCart,
  removeBundlesWithVariant,
  sanitizeStoredBundleCart,
} from './bundle-cart';

export interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
  oldPrice?: number;
  rating: number;
  reviews: number;
  image: string;
  /** Ordered images: [0] = main (same as `image`), [1] = hover / nutrition facts. */
  images?: string[];
  badge?: string;
  description: string;
  colors: string[];
  sizes: string[];
  variants: ProductVariant[];
  /** Aggregate display count; checkout validates stock against the chosen variant. */
  stock: number;
  active: boolean;
  createdAt: string | null;
  /** Manual display order: higher is shown first in the storefront. Default 0. */
  sortPriority: number;
}
export interface ProductVariant {
  id: number;
  size: string;
  color: string;
  stock: number | null;
  active: boolean;
  available: boolean;
  image?: string | null;
  lowStockThreshold?: number | null;
}
export interface CartItem {
  product: Product;
  quantity: number;
  size: string;
  color: string;
}
export interface Order {
  id: string;
  publicCode: string;
  date: string;
  total: number;
  subtotal: number | null;
  discount: number | null;
  shippingFee: number | null;
  couponCode: string | null;
  currencyCode: string | null;
  status: string;
  items: number;
  /** Product lines (unchanged format). */
  lines: CartItem[];
  /** Bundle lines (orders.lines entries with kind = 'bundle'). */
  bundles: OrderBundleLine[];
  shipping: unknown;
  paymentMethod: string | null;
  paymentStatus: string | null;
}
export interface OrderReturnInfo {
  reason: string;
  createdAt: string;
}
export interface AdminDashboardSummary {
  total_orders: number; pending_orders: number; completed_orders: number; eligible_revenue: number;
  recent_orders: Array<{ id: number | string; public_code?: string | null; total: number; status: string; payment_status: string | null; created_at: string }>;
  low_stock_threshold: number | null;
  low_stock_variants: Array<{ id: number; product_id: number; size: string; color: string; stock: number }>;
  low_stock_count: number | null;
}

type CheckoutShipping = {
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  address: string;
  city: string;
  governorate: string;
  notes: string;
};

interface OrderLineRow {
  product?: { id?: number; name?: string; category?: string; price?: number | string; old_price?: number | string | null;
    rating?: number | string; reviews?: number; image?: string | null; badge?: string | null; description?: string | null;
    colors?: string[] | null; sizes?: string[] | null } | null;
  product_id?: number; product_name?: string; unit_price?: number | string; quantity?: number | string;
  size?: string; color?: string; image?: string | null;
}
interface OrderRow {
  id: string | number; public_code?: string | null; created_at?: string | null; total: number | string; subtotal?: number | string | null;
  discount_total?: number | string | null; shipping_fee?: number | string | null; coupon_code?: string | null;
  currency_code?: string | null; status: string; lines?: unknown; shipping?: Record<string, unknown> | null;
  payment_method?: string | null; payment_status?: string | null;
}

/** Exactly the columns toOrder() reads (replaces select('*')). */
const ORDER_COLS =
  'id,public_code,created_at,total,subtotal,discount_total,shipping_fee,coupon_code,currency_code,status,lines,shipping,payment_method,payment_status';

function toOrder(row: OrderRow): Order {
  const allLines: unknown[] = Array.isArray(row.lines) ? row.lines : [];
  const lines = allLines.filter((line) => !isBundleOrderLine(line)) as OrderLineRow[];
  const bundles = allLines.filter(isBundleOrderLine).map((line) => orderBundleLineFromRow(line as Record<string, unknown>));
  return {
    id: String(row.id),
    publicCode: row.public_code ?? '',
    date: row.created_at ? new Date(row.created_at).toLocaleDateString('en-US') : '',
    total: Number(row.total),
    subtotal: row.subtotal === null || row.subtotal === undefined ? null : Number(row.subtotal),
    discount: row.discount_total === null || row.discount_total === undefined ? null : Number(row.discount_total),
    shippingFee: row.shipping_fee === null || row.shipping_fee === undefined ? null : Number(row.shipping_fee),
    couponCode: row.coupon_code ?? null,
    currencyCode: row.currency_code ?? null,
    status: row.status,
    items:
      lines.reduce((sum, line) => sum + Number(line.quantity ?? 0), 0) +
      bundles.reduce((sum, line) => sum + line.quantity, 0),
    lines: lines.map((line) => ({
      product: {
        id: Number(line.product?.id ?? line.product_id),
        name: line.product?.name ?? line.product_name ?? '',
        category: line.product?.category ?? '',
        price: Number(line.unit_price ?? line.product?.price ?? 0),
        oldPrice: line.product?.old_price == null ? undefined : Number(line.product.old_price),
        rating: Number(line.product?.rating ?? 0),
        reviews: Number(line.product?.reviews ?? 0),
        image: line.image ?? line.product?.image ?? '',
        badge: line.product?.badge ?? undefined,
        description: line.product?.description ?? '',
        colors: line.product?.colors ?? [],
        sizes: line.product?.sizes ?? [],
        variants: [],
        stock: 0,
        active: true,
        createdAt: null,
        sortPriority: 0,
      },
      quantity: Number(line.quantity),
      size: line.size ?? '',
      color: line.color ?? '',
    })),
    bundles,
    shipping: row.shipping,
    paymentMethod: row.payment_method ?? (typeof row.shipping?.['paymentMethod'] === 'string' ? row.shipping['paymentMethod'] : null),
    paymentStatus: row.payment_status ?? null,
  };
}

const BUNDLE_CART_KEY = 'iron-cart-bundles';

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

@Injectable({ providedIn: 'root' })
export class StoreService {
  private readonly supabase = inject(SupabaseService).client;
  private memoryOrderAttempt: { fingerprint: string; key: string } | null = null;
  cart = signal<CartItem[]>(load<CartItem[]>('iron-cart', []));
  /** Bundle lines, kept apart from product lines so the product cart format never changes. */
  readonly bundleCart = signal<BundleCartItem[]>(sanitizeStoredBundleCart(load<unknown>(BUNDLE_CART_KEY, [])));
  wishlist = signal<number[]>(load<number[]>('iron-wishlist', []));
  orders = signal<Order[]>([]);
  /** Admin: returns recorded by admin_return_restock_order(), keyed by order id. */
  readonly orderReturns = signal<Record<string, OrderReturnInfo>>({});
  readonly ordersLoading = signal(false);
  readonly ordersError = signal('');
  readonly ordersHasMore = signal(false);
  readonly ordersCount = signal(0);
  readonly ordersPageSize = 25;
  readonly adminDashboard = signal<AdminDashboardSummary | null>(null);
  readonly dashboardLoading = signal(false);
  readonly dashboardError = signal('');
  coupon = signal('');
  readonly estimatedDiscount = computed(() => 0);

  readonly cartCount = computed(
    () => this.cart().reduce((sum, item) => sum + item.quantity, 0) + bundleCartCount(this.bundleCart()),
  );
  readonly subtotal = computed(
    () =>
      this.cart().reduce((sum, item) => sum + item.product.price * item.quantity, 0) +
      bundleCartSubtotal(this.bundleCart()),
  );
  readonly hasCartLines = computed(() => this.cart().length > 0 || this.bundleCart().length > 0);
  /** Local values are display estimates only; create_order returns the final total. */
  readonly discount = computed(() => this.estimatedDiscount());
  readonly total = computed(() => this.subtotal());
  readonly shipping = computed(() => 0);
  readonly grandTotal = computed(() => this.subtotal());

  variantStock(product: Product, size: string, color: string): number {
    return variantQuantityLimit(product.variants ?? [], size, color);
  }

  saveCart(items: CartItem[]) {
    this.cart.set(items);
    try {
      localStorage.setItem('iron-cart', JSON.stringify(items));
    } catch {
      // The in-memory cart remains usable when browser storage is unavailable.
    }
  }

  saveBundleCart(items: BundleCartItem[]) {
    this.bundleCart.set(items);
    try {
      localStorage.setItem(BUNDLE_CART_KEY, JSON.stringify(items));
    } catch {
      // The in-memory cart remains usable when browser storage is unavailable.
    }
  }

  /** Adds a bundle at the bundle price; returns how many units were added (capped at 20 per bundle). */
  addBundleToCart(bundle: BundleSnapshotSource, quantity = 1): number {
    const { lines, added } = addBundleToCart(this.bundleCart(), bundle, quantity);
    if (added > 0) this.saveBundleCart(lines);
    return added;
  }

  removeBundle(bundleId: number) {
    this.saveBundleCart(removeBundleFromCart(this.bundleCart(), bundleId));
  }

  addToCart(product: Product, size?: string, color?: string) {
    const availableVariant = (product.variants ?? []).find((variant) => variant.active && variant.available);
    size ??= availableVariant?.size ?? product.sizes[0];
    color ??= availableVariant?.color ?? product.colors[0] ?? 'Standard';
    const stock = this.variantStock(product, size, color);
    if (stock < 1) return;
    const items = [...this.cart()];
    const productQuantity = items
      .filter((item) => item.product.id === product.id && item.size === size && item.color === color)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (productQuantity >= stock) return;
    const index = items.findIndex(
      (item) => item.product.id === product.id && item.size === size && item.color === color,
    );
    if (index >= 0) {
      if (items[index].quantity >= Math.min(20, stock)) return;
      items[index] = { ...items[index], product, quantity: items[index].quantity + 1 };
    }
    else items.push({ product, quantity: 1, size, color });
    this.saveCart(items);
  }

  toggleWishlist(id: number) {
    const next = this.wishlist().includes(id)
      ? this.wishlist().filter((item) => item !== id)
      : [...this.wishlist(), id];
    this.wishlist.set(next);
    try { localStorage.setItem('iron-wishlist', JSON.stringify(next)); } catch { /* Keep this session usable without storage. */ }
  }

  async loadOrders(options: { append?: boolean; status?: string; paymentStatus?: string; search?: string } = {}) {
    this.ordersLoading.set(true);
    this.ordersError.set('');
    try {
      const append = options.append === true;
      const offset = append ? this.orders().length : 0;
      let query = this.supabase
        .from('orders')
        .select(ORDER_COLS, { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + this.ordersPageSize - 1);
      if (options.status) query = query.eq('status', options.status);
      if (options.paymentStatus) query = query.eq('payment_status', options.paymentStatus);
      const search = (options.search ?? '').trim().replace(/[^a-zA-Z0-9@.+_-]/g, '');
      if (search) {
        if (/^\d+$/.test(search)) query = query.or(`id.eq.${search},public_code.ilike.%${search}%,shipping->>email.ilike.%${search}%,shipping->>phone.ilike.%${search}%`);
        else query = query.or(`public_code.ilike.%${search}%,shipping->>email.ilike.%${search}%,shipping->>phone.ilike.%${search}%`);
      }
      const { data, error, count } = await query;
      if (error) throw new Error(error.message);
      const rows = (data ?? []).map(toOrder);
      this.orders.set(append ? [...this.orders(), ...rows] : rows);
      this.ordersCount.set(count ?? 0);
      this.ordersHasMore.set(offset + rows.length < (count ?? 0));
    } catch (error) {
      this.ordersError.set(error instanceof Error ? error.message : 'Could not load orders');
    } finally {
      this.ordersLoading.set(false);
    }
  }

  async cancelOrder(id: string) {
    const { data, error } = await this.supabase.rpc('cancel_own_order', { p_order_id: id });
    if (error) throw new Error(error.message);
    const row = orderRecordFromRpc(data);
    if (!row) throw new Error('The server did not return the cancelled order');
    const updated = toOrder(row as unknown as OrderRow);
    this.orders.update((items) => items.map((order) => order.id === updated.id ? updated : order));
    return updated;
  }

  async loadAdminDashboard(lowStockThreshold: number | null = null) {
    this.dashboardLoading.set(true);
    this.dashboardError.set('');
    try {
      const { data, error } = await this.supabase.rpc('spider_admin_dashboard', { p_low_stock_threshold: lowStockThreshold });
      if (error) throw new Error(error.message);
      if (!data || typeof data !== 'object') throw new Error('Dashboard response is invalid');
      this.adminDashboard.set(data as AdminDashboardSummary);
    } catch (error) {
      this.dashboardError.set(error instanceof Error ? error.message : 'Could not load dashboard');
    } finally { this.dashboardLoading.set(false); }
  }

  async updateOrder(id: string, change: { status?: string; payment_status?: string }) {
    const { data, error } = await this.supabase.from('orders').update(change).eq('id', id).select(ORDER_COLS);
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Order update was not authorized or order was not found');
    const updated = toOrder(data[0]);
    this.orders.update((items) => items.map((order) => order.id === id ? updated : order));
    return updated;
  }

  /**
   * Admin: loads return records for the given orders. If the returns migration is not applied yet the
   * table doesn't exist; that is tolerated silently (the button then explains it when clicked).
   */
  async loadOrderReturns(orderIds: readonly string[]) {
    const ids = [...new Set(orderIds)].filter((id) => /^[1-9][0-9]{0,18}$/.test(id));
    if (!ids.length) return;
    const { data, error } = await this.supabase
      .from('order_returns')
      .select('order_id,reason,created_at')
      .in('order_id', ids);
    if (error) {
      if (!isMissingReturnsMigration(error)) console.warn('Could not load order returns:', error.message);
      return;
    }
    const loaded: Record<string, OrderReturnInfo> = {};
    for (const row of (data ?? []) as Array<{ order_id: number | string; reason: string; created_at: string }>) {
      loaded[String(row.order_id)] = { reason: row.reason, createdAt: row.created_at };
    }
    this.orderReturns.update((current) => ({ ...current, ...loaded }));
  }

  /** Admin: "Return / restock" for a Shipped/Delivered order (idempotent server-side). */
  async returnRestockOrder(id: string, reason: string) {
    const { data, error } = await this.supabase.rpc(RETURN_RESTOCK_RPC, { p_order_id: Number(id), p_reason: reason.trim() });
    if (error) throw new Error(returnErrorMessage(error));
    const row = (Array.isArray(data) ? data[0] : data) as { reason?: string; created_at?: string } | null;
    this.orderReturns.update((current) => ({
      ...current,
      [id]: { reason: row?.reason ?? reason.trim(), createdAt: row?.created_at ?? new Date().toISOString() },
    }));
  }

  private clearOrderAttempt() {
    this.memoryOrderAttempt = null;
    try {
      sessionStorage.removeItem('spider-order-attempt');
    } catch {
      // Storage can be disabled.
    }
  }

  private async idempotencyKey(payload: unknown): Promise<string> {
    const serialized = JSON.stringify(payload);
    let fingerprint = serialized;
    let canPersistFingerprint = false;
    try {
      const fingerprintBytes = new TextEncoder().encode(serialized);
      const digest = await crypto.subtle.digest('SHA-256', fingerprintBytes);
      fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      canPersistFingerprint = true;
    } catch {
      // Keep the fallback fingerprint in memory only; do not persist shipping PII.
    }
    if (this.memoryOrderAttempt?.fingerprint === fingerprint) return this.memoryOrderAttempt.key;
    if (!canPersistFingerprint) {
      const key = crypto.randomUUID();
      this.memoryOrderAttempt = { fingerprint, key };
      return key;
    }
    const attemptKey = 'spider-order-attempt';
    try {
      const saved = JSON.parse(sessionStorage.getItem(attemptKey) ?? 'null');
      if (saved?.fingerprint === fingerprint && typeof saved.key === 'string') {
        this.memoryOrderAttempt = { fingerprint, key: saved.key };
        return saved.key;
      }
      const key = crypto.randomUUID();
      this.memoryOrderAttempt = { fingerprint, key };
      sessionStorage.setItem(attemptKey, JSON.stringify({ fingerprint, key }));
      return key;
    } catch {
      const key = crypto.randomUUID();
      this.memoryOrderAttempt = { fingerprint, key };
      return key;
    }
  }

  async placeOrder(shipping: CheckoutShipping, paymentMethod: string): Promise<Order> {
    const cart = this.cart();
    const bundles = this.bundleCart();
    if (cart.length === 0 && bundles.length === 0) throw new Error('Your cart is empty');
    const bundleLines = bundleOrderRequestLines(bundles);
    // bundleLines only joins the fingerprint when present, so product-only requests hash exactly as before.
    const request = bundleLines.length
      ? { cart, bundles: bundleLines, shipping, paymentMethod, coupon: this.coupon().trim().toUpperCase() }
      : { cart, shipping, paymentMethod, coupon: this.coupon().trim().toUpperCase() };
    const idempotencyKey = await this.idempotencyKey(request);
    const { data, error } = await this.supabase.rpc('create_order', {
      ...buildCreateOrderArgs(cart, shipping, paymentMethod, request.coupon, idempotencyKey, bundleLines),
    });
    if (error) {
      const outOfStockVariantId = parseOutOfStockVariantId(error);
      const inProductCart =
        outOfStockVariantId !== null &&
        cart.some((entry) => entry.product.variants?.some((variant) => variant.id === outOfStockVariantId));
      if (outOfStockVariantId !== null && !inProductCart && bundles.some((b) => b.items.some((i) => i.variantId === outOfStockVariantId))) {
        const { lines, message } = removeBundlesWithVariant(bundles, outOfStockVariantId);
        this.saveBundleCart(lines);
        this.clearOrderAttempt();
        throw new Error(message);
      }
      const unavailableBundleId = parseUnavailableBundleId(error);
      if (unavailableBundleId !== null) {
        const gone = bundles.find((b) => b.bundleId === unavailableBundleId);
        this.saveBundleCart(removeBundleFromCart(bundles, unavailableBundleId));
        this.clearOrderAttempt();
        throw new Error(
          `Sorry, ${gone?.name ?? 'one of the bundles in your cart'} is no longer available. We removed it from your cart.`,
        );
      }
      if (outOfStockVariantId !== null) {
        const { cart: updatedCart, message } = applyOutOfStockToCart(cart, outOfStockVariantId, 0);
        this.saveCart(updatedCart);
        this.memoryOrderAttempt = null;
        try {
          sessionStorage.removeItem('spider-order-attempt');
        } catch {
          // Storage can be disabled.
        }
        throw new Error(message);
      }
      if (isAvailabilityError(error)) {
        this.memoryOrderAttempt = null;
        try {
          sessionStorage.removeItem('spider-order-attempt');
        } catch {
          // Storage can be disabled.
        }
      }
      throw new Error(checkoutErrorMessage(error, cart));
    }
    const row = orderRecordFromRpc(data);
    if (!row) throw new Error('The server did not return the created order');
    const order = toOrder(row as unknown as OrderRow);
    this.orders.update((current) => [order, ...current.filter((item) => item.id !== order.id)]);
    this.saveCart([]);
    this.saveBundleCart([]);
    this.coupon.set('');
    try {
      sessionStorage.removeItem('spider-order-attempt');
    } catch {
      // Storage can be disabled; the order was still created by the database.
    }
    this.memoryOrderAttempt = null;
    return order;
  }
}
