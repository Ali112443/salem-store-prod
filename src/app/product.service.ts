import { Injectable, inject, signal } from '@angular/core';
import { Product, ProductVariant, StoreService } from './store.service';
import { SupabaseService } from './supabase.service';
import { mapProductRow } from './product-mapper.mjs';
import { INTERNAL_NEUTRAL_COLOR, SUPPLEMENT_CATEGORIES } from './supplement-catalog';
import { prepareImageForUpload } from './image-upload-optimizer';
import { CloudinaryUploadService } from './cloudinary-upload.service';
import { isCloudinaryUrl } from './cloudinary-url';
import {
  ADJUST_STOCK_RPC,
  SET_STOCK_RPC,
  StockRpcError,
  belowZeroMessage,
  classifyStockRpcError,
  validateStockAdjustment,
} from './admin/stock-rpc';
import { catalogOrder, parseSortPriority } from './catalog-order';

export interface ProductWriteInput {
  name: string;
  category: string;
  price: number;
  old_price?: number | null;
  badge?: string | null;
  description: string;
  sizes: string[];
  colors?: string[];
  /** Main image (stored in `image` and images[0]). */
  image?: string;
  /** Hover / nutrition facts image (images[1]). Omit to keep the current one. */
  hoverImage?: string;
  active?: boolean;
  /** Manual display order: higher is shown first. New products default to 0. */
  sort_priority?: number;
}

interface ProductRow {
  id: number; name: string; category: string; price: number | string; old_price: number | string | null;
  rating: number | string; reviews: number; image: string | null; images: string[] | null; badge: string | null;
  description: string | null; colors: string[] | null; sizes: string[] | null;
  active: boolean; created_at: string | null; sort_priority?: number | null;
}

interface VariantAvailabilityRow {
  id: number | string;
  product_id: number | string;
  size: string;
  color: string;
  active: boolean;
  available: boolean;
  image?: string | null;
}

export interface StockAlertItem {
  id: number;
  variant_id: number | null;
  label: string;
  kind: 'low' | 'out';
  stock_after: number;
  threshold: number;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
}

const PUBLIC_PRODUCT_COLS =
  'id,name,category,price,old_price,rating,reviews,image,images,badge,description,colors,sizes,active,created_at,sort_priority';

/** Minimal product row for the admin bundle picker. */
export interface BundlePickerProduct {
  id: number;
  name: string;
  price: number;
  image: string | null;
}

/** Rows per request when loading the full bundle picker list (PostgREST caps responses at 1000 rows). */
export const BUNDLE_PICKER_PAGE_SIZE = 1000;

export interface ProductDeletePreview {
  product_id: number;
  name: string;
  variant_count: number;
  bundle_count: number;
  order_count: number;
  can_delete: boolean;
}

export interface ProductDeleteResult {
  deleted_variants: number;
  images_removed: number;
  storage_warning: string | null;
}

export const toProduct = mapProductRow;

@Injectable({ providedIn: 'root' })
export class ProductService {
  private supabase = inject(SupabaseService).client;
  private store = inject(StoreService);
  private cloudinary = inject(CloudinaryUploadService);

