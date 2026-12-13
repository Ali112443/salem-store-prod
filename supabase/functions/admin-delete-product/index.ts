import { createClient } from 'npm:@supabase/supabase-js@2';

/**
 * Deletes one product for the admin CMS.
 *
 * 1. Runs public.admin_delete_product as the signed-in admin. That function
 *    checks orders and deletes the variants, then the product, in one
 *    transaction.
 * 2. After it commits, removes the product's and variants' images from the
 *    product-images bucket (only images nothing else still uses).
 *
 * Every call uses the caller's own JWT, so RLS and is_admin() decide what is
 * allowed. No service_role key is used.
 */

const BUCKET = 'product-images';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed' });

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json(401, { ok: false, error: 'Sign in as an admin to delete products.' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!supabaseUrl || !anonKey) {
    return json(500, { ok: false, error: 'Missing Supabase configuration' });
  }

  let productId: number;
  try {
    const body = (await req.json()) as { product_id?: unknown };
    productId = Number(body?.product_id);
  } catch {
    return json(400, { ok: false, error: 'Invalid JSON body' });
  }
  if (!Number.isSafeInteger(productId) || productId < 1) {
    return json(400, { ok: false, error: 'Missing a valid product_id' });
  }

  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.rpc('admin_delete_product', { p_product_id: productId });

  if (error) {
    const message = error.message ?? '';
    const inOrders = /^PRODUCT_IN_ORDERS:(\d+)/.exec(message);
    if (inOrders) {
      const count = Number(inOrders[1]);
      return json(409, {
        ok: false,
        code: 'PRODUCT_IN_ORDERS',
        order_count: count,
        error: `This supplement is in ${count} ${count === 1 ? 'order' : 'orders'}, so it cannot be deleted. Hide it instead.`,
      });
    }
    if (message.includes('PRODUCT_NOT_FOUND')) {
      return json(404, { ok: false, code: 'PRODUCT_NOT_FOUND', error: 'Supplement not found. It may already be deleted.' });
    }
    if (error.code === '42501') {
      return json(403, { ok: false, code: 'FORBIDDEN', error: 'Only admins can delete products.' });
    }
    return json(500, { ok: false, error: 'Could not delete the supplement. Nothing was changed.' });
  }

  const result = (data ?? {}) as { deleted_variants?: number; image_paths?: string[] };
  const paths = (result.image_paths ?? []).filter((p) => typeof p === 'string' && p.length > 0);

  // The rows are already gone; a storage failure only leaves unused files behind.
  let imagesRemoved = 0;
  let storageWarning: string | null = null;
  if (paths.length) {
    const { data: removed, error: storageError } = await client.storage.from(BUCKET).remove(paths);
    if (storageError) {
      storageWarning = 'The supplement was deleted, but its images could not be removed from storage.';
    } else {
      imagesRemoved = removed?.length ?? 0;
    }
  }

  return json(200, {
    ok: true,
    product_id: productId,
    deleted_variants: result.deleted_variants ?? 0,
    images_removed: imagesRemoved,
    storage_warning: storageWarning,
  });
});
