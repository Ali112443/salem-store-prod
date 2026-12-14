import { test, expect, settle, addVariantProductToCart } from './fixtures';

test.describe('Cart', () => {
  test('add to cart, update quantity, and remove', async ({ page }) => {
    await addVariantProductToCart(page, 'Cola');
    await addVariantProductToCart(page, 'Mango');

    await page.goto('/cart');
    await settle(page);
    const items = page.getByRole('region', { name: 'Shopping cart items' }).locator('article');
    await expect(items).toHaveCount(2);

    const firstItem = items.first();
    const qty = firstItem.locator('.ui-stepper-val');
    await expect(qty).toHaveText('1');
    await firstItem.getByRole('button', { name: /^Increase quantity of / }).click();
    await expect(qty).toHaveText('2');
    await firstItem.getByRole('button', { name: /^Decrease quantity of / }).click();
    await expect(qty).toHaveText('1');

    await firstItem.getByRole('button', { name: /^Remove .* from cart$/ }).click();
    await expect(items).toHaveCount(1);
    await items.first().getByRole('button', { name: /^Remove .* from cart$/ }).click();
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('iron-cart') ?? '[]').length)).toBe(0);
  });

  test('cart persists across reloads', async ({ page }) => {
    await addVariantProductToCart(page);
    await page.goto('/cart');
    await page.reload();
    await settle(page);
    await expect(page.getByRole('region', { name: 'Shopping cart items' }).locator('article')).toHaveCount(1);
  });
});

test.describe('Checkout (stops before payment)', () => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;

  test('anonymous checkout redirects to sign-in with returnUrl', async ({ page }) => {
    await addVariantProductToCart(page);
    await page.goto('/cart');
    await settle(page);
    await page.locator('aside.summary-card a[href="/checkout"]').click();
    await expect(page).toHaveURL(/\/sign-in\?returnUrl=%2Fcheckout/);
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
  });

  test('signed-in checkout form is fillable up to (not including) placing the order', async ({ page }) => {
    test.skip(!email || !password, 'Set E2E_EMAIL and E2E_PASSWORD (an existing test account) to run this.');

    await addVariantProductToCart(page);
    await page.goto('/sign-in?returnUrl=%2Fcheckout');
    await page.locator('input[type="email"]').fill(email!);
    await page.locator('input[type="password"]').fill(password!);
    await page.locator('form button[type="submit"]').click();
    await expect(page).toHaveURL(/\/checkout/);
    await settle(page);

    const form = page.locator('form#checkout-form');
    await form.locator('[formcontrolname="phone"]').fill('01000000000');
    await form.locator('[formcontrolname="firstName"]').fill('E2E');
    await form.locator('[formcontrolname="lastName"]').fill('Test');
    await form.locator('[formcontrolname="address"]').fill('1 Test Street');
    await form.locator('[formcontrolname="city"]').fill('Cairo');
    const gov = form.locator('select[formcontrolname="governorate"]');
    const firstOption = await gov.locator('option:not([value=""])').first().getAttribute('value');
    if (firstOption) await gov.selectOption(firstOption);

    const paymentGroup = page.getByRole('group', { name: 'Choose a payment method' });
    await paymentGroup.getByRole('button').first().click();
    await expect(paymentGroup.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');

    // Assert the submit button is ready, but NEVER click it: this suite must not create orders.
    const submit = page.locator('button[type="submit"]', { hasText: /place|order|confirm/i }).first();
    await expect(submit).toBeVisible();
    await expect(submit).toBeEnabled();
  });
});
