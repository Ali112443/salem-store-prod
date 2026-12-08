import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CartItem, StoreService } from '../store.service';
import { ProductService } from '../product.service';
import { DecimalPipe } from '@angular/common';
import { PaymentMethod, StoreConfigService } from '../store-config.service';
import { environment } from '../../environments/environment';
import { formatScoopSize } from '../supplement-catalog';

/**
 * STORE WHATSAPP NUMBER: where a customer is sent right after placing an order.
 * Digits only, international format, no "+" and no spaces (e.g. '201019113718').
 * Leave it as '' to fall back to the number saved in the store settings.
 */
const STORE_WHATSAPP_NUMBER = '201019113718';

function normalizeWhatsappRecipient(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || /x{2,}/i.test(trimmed)) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10) return '';
  if (/^01[0125]\d{8}$/.test(digits)) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

@Component({
  imports: [ReactiveFormsModule, DecimalPipe, RouterLink],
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
    if (!this.store.cart().length) {
      this.router.navigate(['/cart']);
      return;
    }
    const unavailableItem = this.store.cart().find((item) => !item.product.active || this.store.variantStock(item.product, item.size, item.color) < 1);
    if (unavailableItem) {
      const sizeLabel = unavailableItem.size ? ` (${formatScoopSize(unavailableItem.size)})` : '';
      this.error.set(`${unavailableItem.product.name}${sizeLabel} is currently unavailable. Please update your cart before placing your order.`);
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
      this.confirmedCurrency.set(order.currencyCode || this.storeConfig.currencyCode());
      this.complete.set(true);
      const orderMessage = this.buildWhatsAppMessage(
        checkoutDetails,
        order.lines,
        order.total,
        selectedPaymentMethod,
        order.currencyCode || this.storeConfig.currencyCode(),
      );
      const whatsappNumber = normalizeWhatsappRecipient(
        STORE_WHATSAPP_NUMBER ||
          this.storeConfig.config()?.whatsapp_number ||
          environment.whatsappNumber,
      );
      if (whatsappNumber) {
        const whatsappMessage = `Order Reference: ${order.publicCode}\n${orderMessage}`;
        const whatsappLink = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(whatsappMessage)}`;
        this.whatsappLink.set(whatsappLink);
        // The order is already saved, so send the customer straight to WhatsApp
        // with the order pre-filled. The confirmation panel stays as the
        // fallback for when the number is not configured.
        window.location.assign(whatsappLink);
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not place the order. Please try again.');
      void this.productService.refreshCartProducts();
    } finally {
      this.saving.set(false);
    }
  }

  private buildWhatsAppMessage(
    details: ReturnType<typeof this.form.getRawValue>,
    cart: CartItem[],
    orderTotal: number,
    paymentMethod: PaymentMethod,
    currencyCode: string,
  ): string {
    const paymentName = paymentMethod === 'instapay' ? 'InstaPay'
      : paymentMethod === 'vodafone_cash' ? 'Vodafone Cash' : 'Cash on Delivery';
    const products = cart
      .map(
        ({ product, quantity, size }) =>
          `• ${product.name}${size ? ' (' + formatScoopSize(size) + ')' : ''} × ${quantity} — ${currencyCode} ${product.price * quantity}`,
      )
      .join('\n');

    return [
      `New Order — ${this.storeConfig.storeName()}`,
      `Name: ${details.firstName} ${details.lastName}`,
      `Phone: ${details.phone}`,
      `Email: ${details.email}`,
      `Address: ${details.address}, ${details.city}, ${this.selectedAreaName(details.governorate)}`,
      `Payment: ${paymentName}`,
      paymentMethod === 'cash_on_delivery' ? 'Payment due on delivery.' : `Payment status: ${this.paymentStatusLabel(paymentMethod)}`,
      'Items:',
      products,
      `Total: ${currencyCode} ${orderTotal}`,
      details.notes ? `Notes: ${details.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  paymentStatusLabel(method: PaymentMethod) { return method === 'cash_on_delivery' ? 'Due on delivery' : 'Pending verification'; }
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
    const variantImg = (item.product.variants ?? [])
      .find((v) => v.size === item.size)
      ?.image?.trim();
    return variantImg || item.product.image || '/images/product-placeholder.svg';
  }
  orderPaymentStatus() {
    const status = this.store.orders().find((order) => order.id === this.orderId())?.paymentStatus;
    if (status === 'confirmed') return 'confirmed by the store';
    if (status === 'failed') return 'failed / cancelled';
    return 'pending confirmation';
  }
  
}
