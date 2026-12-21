import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CloudinaryImagePipe } from '../cloudinary-image.pipe';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CartItem, StoreService } from '../store.service';
import { ProductService } from '../product.service';
import { DecimalPipe } from '@angular/common';
import { PaymentMethod, StoreConfigService } from '../store-config.service';
import { environment } from '../../environments/environment';
import { flavorLabel, formatScoopSize, formatVariantLabel } from '../supplement-catalog';
import {
  buildOrderWhatsAppLink,
  normalizeWhatsappRecipient,
} from '../whatsapp-order-message';

/**
 * STORE WHATSAPP NUMBER: where a customer is sent right after placing an order.
 * Digits only, international format, no "+" and no spaces (e.g. '201019113718').
 * Leave it as '' to fall back to the number saved in the store settings.
 */
const STORE_WHATSAPP_NUMBER = '201019113718';

@Component({
  imports: [ReactiveFormsModule, DecimalPipe, RouterLink, CloudinaryImagePipe],
  selector: 'app-checkout',
  styleUrl: './checkout.css',
  templateUrl: './checkout.html',
})
export class Checkout implements OnInit {
  readonly paymentMethod = signal<PaymentMethod | null>(null);
  private fb = inject(FormBuilder);
  private router = inject(Router);
  readonly store = inject(StoreService);
  readonly productService = inject(ProductService);
  readonly storeConfig = inject(StoreConfigService);
  readonly formatScoopSize = formatScoopSize;
  readonly formatVariantLabel = formatVariantLabel;
  readonly complete = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly orderId = signal('');
  readonly orderCode = signal('');
  readonly confirmedTotal = signal<number | null>(null);
  readonly confirmedCurrency = signal('');
  readonly whatsappLink = signal('');
  readonly confirmedOrder = computed(() =>
    this.store.orders().find((o) => o.id === this.orderId()) ?? null,
  );
  /** Areas that are currently marked active — drives the <select> options. */
  readonly activeAreas = computed(() => this.storeConfig.areas().filter((a) => a.active));
  /** True while StoreConfigService is fetching settings + areas. */
  readonly areasLoading = computed(() => this.storeConfig.loading());
  /** Non-empty string when settings/areas failed to load. */
  readonly configError = computed(() => this.storeConfig.error());
  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    phone: ['', [Validators.required, Validators.pattern(/^[+\d][\d\s-]{7,15}$/)]],
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    address: ['', Validators.required],
    city: ['', Validators.required],
    governorate: ['', Validators.required],
    notes: [''],
  });
  async ngOnInit() {
    try { await Promise.all([this.storeConfig.load(), this.productService.refreshCartProducts()]); }
    catch (error) { this.error.set(error instanceof Error ? error.message : 'Could not prepare checkout.'); }
    const firstMethod = this.storeConfig.config()?.payment_methods[0];
    if (firstMethod) this.paymentMethod.set(firstMethod);
  }
  async submit() {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (!this.store.hasCartLines()) {
      this.router.navigate(['/cart']);
      return;
    }
    const unavailableItem = this.store.cart().find((item) => !item.product.active || this.store.variantStock(item.product, item.size, item.color) < 1);
    if (unavailableItem) {
      const variantText = formatVariantLabel(unavailableItem.size, unavailableItem.color);
      const sizeLabel = variantText ? ` (${variantText})` : '';
      this.error.set(`${unavailableItem.product.name}${sizeLabel} is currently unavailable. Please update your cart before placing your order.`);
      return;
    }
    const unavailableBundle = this.store.bundleCart().find((line) => !line.available);
    if (unavailableBundle) {
      this.error.set(`${unavailableBundle.name} is currently unavailable. Please update your cart before placing your order.`);
      return;
    }
    const checkoutDetails = this.form.getRawValue();
    // Validate that the selected governorate code exists as an active area in the
    // loaded config. This catches stale form values and guards against RPC rejection.
    const selectedArea = this.storeConfig.areas().find(
      (a) => a.code === checkoutDetails.governorate && a.active,
    );
    if (!selectedArea) {
      this.error.set(
        this.activeAreas().length === 0
          ? 'No delivery areas are configured yet. Please contact the store.'
          : 'The selected delivery area is no longer available. Please choose another.',
      );
      return;
    }
    const selectedPaymentMethod = this.paymentMethod();
    if (!selectedPaymentMethod) {
      this.error.set('Please select a payment method.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const order = await this.store.placeOrder(checkoutDetails, selectedPaymentMethod);
      this.orderId.set(order.id);
      this.orderCode.set(order.publicCode);
      this.confirmedTotal.set(order.total);
      const effectiveCurrency = order.currencyCode || this.storeConfig.currencyCode();
      this.confirmedCurrency.set(effectiveCurrency);
      this.complete.set(true);

      const whatsappNumber = normalizeWhatsappRecipient(
        STORE_WHATSAPP_NUMBER ||
          this.storeConfig.config()?.whatsapp_number ||
          environment.whatsappNumber,
      );
      const waResult = buildOrderWhatsAppLink(whatsappNumber, {
        storeName: this.storeConfig.storeName(),
        publicCode: order.publicCode,
        customerFirstName: checkoutDetails.firstName,
        customerLastName: checkoutDetails.lastName,
        phone: checkoutDetails.phone,
        areaCode: checkoutDetails.governorate,
        areaName: this.selectedAreaName(checkoutDetails.governorate),
        city: checkoutDetails.city,
        address: checkoutDetails.address,
        notes: checkoutDetails.notes,
        lines: [
          ...order.lines.map((line) => ({
            name: line.product.name,
            size: line.size,
            flavor: flavorLabel(line.color) || null,
            quantity: line.quantity,
            unitPrice: line.product.price,
          })),
          // Bundles: one line at the bundle price, with every included supplement listed under it.
          ...order.bundles.map((bundle) => ({
            name: bundle.name,
            size: null,
            flavor: null,
            quantity: bundle.quantity,
            unitPrice: bundle.unitPrice,
            bundleItems: bundle.items.map((item) => ({
              name: [item.productName, flavorLabel(item.color)].filter(Boolean).join(' — '),
              size: item.size,
              quantity: item.quantity * bundle.quantity,
            })),
          })),
        ],
        subtotal: order.subtotal,
        discount: order.discount,
        couponCode: order.couponCode,
        shippingFee: order.shippingFee,
        total: order.total,
        currencyCode: effectiveCurrency,
        paymentMethod: selectedPaymentMethod,
      });

      if (waResult) {
        this.whatsappLink.set(waResult.url);
        // The order is already saved, so send the customer straight to WhatsApp
        // with the Arabic order summary pre-filled. The confirmation panel stays
        // as the fallback when the number is not configured or popup/redirect is cancelled.
        window.location.assign(waResult.url);
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not place the order. Please try again.');
      void this.productService.refreshCartProducts();
    } finally {
      this.saving.set(false);
    }
  }

  /** Returns the human-readable area name for a given code, falling back to the code itself. */
  selectedAreaName(code: string): string {
    return this.storeConfig.areas().find((a) => a.code === code)?.name ?? code;
  }
  paymentDetails(method: PaymentMethod) {
    const config = this.storeConfig.config();
    return method === 'instapay' ? config?.instapay_details ?? ''
      : method === 'vodafone_cash' ? config?.vodafone_cash_details ?? '' : '';
  }
  estimatedShipping() {
    const config = this.storeConfig.config();
    const code = this.form.controls.governorate.value;
    const area = this.storeConfig.areas().find((item) => item.code === code && item.active);
    if (!config || !area || config.free_shipping_threshold === null) return null;
    return this.store.subtotal() >= config.free_shipping_threshold ? 0 : (area.delivery_fee ?? config.shipping_fee);
  }
  estimatedTotal() { return this.store.subtotal() + (this.estimatedShipping() ?? 0); }
  itemImage(item: CartItem): string {
    const variants = item.product.variants ?? [];
    // Exact size + flavor first; size-only keeps the previous behavior for unflavored items.
    const variantImg = (
      variants.find((v) => v.size === item.size && v.color === item.color && v.image?.trim()) ??
      variants.find((v) => v.size === item.size)
    )?.image?.trim();
    return variantImg || item.product.image || '/images/product-placeholder.svg';
  }
  orderPaymentStatus() {
    const order = this.store.orders().find((item) => item.id === this.orderId());
    const status = order?.paymentStatus;
    const method = order?.paymentMethod ?? this.paymentMethod();
    if (status === 'confirmed') return 'confirmed by the store';
    if (status === 'failed') return 'failed / cancelled';
    if (method === 'cash_on_delivery') return 'due on delivery';
    return 'pending transfer confirmation';
  }

  paymentMethodDisplay(method: PaymentMethod | string | null | undefined): string {
    if (method === 'instapay') return 'InstaPay';
    if (method === 'vodafone_cash') return 'Vodafone Cash';
    if (method === 'cash_on_delivery') return 'Cash on Delivery';
    return 'Not specified';
  }
}
