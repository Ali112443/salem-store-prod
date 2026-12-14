export type SupplementCategory =
  | 'protein'
  | 'creatine'
  | 'mass gainer'
  | 'pre workout'
  | 'carb'
  | 'fat burner'
  | 'vitamins'
  | 'other'
  ;

export type CatalogCategoryFilter = 'All' | SupplementCategory;

export interface SupplementCategoryOption {
  readonly value: SupplementCategory;
  readonly label: string;
}

/**
 * Canonical fixed supplement categories.
 * Stored and queried in lowercase; rendered with capitalized labels.
 * All are always visible in storefront navigation, even when empty.
 * 'other' is displayed as "Accessories" and stays last as the catch-all.
 */
export const SUPPLEMENT_CATEGORIES: readonly SupplementCategoryOption[] = [
  { value: 'protein', label: 'Protein' },
  { value: 'creatine', label: 'Creatine' },
  { value: 'mass gainer', label: 'Mass Gainer' },
  { value: 'pre workout', label: 'Pre-Workout' },
  { value: 'carb', label: 'Carb' },
  { value: 'fat burner', label: 'Fat Burner' },
  { value: 'vitamins', label: 'Vitamins' },
  { value: 'other', label: 'Accessories' },
] as const;

const CATEGORY_SET = new Set<string>(SUPPLEMENT_CATEGORIES.map((c) => c.value));
const CATEGORY_LABELS = new Map<string, string>(
  SUPPLEMENT_CATEGORIES.map((c) => [c.value, c.label]),
);  


/**
 * Neutral internal value for product_variants.color / products.colors[]
 * so create_order keeps working untouched while flavor/color stays hidden.
 */
export const INTERNAL_NEUTRAL_COLOR = 'Standard';

/** Easy-to-change default header tagline for the supplements storefront. */
export const DEFAULT_STORE_TAGLINE = 'Pure Performance Supplements & Clinical Sports Nutrition';

/**
 * Built-in brand assets. WebP, sized for where they are displayed (perf-fixes step 2).
 * The logo is shown at 34-40 CSS px (drawer / header / footer): 40px for 1x, 80px for 2x screens.
 * The hero art is displayed at most 640 CSS px wide (460px below 920px viewport width).
 * The original PNGs stay in public/brand/ for external references (admin help text, docs).
 */
export const BRAND_LOGO_PATH = '/brand/logo-40.webp';
export const BRAND_LOGO_SRCSET = '/brand/logo-40.webp 1x, /brand/logo-80.webp 2x';
export const BRAND_SPLASH_LOGO_PATH = '/brand/splash-logo-640.webp';
export const BRAND_SPLASH_LOGO_SRCSET =
  '/brand/splash-logo-480.webp 480w, /brand/splash-logo-640.webp 640w, /brand/splash-logo-959.webp 959w';
export const BRAND_SPLASH_LOGO_SIZES = '(max-width: 920px) min(100vw, 460px), 640px';

/** Single-source home hero copy (verbatim). */
export const HERO_COPY = {
  eyebrow: 'DR. Salem Store · Supplements',
  headlineLine1: 'Built for Strength.',
  headlineLine2: 'Made Clean.',
  paragraph:
    'High-quality protein, pure creatine, mass gainers, and pre-workout formulas, paired with clean carbs for sustained recovery.',
} as const;

export function isSupplementCategory(value: string | null | undefined): value is SupplementCategory {
  if (!value) return false;
  return CATEGORY_SET.has(value.trim().toLowerCase());
}

export function normalizeCategoryParam(value: string | null | undefined): CatalogCategoryFilter {
  if (!value) return 'All';
  const cleaned = value.trim().toLowerCase();
  return isSupplementCategory(cleaned) ? cleaned : 'All';
}

export function categoryDisplayLabel(value: string | null | undefined): string {
  if (!value) return '';
  const cleaned = value.trim().toLowerCase();
  return CATEGORY_LABELS.get(cleaned) ?? value.trim();
}

/** Unit words that mean a size label is already complete (e.g. "3 kg", "60 tablets", "30 servings"). */
const SIZE_UNIT_PATTERN = /\b(scoops?|servings?|capsules?|caps|tablets?|tabs|softgels?|gummies|kg|g|gm|lbs?|ml)\b/i;

/**
 * Formats a stored package size (e.g. "30" -> "30 Scoops").
 * Preserves explicit labels if the admin entered a unit.
 */
