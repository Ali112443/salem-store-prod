import { Component, computed, input } from '@angular/core';
import { CloudinaryImagePipe } from '../../../cloudinary-image.pipe';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SupplementBundle } from '../../../bundle.service';
import { formatScoopSize } from '../../../supplement-catalog';

/**
 * Shared storefront bundle card. Every bundle (current and future) renders through this
 * component, so the card layout lives here only — never per bundle.
 *
 * Upload bundle images at a 4:3 ratio (e.g. 1200x900). Images fill 80% of the card and are
 * cropped slightly if the ratio differs.
 *
 * The 20% content area is too short for the included-supplements row at a readable size, so the
 * list is not drawn on the card: it is in the card tooltip, the image alt text and screen-reader text.
 *
 * Pass `bundle = null` to render the loading skeleton with the same dimensions.
 */
@Component({
  selector: 'app-bundle-card',
  imports: [DecimalPipe, RouterLink, CloudinaryImagePipe],
  templateUrl: './bundle-card.html',
  styleUrl: './bundle-card.css',
  host: {
    class: 'ui-card bundle-card',
    '[class.bundle-skeleton-card]': '!bundle()',
    '[attr.role]': "bundle() ? 'article' : null",
    '[attr.aria-hidden]': "bundle() ? null : 'true'",
    '[attr.title]': 'tooltip()',
  },
})
export class BundleCard {
  readonly bundle = input<SupplementBundle | null>(null);
  /** Position in the carousel; drives eager/lazy image loading. */
  readonly index = input(0);
  readonly currencyCode = input('');

  /** "1× CreaPower Creatine (80 servings), 2× …" — empty when the bundle has no items. */
  readonly itemsSummary = computed(() =>
    (this.bundle()?.items ?? [])
      .map(
        (item) =>
          `${item.quantity}× ${item.productName}${item.variantSize ? ` (${formatScoopSize(item.variantSize)})` : ''}`,
      )
      .join(', '),
  );

  readonly tooltip = computed(() => {
    const bundle = this.bundle();
    if (!bundle) return null;
    return [bundle.name, bundle.description, this.itemsSummary() && `Includes: ${this.itemsSummary()}`]
      .filter(Boolean)
      .join('\n');
  });

  readonly linkLabel = computed(() => {
    const bundle = this.bundle();
    return bundle ? `${bundle.name}, ${this.currencyCode()} ${bundle.price} — view bundle` : null;
  });

  readonly imageAlt = computed(() => {
    const bundle = this.bundle();
    if (!bundle) return '';
    const items = this.itemsSummary();
    return items ? `${bundle.name} — includes ${items}` : `${bundle.name} — supplement bundle`;
  });
}
