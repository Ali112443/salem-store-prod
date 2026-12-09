/**
 * Store contact details shared by the contact and policy pages.
 *
 * The WhatsApp number is the store's own number in international format with
 * digits only: no "+", no spaces. It is used when the number saved in the store
 * settings is empty or unusable.
 */
export const STORE_WHATSAPP_NUMBER = '201019113718';

/**
 * Contact email used when the store settings have no email saved.
 * Ali gave this address on 8 Dec 2026 and said it is temporary. To change it,
 * either edit this line or save the new address in the store settings
 * (contact_email) and the page will use that instead.
 */
export const STORE_CONTACT_EMAIL = 'emaraaali5@gmail.com';

/** Egyptian mobile numbers are saved locally (01xxxxxxxxx); wa.me needs the 20 prefix. */
export function normalizeWhatsappRecipient(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || /x{2,}/i.test(trimmed)) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10) return '';
  if (/^01[0125]\d{8}$/.test(digits)) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

/** Digits-only recipient for wa.me links, falling back to the store number. */
export function storeWhatsappDigits(raw: string | null | undefined): string {
  return normalizeWhatsappRecipient(raw) || STORE_WHATSAPP_NUMBER;
}

/** Human-readable number, e.g. +201019113718. */
export function storeWhatsappDisplay(raw: string | null | undefined): string {
  return `+${storeWhatsappDigits(raw)}`;
}

/** wa.me link with a prefilled message. */
export function storeWhatsappLink(raw: string | null | undefined, message: string): string {
  return `https://wa.me/${storeWhatsappDigits(raw)}?text=${encodeURIComponent(message)}`;
}

const PAYMENT_LABELS: Record<string, string> = {
  cash_on_delivery: 'cash on delivery',
  instapay: 'InstaPay',
  vodafone_cash: 'Vodafone Cash',
};

/** "Cash on delivery, InstaPay and Vodafone Cash" from the saved payment methods. */
export function paymentMethodsSentence(methods: readonly string[] | null | undefined): string {
  const labels = (methods ?? []).map((method) => PAYMENT_LABELS[method] ?? method);
  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}