  readonly products = signal<Product[]>([]);
  readonly offers = signal<Product[]>([]);
  readonly offersLoading = signal(false);
  readonly recentStockAlerts = signal<StockAlertItem[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly categories = signal<string[]>(SUPPLEMENT_CATEGORIES.map((c) => c.value));
  readonly catalogPageSize = 10;
  readonly adminPageSize = 24;
  readonly catalogTotalCount = signal(0);
  readonly hasMoreCatalog = signal(false);
  readonly hasMoreAdminCatalog = signal(false);
  private catalogOffset = 0;
  private adminCatalogOffset = 0;
  private requestId = 0;

  /**
   * Reads ONLY public.product_variant_availability (security_invoker = true).
   * Never reads stock or low_stock_threshold from product_variants on the storefront.
   */
  async fetchPublicVariantsByProductIds(ids: number[]): Promise<Map<number, ProductVariant[]>> {
    const byProduct = new Map<number, ProductVariant[]>();
    if (!ids.length) return byProduct;
    const limit = Math.max(200, ids.length * 50);

    const withImage = await this.supabase
      .from('product_variant_availability')
      .select('id,product_id,size,color,active,available,image')
      .in('product_id', ids)
      .order('id')
      .limit(limit);

    let rows: VariantAvailabilityRow[] = [];
    if (!withImage.error) {
      rows = (withImage.data ?? []) as VariantAvailabilityRow[];
    } else {
      const fallback = await this.supabase
        .from('product_variant_availability')
        .select('id,product_id,size,color,active,available')
        .in('product_id', ids)
        .order('id')
        .limit(limit);
      if (fallback.error) throw new Error(fallback.error.message);
      rows = (fallback.data ?? []) as VariantAvailabilityRow[];
    }

    for (const row of rows) {
      const pid = Number(row.product_id);
      const list = byProduct.get(pid) ?? [];
      list.push({
        id: Number(row.id),
        size: row.size,
        color: row.color,
        active: row.active === true,
        available: row.available === true,
        image: row.image ?? null,
        stock: null,
      });
      byProduct.set(pid, list);
    }
    return byProduct;
  }

  async load() {
    const requestId = ++this.requestId;
    this.loading.set(true);
    this.error.set('');
    try {
      const productRows = await this.supabase
        .from('products')
        .select(PUBLIC_PRODUCT_COLS)
        .order('id', { ascending: false })
        .limit(100);
      if (productRows.error) throw new Error(productRows.error.message);
      if (requestId !== this.requestId) return;
      const rows = (productRows.data ?? []) as ProductRow[];
      const ids = rows.map((row) => Number(row.id));
      const byProduct = await this.fetchPublicVariantsByProductIds(ids);
      if (requestId !== this.requestId) return;
      const products = rows.map((row) => toProduct(row, byProduct.get(Number(row.id)) ?? []));
      this.products.set(products);
      this.catalogTotalCount.set(products.length);
      this.syncCartSnapshots(products);
    } catch (error) {
      if (requestId === this.requestId) this.error.set(error instanceof Error ? error.message : 'Could not load products');
    } finally {
      if (requestId === this.requestId) this.loading.set(false);
    }
  }

  async loadOffers(limit = 6) {
    this.offersLoading.set(true);
    try {
      const { data, error } = await this.supabase
        .from('products')
        .select(PUBLIC_PRODUCT_COLS)
        .eq('active', true)
        .not('old_price', 'is', null)
        .order('created_at', { ascending: false, nullsFirst: false })
        .order('id', { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      const validRows = ((data ?? []) as ProductRow[]).filter(
        (row) => row.old_price !== null && Number(row.old_price) > Number(row.price),
      );
      const ids = validRows.map((r) => Number(r.id));
      const byProduct = await this.fetchPublicVariantsByProductIds(ids);
      this.offers.set(validRows.map((row) => toProduct(row, byProduct.get(Number(row.id)) ?? [])));
    } catch {
      this.offers.set([]);
    } finally {
      this.offersLoading.set(false);
    }
  }

  async loadCatalogPage(
    filters: { query: string; category: string; sort: string; maxPrice?: number; page?: number },
    append = false,
  ) {
    const requestId = ++this.requestId;
    const page = Math.max(1, Math.floor(Number(filters.page ?? 1) || 1));
    const from = append ? this.catalogOffset : (page - 1) * this.catalogPageSize;
    const to = from + this.catalogPageSize - 1;

    this.loading.set(true);
    this.error.set('');
    if (!append) {
      this.catalogOffset = from;
      this.hasMoreCatalog.set(false);
    }

    try {
      let query = this.supabase
        .from('products')
        .select(PUBLIC_PRODUCT_COLS, { count: 'exact' })
        .eq('active', true);

      if (filters.category && filters.category !== 'All') {
        query = query.eq('category', filters.category.trim().toLowerCase());
      }

      const search = filters.query.trim().replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/[\\%_]/g, '\\$&');
      if (search) {
        query = query.or(`name.ilike.%${search}%,category.ilike.%${search}%`);
      }
      if (filters.maxPrice !== undefined && Number.isFinite(filters.maxPrice) && filters.maxPrice < 99999) {
        query = query.lte('price', filters.maxPrice);
      }

      for (const term of catalogOrder(filters.sort)) {
        query = query.order(term.column, { ascending: term.ascending, ...(term.nullsFirst === undefined ? {} : { nullsFirst: term.nullsFirst }) });
      }

      const result = await query.range(from, to);
      if (result.error) throw new Error(result.error.message);
      if (requestId !== this.requestId) return;

      const rows = (result.data ?? []) as ProductRow[];
      const total = result.count ?? rows.length;
      const ids = rows.map((row) => Number(row.id));
      const byProduct = await this.fetchPublicVariantsByProductIds(ids);
      if (requestId !== this.requestId) return;

      const products = rows.map((row) => toProduct(row, byProduct.get(Number(row.id)) ?? []));
      this.products.set(append ? [...this.products(), ...products] : products);
      this.catalogTotalCount.set(total);
      this.catalogOffset = from + rows.length;
      this.hasMoreCatalog.set(from + rows.length < total);
      this.syncCartSnapshots(products);
    } catch (error) {
      if (requestId === this.requestId) {
        this.error.set(error instanceof Error ? error.message : 'Could not load products');
      }
    } finally {
      if (requestId === this.requestId) this.loading.set(false);
    }
  }

  private syncCartSnapshots(products: Product[]) {
    if (!products.length || !this.store.cart().length) return;
    const byId = new Map(products.map((product) => [product.id, product]));
    this.store.saveCart(
      this.store.cart().map((item) => ({
        ...item,
        product: byId.get(item.product.id) ?? item.product,
      })),
    );
  }

  /** Admin-only: loads exact stock, threshold overrides, and per-size images from product_variants. */
  async loadAdminStock(productIds?: number[]) {
    const ids = [
      ...new Set(
        (productIds ?? this.products().map((product) => product.id)).filter(
          (id) => Number.isSafeInteger(id) && id > 0,
        ),
      ),
    ];
    if (!ids.length) return;
    const limit = Math.max(200, ids.length * 50);

    let rows: Array<{
      id: number | string;
      product_id: number | string;
      size: string;
      color: string;
      stock: number | string;
      active: boolean;
      low_stock_threshold?: number | null;
      image?: string | null;
    }> = [];

    const withAll = await this.supabase
      .from('product_variants')
      .select('id,product_id,size,color,stock,active,low_stock_threshold,image')
      .in('product_id', ids)
      .order('id')
      .limit(limit);

    if (!withAll.error) {
      rows = withAll.data ?? [];
    } else {
      const fallback = await this.supabase
        .from('product_variants')
        .select('id,product_id,size,color,stock,active,low_stock_threshold')
        .in('product_id', ids)
        .order('id')
        .limit(limit);
      if (fallback.error) throw new Error(fallback.error.message);
      rows = fallback.data ?? [];
    }

    const idSet = new Set(ids);
    const byProduct = new Map<number, Product['variants']>();
    for (const row of rows) {
      const list = byProduct.get(Number(row.product_id)) ?? [];
      list.push({
        id: Number(row.id),
        size: row.size,
        color: row.color,
        stock: Number(row.stock),
        active: row.active,
        available: row.active && Number(row.stock) > 0,
        image: row.image ?? null,
        lowStockThreshold: row.low_stock_threshold ?? null,
      });
      byProduct.set(Number(row.product_id), list);
    }
    this.products.update((items) =>
      items.map((product) => {
        if (!idSet.has(product.id)) return product;
        const variants = byProduct.get(product.id) ?? [];
        return {
          ...product,
          variants,
          stock: variants.reduce((sum, variant) => sum + (variant.active ? (variant.stock ?? 0) : 0), 0),
        };
      }),
    );
  }

  async loadRecentStockAlerts(limit = 20) {
    const { data, error } = await this.supabase
      .from('stock_alerts')
      .select('id,variant_id,label,kind,stock_after,threshold,status,attempts,last_error,created_at,sent_at')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);
    if (error) {
      this.recentStockAlerts.set([]);
      return;
    }
    this.recentStockAlerts.set((data ?? []) as StockAlertItem[]);
  }

  /**
   * Every product (active and hidden) for the admin bundle picker, sorted by name.
   * Separate from the paginated storefront/admin catalog queries on purpose: it never
   * touches the shared products() signal, and it pages internally with .range() so the
   * 1000-row response cap can never truncate the list.
   */
  async loadAllProductsForBundlePicker(): Promise<BundlePickerProduct[]> {
    const all: BundlePickerProduct[] = [];
    for (let from = 0; ; from += BUNDLE_PICKER_PAGE_SIZE) {
      const { data, error } = await this.supabase
        .from('products')
        .select('id,name,price,image')
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + BUNDLE_PICKER_PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { id: number | string; name: string | null; price: number | string; image: string | null }[];
      for (const row of rows) {
        all.push({ id: Number(row.id), name: row.name ?? '', price: Number(row.price), image: row.image ?? null });
      }
      if (rows.length < BUNDLE_PICKER_PAGE_SIZE) break;
    }
    return all;
  }

  async loadAdminCatalogPage(active: 'all' | 'active' | 'inactive' = 'all', append = false) {
    const requestId = ++this.requestId;
    const offset = append ? this.adminCatalogOffset : 0;
    this.loading.set(true);
    this.error.set('');
    if (!append) {
      this.adminCatalogOffset = 0;
      this.hasMoreAdminCatalog.set(false);
    }
    try {
      let query = this.supabase.from('products').select(PUBLIC_PRODUCT_COLS);
      if (active !== 'all') query = query.eq('active', active === 'active');
      const result = await query.order('id', { ascending: false }).range(offset, offset + this.adminPageSize - 1);
      if (result.error) throw new Error(result.error.message);
      if (requestId !== this.requestId) return;
      const rows = (result.data ?? []) as ProductRow[];
      const ids = rows.map((row) => Number(row.id));
      const variants = await this.fetchPublicVariantsByProductIds(ids);
      const products = rows.map((row) => toProduct(row, variants.get(Number(row.id)) ?? []));
      this.products.set(append ? [...this.products(), ...products] : products);
      this.adminCatalogOffset = offset + rows.length;
      this.hasMoreAdminCatalog.set(rows.length === this.adminPageSize);
      await this.loadAdminStock(ids);
    } catch (error) {
      if (requestId === this.requestId) {
        this.error.set(error instanceof Error ? error.message : 'Could not load admin products');
      }
    } finally {
      if (requestId === this.requestId) this.loading.set(false);
    }
  }

  async create(input: ProductWriteInput): Promise<number> {
    const payload = {
      name: input.name.trim(),
      category: input.category.trim().toLowerCase(),
      price: Number(input.price.toFixed(2)),
      old_price: input.old_price != null ? Number(input.old_price.toFixed(2)) : null,
      badge: input.badge ?? (input.old_price && input.old_price > input.price ? 'Offer' : null),
      description: input.description.trim(),
      colors: input.colors?.length ? input.colors : [INTERNAL_NEUTRAL_COLOR],
      sizes: input.sizes,
      image: input.image ?? null,
      images: [input.image, input.hoverImage].filter((url): url is string => !!url),
      active: input.active ?? true,
      sort_priority: parseSortPriority(input.sort_priority ?? 0),
    };
    const { data, error } = await this.supabase.from('products').insert(payload).select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Product creation was not authorized');
    return Number(data[0].id);
  }

  async applyDiscount(productId: number, salePrice: number, originalPrice: number) {
    if (!Number.isFinite(salePrice) || salePrice <= 0) {
      throw new Error('Sale price must be greater than 0');
    }
    if (!Number.isFinite(originalPrice) || originalPrice <= salePrice) {
      throw new Error('Original price must be higher than the discounted price');
    }
    const { data, error } = await this.supabase
      .from('products')
      .update({
        price: Number(salePrice.toFixed(2)),
        old_price: Number(originalPrice.toFixed(2)),
        badge: 'Offer',
      })
      .eq('id', productId)
      .select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Discount update was not authorized or product not found');
  }

  async removeDiscount(productId: number, restoredPrice: number) {
    if (!Number.isFinite(restoredPrice) || restoredPrice <= 0) {
      throw new Error('Restored price must be greater than 0');
    }
    const { data, error } = await this.supabase
      .from('products')
      .update({
        price: Number(restoredPrice.toFixed(2)),
        old_price: null,
        badge: null,
      })
      .eq('id', productId)
      .select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Discount removal was not authorized or product not found');
  }

  private extractStoragePath(url: string | null | undefined): string | null {
    if (!url) return null;
    const marker = '/storage/v1/object/public/product-images/';
    const index = url.indexOf(marker);
    if (index === -1) return null;
    const path = url.slice(index + marker.length).split('?')[0];
    return path || null;
  }

  async deleteStorageImage(url: string | null | undefined) {
    // Cloudinary images are never removed from here (no API secret in the browser).
    if (isCloudinaryUrl(url)) return;
    const path = this.extractStoragePath(url);
    if (!path) return;
    try {
      await (await this.supabase.storage()).from('product-images').remove([path]);
    } catch {
      // Best-effort cleanup so missing storage objects do not block catalog updates.
    }
  }

  async update(id: number, input: Partial<ProductWriteInput>) {
    let oldImage: string | null = null;
    let oldHover: string | null = null;
    let nextImages: string[] | null = null;
    if (input.image || input.hoverImage) {
      const existing = await this.supabase.from('products').select('image,images').eq('id', id).maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      const current: string[] = existing.data?.images ?? [];
      oldImage = current[0] || existing.data?.image || null;
      oldHover = current[1] || null;
      const main = input.image || oldImage;
      const hover = input.hoverImage || oldHover;
      // Index 0 = main, 1 = hover; anything after that is kept as is.
      nextImages = [main, hover, ...current.slice(2)].filter((url): url is string => !!url);
    }
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch['name'] = input.name.trim();
    if (input.category !== undefined) patch['category'] = input.category.trim().toLowerCase();
    if (input.price !== undefined) patch['price'] = Number(input.price.toFixed(2));
    if (input.old_price !== undefined) {
      patch['old_price'] = input.old_price != null ? Number(input.old_price.toFixed(2)) : null;
      if (input.badge === undefined) {
        patch['badge'] =
          input.old_price != null && input.price !== undefined && input.old_price > input.price
            ? 'Offer'
            : null;
      }
    }
    if (input.badge !== undefined) patch['badge'] = input.badge;
    if (input.description !== undefined) patch['description'] = input.description.trim();
    if (input.sizes !== undefined) patch['sizes'] = input.sizes;
    if (input.colors !== undefined) {
      patch['colors'] = input.colors.length ? input.colors : [INTERNAL_NEUTRAL_COLOR];
    }
    if (input.image !== undefined) patch['image'] = input.image;
    if (nextImages) patch['images'] = nextImages;
    if (input.active !== undefined) patch['active'] = input.active;
    if (input.sort_priority !== undefined) patch['sort_priority'] = parseSortPriority(input.sort_priority);

    const { data, error } = await this.supabase.from('products').update(patch).eq('id', id).select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Update failed: not allowed or product not found');
    if (input.image && oldImage && oldImage !== input.image) {
      await this.deleteStorageImage(oldImage);
    }
    if (input.hoverImage && oldHover && oldHover !== input.hoverImage) {
      await this.deleteStorageImage(oldHover);
    }
  }

  /** What deleting a product would remove, and whether orders block it. */
  async getDeletePreview(id: number): Promise<ProductDeletePreview> {
    const { data, error } = await this.supabase.rpc('admin_product_delete_preview', {
      p_product_id: id,
    });
    if (error) {
      throw new Error(
        error.message.includes('PRODUCT_NOT_FOUND')
          ? 'Supplement not found. It may already be deleted.'
          : error.message,
      );
    }
    const row = (data ?? {}) as Partial<ProductDeletePreview>;
    return {
      product_id: Number(row.product_id ?? id),
      name: String(row.name ?? ''),
      variant_count: Number(row.variant_count ?? 0),
      bundle_count: Number(row.bundle_count ?? 0),
      order_count: Number(row.order_count ?? 0),
      can_delete: row.can_delete === true,
    };
  }

  /**
   * Deletes the product through the admin-delete-product Edge Function: it
   * checks orders, deletes the variants and the product in one transaction,
   * then removes their images from storage.
   */
  async remove(id: number): Promise<ProductDeleteResult> {
    const functions = await this.supabase.functions();
    const { data, error } = await functions.invoke('admin-delete-product', {
      body: { product_id: id },
    });
    if (error) {
      let message = 'Could not delete the supplement. Nothing was changed.';
      const response = (error as { context?: unknown }).context;
      if (response instanceof Response) {
        try {
          const body = (await response.json()) as { error?: string };
          if (body?.error) message = body.error;
        } catch {
          // Keep the generic message when the body is not JSON.
        }
      }
      throw new Error(message);
    }
    const result = (data ?? {}) as Partial<ProductDeleteResult>;
    return {
      deleted_variants: Number(result.deleted_variants ?? 0),
      images_removed: Number(result.images_removed ?? 0),
      storage_warning: result.storage_warning ?? null,
    };
  }

  async setActive(id: number, active: boolean) {
    const { data, error } = await this.supabase.from('products').update({ active }).eq('id', id).select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Product status update was not authorized or product was not found');
  }

  async loadProduct(id: number) {
    if (!Number.isSafeInteger(id) || id < 1) return null;
    const { data, error } = await this.supabase
      .from('products')
      .select(PUBLIC_PRODUCT_COLS)
      .eq('id', id)
      .eq('active', true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const variantsMap = await this.fetchPublicVariantsByProductIds([id]);
    return toProduct(data as ProductRow, variantsMap.get(id) ?? []);
  }

  async refreshCartProducts() {
    const current = this.store.cart();
    const productIds = [...new Set(current.map((item) => item.product.id))];
    const latest = await Promise.all(productIds.map(async (id) => [id, await this.loadProduct(id)] as const));
    const byId = new Map(latest);
    this.store.saveCart(
      current.map((item) => ({
        ...item,
        product: byId.get(item.product.id) ?? { ...item.product, active: false },
      })),
    );
  }

  /**
   * Sets a variant's stock with compare-and-set (admin_set_variant_stock): the write only happens if
   * stock still equals `expected`, the value the admin saw when the row was loaded. On a conflict the
   * row is reloaded into the products signal and a StockRpcError('stock_changed') is thrown; it is
   * never retried silently. There is deliberately NO fallback to a direct table write.
   */
  async setVariantStock(id: number, expected: number, stock: number) {
    if (!Number.isInteger(stock) || stock < 0) throw new Error('Stock must be a whole number of 0 or greater.');
    if (!Number.isInteger(expected) || expected < 0) throw new Error('Reload the product before editing stock.');
    const { data, error } = await this.supabase.rpc(SET_STOCK_RPC, {
      p_variant_id: id,
      p_expected_stock: expected,
      p_new_stock: stock,
    });
    if (error) {
      const failure = classifyStockRpcError(error, SET_STOCK_RPC, { variantId: id, knownStock: expected });
      if (failure.kind === 'stock_changed') await this.reloadVariantStock(id);
      throw failure;
    }
    await this.afterVariantStockWrite(id, data);
  }

  /**
   * Relative stock change (received +N / damaged -N) via admin_adjust_variant_stock. Can't clobber
   * concurrent orders; the server refuses results below 0 (OUT_OF_STOCK), checked here first too.
   */
  async adjustVariantStock(id: number, delta: number, knownStock: number) {
    const invalid = validateStockAdjustment(knownStock, delta);
    if (invalid) throw new StockRpcError('below_zero', invalid, knownStock);
    const { data, error } = await this.supabase.rpc(ADJUST_STOCK_RPC, { p_variant_id: id, p_delta: delta });
    if (error) {
      let failure = classifyStockRpcError(error, ADJUST_STOCK_RPC, { variantId: id, delta, knownStock });
      if (failure.kind === 'below_zero') {
        // Someone else changed stock first: reload and report the real figure.
        const current = await this.reloadVariantStock(id);
        if (current !== null) failure = new StockRpcError('below_zero', belowZeroMessage(current, delta), current);
      }
      throw failure;
    }
    await this.afterVariantStockWrite(id, data);
  }

  /** Reloads one variant's product into the products signal; returns the variant's fresh stock. */
  async reloadVariantStock(variantId: number): Promise<number | null> {
    const productId = this.products().find((p) => p.variants?.some((v) => v.id === variantId))?.id;
    await this.loadAdminStock(productId !== undefined ? [productId] : undefined);
    const fresh = this.products()
      .flatMap((p) => p.variants ?? [])
      .find((v) => v.id === variantId);
    return fresh?.stock ?? null;
  }

  private async afterVariantStockWrite(variantId: number, data: unknown) {
    const row = (Array.isArray(data) ? data[0] : data) as { product_id?: number | string } | null;
    const affectedProductId = Number(row?.product_id);
    await Promise.all([
      Number.isSafeInteger(affectedProductId) && affectedProductId > 0
        ? this.loadAdminStock([affectedProductId])
        : this.reloadVariantStock(variantId),
      this.loadRecentStockAlerts(),
    ]);
  }

  async setVariantThreshold(id: number, threshold: number | null) {
    if (threshold !== null && (!Number.isInteger(threshold) || threshold < 0 || threshold > 10000)) {
      throw new Error('Alert threshold override must be blank or a whole number between 0 and 10,000');
    }
    const { data, error } = await this.supabase
      .from('product_variants')
      .update({ low_stock_threshold: threshold, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id,product_id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Threshold update was not authorized or variant was not found');
    const affectedProductId = Number(data[0].product_id);
    await this.loadAdminStock(Number.isSafeInteger(affectedProductId) ? [affectedProductId] : undefined);
  }

  async setVariantActive(id: number, active: boolean) {
    const { data, error } = await this.supabase.from('product_variants').update({ active }).eq('id', id).select('id,product_id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Variant update was not authorized or variant was not found');
    const affectedProductId = Number(data[0].product_id);
    await this.loadAdminStock(Number.isSafeInteger(affectedProductId) ? [affectedProductId] : undefined);
  }

  async setVariantImage(id: number, imageUrl: string | null, previousImage?: string | null) {
    const { data, error } = await this.supabase
      .from('product_variants')
      .update({ image: imageUrl, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id,product_id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Variant image update was not authorized or variant was not found');
    if (previousImage && previousImage !== imageUrl) {
      await this.deleteStorageImage(previousImage);
    }
    const affectedProductId = Number(data[0].product_id);
    await this.loadAdminStock(Number.isSafeInteger(affectedProductId) ? [affectedProductId] : undefined);
  }

  private async matchesImageMagicBytes(file: File, mimeType: string): Promise<boolean> {
    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (mimeType === 'image/jpeg') {
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      return bytes.length >= 8 && sig.every((b, i) => bytes[i] === b);
    }
    if (mimeType === 'image/webp') {
      const text = String.fromCharCode(...bytes.slice(0, 12));
      return text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP';
    }
    if (mimeType === 'image/avif') {
      const text = String.fromCharCode(...bytes.slice(0, 12));
      return text.slice(4, 8) === 'ftyp' && (text.slice(8, 12) === 'avif' || text.slice(8, 12) === 'avis');
    }
    return false;
  }

  async uploadImage(file: File): Promise<string> {
    const allowedTypes: Record<string, string> = {
      'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif',
    };
    if (!allowedTypes[file.type]) throw new Error('Please choose a JPEG, PNG, WebP, or AVIF image.');
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) throw new Error('Image file size must be under 5 MB.');
    if (!(await this.matchesImageMagicBytes(file, file.type))) {
      throw new Error('File content does not match the selected image format');
    }
    // Resize (longest side <= 1600 px) and convert to WebP in the browser; falls back to the
    // original file if the browser cannot decode/encode it (see image-upload-optimizer.ts).
    const prepared = await prepareImageForUpload(file);
    // New uploads go to Cloudinary (unsigned preset); existing Supabase Storage URLs keep working.
    const filename = `${crypto.randomUUID()}.${prepared.extension}`;
    const { secureUrl } = await this.cloudinary.upload(prepared.blob, filename);
    return secureUrl;
  }
}
