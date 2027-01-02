// Sub-menus and the figures behind them. No screen code here, so it can be tested directly.
import { consolidate } from './analytics.js';

export const MENUS = {
  E: ['Energy', 'Energy Consumption', 'GHG Emission', 'Water', 'Waste', 'Ambient Air Quality', 'Air Emissions', 'Operational Metrics', 'Waste Targets'],
  S: ['Work Force (Cl, HC)', 'Work Force (Op, HC)', 'Hires and Turnover', 'Employees and Workers Benefits', 'Human Resource Development',
    'Health & Safety', 'Training & Development', 'Diversity and Equal Opportunity', 'Human Rights'],
  G: ['Business Ethics'],
};
// Subcategory names already in use that belong to one of the sub-menus above.
const ALIAS = {
  E: { emissions: 'GHG Emission', air: 'Air Emissions' },
  S: { workforce: 'Work Force (Cl, HC)', safety: 'Health & Safety', health: 'Health & Safety', training: 'Training & Development', diversity: 'Diversity and Equal Opportunity', 'human rights': 'Human Rights' },
  G: { ethics: 'Business Ethics' },
};
export function menuOf(kpi) {
  const name = String(kpi.subcategory || '').trim();
  if (!name) return 'Other';
  const key = name.toLowerCase();
  return MENUS[kpi.category]?.find((m) => m.toLowerCase() === key) || ALIAS[kpi.category]?.[key] || name;
}
// Fixed sub-menus first, then any other subcategory that has KPIs.
export const menusFor = (category, kpis) => [...MENUS[category], ...[...new Set(kpis.filter((k) => k.category === category).map(menuOf))].filter((m) => !MENUS[category].includes(m)).sort()];

/* ---------- Periods ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const VIEWS = [['location', 'By location'], ['month', 'Monthly (MOM)'], ['quarter', 'Quarterly (QOQ)'], ['year', 'Yearly (YOY)']];
const fyText = (y, start) => (start === 1 ? `${y}` : `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`);
// [sort key, label] of the bar a record belongs to.
export function bucket(r, view, start) {
  if (view === 'location') return [String(r.plantName), r.plantName];
  if (view === 'month') return [r.periodEnd, `${MONTHS[Number(r.periodEnd.slice(5)) - 1]} ${r.periodEnd.slice(2, 4)}`];
  if (view === 'quarter') {
    const q = Math.floor(((Number(r.periodEnd.slice(5)) - start + 12) % 12) / 3) + 1;
    return [`${r.fiscalYear}-${q}`, `Q${q}`];
  }
  return [String(r.fiscalYear), fyText(r.fiscalYear, start)];
}
export function grouped(list, view, start) {
  const out = new Map();
  for (const r of list) {
    const [key, label] = bucket(r, view, start);
    if (!out.has(key)) out.set(key, { key, label, rows: [] });
    out.get(key).rows.push(r);
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/* ---------- Totals ---------- */
const round = (n) => Math.round(n * 1000) / 1000;
// Sum over several KPIs of each KPI's consolidated figure (so head counts use the latest month per plant).
export function total(list) {
  const byKpi = new Map();
  list.forEach((r) => byKpi.set(r.kpiId, [...(byKpi.get(r.kpiId) || []), r]));
  const values = [...byKpi.values()].map((set) => consolidate(set).actual).filter((v) => typeof v === 'number');
  return values.length ? round(values.reduce((a, b) => a + b, 0)) : null;
}

export const factorFor = (factors, row) => factors.filter((f) => f.kpiId === row.kpiId && f.unit === row.unit && f.from <= row.periodEnd)
  .sort((a, b) => b.from.localeCompare(a.from))[0] || null;

const MASS_UNITS = { kg: 0.001, mt: 1, t: 1, tonne: 1, tonnes: 1 };
export function tonnesPer(factors, row) {
  const fixed = MASS_UNITS[String(row.unit).toLowerCase()];
  return fixed ?? factorFor(factors, row)?.mass ?? null;
}

// A purchased material (Scope 3) may carry the supplier's own factor. Same rule as on the server.
export function emissionsOf(r, f) {
  if (!(f.scope === 3 && f.ghg > 0) || typeof r.supplierFactor !== 'number') return r.value * f.ghg;
  const covered = Math.min(r.supplierQty ?? r.value, r.value);
  return covered * r.supplierFactor + (r.value - covered) * f.ghg;
}

// Approved source figures converted with the factor in force for their month.
// measure: 'energy' (GJ) or 'ghg' (tCO2e). missing = KPIs that have a factor, but none for some month.
export function converted(rows, factors, measure) {
  const known = new Set(factors.filter((f) => typeof f[measure] === 'number').map((f) => f.kpiId));
  const items = [], missing = new Set();
  for (const r of rows) {
    if (r.status !== 'APPROVED' || typeof r.value !== 'number' || !known.has(r.kpiId)) continue;
    const f = factorFor(factors, r);
    if (!f || typeof f[measure] !== 'number') { missing.add(r.kpiName); continue; }
    items.push({ ...r, amount: measure === 'ghg' ? emissionsOf(r, f) : r.value * f[measure], scope: f.scope, renewable: f.renewable });
  }
  return { items, missing: [...missing] };
}
export const sumAmount = (list) => round(list.reduce((a, r) => a + r.amount, 0));
export function slices(list, label) {
  const out = new Map();
  list.forEach((r) => out.set(label(r), (out.get(label(r)) || 0) + r.amount));
  return [...out].map(([name, value]) => ({ label: name, value: round(value) })).filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
}

// Pie-chart groups among these KPIs: Map(chart name -> [{kpi, part}]).
export function chartGroups(kpis) {
  const out = new Map();
  kpis.forEach((k) => (k.charts || []).forEach(({ group, part }) => out.set(group, [...(out.get(group) || []), { kpi: k, part }])));
  return out;
}

// Hire and turnover rate = people who joined or left / average of opening and closing head count.
export const RATES = [
  ['Employee hire rate', 'Employee hires by gender', 'employees'], ['Worker hire rate', 'Worker hires by gender', 'workers'],
  ['Employee turnover rate', 'Employee turnover by gender', 'employees'], ['Worker turnover rate', 'Worker turnover by gender', 'workers'],
];
export function rateTable(rows, kpis, view, start, [, flowChart, who]) {
  const groups = chartGroups(kpis);
  const parts = (name) => new Map((groups.get(name) || []).map((x) => [x.kpi.id, x.part]));
  const flow = parts(flowChart), close = parts(`${who[0].toUpperCase()}${who.slice(1)} by gender`), open = parts(`Opening ${who} by gender`);
  const used = rows.filter((r) => r.status === 'APPROVED' && (flow.has(r.kpiId) || close.has(r.kpiId) || open.has(r.kpiId)));
  return grouped(used, view, start).map((g) => {
    const rate = (part) => {
      const pick = (map) => g.rows.filter((r) => map.has(r.kpiId) && (!part || map.get(r.kpiId) === part));
      const counts = [total(pick(open).map((r) => ({ ...r, aggregation: 'first' }))), total(pick(close))].filter((v) => v !== null);
      const moved = total(pick(flow)), average = counts.length ? counts.reduce((a, b) => a + b, 0) / counts.length : 0;
      return moved === null || !average ? null : Math.round((moved / average) * 1000) / 10;
    };
    return { label: g.label, all: rate(), male: rate('Male'), female: rate('Female') };
  }).filter((x) => x.all !== null);
}
