import { Injectable } from '@angular/core';
import { PostgrestClient } from '@supabase/postgrest-js';
import { GoTrueClient } from '@supabase/auth-js';
import type { StorageClient } from '@supabase/storage-js';
import type { FunctionsClient } from '@supabase/functions-js';
import { getRuntimeConfig } from './runtime-config';

/**
 * Slim Supabase client (perf-fixes step 4).
 *
 * `createClient()` from @supabase/supabase-js eagerly bundles Realtime (+ phoenix), Storage,
 * Functions and iceberg-js (~113 kB raw) into the initial chunk, although the storefront only
 * needs PostgREST + Auth. This class wires the same sub-clients supabase-js 2.x uses internally:
 *
 *   - PostgREST and Auth are created eagerly with the SAME options as createClient()
 *     (same `sb-<project-ref>-auth-token` storage key, so existing sessions keep working;
 *     autoRefreshToken / persistSession / detectSessionInUrl / implicit flow).
 *   - Every PostgREST / Storage / Functions request gets `apikey` + `Authorization: Bearer
 *     <session access token, else the publishable key>`, exactly like supabase-js' fetchWithAuth.
 *   - Storage and Functions are only used by the admin pages, so they are loaded on demand
 *     with dynamic import() and land in a lazy chunk.
 *   - Realtime is not used anywhere in the app and is not included.
 */
const CLIENT_INFO = 'supabase-js-slim/2.119.2';

const isNewApiKey = (key: string) => key.startsWith('sb_publishable_') || key.startsWith('sb_secret_');

export class StoreSupabaseClient {
  readonly auth: GoTrueClient;
  private readonly rest: PostgrestClient;
  private readonly baseUrl: URL;
  private storageClient?: Promise<StorageClient>;
  private functionsClient?: Promise<FunctionsClient>;

  constructor(
    supabaseUrl: string,
    private readonly supabaseKey: string,
  ) {
    if (!supabaseKey) throw new Error('supabaseKey is required.');
    this.baseUrl = new URL(supabaseUrl.endsWith('/') ? supabaseUrl : `${supabaseUrl}/`);
    const headers = { 'X-Client-Info': CLIENT_INFO };

    this.auth = new GoTrueClient({
      url: new URL('auth/v1', this.baseUrl).href,
      headers: { Authorization: `Bearer ${supabaseKey}`, apikey: supabaseKey, ...headers },
      storageKey: `sb-${this.baseUrl.hostname.split('.')[0]}-auth-token`,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
    });

    this.rest = new PostgrestClient(new URL('rest/v1', this.baseUrl).href, {
      headers,
      schema: 'public',
      fetch: this.fetchWithAuth(),
    });
  }

  /** Same signature as SupabaseClient.from(). */
  from: PostgrestClient['from'] = (relation: string) => this.rest.from(relation);

  /** Same signature as SupabaseClient.rpc(). */
  rpc: PostgrestClient['rpc'] = (fn, args, options) => this.rest.rpc(fn, args, options);

  /** Storage client, loaded on first use (admin only). */
  storage(): Promise<StorageClient> {
    this.storageClient ??= import('@supabase/storage-js').then(
      ({ StorageClient }) =>
        new StorageClient(new URL('storage/v1', this.baseUrl).href, { 'X-Client-Info': CLIENT_INFO }, this.fetchWithAuth()),
    );
    return this.storageClient;
  }

  /** Edge Functions client, loaded on first use (admin only). */
  functions(): Promise<FunctionsClient> {
    this.functionsClient ??= import('@supabase/functions-js').then(
      ({ FunctionsClient }) =>
        new FunctionsClient(new URL('functions/v1', this.baseUrl).href, {
          headers: { 'X-Client-Info': CLIENT_INFO },
          customFetch: this.fetchWithAuth({ omitApiKeyAsBearer: true }),
        }),
    );
    return this.functionsClient;
  }

  /** Mirrors supabase-js fetchWithAuth: apikey header + bearer = session token, else the key. */
  private fetchWithAuth(options: { omitApiKeyAsBearer?: boolean } = {}): typeof fetch {
    const allowKeyAsBearer = !(options.omitApiKeyAsBearer && isNewApiKey(this.supabaseKey));
    return async (input, init) => {
      const { data } = await this.auth.getSession();
      const token = data.session?.access_token ?? null;
      const headers = new Headers(init?.headers);
      if (!headers.has('apikey')) headers.set('apikey', this.supabaseKey);
      if (!headers.has('Authorization')) {
        const bearer = token ?? (allowKeyAsBearer ? this.supabaseKey : null);
        if (bearer) headers.set('Authorization', `Bearer ${bearer}`);
      }
      return fetch(input, { ...init, headers });
    };
  }
}

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: StoreSupabaseClient;

  constructor() {
    const config = getRuntimeConfig();
    this.client = new StoreSupabaseClient(config.supabaseUrl, config.supabasePublishableKey);
  }
}
