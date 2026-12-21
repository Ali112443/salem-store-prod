import { Component, computed, inject, OnInit } from '@angular/core';
import { CloudinaryImagePipe } from '../../cloudinary-image.pipe';
import { Product, StoreService } from '../../store.service';
import { Router, RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { ProductService } from '../../product.service';
import { StoreConfigService } from '../../store-config.service';
import { categoryDisplayLabel, INTERNAL_NEUTRAL_COLOR, productFlavors } from '../../supplement-catalog';

@Component({
  imports: [RouterLink, DecimalPipe, CloudinaryImagePipe],
  selector: 'app-wishlist',
  styleUrl: './wishlist.css',
  templateUrl: './wishlist.html',
})
export class Wishlist implements OnInit {
  readonly productService = inject(ProductService);
  readonly store = inject(StoreService);
  readonly storeConfig = inject(StoreConfigService);
  private readonly router = inject(Router);
  readonly categoryDisplayLabel = categoryDisplayLabel;

  /** Products with several flavors open the product page so the customer can pick one. */
  needsFlavorChoice(product: Product): boolean {
    return productFlavors(product.colors, product.variants).length > 1;
  }

  ngOnInit() {
    if (!this.productService.products().length) {
      void this.productService.loadCatalogPage({
        query: '',
        category: 'All',
        sort: 'newest',
        maxPrice: 99999,
        page: 1,
      });
    }
  }

  readonly saved = computed(() =>
    this.productService
      .products()
      .filter((product) => this.store.wishlist().includes(product.id)),
  );

  quickAdd(product: Product) {
    if (this.needsFlavorChoice(product)) {
      void this.router.navigate(['/product', product.id]);
      return;
    }
    const firstAvail = (product.variants ?? []).find((v) => v.active && v.available);
    const size = firstAvail?.size ?? product.sizes[0] ?? '';
    const color = firstAvail?.color ?? product.colors[0] ?? INTERNAL_NEUTRAL_COLOR;
    this.store.addToCart(product, size, color);
  }
}
