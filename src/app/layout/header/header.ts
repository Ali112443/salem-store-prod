import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, NavigationStart, Params, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map, take } from 'rxjs';
import { ThemeService } from '../../theme.service/theme.service';
import { StoreService } from '../../store.service';
import { AuthService } from '../../auth.service';
import { StoreConfigService } from '../../store-config.service';
import {
  BRAND_LOGO_PATH,
  BRAND_LOGO_SRCSET,
  CatalogCategoryFilter,
  DEFAULT_STORE_TAGLINE,
  normalizeCategoryParam,
  SUPPLEMENT_CATEGORIES,
} from '../../supplement-catalog';

export interface CategoryBarTab {
  readonly value: CatalogCategoryFilter;
  readonly label: string;
}

@Component({
  imports: [RouterLink, RouterLinkActive],
  selector: 'app-header',
  templateUrl: './header.html',
  styleUrls: ['./header.css', './header-ui.css'],
})
export class Header {
  readonly auth = inject(AuthService);
  readonly storeConfig = inject(StoreConfigService);
  readonly themeService = inject(ThemeService);
  readonly store = inject(StoreService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly hostEl = inject(ElementRef<HTMLElement>);

  readonly tagline = DEFAULT_STORE_TAGLINE;
  readonly logoUrl = computed(() => {
    const custom = (this.storeConfig.config()?.logo_url ?? '').trim();
    return custom || BRAND_LOGO_PATH;
  });
  /** srcset only applies to the built-in logo; a custom logo_url is used as-is. */
  readonly logoSrcset = computed(() =>
    (this.storeConfig.config()?.logo_url ?? '').trim() ? null : BRAND_LOGO_SRCSET,
  );
  readonly categoryTabs: readonly CategoryBarTab[] = [
    { value: 'All', label: 'All' },
    ...SUPPLEMENT_CATEGORIES,
  ];

  private readonly searchInputRef = viewChild<ElementRef<HTMLInputElement>>('headerSearchInput');
  private readonly adminTriggerRef = viewChild<ElementRef<HTMLButtonElement>>('adminTriggerBtn');

  private readonly routeQuery = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('q') ?? '')),
    { initialValue: this.route.snapshot.queryParamMap.get('q') ?? '' },
  );

  readonly activeCategory = toSignal(
    this.route.queryParamMap.pipe(map((params) => normalizeCategoryParam(params.get('category')))),
    { initialValue: normalizeCategoryParam(this.route.snapshot.queryParamMap.get('category')) },
  );

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  readonly menuOpen = signal(false);
  readonly adminMenuOpen = signal(false);
  readonly searchOpen = signal(false);
  readonly searchQuery = signal('');

  readonly isHomeRoute = computed(() => {
    const pathname = this.currentUrl().split(/[?#]/)[0] || '/';
    return pathname === '/' || pathname === '/home';
  });

  readonly isCatalogRoute = computed(() => {
    const pathname = this.currentUrl().split(/[?#]/)[0] || '/';
    return pathname === '/' || pathname === '/home' || pathname === '/products';
  });

  readonly isAdminRoute = computed(() => {
    const pathname = this.currentUrl().split(/[?#]/)[0] || '/';
    return pathname.startsWith('/admin');
  });

  constructor() {
    effect(() => {
      const q = this.routeQuery();
      this.searchQuery.set(q);
      if (q.trim()) {
        this.searchOpen.set(true);
      }
    });

    // Lock page scrolling while the mobile menu is open.
    effect(() => {
      document.documentElement.classList.toggle('menu-open', this.menuOpen());
    });
    inject(DestroyRef).onDestroy(() => document.documentElement.classList.remove('menu-open'));

    // Covers navigation that doesn't go through a menu link, e.g. the browser Back button.
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu());
  }

  categoryTargetRoute(): string[] {
    return this.isHomeRoute() ? ['/'] : ['/products'];
  }

  categoryQueryParams(category: CatalogCategoryFilter): Params {
    const params: Params = {};
    if (category !== 'All') {
      params['category'] = category;
    }
    const q = this.isCatalogRoute() ? this.routeQuery().trim() : '';
    if (q) {
      params['q'] = q;
    }
    return params;
  }

  isCategoryTabActive(category: CatalogCategoryFilter): boolean {
    return this.isCatalogRoute() && this.activeCategory() === category;
  }

  onCategoryTabClick() {
    this.closeMenu();
    this.closeAdminMenu();
    if (typeof document === 'undefined') return;

    let scrolled = false;
    const scrollToCollection = () => {
      if (scrolled) return;
      const target = document.getElementById('collection');
      if (!target) return;
      scrolled = true;
      const behavior: ScrollBehavior =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth';
      target.scrollIntoView({ behavior, block: 'start' });
    };

    const sub = this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        take(1),
      )
      .subscribe(() => {
        setTimeout(scrollToCollection, 40);
      });

    // Fallback when clicking the already-active category (same URL + fragment).
    setTimeout(() => {
      sub.unsubscribe();
      scrollToCollection();
    }, 120);
  }

  toggleMenu() {
    this.adminMenuOpen.set(false);
    this.menuOpen.update((open) => !open);
  }

  closeMenu() {
    this.menuOpen.set(false);
  }

  toggleAdminMenu(event: Event) {
    event.stopPropagation();
    this.adminMenuOpen.update((open) => !open);
  }

  closeAdminMenu() {
    this.adminMenuOpen.set(false);
  }

  openSearch(event: Event) {
    event.stopPropagation();
    this.adminMenuOpen.set(false);
    this.searchOpen.set(true);
    queueMicrotask(() => this.searchInputRef()?.nativeElement.focus());
  }

  onSearchFocusOut(event: FocusEvent) {
    if (this.searchQuery().trim()) return;
    const next = event.relatedTarget as Node | null;
    const shell = this.hostEl.nativeElement.querySelector('.header-search-shell');
    if (!next || !shell?.contains(next)) {
      this.searchOpen.set(false);
    }
  }

  onAdminFocusOut(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    const dropdown = this.hostEl.nativeElement.querySelector('.admin-dropdown');
    if (next && !dropdown?.contains(next)) {
      this.adminMenuOpen.set(false);
    }
  }

  clearAndCloseSearch() {
    const hadQuery = this.searchQuery().trim().length > 0 || this.routeQuery().trim().length > 0;
    this.searchQuery.set('');
    this.searchOpen.set(false);
    if (hadQuery && this.isCatalogRoute()) {
      const cat = this.activeCategory();
      void this.router.navigate(this.categoryTargetRoute(), {
        queryParams: cat !== 'All' ? { category: cat } : {},
      });
    }
  }

  async submitSearch(event: Event) {
    event.preventDefault();
    const query = this.searchQuery().trim();
    this.closeMenu();
    this.closeAdminMenu();
    if (!query) {
      this.searchOpen.set(false);
    }
    const cat = this.isCatalogRoute() ? this.activeCategory() : 'All';
    const queryParams: Params = {};
    if (cat !== 'All') queryParams['category'] = cat;
    if (query) queryParams['q'] = query;
    await this.router.navigate(['/products'], { queryParams });
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    const target = event.target as Node | null;
    if (!target) return;
    const root = this.hostEl.nativeElement;
    if (this.adminMenuOpen()) {
      const dropdown = root.querySelector('.admin-dropdown');
      if (!dropdown?.contains(target)) {
        this.adminMenuOpen.set(false);
      }
    }
    if (this.searchOpen() && !this.searchQuery().trim()) {
      const searchShell = root.querySelector('.header-search-shell');
      if (!searchShell?.contains(target)) {
        this.searchOpen.set(false);
      }
    }
  }

  @HostListener('document:keydown.escape')
  closeOverlaysOnEscape() {
    if (this.adminMenuOpen()) {
      this.adminMenuOpen.set(false);
      this.adminTriggerRef()?.nativeElement.focus();
    }
    if (this.searchOpen() && !this.searchQuery().trim()) {
      this.searchOpen.set(false);
    }
    this.closeMenu();
  }
}
