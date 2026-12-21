import { DecimalPipe } from '@angular/common';
import { CloudinaryImagePipe } from '../../cloudinary-image.pipe';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { BundleService, SupplementBundle } from '../../bundle.service';
import { MAX_BUNDLE_QUANTITY } from '../../bundle-cart';
import { StoreConfigService } from '../../store-config.service';
import { StoreService } from '../../store.service';
import { formatScoopSize } from '../../supplement-catalog';

const FALLBACK_IMAGE = '/images/product-placeholder.svg';

/**
 * /bundles/:id — bundle details page. Reuses the product details page styles so bundles look and
 * buy like normal products: image, price with old price and Save badge, description / free gift,
 * included supplements, quantity and Add to cart.
 */
@Component({
  imports: [DecimalPipe, RouterLink, CloudinaryImagePipe],
  selector: 'app-bundle-detail',
  templateUrl: './bundle-detail.html',
  styleUrls: ['../product-detail/product-detail.css', './bundle-detail.css'],
})
export class BundleDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly bundleService = inject(BundleService);
  readonly store = inject(StoreService);
  readonly storeConfig = inject(StoreConfigService);
  readonly formatScoopSize = formatScoopSize;
  readonly fallbackImage = FALLBACK_IMAGE;

  readonly bundleId = toSignal(
    this.route.paramMap.pipe(map((params) => Number(params.get('id')))),
    { initialValue: Number(this.route.snapshot.paramMap.get('id')) },
  );

  readonly bundle = signal<SupplementBundle | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly notFound = signal(false);
  readonly quantity = signal(1);
  readonly added = signal(false);
  readonly imageLoaded = signal(false);
  readonly zoomOpen = signal(false);

  readonly inCartCount = computed(() => {
    const id = this.bundleId();
    return this.store.bundleCart().find((line) => line.bundleId === id)?.quantity ?? 0;
  });

  /** Same cap as products: 20 per line, minus what is already in the cart. */
  readonly maxAddable = computed(() => Math.max(0, MAX_BUNDLE_QUANTITY - this.inCartCount()));
  readonly atCartLimit = computed(() => !!this.bundle()?.available && this.maxAddable() < 1);

  readonly saveAmount = computed(() => {
    const b = this.bundle();
    return b && b.compareAtPrice > b.price ? b.compareAtPrice - b.price : 0;
  });

  readonly savePercent = computed(() => {
    const b = this.bundle();
    return b && b.compareAtPrice > b.price ? Math.round(((b.compareAtPrice - b.price) / b.compareAtPrice) * 100) : 0;
  });

  constructor() {
    void this.storeConfig.load();
    effect(() => {
      const id = this.bundleId();
      void this.load(id);
    });
  }

  private async load(id: number) {
    this.loading.set(true);
    this.error.set('');
    this.notFound.set(false);
    this.quantity.set(1);
    this.added.set(false);
    this.imageLoaded.set(false);
    try {
      const bundle = await this.bundleService.loadBundle(id);
      if (id !== this.bundleId()) return;
      this.bundle.set(bundle);
      this.notFound.set(!bundle);
    } catch (error) {
      if (id !== this.bundleId()) return;
      this.bundle.set(null);
      this.error.set(error instanceof Error ? error.message : 'Could not load this bundle.');
    } finally {
      if (id === this.bundleId()) this.loading.set(false);
    }
  }

  stepQuantity(delta: number) {
    const limit = Math.max(1, this.maxAddable());
    this.quantity.update((q) => Math.min(limit, Math.max(1, q + delta)));
  }

  addToCart() {
    const bundle = this.bundle();
    if (!bundle?.available) return;
    const toAdd = Math.min(this.quantity(), this.maxAddable());
    if (toAdd < 1) return;
    if (this.store.addBundleToCart(bundle, toAdd) > 0) {
      this.quantity.set(1);
      this.added.set(true);
    }
  }
}