export function formatScoopSize(size: string | null | undefined): string {
  const trimmed = (size ?? '').trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return `${trimmed} ${Number(trimmed) === 1 ? 'Scoop' : 'Scoops'}`;
  }
  if (SIZE_UNIT_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed} Scoops`;
}

/**
 * Flavor stored on a variant. Flavors live in product_variants.color / products.colors[]
 * (the second variant axis that create_order already validates). The internal neutral
 * value 'Standard' means "no flavor" and is never shown.
 */
export function flavorLabel(color: string | null | undefined): string {
  const trimmed = (color ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === INTERNAL_NEUTRAL_COLOR.toLowerCase()) return '';
  return trimmed;
}

/** Distinct visible flavors of a product, in stored order (variants first, then products.colors). */
export function productFlavors(
  colors: readonly string[] | null | undefined,
  variants?: readonly { color: string; active?: boolean }[] | null,
): string[] {
  const seen = new Set<string>();
  for (const v of variants ?? []) {
    if (v.active === false) continue;
    const label = flavorLabel(v.color);
    if (label) seen.add(v.color.trim());
  }
  for (const c of colors ?? []) {
    const label = flavorLabel(c);
    if (label) seen.add(c.trim());
  }
  return [...seen];
}

/** "30 Scoops · Chocolate" for flavored variants, "30 Scoops" otherwise. */
export function formatVariantLabel(size: string | null | undefined, color: string | null | undefined): string {
  const sizeText = formatScoopSize(size);
  const flavor = flavorLabel(color);
  if (!flavor) return sizeText;
  return sizeText ? `${sizeText} · ${flavor}` : flavor;
}

/** Validates an optional HTTPS-only URL (empty string allowed, max 2048 chars, no whitespace). */
export function isValidOptionalHttpsUrl(raw: string | null | undefined): boolean {
  const val = (raw ?? '').trim();
  if (!val) return true;
  if (val.length > 2048 || /\s/.test(val)) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export interface OldPriceValidationResult {
  readonly valid: boolean;
  readonly parsed: number | null;
  readonly error: string | null;
}

/**
 * Client-side mirror of DB constraint `products_old_price_gt_price_check`
 * (`old_price IS NULL OR old_price > price`) so admins get a clear inline message
 * instead of a raw database constraint error.
 */
export function validateOldPrice(
  price: number,
  oldPriceRaw: string | number | null | undefined,
): OldPriceValidationResult {
  const text = oldPriceRaw === null || oldPriceRaw === undefined ? '' : String(oldPriceRaw).trim();
  if (!text) {
    return { valid: true, parsed: null, error: null };
  }
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      valid: false,
      parsed: null,
      error: 'Original price must be a valid positive number.',
    };
  }
  const currentPrice = Number(price);
  if (Number.isFinite(currentPrice) && parsed <= currentPrice) {
    return {
      valid: false,
      parsed: null,
      error: 'Original price must be strictly greater than the current sale price.',
    };
  }
  return { valid: true, parsed, error: null };
}

/**
 * Cleans stock alert labels ("Name (color / size)") for admin display: the internal
 * neutral color is dropped, a flavor is shown after the size.
 */
export function cleanStockAlertLabel(label: string | null | undefined): string {
  const raw = (label ?? '').trim();
  if (!raw) return '';
  // The stock-alert trigger always appends "(color / size)" at the end of the label.
  return raw.replace(/\(\s*([^/()]+?)\s*\/\s*([^()]+)\)\s*$/, (_m, color: string, size: string) => {
    return `(${formatVariantLabel(size.trim(), color)})`;
  });
}

export interface HorizontalScrollMetrics {
  readonly canScrollPrev: boolean;
  readonly canScrollNext: boolean;
  readonly maxScroll: number;
}

/**
 * Computes logical prev/next scroll availability for a horizontal scroll container
 * across LTR (`scrollLeft` in `[0, maxScroll]`) and standard RTL (`scrollLeft` in `[-maxScroll, 0]`).
 */
export function computeHorizontalScrollMetrics(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
  isRtl: boolean,
): HorizontalScrollMetrics {
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  if (maxScroll <= 2) {
    return { canScrollPrev: false, canScrollNext: false, maxScroll };
  }
  const progress = Math.min(maxScroll, Math.max(0, isRtl ? Math.abs(scrollLeft) : scrollLeft));
  return {
    canScrollPrev: progress > 2,
    canScrollNext: maxScroll - progress > 2,
    maxScroll,
  };
}

/**
 * Converts a logical direction (`-1` = previous/inline-start, `1` = next/inline-end)
 * into a physical `scrollBy({ left })` delta respecting document direction.
 */
export function computeHorizontalScrollDelta(
  direction: -1 | 1,
  stepPx: number,
  isRtl: boolean,
): number {
  const step = Math.max(1, Math.abs(stepPx));
  const sign = isRtl ? -direction : direction;
  return sign === 0 ? 0 : sign * step;
}
