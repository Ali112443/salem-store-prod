import { describe, expect, it } from 'vitest';
import {
  cairoMidnightToUtcDate,
  computeDelta,
  computeStatisticsRange,
  getCairoDateParts,
} from './statistics-helpers.mjs';

describe('Admin statistics Africa/Cairo range & delta helpers', () => {
  it('resolves Cairo month boundaries even when UTC is still in the previous month', () => {
    // 2026-11-30T22:30:00Z is already 2026-12-01 00:30:00 in Africa/Cairo (UTC+2 in winter)
    const lateUtcNov = new Date('2026-11-30T22:30:00.000Z');
    expect(getCairoDateParts(lateUtcNov)).toEqual({ year: 2026, month: 12, day: 1 });

    const thisMonth = computeStatisticsRange('this_month', lateUtcNov);
    expect(thisMonth).toEqual({
      // 2026-12-01 00:00 Cairo = 2026-11-30T22:00:00Z
      from: '2026-11-30T22:00:00.000Z',
      // 2026-12-02 00:00 Cairo = 2026-12-01T22:00:00Z
      to: '2026-12-01T22:00:00.000Z',
    });
  });

  it('handles January -> December year rollover for last_month in Africa/Cairo', () => {
    const janInCairo = new Date('2026-01-15T10:00:00.000Z');
    const lastMonth = computeStatisticsRange('last_month', janInCairo);
    expect(lastMonth).toEqual({
      from: '2025-11-30T22:00:00.000Z',
      to: '2025-12-31T22:00:00.000Z',
    });
  });

  it('adapts automatically to Africa/Cairo summer time (EEST, UTC+3) without fixed offsets', () => {
    // July 10, 2026 in Cairo is UTC+3 -> midnight Cairo is 21:00Z the prior UTC day
    const summerNow = new Date('2026-07-10T12:00:00.000Z');
    const last7 = computeStatisticsRange('last_7_days', summerNow);
    expect(last7).toEqual({
      // July 4 00:00 Cairo -> 2026-07-03T21:00:00Z
      from: '2026-07-03T21:00:00.000Z',
      // July 11 00:00 Cairo -> 2026-07-10T21:00:00Z
      to: '2026-07-10T21:00:00.000Z',
    });

    const last30 = computeStatisticsRange('last_30_days', summerNow);
    expect(last30).toEqual({
      // June 11 00:00 Cairo -> 2026-06-10T21:00:00Z
      from: '2026-06-10T21:00:00.000Z',
      to: '2026-07-10T21:00:00.000Z',
    });
  });

  it('keeps Cairo date >= requested date across spring-forward DST boundary', () => {
    const d = cairoMidnightToUtcDate(2026, 4, 24);
    expect(getCairoDateParts(d)).toEqual({ year: 2026, month: 4, day: 24 });
  });

  it('validates custom ranges and rejects reversed or malformed dates', () => {
    const now = new Date('2026-12-01T10:00:00.000Z');
    expect(computeStatisticsRange('custom', now, '2026-12-01', '2026-12-05')).toEqual({
      from: '2026-11-30T22:00:00.000Z',
      to: '2026-12-05T22:00:00.000Z',
    });
    expect(computeStatisticsRange('custom', now, '2026-12-10', '2026-12-05')).toBeNull();
    expect(computeStatisticsRange('custom', now, 'bad', '2026-12-05')).toBeNull();
  });

  it('computes absolute and percentage deltas safely without dividing by zero', () => {
    expect(computeDelta(250, 200)).toEqual({ diff: 50, pct: 25 });
    expect(computeDelta(150, 200)).toEqual({ diff: -50, pct: -25 });
    expect(computeDelta(100, 0)).toEqual({ diff: 100, pct: null });
    expect(computeDelta(0, 0)).toEqual({ diff: 0, pct: null });
  });
});
