import { Component, computed, inject, OnInit } from '@angular/core';
import { Product, StoreService } from '../../store.service';
import { RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { ProductService } from '../../product.service';
import { StoreConfigService } from '../../store-config.service';
import { categoryDisplayLabel, INTERNAL_NEUTRAL_COLOR } from '../../supplement-catalog';

@Component({
  imports: [RouterLink, DecimalPipe],
  selector: 'app-wishlist',
  styleUrl: './wishlist.css',
  templateUrl: './wishlist.html',
})
export class Wishlist implements OnInit {
  readonly productService = inject(ProductService);
  readonly store = inject(StoreService);
  readonly storeConfig = inject(StoreConfigService);
  readonly categoryDisplayLabel = categoryDisplayLabel;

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
    const firstAvail = (product.variants ?? []).find((v) => v.active && v.available);
    const size = firstAvail?.size ?? product.sizes[0] ?? '';
    const color = firstAvail?.color ?? product.colors[0] ?? INTERNAL_NEUTRAL_COLOR;
    this.store.addToCart(product, size, color);
  }
}
