import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CloudinaryImagePipe } from '../../cloudinary-image.pipe';
import { StoreService } from '../../store.service';
import { ProductService } from '../../product.service';
import { RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { StoreConfigService } from '../../store-config.service';
import { categoryDisplayLabel, flavorLabel, formatScoopSize } from '../../supplement-catalog';
import { BundleService } from '../../bundle.service';
import { MAX_BUNDLE_QUANTITY, bundleCartSnapshot, setBundleQuantity } from '../../bundle-cart';

@Component({
  imports: [RouterLink, DecimalPipe, CloudinaryImagePipe],
  selector: 'app-cart',
  styleUrl: './cart.css',
  templateUrl: './cart.html',
})
export class Cart implements OnInit {
  readonly store = inject(StoreService);
  readonly productService = inject(ProductService);
  readonly storeConfig = inject(StoreConfigService);
  private readonly bundleService = inject(BundleService);
  readonly maxBundleQuantity = MAX_BUNDLE_QUANTITY;
  readonly categoryDisplayLabel = categoryDisplayLabel;
  readonly formatScoopSize = formatScoopSize;
  readonly flavorLabel = flavorLabel;

  readonly couponInput = signal(this.store.coupon());
  readonly couponMessage = signal('');
  readonly couponIsError = signal(false);
  readonly promoOpen = signal(Boolean(this.store.coupon()));

  readonly loading = this.productService.loading;
  readonly error = this.productService.error;
  readonly hasUnavailableItems = computed(
    () =>
      this.store.cart().some((item) => this.unavailable(item)) ||
      this.store.bundleCart().some((line) => !line.available),
  );

  readonly unavailable = (item: import('../../store.service').CartItem) =>
    !item.product.active || this.store.variantStock(item.product, item.size, item.color) < 1;

  itemImage(item: import('../../store.service').CartItem): string {
    const variants = item.product.variants ?? [];
    // Exact size + flavor first; size-only keeps the previous behavior for unflavored items.
    const variantImg = (
      variants.find((v) => v.size === item.size && v.color === item.color && v.image?.trim()) ??
      variants.find((v) => v.size === item.size)
    )?.image?.trim();
    return variantImg || item.product.image || '/images/product-placeholder.svg';
  }

  async ngOnInit() {
    try {
      await Promise.all([
        this.productService.refreshCartProducts(),
        this.refreshCartBundles(),
        this.storeConfig.load(),
      ]);
      const clamped = this.store.cart().map((item) => {
        const stock = this.store.variantStock(item.product, item.size, item.color);
        return stock > 0 && item.quantity > stock ? { ...item, quantity: stock } : item;
      });
      this.store.saveCart(clamped);
    } catch (error) {
      this.productService.error.set(
        error instanceof Error ? error.message : 'Unable to refresh cart availability. Please try again.',
      );
    }
  }

  /** Re-reads every bundle in the cart: latest price/name/items, and availability. */
  private async refreshCartBundles() {
    const current = this.store.bundleCart();
    if (!current.length) return;
    const latest = await Promise.all(current.map((line) => this.bundleService.loadBundle(line.bundleId)));
    this.store.saveBundleCart(
      current.map((line, index) => {
        const bundle = latest[index];
        return bundle ? bundleCartSnapshot(bundle, line.quantity) : { ...line, available: false };
      }),
    );
  }

  bundleQuantity(bundleId: number, quantity: number) {
    this.store.saveBundleCart(setBundleQuantity(this.store.bundleCart(), bundleId, quantity));
  }

  togglePromo() {
    this.promoOpen.update((open) => !open);
  }

  atMaxStock(item: import('../../store.service').CartItem): boolean {
    const otherProductQuantity = this.store
      .cart()
      .filter(
        (current) =>
          current !== item &&
          current.product.id === item.product.id &&
          current.size === item.size &&
          current.color === item.color,
      )
      .reduce((sum, current) => sum + current.quantity, 0);
    return (
      item.quantity + otherProductQuantity >=
      Math.min(20, this.store.variantStock(item.product, item.size, item.color))
    );
  }

  quantity(
    item: { product: import('../../store.service').Product; quantity: number; size: string; color: string },
    change: number,
  ) {
    const otherProductQuantity = this.store
      .cart()
      .filter(
        (current) =>
          current !== item &&
          current.product.id === item.product.id &&
          current.size === item.size &&
          current.color === item.color,
      )
      .reduce((sum, current) => sum + current.quantity, 0);
    const variantStock = this.store.variantStock(item.product, item.size, item.color);
    if (change > 0 && item.quantity + otherProductQuantity >= variantStock) return;
    const maxQuantity = Math.max(1, Math.min(20, variantStock - otherProductQuantity));
    this.store.saveCart(
      this.store
        .cart()
        .map((current) =>
          current === item
            ? {
                ...current,
                quantity: Math.min(maxQuantity, Math.max(1, current.quantity + change)),
              }
            : current,
        ),
    );
  }

  remove(item: import('../../store.service').CartItem) {
    this.store.saveCart(this.store.cart().filter((current) => current !== item));
  }

  applyCoupon() {
    const code = this.couponInput().trim().toUpperCase();
    if (!code) {
      this.couponIsError.set(true);
      this.couponMessage.set('Please enter a promo code.');
      return;
    }
    this.store.coupon.set(code);
    this.couponInput.set(code);
    this.couponIsError.set(false);
    this.couponMessage.set(`Promo code "${code}" saved — validated securely at checkout.`);
  }

  clearCoupon() {
    this.store.coupon.set('');
    this.couponInput.set('');
    this.couponIsError.set(false);
    this.couponMessage.set('');
  }
}
