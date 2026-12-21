export { fmtDMY, istToday, addDays, diffDays, weekNum, addMonths, daysInMonth } from '@shared/dates.js';
export const RYG_NAME = { R: 'Red', Y: 'Yellow', G: 'Green', NA: 'N/A' };
export const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
export const uniqBy = (a, f) => [...new Map(a.map((x) => [f(x), x])).values()];
export const monthLabel = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleString('en-IN', { month: 'short', year: 'numeric' });
