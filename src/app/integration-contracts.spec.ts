import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { signupResult, profileResult, safeReturnUrl } from './auth-flow.mjs';
import { buildCreateOrderArgs, checkoutErrorMessage, orderRecordFromRpc } from './checkout-contract.mjs';
import { mapProductRow } from './product-mapper.mjs';
import { variantQuantityLimit } from './order-rules.mjs';
import { validateRuntimeConfig } from './runtime-config';
import { reviewErrorMessage } from './review.service';

function makeFakeJwt(rawHeaderJson: string, rawPayloadJson: string): string {
  const b64u = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
  return `${b64u(rawHeaderJson)}.${b64u(rawPayloadJson)}.sig`;
}

describe('Spider Store integration contracts', () => {
  it('keeps signup confirmation separate from an authenticated session', () => {
    expect(signupResult({ user: { email: 'shopper@example.test' }, session: null })).toEqual({
      kind: 'confirmation-required', email: 'shopper@example.test',
    });
    expect(signupResult({ user: { email: 'shopper@example.test' }, session: { access_token: 'x' } })).toEqual({ kind: 'authenticated' });
  });

  it('rejects unknown/missing profile roles', () => {
    expect(profileResult({ data: { role: 'customer' }, error: null }).role).toBe('customer');
    expect(profileResult({ data: null, error: null }).role).toBeNull();
  });

  it('maps incomplete product rows without inventing stock', () => {
    const product = mapProductRow({ id: 1, name: 'Tee', category: 'Tops', price: '10', old_price: null,
      rating: null, reviews: 0, image: null, badge: null, description: null, colors: null, sizes: null,
      active: true, created_at: null }, []);
    expect(product.image).toBe('/images/product-placeholder.svg');
    expect(product.stock).toBe(0);
    expect(product.variants).toEqual([]);
  });

  it('constructs RPC parameters without trusting client price totals', () => {
    const params = buildCreateOrderArgs([{ product: { id: 3, price: 999 }, size: 'M', color: 'Black', quantity: 2 }],
      { phone: '12345678' }, 'instapay', 'save5', 'uuid');
    expect(params.p_items).toEqual([{ product_id: 3, quantity: 2, size: 'M', color: 'Black' }]);
    expect(params).not.toHaveProperty('p_total');
    expect(params.p_coupon_code).toBe('SAVE5');
  });

  it('maps object and array RPC responses and humanizes known errors', () => {
    expect(orderRecordFromRpc([{ id: 9 }])).toEqual({ id: 9 });
    expect(orderRecordFromRpc(null)).toBeNull();
    expect(checkoutErrorMessage({ message: 'Insufficient variant stock' })).toMatch(/not enough stock/i);
  });

  it('prevents open redirects in returnUrl handling', () => {
    expect(safeReturnUrl('/checkout')).toBe('/checkout');
    expect(safeReturnUrl('/orders?tab=all')).toBe('/orders?tab=all');
    expect(safeReturnUrl('https://evil.example')).toBe('/');
    expect(safeReturnUrl('//evil.example')).toBe('/');
    expect(safeReturnUrl('/\\evil.example')).toBe('/');
    expect(safeReturnUrl('/%2fevil.example')).toBe('/');
    expect(safeReturnUrl('/sign-in')).toBe('/');
    expect(safeReturnUrl('/checkout\r\n')).toBe('/');
    expect(safeReturnUrl(null)).toBe('/');
  });

  it('validates runtime config, fails closed in production, and blocks secret keys', () => {
    const emptyFallback = { supabaseUrl: '', supabasePublishableKey: '' };
    const devFallback = { supabaseUrl: 'https://default.supabase.co', supabasePublishableKey: 'sb_publishable_dev' };


    
    // Production without /config/store.config.json must fail closed
    const prodMissing = validateRuntimeConfig(null, emptyFallback, { requireConfig: true, requireHttps: true });
    expect(prodMissing.config).toBeNull();
    expect(prodMissing.error).toMatch(/missing/i);

    // Dev fallback works when config file is absent
    expect(validateRuntimeConfig(null, devFallback, { requireConfig: false, requireHttps: false }).config).toEqual(devFallback);

    // Placeholder values in candidate fall back to the entire dev fallback pair (never mixed)
    expect(
      validateRuntimeConfig(
        { supabaseUrl: 'REPLACE_WITH_CLIENT_SUPABASE_URL', supabasePublishableKey: 'sb_publishable_client' },
        devFallback,
      ).config,
    ).toEqual(devFallback);

    // requireConfig: true with null config and valid fallback must fail closed (never use fallback)
    const prodWithFallback = validateRuntimeConfig(null, devFallback, { requireConfig: true, requireHttps: true });
    expect(prodWithFallback.config).toBeNull();
    expect(prodWithFallback.error).toMatch(/missing/i);

    // Candidate with valid URL but placeholder key falls back to devFallback as a whole
    expect(
      validateRuntimeConfig(
        { supabaseUrl: 'https://client.supabase.co', supabasePublishableKey: 'REPLACE_WITH_KEY' },
        devFallback,
        { requireConfig: false, requireHttps: false },
      ).config,
    ).toEqual(devFallback);

    // Candidate with both valid values uses ONLY the candidate pair
    expect(
      validateRuntimeConfig(
        { supabaseUrl: 'https://client.supabase.co', supabasePublishableKey: 'sb_publishable_client' },
        devFallback,
        { requireConfig: false, requireHttps: false },
      ).config,
    ).toEqual({ supabaseUrl: 'https://client.supabase.co', supabasePublishableKey: 'sb_publishable_client' });

    // Forbidden secret keys are rejected
    const secretResult = validateRuntimeConfig(
      { supabaseUrl: 'https://client.supabase.co', supabasePublishableKey: 'sb_secret_123456' },
      emptyFallback,
      { requireConfig: true, requireHttps: true },
    );
    expect(secretResult.config).toBeNull();
    expect(secretResult.error).toMatch(/privileged key/i);

    // Production requires HTTPS
    const httpProd = validateRuntimeConfig(
      { supabaseUrl: 'http://localhost:54321', supabasePublishableKey: 'sb_publishable_local' },
      emptyFallback,
      { requireConfig: true, requireHttps: true },
    );
    expect(httpProd.config).toBeNull();
    expect(httpProd.error).toMatch(/HTTPS/i);

    // Valid production config succeeds
    expect(
      validateRuntimeConfig(
        { supabaseUrl: 'https://client.supabase.co', supabasePublishableKey: 'sb_publishable_client' },
        emptyFallback,
        { requireConfig: true, requireHttps: true },
      ),
    ).toEqual({
      config: { supabaseUrl: 'https://client.supabase.co', supabasePublishableKey: 'sb_publishable_client' },
      error: null,
    });
  });

  it('rejects secret keys, service_role JWTs, malformed JWTs, and internal whitespace without leaking key values', () => {
    const emptyFallback = { supabaseUrl: '', supabasePublishableKey: '' };
    const opts = { requireConfig: true, requireHttps: true };

    const serviceJwt = makeFakeJwt('{"alg":"HS256"}', '{"role":"service_role"}');
    const upperServiceJwt = makeFakeJwt('{"alg":"HS256"}', '{"role":"SERVICE_ROLE"}');
    const spacedHeaderJwt = makeFakeJwt('{ "alg":"HS256"}', '{ "role":"service_role"}');
    expect(spacedHeaderJwt.startsWith('eyA')).toBe(true);

    // (a) JWT with role 'service_role' -> rejected
    const resA = validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: serviceJwt }, emptyFallback, opts);
    expect(resA.config).toBeNull();
    expect(resA.error).toMatch(/privileged key/i);
    expect(resA.error).not.toContain(serviceJwt);

    // (b) JWT with role 'SERVICE_ROLE' -> rejected
    const resB = validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: upperServiceJwt }, emptyFallback, opts);
    expect(resB.config).toBeNull();
    expect(resB.error).toMatch(/privileged key/i);
    expect(resB.error).not.toContain(upperServiceJwt);

    // (c) JWT with whitespace inside the JSON (starts with 'eyAi') -> rejected
    const resC = validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: spacedHeaderJwt }, emptyFallback, opts);
    expect(resC.config).toBeNull();
    expect(resC.error).toMatch(/privileged key/i);
    expect(resC.error).not.toContain(spacedHeaderJwt);

    // (d) 'SB_SECRET_xxx' mixed-case -> rejected
    const mixedSecret = 'SB_SECRET_test_key_value';
    const resD = validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: mixedSecret }, emptyFallback, opts);
    expect(resD.config).toBeNull();
    expect(resD.error).toMatch(/privileged key/i);
    expect(resD.error).not.toContain(mixedSecret);

    // (e) malformed JWTs -> rejected, no throw, no key leak
    for (const badJwt of ['eyJhbGciOiJIUzI1NiJ9.!!!invalid!!!.sig', 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9']) {
      const resE = validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: badJwt }, emptyFallback, opts);
      expect(resE.config).toBeNull();
      expect(resE.error).toMatch(/malformed JWT/i);
      expect(resE.error).not.toContain(badJwt);
    }

    // (f) internal whitespace -> rejected; leading/trailing whitespace -> accepted after trim
    const internalSpace = 'sb_publishable_abc def';
    const resF1 = validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: internalSpace }, emptyFallback, opts);
    expect(resF1.config).toBeNull();
    expect(resF1.error).toMatch(/whitespace/i);
    expect(resF1.error).not.toContain(internalSpace);

    const trimmedKey = validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: '  sb_publishable_clean  ' }, emptyFallback, opts);
    expect(trimmedKey).toEqual({
      config: { supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: 'sb_publishable_clean' },
      error: null,
    });

    // (g) valid sb_publishable_ key and valid anon JWT -> accepted
    const anonJwt = makeFakeJwt('{"alg":"HS256"}', '{"role":"anon"}');
    expect(validateRuntimeConfig({ supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: anonJwt }, emptyFallback, opts)).toEqual({
      config: { supabaseUrl: 'https://c.supabase.co', supabasePublishableKey: anonJwt },
      error: null,
    });
  });

  it('returns 0 (never Infinity) when variants are empty or inactive', () => {
    expect(variantQuantityLimit([], 'M', 'Black')).toBe(0);
    expect(variantQuantityLimit([{ active: false, size: 'M', color: 'Black', stock: 10, available: true }], 'M', 'Black')).toBe(0);
    expect(variantQuantityLimit([{ active: true, size: 'M', color: 'Black', stock: null, available: true }], 'M', 'Black')).toBe(20);
    expect(variantQuantityLimit([{ active: true, size: 'M', color: 'Black', stock: 35, available: true }], 'M', 'Black')).toBe(20);
  });

  it('maps database review errors to actionable customer messages', () => {
    expect(reviewErrorMessage({ code: '23505', message: 'duplicate key' })).toMatch(/already submitted/i);
    expect(reviewErrorMessage({ code: '42501', message: 'row-level security' })).toMatch(/delivered purchase/i);
    expect(reviewErrorMessage({ code: '42P01', message: 'relation does not exist' })).toMatch(/not enabled/i);
  });

  it('canonical SQL setup script defines every table, view, and RPC expected by Angular', () => {
    const schemaSql = readFileSync(
      resolve(process.cwd(), 'supabase/setup_new_client.sql'),
      'utf8',
    );
    const storageSql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261122000300_storage.sql'),
      'utf8',
    );
    for (const identifier of [
      'public.profiles',
      'public.products',
      'public.product_variants',
      'public.product_variant_availability',
      'public.spider_product_categories',
      'public.spider_store_settings',
      'public.spider_store_shipping_areas',
      'public.spider_store_coupons',
      'public.orders',
      'public.product_reviews',
      'create or replace function public.create_order',
      'create or replace function public.cancel_own_order',
      'create or replace function public.spider_admin_dashboard',
      'create or replace function public.spider_admin_statistics',
      'orders_status_created_at_idx',
      'public.stock_alert_settings',
      'public.stock_alerts',
      'create or replace function public.enqueue_stock_alert_on_variant_update',
      'low_stock_threshold',
      'create or replace function public.has_delivered_purchase',
    ]) {
      expect(schemaSql).toContain(identifier);
    }
    expect(schemaSql).toContain('product_reviews');
    expect(storageSql).toContain("'product-images'");
    expect(storageSql).toContain('public.is_admin()');
  });
});
