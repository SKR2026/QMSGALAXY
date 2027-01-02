'use strict';
// Read side: row lists, detail view, dashboard analytics, audit trail.
const { COL, ROLES, STATUS, STATUS_LABEL, CATEGORIES } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const { compile } = require('../core/formula');
const c = require('./common');

const round = (n, d = 2) => (n === null || n === undefined ? null : Math.round(n * 10 ** d) / 10 ** d);

// All submissions the user may see, joined with names. Demo and genuine data are never combined.
const { takesSupplierFactor } = require('./factors');

// The conversion factor in force for a KPI on a date.
async function factorOf(ctx, kpi, date) {
  return (await ctx.store.query(COL.factors, { kpiId: kpi.id })).filter((f) => f.unit === kpi.unit && f.from <= date)
    .sort((a, b) => b.from.localeCompare(a.from))[0] || null;
}

async function rows(ctx, f = {}) {
  const where = { isDemo: !!f.demo };
  if (f.year) where.fiscalYear = Number(f.year);
  if (f.plantId) where.plantId = f.plantId;
  // Narrow in the database where possible, so that old records are not read needlessly.
  if (f.makerId) where.makerId = f.makerId;
  if (f.checkerId) where.checkerId = f.checkerId;
  if (f.kpiId) where.kpiId = f.kpiId;
  if (f.unlockPending) where.unlockPending = true;
  if (f.status && f.status !== 'OVERDUE') where.status = f.status;
  const [subs, plants, users, kpis, company] = await Promise.all([ctx.store.query(COL.submissions, where),
    ctx.store.query(COL.plants), ctx.store.query(COL.users), ctx.store.query(COL.kpis), c.companySettings(ctx)]);
  const P = c.byId(plants), U = c.byId(users), K = c.byId(kpis);
  const today = u.todayIST(ctx.now());
  let out = subs.filter((s) => c.canSee(ctx.user, s)).map((s) => {
    const k = K.get(s.kpiId) || {}, p = P.get(s.plantId) || {};
    return {
      ...s, plantName: p.name, plantCode: p.code, kpiCode: k.code, kpiName: k.name, unit: k.unit, valueType: k.valueType,
      category: k.category, categoryName: CATEGORIES[k.category], direction: k.direction, aggregation: k.aggregation, formula: k.formula,
      mandatory: k.mandatory, evidenceRequired: k.evidenceRequired,
      makerName: U.get(s.makerId)?.name || s.makerName, checkerName: U.get(s.checkerId)?.name || s.checkerName, approverName: U.get(s.approvedBy)?.name || s.approverName,
      statusLabel: STATUS_LABEL[s.status],
      loggedAt: s.loggedAt || s.submittedAt || null, // older records have only the submission date
      overdue: s.dueDate < today && [STATUS.NOT_STARTED, STATUS.DRAFT, STATUS.RETURNED_BY_CHECKER, STATUS.RETURNED_BY_ADMIN].includes(s.status),
    };
  });
  // Management sees values only once finally approved; in-progress rows show status but no figures.
  out = out.map((r) => (c.restricted(ctx.user, r) ? { ...r, value: null, inputs: {}, remarks: '', returnRemarks: '', documentIds: [] } : r));
  out = narrow(out, f, company.fiscalYearStart);
  if (f.slim) out = out.map((r) => Object.fromEntries((SLIM[f.slim] || SLIM.figures).map((k) => [k, r[k]])));
  return out.sort((a, b) => (a.periodStart || a.periodEnd).localeCompare(b.periodStart || b.periodEnd) || a.plantName.localeCompare(b.plantName) || a.kpiCode.localeCompare(b.kpiCode));
}

// Screens that total many records ask only for the fields they use.
const FIGURES = ['id', 'kpiId', 'kpiCode', 'kpiName', 'unit', 'valueType', 'category', 'direction', 'aggregation', 'formula', 'value', 'target', 'inputs',
  'status', 'plantId', 'plantName', 'periodStart', 'periodEnd', 'fiscalYear'];
const SLIM = {
  figures: FIGURES,
  people: ['id', 'kpiCode', 'kpiName', 'plantName', 'periodStart', 'periodEnd', 'periodLabel', 'status', 'statusLabel', 'overdue', 'dueDate', 'target',
    'makerId', 'makerName', 'checkerId', 'checkerName', 'submittedAt', 'historical'],
};

function narrow(list, f, fyStart) {
  let out = list;
  if (f.category) out = out.filter((r) => r.category === f.category);
  if (f.kpiId) out = out.filter((r) => r.kpiId === f.kpiId);
  if (f.status) out = out.filter((r) => (f.status === 'OVERDUE' ? r.overdue : r.status === f.status));
  const range = periodRange(f, fyStart);
  if (range) out = out.filter((r) => r.periodStart >= range.start && r.periodEnd <= range.end);
  return out;
}

