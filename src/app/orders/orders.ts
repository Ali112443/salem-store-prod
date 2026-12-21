import { DatePipe, DecimalPipe } from '@angular/common';
import { CloudinaryImagePipe } from '../cloudinary-image.pipe';
import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreService } from '../store.service';
import { AuthService } from '../auth.service';
import { StoreConfigService } from '../store-config.service';
import { canCancelAndRestoreStock, canShipOrder, orderProgressIndex } from '../order-rules.mjs';
import { formatScoopSize, formatVariantLabel } from '../supplement-catalog';
import type { Order } from '../store.service';
import {
  canMarkPaymentFailed,
  canReturnRestock,
  failedPaymentChange,
  holdsStockAfterFailedPayment,
  restockPreview,
  validateReturnReason,
  type FailedPaymentChoice,
} from './order-admin-actions';

export interface FormattedShipping {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

@Component({
  imports: [RouterLink, DecimalPipe, DatePipe, CloudinaryImagePipe],
  selector: 'app-orders',
  styleUrl: './orders.css',
  templateUrl: './orders.html',
})
export class Orders implements OnInit {
  readonly store = inject(StoreService);
  readonly auth = inject(AuthService);
  readonly storeConfig = inject(StoreConfigService);
  readonly formatScoopSize = formatScoopSize;
  readonly formatVariantLabel = formatVariantLabel;
  readonly actionError = signal('');
  readonly actionBusy = signal('');
  readonly statusFilter = signal('');
  readonly paymentFilter = signal('');
  readonly search = signal('');
  readonly lowStockThreshold = signal('');
  /** Order whose "payment failed" choice panel is open. */
  readonly failPaymentFor = signal<string | null>(null);
  /** Order whose "Return / restock" confirmation panel is open, plus its form state. */
  readonly returnFor = signal<string | null>(null);
  readonly returnReason = signal('');
  readonly returnError = signal('');
  readonly canMarkPaymentFailed = canMarkPaymentFailed;
  readonly holdsStockAfterFailedPayment = holdsStockAfterFailedPayment;
  readonly restockPreview = restockPreview;

  ngOnInit() {
    void this.reloadOrders();
    if (this.auth.isAdmin()) void this.store.loadAdminDashboard();
  }
  async reloadOrders() {
    await this.store.loadOrders({ status: this.statusFilter(), paymentStatus: this.paymentFilter(), search: this.search() });
    await this.loadReturnsForVisibleOrders();
  }
  async loadMore() {
    await this.store.loadOrders({ append: true, status: this.statusFilter(), paymentStatus: this.paymentFilter(), search: this.search() });
    await this.loadReturnsForVisibleOrders();
  }
  private loadReturnsForVisibleOrders() {
    if (!this.auth.isAdmin()) return Promise.resolve();
    const ids = this.store.orders().filter((o) => o.status === 'Shipped' || o.status === 'Delivered').map((o) => o.id);
    return this.store.loadOrderReturns(ids);
  }
  loadDashboard() {
    const raw = this.lowStockThreshold().trim();
    const threshold = raw ? Number(raw) : null;
    if (threshold !== null && (!Number.isSafeInteger(threshold) || threshold < 0)) return;
    return this.store.loadAdminDashboard(threshold);
  }

