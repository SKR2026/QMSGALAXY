'use strict';
// Sample history for every KPI, so that each tab has something to show. Demo records only.
// The figures are invented. They are written directly as finally approved, in parallel.
const { COL, STATUS } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const { compile } = require('../core/formula');
const masters = require('./masters');
const { SUGGESTED } = require('./factors');
const { SECTIONS } = require('./brsr');
const catalogue = require('./catalogue');
const esgCatalogue = require('./catalogue-esg');

// Typical monthly figure for one plant.
const BASE = {
  'ENG-ELEC': 120000, 'ENG-DSL': 12, 'ENG-PET': 3, 'ENG-LPG': 900, 'ENG-PNG': 4000, 'ENG-SOL': 30000,
  'ENV-001': 700, 'ENV-002': 110, 'ENV-004': 540, 'ENV-005': 45, 'ENV-006': 85, 'ENV-007': 210, 'ENV-008': 340,
  'ENV-009': 4800, 'ENV-010': 900, 'ENV-011': 700, 'ENV-012': 6, 'ENV-013': 30, 'ENV-015': 2,
  'WAT-GW': 3000, 'WAT-TP': 2500, 'WAT-DSW': 400, 'WAT-DGW': 300, 'WST-RECY': 18, 'WST-REUS': 7, 'WST-INCN': 4, 'WST-LFIL': 5, 'WST-OTHD': 2,
  'SOC-006': 420, 'SOC-008': 130, 'SOC-012': 4, 'HRD-WELL': 420000, 'DIV-FWAGE': 2600000, 'DIV-FWPCT': 22, 'ETH-FINE': 0, 'OPS-SOLD': 52000,
};
const NONE_EXPECTED = /incident|fatal|violation|breach|complaint|corrupt|discrimin|harass|child|forced|unresolved|penalt|dismiss/i;

function baseFor(k, n) {
  const code = k.code;
  // The original demo KPIs already have entries around their target: the history must be on the same scale.
  if (k.existing && typeof k.target === 'number') return k.target || 0.3;
  if (code in BASE) return BASE[code];
  if (/^WF[CO]-/.test(code)) return (code[4] === 'E' ? 90 : 160) * (code[5] === 'P' ? 1 : 0.4) * (code[6] === 'M' ? 1 : 0.3);
  if (/^(HIR|TRN)-/.test(code)) return /F$/.test(code) ? 1 : 3;
  if (/^PL-.*DUE/.test(code)) return 4;
  if (/^PL-.*RET/.test(code)) return 3;
  if (NONE_EXPECTED.test(k.name)) return 0.3;
  if (k.valueType === 'percent') return 72;
  if (k.unit === 'kg' || k.unit === 'L') return 250 + (n % 7) * 90;
  if (k.unit === 'mg/m3') return 25 + (n % 5) * 6;
  if (k.unit === 'MT') return 1 + (n % 4);
  if (/INR/.test(k.unit)) return 150000;
  return 12 + (n % 9) * 6;
}

// Older years are a little worse, and months vary, so that trends have a visible shape.
function figure(k, n, plantNo, month, yearsAgo) {
  const base = baseFor(k, n) * (plantNo && !k.existing ? 0.72 : 1);
  const season = 1 + 0.09 * Math.sin((Number(month.slice(5)) + n) / 1.9);
  const drift = 1 + (k.direction === 'lower' ? 0.07 : -0.06) * yearsAgo;
  if (base < 1) return (Number(month.slice(5)) + n + plantNo) % 7 === 0 ? 1 : 0;
  const value = base * drift * (/^(WF[CO]|PL)-/.test(k.code) ? 1 : season);
  return value >= 20 ? Math.round(value) : Math.round(value * 10) / 10;
}

function entry(k, value) {
  if (k.formula) {
    const rate = k.inputs.some((i) => i.key === 'man_hours');
    const inputs = Object.fromEntries(k.inputs.map((i, x) => [i.key, rate ? (i.key === 'man_hours' ? 450000 : Math.min(1, Math.round(value / 40))) : x === 0 ? Math.min(95, Math.round(value)) : 100]));
    return { inputs, value: compile(k.formula).evaluate(inputs) };
  }
  if (k.valueType === 'boolean') return { inputs: {}, value: 'Yes' };
  if (k.valueType === 'text') return { inputs: {}, value: `DEMO sample note for ${k.name}.` };
  if (k.valueType === 'percent') return { inputs: {}, value: Math.min(100, value) };
  return { inputs: {}, value: /^(Nos|Count|Headcount)$/.test(k.unit) ? Math.round(value) : value };
}

