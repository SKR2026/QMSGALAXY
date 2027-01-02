'use strict';
// Sankey flows and the Net-Zero tracker. Both return totals only, so they stay small
// however many entries there are. Only finally approved figures are used.
const { COL, ROLES, STATUS } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const c = require('./common');
const q = require('./queries');

const VIEWERS = [ROLES.SUPER, ROLES.MGMT, ROLES.PLANT];
const round = (n) => (n === null ? null : Math.round(n * 1000) / 1000);
const codeOf = (code) => String(code).replace(/^DEMO-/, '');

// The factor in force for a period: same KPI and unit, latest start month not after the period.
const { emissionsOf } = require('./factors');
const factorFor = (factors, kpiId, unit, month) => factors.filter((x) => x.kpiId === kpiId && x.unit === unit && x.from <= month)
  .sort((a, b) => b.from.localeCompare(a.from))[0];

const WATER_IN = [['WAT-GW', 'Ground water'], ['WAT-TP', 'Third party water']];
const WATER_OUT = [['ENV-009', 'Consumed'], ['WAT-DSW', 'Discharged to surface water'], ['WAT-DGW', 'Discharged to ground water']];
const WASTE_IN = [['ENV-012', 'Hazardous waste'], ['ENV-013', 'Non-hazardous waste']];
const WASTE_OUT = [['WST-RECY', 'Recycled'], ['WST-REUS', 'Reused or recovered'], ['WST-INCN', 'Incinerated'], ['WST-LFIL', 'Landfilled'], ['WST-OTHD', 'Other disposal']];
const KINDS = {
  energy: { unit: 'GJ' }, ghg: { unit: 'tCO2e' },
  water: { unit: 'kL', middle: 'Water', from: WATER_IN, to: WATER_OUT },
  waste: { unit: 'MT', middle: 'Waste', from: WASTE_IN, to: WASTE_OUT },
};

async function flow(ctx, d) {
  c.requireRole(ctx, ...VIEWERS);
  const kind = u.oneOf(d.kind || 'energy', Object.keys(KINDS), 'Flow');
  const spec = KINDS[kind];
  const company = await c.companySettings(ctx);
  const year = Number(d.year) || periods.fiscalYearOf(u.todayIST(ctx.now()).slice(0, 7), company.fiscalYearStart);
  const rows = (await q.rows(ctx, { demo: !!d.demo, year, plantId: d.plantId || undefined }))
    .filter((r) => r.status === STATUS.APPROVED && typeof r.value === 'number' && r.value > 0);
  const links = new Map();
  const add = (from, to, value) => links.set(`${from}\u0000${to}`, { from, to, value: (links.get(`${from}\u0000${to}`)?.value || 0) + value });

  if (kind === 'energy' || kind === 'ghg') {
    const factors = await ctx.store.query(COL.factors);
    for (const r of rows) {
      const f = factorFor(factors, r.kpiId, r.unit, r.periodEnd);
      if (!f || !(f[kind] > 0)) continue;
      if (kind === 'ghg' && !(f.scope > 0)) continue;
      const amount = kind === 'ghg' ? emissionsOf(r, f) : r.value * f[kind];
      const group = kind === 'ghg' ? `Scope ${f.scope}` : f.renewable ? 'Renewable' : 'Non-renewable';
      add(r.kpiName, group, amount);
      add(group, kind === 'ghg' ? 'Total emissions' : 'Total energy', amount);
    }
  } else {
    const names = new Map([...spec.from, ...spec.to]);
    const inputs = new Set(spec.from.map(([code]) => code));
    for (const r of rows) {
      const code = codeOf(r.kpiCode);
      if (!names.has(code)) continue;
      if (inputs.has(code)) add(names.get(code), spec.middle, r.value);
      else add(spec.middle, names.get(code), r.value);
    }
  }
  return { kind, year, unit: spec.unit, links: [...links.values()].map((l) => ({ ...l, value: round(l.value) })) };
}

/* ---------- Net zero ---------- */
const targetId = (demo) => (demo ? 'demo' : 'live');