const OPEN = [STATUS.NOT_STARTED, STATUS.DRAFT, STATUS.RETURNED_BY_CHECKER, STATUS.RETURNED_BY_ADMIN];
const currentYear = async (ctx) => periods.fiscalYearOf(u.todayIST(ctx.now()).slice(0, 7), (await c.companySettings(ctx)).fiscalYearStart);
const merge = async (ctx, filters) => (await Promise.all(filters.map((x) => rows(ctx, x)))).flat()
  .sort((a, b) => a.periodStart.localeCompare(b.periodStart) || a.plantName.localeCompare(b.plantName) || a.kpiCode.localeCompare(b.kpiCode));

// One page of a submission list. Work queues read only the records in that queue.
const PAGE = 100;
async function page(ctx, d = {}) {
  const me = ctx.user.id, scope = d.scope || 'all';
  const base = { demo: !!d.demo, year: d.year || undefined, plantId: d.plantId || undefined };
  const exact = d.status && d.status !== 'OVERDUE' ? d.status : undefined;
  let list;
  if (scope === 'entry') {
    // The Super Admin sees every open entry, of all Makers or a chosen one.
    const makerId = c.isSuper(ctx.user) ? d.makerId || undefined : me;
    list = (await merge(ctx, OPEN.map((status) => ({ ...base, makerId, status })))).filter((r) => r.makerId);
  }
  else if (scope === 'checking') list = await rows(ctx, { ...base, checkerId: c.isSuper(ctx.user) ? undefined : me, status: STATUS.SUBMITTED });
  else if (scope === 'final') list = await rows(ctx, { ...base, status: STATUS.PENDING_ADMIN });
  else if (scope === 'unlock') {
    c.requireRole(ctx, ROLES.SUPER);
    list = await rows(ctx, { ...base, unlockPending: true });
  } else if (scope === 'assignments' || scope === 'submissions') list = await rows(ctx, { ...base, makerId: me, status: exact });
  else list = await rows(ctx, { ...base, year: base.year || await currentYear(ctx), status: exact });
  if (scope === 'submissions') list = list.filter((r) => r.version > 0);
  if (d.status) list = list.filter((r) => (d.status === 'OVERDUE' ? r.overdue : r.status === d.status));
  const wanted = String(d.search || '').trim().toLowerCase();
  if (wanted) list = list.filter((r) => `${r.kpiCode} ${r.kpiName}`.toLowerCase().includes(wanted));
  const size = d.export ? 2000 : PAGE;
  const pages = Math.max(1, Math.ceil(list.length / size));
  const at = Math.min(pages, Math.max(1, Math.floor(Number(d.page)) || 1));
  return { total: list.length, page: at, pages, rows: list.slice((at - 1) * size, at * size) };
}

// The Maker and Checker home screen: open work, plus this year's approvals.
async function work(ctx, d = {}) {
  const me = ctx.user.id, demo = !!d.demo, filters = [];
  if (c.has(ctx.user, ROLES.MAKER)) filters.push(...[...OPEN, STATUS.SUBMITTED, STATUS.PENDING_ADMIN].map((status) => ({ demo, makerId: me, status })));
  if (c.has(ctx.user, ROLES.CHECKER)) filters.push({ demo, checkerId: me, status: STATUS.SUBMITTED });
  const list = await merge(ctx, filters);
  const approved = c.has(ctx.user, ROLES.MAKER) ? (await rows(ctx, { demo, makerId: me, status: STATUS.APPROVED, year: await currentYear(ctx) })).length : 0;
  return { rows: [...new Map(list.map((r) => [r.id, r])).values()], approved };
}

function periodRange(f, fyStart) {
  if (!f.year) return null;
  if (f.month) {
    const m = Number(f.month);
    const key = `${m >= fyStart ? Number(f.year) : Number(f.year) + 1}-${String(m).padStart(2, '0')}`;
    return { start: key, end: key };
  }
  if (f.quarter) return periods.parsePeriod(`FY${f.year}-Q${f.quarter}`, fyStart);
  if (f.half) return periods.parsePeriod(`FY${f.year}-H${f.half}`, fyStart);
  return null;
}

