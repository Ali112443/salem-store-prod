import { defineConfig, devices } from '@playwright/test';

/**
 * E2E suite for the live storefront.
 *
 *   cd e2e && npm install && npx playwright test
 *
 * Env:
 *   BASE_URL       defaults to the production workers.dev URL
 *   PW_CHANNEL     browser channel; defaults to the locally installed Chrome ("chrome").
 *                  Set PW_CHANNEL= (empty) to use Playwright's bundled Chromium
 *                  (requires `npx playwright install chromium`).
 *   E2E_EMAIL / E2E_PASSWORD
 *                  optional existing test account. When set, the checkout spec signs in
 *                  and fills the form up to (NOT including) placing the order.
 *
 * The suite is read-only: it only touches localStorage (cart) and never submits an order.
 */
const baseURL = process.env.BASE_URL ?? 'https://salem-store-prod.emaraaali5.workers.dev';
const channel = process.env.PW_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  // Keep production traffic gentle: this is a functional suite, not a load test.
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(channel ? { channel } : {}),
  },
  projects: [
    {
      name: 'desktop-chrome',
      testIgnore: /mobile\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], ...(channel ? { channel } : {}) },
    },
    {
      name: 'mobile-chrome',
      testMatch: /mobile\.spec\.ts/,
      use: { ...devices['Pixel 7'], ...(channel ? { channel } : {}) },
    },
  ],
});
