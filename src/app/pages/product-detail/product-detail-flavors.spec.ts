import '@angular/compiler';
import { Injector, runInInjectionContext, signal, ɵChangeDetectionScheduler as ChangeDetectionScheduler, ɵEffectScheduler as EffectScheduler } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { AuthService } from '../../auth.service';
import { variantQuantityLimit } from '../../order-rules.mjs';
import { mapProductRow } from '../../product-mapper.mjs';
import { ProductService } from '../../product.service';
import { ReviewService } from '../../review.service';
import { StoreConfigService } from '../../store-config.service';
import { Product, ProductVariant, StoreService } from '../../store.service';
import { ProductDetail } from './product-detail';

/**
 * Flavor behavior of the product page, using the shape of real imported products:
 *  - #119 two flavors, each with its own image
 *  - #166 five flavors, size 'Standard'
 *  - #127 two flavors without their own image (they use the product image)
 *  - #153 ten flavors, no image at all (placeholder)
 * Each case is checked with stock 0 (as imported) and with stock 5 (placeholder stock).
 */
const BUCKET = 'https://example.supabase.co/storage/v1/object/public/product-images/';
const PLACEHOLDER = '/images/product-placeholder.svg';

type Fixture = { id: number; name: string; size: string; productImage: string | null; flavors: [string, string | null][] };

const FIXTURES: Record<number, Fixture> = {
  119: {
    id: 119, name: 'EVOLVE, Crea-GOAT, Creatine Gummies, 540g, 30 Servings', size: '30 servings',
    productImage: `${BUCKET}c05_cola_front.webp`,
    flavors: [['Cola', `${BUCKET}c05_cola_front.webp`], ['Green Apple', `${BUCKET}c05_green-apple_front.webp`]],
  },
  166: {
    id: 166, name: 'MuscleTech NitroTech Whey', size: 'Standard',
    productImage: `${BUCKET}p10_vanilla-cream_front.webp`,
    flavors: [
      ['Vanilla Cream', `${BUCKET}p10_vanilla-cream_front.webp`], ['Strawberry', `${BUCKET}p10_strawberry_front.webp`],
      ['Milk Chocolate', `${BUCKET}p10_milk-chocolate_front.webp`], ['Cookies Cream', `${BUCKET}p10_cookies-cream_front.webp`],
      ['Cappuccino', `${BUCKET}p10_cappuccino_front.webp`],
    ],
  },
  127: {
    id: 127, name: 'Dragon Pharma Hyper Volve 210 g / 30 servings', size: '30 servings',
    productImage: `${BUCKET}f02_0.webp`,
    flavors: [['Strawberry', null], ['Watermelon', null]],
  },
  153: {
    id: 153, name: 'Muscle Dose Citrulline Malate 2:1 175 g / 50 servings', size: '50 servings',
    productImage: null,
    flavors: ['Blue Raspberry', 'Cola', 'Cotton Candy', 'Fruit Punch', 'Green Apple', 'Mango', 'Orange', 'Pina Colada', 'Pineapple', 'Strawberry']
      .map((f) => [f, null] as [string, null]),
  },
};

function buildProduct(f: Fixture, stock: number, stockOverrides: Record<string, number> = {}): Product {
  const variants: ProductVariant[] = f.flavors.map(([color, image], i) => {
    const s = stockOverrides[color] ?? stock;
    return { id: f.id * 100 + i, size: f.size, color, stock: s, active: true, available: s > 0, image: image ?? null } as ProductVariant;
  });
  return mapProductRow(
    {
      id: f.id, name: f.name, category: 'protein', price: 1000, old_price: null, rating: 0, reviews: 0,
      image: f.productImage, badge: null, description: '', colors: f.flavors.map(([c]) => c), sizes: [f.size],
      active: true, created_at: null,
    },
    variants,
  );
}

