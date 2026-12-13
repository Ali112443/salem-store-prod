import { DecimalPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { StoreService } from '../store.service';
import { AuthService } from '../auth.service';
import { StoreConfigService } from '../store-config.service';
import { canCancelAndRestoreStock, canShipOrder, orderProgressIndex } from '../order-rules.mjs';
import { formatScoopSize, formatVariantLabel } from '../supplement-catalog';

export interface FormattedShipping {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

@Component({
  imports: [RouterLink, DecimalPipe],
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

  ngOnInit() {
    void this.reloadOrders();
    if (this.auth.isAdmin()) void this.store.loadAdminDashboard();
  }
  reloadOrders() { return this.store.loadOrders({ status: this.statusFilter(), paymentStatus: this.paymentFilter(), search: this.search() }); }
  loadMore() { return this.store.loadOrders({ append: true, status: this.statusFilter(), paymentStatus: this.paymentFilter(), search: this.search() }); }
  loadDashboard() {
    const raw = this.lowStockThreshold().trim();
    const threshold = raw ? Number(raw) : null;
    if (threshold !== null && (!Number.isSafeInteger(threshold) || threshold < 0)) return;
    return this.store.loadAdminDashboard(threshold);
  }

  progressIndex(status: string) {
    return orderProgressIndex(status);
  }
  canMarkShipped(order: import('../store.service').Order) { return canShipOrder(order.paymentMethod, order.paymentStatus); }
  canCancel(order: import('../store.service').Order) { return canCancelAndRestoreStock(order.status); }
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
    this.actionBusy.set(id); this.actionError.set('');
    try { await this.store.updateOrder(id, change); await this.reloadOrders(); if (this.auth.isAdmin()) await this.store.loadAdminDashboard(this.store.adminDashboard()?.low_stock_threshold ?? null); }
    catch (error) { this.actionError.set(error instanceof Error ? error.message : 'Order update failed'); }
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
