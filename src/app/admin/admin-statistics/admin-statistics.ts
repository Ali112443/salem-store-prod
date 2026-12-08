import { Component, computed, ElementRef, HostListener, inject, OnInit, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SupabaseService } from '../../supabase.service';
import { StoreConfigService } from '../../store-config.service';
import { formatScoopSize } from '../../supplement-catalog';
import {
  computeDelta,
  computeStatisticsRange,
  formatCairoDateInput,
  getCairoDateParts,
  type StatisticsPreset,
} from './statistics-helpers.mjs';

export interface StatisticsDailyPoint {
  day: string;
  revenue: number;
  order_count: number;
}

export interface StatisticsTopProduct {
  product_id: number;
  name: string;
  units: number;
  revenue: number;
}

export interface StatisticsPeriodBlock {
  revenue: number;
  delivered_revenue: number;
  order_count: number;
  avg_order_value: number;
  units_sold: number;
  discount_total: number;
  cancelled_count: number;
  orders_by_status: Record<string, number>;
  top_products: StatisticsTopProduct[];
  daily_series: StatisticsDailyPoint[];
}

export interface LowStockVariantItem {
  id: number;
  product_id: number;
  product_name: string;
  size: string;
  color: string;
  stock: number;
  threshold?: number;
}

export interface AdminStatisticsResponse {
  range: { from: string; to: string; previous_from: string; previous_to: string; timezone: string };
  current: StatisticsPeriodBlock;
  previous: StatisticsPeriodBlock;
  low_stock: LowStockVariantItem[];
}

/* ---------- Client-side chart models (derived only from RPC fields) ---------- */
interface AxisTick { value: number; label: string; pct: number }
interface XLabel { text: string; leftPct: number; wideOnly: boolean }
interface SeriesPoint { i: number; label: string; prevLabel: string; cur: number; prev: number; centerPct: number }
interface BarRect { x: number; y: number; w: number; h: number }
interface ChartBase { n: number; max: number; ticks: AxisTick[]; points: SeriesPoint[]; xLabels: XLabel[]; summary: string }
interface BarChartModel extends ChartBase { curBars: BarRect[]; prevBars: BarRect[] }
interface LineChartModel extends ChartBase { curPath: string; prevPath: string; curArea: string }

type Tone = 'positive' | 'negative' | 'neutral';
type ToneMode = 'up-good' | 'up-bad' | 'neutral';

