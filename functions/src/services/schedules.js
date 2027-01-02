'use strict';
// Recurring assignments: the Super Admin picks a frequency once, and each new month, quarter,
// half-year or year is opened as it starts, until the schedule is stopped.
const { COL, ROLES } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const c = require('./common');
const { createAssignments, lookups, checkPeople } = require('./assignments');

const FREQUENCIES = ['monthly', 'quarterly', 'halfyearly', 'annual'];
const pad = (n) => String(n).padStart(2, '0');
const SYSTEM = { id: 'system', name: 'Automatic', email: '', roles: [ROLES.SUPER] };

// The period of this frequency that contains the month.
function keyFor(frequency, month, fyStart) {
  if (frequency === 'monthly') return month;
  const year = periods.fiscalYearOf(month, fyStart);
  if (frequency === 'annual') return `FY${year}`;
  const index = periods.monthDiff(`${year}-${pad(fyStart)}`, month);
  return frequency === 'quarterly' ? `FY${year}-Q${Math.floor(index / 3) + 1}` : `FY${year}-H${Math.floor(index / 6) + 1}`;
}

function problemWith(L, s) {
  const plant = L.plants.get(s.plantId), kpi = L.kpis.get(s.kpiId), maker = L.users.get(s.makerId), checker = L.users.get(s.checkerId);
  if (!plant?.active) return 'The plant is inactive.';
  if (!kpi?.active) return 'The KPI is inactive.';
  if (L.calculated.has(kpi.id)) return `${kpi.code} is now calculated automatically from your conversion factors. Delete this recurring assignment.`;
  if (kpi.plantIds.length && !kpi.plantIds.includes(plant.id)) return `${kpi.code} is not applicable to ${plant.name}.`;
  if (!!maker?.isDemo !== !!plant.isDemo || !!checker?.isDemo !== !!plant.isDemo || (kpi.isDemo && !plant.isDemo)) return 'Demo and genuine records cannot be mixed.';
  try { checkPeople(L, plant, maker, checker); } catch (e) { return e.message; }
  return '';
}

// Opens every period that has started and is not yet assigned. A schedule with a problem waits, and catches up once fixed.
async function generate(ctx, schedules) {
  if (!schedules.length) return 0;
  const L = await lookups(ctx);
  const existing = new Map();
  for (const a of await ctx.store.query(COL.assignments)) {
    const key = `${a.plantId}_${a.kpiId}`;
    existing.set(key, [...(existing.get(key) || []), a]);
  }
  const today = u.todayIST(ctx.now()).slice(0, 7);
  const items = [], done = [];
  for (const s of schedules) {
    const problem = problemWith(L, s);
    let p = periods.parsePeriod(s.nextKey, L.company.fiscalYearStart);
    while (!problem && p.start <= today) {
      // A period already assigned (by hand, or under an earlier frequency) is left as it is.
      if (!(existing.get(s.id) || []).some((a) => periods.overlaps({ start: a.periodStart, end: a.periodEnd }, p))) {
        items.push({ plantId: s.plantId, kpiId: s.kpiId, makerId: s.makerId, checkerId: s.checkerId, target: s.target,
          periodKey: p.key, dueDate: `${periods.addMonths(p.end, 1)}-${pad(s.dueDay)}` });
      }
      p = periods.parsePeriod(periods.nextPeriodKey(p), L.company.fiscalYearStart);
    }
    done.push({ ...s, nextKey: p.key, nextLabel: p.label, problem });
  }
  for (let i = 0; i < items.length; i += 500) await createAssignments({ ...ctx, user: ctx.user || SYSTEM }, { items: items.slice(i, i + 500) });
  for (const s of done) await ctx.store.set(COL.schedules, s.id, s);
  return items.length;
}

async function createSchedules(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const frequency = u.oneOf(d.frequency, FREQUENCIES, 'Frequency');
  const startMonth = u.str(d.startMonth, 'Start month');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth)) throw u.bad('Start month must be YYYY-MM.');
  const today = u.todayIST(ctx.now()).slice(0, 7);
  if (periods.monthDiff(startMonth, today) > 24) throw u.bad('Start no more than 24 months back. Older figures go in through Past data upload.');
  const dueDay = u.num(d.dueDay, 'Due day');
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) throw u.bad('Due day must be from 1 to 28.');
  if (!Array.isArray(d.items) || !d.items.length) throw u.bad('Tick at least one KPI.');
  const L = await lookups(ctx);
  const nextKey = keyFor(frequency, startMonth, L.company.fiscalYearStart);
  const schedules = d.items.map((x) => {
    const kpi = L.kpis.get(x.kpiId);
    const target = x.target === '' || x.target === undefined || x.target === null ? kpi?.target ?? null : u.num(x.target, 'Target');
    const s = { id: `${x.plantId}_${x.kpiId}`, plantId: x.plantId, kpiId: x.kpiId, makerId: x.makerId, checkerId: x.checkerId, target,
      frequency, dueDay, nextKey, nextLabel: periods.parsePeriod(nextKey, L.company.fiscalYearStart).label, isDemo: !!L.plants.get(x.plantId)?.isDemo, createdAt: ctx.now().toISOString() };
    const problem = problemWith(L, s);
    if (problem) throw u.bad(problem);
    return s;
  });
  for (const s of schedules) {
    await ctx.store.set(COL.schedules, s.id, s);
    await c.audit(ctx, 'KPI_ASSIGN', { plantId: s.plantId, recordId: s.id, next: s });
  }
  return { schedules: schedules.length, count: await generate(ctx, schedules) };
}

const listSchedules = async (ctx, d = {}) => (await ctx.store.query(COL.schedules, { isDemo: !!d.demo }))
  .filter((s) => !d.plantId || s.plantId === d.plantId);

// Stops future periods only; entries already opened stay.
async function stopSchedule(ctx, { id }) {
  c.requireRole(ctx, ROLES.SUPER);
  const s = await ctx.store.get(COL.schedules, id);
  if (!s) throw u.notFound('Schedule not found.');
  await ctx.store.delete(COL.schedules, id);
  await c.audit(ctx, 'KPI_UNASSIGN', { plantId: s.plantId, recordId: id, previous: s });
  return { ok: true };
}

const runSchedules = async (ctx) => generate(ctx, await ctx.store.query(COL.schedules));

module.exports = { createSchedules, listSchedules, stopSchedule, runSchedules, keyFor };
