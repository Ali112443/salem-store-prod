import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ProductVariant, StoreService } from '../../store.service';
import { ProductService } from '../../product.service';
import { StoreConfigService } from '../../store-config.service';
import { AuthService } from '../../auth.service';
import { ReviewService } from '../../review.service';
import {
  categoryDisplayLabel,
  formatScoopSize,
  INTERNAL_NEUTRAL_COLOR,
} from '../../supplement-catalog';
import { labelImageFor } from '../../product-label-image';
import { buildFactsRows } from '../../supplement-facts';
import { NutritionPanel, NutritionService } from '../../nutrition.service';

const FALLBACK_IMAGE = '/images/product-placeholder.svg';

@Component({
  imports: [DecimalPipe, RouterLink, ReactiveFormsModule],
  selector: 'app-product-detail',
  templateUrl: './product-detail.html',
  styleUrls: ['./product-detail.css', './product-detail-facts.css'],
})
export class ProductDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder);
  readonly productService = inject(ProductService);
  readonly store = inject(StoreService);
  readonly storeConfig = inject(StoreConfigService);
  readonly auth = inject(AuthService);
  readonly reviewService = inject(ReviewService);

  readonly categoryDisplayLabel = categoryDisplayLabel;
  readonly formatScoopSize = formatScoopSize;

  readonly productId = toSignal(
    this.route.paramMap.pipe(map((params) => Number(params.get('id')))),
    { initialValue: Number(this.route.snapshot.paramMap.get('id')) },
  );
  readonly product = computed(() =>
    this.productService.products().find((item) => item.id === this.productId()),
  );

  readonly selectedSize = signal('');
  readonly quantity = signal(1);
  readonly imageLoaded = signal(false);
  readonly added = signal(false);
  readonly showingLabel = signal(false);
  readonly zoomOpen = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly reviewMessage = signal('');
  readonly reviewError = signal('');

  readonly reviewForm = this.fb.nonNullable.group({
    rating: [5, [Validators.required, Validators.min(1), Validators.max(5)]],
    comment: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(1000)]],
  });

  readonly packageSizes = computed<string[]>(() => {
    const item = this.product();
    if (!item) return [];
    const seen = new Set<string>();
    for (const s of item.sizes) {
      const trimmed = s.trim();
      if (trimmed) seen.add(trimmed);
    }
    for (const v of item.variants ?? []) {
      const trimmed = v.size.trim();
      if (trimmed) seen.add(trimmed);
    }
    return [...seen];
  });

  readonly activeSize = computed(() => {
    const sizes = this.packageSizes();
    const chosen = this.selectedSize();
    if (chosen && sizes.includes(chosen)) return chosen;
    return sizes[0] || '';
  });

  readonly activeVariant = computed<ProductVariant | null>(() => {
    const item = this.product();
    if (!item) return null;
    const size = this.activeSize();
    const variants = item.variants ?? [];
    return (
      variants.find((v) => v.size === size && v.active && v.available) ??
      variants.find((v) => v.size === size && v.active) ??
      variants.find((v) => v.size === size) ??
      null
    );
  });

  /** Internal color required by create_order RPC contract — hidden from storefront UI. */
  readonly activeColor = computed(() => {
    const variant = this.activeVariant();
    if (variant?.color) return variant.color;
    const item = this.product();
    return item?.colors[0] || INTERNAL_NEUTRAL_COLOR;
  });

  readonly displayedImage = computed(() => {
    const item = this.product();
    if (!item) return FALLBACK_IMAGE;
    const variantImg = (this.activeVariant()?.image ?? '').trim();
    if (variantImg) return variantImg;
    const productImg = (item.image ?? '').trim();
    return productImg || FALLBACK_IMAGE;
  });

  /** Second gallery image (the nutrition label), or '' when the product has none. */
  labelSrc(name: string | null | undefined): string {
    return labelImageFor(name);
  }

  readonly gallerySrc = computed(() => {
    const item = this.product();
    const label = this.labelSrc(item?.name);
    return this.showingLabel() && label ? label : this.displayedImage();
  });

  readonly factsRows = computed(() => {
    const item = this.product();
    return buildFactsRows({
      categoryLabel: item ? categoryDisplayLabel(item.category) : '',
      sizeLabel: formatScoopSize(this.activeSize()),
    });
  });

  private readonly nutritionService = inject(NutritionService);

  /** Nutrition panel from the database; null when the product has none. */
  readonly nutrition = signal<NutritionPanel | null>(null);

  private readonly nutritionLoader = effect(() => {
    const id = this.productId();
    void this.nutritionService.load(id).then((panel) => this.nutrition.set(panel));
  });

  readonly isSelectedSizeAvailable = computed(() => {
    const item = this.product();
    if (!item) return false;
    return this.store.variantStock(item, this.activeSize(), this.activeColor()) > 0;
  });

  readonly inCartCount = computed(() => {
    const item = this.product();
    if (!item) return 0;
    const size = this.activeSize();
    const color = this.activeColor();
    return this.store
      .cart()
      .filter((c) => c.product.id === item.id && c.size === size && c.color === color)
      .reduce((sum, c) => sum + c.quantity, 0);
  });

  readonly maxAddable = computed(() => {
    const item = this.product();
    if (!item) return 0;
    const limit = this.store.variantStock(item, this.activeSize(), this.activeColor());
    return Math.max(0, Math.min(20, limit) - this.inCartCount());
  });

  private loadSequence = 0;
  private lastRenderedImage = '';

  constructor() {
    effect(() => {
      void this.loadDetails(this.productId());
    });

    effect(() => {
      const nextImage = this.displayedImage();
      if (nextImage !== this.lastRenderedImage) {
        this.lastRenderedImage = nextImage;
        this.imageLoaded.set(false);
      }
    });
  }

  private async loadDetails(id: number) {
    const sequence = ++this.loadSequence;
    this.error.set('');
    this.added.set(false);
    this.quantity.set(1);
    this.imageLoaded.set(false);
    this.reviewMessage.set('');
    this.reviewError.set('');
    if (!Number.isSafeInteger(id) || id < 1) return;
    this.loading.set(true);
    try {
      const [product] = await Promise.all([
        this.productService.loadProduct(id),
        this.reviewService.loadForProduct(id),
      ]);
      if (sequence !== this.loadSequence) return;
      if (product) {
        const firstAvail = (product.variants ?? []).find((v) => v.active && v.available);
        this.selectedSize.set(firstAvail?.size ?? product.sizes[0] ?? '');
        this.productService.products.update((items) => [
          ...items.filter((item) => item.id !== product.id),
          product,
        ]);
      }
    } catch (error) {
      if (sequence === this.loadSequence) {
        this.error.set(error instanceof Error ? error.message : 'Could not load supplement details.');
      }
    } finally {
      if (sequence === this.loadSequence) this.loading.set(false);
    }
  }

  selectSize(size: string) {
    this.selectedSize.set(size);
    this.added.set(false);
    this.quantity.set(1);
  }

  stepQuantity(delta: number) {
    const limit = Math.max(1, this.maxAddable());
    this.quantity.update((q) => Math.min(limit, Math.max(1, q + delta)));
  }

  hasAvailableSize(size: string): boolean {
    const item = this.product();
    if (!item) return false;
    const variants = item.variants ?? [];
    if (!variants.length) return item.stock > 0;
    return variants.some((v) => v.size === size && v.active && v.available);
  }

  atCartLimit(): boolean {
    return this.isSelectedSizeAvailable() && this.maxAddable() < 1;
  }

  addToCart() {
    const item = this.product();
    if (!item || !this.isSelectedSizeAvailable()) return;
    const size = this.activeSize();
    const color = this.activeColor();
    const toAdd = Math.min(this.quantity(), this.maxAddable());
    if (toAdd < 1) return;

    // Pass a snapshot using the currently displayed variant image so cart shows the exact scoop tub image
    const productForCart = {
      ...item,
      image: this.displayedImage(),
    };
    for (let i = 0; i < toAdd; i += 1) {
      this.store.addToCart(productForCart, size, color);
    }
    this.quantity.set(1);
    this.added.set(true);
  }

  discountPercent(price: number, oldPrice?: number | null): number {
    if (!oldPrice || oldPrice <= price) return 0;
    return Math.round(((oldPrice - price) / oldPrice) * 100);
  }

  async submitReview() {
    const item = this.product();
    if (!item || this.reviewService.submitting()) return;
    if (this.reviewForm.invalid) {
      this.reviewForm.markAllAsTouched();
      this.reviewError.set('Select a rating (1–5) and enter at least 3 characters.');
      return;
    }
    this.reviewError.set('');
    this.reviewMessage.set('');
    const { rating, comment } = this.reviewForm.getRawValue();
    const error = await this.reviewService.submitReview(item.id, Number(rating), comment);
    if (error) {
      this.reviewError.set(error);
      return;
    }
    this.reviewForm.reset({ rating: 5, comment: '' });
    this.reviewMessage.set('Thank you! Your review has been published.');
    const refreshed = await this.productService.loadProduct(item.id);
    if (refreshed) {
      this.productService.products.update((items) => [
        ...items.filter((p) => p.id !== refreshed.id),
        refreshed,
      ]);
    }
  }
}

