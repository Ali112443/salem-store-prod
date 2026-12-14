import { test, expect, settle, PRODUCT_WITH_VARIANTS } from './fixtures';

test.describe('Product page with variants', () => {
  test('switching flavour updates the selected variant', async ({ page }) => {
    await page.goto(`/product/${PRODUCT_WITH_VARIANTS}`);
    await settle(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const pills = page.locator('main button.option-pill');
    expect(await pills.count(), 'product should expose several variant pills').toBeGreaterThan(2);

    for (const flavour of ['Cola', 'Mango', 'Strawberry']) {
      const pill = page.getByRole('button', { name: flavour, exact: true });
      await pill.click();
      await expect(pill).toHaveClass(/is-selected/);
      // Only one flavour pill may be selected at a time (size pill is the other selected one).
      expect(await page.locator('main button.option-pill.is-selected').count()).toBeLessThanOrEqual(2);
    }

    await expect(page.locator('main button.ui-btn-primary', { hasText: 'Add to cart' }).first()).toBeEnabled();
  });

  test('main product image loads with explicit dimensions', async ({ page }) => {
    await page.goto(`/product/${PRODUCT_WITH_VARIANTS}`);
    await settle(page);
    const img = page.locator('main img[fetchpriority="high"]').first();
    await expect(img).toBeVisible();
    expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    await expect(img).toHaveAttribute('width', /\d+/);
    await expect(img).toHaveAttribute('height', /\d+/);
  });

  test('unknown product id does not crash the app', async ({ page }) => {
    await page.goto('/product/999999999');
    await settle(page);
    await expect(page.locator('app-root')).not.toBeEmpty();
  });
});
