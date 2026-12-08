import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

function parseEnvFile(filePath) {
  if (!existsSync(filePath)) return {};
  const raw = readFileSync(filePath, 'utf8');
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function loadStagingConfig() {
  const envFile = parseEnvFile(resolve(process.cwd(), '.env.staging'));
  const get = (k) => (process.env[k] ?? envFile[k] ?? '').trim();

  const url = get('SUPABASE_URL');
  const anonKey = get('SUPABASE_ANON_KEY') || get('SUPABASE_PUBLISHABLE_KEY');
  const serviceRoleKey = get('SUPABASE_SERVICE_ROLE_KEY');
  const stagingRef = get('STAGING_PROJECT_REF');
  const prodRef = get('PROD_PROJECT_REF');
  const testPassword = get('LOADTEST_USER_PASSWORD') || 'LoadTest!2026#Staging';

  const missing = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!anonKey) missing.push('SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY)');
  if (!serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!stagingRef) missing.push('STAGING_PROJECT_REF');

  if (missing.length) {
    console.error('Missing required .env.staging variables (never commit secrets):');
    for (const m of missing) console.error(`  - ${m}`);
    process.exit(1);
  }

  // Hard staging guard: refuse unless URL contains STAGING_PROJECT_REF, and refuse if PROD_PROJECT_REF matches.
  if (!url.includes(stagingRef)) {
    console.error('REFUSING TO RUN: SUPABASE_URL does not match STAGING_PROJECT_REF.');
    process.exit(1);
  }
  if (prodRef && url.includes(prodRef)) {
    console.error('REFUSING TO RUN: SUPABASE_URL matches PROD_PROJECT_REF. Load tests are STAGING ONLY.');
    process.exit(1);
  }

  return {
    url,
    anonKey,
    serviceRoleKey,
    stagingRef,
    testPassword,
    adminEmail: get('TEST_ADMIN_EMAIL'),
    adminPassword: get('TEST_ADMIN_PASSWORD'),
  };
}
