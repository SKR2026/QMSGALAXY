'use strict';
// A purchased material (Scope 3) may use the supplier's own factor instead of the average one.
const takesSupplierFactor = (f) => !!f && f.scope === 3 && f.ghg > 0;
// tCO2e of one entry. The supplier's factor REPLACES the average for the quantity it covers, so nothing counts twice.
function emissionsOf(s, f) {
  if (!takesSupplierFactor(f) || typeof s.supplierFactor !== 'number') return s.value * f.ghg;
  const covered = Math.min(s.supplierQty ?? s.value, s.value);
  return covered * s.supplierFactor + (s.value - covered) * f.ghg;
}
// Conversion factors (quantity -> GJ, tCO2e, tonnes). Only the Super Admin may change them.
// A factor applies from its "from" month until a later one, so past figures do not move
// when a new year's factor is added.
const { COL, ROLES } = require('../core/constants');
const u = require('../core/util');
const c = require('./common');

// Starting points to be checked by the Super Admin; nothing is applied until it is saved.
// Fuels: IPCC 2006 net calorific values and CO2 factors (CO2 only). Densities are assumptions.
// Grid electricity: CEA CO2 Baseline Database, all-India weighted average.
const fuel = (energy, ghg, source) => ({ energy, ghg, mass: null, scope: 1, renewable: false, source });
const grid = (from, ghg, source) => ({ from, energy: 0.0036, ghg, mass: null, scope: 2, renewable: false, source });
const SUGGESTED = {
  'ENG-ELEC': [grid('2024-04', 0.00071, 'CEA v22.0, FY 2024-25: 0.710 tCO2/MWh'), grid('2025-04', 0.000675, 'CEA v22.0, FY 2025-26: 0.675 tCO2/MWh')],
  'ENG-DSL': [{ from: '2024-04', ...fuel(35.776, 2.651, 'IPCC 2006: 43.0 GJ/t, 74.1 tCO2/TJ; assumed density 0.832 t/KL') }],
  'ENG-PET': [{ from: '2024-04', ...fuel(33.0, 2.287, 'IPCC 2006: 44.3 GJ/t, 69.3 tCO2/TJ; assumed density 0.745 t/KL') }],
  'ENG-LPG': [{ from: '2024-04', ...fuel(0.0473, 0.002985, 'IPCC 2006: 47.3 GJ/t, 63.1 tCO2/TJ') }],
  'ENG-PNG': [{ from: '2024-04', ...fuel(0.0356, 0.001997, 'Assumed 0.0356 GJ/SCM (use your gas bill); IPCC 2006: 56.1 tCO2/TJ') }],
  'ENG-SOL': [{ from: '2024-04', energy: 0.0036, ghg: 0, mass: null, scope: 0, renewable: true, source: '1 kWh = 0.0036 GJ; no direct emissions' }],
  'WST-UOIL': [{ from: '2024-04', energy: null, ghg: null, mass: 0.0009, scope: 0, renewable: false, source: 'Assumed used-oil density 0.9 kg/L' }],
};

// Totals in the standard KPI list that the app works out from the source figures. Each one stops being
// assignable once a factor that feeds it is saved.
const CALCULATED = {
  'ENV-001': (f) => f.energy > 0,
  'ENV-002': (f) => f.energy > 0 && f.renewable,
  'ENV-004': (f) => f.energy > 0 && f.scope === 1,
  'ENV-005': (f) => f.ghg > 0 && f.scope === 1,
  'ENV-006': (f) => f.ghg > 0 && f.scope === 2,
  'ENV-008': (f) => f.ghg > 0 && (f.scope === 1 || f.scope === 2),
};

// IDs of the KPIs not to be assigned. A KPI with its own factor is a source figure, so it stays.
function calculatedIds(factors, kpis) {
  const K = c.byId(kpis);
  const sources = factors.filter((f) => K.get(f.kpiId)?.active);
  const own = new Set(factors.map((f) => f.kpiId));
  return new Set(kpis.filter((k) => {
    const feeds = CALCULATED[k.code.replace(/^DEMO-/, '')];
    return feeds && !own.has(k.id) && sources.some((f) => !!f.isDemo === !!k.isDemo && feeds(f));
  }).map((k) => k.id));
}

