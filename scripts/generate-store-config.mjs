import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const OUTPUT_PATH = resolve(process.cwd(), 'public/config/store.config.json');
const PLACEHOLDER_PREFIX = 'REPLACE_WITH_';

function decodeBase64UrlJson(segment) {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function classifyKey(rawKey) {
  const trimmed = String(rawKey ?? '').trim();
  if (!trimmed || /\s/.test(trimmed)) return 'whitespace';
  if (trimmed.toLowerCase().startsWith('sb_secret_')) return 'forbidden_secret';

  const parts = trimmed.split('.');
  const looksLikeJwt = parts.length === 3 || trimmed.toLowerCase().startsWith('ey');
  if (looksLikeJwt) {
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return 'malformed_jwt';
    const payload = decodeBase64UrlJson(parts[1]);
    if (!payload) return 'malformed_jwt';
    if (String(payload.role ?? '').trim().toLowerCase() === 'service_role') {
      return 'forbidden_secret';
    }
  }
  return 'ok';
}

function containsForbiddenSecret(rawVal) {
  const trimmed = String(rawVal ?? '').trim();
  if (!trimmed) return false;
  return classifyKey(trimmed) === 'forbidden_secret';
}

function isValidSupabaseUrl(url, requireHttps) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') return true;
    if (
      !requireHttps &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function parseDemoMode(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return false;
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  throw new Error('[generate-store-config] Invalid DEMO_MODE value. Expected "true" or "false".');
}

function main() {
  const isCloudflare = Boolean(process.env.WORKERS_CI || process.env.CF_PAGES);
  const isVercel = Boolean(process.env.VERCEL);
  const isHostedCi = isVercel || isCloudflare || Boolean(process.env.CI);
  const platformName = isCloudflare ? 'Cloudflare' : isVercel ? 'Vercel' : 'CI';
  const rawUrl = (process.env.SUPABASE_URL ?? '').trim();
  const rawKey = (process.env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  const rawDemo = process.env.DEMO_MODE;

  // Always block secret/service_role keys in any checked variable, never printing values.
  for (const [varName, value] of [
    ['SUPABASE_URL', rawUrl],
    ['SUPABASE_PUBLISHABLE_KEY', rawKey],
    ['DEMO_MODE', rawDemo ?? ''],
  ]) {
    if (containsForbiddenSecret(value)) {
      console.error(
        `[generate-store-config] ERROR: Forbidden secret or service_role key detected in ${varName}. Only a public/publishable key is allowed in frontend config.`,
      );
      process.exit(1);
    }
  }

  const missingVars = [];
  if (!rawUrl || rawUrl.startsWith(PLACEHOLDER_PREFIX)) missingVars.push('SUPABASE_URL');
  if (!rawKey || rawKey.startsWith(PLACEHOLDER_PREFIX)) missingVars.push('SUPABASE_PUBLISHABLE_KEY');

  if (missingVars.length > 0) {
    if (isHostedCi) {
      console.error(
        `[generate-store-config] ERROR: Missing required ${platformName} environment variable(s): ${missingVars.join(', ')}. Set them in ${platformName} Project Settings -> Environment Variables before deploying.`,
      );
      process.exit(1);
    }

    if (existsSync(OUTPUT_PATH)) {
      // Local build with existing public/config/store.config.json: skip silently.
      return;
    }

    console.error(
      `[generate-store-config] ERROR: Missing ${missingVars.join(', ')} and ${OUTPUT_PATH} does not exist. Copy public/config/store.config.example.json to public/config/store.config.json or provide the environment variables.`,
    );
    process.exit(1);
  }

  const keyStatus = classifyKey(rawKey);
  if (keyStatus === 'whitespace') {
    console.error('[generate-store-config] ERROR: SUPABASE_PUBLISHABLE_KEY must not contain whitespace.');
    process.exit(1);
  }
  if (keyStatus === 'malformed_jwt') {
    console.error('[generate-store-config] ERROR: SUPABASE_PUBLISHABLE_KEY looks like a malformed JWT token.');
    process.exit(1);
  }

  if (!isValidSupabaseUrl(rawUrl, isHostedCi)) {
    console.error(
      isHostedCi
        ? `[generate-store-config] ERROR: SUPABASE_URL must be a valid https:// URL on ${platformName}.`
        : '[generate-store-config] ERROR: SUPABASE_URL must be a valid https:// (or localhost http://) URL.',
    );
    process.exit(1);
  }

  let demoMode = false;
  try {
    demoMode = parseDemoMode(rawDemo);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const config = {
    supabaseUrl: rawUrl,
    supabasePublishableKey: rawKey,
    demoMode,
  };

  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  console.log(`[generate-store-config] Generated public/config/store.config.json (demoMode=${demoMode}).`);
}

main();
