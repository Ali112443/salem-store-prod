const CAIRO_TZ = 'Africa/Cairo';

const cairoDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const cairoDateTimeFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/**
 * Returns { year, month, day } in Africa/Cairo for a given Date.
 */
export function getCairoDateParts(date = new Date()) {
  const parts = cairoDateFmt.formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
  };
}

function getCairoOffsetMs(instant) {
  const parts = cairoDateTimeFmt.formatToParts(instant);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = Number(m.hour === '24' ? '0' : m.hour);
  const asUtc = Date.UTC(
    Number(m.year),
    Number(m.month) - 1,
    Number(m.day),
    hour,
    Number(m.minute),
    Number(m.second),
  );
  return asUtc - instant.getTime();
}

/**
 * Converts a Cairo calendar date (year, month 1-12, day 1-31) at the start of that day in Africa/Cairo
 * to an exact UTC Date, using two-pass offset refinement for DST transitions without fixed offsets.
 */
export function cairoMidnightToUtcDate(year, month, day) {
  const utcMidnight = Date.UTC(year, month - 1, day, 0, 0, 0);
  const firstGuess = new Date(utcMidnight - getCairoOffsetMs(new Date(utcMidnight)));
  let refined = new Date(utcMidnight - getCairoOffsetMs(firstGuess));
  // If spring-forward skipped 00:00->01:00 so refined lands at 23:00 on the prior Cairo date, step to transition instant.
  const check = getCairoDateParts(refined);
  if (check.year < year || (check.year === year && check.month < month) || (check.year === year && check.month === month && check.day < day)) {
    refined = new Date(refined.getTime() + 3600_000);
  }
  return refined;
}

function addCairoDays(year, month, day, deltaDays) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function formatCairoDateInput(parts) {
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function computeStatisticsRange(preset, now = new Date(), customFrom = '', customTo = '') {
  const today = getCairoDateParts(now);
  const tomorrow = addCairoDays(today.year, today.month, today.day, 1);

  if (preset === 'this_month') {
    return {
      from: cairoMidnightToUtcDate(today.year, today.month, 1).toISOString(),
      to: cairoMidnightToUtcDate(tomorrow.year, tomorrow.month, tomorrow.day).toISOString(),
    };
  }
  if (preset === 'last_month') {
    const prevMonthYear = today.month === 1 ? today.year - 1 : today.year;
    const prevMonth = today.month === 1 ? 12 : today.month - 1;
    return {
      from: cairoMidnightToUtcDate(prevMonthYear, prevMonth, 1).toISOString(),
      to: cairoMidnightToUtcDate(today.year, today.month, 1).toISOString(),
    };
  }
  if (preset === 'last_7_days') {
    const start = addCairoDays(today.year, today.month, today.day, -6);
    return {
      from: cairoMidnightToUtcDate(start.year, start.month, start.day).toISOString(),
      to: cairoMidnightToUtcDate(tomorrow.year, tomorrow.month, tomorrow.day).toISOString(),
    };
  }
  if (preset === 'last_30_days') {
    const start = addCairoDays(today.year, today.month, today.day, -29);
    return {
      from: cairoMidnightToUtcDate(start.year, start.month, start.day).toISOString(),
      to: cairoMidnightToUtcDate(tomorrow.year, tomorrow.month, tomorrow.day).toISOString(),
    };
  }
  if (preset === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) && /^\d{4}-\d{2}-\d{2}$/.test(customTo)) {
    if (customFrom > customTo) return null;
    const [fy, fm, fd] = customFrom.split('-').map(Number);
    const [ty, tm, td] = customTo.split('-').map(Number);
    const endExclusive = addCairoDays(ty, tm, td, 1);
    const fromDate = cairoMidnightToUtcDate(fy, fm, fd);
    const toDate = cairoMidnightToUtcDate(endExclusive.year, endExclusive.month, endExclusive.day);
    if (toDate <= fromDate) return null;
    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
    };
  }
  return null;
}

export function computeDelta(current, previous) {
  const cur = Number(current ?? 0);
  const prev = Number(previous ?? 0);
  const diff = Number((cur - prev).toFixed(2));
  if (prev === 0) {
    return { diff, pct: null };
  }
  const pct = Number((((cur - prev) / prev) * 100).toFixed(1));
  return { diff, pct };
}