interface KpiTile {
  key: string;
  label: string;
  value: string;
  previous: string;
  changeText: string;
  arrow: string;
  tone: Tone;
  spark: string | null;
  sparkHint: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const STATUS_KEYS = ['Processing', 'Shipped', 'Delivered', 'Cancelled'] as const;
const STATUS_COLORS: Record<string, string> = {
  Delivered: 'var(--series-current)',
  Shipped: 'color-mix(in srgb, var(--series-current) 55%, var(--surface))',
  Processing: 'var(--series-previous)',
  Cancelled: 'var(--text-secondary)',
};
const DONUT_R = 46;
const DONUT_C = 2 * Math.PI * DONUT_R;

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

function parseIsoDay(iso: string): [number, number, number] | null {
  const [y, m, d] = String(iso).split('-').map(Number);
  return y && m && d ? [y, m, d] : null;
}

function shortDay(iso: string): string {
  const p = parseIsoDay(iso);
  return p ? `${p[2]} ${MONTHS[p[1] - 1]}` : iso;
}

/** Day strings are already Africa/Cairo calendar dates from the RPC; UTC math on them is exact. */
function weekdayOf(iso: string): number {
  const p = parseIsoDay(iso);
  return p ? new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() : 0;
}

function niceCeil(v: number): number {
  if (!(v > 0)) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

function compact(v: number): string {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000) return `${+(v / 1_000).toFixed(1)}k`;
  return `${+v.toFixed(a < 10 && a % 1 ? 1 : 0)}`;
}

function buildTicks(max: number): AxisTick[] {
  return [0, 0.25, 0.5, 0.75, 1].map((f) => ({ value: max * f, label: compact(max * f), pct: f * 100 }));
}

function buildXLabels(labels: string[], showAll = false): XLabel[] {
  const n = labels.length;
  const kWide = showAll ? 1 : Math.max(1, Math.ceil(n / 8));
  const kNarrow = showAll ? 1 : Math.max(1, Math.ceil(n / 4));
  const out: XLabel[] = [];
  for (let i = 0; i < n; i += 1) {
    if (i % kWide !== 0) continue;
    out.push({ text: labels[i], leftPct: ((i + 0.5) / n) * 100, wideOnly: i % kNarrow !== 0 });
  }
  return out;
}

function buildPoints(labels: string[], prevLabels: string[], cur: number[], prev: number[]): SeriesPoint[] {
  const n = cur.length;
  return cur.map((v, i) => ({
    i,
    label: labels[i],
    prevLabel: prevLabels[i] ?? '—',
    cur: v,
    prev: prev[i] ?? 0,
    centerPct: ((i + 0.5) / n) * 100,
  }));
}

function buildBarChart(labels: string[], prevLabels: string[], cur: number[], prev: number[], showAll = false): BarChartModel {
  const n = cur.length;
  const max = niceCeil(Math.max(0, ...cur, ...prev.slice(0, n)));
  const group = 100 / Math.max(1, n);
  const gap = group * 0.08;
  const w = group * 0.34;
  const rect = (v: number, x: number): BarRect => {
    const h = (Math.max(0, v) / max) * 100;
    return { x: +x.toFixed(3), y: +(100 - h).toFixed(3), w: +w.toFixed(3), h: +h.toFixed(3) };
  };
  return {
    n,
    max,
    ticks: buildTicks(max),
    points: buildPoints(labels, prevLabels, cur, prev),
    xLabels: buildXLabels(labels, showAll),
    curBars: cur.map((v, i) => rect(v, (i + 0.5) * group + gap / 2)),
    prevBars: cur.map((_, i) => rect(prev[i] ?? 0, (i + 0.5) * group - gap / 2 - w)),
    summary: '',
  };
}

function linePath(values: number[], max: number, n: number): string {
  return values
    .slice(0, n)
    .map((v, i) => `${i ? 'L' : 'M'}${(((i + 0.5) / n) * 100).toFixed(3)},${(100 - (Math.max(0, v) / max) * 100).toFixed(3)}`)
    .join(' ');
}

function buildLineChart(labels: string[], prevLabels: string[], cur: number[], prev: number[]): LineChartModel {
  const n = cur.length;
  const max = niceCeil(Math.max(0, ...cur, ...prev.slice(0, n)));
  const curPath = n ? linePath(cur, max, n) : '';
  const firstX = ((0.5 / Math.max(1, n)) * 100).toFixed(3);
  const lastX = (((n - 0.5) / Math.max(1, n)) * 100).toFixed(3);
  return {
    n,
    max,
    ticks: buildTicks(max),
    points: buildPoints(labels, prevLabels, cur, prev),
    xLabels: buildXLabels(labels),
    curPath,
    prevPath: n ? linePath(cur.map((_, i) => prev[i] ?? 0), max, n) : '',
    curArea: n ? `${curPath} L${lastX},100 L${firstX},100 Z` : '',
    summary: '',
  };
}

/** Sparkline path in a 100x32 viewBox. */
function sparkPath(values: number[]): string {
  const n = values.length;
  if (!n) return '';
  const max = Math.max(0, ...values);
  const y = (v: number) => (30 - (max > 0 ? (Math.max(0, v) / max) * 27 : 0)).toFixed(2);
  if (n === 1) return `M0,${y(values[0])} L100,${y(values[0])}`;
  return values.map((v, i) => `${i ? 'L' : 'M'}${((i / (n - 1)) * 100).toFixed(2)},${y(v)}`).join(' ');
}

function running(values: number[]): number[] {
  let acc = 0;
  return values.map((v) => +(acc += v).toFixed(2));
}

@Component({
  selector: 'app-admin-statistics',
  imports: [RouterLink, NgTemplateOutlet],
  templateUrl: './admin-statistics.html',
  styleUrl: './admin-statistics.css',
})
export class AdminStatistics implements OnInit {
  private readonly supabase = inject(SupabaseService).client;
  readonly storeConfig = inject(StoreConfigService);
  readonly formatScoopSize = formatScoopSize;

  readonly preset = signal<StatisticsPreset>('this_month');
  readonly customFrom = signal('');
  readonly customTo = signal('');
  readonly loading = signal(false);
  readonly error = signal('');
  readonly stats = signal<AdminStatisticsResponse | null>(null);

  // Presentational UI state
  readonly infoOpen = signal(false);
  readonly hover = signal<{ chart: string; i: number } | null>(null);
  readonly infoButton = viewChild<ElementRef<HTMLButtonElement>>('infoButton');
  readonly infoClose = viewChild<ElementRef<HTMLButtonElement>>('infoClose');
  readonly skeletonCards = [1, 2, 3, 4];
  readonly statusKeys = STATUS_KEYS;
  private requestSeq = 0;

