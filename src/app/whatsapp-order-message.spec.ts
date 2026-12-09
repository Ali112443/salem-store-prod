import { describe, expect, it } from 'vitest';
import {
  arabicCurrencyLabel,
  arabicPaymentMethodLabel,
  buildArabicOrderWhatsAppMessage,
  buildOrderWhatsAppLink,
  formatArabicScoopSize,
  MAX_WA_ENCODED_TEXT_LENGTH,
  normalizeWhatsappRecipient,
  resolveArabicAreaName,
  toWesternDigits,
  WhatsAppOrderMessageInput,
} from './whatsapp-order-message';

describe('Arabic WhatsApp order message builder', () => {
  const sampleOrder: WhatsAppOrderMessageInput = {
    storeName: 'DR. Salem Store',
    publicCode: 'K7M4P9X2',
    customerFirstName: 'أحمد',
    customerLastName: 'محمود',
    phone: '+20 100 456 7890',
    areaCode: 'gharbia-tanta',
    areaName: 'Gharbia - Tanta',
    city: 'طنطا',
    address: 'شارع البحر، برج النور، الدور 4',
    notes: 'الاتصال قبل الوصول بنصف ساعة',
    lines: [
      {
        name: 'Evolve Whey Protein Concentrate',
        size: '30',
        quantity: 1,
        unitPrice: 2300,
      },
      {
        name: 'Tractor Nutrition Creatine & Citrulline Stack',
        size: '',
        quantity: 1,
        unitPrice: 1199,
        bundleItems: [
          { name: 'Tractor Nutrition Citrulline Malate', size: '80', quantity: 1 },
          { name: 'Tractor Nutrition Creatine', size: '80', quantity: 1 },
        ],
      },
    ],
    subtotal: 3499,
    discount: 350,
    couponCode: 'SALEM10',
    shippingFee: 65,
    total: 3214,
    currencyCode: 'EGP',
    paymentMethod: 'instapay',
  };

  it('builds a complete, polite Arabic order message with Western digits, coupon, shipping, bundle items, and ج.م currency', () => {
    const { message, omittedItemsCount } = buildArabicOrderWhatsAppMessage(sampleOrder);
    expect(omittedItemsCount).toBe(0);

    // Header & public order code
    expect(message).toContain('📦 طلب جديد — DR. Salem Store');
    expect(message).toContain('رقم الطلب: K7M4P9X2');

    // Customer & shipping details (Arabic governorate name resolved from code)
    expect(message).toContain('العميل: أحمد محمود');
    expect(message).toContain('الهاتف: +20 100 456 7890');
    expect(message).toContain('المحافظة / المنطقة: الغربية - طنطا');
    expect(message).toContain('العنوان: طنطا، شارع البحر، برج النور، الدور 4');
    expect(message).toContain('ملاحظات: الاتصال قبل الوصول بنصف ساعة');

    // Product lines & nested bundle components
    expect(message).toContain(
      '• عدد 1 × Evolve Whey Protein Concentrate | الحجم: 30 سكوب — 2300 ج.م',
    );
    expect(message).toContain(
      '• عدد 1 × Tractor Nutrition Creatine & Citrulline Stack — 1199 ج.م',
    );
    expect(message).toContain('  - يشمل: عدد 1 × Tractor Nutrition Citrulline Malate (80 سكوب)');
    expect(message).toContain('  - يشمل: عدد 1 × Tractor Nutrition Creatine (80 سكوب)');

    // Totals, coupon, shipping, total, payment method, and closing
    expect(message).toContain('المجموع الفرعي: 3499 ج.م');
    expect(message).toContain('الخصم (كود: SALEM10): -350 ج.م');
    expect(message).toContain('مصاريف الشحن: 65 ج.م');
    expect(message).toContain('الإجمالي المستحق: 3214 ج.م');
    expect(message).toContain('طريقة الدفع: إنستاباي');
    expect(message).toContain('شكراً لثقتكم في DR. Salem Store');

    // Strictly Western digits (zero Arabic-Indic digits ٠-٩)
    expect(message).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/);
  });

  it('renders all three payment methods in Arabic and preserves non-EGP ISO currencies', () => {
    expect(arabicPaymentMethodLabel('instapay')).toBe('إنستاباي');
    expect(arabicPaymentMethodLabel('vodafone_cash')).toBe('فودافون كاش');
    expect(arabicPaymentMethodLabel('cash_on_delivery')).toBe('الدفع عند الاستلام');

    expect(arabicCurrencyLabel('EGP')).toBe('ج.م');
    expect(arabicCurrencyLabel('egp')).toBe('ج.م');
    expect(arabicCurrencyLabel('')).toBe('ج.م');
    expect(arabicCurrencyLabel('SAR')).toBe('SAR');

    const vodafoneMsg = buildArabicOrderWhatsAppMessage({
      ...sampleOrder,
      paymentMethod: 'vodafone_cash',
    }).message;
    expect(vodafoneMsg).toContain('طريقة الدفع: فودافون كاش');

    const codMsg = buildArabicOrderWhatsAppMessage({
      ...sampleOrder,
      paymentMethod: 'cash_on_delivery',
      currencyCode: 'SAR',
      shippingFee: 0,
    }).message;
    expect(codMsg).toContain('طريقة الدفع: الدفع عند الاستلام');
    expect(codMsg).toContain('مصاريف الشحن: 0 SAR (مجاني)');
    expect(codMsg).toContain('الإجمالي المستحق: 3214 SAR');
  });

  it('omits optional fields cleanly when absent and never leaks emails, user IDs, or internal IDs', () => {
    const minimalOrder: WhatsAppOrderMessageInput = {
      publicCode: 'ABCD2345',
      customerFirstName: 'عمر',
      customerLastName: '',
      phone: '٠١٠١٢٣٤٥٦٧٨', // Arabic-Indic input converted to Western digits
      areaCode: 'cairo',
      areaName: 'Cairo',
      city: '',
      address: '12 شارع التحرير',
      notes: '   ',
      lines: [
        {
          name: 'Pureganic Creatine',
          size: '60 Scoops',
          quantity: 2,
          unitPrice: 600,
        },
      ],
      subtotal: null,
      discount: 0,
      couponCode: null,
      shippingFee: 0,
      total: 1200,
      currencyCode: 'EGP',
      paymentMethod: 'cash_on_delivery',
    };

    const { message } = buildArabicOrderWhatsAppMessage(minimalOrder);
    expect(message).toContain('العميل: عمر');
    expect(message).toContain('الهاتف: 01012345678');
    expect(message).toContain('المحافظة / المنطقة: القاهرة');
    expect(message).toContain('العنوان: 12 شارع التحرير');
    expect(message).toContain('• عدد 2 × Pureganic Creatine | الحجم: 60 سكوب — 1200 ج.م');
    expect(message).toContain('المجموع الفرعي: 1200 ج.م');
    expect(message).toContain('مصاريف الشحن: 0 ج.م (مجاني)');
    expect(message).not.toContain('ملاحظات:');
    expect(message).not.toContain('الخصم');
    expect(message).not.toContain('@');
    expect(message).not.toMatch(/email|user_id|variant_id/i);
  });

  it('encodes wa.me links safely and applies a clean item-summary fallback for oversized carts without breaking Arabic UTF-8', () => {
    const largeLines = Array.from({ length: 45 }, (_, idx) => ({
      name: `Tractor Nutrition Creatine Monohydrate Formula #${idx + 1}`,
      size: '80',
      quantity: 1,
      unitPrice: 600,
    }));

    const link = buildOrderWhatsAppLink('01019113718', {
      ...sampleOrder,
      notes: 'يرجى التأكد من تغليف العبوات جيداً '.repeat(15),
      lines: largeLines,
      subtotal: 27000,
      discount: 0,
      couponCode: null,
      shippingFee: 0,
      total: 27000,
    });

    expect(link).not.toBeNull();
    expect(link!.url.startsWith('https://wa.me/201019113718?text=')).toBe(true);
    const encodedPart = link!.url.split('?text=')[1];
    expect(encodedPart.length).toBeLessThanOrEqual(MAX_WA_ENCODED_TEXT_LENGTH);
    expect(link!.omittedItemsCount).toBeGreaterThan(0);

    // Decoding round-trips cleanly with zero malformed UTF-8 sequences and keeps totals intact
    const decoded = decodeURIComponent(encodedPart);
    expect(decoded).toBe(link!.message);
    expect(decoded).toContain('رقم الطلب: K7M4P9X2');
    expect(decoded).toContain('أصناف أخرى مسجلة في الطلب رقم K7M4P9X2');
    expect(decoded).toContain('الإجمالي المستحق: 27000 ج.م');
    expect(decoded).toContain('طريقة الدفع: إنستاباي');
  });

  it('normalizes Egyptian and international WhatsApp recipient numbers and helper conversions', () => {
    expect(normalizeWhatsappRecipient('01019113718')).toBe('201019113718');
    expect(normalizeWhatsappRecipient('0020 101 911 3718')).toBe('201019113718');
    expect(normalizeWhatsappRecipient('2010XXXXXXXX')).toBe('');
    expect(toWesternDigits('٦٠٠')).toBe('600');
    expect(formatArabicScoopSize('30')).toBe('30 سكوب');
    expect(resolveArabicAreaName('gharbia-el-mahalla', 'Gharbia - El Mahalla El Kubra')).toBe(
      'الغربية - المحلة الكبرى',
    );
    expect(resolveArabicAreaName('custom-zone', 'التجمع الخامس')).toBe('التجمع الخامس');
  });
});
