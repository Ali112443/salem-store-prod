import { describe, expect, it } from 'vitest';
import {
  ConsoleNotifier,
  TelegramNotifier,
  WhatsAppCloudNotifier,
  constantTimeEqual,
  createNotifierFromEnv,
  normalizeWhatsappNumber,
  type StockAlertRecord,
} from '../../../supabase/functions/notify-stock-alert/notifiers';
import { computeFixturePrice } from '../../../load-tests/fixtures.mjs';

const sampleAlert: StockAlertRecord = {
  id: 42,
  variant_id: 7,
  label: 'Iron Classic Tee (Black / M)',
  kind: 'low',
  stock_after: 2,
  threshold: 5,
  created_at: '2026-12-01T10:00:00.000Z',
  status: 'pending',
  attempts: 0,
  last_error: null,
  sent_at: null,
};

describe('Low-stock alert notifiers & load-test fixture pricing', () => {
  it('verifies webhook secrets in constant time and rejects empty/mismatched values', () => {
    expect(constantTimeEqual('sec_abc123', 'sec_abc123')).toBe(true);
    expect(constantTimeEqual('sec_abc123', 'sec_abc124')).toBe(false);
    expect(constantTimeEqual('short', 'longer_secret')).toBe(false);
    expect(constantTimeEqual('', 'sec_abc123')).toBe(false);
    expect(constantTimeEqual('sec_abc123', '')).toBe(false);
    expect(constantTimeEqual(null, 'sec_abc123')).toBe(false);
  });

  it('defaults NOTIFIER to TelegramNotifier and sends expected Bot API payload', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const env: Record<string, string> = {
      TELEGRAM_BOT_TOKEN: '12345:TEST_TOKEN',
      TELEGRAM_CHAT_ID: '-100999',
    };
    const notifier = createNotifierFromEnv((k) => env[k], fakeFetch);
    expect(notifier).toBeInstanceOf(TelegramNotifier);
    await notifier.send(sampleAlert);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.telegram.org/bot12345:TEST_TOKEN/sendMessage');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.chat_id).toBe('-100999');
    expect(body.text).toContain('[LOW STOCK] Iron Classic Tee (Black / M)');
  });

  it('sends Meta Graph API v23.0 UTILITY template payload for WhatsAppCloudNotifier', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 });
    }) as typeof fetch;

    const env: Record<string, string> = {
      NOTIFIER: 'whatsapp',
      WHATSAPP_TOKEN: 'EAAG_TEST_TOKEN',
      WHATSAPP_PHONE_NUMBER_ID: '10987654321',
      OWNER_WHATSAPP_NUMBER: '+20 100 123 4567',
    };
    const notifier = createNotifierFromEnv((k) => env[k], fakeFetch);
    expect(notifier).toBeInstanceOf(WhatsAppCloudNotifier);
    await notifier.send({ ...sampleAlert, kind: 'out', stock_after: 0 });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://graph.facebook.com/v23.0/10987654321/messages');
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer EAAG_TEST_TOKEN');
    expect(normalizeWhatsappNumber('01001234567')).toBe('201001234567');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body).toEqual({
      messaging_product: 'whatsapp',
      to: '201001234567',
      type: 'template',
      template: {
        name: 'low_stock_alert',
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'OUT OF STOCK' },
              { type: 'text', text: 'Iron Classic Tee (Black / M)' },
              { type: 'text', text: '0' },
              { type: 'text', text: '5' },
            ],
          },
        ],
      },
    });
  });

  it('supports ConsoleNotifier for dry-run tests', async () => {
    const notifier = createNotifierFromEnv((k) => (k === 'NOTIFIER' ? 'console' : undefined));
    expect(notifier).toBeInstanceOf(ConsoleNotifier);
    await expect(notifier.send(sampleAlert)).resolves.toBeUndefined();
  });

  it('computes dynamic load-test fixture price above min_order_total and below max_order_total', () => {
    // Staging setup: min_order_total=332, delivery_fee=50 -> >= 500
    expect(
      computeFixturePrice({ minOrderTotal: 332, maxOrderTotal: 100000, deliveryFee: 50, freeShippingThreshold: 1000 }),
    ).toBe(500);

    // Higher min_order_total=700, delivery_fee=60, free_shipping_threshold=750 -> stays safely above 700 even with free shipping
    const p = computeFixturePrice({ minOrderTotal: 700, maxOrderTotal: 5000, deliveryFee: 60, freeShippingThreshold: 750 });
    expect(p).toBeGreaterThanOrEqual(890);
    expect(p).toBeLessThanOrEqual(5000);
  });
});
