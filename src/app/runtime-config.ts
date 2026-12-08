import { environment } from '../environments/environment';

export interface RuntimeConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  demoMode?: boolean;
}

const PLACEHOLDER_PREFIX = 'REPLACE_WITH_';

let resolvedConfig: RuntimeConfig | null = null;
let configError: string | null = null;

function isConfiguredValue(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !value.trim().startsWith(PLACEHOLDER_PREFIX);
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    const parsed: unknown = JSON.parse(atob(padded));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function classifyKey(key: string): 'ok' | 'whitespace' | 'forbidden_secret' | 'malformed_jwt' {
  const trimmed = key.trim();
  if (!trimmed || /\s/.test(trimmed)) return 'whitespace';
  if (trimmed.toLowerCase().startsWith('sb_secret_')) return 'forbidden_secret';

  const parts = trimmed.split('.');
  const looksLikeJwt = parts.length === 3 || trimmed.toLowerCase().startsWith('ey');
  if (looksLikeJwt) {
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return 'malformed_jwt';
    const payload = decodeBase64UrlJson(parts[1]);
    if (!payload) return 'malformed_jwt';
    if (String(payload['role'] ?? '').trim().toLowerCase() === 'service_role') {
      return 'forbidden_secret';
    }
  }
  return 'ok';
}

export function isForbiddenSecretKey(key: string): boolean {
  return classifyKey(key) === 'forbidden_secret';
}

function isValidSupabaseUrl(url: string, requireHttps: boolean): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') return true;
    if (!requireHttps && parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function validateRuntimeConfig(
  raw: unknown,
  fallback: RuntimeConfig,
  options: { requireConfig?: boolean; requireHttps?: boolean } = {},
): { config: RuntimeConfig | null; error: string | null } {
  const requireConfig = options.requireConfig ?? false;
  const requireHttps = options.requireHttps ?? false;
  const candidate = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;

  const hasCandidatePair =
    candidate !== null &&
    isConfiguredValue(candidate['supabaseUrl']) &&
    isConfiguredValue(candidate['supabasePublishableKey']);

  let url = '';
  let key = '';

  if (hasCandidatePair) {
    url = String(candidate['supabaseUrl']).trim();
    key = String(candidate['supabasePublishableKey']).trim();
  } else if (
    !requireConfig &&
    isConfiguredValue(fallback.supabaseUrl) &&
    isConfiguredValue(fallback.supabasePublishableKey)
  ) {
    url = fallback.supabaseUrl.trim();
    key = fallback.supabasePublishableKey.trim();
  }

  if (!url || !key) {
    return {
      config: null,
      error: 'Store runtime configuration is missing. Provide /config/store.config.json with supabaseUrl and supabasePublishableKey.',
    };
  }

  const keyStatus = classifyKey(key);
  if (keyStatus === 'whitespace') {
    return {
      config: null,
      error: 'Invalid supabasePublishableKey in configuration: key must not contain whitespace.',
    };
  }
  if (keyStatus === 'forbidden_secret') {
    return {
      config: null,
      error: 'Forbidden privileged key detected in frontend configuration. Use only a public/publishable key.',
    };
  }
  if (keyStatus === 'malformed_jwt') {
    return {
      config: null,
      error: 'Invalid supabasePublishableKey in configuration: malformed JWT token.',
    };
  }

  if (!isValidSupabaseUrl(url, requireHttps)) {
    return {
      config: null,
      error: requireHttps
        ? 'Invalid supabaseUrl in configuration: HTTPS is required in production.'
        : 'Invalid supabaseUrl in configuration.',
    };
  }

  const resolved: RuntimeConfig = { supabaseUrl: url, supabasePublishableKey: key };
  if (candidate?.['demoMode'] === true) {
    resolved.demoMode = true;
  }
  return { config: resolved, error: null };
}

/**
 * Loads client-specific Supabase connection settings from `/config/store.config.json`
 * at runtime before Angular bootstraps.
 * In production, missing or invalid config fails closed instead of falling back to a dev DB.
 */
export async function loadRuntimeConfig(): Promise<RuntimeConfig | null> {
  const fallback: RuntimeConfig = {
    supabaseUrl: environment.supabaseUrl,
    supabasePublishableKey: environment.supabasePublishableKey,
  };
  let raw: unknown = null;
  try {
    const response = await fetch('/config/store.config.json', { cache: 'no-store' });
    if (response.ok) {
      raw = await response.json();
    }
  } catch {
    raw = null;
  }

  const result = validateRuntimeConfig(raw, fallback, {
    requireConfig: environment.production,
    requireHttps: environment.production,
  });
  resolvedConfig = result.config;
  configError = result.error;
  if (resolvedConfig && typeof document !== 'undefined') {
    try {
      const origin = new URL(resolvedConfig.supabaseUrl).origin;
      if (!document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
        const dns = document.createElement('link');
        dns.rel = 'dns-prefetch';
        dns.href = origin;
        const pre = document.createElement('link');
        pre.rel = 'preconnect';
        pre.href = origin;
        pre.crossOrigin = 'anonymous';
        document.head.append(dns, pre);
      }
    } catch {
      // Ignore malformed origin hints; validation already ran above.
    }
  }
  return resolvedConfig;
}

export function getRuntimeConfig(): RuntimeConfig {
  if (!resolvedConfig) {
    throw new Error(configError ?? 'Runtime configuration is not initialized.');
  }
  return resolvedConfig;
}

export function getRuntimeConfigError(): string | null {
  return configError;
}

export function isDemoMode(): boolean {
  return resolvedConfig?.demoMode === true;
}
