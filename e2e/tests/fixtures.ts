import { test as base, expect, type Page } from '@playwright/test';

/**
 * Every test fails if the page logs a console error, throws an uncaught exception,
 * or has a failed network request (transport failure or HTTP status >= 400).
 *
 * `net::ERR_ABORTED` is not counted: it is a request the browser cancelled itself
 * (e.g. an image still loading when the SPA navigates away), not a server/network failure.
 */
export const PRODUCT_WITH_VARIANTS = Number(process.env.E2E_PRODUCT_ID ?? 153);

const IGNORED_FAILURES = [/net::ERR_ABORTED/];

type Guard = { problems: string[] };

export const test = base.extend<{ guard: Guard }>({
  guard: [
    async ({ page }, use, testInfo) => {
      const problems: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') problems.push(`console.error: ${msg.text()} @ ${msg.location().url}`);
      });
      page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
      page.on('requestfailed', (req) => {
        const reason = req.failure()?.errorText ?? 'unknown';
        if (!IGNORED_FAILURES.some((re) => re.test(reason))) {
          problems.push(`requestfailed: ${req.method()} ${req.url()} (${reason})`);
        }
      });
      page.on('response', (res) => {
        if (res.status() >= 400) problems.push(`http ${res.status()}: ${res.request().method()} ${res.url()}`);
      });

      await use({ problems });

      if (problems.length) {
        await testInfo.attach('console-and-network-problems', { body: problems.join('\n'), contentType: 'text/plain' });
      }
      expect(problems, 'console errors / failed network requests').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Waits for the SPA to settle (Supabase fetches finished). */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
}

export function productCards(page: Page) {
  return page.locator('article.product-card');
}

/** Opens the variant product and adds the currently selected flavour to the cart. */
export async function addVariantProductToCart(page: Page, flavour = 'Cola') {
  await page.goto(`/product/${PRODUCT_WITH_VARIANTS}`);
  await settle(page);
  await page.getByRole('button', { name: flavour, exact: true }).click();
  await page.locator('main button.ui-btn-primary', { hasText: 'Add to cart' }).first().click();
  await expect
    .poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('iron-cart') ?? '[]').length))
    .toBeGreaterThan(0);
}
