import { test, expect, settle, productCards } from './fixtures';

test.describe('Browse products', () => {
  test('home page renders hero, catalog cards and footer', async ({ page }) => {
    await page.goto('/');
    await settle(page);
    await expect(page).toHaveTitle(/Salem/i);
    await expect(page.locator('img.hero-visual-img')).toBeVisible();
    await expect(productCards(page).first()).toBeVisible();
    expect(await productCards(page).count()).toBeGreaterThan(0);
    await expect(page.locator('footer')).toBeVisible();
  });

  test('full catalog paginates and opens a product page', async ({ page }) => {
    await page.goto('/products');
    await settle(page);
    const first = productCards(page).first();
    await expect(first).toBeVisible();
    const name = (await first.locator('a.card-title').innerText()).trim();

    const next = page.getByRole('button', { name: 'Next page' });
    if (await next.isVisible() && await next.isEnabled()) {
      await next.click();
      await expect(page).toHaveURL(/[?&]page=2/);
      await settle(page);
      await expect(productCards(page).first()).toBeVisible();
      await page.goBack();
      await settle(page);
    }

    await productCards(page).first().locator('a.card-title').click();
    await expect(page).toHaveURL(/\/product\/\d+/);
    await settle(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name.slice(0, 10));
  });

  test('search filters the catalog', async ({ page }) => {
    await page.goto('/products');
    await settle(page);
    await page.getByLabel('Filter supplements by name').fill('whey');
    await expect(page).toHaveURL(/[?&]q=whey/i, { timeout: 5_000 });
    await expect(page.getByRole('status').filter({ hasText: /\d+ results?/ })).toBeVisible();
    await expect(productCards(page).first()).toBeVisible();
    await settle(page);
    const titles = await productCards(page).locator('a.card-title').allInnerTexts();
    expect(titles.length).toBeGreaterThan(0);
    for (const t of titles) expect(t.toLowerCase()).toMatch(/whey|protein/);
  });
});

test.describe('Filter by category', () => {
  for (const [label, value] of [
    ['Protein', 'protein'],
    ['Creatine', 'creatine'],
    ['Pre-Workout', 'pre workout'],
  ] as const) {
    test(`category pill "${label}" filters the grid and syncs the URL`, async ({ page }) => {
      await page.goto('/products');
      await settle(page);
      const pills = page.getByRole('group', { name: 'Filter by supplement category' });
      await pills.getByRole('button', { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`[?&]category=${encodeURIComponent(value).replace(/%20/g, '(\\+|%20)')}`));
      await expect(pills.getByRole('button', { name: label, exact: true })).toHaveClass(/is-active/);
      await settle(page);
      await expect(productCards(page).first()).toBeVisible();
    });
  }

  test('deep link with ?category= preselects the pill', async ({ page }) => {
    await page.goto('/products?category=creatine');
    await settle(page);
    const pills = page.getByRole('group', { name: 'Filter by supplement category' });
    await expect(pills.getByRole('button', { name: 'Creatine', exact: true })).toHaveClass(/is-active/);
    await expect(productCards(page).first()).toBeVisible();
  });
});
