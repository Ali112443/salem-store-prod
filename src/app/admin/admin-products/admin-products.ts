import {
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { CloudinaryImagePipe } from '../../cloudinary-image.pipe';
import { parseSortPriority } from '../../catalog-order';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { BundlePickerProduct, ProductDeletePreview, ProductService } from '../../product.service';
import { StockRpcError, validateStockAdjustment } from '../stock-rpc';
import { Product, ProductVariant } from '../../store.service';
import { labelImageFor } from '../../product-label-image';
import { StoreConfigService } from '../../store-config.service';
import { BundleItemDraft, BundleService, SupplementBundle } from '../../bundle.service';
import {
  categoryDisplayLabel,
  cleanStockAlertLabel,
  formatScoopSize,
  formatVariantLabel,
  INTERNAL_NEUTRAL_COLOR,
  isSupplementCategory,
  isValidOptionalHttpsUrl,
  productFlavors,
  SUPPLEMENT_CATEGORIES,
  SupplementCategory,
  validateOldPrice,
} from '../../supplement-catalog';

export type AdminStockFilter = 'all' | 'low' | 'out';
export type AdminProductSort = 'newest' | 'name' | 'stock_asc' | 'price_asc' | 'price_desc';
export type VariantSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface ConfirmActionState {
  title: string;
  body: string;
  confirmLabel: string;
  danger: boolean;
  run: () => Promise<void>;
}

interface BundleDraftRow {
  rowKey: number;
  productId: number;
  variantId: number | null;
  quantity: number;
}

@Component({
  selector: 'app-admin-products',
  imports: [ReactiveFormsModule, DecimalPipe, DatePipe, RouterLink, NgTemplateOutlet, CloudinaryImagePipe],
  templateUrl: './admin-products.html',
  styleUrl: './admin-products.css',
})
export class AdminProducts implements OnInit, OnDestroy {
  readonly productService = inject(ProductService);
  readonly bundleService = inject(BundleService);
  readonly storeConfig = inject(StoreConfigService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);

  readonly supplementCategories = SUPPLEMENT_CATEGORIES;
  readonly presetScoopCounts = ['30', '60', '90', '120'] as const;
  readonly categoryDisplayLabel = categoryDisplayLabel;
  readonly formatScoopSize = formatScoopSize;
  readonly formatVariantLabel = formatVariantLabel;
  readonly cleanStockAlertLabel = cleanStockAlertLabel;

  readonly activeTab = toSignal(
    this.route.queryParamMap.pipe(
      map((p) => (p.get('tab') === 'bundles' ? ('bundles' as const) : ('products' as const))),
    ),
    {
      initialValue:
        this.route.snapshot.queryParamMap.get('tab') === 'bundles'
          ? ('bundles' as const)
          : ('products' as const),
    },
  );

  private readonly focusProductParam = toSignal(
    this.route.queryParamMap.pipe(map((p) => Number(p.get('product') || 0))),
    { initialValue: Number(this.route.snapshot.queryParamMap.get('product') || 0) },
  );

  // Toolbar search, filters, sort & pagination
  readonly searchQuery = signal('');
  readonly categoryFilter = signal<'all' | SupplementCategory>('all');
  readonly activeFilter = signal<'all' | 'active' | 'inactive'>('all');
  readonly stockFilter = signal<AdminStockFilter>('all');
  readonly sortBy = signal<AdminProductSort>('newest');
  readonly pageSize = signal<10 | 20 | 50>(20);
  readonly currentPage = signal(1);
  readonly pageSizeOptions: readonly (10 | 20 | 50)[] = [10, 20, 50];

  // Expandable rows, row actions menu, drawers, modal & toast state
  readonly expandedIds = signal<Record<number, boolean>>({});
  readonly openMenuId = signal<number | null>(null);
  readonly drawerOpen = signal(false);
  readonly bundleDrawerOpen = signal(false);
  readonly confirmDialog = signal<ConfirmActionState | null>(null);
  /** Product whose Hide/Show button is saving. */
  readonly togglingId = signal<number | null>(null);
  /** Product whose delete check is loading. */
  readonly deleteCheckingId = signal<number | null>(null);
  readonly globalThreshold = signal(5);

  // Variant inline quick-stock & per-size image save states
  readonly stockDrafts = signal<Record<number, number>>({});
  /** Variant whose "Adjust (+/-)" panel is open, and the quantity typed there per variant. */
  readonly adjustOpenId = signal<number | null>(null);
  readonly adjustQty = signal<Record<number, number>>({});
  readonly variantSaveState = signal<Record<number, VariantSaveStatus>>({});
  readonly variantErrorText = signal<Record<number, string>>({});
  readonly variantUploadingId = signal<number | null>(null);

  // Product Drawer state
  readonly saving = signal(false);
  readonly message = signal('');
  readonly toastTone = signal<'info' | 'error'>('info');
  readonly editingId = signal<number | null>(null);
  readonly previewImage = signal<string | null>(null);
  readonly previewHoverImage = signal<string | null>(null);
  readonly scoopSizesDraft = signal<string[]>(['30', '60']);
  readonly newScoopInput = signal('');
  /** Visible flavors of the product being edited. Empty = unflavored (stored as the internal 'Standard'). */
  readonly flavorsDraft = signal<string[]>([]);
  readonly newFlavorInput = signal('');
  readonly sizesTouched = signal(false);
  readonly oldPriceDraft = signal('');
  readonly currentPriceSignal = signal(0);

  // Bundle Drawer state
  readonly editingBundleId = signal<number | null>(null);
  readonly bundlePreviewImage = signal<string | null>(null);
  readonly bundleImageUrlDraft = signal('');
  readonly bundleItemsDraft = signal<BundleDraftRow[]>([]);
  /** Every product for the bundle picker (not the paginated admin catalog page). */
  readonly bundlePickerProducts = signal<BundlePickerProduct[]>([]);
  readonly bundlePickerLoading = signal(false);
  /** Variants of products used in the bundle form, loaded on demand by product id. */
  readonly bundleVariants = signal<ReadonlyMap<number, ProductVariant[]>>(new Map());
  private bundlePickerRequest: Promise<void> | null = null;
  readonly bundleItemsTouched = signal(false);
  readonly bundleBusyId = signal<number | null>(null);
  private nextBundleRowKey = 1;

  readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  readonly hoverFileInput = viewChild<ElementRef<HTMLInputElement>>('hoverFileInput');
  readonly bundleFileInput = viewChild<ElementRef<HTMLInputElement>>('bundleFileInput');
  readonly tableScroll = viewChild<ElementRef<HTMLElement>>('tableScroll');
  readonly skeletonRows = [1, 2, 3, 4, 5, 6];

  private file: File | null = null;
  private hoverFile: File | null = null;
  private bundleFile: File | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly variantClearTimers = new Map<number, ReturnType<typeof setTimeout>>();

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(160)]],
    category: ['protein' as SupplementCategory, Validators.required],
    price: [0, [Validators.required, Validators.min(0.01)]],
    description: ['', [Validators.required, Validators.maxLength(2000)]],
    sortPriority: [0, [Validators.min(-1_000_000), Validators.max(1_000_000)]],
  });

  readonly bundleForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(140)]],
    description: ['', [Validators.maxLength(2000)]],
    price: [0, [Validators.required, Validators.min(0.01)]],
    /** Optional "compare at" price; empty = use the included products' total. */
    oldPrice: [null as number | null, [Validators.min(0.01)]],
    sortOrder: [0, [Validators.required, Validators.min(0)]],
    active: [true],
  });

  readonly oldPriceCheck = computed(() =>
    validateOldPrice(this.currentPriceSignal(), this.oldPriceDraft()),
  );

  readonly bundleUrlValid = computed(() => isValidOptionalHttpsUrl(this.bundleImageUrlDraft()));

  readonly bundleRegularValuePreview = computed(() => {
    const prods = new Map<number, BundlePickerProduct>(
      this.bundlePickerProducts().map((p) => [p.id, p]),
    );
    return this.bundleItemsDraft().reduce((sum, row) => {
      const prod = prods.get(row.productId);
      if (!prod) return sum;
      return sum + prod.price * Math.max(1, Number(row.quantity) || 1);
    }, 0);
  });

  readonly hasActiveToolbarFilters = computed(
    () =>
      this.searchQuery().trim().length > 0 ||
      this.categoryFilter() !== 'all' ||
      this.activeFilter() !== 'all' ||
      this.stockFilter() !== 'all' ||
      this.sortBy() !== 'newest',
  );

  readonly filteredProducts = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const cat = this.categoryFilter();
    const act = this.activeFilter();
    const stk = this.stockFilter();
    const sort = this.sortBy();

    const filtered = this.productService.products().filter((p) => {
      if (act === 'active' && !p.active) return false;
      if (act === 'inactive' && p.active) return false;
      if (cat !== 'all' && p.category.trim().toLowerCase() !== cat) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.category.toLowerCase().includes(q) &&
        !String(p.id).includes(q)
      ) {
        return false;
      }
      if (stk === 'out' && this.totalActiveStock(p) > 0) return false;
      if (stk === 'low' && !(this.totalActiveStock(p) > 0 && this.hasLowStockVariant(p))) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'stock_asc') return this.totalActiveStock(a) - this.totalActiveStock(b);
      if (sort === 'price_asc') return a.price - b.price;
      if (sort === 'price_desc') return b.price - a.price;
      return b.id - a.id;
    });
  });

  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredProducts().length / this.pageSize())),
  );

  readonly safePage = computed(() => Math.min(this.currentPage(), this.totalPages()));

  readonly pagedProducts = computed(() => {
    const size = this.pageSize();
    const start = (this.safePage() - 1) * size;
    return this.filteredProducts().slice(start, start + size);
  });

  readonly pageRangeLabel = computed(() => {
    const total = this.filteredProducts().length;
    if (total === 0) return '0 supplements';
    const size = this.pageSize();
    const start = (this.safePage() - 1) * size + 1;
    const end = Math.min(total, start + size - 1);
    return `${start}–${end} of ${total}`;
  });

  constructor() {
    effect(() => {
      const pid = this.focusProductParam();
      if (pid > 0) {
        this.expandedIds.update((cur) => ({ ...cur, [pid]: true }));
        const prod = this.productService.products().find((p) => p.id === pid);
        if (prod) this.searchQuery.set(prod.name);
      }
    });
  }

  async ngOnInit() {
    await Promise.all([
      this.storeConfig.load(),
      this.refreshAdminCatalog(),
      this.bundleService.loadAdminBundles(),
      this.productService.loadRecentStockAlerts(),
      this.storeConfig.loadLowStockThreshold().then((t) => this.globalThreshold.set(t)),
    ]);
  }

  ngOnDestroy() {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    for (const timer of this.variantClearTimers.values()) clearTimeout(timer);
  }

  private notify(text: string, tone: 'info' | 'error' = 'info') {
    this.toastTone.set(tone);
    this.message.set(text);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (text) {
      this.toastTimer = setTimeout(() => this.message.set(''), 4200);
    }
  }

  dismissToast() {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.message.set('');
  }

  refreshAdminCatalog(append = false) {
    return this.productService.loadAdminCatalogPage(this.activeFilter(), append);
  }

  refreshStockAlerts() {
    return this.productService.loadRecentStockAlerts();
  }

  // Toolbar handlers
  onSearchInput(val: string) {
    this.searchQuery.set(val);
    this.currentPage.set(1);
  }

  onCategoryChange(val: string) {
    this.categoryFilter.set(isSupplementCategory(val) ? val : 'all');
    this.currentPage.set(1);
  }

  onActiveFilterChange(val: 'all' | 'active' | 'inactive') {
    this.activeFilter.set(val);
    this.currentPage.set(1);
    void this.refreshAdminCatalog();
  }

  onStockFilterChange(val: AdminStockFilter) {
    this.stockFilter.set(val);
    this.currentPage.set(1);
  }

  onSortChange(val: AdminProductSort) {
    this.sortBy.set(val);
    this.currentPage.set(1);
  }

  onPageSizeChange(size: number) {
    const valid = size === 10 || size === 50 ? size : 20;
    this.pageSize.set(valid);
    this.currentPage.set(1);
    this.scrollTableTop();
  }

  goToPage(page: number) {
    const next = Math.min(this.totalPages(), Math.max(1, page));
    this.currentPage.set(next);
    this.scrollTableTop();
  }

  resetToolbar() {
    this.searchQuery.set('');
    this.categoryFilter.set('all');
    const neededReload = this.activeFilter() !== 'all';
    this.activeFilter.set('all');
    this.stockFilter.set('all');
    this.sortBy.set('newest');
    this.currentPage.set(1);
    if (neededReload) void this.refreshAdminCatalog();
  }

  private scrollTableTop() {
    const el = this.tableScroll()?.nativeElement;
    if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Status & stock helpers
  effectiveThreshold(variant: ProductVariant): number {
    return variant.lowStockThreshold ?? this.globalThreshold();
  }

  isVariantAtOrBelowThreshold(variant: ProductVariant): boolean {
    return variant.active && (variant.stock ?? 0) <= this.effectiveThreshold(variant);
  }

  totalActiveStock(product: Product): number {
    return (product.variants ?? [])
      .filter((v) => v.active)
      .reduce((sum, v) => sum + Math.max(0, Number(v.stock ?? 0)), 0);
  }

  hasLowStockVariant(product: Product): boolean {
    return (product.variants ?? []).some((v) => this.isVariantAtOrBelowThreshold(v));
  }

  productStatusBadge(product: Product): { label: string; toneClass: string } {
    if (!product.active) return { label: 'Inactive', toneClass: 'is-muted' };
    const total = this.totalActiveStock(product);
    if (total === 0) return { label: 'Out of stock', toneClass: 'is-negative' };
    if (this.hasLowStockVariant(product)) return { label: 'Low stock', toneClass: 'is-alert' };
    return { label: 'Active', toneClass: 'is-positive' };
  }

  // Row expansion & actions menu
  isExpanded(productId: number): boolean {
    return Boolean(this.expandedIds()[productId]);
  }

  toggleExpand(productId: number) {
    this.openMenuId.set(null);
    this.expandedIds.update((cur) => ({ ...cur, [productId]: !cur[productId] }));
  }

  toggleActionsMenu(productId: number, event: Event) {
    event.stopPropagation();
    this.openMenuId.update((cur) => (cur === productId ? null : productId));
  }

  @HostListener('document:click')
  closeMenusOnOutsideClick() {
    if (this.openMenuId() !== null) this.openMenuId.set(null);
  }

  @HostListener('document:keydown.escape')
  onEscapeKey() {
    if (this.openMenuId() !== null) {
      this.openMenuId.set(null);
      return;
    }
    if (this.confirmDialog() && !this.saving()) {
      this.confirmDialog.set(null);
      return;
    }
    if (this.bundleDrawerOpen() && !this.saving()) {
      this.cancelBundleEdit();
      return;
    }
    if (this.drawerOpen() && !this.saving()) {
      this.cancelEdit();
    }
  }

  // Scoop Sizes Manager in Product Drawer
  addScoopSize(raw?: string) {
    const candidate = (raw ?? this.newScoopInput()).trim();
    if (!candidate) return;
    if (candidate.length > 32) {
      this.notify('Package size must be 32 characters or fewer.', 'error');
      return;
    }
    const existing = this.scoopSizesDraft();
    if (!existing.includes(candidate)) {
      this.scoopSizesDraft.set([...existing, candidate]);
    }
    if (raw === undefined) {
      this.newScoopInput.set('');
    }
  }

  removeScoopSize(size: string) {
    this.sizesTouched.set(true);
    this.scoopSizesDraft.update((list) => list.filter((s) => s !== size));
  }

  // Flavors Manager in Product Drawer (stored in products.colors / product_variants.color)
  addFlavor(raw?: string) {
    const candidate = (raw ?? this.newFlavorInput()).replace(/\s+/g, ' ').trim();
    if (!candidate) return;
    if (candidate.length > 60) {
      this.notify('Flavor must be 60 characters or fewer.', 'error');
      return;
    }
    if (candidate.toLowerCase() === INTERNAL_NEUTRAL_COLOR.toLowerCase()) {
      this.notify(`"${INTERNAL_NEUTRAL_COLOR}" is reserved for unflavored products. Leave flavors empty instead.`, 'error');
      return;
    }
    const existing = this.flavorsDraft();
    if (!existing.some((f) => f.toLowerCase() === candidate.toLowerCase())) {
      this.flavorsDraft.set([...existing, candidate]);
    }
    if (raw === undefined) {
      this.newFlavorInput.set('');
    }
  }

  removeFlavor(flavor: string) {
    this.flavorsDraft.update((list) => list.filter((f) => f !== flavor));
  }

  onPriceInput(raw: string) {
    this.currentPriceSignal.set(Number(raw) || 0);
  }

  // Add / Edit Product Drawer
  openCreateDrawer() {
    this.openMenuId.set(null);
    this.resetForm();
    this.form.patchValue({
      name: '',
      category: 'protein',
      price: 0,
      description: '',
      sortPriority: 0,
    });
    this.currentPriceSignal.set(0);
    this.oldPriceDraft.set('');
    this.scoopSizesDraft.set(['30', '60']);
    this.sizesTouched.set(false);
    this.flavorsDraft.set([]);
    this.newFlavorInput.set('');
    this.drawerOpen.set(true);
  }

  startEdit(product: Product) {
    this.openMenuId.set(null);
    this.editingId.set(product.id);
    this.previewImage.set(product.image || null);
    this.previewHoverImage.set(product.images?.[1] || labelImageFor(product.name) || null);
    const normalizedCat: SupplementCategory = isSupplementCategory(product.category)
      ? (product.category.trim().toLowerCase() as SupplementCategory)
      : 'protein';

    this.form.patchValue({
      name: product.name,
      category: normalizedCat,
      price: product.price,
      description: product.description,
      sortPriority: product.sortPriority ?? 0,
    });
    this.currentPriceSignal.set(product.price);
    this.oldPriceDraft.set(product.oldPrice ? String(product.oldPrice) : '');
    const sizes = product.sizes.map((s) => s.trim()).filter(Boolean);
    this.scoopSizesDraft.set(sizes.length ? sizes : ['30']);
    this.newScoopInput.set('');
    this.sizesTouched.set(false);
    // Keep the product's flavors (colors other than the internal 'Standard') so saving never drops them.
    this.flavorsDraft.set(productFlavors(product.colors));
    this.newFlavorInput.set('');
    this.file = null;
    this.hoverFile = null;
    const input = this.fileInput();
    if (input) input.nativeElement.value = '';
    const hoverInput = this.hoverFileInput();
    if (hoverInput) hoverInput.nativeElement.value = '';
    this.drawerOpen.set(true);
  }

  cancelEdit() {
    this.drawerOpen.set(false);
    this.resetForm();
  }

  private resetForm() {
    this.form.reset({
      name: '',
      category: 'protein',
      price: 0,
      description: '',
      sortPriority: 0,
    });
    this.file = null;
    this.hoverFile = null;
    this.editingId.set(null);
    this.previewImage.set(null);
    this.previewHoverImage.set(null);
    this.oldPriceDraft.set('');
    this.currentPriceSignal.set(0);
    this.scoopSizesDraft.set(['30', '60']);
    this.newScoopInput.set('');
    this.sizesTouched.set(false);
    this.flavorsDraft.set([]);
    this.newFlavorInput.set('');
    const input = this.fileInput();
    if (input) input.nativeElement.value = '';
    const hoverInput = this.hoverFileInput();
    if (hoverInput) hoverInput.nativeElement.value = '';
  }

  onFile(event: Event) {
    const selected = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file = selected;
  }

  /** Optional second image (hover / nutrition facts), saved as images[1]. */
  onHoverFile(event: Event) {
    this.hoverFile = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  async submit() {
    if (this.saving()) return;
    const editing = this.editingId();
    const file = this.file;
    const hoverFile = this.hoverFile;

    // Commit any pending typed scoop number before validating
    if (this.newScoopInput().trim()) {
      this.addScoopSize();
    }
    if (this.newFlavorInput().trim()) {
      this.addFlavor();
    }
    this.sizesTouched.set(true);

    const sizes = this.scoopSizesDraft();
    const oldCheck = validateOldPrice(this.form.controls.price.value, this.oldPriceDraft());

    if (!oldCheck.valid) {
      this.form.markAllAsTouched();
      this.notify(oldCheck.error || 'Original price must be greater than current price.', 'error');
      return;
    }

    if (this.form.invalid || sizes.length === 0 || (!editing && !file)) {
      this.form.markAllAsTouched();
      if (sizes.length === 0) {
        this.notify('Add at least one package size in scoops (for example 30 or 60).', 'error');
      } else {
        this.notify(
          editing
            ? 'Please fill in all required supplement fields.'
            : 'Fill in all required fields and choose a main image.',
          'error',
        );
      }
      return;
    }

    this.saving.set(true);
    try {
      const value = this.form.getRawValue();
      const data = {
        name: value.name.trim(),
        category: value.category,
        price: Number(value.price),
        old_price: oldCheck.parsed,
        description: value.description.trim(),
        sort_priority: parseSortPriority(value.sortPriority),
        // Unflavored products keep the internal neutral value exactly as before.
        colors: this.flavorsDraft().length ? this.flavorsDraft() : [INTERNAL_NEUTRAL_COLOR],
        sizes,
      };

      // Main image first, then the optional hover image; the service stores them in that order.
      const image = file ? await this.productService.uploadImage(file) : undefined;
      const hoverImage = hoverFile ? await this.productService.uploadImage(hoverFile) : undefined;
      if (editing) {
        await this.productService.update(editing, {
          ...data,
          ...(image ? { image } : {}),
          ...(hoverImage ? { hoverImage } : {}),
        });
        this.notify('Supplement updated.');
      } else {
        await this.productService.create({ ...data, image: image!, hoverImage });
        this.notify('Supplement added.');
      }
      await this.refreshAdminCatalog();
      this.drawerOpen.set(false);
      this.resetForm();
    } catch (e) {
      this.notify(e instanceof Error ? e.message : 'Could not save supplement', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  // Per-size Variant Image Upload & Clear
  async onVariantImageSelected(variant: ProductVariant, event: Event) {
    const input = event.target as HTMLInputElement;
    const selected = input.files?.[0] ?? null;
    input.value = '';
    if (!selected || this.variantUploadingId() !== null) return;

    this.variantUploadingId.set(variant.id);
    this.setVariantStatus(variant.id, 'saving');
    try {
      const uploadedUrl = await this.productService.uploadImage(selected);
      await this.productService.setVariantImage(variant.id, uploadedUrl, variant.image ?? null);
      this.setVariantStatus(variant.id, 'saved');
      this.notify(`Updated image for ${formatVariantLabel(variant.size, variant.color)}.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not upload size image.';
      this.setVariantStatus(variant.id, 'error', msg);
      this.notify(msg, 'error');
    } finally {
      this.variantUploadingId.set(null);
    }
  }

  async clearVariantImage(variant: ProductVariant) {
    if (!variant.image || this.variantUploadingId() !== null) return;
    this.variantUploadingId.set(variant.id);
    this.setVariantStatus(variant.id, 'saving');
    try {
      await this.productService.setVariantImage(variant.id, null, variant.image);
      this.setVariantStatus(variant.id, 'saved');
      this.notify(`Cleared custom image for ${formatVariantLabel(variant.size, variant.color)}.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not clear size image.';
      this.setVariantStatus(variant.id, 'error', msg);
      this.notify(msg, 'error');
    } finally {
      this.variantUploadingId.set(null);
    }
  }

  // Confirm Modal Actions
  /**
   * Delete is the rare, permanent action. It first asks the database what
   * would be removed; a supplement that appears in any order cannot be
   * deleted, and the dialog offers to hide it instead.
   */
  async requestRemove(product: Product) {
    this.openMenuId.set(null);
    if (this.deleteCheckingId() !== null) return;
    this.deleteCheckingId.set(product.id);
    let preview: ProductDeletePreview;
    try {
      preview = await this.productService.getDeletePreview(product.id);
    } catch (e) {
      this.notify(e instanceof Error ? e.message : 'Could not check this supplement.', 'error');
      return;
    } finally {
      this.deleteCheckingId.set(null);
    }

    if (!preview.can_delete) {
      const orders = `${preview.order_count} ${preview.order_count === 1 ? 'order' : 'orders'}`;
      this.confirmDialog.set({
        title: 'This supplement cannot be deleted',
        body: product.active
          ? `"${product.name}" is in ${orders}. Deleting it would break those orders' history. Hide it instead: customers will no longer see it, and you can show it again any time.`
          : `"${product.name}" is in ${orders}. Deleting it would break those orders' history. It is already hidden from customers.`,
        confirmLabel: product.active ? 'Hide instead' : 'OK',
        danger: false,
        run: async () => {
          if (product.active) await this.setProductActive(product, false);
        },
      });
      return;
    }

    const variants = `${preview.variant_count} ${preview.variant_count === 1 ? 'size/flavor' : 'sizes/flavors'}`;
    const bundles = preview.bundle_count
      ? ` It will also be removed from ${preview.bundle_count} ${preview.bundle_count === 1 ? 'bundle' : 'bundles'}.`
      : '';
    this.confirmDialog.set({
      title: 'Delete supplement permanently?',
      body: `"${product.name}" and its ${variants} will be deleted, with their images.${bundles} This cannot be undone. To only take it off the store, hide it instead.`,
      confirmLabel: `Delete supplement and ${variants}`,
      danger: true,
      run: async () => {
        const result = await this.productService.remove(product.id);
        await this.refreshAdminCatalog();
        if (this.editingId() === product.id) this.cancelEdit();
        if (result.storage_warning) {
          this.notify(result.storage_warning, 'error');
        } else {
          this.notify(
            `Supplement deleted with ${result.deleted_variants} ${result.deleted_variants === 1 ? 'size/flavor' : 'sizes/flavors'}.`,
          );
        }
      },
    });
  }

  /** The main per-row action: hide or show a supplement in the store. */
  async toggleActive(product: Product) {
    this.openMenuId.set(null);
    if (this.togglingId() !== null) return;
    this.togglingId.set(product.id);
    try {
      await this.setProductActive(product, !product.active);
    } catch (e) {
      this.notify(e instanceof Error ? e.message : 'Could not update the supplement.', 'error');
    } finally {
      this.togglingId.set(null);
    }
  }

  private async setProductActive(product: Product, active: boolean) {
    await this.productService.setActive(product.id, active);
    await this.refreshAdminCatalog();
    this.notify(
      active
        ? `"${product.name}" is visible in the store again.`
        : `"${product.name}" is hidden from customers.`,
    );
  }

  requestToggleVariant(variant: ProductVariant) {
    const nextActive = !variant.active;
    const label = formatVariantLabel(variant.size, variant.color);
    this.confirmDialog.set({
      title: `${nextActive ? 'Enable' : 'Disable'} package size?`,
      body: `${nextActive ? 'Enable' : 'Disable'} ${label}?`,
      confirmLabel: nextActive ? 'Enable size' : 'Disable size',
      danger: !nextActive,
      run: async () => {
        await this.productService.setVariantActive(variant.id, nextActive);
        await this.refreshAdminCatalog();
        this.notify(`${label} ${nextActive ? 'enabled' : 'disabled'}.`);
      },
    });
  }

  async confirmModalAction() {
    const dialog = this.confirmDialog();
    if (!dialog || this.saving()) return;
    this.saving.set(true);
    try {
      await dialog.run();
      this.confirmDialog.set(null);
    } catch (e) {
      this.confirmDialog.set(null);
      this.notify(e instanceof Error ? e.message : 'Action failed', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  // Quick Variant Stock Editor (- / input / +) & Threshold Override
  displayedVariantStock(variant: ProductVariant): number {
    const draft = this.stockDrafts()[variant.id];
    return draft !== undefined ? draft : Math.max(0, Number(variant.stock ?? 0));
  }

  onVariantDraftInput(variant: ProductVariant, raw: string) {
    const parsed = Math.max(0, Math.floor(Number(raw) || 0));
    this.stockDrafts.update((cur) => ({ ...cur, [variant.id]: parsed }));
  }

  async stepVariantStock(variant: ProductVariant, delta: number) {
    const current = this.displayedVariantStock(variant);
    const next = Math.max(0, current + delta);
    if (next === current && current === (variant.stock ?? 0)) return;
    this.stockDrafts.update((cur) => ({ ...cur, [variant.id]: next }));
    await this.commitVariantStock(variant, String(next));
  }

  async commitVariantStock(variant: ProductVariant, rawValue: string) {
    const trimmed = rawValue.trim();
    const parsed = trimmed === '' ? 0 : Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0) {
      this.setVariantStatus(variant.id, 'error', 'Enter a whole number ≥ 0');
      return;
    }
    const existing = Number(variant.stock ?? 0);
    if (parsed === existing && this.variantSaveState()[variant.id] !== 'error') {
      this.stockDrafts.update((cur) => {
        const copy = { ...cur };
        delete copy[variant.id];
        return copy;
      });
      return;
    }

    this.setVariantStatus(variant.id, 'saving');
    try {
      // "expected" = the stock the admin saw (loaded value), so concurrent orders are never overwritten.
      await this.productService.setVariantStock(variant.id, existing, parsed);
      this.clearStockDraft(variant.id);
      this.setVariantStatus(variant.id, 'saved');
    } catch (error) {
      // On STOCK_CHANGED the service already reloaded the row; drop the stale draft so the input shows
      // the fresh value, and let the admin review and save again (no silent retry).
      if (error instanceof StockRpcError && error.kind === 'stock_changed') this.clearStockDraft(variant.id);
      this.setVariantStatus(
        variant.id,
        'error',
        error instanceof Error ? error.message : 'Could not save stock',
      );
    }
  }

  private clearStockDraft(variantId: number) {
    this.stockDrafts.update((cur) => {
      const copy = { ...cur };
      delete copy[variantId];
      return copy;
    });
  }

  // "Adjust (+/-)": relative changes for received / damaged units (admin_adjust_variant_stock).
  toggleAdjust(variant: ProductVariant) {
    this.adjustOpenId.update((open) => (open === variant.id ? null : variant.id));
  }

  adjustQtyFor(variant: ProductVariant): number {
    return this.adjustQty()[variant.id] ?? 1;
  }

  onAdjustQtyInput(variant: ProductVariant, raw: string) {
    const parsed = Math.max(0, Math.floor(Number(raw) || 0));
    this.adjustQty.update((cur) => ({ ...cur, [variant.id]: parsed }));
  }

  /** Error text for the pending adjustment, or '' when it is valid. */
  adjustProblem(variant: ProductVariant, direction: 1 | -1): string {
    return validateStockAdjustment(Math.max(0, Number(variant.stock ?? 0)), direction * this.adjustQtyFor(variant)) ?? '';
  }

  async applyAdjustment(variant: ProductVariant, direction: 1 | -1) {
    const delta = direction * this.adjustQtyFor(variant);
    const current = Math.max(0, Number(variant.stock ?? 0));
    const problem = validateStockAdjustment(current, delta);
    if (problem) {
      this.setVariantStatus(variant.id, 'error', problem);
      return;
    }
    this.setVariantStatus(variant.id, 'saving');
    try {
      await this.productService.adjustVariantStock(variant.id, delta, current);
      this.clearStockDraft(variant.id);
      this.adjustQty.update((cur) => ({ ...cur, [variant.id]: 1 }));
      this.adjustOpenId.set(null);
      this.setVariantStatus(variant.id, 'saved');
    } catch (error) {
      this.setVariantStatus(variant.id, 'error', error instanceof Error ? error.message : 'Could not adjust stock');
    }
  }

  private setVariantStatus(id: number, status: VariantSaveStatus, errMsg = '') {
    const prevTimer = this.variantClearTimers.get(id);
    if (prevTimer) clearTimeout(prevTimer);

    this.variantSaveState.update((cur) => ({ ...cur, [id]: status }));
    this.variantErrorText.update((cur) => ({ ...cur, [id]: errMsg }));

    if (status === 'saved') {
      const timer = setTimeout(() => {
        this.variantSaveState.update((cur) => ({ ...cur, [id]: 'idle' }));
        this.variantClearTimers.delete(id);
      }, 2200);
      this.variantClearTimers.set(id, timer);
    }
  }

  async setVariantThreshold(id: number, rawValue: string) {
    const trimmed = rawValue.trim();
    const threshold = trimmed === '' ? null : Number(trimmed);
    this.setVariantStatus(id, 'saving');
    try {
      await this.productService.setVariantThreshold(id, threshold);
      this.setVariantStatus(id, 'saved');
      this.notify(
        threshold === null
          ? 'Size alert threshold reset to global default.'
          : 'Size alert threshold updated.',
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not update alert threshold';
      this.setVariantStatus(id, 'error', msg);
      this.notify(msg, 'error');
    }
  }

  // =========================================================================
  // Phase 3.2: Admin Bundles CRUD & Ordering
  // =========================================================================
  variantsForProduct(productId: number): ProductVariant[] {
    return (this.bundleVariants().get(productId) ?? []).filter((v) => v.active);
  }

  /** Loads the full picker list once (again after a failure). Concurrent callers share one request. */
  private ensureBundlePicker(): Promise<void> {
    if (this.bundlePickerProducts().length) return Promise.resolve();
    this.bundlePickerRequest ??= (async () => {
      this.bundlePickerLoading.set(true);
      try {
        this.bundlePickerProducts.set(await this.productService.loadAllProductsForBundlePicker());
      } catch (error) {
        this.notify(error instanceof Error ? error.message : 'Could not load products for the bundle picker.', 'error');
      } finally {
        this.bundlePickerLoading.set(false);
        this.bundlePickerRequest = null;
      }
    })();
    return this.bundlePickerRequest;
  }

  /** Fetches variants for products not loaded yet (same public view the catalog uses). */
  private async ensureBundleVariants(productIds: number[]): Promise<void> {
    const known = this.bundleVariants();
    const missing = [...new Set(productIds)].filter((id) => id > 0 && !known.has(id));
    if (!missing.length) return;
    try {
      const fetched = await this.productService.fetchPublicVariantsByProductIds(missing);
      this.bundleVariants.update((cur) => {
        const next = new Map(cur);
        for (const id of missing) next.set(id, fetched.get(id) ?? []);
        return next;
      });
    } catch (error) {
      this.notify(error instanceof Error ? error.message : 'Could not load package sizes.', 'error');
    }
  }

  async openCreateBundleDrawer() {
    this.resetBundleForm();
    const existing = this.bundleService.adminBundles();
    const nextSort =
      existing.length > 0 ? Math.max(...existing.map((b) => b.sortOrder)) + 10 : 10;
    this.bundleForm.patchValue({
      name: '',
      description: '',
      price: 0,
      sortOrder: nextSort,
      active: true,
    });
    this.bundleDrawerOpen.set(true);
    await this.ensureBundlePicker();
    const defaultProd = this.bundlePickerProducts()[0];
    // Still creating, and the admin has not added a row while the list was loading.
    if (!defaultProd || this.editingBundleId() !== null || this.bundleItemsDraft().length) return;
    await this.ensureBundleVariants([defaultProd.id]);
    if (this.editingBundleId() !== null || this.bundleItemsDraft().length) return;
    this.bundleItemsDraft.set([
      {
        rowKey: this.nextBundleRowKey++,
        productId: defaultProd.id,
        variantId: this.variantsForProduct(defaultProd.id)[0]?.id ?? null,
        quantity: 1,
      },
    ]);
  }

  startEditBundle(bundle: SupplementBundle) {
    this.resetBundleForm();
    this.editingBundleId.set(bundle.id);
    this.bundlePreviewImage.set(bundle.rawImage);
    this.bundleImageUrlDraft.set(bundle.rawImage ?? '');
    this.bundleForm.patchValue({
      name: bundle.name,
      description: bundle.description,
      price: bundle.price,
      oldPrice: bundle.oldPrice,
      sortOrder: bundle.sortOrder,
      active: bundle.active,
    });
    this.bundleItemsDraft.set(
      bundle.items.map((item) => ({
        rowKey: this.nextBundleRowKey++,
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
      })),
    );
    this.bundleDrawerOpen.set(true);
    void this.ensureBundlePicker();
    void this.ensureBundleVariants(bundle.items.map((item) => item.productId));
  }

  cancelBundleEdit() {
    this.bundleDrawerOpen.set(false);
    this.resetBundleForm();
  }

  private resetBundleForm() {
    this.bundleForm.reset({
      name: '',
      description: '',
      price: 0,
      oldPrice: null,
      sortOrder: 0,
      active: true,
    });
    this.editingBundleId.set(null);
    this.bundlePreviewImage.set(null);
    this.bundleImageUrlDraft.set('');
    this.bundleItemsDraft.set([]);
    this.bundleItemsTouched.set(false);
    this.bundleFile = null;
    const input = this.bundleFileInput();
    if (input) input.nativeElement.value = '';
  }

  onBundleFile(event: Event) {
    const selected = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.bundleFile = selected;
  }

  clearBundleImage() {
    this.bundleFile = null;
    this.bundlePreviewImage.set(null);
    this.bundleImageUrlDraft.set('');
    const input = this.bundleFileInput();
    if (input) input.nativeElement.value = '';
  }

  async addBundleItemRow() {
    await this.ensureBundlePicker();
    const prods = this.bundlePickerProducts();
    if (!prods.length) {
      this.notify('Add at least one supplement before creating a bundle.', 'error');
      return;
    }
    const existingIds = new Set(this.bundleItemsDraft().map((r) => r.productId));
    const candidate = prods.find((p) => !existingIds.has(p.id)) ?? prods[0];
    const rowKey = this.nextBundleRowKey++;
    this.bundleItemsDraft.update((rows) => [
      ...rows,
      { rowKey, productId: candidate.id, variantId: null, quantity: 1 },
    ]);
    await this.ensureBundleVariants([candidate.id]);
    this.setFirstVariantIfStillProduct(rowKey, candidate.id);
  }

  /** After variants load, pick the first size, unless the admin changed the row meanwhile. */
  private setFirstVariantIfStillProduct(rowKey: number, productId: number) {
    const firstVariant = this.variantsForProduct(productId)[0]?.id ?? null;
    this.bundleItemsDraft.update((rows) =>
      rows.map((r) => (r.rowKey === rowKey && r.productId === productId && r.variantId === null ? { ...r, variantId: firstVariant } : r)),
    );
  }

  removeBundleItemRow(rowKey: number) {
    this.bundleItemsTouched.set(true);
    this.bundleItemsDraft.update((rows) => rows.filter((r) => r.rowKey !== rowKey));
  }

  async onBundleRowProductChange(rowKey: number, rawProductId: string) {
    const productId = Number(rawProductId);
    this.bundleItemsDraft.update((rows) =>
      rows.map((r) => (r.rowKey === rowKey ? { ...r, productId, variantId: null } : r)),
    );
    await this.ensureBundleVariants([productId]);
    this.setFirstVariantIfStillProduct(rowKey, productId);
  }

  onBundleRowVariantChange(rowKey: number, rawVariantId: string) {
    const variantId = rawVariantId ? Number(rawVariantId) : null;
    this.bundleItemsDraft.update((rows) =>
      rows.map((r) => (r.rowKey === rowKey ? { ...r, variantId } : r)),
    );
  }

  onBundleRowQtyChange(rowKey: number, rawQty: string) {
    const quantity = Math.min(20, Math.max(1, Math.floor(Number(rawQty) || 1)));
    this.bundleItemsDraft.update((rows) =>
      rows.map((r) => (r.rowKey === rowKey ? { ...r, quantity } : r)),
    );
  }

  async submitBundle() {
    if (this.saving()) return;
    this.bundleItemsTouched.set(true);

    if (!this.bundleUrlValid()) {
      this.notify('Bundle image URL must start with https:// (or upload a file instead).', 'error');
      return;
    }

    const items: BundleItemDraft[] = this.bundleItemsDraft()
      .filter((r) => r.productId > 0)
      .map((r) => ({
        productId: r.productId,
        variantId: r.variantId,
        quantity: Math.min(20, Math.max(1, Math.floor(Number(r.quantity) || 1))),
      }));

    if (this.bundleForm.invalid || items.length === 0) {
      this.bundleForm.markAllAsTouched();
      this.notify(
        items.length === 0
          ? 'Choose at least one included supplement for this bundle.'
          : 'Enter a bundle name (2–140 characters) and a price greater than 0.',
        'error',
      );
      return;
    }

    this.saving.set(true);
    try {
      const val = this.bundleForm.getRawValue();
      let image: string | null = this.bundleImageUrlDraft().trim() || null;
      if (this.bundleFile) {
        image = await this.productService.uploadImage(this.bundleFile);
      }

      const editingId = this.editingBundleId();
      await this.bundleService.saveBundle({
        id: editingId,
        name: val.name.trim(),
        description: val.description.trim(),
        price: Number(val.price),
        oldPrice:
          val.oldPrice === null || String(val.oldPrice).trim() === '' || !(Number(val.oldPrice) > 0)
            ? null
            : Number(val.oldPrice),
        image,
        active: val.active,
        sortOrder: Math.max(0, Math.floor(Number(val.sortOrder) || 0)),
        items,
      });

      this.notify(editingId ? 'Bundle updated.' : 'Bundle created.');
      this.bundleDrawerOpen.set(false);
      this.resetBundleForm();
    } catch (e) {
      this.notify(e instanceof Error ? e.message : 'Could not save bundle.', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  async moveBundleOrder(bundleId: number, direction: -1 | 1) {
    if (this.bundleBusyId() !== null) return;
    this.bundleBusyId.set(bundleId);
    try {
      await this.bundleService.moveBundle(bundleId, direction);
    } catch (e) {
      this.notify(e instanceof Error ? e.message : 'Could not reorder bundle.', 'error');
    } finally {
      this.bundleBusyId.set(null);
    }
  }

  async toggleBundleActive(bundle: SupplementBundle) {
    if (this.bundleBusyId() !== null) return;
    const nextActive = !bundle.active;
    this.bundleBusyId.set(bundle.id);
    try {
      await this.bundleService.setBundleActive(bundle.id, nextActive);
      this.notify(`Bundle "${bundle.name}" ${nextActive ? 'activated' : 'deactivated'}.`);
    } catch (e) {
      this.notify(e instanceof Error ? e.message : 'Could not update bundle status.', 'error');
    } finally {
      this.bundleBusyId.set(null);
    }
  }

  requestDeleteBundle(bundle: SupplementBundle) {
    this.confirmDialog.set({
      title: 'Delete bundle?',
      body: `Permanently delete bundle "${bundle.name}"? Included supplements themselves will remain untouched.`,
      confirmLabel: 'Delete bundle',
      danger: true,
      run: async () => {
        await this.bundleService.deleteBundle(bundle.id);
        if (this.editingBundleId() === bundle.id) this.cancelBundleEdit();
        this.notify('Bundle deleted.');
      },
    });
  }
}