// Consolidate approved rows of ONE KPI (any number of plants/periods).
// Assignments cannot overlap for a plant+KPI, so nothing is counted twice.
function consolidate(list) {
  const ok = list.filter((r) => r.status === STATUS.APPROVED).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const total = list.length, count = ok.length;
  if (!count) return { actual: null, target: null, count, total };
  const r0 = ok[0];
  const nums = (arr) => arr.filter((v) => typeof v === 'number');
  const sum = (arr) => arr.reduce((a, b) => a + b, 0);
  const avg = (arr) => (arr.length ? sum(arr) / arr.length : null);
  // Latest approved record of each plant, for "closing value" KPIs such as headcount.
  // For 'first' the list is read backwards, so the earliest record of each plant wins.
  const latest = [...new Map((r0.aggregation === 'first' ? [...ok].reverse() : ok).map((r) => [r.plantId, r])).values()];
  const targets = nums(ok.map((r) => r.target));
  let actual = null, target = null;
  switch (r0.aggregation) {
    case 'sum': actual = sum(nums(ok.map((r) => r.value))); target = targets.length ? sum(targets) : null; break;
    case 'average': actual = avg(nums(ok.map((r) => r.value))); target = avg(targets); break;
    case 'formula': {
      const totals = {};
      ok.forEach((r) => Object.entries(r.inputs).forEach(([k, v]) => { totals[k] = (totals[k] || 0) + v; }));
      actual = compile(r0.formula).evaluate(totals); target = avg(targets); break;
    }
    case 'first':
    case 'last':
      if (r0.valueType === 'number') {
        actual = sum(nums(latest.map((r) => r.value)));
        const t = nums(latest.map((r) => r.target)); target = t.length ? sum(t) : null;
      } else if (r0.valueType === 'boolean') actual = latest.every((r) => r.value === 'Yes') ? 'Yes' : 'No';
      else if (r0.valueType === 'percent') { actual = avg(nums(latest.map((r) => r.value))); target = avg(targets); }
      else actual = latest.length === 1 ? latest[0].value : `${latest.length} narrative entries`;
      break;
    default: // 'none': only meaningful when there is a single record
      if (count === 1) { actual = ok[0].value; target = ok[0].target; }
  }
  return { actual: typeof actual === 'number' ? round(actual, 4) : actual, target: round(target, 4), count, total };
}

// Achievement 0..100 against target. Yes/No KPIs score 100 or 0.
function achievement(row, actual, target) {
  if (row.valueType === 'boolean') return actual === null ? null : actual === 'Yes' ? 100 : 0;
  if (typeof actual !== 'number' || typeof target !== 'number') return null;
  if (row.direction === 'lower') return actual <= target ? 100 : target <= 0 ? 0 : round((target / actual) * 100, 1);
  return target <= 0 ? 100 : round(Math.min(100, (actual / target) * 100), 1);
}

const group = (list, key) => list.reduce((m, r) => m.set(r[key], [...(m.get(r[key]) || []), r]), new Map());
const mean = (a) => (a.length ? round(a.reduce((x, y) => x + y, 0) / a.length, 1) : null);

// Score = average achievement per (plant, KPI); category = average of those; overall = average of categories.
function scores(list) {
  const per = { E: [], S: [], G: [] };
  for (const set of group(list.map((r) => ({ ...r, pk: `${r.plantId}|${r.kpiId}` })), 'pk').values()) {
    const x = consolidate(set);
    const a = achievement(set[0], x.actual, x.target);
    if (a !== null && x.count) per[set[0].category].push(a);
  }
  const out = { E: mean(per.E), S: mean(per.S), G: mean(per.G) };
  out.overall = mean([out.E, out.S, out.G].filter((v) => v !== null));
  return out;
}

function counts(list) {
  const n = (s) => list.filter((r) => r.status === s).length;
  const approved = n(STATUS.APPROVED);
  return {
    total: list.length, approved, completion: list.length ? round((approved / list.length) * 100, 1) : null,
    pendingMaker: list.filter((r) => [STATUS.NOT_STARTED, STATUS.DRAFT, STATUS.RETURNED_BY_CHECKER, STATUS.RETURNED_BY_ADMIN].includes(r.status)).length,
    pendingChecker: n(STATUS.SUBMITTED), pendingAdmin: n(STATUS.PENDING_ADMIN),
    overdue: list.filter((r) => r.overdue).length,
    byStatus: Object.fromEntries(Object.values(STATUS).map((s) => [STATUS_LABEL[s], n(s)])),
  };
}

function kpiTable(list) {
  return [...group(list, 'kpiId').values()].map((set) => {
    const x = consolidate(set), r = set[0];
    return { kpiId: r.kpiId, code: r.kpiCode, name: r.kpiName, category: r.category, unit: r.unit, direction: r.direction, ...x, achievement: achievement(r, x.actual, x.target) };
  }).sort((a, b) => a.category.localeCompare(b.category) || a.code.localeCompare(b.code));
}

