import '@angular/compiler';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AuthService } from '../../auth.service';
import { StoreConfig, StoreConfigService } from '../../store-config.service';
import { storeWhatsappDigits } from '../../store-contact';
import { buildFooterSocialLinks, Footer } from './footer';

function makeStoreConfig(overrides: Partial<StoreConfig> = {}): StoreConfig {
  return {
    id: 1,
    store_name: 'DR. Salem Store',
    logo_url: '',
    primary_color: '',
    accent_color: '',
    background_color: '',
    text_color: '',
    contact_email: '',
    contact_phone: '',
    whatsapp_number: '201019113718',
    whatsapp_url: '',
    tiktok_url: '',
    instagram_url: '',
    facebook_url: '',
    instapay_details: '',
    vodafone_cash_details: '',
    payment_methods: ['cash_on_delivery'],
    currency_code: 'EGP',
    shipping_fee: 60,
    free_shipping_threshold: 1500,
    ...overrides,
  };
}

function makeFooter(configSig: ReturnType<typeof signal<StoreConfig | null>>) {
  const injector = Injector.create({
    providers: [
      {
        provide: StoreConfigService,
        useValue: {
          config: configSig,
          areas: signal([]),
          storeName: () => configSig()?.store_name || 'DR. Salem Store',
          currencyCode: () => configSig()?.currency_code ?? '',
        },
      },
      {
        provide: AuthService,
        useValue: {
          isLoggedIn: signal(false),
          signOut: () => Promise.resolve(),
        },
      },
    ],
  });
  return runInInjectionContext(injector, () => new Footer());
}

describe('Footer social links rendering and reactive settings visibility', () => {
  it('always shows WhatsApp first (from the store number), then TikTok and Instagram when configured, and hides Facebook when empty', () => {
    const configSig = signal<StoreConfig | null>(
      makeStoreConfig({
        // whatsapp_url is not used: the WhatsApp icon opens the store's own number.
        whatsapp_url: 'https://chat.whatsapp.com/Dz7mbOrh7ca8fzEWLCP6a0',
        tiktok_url: 'https://www.tiktok.com/@dr.salem.store',
        instagram_url: 'https://www.instagram.com/dr_salem_store',
        facebook_url: '',
      }),
    );
    const footer = makeFooter(configSig);

    expect(footer.socialLinks().map((l) => l.key)).toEqual(['whatsapp', 'tiktok', 'instagram']);
    expect(footer.socialLinks().map((l) => l.url)).toEqual([
      'https://wa.me/201019113718',
      'https://www.tiktok.com/@dr.salem.store',
      'https://www.instagram.com/dr_salem_store',
    ]);
    for (const link of footer.socialLinks()) {
      expect(link.ariaLabel.length).toBeGreaterThan(5);
      expect(link.url.startsWith('https://')).toBe(true);
    }

    // Enabling Facebook dynamically adds it in canonical order
    configSig.set(
      makeStoreConfig({
        tiktok_url: 'https://www.tiktok.com/@dr.salem.store',
        instagram_url: 'https://www.instagram.com/dr_salem_store',
        facebook_url: 'https://www.facebook.com/drsalemstore',
      }),
    );
    expect(footer.socialLinks().map((l) => l.key)).toEqual([
      'whatsapp',
      'tiktok',
      'instagram',
      'facebook',
    ]);

    // Changing the store's WhatsApp number changes the WhatsApp icon link
    configSig.set(makeStoreConfig({ whatsapp_number: '201234567890' }));
    expect(footer.socialLinks()[0].url).toBe('https://wa.me/201234567890');

    // Clearing all social URLs leaves only WhatsApp
    configSig.set(makeStoreConfig());
    expect(footer.socialLinks().map((l) => l.key)).toEqual(['whatsapp']);
  });

  it('falls back to the default store number when no WhatsApp number is configured', () => {
    const configSig = signal<StoreConfig | null>(null);
    const footer = makeFooter(configSig);
    expect(footer.socialLinks()).toEqual([
      expect.objectContaining({ key: 'whatsapp', url: `https://wa.me/${storeWhatsappDigits(null)}` }),
    ]);
    expect(footer.socialLinks()[0].url).toMatch(/^https:\/\/wa\.me\/\d+$/);
  });

  it('rejects custom URL schemes, http links, and whitespace-contaminated URLs', () => {
    const links = buildFooterSocialLinks(
      {
        whatsapp_url: 'whatsapp://send?phone=201019113718',
        tiktok_url: 'http://www.tiktok.com/@dr.salem.store',
        instagram_url: 'javascript:alert(1)',
        facebook_url: 'https://www.facebook.com/bad space',
      },
      '201019113718',
    );
    // Only the WhatsApp icon, built from the number, never from the unsafe whatsapp_url.
    expect(links.map((l) => l.key)).toEqual(['whatsapp']);
    expect(links[0].url).toBe('https://wa.me/201019113718');
    expect(links.some((l) => /^(javascript|whatsapp|http):/i.test(l.url))).toBe(false);
  });

  it('renders accessible inline-SVG social links in the brand column with visible focus and 44px tap targets', () => {
    const footerHtml = readFileSync(
      resolve(process.cwd(), 'src/app/pages/footer/footer.html'),
      'utf8',
    );
    const footerCss = readFileSync(
      resolve(process.cwd(), 'src/app/pages/footer/footer.css'),
      'utf8',
    );

    // Social nav sits in the brand column (above the bottom bar) and is always rendered (WhatsApp is always present).
    const brandIdx = footerHtml.indexOf('class="footer-brand-col"');
    const socialIdx = footerHtml.indexOf('class="footer-social"');
    const bottomIdx = footerHtml.indexOf('class="footer-bottom"');
    expect(brandIdx).toBeGreaterThan(-1);
    expect(socialIdx).toBeGreaterThan(brandIdx);
    expect(bottomIdx).toBeGreaterThan(socialIdx);
    expect(footerHtml).toContain('aria-label="Social media links"');
    expect(footerHtml).toContain('@for (social of socialLinks(); track social.key)');

    // Anchor requirements: plain href binding, target="_blank", rel="noopener noreferrer", aria-label, inline SVG cases
    expect(footerHtml).toContain('[href]="social.url"');
    expect(footerHtml).toContain('target="_blank"');
    expect(footerHtml).toContain('rel="noopener noreferrer"');
    expect(footerHtml).toContain('[attr.aria-label]="social.ariaLabel"');
    for (const key of ['whatsapp', 'tiktok', 'instagram', 'facebook']) {
      expect(footerHtml).toContain(`@case ('${key}')`);
    }
    // No hard-coded social URLs in the template
    expect(footerHtml).not.toContain('chat.whatsapp.com');
    expect(footerHtml).not.toContain('tiktok.com');
    expect(footerHtml).not.toContain('instagram.com');

    // Tap target & visible focus state
    expect(footerCss).toMatch(/\.social-icon-link\s*\{[^}]*width:\s*var\(--tap-min, 44px\)/s);
    expect(footerCss).toMatch(/\.social-icon-link\s*\{[^}]*height:\s*var\(--tap-min, 44px\)/s);
    expect(footerCss).toMatch(/\.social-icon-link:focus-visible\s*\{[^}]*outline:/s);
  });
});