  progressIndex(status: string) {
    return orderProgressIndex(status);
  }
  canMarkShipped(order: Order) { return canShipOrder(order.paymentMethod, order.paymentStatus); }
  canCancel(order: Order) { return canCancelAndRestoreStock(order.status); }
  paymentLabel(status: string | null) {
    return status === 'confirmed' ? 'Payment confirmed'
      : status === 'pending' ? 'Pending confirmation'
      : status === 'failed' ? 'Payment failed' : 'Status unavailable';
  }
  paymentMethodLabel(method: string | null) {
    return method === 'instapay' ? 'InstaPay'
      : method === 'vodafone_cash' ? 'Vodafone Cash'
      : method === 'cash_on_delivery' ? 'Cash on Delivery' : 'Not specified';
  }
  statusClass(status: string) {
    const normalized = status.toLowerCase();
    if (normalized === 'delivered') return 'status-delivered';
    if (normalized === 'shipped') return 'status-shipped';
    if (normalized === 'cancelled') return 'status-cancelled';
    return 'status-processing';
  }
  shippingInfo(shipping: unknown): FormattedShipping | null {
    if (!shipping || typeof shipping !== 'object') return null;
    const s = shipping as Record<string, unknown>;
    const str = (key: string) => (typeof s[key] === 'string' ? s[key].trim() : '');
    const name = [str('firstName'), str('lastName')].filter(Boolean).join(' ');
    const area = str('governorateName') || str('governorate');
    const address = [str('address'), str('city'), area].filter(Boolean).join(', ');
    if (!name && !address && !str('phone') && !str('email')) return null;
    return { name, phone: str('phone'), email: str('email'), address, notes: str('notes') };
  }
  async updateOrder(id: string, change: { status?: string; payment_status?: string }) {
    if (this.actionBusy()) return;
    if (change.status === 'Cancelled' && !confirm('Cancel this order and restore its reserved stock?')) return;
    if (change.payment_status === 'confirmed' && !confirm('Confirm that the store has received this payment? This is a manual confirmation.')) return;
    await this.applyOrderChange(id, change);
  }

  /** Sends one order update (the caller has already confirmed it with the admin). */
  private async applyOrderChange(id: string, change: { status?: string; payment_status?: string }): Promise<boolean> {
    this.actionBusy.set(id); this.actionError.set('');
    try {
      await this.store.updateOrder(id, change);
      await this.reloadOrders();
      if (this.auth.isAdmin()) await this.store.loadAdminDashboard(this.store.adminDashboard()?.low_stock_threshold ?? null);
      return true;
    }
    catch (error) { this.actionError.set(error instanceof Error ? error.message : 'Order update failed'); return false; }
    finally { this.actionBusy.set(''); }
  }

  // B) Failed payment: explicit choice, never automatic.
  openFailedPayment(order: Order) {
    if (this.actionBusy() || !canMarkPaymentFailed(order)) return;
    this.returnFor.set(null);
    this.failPaymentFor.set(order.id);
  }
  closeFailedPayment() { this.failPaymentFor.set(null); }
  async resolveFailedPayment(order: Order, choice: FailedPaymentChoice) {
    if (this.actionBusy() || this.failPaymentFor() !== order.id || !canMarkPaymentFailed(order)) return;
    const ok = await this.applyOrderChange(order.id, failedPaymentChange(choice));
    if (ok) this.failPaymentFor.set(null);
  }

  // C) Return / restock after Shipped / Delivered.
  isReturned(order: Order) { return !!this.store.orderReturns()[order.id]; }
  canReturn(order: Order) { return canReturnRestock(order, this.isReturned(order)); }
  openReturn(order: Order) {
    if (this.actionBusy() || !this.canReturn(order)) return;
    this.failPaymentFor.set(null);
    this.returnReason.set('');
    this.returnError.set('');
    this.returnFor.set(order.id);
  }
  closeReturn() { this.returnFor.set(null); this.returnError.set(''); }
  async confirmReturn(order: Order) {
    if (this.actionBusy() || this.returnFor() !== order.id) return;
    const problem = validateReturnReason(this.returnReason());
    if (problem) { this.returnError.set(problem); return; }
    this.actionBusy.set(order.id); this.returnError.set('');
    try {
      await this.store.returnRestockOrder(order.id, this.returnReason());
      this.returnFor.set(null);
      if (this.auth.isAdmin()) await this.store.loadAdminDashboard(this.store.adminDashboard()?.low_stock_threshold ?? null);
    }
    catch (error) { this.returnError.set(error instanceof Error ? error.message : 'Return failed'); }
    finally { this.actionBusy.set(''); }
  }
  async cancelOwnOrder(id: string) {
    if (this.actionBusy() || !confirm('Are you sure you want to cancel this order?')) return;
    this.actionBusy.set(id); this.actionError.set('');
    try { await this.store.cancelOrder(id); }
    catch (error) { this.actionError.set(error instanceof Error ? error.message : 'Order cancellation failed'); }
    finally { this.actionBusy.set(''); }
  }
}
