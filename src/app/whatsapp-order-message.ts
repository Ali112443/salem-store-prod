import { PaymentMethod } from './store-config.service';

/**
 * Maximum UTF-8 percent-encoded length for the `text` query parameter on `https://wa.me/<phone>?text=...`.
 * Keeps the complete URL safely under 4,096 bytes across mobile OS deep-link handlers and desktop browsers.
 *
 * Fallback when an order has a very large cart or long notes:
 *   1. Notes are shortened cleanly on whole Unicode code points (up to 140 characters + "…").
 *   2. If the cart still exceeds the limit, complete item lines are included up to the budget and
 *      remaining lines are summarized in one complete Arabic line referencing `publicCode`, while
 *      customer details, totals, payment method, and closing text are always preserved in full.
 */
export const MAX_WA_ENCODED_TEXT_LENGTH = 3600;

const ARABIC_GOVERNORATE_BY_CODE: Readonly<Record<string, { en: string; ar: string }>> = {
  cairo: { en: 'Cairo', ar: 'القاهرة' },
  giza: { en: 'Giza', ar: 'الجيزة' },
  alexandria: { en: 'Alexandria', ar: 'الإسكندرية' },
  qalyubia: { en: 'Qalyubia', ar: 'القليوبية' },
  'port-said': { en: 'Port Said', ar: 'بورسعيد' },
  suez: { en: 'Suez', ar: 'السويس' },
  ismailia: { en: 'Ismailia', ar: 'الإسماعيلية' },
  dakahlia: { en: 'Dakahlia', ar: 'الدقهلية' },
  sharqia: { en: 'Sharqia', ar: 'الشرقية' },
  'gharbia-tanta': { en: 'Gharbia - Tanta', ar: 'الغربية - طنطا' },
  'gharbia-el-mahalla': { en: 'Gharbia - El Mahalla El Kubra', ar: 'الغربية - المحلة الكبرى' },
  monufia: { en: 'Monufia', ar: 'المنوفية' },
  'kafr-el-sheikh': { en: 'Kafr El Sheikh', ar: 'كفر الشيخ' },
  beheira: { en: 'Beheira', ar: 'البحيرة' },
  damietta: { en: 'Damietta', ar: 'دمياط' },
  fayoum: { en: 'Fayoum', ar: 'الفيوم' },
  'beni-suef': { en: 'Beni Suef', ar: 'بني سويف' },
  minya: { en: 'Minya', ar: 'المنيا' },
  assiut: { en: 'Assiut', ar: 'أسيوط' },
  sohag: { en: 'Sohag', ar: 'سوهاج' },
  qena: { en: 'Qena', ar: 'قنا' },
  luxor: { en: 'Luxor', ar: 'الأقصر' },
  aswan: { en: 'Aswan', ar: 'أسوان' },
  'red-sea': { en: 'Red Sea', ar: 'البحر الأحمر' },
  'new-valley': { en: 'New Valley', ar: 'الوادي الجديد' },
  matrouh: { en: 'Matrouh', ar: 'مطروح' },
  'north-sinai': { en: 'North Sinai', ar: 'شمال سيناء' },
  'south-sinai': { en: 'South Sinai', ar: 'جنوب سيناء' },
};

export interface WhatsAppBundleComponent {
  readonly name: string;
  readonly size?: string | null;
  readonly quantity: number;
}

export interface WhatsAppOrderLineInput {
  readonly name: string;
  readonly size?: string | null;
  /** Visible flavor of the line, or null/empty for unflavored products. */
  readonly flavor?: string | null;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly bundleItems?: readonly WhatsAppBundleComponent[];
}

