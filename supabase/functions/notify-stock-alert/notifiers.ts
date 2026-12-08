export interface StockAlertRecord {
  id: number;
  variant_id: number | null;
  label: string;
  kind: 'low' | 'out';
  stock_after: number;
  threshold: number;
  created_at: string;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
}

export interface StockAlertNotifier {
  readonly name: string;
  send(alert: StockAlertRecord): Promise<void>;
}

/**
 * Constant-time UTF-8 string comparison for webhook shared secret verification.
 * Returns false immediately only if either input is empty; otherwise compares all bytes in constant time.
 */
export function constantTimeEqual(received: string | null | undefined, expected: string | null | undefined): boolean {
  if (!received || !expected) return false;
  const enc = new TextEncoder();
  const a = enc.encode(received);
  const b = enc.encode(expected);
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function formatAlertText(alert: StockAlertRecord): string {
  const headline = alert.kind === 'out' ? 'OUT OF STOCK' : 'LOW STOCK';
  return [
    `[${headline}] ${alert.label}`,
    `Stock remaining: ${alert.stock_after} (threshold: ${alert.threshold})`,
    `Alert #${alert.id} · ${alert.created_at}`,
  ].join('\n');
}

export class ConsoleNotifier implements StockAlertNotifier {
  readonly name = 'console';
  async send(alert: StockAlertRecord): Promise<void> {
    console.log(`[notify-stock-alert][console] ${formatAlertText(alert).replace(/\n/g, ' | ')}`);
  }
}

export class TelegramNotifier implements StockAlertNotifier {
  readonly name = 'telegram';
  constructor(
    private readonly botToken: string,
    private readonly chatId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    if (!botToken.trim() || !chatId.trim()) {
      throw new Error('TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required for TelegramNotifier');
    }
  }

  async send(alert: StockAlertRecord): Promise<void> {
    const res = await this.fetchImpl(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: this.chatId,
        text: formatAlertText(alert),
        disable_web_page_preview: true,
      }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) {
      const description = typeof body?.description === 'string' ? body.description : `HTTP ${res.status}`;
      throw new Error(`Telegram API error: ${description}`);
    }
  }
}

export function normalizeWhatsappNumber(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  // Convert Egyptian local mobile format (01XXXXXXXXX -> 201XXXXXXXXX) and 00-prefixed international numbers
  if (/^01[0125]\d{8}$/.test(digits)) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

/**
 * Meta WhatsApp Cloud API notifier using an approved UTILITY message template.
 * Verified against Meta Graph API v23.0 POST /{Phone-Number-ID}/messages payload specification.
 * Default template `low_stock_alert` (en_US) expects 4 body text parameters:
 *   {{1}} = alert kind ("LOW STOCK" | "OUT OF STOCK")
 *   {{2}} = item label ("Product (Color / Size)")
 *   {{3}} = stock_after
 *   {{4}} = threshold
 */
export class WhatsAppCloudNotifier implements StockAlertNotifier {
  readonly name = 'whatsapp';
  private readonly recipientDigits: string;

  constructor(
    private readonly accessToken: string,
    private readonly phoneNumberId: string,
    ownerWhatsappNumber: string,
    private readonly options: {
      apiVersion?: string;
      templateName?: string;
      languageCode?: string;
      fetchImpl?: typeof fetch;
    } = {},
  ) {
    this.recipientDigits = normalizeWhatsappNumber(ownerWhatsappNumber);
    if (!accessToken.trim() || !phoneNumberId.trim() || this.recipientDigits.length < 8) {
      throw new Error(
        'WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, and a valid international OWNER_WHATSAPP_NUMBER are required',
      );
    }
  }

  async send(alert: StockAlertRecord): Promise<void> {
    const apiVersion = this.options.apiVersion || 'v23.0';
    const templateName = this.options.templateName || 'low_stock_alert';
    const languageCode = this.options.languageCode || 'en_US';
    const fetchFn = this.options.fetchImpl ?? fetch;

    const payload = {
      messaging_product: 'whatsapp',
      to: this.recipientDigits,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: alert.kind === 'out' ? 'OUT OF STOCK' : 'LOW STOCK' },
              { type: 'text', text: alert.label },
              { type: 'text', text: String(alert.stock_after) },
              { type: 'text', text: String(alert.threshold) },
            ],
          },
        ],
      },
    };

    const res = await fetchFn(
      `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(this.phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
    );

    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const metaCode = body?.error?.code ? ` (code ${body.error.code})` : '';
      const metaType = body?.error?.type ? ` ${body.error.type}` : '';
      throw new Error(`WhatsApp Cloud API HTTP ${res.status}${metaType}${metaCode}`);
    }
  }
}

export function createNotifierFromEnv(
  getEnv: (key: string) => string | undefined,
  fetchImpl: typeof fetch = fetch,
): StockAlertNotifier {
  const kind = (getEnv('NOTIFIER') ?? 'telegram').trim().toLowerCase();
  if (kind === 'telegram' || kind === '') {
    return new TelegramNotifier(
      getEnv('TELEGRAM_BOT_TOKEN') ?? '',
      getEnv('TELEGRAM_CHAT_ID') ?? '',
      fetchImpl,
    );
  }
  if (kind === 'whatsapp') {
    return new WhatsAppCloudNotifier(
      getEnv('WHATSAPP_TOKEN') ?? '',
      getEnv('WHATSAPP_PHONE_NUMBER_ID') ?? '',
      getEnv('OWNER_WHATSAPP_NUMBER') ?? '',
      {
        apiVersion: getEnv('WHATSAPP_GRAPH_VERSION') || 'v23.0',
        templateName: getEnv('WHATSAPP_TEMPLATE_NAME') || 'low_stock_alert',
        languageCode: getEnv('WHATSAPP_TEMPLATE_LANG') || 'en_US',
        fetchImpl,
      },
    );
  }
  if (kind === 'console') {
    return new ConsoleNotifier();
  }
  throw new Error(`Unsupported NOTIFIER="${kind}". Expected "telegram", "whatsapp", or "console".`);
}
