import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  categoryDisplayLabel,
  cleanStockAlertLabel,
  computeHorizontalScrollDelta,
  computeHorizontalScrollMetrics,
  flavorLabel,
  formatScoopSize,
  formatVariantLabel,
  HERO_COPY,
  INTERNAL_NEUTRAL_COLOR,
  isSupplementCategory,
  isValidOptionalHttpsUrl,
  normalizeCategoryParam,
  productFlavors,
  SUPPLEMENT_CATEGORIES,
  validateOldPrice,
} from './supplement-catalog';
import { applyOutOfStockToCart, checkoutErrorMessage } from './checkout-contract.mjs';

describe('Supplements catalog, validation, and storefront security contracts', () => {
  it('defines the canonical lowercase supplement categories', () => {
    expect(SUPPLEMENT_CATEGORIES.map((c) => c.value)).toEqual([
      'protein',
      'creatine',
      'mass gainer',
      'pre workout',
      'carb',
      'fat burner',
      'vitamins',
      'other',
    ]);
    expect(isSupplementCategory('protein')).toBe(true);
    expect(isSupplementCategory('Mass Gainer')).toBe(true);
    expect(isSupplementCategory('Pre Workout')).toBe(true);
    expect(isSupplementCategory('t-shirts')).toBe(false);

    expect(normalizeCategoryParam('creatine')).toBe('creatine');
    expect(normalizeCategoryParam('PRE WORKOUT')).toBe('pre workout');
    expect(normalizeCategoryParam('unknown')).toBe('All');
    expect(normalizeCategoryParam(null)).toBe('All');

    expect(categoryDisplayLabel('mass gainer')).toBe('Mass Gainer');
    expect(categoryDisplayLabel('pre workout')).toBe('Pre-Workout');
    expect(categoryDisplayLabel('carb')).toBe('Carb');
    expect(categoryDisplayLabel('fat burner')).toBe('Fat Burner');
    expect(categoryDisplayLabel('vitamins')).toBe('Vitamins');
    expect(categoryDisplayLabel('other')).toBe('Accessories');
    expect(normalizeCategoryParam('Fat Burner')).toBe('fat burner');
  });

  it('formats scoop package sizes and cleans neutral Standard color from labels', () => {
    expect(formatScoopSize('30')).toBe('30 Scoops');
    expect(formatScoopSize('1')).toBe('1 Scoop');
    expect(formatScoopSize('60 Scoops')).toBe('60 Scoops');
    expect(formatScoopSize('Standard')).toBe('Standard Scoops');
    expect(formatScoopSize('3 kg')).toBe('3 kg');
    expect(formatScoopSize('60 tablets')).toBe('60 tablets');
    expect(formatScoopSize('30 servings')).toBe('30 servings');
    expect(formatScoopSize('')).toBe('');
    expect(INTERNAL_NEUTRAL_COLOR).toBe('Standard');
    expect(cleanStockAlertLabel('Whey Isolate (Standard / 60)')).toBe('Whey Isolate (60 Scoops)');
    expect(cleanStockAlertLabel('Iso Whey (Chocolate / 30)')).toBe('Iso Whey (30 Scoops · Chocolate)');
  });

  it('treats variant color as flavor and hides the internal Standard value', () => {
    expect(flavorLabel('Standard')).toBe('');
    expect(flavorLabel(' standard ')).toBe('');
    expect(flavorLabel(null)).toBe('');
    expect(flavorLabel('Chocolate')).toBe('Chocolate');
    expect(formatVariantLabel('30', 'Standard')).toBe('30 Scoops');
    expect(formatVariantLabel('30', 'Vanilla')).toBe('30 Scoops · Vanilla');
    expect(productFlavors(['Standard'], [{ color: 'Standard', active: true }])).toEqual([]);
    expect(
      productFlavors(['Chocolate', 'Vanilla'], [
        { color: 'Vanilla', active: true },
        { color: 'Strawberry', active: false },
      ]),
    ).toEqual(['Vanilla', 'Chocolate']);
  });

  it('hides internal Standard color in customer out-of-stock messages while preserving explicit colors', () => {
    const supplementCart = [
      {
        product: {
          id: 10,
          name: 'Whey Isolate Gold',
          variants: [{ id: 101, size: '60', color: 'Standard', stock: 0, active: true, available: false }],
        },
        size: '60',
        color: 'Standard',
        quantity: 2,
      },
    ];
    expect(checkoutErrorMessage({ message: 'OUT_OF_STOCK:101' }, supplementCart)).toBe(
      'Sorry, Whey Isolate Gold (60 Scoops) is out of stock.',
    );
    const updated = applyOutOfStockToCart(supplementCart, 101, 1);
    expect(updated.message).toBe('Only 1 left of Whey Isolate Gold (60 Scoops). We updated your cart.');
  });

  it('enforces client-side old_price > price validation with a clear message', () => {
    expect(validateOldPrice(1200, '')).toEqual({ valid: true, parsed: null, error: null });
    expect(validateOldPrice(1200, null)).toEqual({ valid: true, parsed: null, error: null });
    expect(validateOldPrice(1200, '1500')).toEqual({ valid: true, parsed: 1500, error: null });

    const equal = validateOldPrice(1200, '1200');
    expect(equal.valid).toBe(false);
    expect(equal.error).toMatch(/strictly greater/i);

    const lower = validateOldPrice(1200, '950');
    expect(lower.valid).toBe(false);
    expect(lower.error).toMatch(/strictly greater/i);

    const negative = validateOldPrice(1200, '-10');
    expect(negative.valid).toBe(false);
  });

  it('validates optional HTTPS-only URLs for social links and bundle images', () => {
    expect(isValidOptionalHttpsUrl('')).toBe(true);
    expect(isValidOptionalHttpsUrl(null)).toBe(true);
    expect(isValidOptionalHttpsUrl('https://www.instagram.com/drsalemstore')).toBe(true);
    expect(isValidOptionalHttpsUrl('https://chat.whatsapp.com/InviteCode123')).toBe(true);
    expect(isValidOptionalHttpsUrl('http://www.instagram.com/drsalemstore')).toBe(false);
    expect(isValidOptionalHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isValidOptionalHttpsUrl('https://bad url.example.com')).toBe(false);
  });

  it('keeps storefront queries free of admin-only and stock columns', () => {
    const productServiceSrc = readFileSync(
      resolve(process.cwd(), 'src/app/product.service.ts'),
      'utf8',
    );
    const bundleServiceSrc = readFileSync(
      resolve(process.cwd(), 'src/app/bundle.service.ts'),
      'utf8',
    );
    const productDetailHtml = readFileSync(
      resolve(process.cwd(), 'src/app/pages/product-detail/product-detail.html'),
      'utf8',
    );

    // PUBLIC_PRODUCT_COLS must never select updated_at
    const pubColsMatch = productServiceSrc.match(/PUBLIC_PRODUCT_COLS\s*=\s*\r?\n?\s*'([^']+)'/);
    expect(pubColsMatch).not.toBeNull();
    expect(pubColsMatch![1]).not.toContain('updated_at');

    // Public variant query must hit product_variant_availability without stock or low_stock_threshold
    const pubVariantBlock = productServiceSrc.slice(
      productServiceSrc.indexOf('fetchPublicVariantsByProductIds'),
      productServiceSrc.indexOf('loadAdminStock'),
    );
    expect(pubVariantBlock).toContain("from('product_variant_availability')");
    expect(pubVariantBlock).not.toContain("from('product_variants')");
    expect(pubVariantBlock).not.toContain('low_stock_threshold');
    expect(pubVariantBlock).toContain("'id,product_id,size,color,active,available,image'");

    // Public bundle query must only select anon-granted columns
    const pubBundleMatch = bundleServiceSrc.match(/PUBLIC_BUNDLE_COLS\s*=\s*'([^']+)'/);
    const pubBundleItemMatch = bundleServiceSrc.match(/PUBLIC_BUNDLE_ITEM_COLS\s*=\s*'([^']+)'/);
    expect(pubBundleMatch).not.toBeNull();
    expect(pubBundleItemMatch).not.toBeNull();
    expect(pubBundleMatch![1]).not.toContain('updated_at');
    expect(pubBundleMatch![1].split(',')).toContain('old_price');
    expect(pubBundleItemMatch![1]).not.toContain('created_at');

    // Product detail template must never expose stock counts or color pickers
    expect(productDetailHtml).not.toContain('exactVariantStock');
    expect(productDetailHtml).not.toContain('Select color');
  });

  it('enforces polished hero copy, bundles-above-hero home order, immediate render without splash, and rounded favicon assets', () => {
    expect(HERO_COPY.eyebrow).toBe('DR. Salem Store · Supplements');
    expect(`${HERO_COPY.headlineLine1} ${HERO_COPY.headlineLine2}`).toBe(
      'Built for Strength. Made Clean.',
    );
    expect(HERO_COPY.paragraph).toBe(
      'High-quality protein, pure creatine, mass gainers, and pre-workout formulas, paired with clean carbs for sustained recovery.',
    );

    const homeHtml = readFileSync(resolve(process.cwd(), 'src/app/pages/home/home.html'), 'utf8');
    expect(homeHtml).toContain('{{ heroCopy.eyebrow }}');
    expect(homeHtml).toContain('{{ heroCopy.headlineLine1 }}');
    expect(homeHtml).toContain('{{ heroCopy.headlineLine2 }}');
    expect(homeHtml).toContain('{{ heroCopy.paragraph }}');

    // Home order: Bundles -> Hero -> Offers -> Main catalog
    const bundlesPos = homeHtml.indexOf('bundles-section');
    const heroPos = homeHtml.indexOf('hero-banner');
    const offersPos = homeHtml.indexOf('offers-section');
    const catalogPos = homeHtml.indexOf('catalog-section');
    expect(bundlesPos).toBeGreaterThan(0);
    expect(heroPos).toBeGreaterThan(bundlesPos);
    expect(offersPos).toBeGreaterThan(heroPos);
    expect(catalogPos).toBeGreaterThan(offersPos);

    // No splash screen remains in app shell
    const appHtml = readFileSync(resolve(process.cwd(), 'src/app/app.html'), 'utf8');
    const appTs = readFileSync(resolve(process.cwd(), 'src/app/app.ts'), 'utf8');
    expect(appHtml).not.toContain('splash-overlay');
    expect(appTs).not.toContain('salem_store_splash_seen');

    // Favicon & manifest links and built public assets
    const indexHtml = readFileSync(resolve(process.cwd(), 'src/index.html'), 'utf8');
    expect(indexHtml).toContain('rel="icon" type="image/svg+xml" href="/favicon.svg"');
    expect(indexHtml).toContain('rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png"');
    expect(indexHtml).toContain('rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"');
    expect(indexHtml).toContain('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"');
    expect(indexHtml).toContain('rel="manifest" href="/manifest.webmanifest"');
    for (const asset of [
      'public/favicon.svg',
      'public/favicon-32x32.png',
      'public/icon-192.png',
      'public/apple-touch-icon.png',
      'public/manifest.webmanifest',
    ]) {
      expect(existsSync(resolve(process.cwd(), asset))).toBe(true);
    }
  });

  it('removes hero Browse catalog CTA while keeping Shop supplements and the horizontal fixed-height 80/20 bundle card scroller', () => {
    const homeHtml = readFileSync(resolve(process.cwd(), 'src/app/pages/home/home.html'), 'utf8');
    const homeCss = readFileSync(resolve(process.cwd(), 'src/app/pages/home/home.css'), 'utf8');

    // Hero CTA cleanup
    expect(homeHtml).not.toContain('Browse catalog');
    expect(homeHtml).not.toContain('hero-btn-secondary');
    expect(homeCss).not.toContain('hero-btn-secondary');
    expect(homeHtml).toContain('Shop supplements');
    expect(homeHtml).toContain('routerLink="/products"');

    // Horizontal bundle scroller accessibility
    expect(homeHtml).toContain('id="bundles-scroller"');
    expect(homeHtml).toContain('tabindex="0"');
    expect(homeHtml).toContain('role="region"');
    expect(homeHtml).toContain('Previous supplement bundles');
    expect(homeHtml).toContain('Next supplement bundles');
    expect(homeCss).toContain('scroll-snap-type: x mandatory');

    expect(homeCss).toContain('align-items: stretch');

    // Every bundle renders through the shared card: fixed height, 80% cover image / 20% content
    expect(homeHtml).toContain('<app-bundle-card [bundle]="bundle"');
    const cardHtml = readFileSync(resolve(process.cwd(), 'src/app/pages/home/bundle-card/bundle-card.html'), 'utf8');
    const cardCss = readFileSync(resolve(process.cwd(), 'src/app/pages/home/bundle-card/bundle-card.css'), 'utf8');
    expect(cardHtml).toContain('bundle-save-badge');
    expect(cardHtml).toContain('Includes: {{ itemsSummary() }}');
    expect(cardCss).toMatch(/--bundle-card-h: \d+px;/);
    expect(cardCss).toMatch(/:host \{[^}]*\sheight: var\(--bundle-card-h\);/);
    expect(cardCss).toMatch(/\.bundle-media \{[^}]*flex: 0 0 80%;/);
    expect(cardCss).toMatch(/\.bundle-body \{[^}]*flex: 1;[^}]*min-height: 0;/);
    expect(cardCss).toMatch(
      /\.bundle-media img \{[^}]*width: 100%;[^}]*height: 100%;[^}]*object-fit: cover;[^}]*object-position: center;[^}]*\}/,
    );
    expect(cardCss).not.toContain('object-fit: contain');

    // The whole card links to the bundle page; Save badge uses old price (or the items total)
    expect(cardHtml).toContain(`<a class="bundle-link" [routerLink]="['/bundles', b.id]"`);
    expect(cardHtml).toContain('@if (b.compareAtPrice > b.price)');
    expect(cardHtml).not.toContain('regularValue');

    // Category bar pills target #collection so clicking any category scrolls to the catalog
    const headerHtml = readFileSync(resolve(process.cwd(), 'src/app/layout/header/header.html'), 'utf8');
    expect(headerHtml).toContain('fragment="collection"');
  });

  it('computes horizontal bundle scroller bounds and direction accurately in both LTR and RTL', () => {
    // LTR: scrollLeft moves from 0 -> 1000
    expect(computeHorizontalScrollMetrics(0, 1800, 800, false)).toEqual({
      canScrollPrev: false,
      canScrollNext: true,
      maxScroll: 1000,
    });
    expect(computeHorizontalScrollMetrics(420, 1800, 800, false)).toEqual({
      canScrollPrev: true,
      canScrollNext: true,
      maxScroll: 1000,
    });
    expect(computeHorizontalScrollMetrics(1000, 1800, 800, false)).toEqual({
      canScrollPrev: true,
      canScrollNext: false,
      maxScroll: 1000,
    });

    // RTL: scrollLeft moves from 0 (right/start) -> -1000 (left/end)
    expect(computeHorizontalScrollMetrics(0, 1800, 800, true)).toEqual({
      canScrollPrev: false,
      canScrollNext: true,
      maxScroll: 1000,
    });
    expect(computeHorizontalScrollMetrics(-420, 1800, 800, true)).toEqual({
      canScrollPrev: true,
      canScrollNext: true,
      maxScroll: 1000,
    });
    expect(computeHorizontalScrollMetrics(-1000, 1800, 800, true)).toEqual({
      canScrollPrev: true,
      canScrollNext: false,
      maxScroll: 1000,
    });

    // Non-overflowing container disables both buttons
    expect(computeHorizontalScrollMetrics(0, 800, 800, false)).toEqual({
      canScrollPrev: false,
      canScrollNext: false,
      maxScroll: 0,
    });

    // Deltas follow document direction
    expect(computeHorizontalScrollDelta(1, 440, false)).toBe(440);
    expect(computeHorizontalScrollDelta(-1, 440, false)).toBe(-440);
    expect(computeHorizontalScrollDelta(1, 440, true)).toBe(-440);
    expect(computeHorizontalScrollDelta(-1, 440, true)).toBe(440);
  });

  it('makes bundles purchasable: /bundles/:id route, details page, and a backward-compatible order migration', () => {
    const routes = readFileSync(resolve(process.cwd(), 'src/app/app.routes.ts'), 'utf8');
    expect(routes).toContain("path: 'bundles/:id'");
    expect(routes).toContain("import('./pages/bundle-detail/bundle-detail')");

    const detailHtml = readFileSync(resolve(process.cwd(), 'src/app/pages/bundle-detail/bundle-detail.html'), 'utf8');
    expect(detailHtml).toContain('Included supplements');
    expect(detailHtml).toContain('(click)="addToCart()"');
    expect(detailHtml).toContain("'Out of stock'");
    expect(detailHtml).not.toMatch(/stock\s*\}\}/); // no stock numbers, like products

    const migration = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261217000100_supplement_bundles_in_orders.sql'),
      'utf8',
    );
    // Bundle lines are priced server-side and only accept {bundle_id, quantity}
    expect(migration).toContain("k not in ('bundle_id', 'quantity')");
    expect(migration).toContain("raise exception 'BUNDLE_UNAVAILABLE:%'");
    expect(migration).toContain("'kind', 'bundle'");
    // Product lines keep their exact key whitelist
    expect(migration).toContain("k not in ('product_id', 'quantity', 'size', 'color')");
    // Every stock/history reader goes through the expanding helper
    for (const fn of [
      'enforce_order_transitions',
      'admin_return_restock_order',
      'prevent_ordered_product_delete',
      'prevent_ordered_variant_delete',
      'product_order_count',
      'has_delivered_purchase',
    ]) {
      const body = migration.split(`create or replace function public.${fn}(`)[1]?.split('$function$;')[0] ?? '';
      expect(body, fn).toContain('public.order_line_stock_rows(');
      expect(body, fn).not.toContain('jsonb_array_elements(case when jsonb_typeof(o.lines)');
    }
    expect(migration).toContain('add column if not exists old_price numeric(12, 2)');
    expect(migration).toContain('grant select (old_price) on table public.spider_store_bundles to anon, authenticated');
  });
});
