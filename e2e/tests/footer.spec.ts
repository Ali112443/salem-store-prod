import { test, expect, settle } from './fixtures';

test.describe('Footer contact & portfolio links', () => {
  test('credit button reveals WhatsApp and portfolio links', async ({ page }) => {
    await page.goto('/');
    await settle(page);
    const footer = page.locator('footer');
    await footer.scrollIntoViewIfNeeded();

    const credit = footer.getByRole('button', { name: 'Ali Emara' });
    await expect(credit).toHaveAttribute('aria-expanded', 'false');
    await credit.click();
    await expect(credit).toHaveAttribute('aria-expanded', 'true');

    const portfolio = footer.getByRole('link', { name: /portfolio/i });
    await expect(portfolio).toBeVisible();
    await expect(portfolio).toHaveAttribute('target', '_blank');
    await expect(portfolio).toHaveAttribute('rel', /noopener/);
    const portfolioHref = await portfolio.getAttribute('href');
    expect(() => new URL(portfolioHref!)).not.toThrow();
    expect(portfolioHref).toMatch(/^https:\/\//);

    const ownerWa = footer.getByRole('link', { name: /Message Ali Emara on WhatsApp/ });
    await expect(ownerWa).toHaveAttribute('href', /^https:\/\/(wa\.me|api\.whatsapp\.com)\//);
  });

  test('store contact links are well-formed', async ({ page }) => {
    await page.goto('/');
    await settle(page);
    const footer = page.locator('footer');
    const wa = footer.getByRole('link', { name: /Chat with us on WhatsApp/ });
    if (await wa.count()) await expect(wa.first()).toHaveAttribute('href', /^https:\/\/(wa\.me|api\.whatsapp\.com)\//);
    const call = footer.getByRole('link', { name: /^Call us at/ });
    if (await call.count()) await expect(call.first()).toHaveAttribute('href', /^tel:\+?\d+/);
  });
});
