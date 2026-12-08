import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  categoryDisplayLabel,
  cleanStockAlertLabel,
  formatScoopSize,
  HERO_COPY,
  INTERNAL_NEUTRAL_COLOR,
  isSupplementCategory,
  isValidOptionalHttpsUrl,
  normalizeCategoryParam,
  SUPPLEMENT_CATEGORIES,
  validateOldPrice,
} from './supplement-catalog';
import { applyOutOfStockToCart, checkoutErrorMessage } from './checkout-contract.mjs';

describe('Supplements catalog, validation, and storefront security contracts', () => {
  it('defines the exact 5 canonical lowercase supplement categories', () => {
    expect(SUPPLEMENT_CATEGORIES.map((c) => c.value)).toEqual([
      'protein',
      'creatine',
      'mass gainer',
      'pre workout',
      'carb',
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
  });

  it('formats scoop package sizes and cleans neutral Standard color from labels', () => {
    expect(formatScoopSize('30')).toBe('30 Scoops');
    expect(formatScoopSize('1')).toBe('1 Scoop');
    expect(formatScoopSize('60 Scoops')).toBe('60 Scoops');
    expect(formatScoopSize('')).toBe('');
    expect(INTERNAL_NEUTRAL_COLOR).toBe('Standard');
    expect(cleanStockAlertLabel('Whey Isolate (Standard / 60)')).toBe('Whey Isolate (60 Scoops)');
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
});
