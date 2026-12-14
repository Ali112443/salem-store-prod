import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { ProductService } from './product.service';

export interface BundleItemView {
  id: number;
  bundleId: number;
  productId: number;
  variantId: number | null;
  quantity: number;
  sortOrder: number;
  productName: string;
  productPrice: number;
  productImage: string;
  variantSize: string | null;
}

export interface SupplementBundle {
  id: number;
  name: string;
  description: string;
  image: string;
  rawImage: string | null;
  price: number;
  active: boolean;
  sortOrder: number;
  createdAt: string | null;
  items: BundleItemView[];
  regularValue: number;
}

export interface BundleItemDraft {
  productId: number;
  variantId: number | null;
  quantity: number;
  sortOrder?: number;
}

export interface BundleSaveInput {
  id?: number | null;
  name: string;
  description: string;
  image: string | null;
  price: number;
  active: boolean;
  sortOrder: number;
  items: BundleItemDraft[];
}

interface BundleRow {
  id: number | string;
  name: string;
  description: string | null;
  image: string | null;
  price: number | string;
  active: boolean;
  sort_order: number;
  created_at: string | null;
  /** Embedded via the bundle_items.bundle_id FK (same RLS as querying the table directly). */
  spider_store_bundle_items?: BundleItemRow[] | null;
}

interface BundleItemRow {
  id: number | string;
  bundle_id: number | string;
  product_id: number | string;
  variant_id: number | string | null;
  quantity: number;
  sort_order: number;
}

interface LinkedProductRow {
  id: number | string;
  name: string;
  price: number | string;
  image: string | null;
}

const PUBLIC_BUNDLE_COLS = 'id,name,description,image,price,active,sort_order,created_at';
const PUBLIC_BUNDLE_ITEM_COLS = 'id,bundle_id,product_id,variant_id,quantity,sort_order';
/**
 * Bundles + their items in ONE request (PostgREST resource embedding over the FK
 * spider_store_bundle_items.bundle_id -> spider_store_bundles.id). Previously the items were a
 * second, sequential request (bundles -> items -> products/variants = 3 round trips; now 2).
 */
const BUNDLE_ITEMS_TABLE = 'spider_store_bundle_items';
const BUNDLE_WITH_ITEMS_COLS = `${PUBLIC_BUNDLE_COLS},${BUNDLE_ITEMS_TABLE}(${PUBLIC_BUNDLE_ITEM_COLS})`;

