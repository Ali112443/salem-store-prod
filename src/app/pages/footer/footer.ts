import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../auth.service';
import { StoreConfig, StoreConfigService } from '../../store-config.service';
import {
  BRAND_LOGO_PATH,
  BRAND_LOGO_SRCSET,
  DEFAULT_STORE_TAGLINE,
  isValidOptionalHttpsUrl,
  SUPPLEMENT_CATEGORIES,
} from '../../supplement-catalog';
import { storeWhatsappDigits, storeWhatsappDisplay, storeWhatsappLink } from '../../store-contact';

const BADGE_LABELS: Record<string, string> = {
  cash_on_delivery: 'Cash on Delivery',
  instapay: 'InstaPay',
  vodafone_cash: 'Vodafone Cash',
};

const ASSURANCE_METHOD_LABELS: Record<string, string> = {
  cash_on_delivery: 'Cash on Delivery',
  instapay: 'InstaPay',
  vodafone_cash: 'Vodafone Cash',
};

/**
 * Ali's own number (01068727501), given 9 Dec 2026. It is used only for the
 * "Powered by Ali Emara" credit at the very bottom of the footer.
 * Every customer-facing WhatsApp link on the store uses the number saved in
 * the store settings instead (Ali, 9 Dec 2026).
 */
export const OWNER_WHATSAPP_DIGITS = '201068727501';
export const OWNER_WHATSAPP_LINK = `https://wa.me/${OWNER_WHATSAPP_DIGITS}`;
export const OWNER_PHONE_DISPLAY = '01068727501';

/** Ali's portfolio, shown next to the "Powered by Ali Emara" credit (13 Dec 2026). */
export const OWNER_PORTFOLIO_LINK = 'https://portfolio-skow.vercel.app';

export interface FooterSocialLink {
  readonly key: 'whatsapp' | 'tiktok' | 'instagram' | 'facebook';
  readonly label: string;
  readonly ariaLabel: string;
  readonly url: string;
}

export type SocialUrlSettings = Partial<
  Pick<StoreConfig, 'whatsapp_url' | 'tiktok_url' | 'instagram_url' | 'facebook_url'>
>;

/**
 * Social icons for the brand column. WhatsApp always comes first and opens the
 * store's WhatsApp number, so the icon, the Contact Us button and the phone row
 * all reach the same chat. The other networks come from the store settings.
 */
export function buildFooterSocialLinks(
  cfg: SocialUrlSettings | null | undefined,
  whatsappNumber?: string | null,
): FooterSocialLink[] {
  const links: FooterSocialLink[] = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      ariaLabel: 'Message us on WhatsApp',
      url: `https://wa.me/${storeWhatsappDigits(whatsappNumber)}`,
    },
  ];

  const candidates: ReadonlyArray<{
    key: FooterSocialLink['key'];
    label: string;
    ariaLabel: string;
    raw: string | null | undefined;
  }> = [
    {
      key: 'tiktok',
      label: 'TikTok',
      ariaLabel: 'Follow us on TikTok',
      raw: cfg?.tiktok_url,
    },
    {
      key: 'instagram',
      label: 'Instagram',
      ariaLabel: 'Follow us on Instagram',
      raw: cfg?.instagram_url,
    },
    {
      key: 'facebook',
      label: 'Facebook',
      ariaLabel: 'Follow us on Facebook',
      raw: cfg?.facebook_url,
    },
  ];

  for (const item of candidates) {
    const url = (item.raw ?? '').trim();
    if (url && isValidOptionalHttpsUrl(url)) {
      links.push({
        key: item.key,
        label: item.label,
        ariaLabel: item.ariaLabel,
        url,
      });
    }
  }
  return links;
}

@Component({
  selector: 'app-footer',
  imports: [RouterLink],
  templateUrl: './footer.html',
  styleUrl: './footer.css',
})
export class Footer {
  readonly storeConfig = inject(StoreConfigService);
  readonly auth = inject(AuthService);
  readonly currentYear = new Date().getFullYear();
  readonly tagline = DEFAULT_STORE_TAGLINE;
  readonly categories = SUPPLEMENT_CATEGORIES;

  /** The store's own WhatsApp number, shown in the Customer Service column. */
  readonly whatsappNumber = computed(() =>
    storeWhatsappDisplay(this.storeConfig.config()?.whatsapp_number),
  );

  readonly callHref = computed(
    () => `tel:+${storeWhatsappDigits(this.storeConfig.config()?.whatsapp_number)}`,
  );

  /**
   * Hovering (or focusing) "Ali Emara" at the very bottom shows two icons:
   * Ali's WhatsApp, then his portfolio. A tap toggles them on touch screens.
   */
  readonly creditOpen = signal(false);
  readonly ownerPhone = OWNER_PHONE_DISPLAY;
  readonly poweredByHref = OWNER_WHATSAPP_LINK;
  readonly portfolioHref = OWNER_PORTFOLIO_LINK;

  toggleCredit(): void {
    this.creditOpen.update((open) => !open);
  }

  readonly logoUrl = computed(() => {
    const custom = (this.storeConfig.config()?.logo_url ?? '').trim();
    return custom || BRAND_LOGO_PATH;
  });
  /** srcset only applies to the built-in logo; a custom logo_url is used as-is. */
  readonly logoSrcset = computed(() =>
    (this.storeConfig.config()?.logo_url ?? '').trim() ? null : BRAND_LOGO_SRCSET,
  );

  readonly contactEmail = computed(() => (this.storeConfig.config()?.contact_email ?? '').trim());

  /** Contact Us button: opens the store's WhatsApp with a greeting. */
  readonly contactHref = computed(() => {
    const storeName = this.storeConfig.storeName() || 'DR. Salem Store';
    return storeWhatsappLink(
      this.storeConfig.config()?.whatsapp_number,
      `Hello ${storeName}, I have a question.`,
    );
  });

  readonly paymentLabels = computed(() =>
    (this.storeConfig.config()?.payment_methods ?? []).map((m) => BADGE_LABELS[m] ?? m),
  );

  readonly socialLinks = computed<FooterSocialLink[]>(() => {
    const cfg = this.storeConfig.config();
    return buildFooterSocialLinks(cfg, cfg?.whatsapp_number);
  });

  readonly assuranceItems = computed(() => {
    const cfg = this.storeConfig.config();
    const items: string[] = [];

    if (cfg?.payment_methods?.length) {
      for (const method of cfg.payment_methods) {
        items.push(ASSURANCE_METHOD_LABELS[method] ?? method);
      }
    }

    const threshold = cfg?.free_shipping_threshold;
    if (threshold != null && Number(threshold) > 0) {
      const currency = (cfg?.currency_code ?? '').trim();
      const formatted = Number(threshold).toLocaleString('en-US');
      items.push(`Free shipping over ${currency ? currency + ' ' : ''}${formatted}`);
    }

    const activeAreas = this.storeConfig.areas().filter((area) => area.active);
    if (activeAreas.length > 0) {
      items.push(
        `Fast delivery across ${activeAreas.length} ${activeAreas.length === 1 ? 'area' : 'areas'}`,
      );
    }

    return items;
  });
}