  readonly presets: { value: StatisticsPreset; label: string }[] = [
    { value: 'this_month', label: 'This month' },
    { value: 'last_month', label: 'Last month' },
    { value: 'last_7_days', label: 'Last 7 days' },
    { value: 'last_30_days', label: 'Last 30 days' },
    { value: 'custom', label: 'Custom' },
  ];

  private readonly numberFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  async ngOnInit() {
    const today = getCairoDateParts(new Date());
    this.customFrom.set(formatCairoDateInput({ year: today.year, month: today.month, day: 1 }));
    this.customTo.set(formatCairoDateInput(today));
    await this.storeConfig.load();
    await this.loadStatistics();
  }

  selectPreset(next: StatisticsPreset) {
    this.preset.set(next);
    if (next !== 'custom') void this.loadStatistics();
  }

  applyCustomRange() {
    if (this.preset() !== 'custom') this.preset.set('custom');
    void this.loadStatistics();
  }

  async loadStatistics() {
    const range = computeStatisticsRange(this.preset(), new Date(), this.customFrom(), this.customTo());
    if (!range) {
      this.error.set('Select a valid start and end date (start must not be after end).');
      return;
    }
    const spanDays = (new Date(range.to).getTime() - new Date(range.from).getTime()) / 86_400_000;
    if (spanDays > 366) {
      this.error.set('Date range cannot exceed 366 days.');
      return;
    }

    const seq = ++this.requestSeq;
    this.loading.set(true);
    this.error.set('');
    this.hover.set(null);
    try {
      const { data, error } = await this.supabase.rpc('spider_admin_statistics', { p_from: range.from, p_to: range.to });
      if (seq !== this.requestSeq) return;
      if (error) throw new Error(error.message);
      if (!data || typeof data !== 'object') throw new Error('Invalid statistics payload');
      this.stats.set(data as AdminStatisticsResponse);
    } catch (err) {
      if (seq === this.requestSeq) this.error.set(err instanceof Error ? err.message : 'Could not load statistics');
    } finally {
      if (seq === this.requestSeq) this.loading.set(false);
    }
  }

  /* ---------- Info popover ---------- */
  toggleInfo(event: Event) {
    event.stopPropagation();
    const next = !this.infoOpen();
    this.infoOpen.set(next);
    if (next) setTimeout(() => this.infoClose()?.nativeElement.focus());
  }

  closeInfo(restoreFocus = true) {
    if (!this.infoOpen()) return;
    this.infoOpen.set(false);
    if (restoreFocus) this.infoButton()?.nativeElement.focus();
  }

  @HostListener('document:click')
  onDocumentClick() {
    this.closeInfo(false);
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.closeInfo();
    this.hover.set(null);
  }

  /* ---------- Chart hover ---------- */
  setHover(chart: string, i: number) {
    this.hover.set({ chart, i });
  }

  clearHover() {
    this.hover.set(null);
  }

  hoverFor(chart: string): number | null {
    const h = this.hover();
    return h && h.chart === chart ? h.i : null;
  }

  /* ---------- Formatting ---------- */
  formatMoney(value: number | null | undefined): string {
    const cur = this.storeConfig.currencyCode() || 'EGP';
    return `${cur} ${this.numberFmt.format(Number(value ?? 0))}`;
  }

  formatCount(value: number | null | undefined): string {
    return this.numberFmt.format(Number(value ?? 0));
  }

  fmt(value: number, money: boolean): string {
    return money ? this.formatMoney(value) : this.formatCount(value);
  }

  private cairoLabel(iso: string | undefined, endExclusive = false): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = getCairoDateParts(endExclusive ? new Date(d.getTime() - 1) : d);
    return `${p.day} ${MONTHS[p.month - 1]} ${p.year}`;
  }

  /* ---------- Derived data ---------- */
  readonly current = computed(() => this.stats()?.current ?? null);
  readonly previous = computed(() => this.stats()?.previous ?? null);
  readonly hasOrders = computed(() => num(this.current()?.order_count) > 0);
  readonly isUpdating = computed(() => this.loading() && this.stats() !== null);

  readonly rangeLabel = computed(() => {
    const r = this.stats()?.range;
    return r ? `${this.cairoLabel(r.from)} – ${this.cairoLabel(r.to, true)}` : '';
  });

  readonly previousRangeLabel = computed(() => {
    const r = this.stats()?.range;
    return r ? `${this.cairoLabel(r.previous_from)} – ${this.cairoLabel(r.previous_to, true)}` : '';
  });