async function openPage(product: Product) {
  const products = signal<Product[]>([]);
  const injector = Injector.create({
    providers: [
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: String(product.id) })), snapshot: { paramMap: convertToParamMap({ id: String(product.id) }) } } },
      // No application here: effects are registered but never flushed (loadDetails is called directly below).
      { provide: ChangeDetectionScheduler, useValue: { notify: () => {}, runningTick: false } },
      { provide: EffectScheduler, useValue: { add: () => {}, schedule: () => {}, remove: () => {}, flush: () => {} } },
      { provide: FormBuilder, useValue: new FormBuilder() },
      { provide: ProductService, useValue: { products, loadProduct: async () => product } },
      { provide: StoreService, useValue: { cart: signal([]), variantStock: (p: Product, s: string, c: string) => variantQuantityLimit(p.variants ?? [], s, c) } },
      { provide: StoreConfigService, useValue: { config: signal(null), currencyCode: () => 'EGP' } },
      { provide: AuthService, useValue: { isLoggedIn: signal(false) } },
      { provide: ReviewService, useValue: { loadForProduct: async () => [] } },
    ],
  });
  const page = runInInjectionContext(injector, () => new ProductDetail());
  // Effects are not flushed outside an application, so load the product the way the page's effect does.
  await (page as unknown as { loadDetails(id: number): Promise<void> }).loadDetails(product.id);
  return page;
}

describe('Product page flavors (imported product shapes)', () => {
  it('#119: two flavors, each shows its own image; switching flavor switches image and variant', async () => {
    const page = await openPage(buildProduct(FIXTURES[119], 5));
    expect(page.flavors()).toEqual(['Cola', 'Green Apple']);
    expect(page.activeFlavor()).toBe('Cola');
    expect(page.displayedImage()).toBe(`${BUCKET}c05_cola_front.webp`);
    page.selectFlavor('Green Apple');
    expect(page.activeVariant()?.color).toBe('Green Apple');
    expect(page.activeColor()).toBe('Green Apple');
    expect(page.displayedImage()).toBe(`${BUCKET}c05_green-apple_front.webp`);
    expect(page.isSelectedSizeAvailable()).toBe(true);
    expect(page.maxAddable()).toBe(5);
  });

  it('#166: five flavors on size "Standard"; every flavor resolves to its own variant and image', async () => {
    const page = await openPage(buildProduct(FIXTURES[166], 5));
    expect(page.flavors()).toHaveLength(5);
    expect(page.activeSize()).toBe('Standard');
    for (const [flavor, image] of FIXTURES[166].flavors) {
      page.selectFlavor(flavor);
      expect(page.activeVariant()?.color).toBe(flavor);
      expect(page.displayedImage()).toBe(image);
      expect(page.hasAvailableFlavor(flavor)).toBe(true);
    }
  });

  it('#127: flavors without their own image show the product image', async () => {
    const page = await openPage(buildProduct(FIXTURES[127], 5));
    expect(page.flavors()).toEqual(['Strawberry', 'Watermelon']);
    for (const flavor of ['Strawberry', 'Watermelon']) {
      page.selectFlavor(flavor);
      expect(page.activeColor()).toBe(flavor);
      expect(page.displayedImage()).toBe(`${BUCKET}f02_0.webp`);
    }
  });

  it('#153: no image at all shows the placeholder for every flavor', async () => {
    const page = await openPage(buildProduct(FIXTURES[153], 5));
    expect(page.flavors()).toHaveLength(10);
    expect(page.displayedImage()).toBe(PLACEHOLDER);
    page.selectFlavor('Mango');
    expect(page.displayedImage()).toBe(PLACEHOLDER);
  });

  it('stock 0 (as imported): every flavor is unavailable and nothing can be added', async () => {
    for (const id of [119, 166, 127, 153]) {
      const page = await openPage(buildProduct(FIXTURES[id], 0));
      expect(page.flavors().every((f) => !page.hasAvailableFlavor(f))).toBe(true);
      expect(page.isSelectedSizeAvailable()).toBe(false);
      expect(page.maxAddable()).toBe(0);
    }
  });

  it('opens on the first flavor that is in stock and marks the others unavailable', async () => {
    const page = await openPage(buildProduct(FIXTURES[119], 0, { 'Green Apple': 5 }));
    expect(page.activeFlavor()).toBe('Green Apple');
    expect(page.hasAvailableFlavor('Cola')).toBe(false);
    expect(page.displayedImage()).toBe(`${BUCKET}c05_green-apple_front.webp`);
  });
});
