import { Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { SupabaseService } from './supabase.service';

export type PaymentMethod = 'instapay' | 'vodafone_cash' | 'cash_on_delivery';
export interface ShippingArea { code: string; name: string; delivery_fee: number | null; active: boolean; }
export interface StoreConfig {
  id: number; store_name: string; logo_url: string; primary_color: string; accent_color: string;
  background_color: string; text_color: string; contact_email: string; contact_phone: string;
  whatsapp_number: string;
  whatsapp_url: string; tiktok_url: string; instagram_url: string; facebook_url: string;
  instapay_details: string; vodafone_cash_details: string;
  payment_methods: PaymentMethod[]; currency_code: string; shipping_fee: number | null;
  free_shipping_threshold: number | null;
  min_order_total?: number; max_order_total?: number;
  max_pending_orders_per_user?: number; max_orders_per_hour_per_user?: number;
  unpaid_order_expiry_minutes?: number;
}
export interface StoreCoupon {
  code: string; percent: number; active: boolean; starts_at: string | null; expires_at: string | null;
  min_subtotal: number; max_uses: number | null; max_uses_per_user: number; used_count?: number;
}

const PUBLIC_SETTINGS_COLS_WITH_SOCIAL =
  'id,store_name,logo_url,primary_color,accent_color,background_color,text_color,contact_email,contact_phone,whatsapp_number,whatsapp_url,tiktok_url,instagram_url,facebook_url,instapay_details,vodafone_cash_details,payment_methods,currency_code,shipping_fee,free_shipping_threshold';

const PUBLIC_SETTINGS_COLS_BASE =
  'id,store_name,logo_url,primary_color,accent_color,background_color,text_color,contact_email,contact_phone,whatsapp_number,instapay_details,vodafone_cash_details,payment_methods,currency_code,shipping_fee,free_shipping_threshold';

@Injectable({ providedIn: 'root' })
export class StoreConfigService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly title = inject(Title);
  readonly config = signal<StoreConfig | null>(null);
  readonly areas = signal<ShippingArea[]>([]);
  readonly coupons = signal<StoreCoupon[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  private loadingRequest: Promise<void> | null = null;
  private hasLoaded = false;

  async load(force = false) {
    if (this.loadingRequest) return this.loadingRequest;
    if (this.hasLoaded && !force) return;
    this.loadingRequest = this.loadInternal();
    try { await this.loadingRequest; } finally { this.loadingRequest = null; }
  }

  private async fetchSettingsRow(): Promise<{ data: StoreConfig | null; error: { message: string } | null }> {
    const primary = await this.supabase
      .from('spider_store_settings')
      .select(PUBLIC_SETTINGS_COLS_WITH_SOCIAL)
      .eq('id', 1)
      .maybeSingle();

    if (!primary.error) {
      return { data: (primary.data as StoreConfig | null) ?? null, error: null };
    }

    const fallback = await this.supabase
      .from('spider_store_settings')
      .select(PUBLIC_SETTINGS_COLS_BASE)
      .eq('id', 1)
      .maybeSingle();

    if (fallback.error) {
      return { data: null, error: fallback.error };
    }

    const row = fallback.data
      ? ({
          ...(fallback.data as Omit<StoreConfig, 'whatsapp_url' | 'tiktok_url' | 'instagram_url' | 'facebook_url'>),
          whatsapp_url: '',
          tiktok_url: '',
          instagram_url: '',
          facebook_url: '',
        } as StoreConfig)
      : null;
    return { data: row, error: null };
  }

  private async loadInternal() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [settings, areas] = await Promise.all([
        this.fetchSettingsRow(),
        this.supabase.from('spider_store_shipping_areas').select('code,name,delivery_fee,active').order('name').limit(200),
      ]);
      if (settings.error) throw new Error(settings.error.message);
      if (areas.error) throw new Error(areas.error.message);
      this.config.set(settings.data);
      this.areas.set((areas.data ?? []) as ShippingArea[]);
      this.applyBranding(settings.data);
      this.hasLoaded = true;
    } catch (error) {
      this.config.set(null);
      this.areas.set([]);
      this.error.set(error instanceof Error ? error.message : 'Could not load store settings');
    } finally {
      this.loading.set(false);
    }
  }

  async loadAdminLimits(): Promise<Pick<StoreConfig, 'min_order_total' | 'max_order_total' | 'max_pending_orders_per_user' | 'max_orders_per_hour_per_user' | 'unpaid_order_expiry_minutes'> | null> {
    const { data, error } = await this.supabase.from('spider_store_settings')
      .select('min_order_total,max_order_total,max_pending_orders_per_user,max_orders_per_hour_per_user,unpaid_order_expiry_minutes')
      .eq('id', 1).maybeSingle();
    if (error) return null;
    return data as Pick<StoreConfig, 'min_order_total' | 'max_order_total' | 'max_pending_orders_per_user' | 'max_orders_per_hour_per_user' | 'unpaid_order_expiry_minutes'> | null;
  }

  async loadLowStockThreshold(): Promise<number> {
    const { data, error } = await this.supabase
      .from('stock_alert_settings')
      .select('low_stock_threshold')
      .eq('id', 1)
      .maybeSingle();
    if (error || !data) return 5;
    return Number(data.low_stock_threshold ?? 5);
  }

  async saveLowStockThreshold(threshold: number) {
    if (!Number.isInteger(threshold) || threshold < 0 || threshold > 10000) {
      throw new Error('Global low-stock threshold must be an integer between 0 and 10,000');
    }
    const { data, error } = await this.supabase
      .from('stock_alert_settings')
      .upsert({ id: 1, low_stock_threshold: threshold })
      .select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Alert threshold update was not authorized');
  }

  async loadCoupons() {
    try {
      const { data, error } = await this.supabase.from('spider_store_coupons')
        .select('code,percent,active,starts_at,expires_at,min_subtotal,max_uses,max_uses_per_user,used_count').order('code').limit(200);
      if (error) throw new Error(error.message);
      this.coupons.set((data ?? []) as StoreCoupon[]);
    } catch (error) {
      this.coupons.set([]);
      throw error;
    }
  }

  currencyCode() { return this.config()?.currency_code ?? ''; }
  storeName() { return this.config()?.store_name || 'DR. Salem Store'; }
  private applyBranding(config: StoreConfig | null) {
    if (!config || typeof document === 'undefined') return;
    const root = document.documentElement;
    if (config.primary_color) root.style.setProperty('--primary', config.primary_color);
    else root.style.removeProperty('--primary');
    if (config.accent_color) root.style.setProperty('--accent', config.accent_color);
    else root.style.removeProperty('--accent');
    if (config.background_color) root.style.setProperty('--bg-page', config.background_color);
    else root.style.removeProperty('--bg-page');
    if (config.text_color) root.style.setProperty('--ink', config.text_color);
    else root.style.removeProperty('--ink');
    if (config.store_name) this.title.setTitle(config.store_name);
  }

  async saveConfig(value: Omit<StoreConfig, 'id'>) {
    const { data, error } = await this.supabase.from('spider_store_settings')
      .update(value).eq('id', 1).select('id');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Settings update was not authorized');
    await this.load(true);
  }

  async saveArea(area: ShippingArea) {
    const { data, error } = await this.supabase.from('spider_store_shipping_areas').upsert(area).select('code');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Area update was not authorized');
    await this.load(true);
  }

  async removeArea(code: string) {
    const { data, error } = await this.supabase.from('spider_store_shipping_areas').delete().eq('code', code).select('code');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Area removal was not authorized or area was not found');
    await this.load(true);
  }

  async saveCoupon(coupon: StoreCoupon) {
    const { data, error } = await this.supabase.from('spider_store_coupons').upsert({
      ...coupon, code: coupon.code.trim().toUpperCase(),
    }).select('code');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Coupon update was not authorized');
    await this.loadCoupons();
  }

  async removeCoupon(code: string) {
    const { data, error } = await this.supabase.from('spider_store_coupons').delete().eq('code', code).select('code');
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Coupon removal was not authorized or coupon was not found');
    await this.loadCoupons();
  }
}
