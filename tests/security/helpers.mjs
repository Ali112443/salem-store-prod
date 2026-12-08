import { createClient } from '@supabase/supabase-js';

export function loadStagingEnv() {
  const url = process.env.SUPABASE_URL?.trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY)?.trim();
  const stagingRef = process.env.STAGING_PROJECT_REF?.trim();
  const prodRef = process.env.PROD_PROJECT_REF?.trim();
  const c1Email = process.env.TEST_CUSTOMER1_EMAIL?.trim();
  const c1Pass = process.env.TEST_CUSTOMER1_PASSWORD;
  const c2Email = process.env.TEST_CUSTOMER2_EMAIL?.trim();
  const c2Pass = process.env.TEST_CUSTOMER2_PASSWORD;
  const adminEmail = process.env.TEST_ADMIN_EMAIL?.trim();
  const adminPass = process.env.TEST_ADMIN_PASSWORD;

  const missing = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!anonKey) missing.push('SUPABASE_ANON_KEY');
  if (!stagingRef) missing.push('STAGING_PROJECT_REF');
  if (!c1Email || !c1Pass) missing.push('TEST_CUSTOMER1_EMAIL / TEST_CUSTOMER1_PASSWORD');
  if (!c2Email || !c2Pass) missing.push('TEST_CUSTOMER2_EMAIL / TEST_CUSTOMER2_PASSWORD');
  if (!adminEmail || !adminPass) missing.push('TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD');

  if (missing.length) {
    console.error('Missing required STAGING environment variables:');
    for (const m of missing) console.error(`  - ${m}`);
    process.exit(1);
  }

  // Hard staging guard: refuse unless SUPABASE_URL matches STAGING_PROJECT_REF,
  // and refuse if PROD_PROJECT_REF is set and matches SUPABASE_URL.
  if (!url.includes(stagingRef)) {
    console.error('REFUSING TO RUN: SUPABASE_URL must match STAGING_PROJECT_REF.');
    process.exit(1);
  }
  if (prodRef && url.includes(prodRef)) {
    console.error('REFUSING TO RUN: SUPABASE_URL matches PROD_PROJECT_REF.');
    process.exit(1);
  }

  return { url, anonKey, stagingRef, c1Email, c1Pass, c2Email, c2Pass, adminEmail, adminPass };
}

export async function createRoleClients(env) {
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const anon = createClient(env.url, env.anonKey, opts);

  async function signIn(email, password, label) {
    const client = createClient(env.url, env.anonKey, opts);
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      throw new Error(`Failed to sign in ${label} (${email}): ${error?.message ?? 'no session'}`);
    }
    return { client, user: data.user, token: data.session.access_token };
  }

  const customer1 = await signIn(env.c1Email, env.c1Pass, 'customer1');
  const customer2 = await signIn(env.c2Email, env.c2Pass, 'customer2');
  const admin = await signIn(env.adminEmail, env.adminPass, 'admin');

  return { anon, customer1, customer2, admin };
}

export class ResultTracker {
  constructor() {
    this.rows = [];
  }

  record(category, name, passed, expected, actual) {
    this.rows.push({
      status: passed ? 'PASS' : 'FAIL',
      category,
      name,
      expected,
      actual: String(actual).slice(0, 140),
    });
    const icon = passed ? 'PASS' : 'FAIL';
    console.log(`[${icon}] ${category} :: ${name} | expected: ${expected} | actual: ${String(actual).slice(0, 120)}`);
  }

    async expectRlsError(category, name, fn) {
    const { error } = await fn();
    const ok = error?.code === '42501';
    this.record(category, name, ok, 'error 42501', error ? `${error.code} ${error.message}` : 'no error');
  }

  
  async expectNoRows(category, name, fn) {
    const { data, error } = await fn(); // لازم fn تنتهي بـ .select()
    const ok = !error && Array.isArray(data) && data.length === 0;
    this.record(category, name, ok, '0 rows, no error', error ? error.message : `${data?.length} rows`);
  }
  async expectRejected(category, name, fn, expected = 'rejected / error / 0 rows') {
    try {
      const res = await fn();
      if (res && typeof res === 'object' && 'error' in res && res.error) {
        this.record(category, name, true, expected, res.error.message || res.error.code || 'error');
        return;
      }
      if (res && typeof res === 'object' && 'data' in res && Array.isArray(res.data) && res.data.length === 0 && !res.error) {
        this.record(category, name, true, expected, '0 rows affected/returned');
        return;
      }
      this.record(category, name, false, expected, `unexpected success: ${JSON.stringify(res?.data ?? res).slice(0, 100)}`);
    } catch (err) {
      this.record(category, name, true, expected, err instanceof Error ? err.message : String(err));
    }
  }
  

  summary() {
    const passed = this.rows.filter((r) => r.status === 'PASS').length;
    const failed = this.rows.filter((r) => r.status === 'FAIL').length;
    console.log('\n================ SECURITY TEST SUMMARY ================');
    console.table(this.rows);
    console.log(`Total: ${this.rows.length} | PASS: ${passed} | FAIL: ${failed}`);
    return failed === 0;
  }
}
