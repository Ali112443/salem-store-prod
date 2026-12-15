import {
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router, RouterLink, Scroll } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { filter, map } from 'rxjs';
import { StoreService, Product } from '../../store.service';
import { ProductService } from '../../product.service';
import { StoreConfigService } from '../../store-config.service';
import { labelImageFor } from '../../product-label-image';
import { BundleService, SupplementBundle } from '../../bundle.service';
import {
  BRAND_SPLASH_LOGO_PATH,
  BRAND_SPLASH_LOGO_SIZES,
  BRAND_SPLASH_LOGO_SRCSET,
  CatalogCategoryFilter,
  categoryDisplayLabel,
  computeHorizontalScrollDelta,
  computeHorizontalScrollMetrics,
  formatScoopSize,
  HERO_COPY,
  INTERNAL_NEUTRAL_COLOR,
  normalizeCategoryParam,
  productFlavors,
  SUPPLEMENT_CATEGORIES,
} from '../../supplement-catalog';

export type PaginationToken =
  | { readonly kind: 'page'; readonly page: number }
  | { readonly kind: 'ellipsis'; readonly key: string };

function parsePositivePage(raw: string | null | undefined): number {
  const parsed = Number.parseInt(String(raw ?? '1'), 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

@Component({
  imports: [RouterLink, DecimalPipe],
  selector: 'app-home',
  styleUrls: ['./home.css', './home-ui.css'],
  templateUrl: './home.html',
})
export class Home implements OnInit, OnDestroy {
  readonly catalogOnly = input(false);

  readonly productService = inject(ProductService);
  readonly bundleService = inject(BundleService);
  readonly store = inject(StoreService);
  readonly storeConfig = inject(StoreConfigService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly supplementCategories = SUPPLEMENT_CATEGORIES;
  readonly heroCopy = HERO_COPY;
  readonly heroArtPath = BRAND_SPLASH_LOGO_PATH;
  readonly heroArtSrcset = BRAND_SPLASH_LOGO_SRCSET;
  readonly heroArtSizes = BRAND_SPLASH_LOGO_SIZES;
  readonly categoryDisplayLabel = categoryDisplayLabel;
  readonly formatScoopSize = formatScoopSize;

  readonly category = toSignal(
    this.route.queryParamMap.pipe(map((params) => normalizeCategoryParam(params.get('category')))),
    { initialValue: normalizeCategoryParam(this.route.snapshot.queryParamMap.get('category')) },
  );

  readonly page = toSignal(
    this.route.queryParamMap.pipe(map((params) => parsePositivePage(params.get('page')))),
    { initialValue: parsePositivePage(this.route.snapshot.queryParamMap.get('page')) },
  );

  readonly urlQuery = toSignal(
    this.route.queryParamMap.pipe(map((params) => (params.get('q') ?? '').trim())),
    { initialValue: (this.route.snapshot.queryParamMap.get('q') ?? '').trim() },
  );

  readonly queryInput = signal(this.urlQuery());
  readonly sort = signal('featured');
  readonly maxPrice = signal(99999);
  readonly skeletonSlots = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly bundleSkeletonSlots = [1, 2, 3];
  readonly bundlesScroller = viewChild<ElementRef<HTMLElement>>('bundlesScroller');
  readonly catalogSection = viewChild<ElementRef<HTMLElement>>('catalogSection');
  private lastScrollCategory: CatalogCategoryFilter = this.category();
  private lastScrollPage = this.page();
  readonly canScrollBundlesPrev = signal(false);
  readonly canScrollBundlesNext = signal(false);
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  readonly addedId = signal<number | null>(null);
  readonly addNotice = signal('');
  readonly labelPreviewId = signal<number | null>(null);
  private addedTimer: ReturnType<typeof setTimeout> | null = null;

  readonly totalCount = computed(() => this.productService.catalogTotalCount());
  readonly pageSize = this.productService.catalogPageSize;

  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize)),
  );

  readonly rangeStart = computed(() => {
    const total = this.totalCount();
    if (total === 0) return 0;
    return (this.page() - 1) * this.pageSize + 1;
  });

  readonly rangeEnd = computed(() => {
    const total = this.totalCount();
    if (total === 0) return 0;
    return Math.min(total, (this.page() - 1) * this.pageSize + this.productService.products().length);
  });

  readonly paginationTokens = computed<PaginationToken[]>(() => {
    const total = this.totalPages();
    const current = Math.min(total, Math.max(1, this.page()));
    if (total <= 7) {
      return Array.from({ length: total }, (_, idx) => ({ kind: 'page' as const, page: idx + 1 }));
    }

    const pages = new Set<number>([1, total, current, current - 1, current + 1]);
    if (current <= 3) {
      pages.add(2);
      pages.add(3);
      pages.add(4);
    } else if (current >= total - 2) {
      pages.add(total - 1);
      pages.add(total - 2);
      pages.add(total - 3);
    }

    const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
    const tokens: PaginationToken[] = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const p = sorted[i];
      const prev = i > 0 ? sorted[i - 1] : null;
      if (prev !== null && p - prev > 1) {
        tokens.push({ kind: 'ellipsis', key: `gap-${prev}-${p}` });
      }
      tokens.push({ kind: 'page', page: p });
    }
    return tokens;
  });

  constructor() {
    // The router emits Scroll once the new view has rendered. Scroll to the catalog
    // only for user-driven category/page changes or header category links (#collection),
    // never on the very first app load and never on back/forward (position restore).
    this.router.events
      .pipe(
        filter((e): e is Scroll => e instanceof Scroll),
        takeUntilDestroyed(),
      )
      .subscribe((e) => {
        const params = this.route.snapshot.queryParamMap;
        const cat = normalizeCategoryParam(params.get('category'));
        const pg = parsePositivePage(params.get('page'));
        const changed = cat !== this.lastScrollCategory || pg !== this.lastScrollPage;
        this.lastScrollCategory = cat;
        this.lastScrollPage = pg;

        if (e.position || e.routerEvent.id === 1) return;
        if (changed || e.anchor === 'collection') {
          this.scrollToCatalog();
        }
      });

    effect(() => {
      const q = this.urlQuery();
      this.queryInput.set(q);
    });

    effect(() => {
      this.bundlesScroller();
      this.bundleService.activeBundles();
      queueMicrotask(() => {
        this.updateBundlesScrollState();
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => this.updateBundlesScrollState());
        }
      });
    });

    effect(() => {
      const cat = this.category();
      const q = this.urlQuery();
      const pg = this.page();
      const sort = this.sort();
      const maxPrice = this.maxPrice();

      void this.productService
        .loadCatalogPage({
          query: q,
          category: cat,
          sort,
          maxPrice,
          page: pg,
        })
        .then(() => {
          const total = this.productService.catalogTotalCount();
          const maxPg = Math.max(1, Math.ceil(total / this.pageSize));
          if (total > 0 && pg > maxPg) {
            this.updateCatalogUrl({ page: maxPg });
          }
        });
    });
  }

  ngOnInit() {
    if (!this.catalogOnly()) {
      void this.productService.loadOffers(6);
      void this.bundleService.loadActiveBundles();
    }
  }

  ngOnDestroy() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (this.addedTimer) clearTimeout(this.addedTimer);
  }

  private updateCatalogUrl(patch: {
    category?: CatalogCategoryFilter;
    page?: number;
    q?: string;
  }) {
    const nextCat = patch.category ?? this.category();
    const nextQ = patch.q !== undefined ? patch.q.trim() : this.urlQuery();
    const nextPage = patch.page ?? 1;

    const queryParams: Params = {
      category: nextCat === 'All' ? null : nextCat,
      q: nextQ ? nextQ : null,
      page: nextPage > 1 ? nextPage : null,
    };

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      // We scroll to the catalog ourselves (see the Scroll subscription).
      scroll: 'manual',
    });
  }

  private scrollToCatalog() {
    this.catalogSection()?.nativeElement.scrollIntoView({
      behavior: this.scrollBehavior(),
      block: 'start',
    });
  }

  setCategory(value: CatalogCategoryFilter) {
    this.updateCatalogUrl({ category: value, page: 1 });
  }

  setSort(value: string) {
    this.sort.set(value);
    if (this.page() !== 1) {
      this.updateCatalogUrl({ page: 1 });
    }
  }

  setMaxPrice(value: number) {
    this.maxPrice.set(value);
    if (this.page() !== 1) {
      this.updateCatalogUrl({ page: 1 });
    }
  }

  onSearchInput(value: string) {
    this.queryInput.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.updateCatalogUrl({ q: value, page: 1 });
    }, 260);
  }

  clearSearch() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.queryInput.set('');
    this.updateCatalogUrl({ q: '', page: 1 });
  }

  resetFilters() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.queryInput.set('');
    this.sort.set('featured');
    this.maxPrice.set(99999);
    this.updateCatalogUrl({ category: 'All', q: '', page: 1 });
  }

  goToPage(targetPage: number) {
    const clamped = Math.min(this.totalPages(), Math.max(1, targetPage));
    if (clamped === this.page()) return;
    this.updateCatalogUrl({ page: clamped });
  }

  /** Products with several flavors are not quick-added: the customer picks a flavor on the product page. */
  needsFlavorChoice(product: Product): boolean {
    return productFlavors(product.colors, product.variants).length > 1;
  }

  flavorCount(product: Product): number {
    return productFlavors(product.colors, product.variants).length;
  }

  quickAdd(product: Product) {
    if (this.needsFlavorChoice(product)) {
      void this.router.navigate(['/product', product.id]);
      return;
    }
    const firstAvail = (product.variants ?? []).find((v) => v.active && v.available);
    const size = firstAvail?.size ?? product.sizes[0] ?? '';
    const color = firstAvail?.color ?? product.colors[0] ?? INTERNAL_NEUTRAL_COLOR;
    this.store.addToCart(product, size, color);
    this.addedId.set(product.id);
    this.addNotice.set(`${product.name} added to cart`);
    if (this.addedTimer) clearTimeout(this.addedTimer);
    this.addedTimer = setTimeout(() => {
      this.addedId.set(null);
      this.addNotice.set('');
    }, 1800);
  }

  /** Second image (nutrition label) for this product, or '' when there is none. */
  labelSrc(product: Product): string {
    return product.images?.[1] || labelImageFor(product.name);
  }

  /** Phones have no hover, so the label is toggled with a small button on the card. */
  toggleLabelPreview(productId: number) {
    this.labelPreviewId.update((current) => (current === productId ? null : productId));
  }

  /** True for about 1.8s after this card's quick add button was used. */
  justAdded(productId: number): boolean {
    return this.addedId() === productId;
  }

  formatSizesSummary(sizes: readonly string[]): string {
    const cleaned = sizes.map((s) => s.trim()).filter(Boolean);
    if (!cleaned.length) return '';
    return cleaned
      .slice(0, 4)
      .map((s) => formatScoopSize(s))
      .join(' · ');
  }

  discountPercent(price: number, oldPrice?: number | null): number {
    if (!oldPrice || oldPrice <= price) return 0;
    return Math.round(((oldPrice - price) / oldPrice) * 100);
  }

  bundleImageAlt(bundle: SupplementBundle): string {
    if (!bundle.items.length) {
      return `${bundle.name} — supplement bundle`;
    }
    const itemsSummary = bundle.items
      .map(
        (item) =>
          `${item.quantity}× ${item.productName}${item.variantSize ? ` (${formatScoopSize(item.variantSize)})` : ''}`,
      )
      .join(', ');
    return `${bundle.name} — includes ${itemsSummary}`;
  }

  @HostListener('window:resize')
  onWindowResize() {
    this.updateBundlesScrollState();
  }

  updateBundlesScrollState() {
    const el = this.bundlesScroller()?.nativeElement;
    if (!el) {
      this.canScrollBundlesPrev.set(false);
      this.canScrollBundlesNext.set(false);
      return;
    }
    const metrics = computeHorizontalScrollMetrics(
      el.scrollLeft,
      el.scrollWidth,
      el.clientWidth,
      this.isScrollerRtl(el),
    );
    this.canScrollBundlesPrev.set(metrics.canScrollPrev);
    this.canScrollBundlesNext.set(metrics.canScrollNext);
  }

  scrollBundles(direction: -1 | 1) {
    const el = this.bundlesScroller()?.nativeElement;
    if (!el) return;
    const delta = computeHorizontalScrollDelta(
      direction,
      this.bundleScrollStep(el),
      this.isScrollerRtl(el),
    );
    el.scrollBy({ left: delta, behavior: this.scrollBehavior() });
  }

  onBundlesKeydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const el = this.bundlesScroller()?.nativeElement;
    if (!el) return;
    const step = this.bundleScrollStep(el);
    const behavior = this.scrollBehavior();
    const isRtl = this.isScrollerRtl(el);

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      el.scrollBy({ left: -step, behavior });
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      el.scrollBy({ left: step, behavior });
    } else if (event.key === 'Home') {
      event.preventDefault();
      el.scrollTo({ left: 0, behavior });
    } else if (event.key === 'End') {
      event.preventDefault();
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      el.scrollTo({ left: isRtl ? -maxScroll : maxScroll, behavior });
    }
  }

  private isScrollerRtl(el: HTMLElement): boolean {
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      return window.getComputedStyle(el).direction === 'rtl';
    }
    return typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  }

  private bundleScrollStep(el: HTMLElement): number {
    const firstCard = el.querySelector<HTMLElement>('.bundle-card');
    if (!firstCard) return Math.max(280, Math.round(el.clientWidth * 0.85));
    let gap = 20;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const parsedGap = Number.parseFloat(window.getComputedStyle(el).columnGap || window.getComputedStyle(el).gap);
      if (Number.isFinite(parsedGap)) gap = parsedGap;
    }
    return Math.max(240, Math.round(firstCard.getBoundingClientRect().width + gap));
  }

  private scrollBehavior(): ScrollBehavior {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return 'auto';
    }
    return 'smooth';
  }
}
