import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';

/** One row of a nutrition panel. `sub` rows are indented under the row above. */
export interface NutritionRow {
  ar: string;
  en: string;
  amount?: string;
  sub?: boolean;
}

/** The panel stored per product in public.product_nutrition.data. */
export interface NutritionPanel {
  servingSize?: string | null;
  servingSizeAr?: string | null;
  servingsPerContainer?: string | null;
  servingsPerContainerAr?: string | null;
  sizes?: string | null;
  status?: 'full' | 'partial' | null;
  source?: string | null;
  sourceAr?: string | null;
  rows: NutritionRow[];
  note?: string | null;
  noteEn?: string | null;
}

/**
 * Reads the nutrition panel for a product.
 *
 * The table is optional: if it has not been created yet, or the product has no
 * row, the call returns null and the product page renders no panel at all.
 */
@Injectable({ providedIn: 'root' })
export class NutritionService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly cache = new Map<number, NutritionPanel | null>();

  async load(productId: number): Promise<NutritionPanel | null> {
    if (!Number.isFinite(productId)) return null;
    const cached = this.cache.get(productId);
    if (cached !== undefined) return cached;

    const { data, error } = await this.supabase
      .from('product_nutrition')
      .select('data')
      .eq('product_id', productId)
      .maybeSingle();

    if (error || !data) {
      this.cache.set(productId, null);
      return null;
    }

    const panel = ((data as { data: NutritionPanel | null }).data ?? null) as NutritionPanel | null;
    const usable = panel && Array.isArray(panel.rows) && panel.rows.length ? panel : null;
    this.cache.set(productId, usable);
    return usable;
  }
}
