import { defineConfig } from '@playwright/test';

/**
 * Separate config for the DATA-WRITING concurrency test in ./concurrency.
 * Kept out of playwright.config.ts (testDir ./tests), so the default storefront suite,
 * which runs against production, can never pick it up.
 *
 *   npx playwright test -c concurrency.config.ts
 */
export default defineConfig({
  testDir: './concurrency',
  timeout: 120_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
});
