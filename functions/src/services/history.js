'use strict';
// Past data loaded by the Super Admin. It is stored as finally approved (no Maker/Checker step),
// and is marked as a historical upload in the approval history and the audit trail.
const { COL, STATUS } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const c = require('./common');
const workflow = require('./workflow');

async function context(ctx) {
  const [plants, kpis, users, customs, company, subs] = await Promise.all([ctx.store.query(COL.plants), ctx.store.query(COL.kpis),
    ctx.store.query(COL.users), ctx.store.query(COL.periods), c.companySettings(ctx), ctx.store.query(COL.submissions)]);
  return { plants, kpis, users, customs, company, subs, planned: [] };
}

// cells: plant code, KPI code, period, value, inputs, target, remarks, maker email, checker email
function parseRow(ctx, L, v) {
  const plant = L.plants.find((p) => p.code === u.slug(v[0])); if (!plant) throw u.bad(`Unknown plant code "${v[0]}".`);
  const kpi = L.kpis.find((k) => k.code === u.slug(v[1])); if (!kpi) throw u.bad(`Unknown KPI code "${v[1]}".`);
  if (kpi.isDemo && !plant.isDemo) throw u.bad('Demo KPIs can only be used with demo plants.');
  // Excel often turns "2025-04" into a date.
  const key = u.str(v[2], 'Reporting period', { max: 30 }).replace(/^(\d{4}-\d{2})-01$/, '$1');
  const p = periods.parsePeriod(key, L.company.fiscalYearStart, L.customs);
  if (p.end >= u.todayIST(ctx.now()).slice(0, 7)) throw u.bad(`${p.label} has not ended. Use the normal Maker entry for it.`);
  const id = `${plant.id}_${kpi.id}_${p.key}`;
  const clash = [...L.subs, ...L.planned].find((s) => s.plantId === plant.id && s.kpiId === kpi.id && s.id !== id
    && periods.overlaps({ start: s.periodStart, end: s.periodEnd }, p));
  if (clash) throw u.bad(`${kpi.code} at ${plant.code} already covers ${clash.periodLabel}. Overlapping periods would double count.`);
  if (L.planned.some((x) => x.id === id)) throw u.bad('This plant, KPI and period appears twice in the file.');
  const inputs = Object.fromEntries(String(v[4]).split(/[,;]/).filter(Boolean).map((x) => x.split('=').map((y) => y.trim())));
  const result = workflow.computeValue(kpi, { value: v[3], inputs }, { complete: true });
  const person = (mail, label) => {
    if (!mail) return '';
    const x = L.users.find((y) => y.email === mail.toLowerCase());
    if (!x) throw u.bad(`${label} email "${mail}" not found.`);
    if (!!x.isDemo !== !!plant.isDemo) throw u.bad('Demo and genuine records cannot be mixed.');
    return x.id;
  };
  const old = L.subs.find((s) => s.id === id);
  const target = v[5] !== '' ? u.num(v[5], 'Target') : old ? old.target : kpi.target ?? null;
  const item = {
    id, plantId: plant.id, kpiId: kpi.id, category: kpi.category, periodKey: p.key, periodType: p.type, periodLabel: p.label,
    periodStart: p.start, periodEnd: p.end, fiscalYear: p.fiscalYear, frequency: p.type, isDemo: !!plant.isDemo, target,
    makerId: person(v[7], 'Maker') || old?.makerId || '', checkerId: person(v[8], 'Checker') || old?.checkerId || '',
    value: result.value, inputs: result.inputs, remarks: u.str(v[6], 'Remarks', { required: false, max: 1000 }),
  };
  L.planned.push(item);
  const summary = `${plant.code} | ${kpi.code} | ${p.label} = ${item.value} — ${old ? `REPLACES ${old.value ?? 'blank'} (${old.status})` : 'new'}`;
  return { item, summary };
}

async function save(ctx, item) {
  const now = ctx.now().toISOString();
  await ctx.store.transaction(async (tx) => {
    const old = await tx.get(COL.submissions, item.id);
    const a = await tx.get(COL.assignments, item.id);
    const dueDate = a?.dueDate || `${periods.addMonths(item.periodEnd, 1)}-10`;
    const createdAt = a?.createdAt || now;
    const next = { ...old, ...item, dueDate, createdAt, status: STATUS.APPROVED, documentIds: old?.documentIds || [],
      version: (old?.version || 0) + 1, rev: (old?.rev || 0) + 1, historical: true, returnRemarks: '',
      loggedAt: now, loggedBy: ctx.user.id, submittedAt: now, submittedBy: ctx.user.id, checkedAt: null, checkedBy: null, approvedAt: now, approvedBy: ctx.user.id, updatedAt: now };
    const { value, inputs, remarks, ...assignment } = item;
    tx.set(COL.assignments, item.id, { ...a, ...assignment, dueDate, createdAt });
    tx.set(COL.submissions, item.id, next);
    tx.create(COL.versions, `${item.id}__v${next.version}`, { submissionId: item.id, version: next.version, value, inputs, remarks,
      documentIds: next.documentIds, target: item.target, submittedBy: ctx.user.id, submittedByName: ctx.user.name, submittedAt: now, isDemo: item.isDemo });
    tx.create(COL.approvals, `${item.id}__${String(next.rev).padStart(5, '0')}`, { submissionId: item.id, plantId: item.plantId, action: 'historical-upload',
      from: old?.status || null, to: STATUS.APPROVED, version: next.version, userId: ctx.user.id, userName: ctx.user.name, remarks, timestamp: now, isDemo: item.isDemo });
    c.auditTx(ctx, tx, 'HISTORY_UPLOAD', { plantId: item.plantId, recordId: item.id,
      previous: old ? { status: old.status, value: old.value } : null, next: { status: STATUS.APPROVED, value } });
  });
}

module.exports = { context, parseRow, save };
