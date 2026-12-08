import '@angular/compiler';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AuthService } from '../../auth.service';
import { StoreConfig, StoreConfigService } from '../../store-config.service';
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

describe('Footer social links rendering and reactive settings visibility', () => {
  it('shows WhatsApp, TikTok, and Instagram when configured and hides Facebook when empty', () => {
    const configSig = signal<StoreConfig | null>(
      makeStoreConfig({
        whatsapp_url: 'https://chat.whatsapp.com/Dz7mbOrh7ca8fzEWLCP6a0',
        tiktok_url: 'https://www.tiktok.com/@dr.salem.store',
        instagram_url: 'https://www.instagram.com/dr_salem_store',
        facebook_url: '',
      }),
    );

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

    const footer = runInInjectionContext(injector, () => new Footer());

    expect(footer.socialLinks().map((l) => l.key)).toEqual(['whatsapp', 'tiktok', 'instagram']);
    expect(footer.socialLinks().map((l) => l.url)).toEqual([
      'https://chat.whatsapp.com/Dz7mbOrh7ca8fzEWLCP6a0',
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
        whatsapp_url: 'https://chat.whatsapp.com/Dz7mbOrh7ca8fzEWLCP6a0',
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

    // Clearing all URLs hides all social icons
    configSig.set(makeStoreConfig());
    expect(footer.socialLinks()).toEqual([]);
  });

  it('rejects custom URL schemes, http links, and whitespace-contaminated URLs', () => {
    expect(
      buildFooterSocialLinks({
        whatsapp_url: 'whatsapp://send?phone=201019113718',
        tiktok_url: 'http://www.tiktok.com/@dr.salem.store',
        instagram_url: 'javascript:alert(1)',
        facebook_url: 'https://www.facebook.com/bad space',
      }),
    ).toEqual([]);
  });

  it('places accessible inline-SVG social links at the very bottom of footer.html with visible focus and 44px tap targets', () => {
    const footerHtml = readFileSync(
      resolve(process.cwd(), 'src/app/pages/footer/footer.html'),
      'utf8',
    );
    const footerCss = readFileSync(
      resolve(process.cwd(), 'src/app/pages/footer/footer.css'),
      'utf8',
    );

    // Social row must be rendered after .footer-bottom (very bottom of the page) and guarded by @if (socialLinks().length)
    const bottomIdx = footerHtml.indexOf('class="footer-bottom"');
    const socialIdx = footerHtml.indexOf('class="footer-social-row"');
    expect(bottomIdx).toBeGreaterThan(0);
    expect(socialIdx).toBeGreaterThan(bottomIdx);
    expect(footerHtml).toContain('@if (socialLinks().length)');

    // Anchor requirements: plain href binding, target="_blank", rel="noopener noreferrer", aria-label, inline SVG cases
    expect(footerHtml).toContain('[href]="social.url"');
    expect(footerHtml).toContain('target="_blank"');
    expect(footerHtml).toContain('rel="noopener noreferrer"');
    expect(footerHtml).toContain('[attr.aria-label]="social.ariaLabel"');
    for (const key of ['whatsapp', 'tiktok', 'instagram', 'facebook']) {
      expect(footerHtml).toContain(`@case ('${key}')`);
    }
    expect(footerHtml).not.toContain('chat.whatsapp.com');
    expect(footerHtml).not.toContain('tiktok.com');
    expect(footerHtml).not.toContain('instagram.com');

    // Tap target & visible focus state
    expect(footerCss).toContain('min-width: var(--tap-min, 44px)');
    expect(footerCss).toContain('min-height: var(--tap-min, 44px)');
    expect(footerCss).toMatch(/\.social-icon-link:focus-visible\s*\{[^}]*outline:/s);
  });
});
