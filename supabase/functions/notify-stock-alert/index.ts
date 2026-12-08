import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  constantTimeEqual,
  createNotifierFromEnv,
  type StockAlertRecord,
} from './notifiers.ts';

const MAX_ATTEMPTS = 3;

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // Strip any accidental bearer/bot token fragments before persisting to last_error.
  return raw
    .replace(/bot[0-9]+:[A-Za-z0-9_-]+/g, 'bot[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 500);
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse(405, { ok: false, error: 'Method not allowed' });
  }

  const expectedSecret = (Deno.env.get('WEBHOOK_SECRET') ?? '').trim();
  if (expectedSecret.length < 32) {
    return jsonResponse(500, { ok: false, error: 'Webhook authentication is not configured securely' });
  }
  const providedSecret = req.headers.get('x-webhook-secret') ?? '';
  if (!constantTimeEqual(providedSecret, expectedSecret)) {
    return jsonResponse(401, { ok: false, error: 'Unauthorized' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(500, { ok: false, error: 'Missing Supabase service configuration' });
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { ok: false, error: 'Invalid JSON body' });
  }

  const record = (payload.record ?? payload) as Record<string, unknown>;
  const alertId = Number(record?.id ?? payload.alert_id);
  if (!Number.isSafeInteger(alertId) || alertId < 1) {
    return jsonResponse(400, { ok: false, error: 'Missing valid stock_alerts record id' });
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: alertRow, error: readErr } = await service
    .from('stock_alerts')
    .select('id, variant_id, label, kind, stock_after, threshold, created_at, status, attempts, last_error, sent_at')
    .eq('id', alertId)
    .maybeSingle();

  if (readErr) {
    return jsonResponse(500, { ok: false, error: 'Failed to load stock alert record' });
  }
  if (!alertRow) {
    return jsonResponse(404, { ok: false, error: 'Stock alert not found' });
  }

  const alert = alertRow as StockAlertRecord;

  // Idempotent on webhook re-delivery
  if (alert.status === 'sent') {
    return jsonResponse(200, { ok: true, skipped: 'already_sent', id: alert.id });
  }

  if (alert.attempts >= MAX_ATTEMPTS) {
    if (alert.status !== 'failed') {
      await service
        .from('stock_alerts')
        .update({ status: 'failed' })
        .eq('id', alert.id);
    }
    return jsonResponse(200, { ok: false, skipped: 'max_attempts_reached', id: alert.id });
  }

  const nextAttempts = alert.attempts + 1;
  try {
    const notifier = createNotifierFromEnv((key) => Deno.env.get(key));
    await notifier.send(alert);

    const sentAt = new Date().toISOString();
    const { error: updateErr } = await service
      .from('stock_alerts')
      .update({
        status: 'sent',
        attempts: nextAttempts,
        last_error: null,
        sent_at: sentAt,
      })
      .eq('id', alert.id);

    if (updateErr) {
      return jsonResponse(500, { ok: false, error: `Sent via ${notifier.name}, but status update failed` });
    }

    return jsonResponse(200, { ok: true, id: alert.id, notifier: notifier.name, status: 'sent' });
  } catch (err) {
    const cleanErr = sanitizeErrorMessage(err);
    const nextStatus = nextAttempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
    await service
      .from('stock_alerts')
      .update({
        status: nextStatus,
        attempts: nextAttempts,
        last_error: cleanErr,
      })
      .eq('id', alert.id);

    return jsonResponse(nextStatus === 'failed' ? 200 : 502, {
      ok: false,
      id: alert.id,
      status: nextStatus,
      attempts: nextAttempts,
      error: cleanErr,
    });
  }
});
