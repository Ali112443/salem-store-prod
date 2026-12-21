import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CloudinaryImagePipe } from '../../cloudinary-image.pipe';
import { DecimalPipe } from '@angular/common';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { StoreConfigService, PaymentMethod, StoreCoupon } from '../../store-config.service';
import { ProductService } from '../../product.service';
import { BundleService } from '../../bundle.service';
import { Product } from '../../store.service';
import { isValidOptionalHttpsUrl } from '../../supplement-catalog';

function optionalHttpsValidator(control: AbstractControl): ValidationErrors | null {
  const val = String(control.value ?? '').trim();
  if (!val) return null;
  return isValidOptionalHttpsUrl(val) ? null : { httpsUrl: true };
}

@Component({
  selector: 'app-admin-settings',
  imports: [ReactiveFormsModule, RouterLink, DecimalPipe, CloudinaryImagePipe],
  templateUrl: './admin-settings.html',
  styleUrl: './admin-settings.css',
})
export class AdminSettings implements OnInit {
  readonly settings = inject(StoreConfigService);
  readonly productService = inject(ProductService);
  readonly bundleService = inject(BundleService);
  private readonly fb = inject(FormBuilder);

  readonly saving = signal(false);
  readonly alertSaving = signal(false);
  readonly areaSaving = signal(false);
  readonly couponSaving = signal(false);
  readonly discountSaving = signal(false);
  readonly message = signal('');
  readonly messageTone = signal<'info' | 'error'>('info');
  readonly discountPresets = [10, 15, 20, 25, 30];

  readonly activeProducts = computed(() =>
    this.productService.products().filter((p) => p.active !== false),
  );
  readonly discountedProducts = computed(() =>
    this.activeProducts().filter((p) => Boolean(p.oldPrice && p.oldPrice > p.price)),
  );
  readonly activeBundleCount = computed(
    () => this.bundleService.adminBundles().filter((b) => b.active).length,
  );

  readonly alertThresholdControl = this.fb.nonNullable.control(5, [
    Validators.required,
    Validators.min(0),
    Validators.max(10000),
  ]);

  readonly paymentOptions: { value: PaymentMethod; label: string }[] = [
    { value: 'instapay', label: 'InstaPay' },
    { value: 'vodafone_cash', label: 'Vodafone Cash' },
    { value: 'cash_on_delivery', label: 'Cash on Delivery' },
  ];