  private readonly curDaily = computed(() => this.current()?.daily_series ?? []);
  private readonly prevDaily = computed(() => this.previous()?.daily_series ?? []);

  private changeOf(cur: number, prev: number, mode: ToneMode) {
    const { pct } = computeDelta(cur, prev);
    const arrow = pct === null ? '' : pct > 0 ? '↑' : pct < 0 ? '↓' : '→';
    const changeText = pct === null ? '—' : `${Math.abs(pct).toFixed(1)}%`;
    let tone: Tone = 'neutral';
    if (pct !== null && pct !== 0 && mode !== 'neutral') {
      const up = pct > 0;
      tone = (mode === 'up-good') === up ? 'positive' : 'negative';
    }
    return { arrow, changeText, tone };
  }

  readonly hero = computed(() => {
    const c = this.current();
    const p = this.previous();
    if (!c || !p) return null;
    const revenue = num(c.revenue);
    const prevRevenue = num(p.revenue);
    const values = this.curDaily().map((d) => num(d.revenue));
    const spark = sparkPath(values);
    return {
      revenue: this.formatMoney(revenue),
      previous: this.formatMoney(prevRevenue),
      delivered: this.formatMoney(num(c.delivered_revenue)),
      ...this.changeOf(revenue, prevRevenue, 'up-good'),
      spark,
      sparkArea: spark ? `${spark} L100,32 L0,32 Z` : '',
    };
  });

  readonly kpiTiles = computed<KpiTile[]>(() => {
    const c = this.current();
    const p = this.previous();
    if (!c || !p) return [];
    const daily = this.curDaily();
    const tile = (
      key: string,
      label: string,
      cur: number,
      prev: number,
      money: boolean,
      mode: ToneMode,
      spark: string | null,
      sparkHint = '',
    ): KpiTile => ({
      key,
      label,
      value: this.fmt(cur, money),
      previous: this.fmt(prev, money),
      ...this.changeOf(cur, prev, mode),
      spark,
      sparkHint,
    });

    const rateCur = num(c.order_count) > 0 ? (num(c.cancelled_count) / num(c.order_count)) * 100 : 0;
    const prevValid = num(p.order_count) > 0;
    const ratePrev = prevValid ? (num(p.cancelled_count) / num(p.order_count)) * 100 : 0;
    const pts = rateCur - ratePrev;
    const rateTone: Tone = !prevValid || Math.abs(pts) < 0.05 ? 'neutral' : pts > 0 ? 'negative' : 'positive';

    return [
      tile('orders', 'Orders', num(c.order_count), num(p.order_count), false, 'up-good',
        sparkPath(daily.map((d) => num(d.order_count))), 'Daily non-cancelled orders'),
      tile('aov', 'Avg. order value', num(c.avg_order_value), num(p.avg_order_value), true, 'up-good',
        sparkPath(daily.map((d) => (num(d.order_count) > 0 ? num(d.revenue) / num(d.order_count) : 0))), 'Daily revenue per order'),
      tile('units', 'Units sold', num(c.units_sold), num(p.units_sold), false, 'up-good', null),
      tile('discount', 'Discount total', num(c.discount_total), num(p.discount_total), true, 'neutral', null),
      tile('cancelled', 'Cancelled', num(c.cancelled_count), num(p.cancelled_count), false, 'up-bad', null),
      {
        key: 'cancel_rate',
        label: 'Cancellation rate',
        value: `${rateCur.toFixed(1)}%`,
        previous: prevValid ? `${ratePrev.toFixed(1)}%` : '—',
        changeText: prevValid ? `${Math.abs(pts).toFixed(1)} pts` : '—',
        arrow: !prevValid ? '' : pts > 0.05 ? '↑' : pts < -0.05 ? '↓' : '→',
        tone: rateTone,
        spark: null,
        sparkHint: '',
      },
    ];
  });

  private dayLabels = computed(() => this.curDaily().map((d) => shortDay(d.day)));
  private prevDayLabels = computed(() => this.prevDaily().map((d) => shortDay(d.day)));

  readonly dailyChart = computed<BarChartModel>(() => {
    const cur = this.curDaily().map((d) => num(d.revenue));
    const prev = this.prevDaily().map((d) => num(d.revenue));
    const model = buildBarChart(this.dayLabels(), this.prevDayLabels(), cur, prev);
    const peak = cur.reduce((best, v, i) => (v > cur[best] ? i : best), 0);
    model.summary = cur.length
      ? `${cur.length} days. Highest day ${this.dayLabels()[peak]} with ${this.formatMoney(cur[peak])}.`
      : 'No days in range.';
    return model;
  });

