#!/usr/bin/env node
/**
 * Generates sitemap.xml (and sets the Sitemap: line in robots.txt) in the BUILD OUTPUT
 * (perf-fixes step 7c). Runs automatically as `postbuild` after `npm run build`.
 *
 * Why in the build output: nothing generated lands in the source tree, and /sitemap.xml becomes a
 * real static asset, so Cloudflare serves it instead of falling back to the SPA's index.html.
 *
 * Environment (same variables as scripts/generate-store-config.mjs):
 *   SITE_URL                   public origin, default https://salem-store-prod.emaraaali5.workers.dev
 *   SUPABASE_URL               https://<project-ref>.supabase.co
 *   SUPABASE_PUBLISHABLE_KEY   publishable (anon) key; only used to READ active product ids
 *   SITEMAP_OUT_DIR            default dist/ng-ecommerce/browser
 *
 * Never fails the build: if Supabase is unreachable or not configured, the sitemap still lists the
 * static pages and a warning is printed. Secret keys are refused.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = resolve(ROOT, process.env.SITEMAP_OUT_DIR ?? 'dist/ng-ecommerce/browser');
const SITE_URL = (process.env.SITE_URL ?? 'https://salem-store-prod.emaraaali5.workers.dev').trim().replace(/\/+$/, '');
const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const KEY = (process.env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();

/** Public, indexable routes (see src/app/app.routes.ts; robots.txt disallows the private ones). */
const STATIC_PAGES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/products', changefreq: 'daily', priority: '0.9' },
  { path: '/contact', changefreq: 'monthly', priority: '0.4' },
  { path: '/faqs', changefreq: 'monthly', priority: '0.4' },
  { path: '/shipping-policy', changefreq: 'yearly', priority: '0.3' },
  { path: '/returns-policy', changefreq: 'yearly', priority: '0.3' },
];

const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function isForbiddenKey(key) {
  if (key.toLowerCase().startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'service_role';
  } catch {
    return false;
  }
}

async function fetchActiveProductIds() {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL) || !KEY) {
    console.warn('[sitemap] SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY not set: static pages only.');
    return [];
  }
  if (isForbiddenKey(KEY)) throw new Error('[sitemap] Refusing to use a secret/service_role key.');
  const ids = [];
  const pageSize = 1000;
  for (let from = 0; from < 50_000; from += pageSize) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/products?select=id&active=eq.true&order=id.asc`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Range: `${from}-${from + pageSize - 1}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    for (const row of rows) if (Number.isSafeInteger(Number(row.id))) ids.push(Number(row.id));
    if (rows.length < pageSize) break;
  }
  return ids;
}

async function main() {
  if (!existsSync(OUT_DIR)) {
    console.warn(`[sitemap] ${OUT_DIR} does not exist (build output missing); skipping.`);
    return;
  }

  let productIds = [];
  try {
    productIds = await fetchActiveProductIds();
  } catch (error) {
    console.warn(`[sitemap] Could not load products (${error.message}); static pages only.`);
  }

  const urls = [
    ...STATIC_PAGES.map((p) => ({ loc: `${SITE_URL}${p.path}`, changefreq: p.changefreq, priority: p.priority })),
    ...productIds.map((id) => ({ loc: `${SITE_URL}/product/${id}`, changefreq: 'weekly', priority: '0.7' })),
  ];

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (u) =>
        `  <url><loc>${xmlEscape(u.loc)}</loc><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`,
    ),
    '</urlset>',
    '',
  ].join('\n');
  writeFileSync(resolve(OUT_DIR, 'sitemap.xml'), xml);

  // Keep robots.txt's Sitemap line in step with SITE_URL (e.g. after moving to a custom domain).
  const robotsPath = resolve(OUT_DIR, 'robots.txt');
  if (existsSync(robotsPath)) {
    const robots = readFileSync(robotsPath, 'utf8').replace(/^Sitemap:.*$/gim, '').trimEnd();
    writeFileSync(robotsPath, `${robots}\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  }

  console.log(`[sitemap] Wrote ${urls.length} URLs (${productIds.length} products) to ${resolve(OUT_DIR, 'sitemap.xml')}`);
}

await main();