  readonly form = this.fb.nonNullable.group({
    store_name: ['', [Validators.required, Validators.maxLength(120)]],
    logo_url: ['', [optionalHttpsValidator]],
    primary_color: ['', Validators.pattern(/^$|^#[0-9a-f]{6}$/i)],
    accent_color: ['', Validators.pattern(/^$|^#[0-9a-f]{6}$/i)],
    background_color: ['', Validators.pattern(/^$|^#[0-9a-f]{6}$/i)],
    text_color: ['', Validators.pattern(/^$|^#[0-9a-f]{6}$/i)],
    contact_email: ['', Validators.email],
    contact_phone: [''],
    whatsapp_number: [''],
    whatsapp_url: ['', [optionalHttpsValidator]],
    tiktok_url: ['', [optionalHttpsValidator]],
    instagram_url: ['', [optionalHttpsValidator]],
    facebook_url: ['', [optionalHttpsValidator]],
    instapay_details: [''],
    vodafone_cash_details: [''],
    payment_methods: this.fb.nonNullable.control<PaymentMethod[]>([]),
    currency_code: ['', [Validators.required, Validators.pattern(/^[A-Z]{3}$/)]],
    shipping_fee: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
    free_shipping_threshold: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
    min_order_total: [0, [Validators.required, Validators.min(0)]],
    max_order_total: [100000, [Validators.required, Validators.min(1)]],
    max_pending_orders_per_user: [3, [Validators.required, Validators.min(1), Validators.max(100)]],
    max_orders_per_hour_per_user: [5, [Validators.required, Validators.min(1), Validators.max(100)]],
    unpaid_order_expiry_minutes: [1440, [Validators.required, Validators.min(15), Validators.max(43200)]],
  });

  readonly areaForm = this.fb.nonNullable.group({
    code: ['', [Validators.required, Validators.pattern(/^[a-z0-9_-]{1,64}$/)]],
    name: ['', Validators.required],
    delivery_fee: [0, [Validators.required, Validators.min(0)]],
  });

  readonly couponForm = this.fb.nonNullable.group({
    code: ['', Validators.required],
    percent: [1, [Validators.required, Validators.min(1), Validators.max(100)]],
    active: [true],
    starts_at: [''],
    expires_at: [''],
    min_subtotal: [0, [Validators.required, Validators.min(0)]],
    max_uses: this.fb.control<number | null>(null, [Validators.min(1)]),
    max_uses_per_user: [1, [Validators.required, Validators.min(1)]],
  });

  readonly discountForm = this.fb.nonNullable.group({
    productId: [0, [Validators.required, Validators.min(1)]],
    percent: [15, [Validators.required, Validators.min(1), Validators.max(90)]],
    salePrice: [0, [Validators.required, Validators.min(0.01)]],
  });

  private setFeedback(msg: string, tone: 'info' | 'error' = 'info') {
    this.messageTone.set(tone);
    this.message.set(msg);
  }

  async ngOnInit() {
    await Promise.all([
      this.settings.load(),
      this.productService.load(),
      this.bundleService.loadAdminBundles(),
    ]);
    try {
      await this.settings.loadCoupons();
    } catch (error) {
      this.setFeedback(error instanceof Error ? error.message : 'Could not load coupons', 'error');
    }
    const config = this.settings.config();
    if (config) this.form.patchValue(config);
    const limits = await this.settings.loadAdminLimits();
    if (limits) this.form.patchValue(limits);
    const threshold = await this.settings.loadLowStockThreshold();
    this.alertThresholdControl.setValue(threshold);
    const firstProd = this.activeProducts()[0];
    if (firstProd) this.selectDiscountProduct(firstProd.id);
  }

  async saveAlertThreshold() {
    if (this.alertSaving()) return;
    if (this.alertThresholdControl.invalid) {
      this.alertThresholdControl.markAsTouched();
      return;
    }
    this.alertSaving.set(true);
    this.setFeedback('');
    try {
      await this.settings.saveLowStockThreshold(Number(this.alertThresholdControl.value));
      this.setFeedback('Global low-stock alert threshold saved.');
    } catch (error) {
      this.setFeedback(
        error instanceof Error ? error.message : 'Could not save low-stock threshold',
        'error',
      );
    } finally {
      this.alertSaving.set(false);
    }
  }

  isPaymentEnabled(method: PaymentMethod) {
    return this.form.controls.payment_methods.value.includes(method);
  }

  togglePayment(method: PaymentMethod, enabled: boolean) {
    const current = this.form.controls.payment_methods.value.filter((value) => value !== method);
    this.form.controls.payment_methods.setValue(enabled ? [...current, method] : current);
  }

  async saveSettings() {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.setFeedback('Please fix the highlighted fields (URLs must start with https://).', 'error');
      return;
    }
    this.saving.set(true);
    this.setFeedback('');
    try {
      await this.settings.saveConfig(this.form.getRawValue());
      this.setFeedback('Store settings saved.');
    } catch (error) {
      this.setFeedback(
        error instanceof Error ? error.message : 'Could not save settings',
        'error',
      );
    } finally {
      this.saving.set(false);
    }
  }

  async saveArea() {
    if (this.areaSaving()) return;
    if (this.areaForm.invalid) {
      this.areaForm.markAllAsTouched();
      return;
    }
    this.areaSaving.set(true);
    this.setFeedback('');
    try {
      await this.settings.saveArea({ ...this.areaForm.getRawValue(), active: true });
      this.areaForm.reset({ code: '', name: '', delivery_fee: 0 });
      this.setFeedback('Delivery area saved.');
    } catch (error) {
      this.setFeedback(
        error instanceof Error ? error.message : 'Could not save delivery area',
        'error',
      );
    } finally {
      this.areaSaving.set(false);
    }
  }

  editArea(code: string) {
    const area = this.settings.areas().find((item) => item.code === code);
    if (area) this.areaForm.patchValue({ ...area, delivery_fee: area.delivery_fee ?? 0 });
  }

  async removeArea(code: string) {
    if (this.areaSaving()) return;
    if (!confirm(`Delete delivery area ${code}?`)) return;
    this.areaSaving.set(true);
    this.setFeedback('');
    try {
      await this.settings.removeArea(code);
    } catch (error) {
      this.setFeedback(error instanceof Error ? error.message : 'Could not remove area', 'error');
    } finally {
      this.areaSaving.set(false);
    }
  }

  async removeCoupon(code: string) {
    if (this.couponSaving()) return;
    if (!confirm(`Delete coupon ${code}?`)) return;
    this.couponSaving.set(true);
    this.setFeedback('');
    try {
      await this.settings.removeCoupon(code);
    } catch (error) {
      this.setFeedback(error instanceof Error ? error.message : 'Could not remove coupon', 'error');
    } finally {
      this.couponSaving.set(false);
    }
  }

  async saveCoupon() {
    if (this.couponSaving()) return;
    if (this.couponForm.invalid) {
      this.couponForm.markAllAsTouched();
      return;
    }
    this.couponSaving.set(true);
    this.setFeedback('');
    const value = this.couponForm.getRawValue();
    const coupon: StoreCoupon = {
      ...value,
      code: value.code.trim().toUpperCase(),
      starts_at: value.starts_at ? new Date(value.starts_at).toISOString() : null,
      expires_at: value.expires_at ? new Date(value.expires_at).toISOString() : null,
      max_uses: value.max_uses ? Number(value.max_uses) : null,
    };
    try {
      await this.settings.saveCoupon(coupon);
      this.couponForm.reset({
        code: '',
        percent: 1,
        active: true,
        starts_at: '',
        expires_at: '',
        min_subtotal: 0,
        max_uses: null,
        max_uses_per_user: 1,
      });
      this.setFeedback(`Coupon "${coupon.code}" saved.`);
    } catch (error) {
      this.setFeedback(error instanceof Error ? error.message : 'Could not save coupon', 'error');
    } finally {
      this.couponSaving.set(false);
    }
  }

  editCoupon(code: string) {
    const coupon = this.settings.coupons().find((item) => item.code === code);
    if (!coupon) return;
    const datetime = (value: string | null) =>
      value ? new Date(value).toISOString().slice(0, 16) : '';
    this.couponForm.patchValue({
      ...coupon,
      starts_at: datetime(coupon.starts_at),
      expires_at: datetime(coupon.expires_at),
    });
  }

  /* ========== Supplement Discounts (Special Offers) ========== */
  selectedDiscountProduct(): Product | null {
    const id = Number(this.discountForm.controls.productId.value);
    return this.activeProducts().find((p) => p.id === id) ?? null;
  }

  discountBasePrice(product: Product | null): number {
    if (!product) return 0;
    return product.oldPrice && product.oldPrice > product.price ? product.oldPrice : product.price;
  }

  selectDiscountProduct(productId: number) {
    const product = this.activeProducts().find((p) => p.id === Number(productId));
    if (!product) return;
    const base = this.discountBasePrice(product);
    const pct =
      product.oldPrice && product.oldPrice > product.price
        ? Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)
        : 15;
    const salePrice =
      product.oldPrice && product.oldPrice > product.price
        ? product.price
        : Math.max(1, Math.round(base * (1 - pct / 100)));
    this.discountForm.patchValue({ productId: product.id, percent: pct, salePrice });
  }

  onDiscountPercentChange(rawPercent: number) {
    const product = this.selectedDiscountProduct();
    if (!product) return;
    const pct = Math.max(1, Math.min(90, Number(rawPercent) || 1));
    const base = this.discountBasePrice(product);
    const salePrice = Math.max(1, Math.round(base * (1 - pct / 100)));
    this.discountForm.patchValue({ percent: pct, salePrice }, { emitEvent: false });
  }

  onDiscountSalePriceChange(rawSalePrice: number) {
    const product = this.selectedDiscountProduct();
    if (!product) return;
    const base = this.discountBasePrice(product);
    const sale = Number(rawSalePrice) || 0;
    if (base > 0 && sale > 0 && sale < base) {
      const pct = Math.max(1, Math.min(90, Math.round(((base - sale) / base) * 100)));
      this.discountForm.controls.percent.setValue(pct, { emitEvent: false });
    }
  }

  productDiscountPercent(product: Product): number {
    if (!product.oldPrice || product.oldPrice <= product.price) return 0;
    return Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100);
  }

  async applyProductDiscount() {
    if (this.discountSaving()) return;
    const product = this.selectedDiscountProduct();
    if (!product) {
      this.setFeedback('Please select a supplement first.', 'error');
      return;
    }
    const base = this.discountBasePrice(product);
    const salePrice = Number(this.discountForm.controls.salePrice.value);
    if (!Number.isFinite(salePrice) || salePrice <= 0 || salePrice >= base) {
      this.setFeedback(
        `Sale price must be greater than 0 and strictly lower than the original price (${base}).`,
        'error',
      );
      return;
    }
    this.discountSaving.set(true);
    this.setFeedback('');
    try {
      await this.productService.applyDiscount(product.id, salePrice, base);
      await this.productService.load();
      this.selectDiscountProduct(product.id);
      this.setFeedback(
        `Offer applied to "${product.name}" (now ${this.settings.currencyCode()} ${salePrice}).`,
      );
    } catch (error) {
      this.setFeedback(
        error instanceof Error ? error.message : 'Could not apply supplement discount',
        'error',
      );
    } finally {
      this.discountSaving.set(false);
    }
  }

  async clearProductDiscount(product: Product) {
    if (this.discountSaving()) return;
    const restored = this.discountBasePrice(product);
    this.discountSaving.set(true);
    this.setFeedback('');
    try {
      await this.productService.removeDiscount(product.id, restored);
      await this.productService.load();
      if (this.selectedDiscountProduct()?.id === product.id) {
        this.selectDiscountProduct(product.id);
      }
      this.setFeedback(
        `Offer removed from "${product.name}" (restored to ${this.settings.currencyCode()} ${restored}).`,
      );
    } catch (error) {
      this.setFeedback(
        error instanceof Error ? error.message : 'Could not remove supplement discount',
        'error',
      );
    } finally {
      this.discountSaving.set(false);
    }
  }
}