  readonly cumulativeChart = computed<LineChartModel>(() => {
    const cur = running(this.curDaily().map((d) => num(d.revenue)));
    const prev = running(this.prevDaily().map((d) => num(d.revenue)));
    const model = buildLineChart(this.dayLabels(), this.prevDayLabels(), cur, prev);
    model.summary = `Running total reaches ${this.formatMoney(cur[cur.length - 1] ?? 0)} versus ${this.formatMoney(prev[Math.min(prev.length, cur.length) - 1] ?? 0)} in the previous period.`;
    return model;
  });

  readonly ordersChart = computed<LineChartModel>(() => {
    const cur = this.curDaily().map((d) => num(d.order_count));
    const prev = this.prevDaily().map((d) => num(d.order_count));
    const model = buildLineChart(this.dayLabels(), this.prevDayLabels(), cur, prev);
    const total = cur.reduce((a, b) => a + b, 0);
    model.summary = `${this.formatCount(total)} non-cancelled orders across ${cur.length} days.`;
    return model;
  });

  readonly weekdayChart = computed<BarChartModel>(() => {
    const cur = [0, 0, 0, 0, 0, 0, 0];
    const prev = [0, 0, 0, 0, 0, 0, 0];
    for (const d of this.curDaily()) cur[weekdayOf(d.day)] += num(d.revenue);
    for (const d of this.prevDaily()) prev[weekdayOf(d.day)] += num(d.revenue);
    const rounded = (arr: number[]) => arr.map((v) => +v.toFixed(2));
    const model = buildBarChart(WEEKDAYS, WEEKDAYS, rounded(cur), rounded(prev), true);
    const best = cur.reduce((b, v, i) => (v > cur[b] ? i : b), 0);
    model.summary = `Strongest weekday is ${WEEKDAYS[best]} with ${this.formatMoney(cur[best])}.`;
    return model;
  });

  readonly statusDonut = computed(() => {
    const by = this.current()?.orders_by_status ?? {};
    const prevBy = this.previous()?.orders_by_status ?? {};
    const total = STATUS_KEYS.reduce((a, k) => a + num(by[k]), 0);
    let acc = 0;
    const segments = STATUS_KEYS.map((k) => {
      const count = num(by[k]);
      const frac = total > 0 ? count / total : 0;
      const dash = frac * DONUT_C;
      const seg = {
        status: k,
        count,
        prev: num(prevBy[k]),
        pct: +(frac * 100).toFixed(1),
        color: STATUS_COLORS[k],
        dasharray: `${dash.toFixed(3)} ${(DONUT_C - dash).toFixed(3)}`,
        offset: (-acc).toFixed(3),
      };
      acc += dash;
      return seg;
    });
    return {
      total,
      segments,
      summary: segments.map((s) => `${s.status} ${s.count} (${s.pct}%)`).join(', '),
    };
  });

  readonly deliveredShare = computed(() => {
    const c = this.current();
    const p = this.previous();
    const revenue = num(c?.revenue);
    const delivered = Math.min(revenue, num(c?.delivered_revenue));
    const pct = revenue > 0 ? (delivered / revenue) * 100 : 0;
    const prevRevenue = num(p?.revenue);
    const prevPct = prevRevenue > 0 ? (Math.min(prevRevenue, num(p?.delivered_revenue)) / prevRevenue) * 100 : null;
    return {
      revenue,
      delivered,
      pending: Math.max(0, revenue - delivered),
      pct: +pct.toFixed(1),
      prevPct: prevPct === null ? null : +prevPct.toFixed(1),
    };
  });

  readonly topProducts = computed(() => {
    const list = this.current()?.top_products ?? [];
    const maxRev = Math.max(0, ...list.map((p) => num(p.revenue)));
    const maxUnits = Math.max(0, ...list.map((p) => num(p.units)));
    return list.slice(0, 10).map((p) => ({
      id: p.product_id,
      name: p.name,
      units: num(p.units),
      revenue: num(p.revenue),
      revPct: maxRev > 0 ? (num(p.revenue) / maxRev) * 100 : 0,
      unitsPct: maxUnits > 0 ? (num(p.units) / maxUnits) * 100 : 0,
    }));
  });

  readonly lowStock = computed(() =>
    (this.stats()?.low_stock ?? []).map((item) => {
      const threshold = num(item.threshold ?? 5);
      const stock = num(item.stock);
      const pct = threshold > 0 ? Math.min(100, (stock / threshold) * 100) : stock > 0 ? 100 : 0;
      return { ...item, threshold, stock, pct };
    }),
  );
}
