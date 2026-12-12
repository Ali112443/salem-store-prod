/**
 * Supplement Facts table data.
 *
 * The product page renders a facts table from the fields below plus the data the
 * catalog already stores (category, package size, price). Every field is optional:
 * a row only appears when it has a value, so the table never shows placeholders.
 *
 * To fill in a product, add an entry keyed by the product name exactly as it appears
 * in the catalog, lowercased and trimmed. Example:
 *
 *   'creatine monohydrate': {
 *     servingSize: '1 scoop (5 g)',
 *     servingsPerContainer: 60,
 *     rows: [
 *       { label: 'Creatine Monohydrate', value: '5 g' },
 *       { label: 'Calories', value: '0' },
 *     ],
 *     allergens: 'Produced in a facility that handles milk and soy.',
 *   },
 */

export interface SupplementFactsRow {
  readonly label: string;
  readonly value: string;
}

/** Reads the scoop count out of a package size such as "60" or "160 Scoops". */
export function parseServingsFromSize(size: string | null | undefined): number | null {
  const match = /(\d[\d,]*)\s*scoop/i.exec((size ?? '').trim());
  if (!match) return null;
  const parsed = Number.parseInt(match[1].replace(/,/g, ''), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export interface FactsRowInput {
  readonly categoryLabel: string;
  readonly sizeLabel: string;
}

/**
 * Builds the facts table from catalogue data only. Nutrition comes from the
 * back-of-pack photo in product-label-image.ts, not from typed values.
 */
export function buildFactsRows(input: FactsRowInput): SupplementFactsRow[] {
  const rows: SupplementFactsRow[] = [];

  if (input.categoryLabel) rows.push({ label: 'Category', value: input.categoryLabel });
  if (input.sizeLabel) rows.push({ label: 'Package size', value: input.sizeLabel });

  const servings = parseServingsFromSize(input.sizeLabel);
  if (servings && servings > 0) {
    rows.push({ label: 'Servings per container', value: String(servings) });
  }

  return rows;
}
