// Red / Yellow / Green engine. Pure functions – identical results in the browser, the nightly
// recompute job and the e-mail reminders.
import { DEFAULT_SETTINGS, STAGES } from './constants.js';
import { addMonths, diffDays, monthOf, weekNum } from './dates.js';

// Stage: GREEN = completed, YELLOW = initiated but not complete, RED = not initiated OR target missed.
export function stageStatus(st, today, cfg = DEFAULT_SETTINGS) {
  if (!st) return 'NA';
  if (st.na) return 'NA';
  if (st.actualDate) return 'G';
  if (st.targetDate && st.targetDate < today) return 'R';
  if (st.initiated || st.remarks || (st.evidence && st.evidence.length)) return 'Y';
  return cfg.redIfNotInitiated === false ? 'Y' : 'R';
}
export const isStageOverdue = (st, today) => !!(st && !st.na && !st.actualDate && st.targetDate && st.targetDate < today);

export const openAgeDays = (c, today) => diffDays(c.dateOpened, c.status === 'closed' && c.actualCloseDate ? c.actualCloseDate : today);

// Overall: RED > openRedDays open, or a critical concern with an overdue stage. GREEN = closed and
// verified. Otherwise YELLOW. A manual override only counts when it was approved (see overrideRyg).
export function overallRyg(c, stages, today, cfg = DEFAULT_SETTINGS) {
  if (c.rygOverride && c.rygOverride.value && c.rygOverride.approvedBy) return c.rygOverride.value;
  if (c.status === 'closed') return c.closure && c.closure.verified === false ? 'Y' : 'G';
  if (diffDays(c.dateOpened, today) > (cfg.openRedDays ?? 40)) return 'R';
  const list = Array.isArray(stages) ? stages : Object.values(stages || {});
  if (c.priority === 'Critical' && list.some((s) => isStageOverdue(s, today))) return 'R';
  return 'Y';
}

// Excel column AF: '' (no forecast) / O (open) / G (closed on or before forecast) / D (delayed)
export function commitmentStatus(c) {
  if (!c.forecastCloseDate) return '';
  if (!c.actualCloseDate) return 'O';
  return c.actualCloseDate <= c.forecastCloseDate ? 'G' : 'D';
}

export function closureMetrics(c) {
  return {
    avgDaysToClose: c.actualCloseDate ? diffDays(c.dateOpened, c.actualCloseDate) : null,
    openingWeek: c.dateOpened ? weekNum(c.dateOpened) : null,
    forecastWeek: c.forecastCloseDate ? weekNum(c.forecastCloseDate) : null,
    closingWeek: c.actualCloseDate ? weekNum(c.actualCloseDate) : null,
  };
}

export const effectivenessDue = (actualCloseDate, month) => addMonths(actualCloseDate, month);
// OK -> G, NOK -> R, pending: overdue -> R, inside lead window -> Y, not yet due -> ''
export function effectivenessStatus(chk, today, leadDays = 3) {
  if (!chk || chk.status === 'cancelled') return '';
  if (chk.result === 'OK') return 'G';
  if (chk.result === 'NOK') return 'R';
  if (today > chk.dueDate) return 'R';
  return diffDays(today, chk.dueDate) <= leadDays ? 'Y' : '';
}

export function buildStageSummary(stages, today, cfg) {
  const out = {};
  for (const s of STAGES) out[s.key] = stageStatus(stages[s.key], today, cfg);
  return out;
}

// ---- dashboard KPIs (mirrors the Excel Dashboard / Sheet3 formulas) -----------------------------
export function deptKpis(concerns) {
  const total = concerns.length;
  const closed = concerns.filter((c) => c.status === 'closed');
  const open = total - closed.length;
  const onTime = closed.filter((c) => commitmentStatus(c) === 'G').length;
  const days = closed.map((c) => diffDays(c.dateOpened, c.actualCloseDate)).filter((n) => n >= 0);
  return {
    total, open, closed: closed.length,
    commitmentPct: total ? Math.round((onTime / total) * 1000) / 10 : 0, // Sheet3: on-time closed / all concerns
    avgDaysToClose: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : 0,
  };
}
export function weeklySeries(concerns) {
  const w = {};
  const slot = (n) => (w[n] ||= { week: n, opened: 0, closed: 0, days: [] });
  for (const c of concerns) {
    if (c.dateOpened) slot(weekNum(c.dateOpened)).opened += 1;
    if (c.actualCloseDate) { const s = slot(weekNum(c.actualCloseDate)); s.closed += 1; s.days.push(diffDays(c.dateOpened, c.actualCloseDate)); }
  }
  return Object.values(w).sort((a, b) => a.week - b.week).map((s) => ({ week: s.week, opened: s.opened, closed: s.closed, avgDays: s.days.length ? Math.round(s.days.reduce((a, b) => a + b, 0) / s.days.length) : 0 }));
}
export { monthOf };
