import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';

export interface DbProductReview {
  id: number;
  productId: number;
  displayName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export function reviewErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  const code = error?.code ?? '';
  const msg = (error?.message ?? '').toLowerCase();
  if (code === '23505' || msg.includes('duplicate key')) {
    return 'You have already submitted a review for this product.';
  }
  if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'Only customers with a delivered purchase of this product can leave a review.';
  }
  if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
    return 'Product reviews are not enabled on this store database yet.';
  }
  return error?.message || 'Could not process review request.';
}

@Injectable({ providedIn: 'root' })
export class ReviewService {
  private readonly supabase = inject(SupabaseService).client;

  readonly reviews = signal<DbProductReview[]>([]);
  readonly loading = signal(false);
  readonly submitting = signal(false);
  readonly error = signal('');
  readonly unavailable = signal(false);

  async loadForProduct(productId: number): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    this.unavailable.set(false);
    try {
      const { data, error } = await this.supabase
        .from('product_reviews')
        .select('id,product_id,display_name,rating,comment,created_at')
        .eq('product_id', productId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) {
        const msg = reviewErrorMessage(error);
        if (error.code === '42P01' || error.code === 'PGRST205' || msg.includes('not enabled')) {
          this.unavailable.set(true);
          this.reviews.set([]);
          return;
        }
        throw new Error(msg);
      }
      this.reviews.set(
        (data ?? []).map((row) => ({
          id: Number(row.id),
          productId: Number(row.product_id),
          displayName: String(row.display_name || 'Customer'),
          rating: Number(row.rating),
          comment: String(row.comment ?? ''),
          createdAt: row.created_at ? new Date(row.created_at).toLocaleDateString('en-US') : '',
        })),
      );
    } catch (error) {
      this.reviews.set([]);
      this.error.set(error instanceof Error ? error.message : 'Could not load reviews.');
    } finally {
      this.loading.set(false);
    }
  }

  async submitReview(productId: number, rating: number, comment: string): Promise<string | null> {
    const cleanComment = comment.trim();
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return 'Choose a rating between 1 and 5 stars.';
    }
    if (cleanComment.length < 3 || cleanComment.length > 1000) {
      return 'Review comment must be between 3 and 1000 characters.';
    }
    this.submitting.set(true);
    this.error.set('');
    try {
      const { error } = await this.supabase
        .from('product_reviews')
        .insert({ product_id: productId, rating, comment: cleanComment });
      if (error) return reviewErrorMessage(error);
      await this.loadForProduct(productId);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not submit review.';
    } finally {
      this.submitting.set(false);
    }
  }
}