// The default list shown by "Load default factors". "match" finds the likely KPI when the code differs.
const DEFAULTS = [
  ['ENG-ELEC', 'Grid electricity purchased', 'kWh'], ['ENG-DSL', 'Diesel', 'KL'], ['ENG-PET', 'Petrol', 'KL'], ['ENG-LPG', 'LPG', 'kg'],
  ['ENG-PNG', 'PNG / natural gas', 'SCM'], ['ENG-SOL', 'Solar electricity', 'kWh'], ['WST-UOIL', 'Used oil (weight only)', 'L'],
].map(([code, label, unit]) => ({ code, label, unit, group: 'Fuels, electricity and refrigerants', values: SUGGESTED[code] }))
  .concat(require('./factor-library'));

async function listFactors(ctx) {
  const [saved, kpis] = await Promise.all([ctx.store.query(COL.factors), ctx.store.query(COL.kpis)]);
  const suggestions = [];
  if (c.isSuper(ctx.user)) {
    for (const k of kpis) {
      // The demo library has no separate electricity KPI, so its ENV-003 uses the grid factor.
      const code = k.isDemo ? k.code.replace(/^DEMO-/, '').replace(/^ENV-003$/, 'ENG-ELEC') : k.code;
      for (const s of SUGGESTED[code] || []) {
        if (!saved.some((f) => f.kpiId === k.id && f.from === s.from)) suggestions.push({ ...s, kpiId: k.id, unit: k.unit, isDemo: !!k.isDemo });
      }
    }
  }
  return { factors: saved.sort((a, b) => a.kpiId.localeCompare(b.kpiId) || a.from.localeCompare(b.from)), suggestions,
    calculated: [...calculatedIds(saved, kpis)], defaults: c.isSuper(ctx.user) ? DEFAULTS : [] };
}

async function saveFactor(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const kpi = d.kpiId ? await ctx.store.get(COL.kpis, u.str(d.kpiId, 'KPI')) : null;
  if (!kpi) throw u.bad('Select a KPI.');
  if (kpi.valueType !== 'number') throw u.bad('Factors apply to quantity KPIs only.');
  const from = u.str(d.from, 'Effective from', { max: 7 });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(from)) throw u.bad('Effective from must be YYYY-MM.');
  const value = (v, label) => {
    const n = u.num(v, label, { required: false });
    if (n !== null && n < 0) throw u.bad(`${label} cannot be negative.`);
    return n;
  };
  const factor = {
    kpiId: kpi.id, from, unit: kpi.unit, energy: value(d.energy, 'GJ per unit'), ghg: value(d.ghg, 'tCO2e per unit'), mass: value(d.mass, 'Tonnes per unit'),
    scope: Number(u.oneOf(String(d.scope ?? '0'), ['0', '1', '2', '3'], 'Scope')), renewable: d.renewable === true,
    source: u.str(d.source, 'Source of the factor', { max: 300 }), isDemo: !!kpi.isDemo,
    updatedBy: ctx.user.name, updatedAt: ctx.now().toISOString(),
  };
  if (factor.energy === null && factor.ghg === null && factor.mass === null) throw u.bad('Enter at least one factor.');
  if (factor.ghg > 0 && !factor.scope) throw u.bad('Choose Scope 1, 2 or 3 for a factor with emissions.');
  const id = `${kpi.id}_${from}`;
  const previous = await ctx.store.get(COL.factors, id);
  await ctx.store.set(COL.factors, id, factor);
  await c.audit(ctx, previous ? 'FACTOR_UPDATE' : 'FACTOR_CREATE', { recordId: id, previous, next: factor });
  return { id };
}

async function deleteFactor(ctx, { id }) {
  c.requireRole(ctx, ROLES.SUPER);
  const previous = await ctx.store.get(COL.factors, u.str(id, 'Factor'));
  if (!previous) throw u.notFound('Factor not found.');
  await ctx.store.delete(COL.factors, id);
  await c.audit(ctx, 'FACTOR_DELETE', { recordId: id, previous });
  return { ok: true };
}

module.exports = { takesSupplierFactor, emissionsOf, calculatedIds, SUGGESTED, listFactors, saveFactor, deleteFactor, SUGGESTED };