@Injectable({ providedIn: 'root' })
export class BundleService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly productService = inject(ProductService);

  readonly activeBundles = signal<SupplementBundle[]>([]);
  readonly adminBundles = signal<SupplementBundle[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');

  /**
   * Storefront query: strictly selects anon-granted columns from spider_store_bundles,
   * spider_store_bundle_items, products, and product_variant_availability.
   */
  async loadActiveBundles() {
    this.loading.set(true);
    try {
      const { data: bundleRows, error: bundleErr } = await this.supabase
        .from('spider_store_bundles')
        .select(BUNDLE_WITH_ITEMS_COLS)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: false })
        .order('sort_order', { ascending: true, referencedTable: BUNDLE_ITEMS_TABLE })
        .order('id', { ascending: true, referencedTable: BUNDLE_ITEMS_TABLE })
        .limit(24);

      if (bundleErr) {
        this.activeBundles.set([]);
        return;
      }
      const hydrated = await this.hydrateBundles((bundleRows ?? []) as BundleRow[]);
      this.activeBundles.set(hydrated);
    } catch {
      this.activeBundles.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  /** Admin query: loads all bundles (active and inactive) ordered by sort_order. */
  async loadAdminBundles() {
    this.loading.set(true);
    this.error.set('');
    try {
      const { data: bundleRows, error: bundleErr } = await this.supabase
        .from('spider_store_bundles')
        .select(BUNDLE_WITH_ITEMS_COLS)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: false })
        .order('sort_order', { ascending: true, referencedTable: BUNDLE_ITEMS_TABLE })
        .order('id', { ascending: true, referencedTable: BUNDLE_ITEMS_TABLE })
        .limit(100);

      if (bundleErr) throw new Error(bundleErr.message);
      const hydrated = await this.hydrateBundles((bundleRows ?? []) as BundleRow[]);
      this.adminBundles.set(hydrated);
    } catch (err) {
      this.adminBundles.set([]);
      this.error.set(err instanceof Error ? err.message : 'Could not load bundles');
    } finally {
      this.loading.set(false);
    }
  }

  private async hydrateBundles(rows: BundleRow[]): Promise<SupplementBundle[]> {
    if (!rows.length) return [];
    // Items arrive embedded and already ordered by sort_order, id within each bundle.
    const items = rows.flatMap((row) => row.spider_store_bundle_items ?? []);
    const productIds = [...new Set(items.map((i) => Number(i.product_id)).filter((id) => id > 0))];

    const productsMap = new Map<number, LinkedProductRow>();
    const variantSizesMap = new Map<number, { size: string; image: string | null }>();

    if (productIds.length) {
      const [{ data: prodRows }, publicVariants] = await Promise.all([
        this.supabase.from('products').select('id,name,price,image').in('id', productIds),
        this.productService.fetchPublicVariantsByProductIds(productIds),
      ]);

      for (const p of (prodRows ?? []) as LinkedProductRow[]) {
        productsMap.set(Number(p.id), p);
      }
      for (const variants of publicVariants.values()) {
        for (const v of variants) {
          variantSizesMap.set(v.id, { size: v.size, image: v.image ?? null });
        }
      }
    }

    const itemsByBundle = new Map<number, BundleItemView[]>();
    for (const item of items) {
      const bid = Number(item.bundle_id);
      const pid = Number(item.product_id);
      const vid = item.variant_id !== null ? Number(item.variant_id) : null;
      const prod = productsMap.get(pid);
      const vMeta = vid !== null ? variantSizesMap.get(vid) : undefined;
      const list = itemsByBundle.get(bid) ?? [];
      list.push({
        id: Number(item.id),
        bundleId: bid,
        productId: pid,
        variantId: vid,
        quantity: Number(item.quantity ?? 1),
        sortOrder: Number(item.sort_order ?? 0),
        productName: prod?.name ?? `Product #${pid}`,
        productPrice: Number(prod?.price ?? 0),
        productImage: vMeta?.image || prod?.image || '/images/product-placeholder.svg',
        variantSize: vMeta?.size ?? null,
      });
      itemsByBundle.set(bid, list);
    }

    return rows.map((row) => {
      const bid = Number(row.id);
      const bundleItems = itemsByBundle.get(bid) ?? [];
      const regularValue = bundleItems.reduce(
        (sum, it) => sum + it.productPrice * Math.max(1, it.quantity),
        0,
      );
      const fallbackImage = bundleItems[0]?.productImage || '/images/product-placeholder.svg';
      return {
        id: bid,
        name: row.name ?? '',
        description: row.description ?? '',
        image: row.image || fallbackImage,
        rawImage: row.image ?? null,
        price: Number(row.price),
        active: row.active === true,
        sortOrder: Number(row.sort_order ?? 0),
        createdAt: row.created_at ?? null,
        items: bundleItems,
        regularValue,
      };
    });
  }

  async saveBundle(input: BundleSaveInput): Promise<number> {
    if (!input.name.trim()) throw new Error('Bundle name is required');
    if (!Number.isFinite(input.price) || input.price <= 0) {
      throw new Error('Bundle price must be greater than 0');
    }
    if (!input.items.length) {
      throw new Error('Select at least one product to include in the bundle');
    }

    const payload = {
      name: input.name.trim(),
      description: input.description.trim(),
      image: input.image,
      price: Number(input.price.toFixed(2)),
      active: input.active,
      sort_order: Math.round(input.sortOrder || 0),
    };

    let bundleId: number;
    let oldImage: string | null = null;

    if (input.id) {
      const existing = this.adminBundles().find((b) => b.id === input.id);
      oldImage = existing?.rawImage ?? null;
      const { data, error } = await this.supabase
        .from('spider_store_bundles')
        .update(payload)
        .eq('id', input.id)
        .select('id');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('Bundle update was not authorized or bundle not found');
      bundleId = Number(data[0].id);

      const { error: delErr } = await this.supabase
        .from('spider_store_bundle_items')
        .delete()
        .eq('bundle_id', bundleId);
      if (delErr) throw new Error(delErr.message);
    } else {
      const { data, error } = await this.supabase
        .from('spider_store_bundles')
        .insert(payload)
        .select('id');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('Bundle creation was not authorized');
      bundleId = Number(data[0].id);
    }

    const itemRows = input.items.map((item, index) => ({
      bundle_id: bundleId,
      product_id: item.productId,
      variant_id: item.variantId,
      quantity: Math.max(1, Math.min(20, Math.round(item.quantity || 1))),
      sort_order: item.sortOrder ?? index + 1,
    }));

    const { error: itemsErr } = await this.supabase
      .from('spider_store_bundle_items')
      .insert(itemRows);
    if (itemsErr) throw new Error(itemsErr.message);

    if (oldImage && input.image && oldImage !== input.image) {
      await this.productService.deleteStorageImage(oldImage);
    }

    await Promise.all([this.loadAdminBundles(), this.loadActiveBundles()]);
    return bundleId;
  }

  async setBundleActive(id: number, active: boolean) {
    const { data, error } = await this.supabase
      .from('spider_store_bundles')
      .update({ active })
      .eq('id', id)
      .select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Bundle status update was not authorized');
    await Promise.all([this.loadAdminBundles(), this.loadActiveBundles()]);
  }

  async moveBundle(id: number, direction: -1 | 1) {
    const list = [...this.adminBundles()];
    const index = list.findIndex((b) => b.id === id);
    const swapIndex = index + direction;
    if (index < 0 || swapIndex < 0 || swapIndex >= list.length) return;

    const reordered = [...list];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(swapIndex, 0, moved);

    await Promise.all(
      reordered.map((b, idx) =>
        this.supabase
          .from('spider_store_bundles')
          .update({ sort_order: idx + 1 })
          .eq('id', b.id),
      ),
    );
    await Promise.all([this.loadAdminBundles(), this.loadActiveBundles()]);
  }

  async deleteBundle(id: number) {
    const existing = this.adminBundles().find((b) => b.id === id);
    const oldImage = existing?.rawImage ?? null;
    const { data, error } = await this.supabase
      .from('spider_store_bundles')
      .delete()
      .eq('id', id)
      .select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Bundle deletion was not authorized or bundle not found');
    if (oldImage) {
      await this.productService.deleteStorageImage(oldImage);
    }
    await Promise.all([this.loadAdminBundles(), this.loadActiveBundles()]);
  }
}