const inChunks = async (list, fn, size = 200) => { for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(fn)); };

// existing: demo KPIs that already have workflow entries, with the first month of those entries.
async function showcase(ctx, { people, fyStart, existing, firstWorkflowMonth }) {
  const now = ctx.now().toISOString();
  const thisMonth = u.todayIST(ctx.now()).slice(0, 7);
  const fy = periods.fiscalYearOf(thisMonth, fyStart);
  const library = [...catalogue, ...esgCatalogue].filter((k) => !existing.some((x) => x.code === k.code));
  const kpis = existing.map((k) => ({ ...k, existing: true }));
  for (const base of library) {
    const code = `DEMO-${base.code}`;
    const { id } = await masters.saveKpi(ctx, { ...base, code, name: `DEMO ${base.name}`, isDemo: true, evidenceRequired: false });
    kpis.push({ ...(await ctx.store.get(COL.kpis, id)), id, code: base.code });
  }

  const records = [];
  for (const [n, k] of kpis.entries()) {
    // Emission sources get four years, for the Net-Zero tracker; the rest get two.
    const yearsBack = /^(ENG-|ENV-00[56])/.test(k.code) ? 3 : 1;
    const start = periods.parsePeriod(`FY${fy - yearsBack}`, fyStart).start;
    for (const [plantNo, { plant, maker, checker }] of people.entries()) {
      // The third plant keeps just the original ten KPIs, which keeps the demo quick to load.
      if (!k.existing && plantNo > 1) continue;
      for (let month = start; month < (k.existing ? firstWorkflowMonth : thisMonth); month = periods.addMonths(month, 1)) {
        const p = periods.parsePeriod(month, fyStart);
        const { inputs, value } = entry(k, figure(k, n, plantNo, month, fy - p.fiscalYear));
        const typical = baseFor(k, n) * (plantNo && !k.existing ? 0.72 : 1);
        const target = k.existing ? k.target : ['number', 'percent'].includes(k.valueType) && typical >= 1 ? Math.round(typical * (k.direction === 'lower' ? 1.05 : 0.98)) : null;
        records.push({
          id: `${plant.id}_${k.id}_${month}`, plantId: plant.id, kpiId: k.id, category: k.category, makerId: maker.id, checkerId: checker.id,
          periodKey: p.key, periodType: p.type, periodLabel: p.label, periodStart: p.start, periodEnd: p.end, fiscalYear: p.fiscalYear,
          dueDate: `${periods.addMonths(month, 1)}-10`, target, frequency: p.type, isDemo: true, createdAt: now, value, inputs,
        });
      }
    }
  }
  await inChunks(records, ({ value, inputs, ...assignment }) => Promise.all([
    ctx.store.set(COL.assignments, assignment.id, assignment),
    ctx.store.set(COL.submissions, assignment.id, { ...assignment, value, inputs, remarks: 'DEMO sample', status: STATUS.APPROVED, historical: true,
      documentIds: [], version: 1, rev: 1, approvedAt: now, approvedBy: ctx.user.id, updatedAt: now }),
  ]), 100);

  // Conversion factors for the demo energy KPIs, reaching back over the whole history.
  const oldest = periods.parsePeriod(`FY${fy - 3}`, fyStart).start;
  for (const k of kpis) {
    for (const [i, s] of (SUGGESTED[k.code] || []).entries()) {
      const from = i === 0 ? oldest : s.from;
      await ctx.store.set(COL.factors, `${k.id}_${from}`, { ...s, from, kpiId: k.id, unit: k.unit, isDemo: true, updatedBy: ctx.user.name, updatedAt: now,
        source: `DEMO (check before real use): ${s.source}` });
    }
  }
  await ctx.store.set(COL.targets, 'demo', { baseYear: fy - 3, targetYear: fy + 4, reductionPct: 42, isDemo: true, updatedBy: ctx.user.name, updatedAt: now });

  const written = SECTIONS.flatMap((s) => s.items).filter((i) => !i.lines.length);
  const responses = Object.fromEntries(written.map((i) => [i.id, `DEMO sample answer. ${i.title}: describe the company's position, the person responsible and any action planned.`]));
  for (const [year, turnover] of [[fy, 850], [fy - 1, 780]]) {
    await ctx.store.set(COL.brsr, `demo-${year}`, { year, isDemo: true, responses, turnover, updatedBy: ctx.user.name, updatedAt: now });
  }
  return { kpis: kpis.length, records: records.length };
}

module.exports = { showcase, inChunks };
