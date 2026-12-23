import { test, expect, settle, addVariantProductToCart, PRODUCT_WITH_VARIANTS } from './fixtures';

// Runs only in the "mobile-chrome" project (Pixel 7 viewport, touch, mobile UA).

async function expectNoHorizontalScroll(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'page must not scroll horizontally on mobile').toBeLessThanOrEqual(1);
}

test.describe('Mobile layout', () => {
  for (const path of ['/', '/products', `/product/${PRODUCT_WITH_VARIANTS}`, '/cart', '/contact']) {
    test(`no horizontal overflow on ${path}`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      await expectNoHorizontalScroll(page);
    });
  }

  test('hamburger menu opens and closes', async ({ page }) => {
    await page.goto('/');
    await settle(page);
    const menu = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(page.getByRole('button', { name: 'Close navigation menu' })).toHaveAttribute('aria-expanded', 'true');
    const drawer = page.locator('#site-menu');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('link', { name: 'All Supplements' })).toBeVisible();
    // The open drawer overlays the header toggle by design; close it with the drawer's own button.
    await drawer.getByRole('button', { name: 'Close menu' }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();

    // Escape also closes it.
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });

  test('cart shows the sticky mobile checkout bar', async ({ page }) => {
    await addVariantProductToCart(page);
    await page.goto('/cart');
    await settle(page);
    const bar = page.locator('.mobile-checkout-bar');
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('link', { name: /checkout/i })).toBeVisible();
  });

  test('tap targets on product variant pills are at least 24px', async ({ page }) => {
    await page.goto(`/product/${PRODUCT_WITH_VARIANTS}`);
    await settle(page);
    const boxes = await page.locator('main button.option-pill').evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
    );
    expect(boxes.length).toBeGreaterThan(0);
    for (const size of boxes) expect(size).toBeGreaterThanOrEqual(24);
  });
});
