export type StatisticsPreset = 'this_month' | 'last_month' | 'last_7_days' | 'last_30_days' | 'custom';
export function getCairoDateParts(date?: Date): { year: number; month: number; day: number };
export function cairoMidnightToUtcDate(year: number, month: number, day: number): Date;
export function formatCairoDateInput(parts: { year: number; month: number; day: number }): string;
export function computeStatisticsRange(
  preset: StatisticsPreset,
  now?: Date,
  customFrom?: string,
  customTo?: string,
): { from: string; to: string } | null;
export function computeDelta(current: number, previous: number): { diff: number; pct: number | null };