export interface WhatsAppOrderMessageInput {
  readonly storeName?: string | null;
  readonly publicCode: string;
  readonly customerFirstName: string;
  readonly customerLastName?: string | null;
  readonly phone: string;
  readonly areaCode?: string | null;
  readonly areaName?: string | null;
  readonly city?: string | null;
  readonly address: string;
  readonly notes?: string | null;
  readonly lines: readonly WhatsAppOrderLineInput[];
  readonly subtotal?: number | null;
  readonly discount?: number | null;
  readonly couponCode?: string | null;
  readonly shippingFee?: number | null;
  readonly total: number;
  readonly currencyCode?: string | null;
  readonly paymentMethod: PaymentMethod | string;
  readonly maxEncodedLength?: number;
}

export interface WhatsAppOrderLinkResult {
  readonly message: string;
  readonly url: string;
  readonly omittedItemsCount: number;
}

/** Converts Arabic-Indic (`٠-٩`) and Extended Arabic-Indic (`۰-۹`) digits to Western ASCII (`0-9`). */
export function toWesternDigits(input: string | number | null | undefined): string {
  const raw = String(input ?? '');
  return raw
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/** Formats a numeric monetary amount using Western digits (`0-9`) without locale digit substitution. */
export function formatWesternAmount(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

/** Maps ISO currency code to Arabic display unit (`EGP` -> `ج.م`). */
export function arabicCurrencyLabel(currencyCode: string | null | undefined): string {
  const normalized = (currencyCode ?? '').trim().toUpperCase();
  if (!normalized || normalized === 'EGP') return 'ج.م';
  return normalized;
}

/** Maps payment method identifier to standard Arabic wording. */
export function arabicPaymentMethodLabel(method: PaymentMethod | string | null | undefined): string {
  switch ((method ?? '').trim().toLowerCase()) {
    case 'instapay':
      return 'إنستاباي';
    case 'vodafone_cash':
      return 'فودافون كاش';
    case 'cash_on_delivery':
      return 'الدفع عند الاستلام';
    default:
      return 'غير محدد';
  }
}

/** Formats a scoop/package size in Arabic while preserving Western digits (`0-9`). */
export function formatArabicScoopSize(size: string | null | undefined): string {
  const cleaned = toWesternDigits((size ?? '').trim());
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return `${cleaned} سكوب`;
  }
  const scoopMatch = cleaned.match(/^(\d+)\s*scoops?$/i);
  if (scoopMatch) {
    return `${scoopMatch[1]} سكوب`;
  }
  return cleaned;
}

/** Resolves an area code/name into Arabic when matching a standard Egyptian governorate, or keeps custom admin names. */
export function resolveArabicAreaName(
  areaCode: string | null | undefined,
  areaName: string | null | undefined,
): string {
  const code = (areaCode ?? '').trim().toLowerCase();
  const rawName = (areaName ?? '').trim();
  const known = code ? ARABIC_GOVERNORATE_BY_CODE[code] : undefined;

  if (rawName) {
    // If the admin entered custom Arabic text or renamed the area beyond the default English label, honor it.
    if (/[\u0600-\u06FF]/.test(rawName)) return rawName;
    if (known && rawName.toLowerCase() === known.en.toLowerCase()) return known.ar;
    // Also check if rawName matches any known default English governorate name directly.
    for (const entry of Object.values(ARABIC_GOVERNORATE_BY_CODE)) {
      if (entry.en.toLowerCase() === rawName.toLowerCase()) return entry.ar;
    }
    return rawName;
  }

  if (known) return known.ar;
  return code;
}

/** Normalizes a recipient WhatsApp phone number to international digits without `+` or `00`. */
export function normalizeWhatsappRecipient(raw: string | null | undefined): string {
  const trimmed = toWesternDigits(raw ?? '').trim();
  if (!trimmed || /x{2,}/i.test(trimmed)) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10) return '';
  if (/^01[0125]\d{8}$/.test(digits)) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

function sliceCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars).join('').trimEnd()}…`;
}

function sanitizeSingleLine(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function formatLineBlock(line: WhatsAppOrderLineInput, currency: string): string {
  const qty = Math.max(1, Math.round(Number(line.quantity) || 1));
  const name = sanitizeSingleLine(line.name) || 'منتج';
  const scoop = formatArabicScoopSize(line.size);
  const lineTotal = formatWesternAmount(Number(line.unitPrice || 0) * qty);
  const sizeSegment = scoop ? ` | الحجم: ${scoop}` : '';
  const flavor = sanitizeSingleLine(line.flavor);
  const flavorSegment = flavor ? ` | النكهة: ${flavor}` : '';
  // Starts with Arabic "عدد" so WhatsApp's bidirectional algorithm sets RTL paragraph direction cleanly.
  const mainLine = `• عدد ${qty} × ${name}${sizeSegment}${flavorSegment} — ${lineTotal} ${currency}`;

  if (!line.bundleItems?.length) {
    return mainLine;
  }

  const subLines = line.bundleItems.map((sub) => {
    const subQty = Math.max(1, Math.round(Number(sub.quantity) || 1));
    const subName = sanitizeSingleLine(sub.name) || 'منتج';
    const subScoop = formatArabicScoopSize(sub.size);
    return `  - يشمل: عدد ${subQty} × ${subName}${subScoop ? ` (${subScoop})` : ''}`;
  });

  return [mainLine, ...subLines].join('\n');
}

function assembleArabicMessage(
  input: WhatsAppOrderMessageInput,
  itemBlocks: readonly string[],
  notesText: string,
  omittedItemsCount: number,
): string {
  const storeName = sanitizeSingleLine(input.storeName) || 'DR. Salem Store';
  const publicCode = sanitizeSingleLine(toWesternDigits(input.publicCode)) || '—';
  const customerName = [
    sanitizeSingleLine(input.customerFirstName),
    sanitizeSingleLine(input.customerLastName),
  ]
    .filter(Boolean)
    .join(' ');
  const phone = sanitizeSingleLine(toWesternDigits(input.phone));
  const areaLabel = resolveArabicAreaName(input.areaCode, input.areaName);
  const fullAddress = [sanitizeSingleLine(input.city), sanitizeSingleLine(input.address)]
    .filter(Boolean)
    .join('، ');
  const currency = arabicCurrencyLabel(input.currencyCode);

  const computedSubtotal = input.lines.reduce(
    (sum, item) => sum + Number(item.unitPrice || 0) * Math.max(1, Math.round(Number(item.quantity) || 1)),
    0,
  );
  const subtotal =
    input.subtotal !== null && input.subtotal !== undefined && Number.isFinite(Number(input.subtotal))
      ? Number(input.subtotal)
      : computedSubtotal;

  const discount =
    input.discount !== null && input.discount !== undefined && Number.isFinite(Number(input.discount))
      ? Number(input.discount)
      : 0;
  const couponCode = sanitizeSingleLine(input.couponCode).toUpperCase();

  const sections: string[] = [
    `📦 طلب جديد — ${storeName}`,
    `رقم الطلب: ${publicCode}`,
    '',
    '👤 بيانات العميل والتوصيل:',
    `العميل: ${customerName || '—'}`,
    `الهاتف: ${phone || '—'}`,
  ];

  if (areaLabel) {
    sections.push(`المحافظة / المنطقة: ${areaLabel}`);
  }
  if (fullAddress) {
    sections.push(`العنوان: ${fullAddress}`);
  }
  if (notesText) {
    sections.push(`ملاحظات: ${notesText}`);
  }

  sections.push('', '🛒 تفاصيل المنتجات:');
  for (const block of itemBlocks) {
    sections.push(block);
  }
  if (omittedItemsCount > 0) {
    sections.push(
      `• بالإضافة إلى ${omittedItemsCount} أصناف أخرى مسجلة في الطلب رقم ${publicCode}`,
    );
  }

  sections.push('', '💳 ملخص الحساب والدفع:');
  sections.push(`المجموع الفرعي: ${formatWesternAmount(subtotal)} ${currency}`);

  if (discount > 0) {
    const couponTag = couponCode ? ` (كود: ${couponCode})` : '';
    sections.push(`الخصم${couponTag}: -${formatWesternAmount(discount)} ${currency}`);
  } else if (couponCode) {
    sections.push(`كود الخصم: ${couponCode}`);
  }

  if (input.shippingFee !== null && input.shippingFee !== undefined && Number.isFinite(Number(input.shippingFee))) {
    const fee = Number(input.shippingFee);
    sections.push(
      fee === 0
        ? `مصاريف الشحن: 0 ${currency} (مجاني)`
        : `مصاريف الشحن: ${formatWesternAmount(fee)} ${currency}`,
    );
  }

  sections.push(`الإجمالي المستحق: ${formatWesternAmount(input.total)} ${currency}`);
  sections.push(`طريقة الدفع: ${arabicPaymentMethodLabel(input.paymentMethod)}`);
  sections.push('', `شكراً لثقتكم في ${storeName} — يرجى مراجعة الطلب وتأكيده.`);

  return sections.join('\n');
}

/**
 * Builds the Arabic WhatsApp order message for the store admin, enforcing Western digits,
 * PII hygiene (never includes user IDs, internal database IDs, or email addresses),
 * and safe `wa.me` encoded length bounds.
 */
export function buildArabicOrderWhatsAppMessage(
  input: WhatsAppOrderMessageInput,
): { readonly message: string; readonly omittedItemsCount: number } {
  const maxEncoded = Math.max(800, input.maxEncodedLength ?? MAX_WA_ENCODED_TEXT_LENGTH);
  const currency = arabicCurrencyLabel(input.currencyCode);
  const allBlocks = input.lines.map((line) => formatLineBlock(line, currency));
  const fullNotes = sanitizeSingleLine(input.notes);

  const fullMessage = assembleArabicMessage(input, allBlocks, fullNotes, 0);
  if (encodeURIComponent(fullMessage).length <= maxEncoded) {
    return { message: fullMessage, omittedItemsCount: 0 };
  }

  // Fallback 1: shorten overly long customer notes on whole Unicode code points first.
  const compactNotes = fullNotes ? sliceCodePoints(fullNotes, 140) : '';
  const compactNotesMessage = assembleArabicMessage(input, allBlocks, compactNotes, 0);
  if (encodeURIComponent(compactNotesMessage).length <= maxEncoded) {
    return { message: compactNotesMessage, omittedItemsCount: 0 };
  }

  // Fallback 2: include as many complete item blocks as fit and summarize remaining count cleanly.
  for (let keep = allBlocks.length - 1; keep >= 1; keep -= 1) {
    const omitted = allBlocks.length - keep;
    const candidate = assembleArabicMessage(input, allBlocks.slice(0, keep), compactNotes, omitted);
    if (encodeURIComponent(candidate).length <= maxEncoded) {
      return { message: candidate, omittedItemsCount: omitted };
    }
  }

  const minimal = assembleArabicMessage(
    input,
    [],
    sliceCodePoints(compactNotes, 60),
    allBlocks.length,
  );
  return { message: minimal, omittedItemsCount: allBlocks.length };
}

/** Builds both the Arabic message and a properly encoded `https://wa.me/<digits>?text=...` URL. */
export function buildOrderWhatsAppLink(
  recipientRaw: string | null | undefined,
  input: WhatsAppOrderMessageInput,
): WhatsAppOrderLinkResult | null {
  const recipient = normalizeWhatsappRecipient(recipientRaw);
  if (!recipient) return null;
  const { message, omittedItemsCount } = buildArabicOrderWhatsAppMessage(input);
  const url = `https://wa.me/${recipient}?text=${encodeURIComponent(message)}`;
  return { message, url, omittedItemsCount };
}
