import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../auth.service';
import { StoreConfig, StoreConfigService } from '../../store-config.service';
import {
  BRAND_LOGO_PATH,
  DEFAULT_STORE_TAGLINE,
  isValidOptionalHttpsUrl,
  SUPPLEMENT_CATEGORIES,
} from '../../supplement-catalog';

const BADGE_LABELS: Record<string, string> = {
  cash_on_delivery: 'Cash on Delivery',
  instapay: 'InstaPay',
  vodafone_cash: 'Vodafone Cash',
};

const ASSURANCE_METHOD_LABELS: Record<string, string> = {
  cash_on_delivery: 'Cash on Delivery',
  instapay: 'InstaPay accepted',
  vodafone_cash: 'Vodafone Cash accepted',
};

export interface FooterSocialLink {
  readonly key: 'whatsapp' | 'tiktok' | 'instagram' | 'facebook';
  readonly label: string;
  readonly ariaLabel: string;
  readonly url: string;
}

export type SocialUrlSettings = Partial<
  Pick<StoreConfig, 'whatsapp_url' | 'tiktok_url' | 'instagram_url' | 'facebook_url'>
>;

export function buildFooterSocialLinks(cfg: SocialUrlSettings | null | undefined): FooterSocialLink[] {
  const candidates: ReadonlyArray<{
    key: FooterSocialLink['key'];
    label: string;
    ariaLabel: string;
    raw: string | null | undefined;
  }> = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      ariaLabel: 'Join us on WhatsApp',
      raw: cfg?.whatsapp_url,
    },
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

  const links: FooterSocialLink[] = [];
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

  readonly logoUrl = computed(() => {
    const custom = (this.storeConfig.config()?.logo_url ?? '').trim();
    return custom || BRAND_LOGO_PATH;
  });

  readonly contactEmail = computed(() => (this.storeConfig.config()?.contact_email ?? '').trim());

  readonly paymentLabels = computed(() =>
    (this.storeConfig.config()?.payment_methods ?? []).map((m) => BADGE_LABELS[m] ?? m),
  );

  readonly socialLinks = computed<FooterSocialLink[]>(() =>
    buildFooterSocialLinks(this.storeConfig.config()),
  );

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