async function dashboard(ctx, f = {}) {
  const company = await c.companySettings(ctx);
  const fy = company.fiscalYearStart;
  const now = ctx.now();
  const year = Number(f.year) || periods.fiscalYearOf(u.todayIST(now).slice(0, 7), fy);
  // Each year is read once and then narrowed in memory.
  const loaded = new Map();
  const load = (y) => loaded.get(y) || loaded.set(y, rows(ctx, { demo: f.demo, year: y, plantId: f.plantId })).get(y);
  const pick = async (x) => narrow(await load(Number(x.year)), x, fy);
  const list = await pick({ ...f, year, status: '' });
  const shown = f.status ? list.filter((r) => (f.status === 'OVERDUE' ? r.overdue : r.status === f.status)) : list;

  // Previous period of the same length: previous month / quarter / half, else previous year.
  let prevFilter = { ...f, year: year - 1, status: '' };
  if (f.month) prevFilter = Number(f.month) === fy ? { ...prevFilter, month: ((fy + 10) % 12) + 1 } : { ...f, year, status: '', month: ((Number(f.month) + 10) % 12) + 1 };
  else if (f.quarter) prevFilter = Number(f.quarter) === 1 ? { ...prevFilter, quarter: 4 } : { ...f, year, status: '', quarter: Number(f.quarter) - 1 };
  const prev = await pick(prevFilter);

  const start = periods.parsePeriod(`FY${year}`, fy).start;
  const trend = [];
  const all = await pick({ year, category: f.category, kpiId: f.kpiId });
  for (let i = 0; i < 12; i++) {
    const month = periods.addMonths(start, i);
    const set = all.filter((r) => r.periodEnd === month);
    trend.push({ month, label: periods.monthLabel(month), ...scores(set), completion: counts(set).completion });
  }
  const plants = [...group(list, 'plantId').values()].map((set) => ({ plantId: set[0].plantId, name: set[0].plantName, ...scores(set), ...counts(set) }))
    .sort((a, b) => (b.overall ?? -1) - (a.overall ?? -1))
    .map((p, i) => ({ ...p, rank: p.overall === null ? null : i + 1 }));
  return { year, scores: scores(list), previous: scores(prev), counts: counts(shown), plants, kpis: kpiTable(shown), trend };
}

async function detail(ctx, { id }) {
  const s = await ctx.store.get(COL.submissions, id);
  if (!s || !c.canSee(ctx.user, s)) throw u.notFound('Submission not found.');
  const [row] = (await rows(ctx, { demo: s.isDemo, year: s.fiscalYear, plantId: s.plantId, kpiId: s.kpiId })).filter((r) => r.id === id);
  const kpi = await ctx.store.get(COL.kpis, s.kpiId);
  const hide = c.restricted(ctx.user, s);
  const factor = await factorOf(ctx, kpi, s.periodEnd);
  const docs = hide ? [] : await ctx.store.query(COL.documents, { submissionId: id });
  const versions = hide ? [] : (await ctx.store.query(COL.versions, { submissionId: id })).sort((a, b) => b.version - a.version);
  const history = (await ctx.store.query(COL.approvals, { submissionId: id })).sort((a, b) => a.id.localeCompare(b.id));
  // Current evidence plus anything attached to an earlier submitted version.
  const referenced = new Set([...s.documentIds, ...versions.flatMap((v) => v.documentIds)]);
  // For the Maker's month list: the other periods of this KPI and plant that are still open to them.
  const periods = s.makerId === ctx.user.id || (c.isSuper(ctx.user) && s.makerId)
    ? (await ctx.store.query(COL.submissions, { kpiId: s.kpiId, plantId: s.plantId, makerId: s.makerId }))
      .filter((x) => x.id === id || OPEN.includes(x.status)).sort((a, b) => a.periodStart.localeCompare(b.periodStart))
      .map((x) => ({ id: x.id, label: x.periodLabel, status: STATUS_LABEL[x.status] }))
    : [];
  return { row, kpi, periods, averageFactor: takesSupplierFactor(factor) ? factor.ghg : null, documents: docs.filter((d) => referenced.has(d.id)).map(({ path, ...d }) => ({ ...d, current: s.documentIds.includes(d.id) })), versions,
    history: hide ? history.map((h) => ({ ...h, remarks: '' })) : history };
}

async function auditTrail(ctx, f = {}) {
  c.requireRole(ctx, ROLES.SUPER);
  const where = {};
  if (f.action) where.action = f.action;
  if (f.userId) where.userId = f.userId;
  if (f.recordId) where.recordId = f.recordId;
  const newest = await ctx.store.query(COL.audit, where, { orderBy: 'id', limit: 500 });
  if (c.has(ctx.user, ROLES.DEV)) return { total: newest.length, rows: newest };
  const rows = newest.filter((r) => r.action !== 'DEVELOPER_SETTING').map(c.hideDeveloper);
  return { total: rows.length, rows };
}

async function notificationLog(ctx) {
  c.requireRole(ctx, ROLES.SUPER);
  return (await ctx.store.query(COL.notifications, {}, { orderBy: 'createdAt', limit: 300 })).map(({ content, ...n }) => n);
}

module.exports = { factorOf, rows, page, work, dashboard, detail, auditTrail, notificationLog, consolidate, achievement, scores, kpiTable, counts };