async function netZero(ctx, d) {
  c.requireRole(ctx, ...VIEWERS);
  const demo = !!d.demo;
  const [company, target, factors, kpis] = await Promise.all([c.companySettings(ctx), ctx.store.get(COL.targets, targetId(demo)),
    ctx.store.query(COL.factors), ctx.store.query(COL.kpis)]);
  const current = periods.fiscalYearOf(u.todayIST(ctx.now()).slice(0, 7), company.fiscalYearStart);
  const first = target ? Math.min(target.baseYear, current) : current - 4;
  const K = c.byId(kpis);

  // Only the KPIs that can carry emissions are read, not the whole database.
  const approved = async (kpiId) => (await ctx.store.query(COL.submissions, { kpiId, status: STATUS.APPROVED, isDemo: demo,
    ...(d.plantId ? { plantId: d.plantId } : {}) })).filter((s) => c.canSee(ctx.user, s) && s.fiscalYear >= first && typeof s.value === 'number');
  const totals = async (ids, amount) => {
    const out = new Map();
    for (const list of await Promise.all(ids.map(approved))) {
      for (const s of list) {
        const a = amount(s);
        if (a) out.set(s.fiscalYear, { ...out.get(s.fiscalYear), [a.scope]: (out.get(s.fiscalYear)?.[a.scope] || 0) + a.value });
      }
    }
    return out;
  };
  const sourceIds = [...new Set(factors.filter((f) => f.scope > 0 && f.ghg > 0 && K.has(f.kpiId) && !!K.get(f.kpiId).isDemo === demo).map((f) => f.kpiId))];
  const calculated = await totals(sourceIds, (s) => {
    const f = factorFor(factors, s.kpiId, K.get(s.kpiId).unit, s.periodEnd);
    return f && f.scope > 0 && f.ghg > 0 ? { scope: f.scope, value: emissionsOf(s, f) } : null;
  });
  const scopeOf = { 'ENV-005': 1, 'ENV-006': 2 };
  const reportedIds = kpis.filter((k) => scopeOf[codeOf(k.code)] && !!k.isDemo === demo).map((k) => k.id);
  const reported = await totals(reportedIds, (s) => ({ scope: scopeOf[codeOf(K.get(s.kpiId).code)], value: s.value }));

  // One basis for every year, so that years can be compared.
  const basis = calculated.has(target ? target.baseYear : first) || !reported.size ? 'calculated' : 'reported';
  const data = basis === 'calculated' ? calculated : reported;
  const sum = (x) => (x ? Object.values(x).reduce((a, b) => a + b, 0) : null);
  const base = target ? sum(data.get(target.baseYear)) : null;
  const years = [];
  const last = target ? Math.max(target.targetYear, current) : current;
  for (let y = first; y <= last; y++) {
    const x = data.get(y), actual = y > current ? null : sum(x);
    let goal = null;
    if (target && base !== null && y >= target.baseYear) {
      const done = Math.min(1, (y - target.baseYear) / (target.targetYear - target.baseYear));
      goal = base * (1 - (target.reductionPct / 100) * done);
    }
    const status = y === current ? 'progress' : y > current ? 'future' : actual === null || goal === null ? 'none' : actual <= goal + 1e-9 ? 'on' : 'off';
    years.push({ year: y, scope1: round(x?.[1] ?? null), scope2: round(x?.[2] ?? null), scope3: round(x?.[3] ?? null), actual: round(actual), goal: round(goal), status });
  }
  return { target: target ? { baseYear: target.baseYear, targetYear: target.targetYear, reductionPct: target.reductionPct } : null, base: round(base), basis, current, years };
}

async function saveTarget(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const year = (v, label) => {
    const n = u.num(v, label);
    if (!Number.isInteger(n) || n < 2000 || n > 2100) throw u.bad(`${label} is not valid.`);
    return n;
  };
  const doc = { baseYear: year(d.baseYear, 'Base year'), targetYear: year(d.targetYear, 'Target year'), reductionPct: u.num(d.reductionPct, 'Reduction') };
  if (doc.targetYear <= doc.baseYear) throw u.bad('The target year must be after the base year.');
  if (!(doc.reductionPct > 0 && doc.reductionPct <= 100)) throw u.bad('Reduction must be above 0 and at most 100 percent.');
  const id = targetId(!!d.demo);
  const previous = await ctx.store.get(COL.targets, id);
  await ctx.store.set(COL.targets, id, { ...doc, isDemo: !!d.demo, updatedBy: ctx.user.name, updatedAt: ctx.now().toISOString() });
  await c.audit(ctx, 'NETZERO_UPDATE', { recordId: id, previous: previous && { baseYear: previous.baseYear, targetYear: previous.targetYear, reductionPct: previous.reductionPct }, next: doc });
  return { ok: true };
}

module.exports = { flow, netZero, saveTarget };
