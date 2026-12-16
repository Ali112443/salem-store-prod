import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SupplementBundle } from '../../../bundle.service';
import { formatScoopSize } from '../../../supplement-catalog';

/**
 * Shared storefront bundle card. Every bundle (current and future) renders through this
 * component, so the card layout lives here only — never per bundle.
 *
 * Upload bundle images at a consistent aspect ratio (recommended 4:3 or 1:1) so all cards look
 * uniform. Images are shown uncropped in their natural ratio.
 *
 * Pass `bundle = null` to render the loading skeleton.
 */
@Component({
  selector: 'app-bundle-card',
  imports: [RouterLink, DecimalPipe],
  templateUrl: './bundle-card.html',
  styleUrl: './bundle-card.css',
  host: {
    class: 'ui-card bundle-card',
    '[class.bundle-skeleton-card]': '!bundle()',
    '[attr.role]': "bundle() ? 'article' : null",
    '[attr.aria-hidden]': "bundle() ? null : 'true'",
  },
})
export class BundleCard {
  readonly bundle = input<SupplementBundle | null>(null);
  /** Position in the carousel; drives eager/lazy image loading. */
  readonly index = input(0);
  readonly currencyCode = input('');

  readonly formatScoopSize = formatScoopSize;

  readonly imageAlt = computed(() => {
    const bundle = this.bundle();
    if (!bundle) return '';
    if (!bundle.items.length) return `${bundle.name} — supplement bundle`;
    const itemsSummary = bundle.items
      .map(
        (item) =>
          `${item.quantity}× ${item.productName}${item.variantSize ? ` (${formatScoopSize(item.variantSize)})` : ''}`,
      )
      .join(', ');
    return `${bundle.name} — includes ${itemsSummary}`;
  });
}
