import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SupplementBundle } from '../../../bundle.service';
import { formatScoopSize } from '../../../supplement-catalog';

/** Included supplements shown as chips; any beyond this collapse into a "+N" chip. */
const VISIBLE_ITEM_CHIPS = 2;

/**
 * Shared storefront bundle card. Every bundle (current and future) renders through this
 * component, so the card layout lives here only — never per bundle.
 *
 * Bundle images are shown fully (never cropped) inside a fixed-height area. Recommended ratio 4:3.
 * Other ratios will show dark side margins.
 *
 * Pass `bundle = null` to render the loading skeleton with the same dimensions.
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

  readonly visibleItems = computed(() => this.bundle()?.items.slice(0, VISIBLE_ITEM_CHIPS) ?? []);
  readonly hiddenItemCount = computed(() =>
    Math.max(0, (this.bundle()?.items.length ?? 0) - VISIBLE_ITEM_CHIPS),
  );
  readonly hiddenItemsLabel = computed(() =>
    (this.bundle()?.items.slice(VISIBLE_ITEM_CHIPS) ?? [])
      .map((item) => `${item.quantity}× ${item.productName}`)
      .join(', '),
  );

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
