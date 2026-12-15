import type { Product } from './store.service';
export function mapProductRow(row: { id: number; name: string | null; category: string | null; price: number | string;
  old_price: number | string | null; rating: number | string | null; reviews: number | null; image: string | null;
  images?: string[] | null;
  badge: string | null; description: string | null; colors: string[] | null; sizes: string[] | null;
  active: boolean; created_at: string | null; sort_priority?: number | null }, variants: Product['variants']): Product;
