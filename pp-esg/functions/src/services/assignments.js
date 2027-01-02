'use strict';
// Assignment = one KPI x plant x period, with a Maker and a Checker.
// The submission record is created with it (same id) and carries the workflow state.
const { COL, ROLES, STATUS } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const c = require('./common');
const { notify } = require('./notify');
const { calculatedIds } = require('./factors');

async function lookups(ctx) {
  const [plants, users, kpis, customs, company, factors] = await Promise.all([ctx.store.query(COL.plants), ctx.store.query(COL.users),
    ctx.store.query(COL.kpis), ctx.store.query(COL.periods), c.companySettings(ctx), ctx.store.query(COL.factors)]);
  return { plants: c.byId(plants), users: c.byId(users), kpis: c.byId(kpis), customs, company, calculated: calculatedIds(factors, kpis) };
}

function checkPeople(L, plant, maker, checker) {
  if (!maker?.active || !maker.roles.includes(ROLES.MAKER)) throw u.bad('Maker must be an active user with the Maker role.');
  if (!checker?.active || !checker.roles.includes(ROLES.CHECKER)) throw u.bad('Checker must be an active user with the Checker role.');
  if (maker.id === checker.id) throw u.bad('Maker and Checker must be different people.');
  if (!maker.plantIds.includes(plant.id)) throw u.bad(`${maker.name} is not mapped to ${plant.name}.`);
  if (!checker.plantIds.includes(plant.id)) throw u.bad(`${checker.name} is not mapped to ${plant.name}.`);
}

// items: [{plantId,kpiId,makerId,checkerId,periodKey,dueDate,target}]
// repeat: create the same assignment for N consecutive periods (due dates move with them).
async function createAssignments(ctx, { items, repeat = 1, dryRun = false, silent = false }) {
  c.requireRole(ctx, ROLES.SUPER);
  if (!Array.isArray(items) || !items.length) throw u.bad('Nothing to assign.');
  const times = u.num(repeat, 'Repeat count');
  if (!Number.isInteger(times) || times < 1 || times > 24) throw u.bad('Repeat must be between 1 and 24.');
  if (items.length * times > 600) throw u.bad('Create at most 600 assignments at a time.');
  const L = await lookups(ctx);
  const existing = await ctx.store.query(COL.assignments);
  const planned = [], errors = [];
  items.forEach((item, index) => {
    try {
      const plant = L.plants.get(item.plantId), kpi = L.kpis.get(item.kpiId);
      const maker = L.users.get(item.makerId), checker = L.users.get(item.checkerId);
      if (!plant?.active) throw u.bad('Select an active plant.');
      if (!kpi?.active) throw u.bad('Select an active KPI.');
      if (L.calculated.has(kpi.id)) throw u.bad(`${kpi.code} is calculated automatically from your conversion factors, so it is not assigned.`);
      if (kpi.plantIds.length && !kpi.plantIds.includes(plant.id)) throw u.bad(`${kpi.code} is not applicable to ${plant.name}.`);
      checkPeople(L, plant, maker, checker);
      const demo = !!plant.isDemo;
      if (!!kpi.isDemo !== demo && kpi.isDemo) throw u.bad('Demo KPIs can only be used with demo plants.');
      if (!!maker.isDemo !== demo || !!checker.isDemo !== demo) throw u.bad('Demo and genuine records cannot be mixed.');
      const firstDue = u.date(item.dueDate, 'Due date');
      let key = u.str(item.periodKey, 'Reporting period', { max: 30 });
      const target = item.target === '' || item.target === undefined || item.target === null ? kpi.target : u.num(item.target, 'Target');
      for (let n = 0; n < times; n++) {
        const p = periods.parsePeriod(key, L.company.fiscalYearStart, L.customs);
        const id = `${plant.id}_${kpi.id}_${p.key}`;
        const clash = [...existing, ...planned].find((a) => a.plantId === plant.id && a.kpiId === kpi.id && periods.overlaps({ start: a.periodStart, end: a.periodEnd }, p));
        if (clash) throw u.bad(`${kpi.code} at ${plant.name} already covers ${clash.periodLabel}. Overlapping periods would double count.`);
        const offset = n === 0 ? 0 : periods.monthDiff(planned[planned.length - 1].periodStart, p.start);
        const prevDue = n === 0 ? firstDue : planned[planned.length - 1].dueDate;
        let dueDate = prevDue;
        if (n > 0) {
          const month = periods.addMonths(prevDue.slice(0, 7), offset);
          const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
          dueDate = `${month}-${String(Math.min(+firstDue.slice(8), last)).padStart(2, '0')}`;
        }
        planned.push({
          id, plantId: plant.id, kpiId: kpi.id, category: kpi.category, makerId: maker.id, checkerId: checker.id,
          periodKey: p.key, periodType: p.type, periodLabel: p.label, periodStart: p.start, periodEnd: p.end, fiscalYear: p.fiscalYear,
          dueDate, target: target ?? null, frequency: p.type, isDemo: demo, createdAt: ctx.now().toISOString(),
        });
        if (n < times - 1) key = periods.nextPeriodKey(p);
      }
    } catch (e) {
      if (e.code !== 'invalid-argument') throw e;
      errors.push({ row: item.row || index + 1, message: e.message });
    }
  });
  if (errors.length) throw u.bad(errors.length === 1 && items.length === 1 ? errors[0].message : 'Some assignments are not valid. Nothing was saved.', errors);
  if (dryRun) return { count: planned.length, planned };

  for (let i = 0; i < planned.length; i += 100) {
    await ctx.store.transaction(async (tx) => {
      for (const a of planned.slice(i, i + 100)) {
        tx.create(COL.assignments, a.id, a);
        tx.create(COL.submissions, a.id, { ...a, status: STATUS.NOT_STARTED, value: null, inputs: {}, remarks: '', documentIds: [], version: 0, rev: 0, updatedAt: a.createdAt });
        c.auditTx(ctx, tx, 'KPI_ASSIGN', { plantId: a.plantId, recordId: a.id, next: { makerId: a.makerId, checkerId: a.checkerId, dueDate: a.dueDate, target: a.target } });
      }
    });
  }
  if (!silent) {
    // One digest per person, so bulk assignment does not exhaust Gmail's daily limit.
    const batch = u.newId();
    for (const role of ['makerId', 'checkerId']) {
      for (const userId of new Set(planned.map((a) => a[role]))) {
        const mine = planned.filter((a) => a[role] === userId);
        await notify(ctx, {
          eventKey: `assign:${batch}:${role}`, view: role === 'makerId' ? 'entry' : 'checking', user: L.users.get(userId), demo: mine[0].isDemo, subject: `${mine.length} KPI assignment(s) for you`,
          intro: `You have been assigned as ${role === 'makerId' ? 'Maker' : 'Checker'} for the following.`,
          list: mine.slice(0, 40).map((a) => `${L.plants.get(a.plantId).name} | ${L.kpis.get(a.kpiId).code} ${L.kpis.get(a.kpiId).name} | ${a.periodLabel} | due ${a.dueDate} | ${role === 'makerId' ? 'Not started' : 'Awaiting Maker'}`),
          action: role === 'makerId' ? 'Enter and submit the data before the due date.' : 'No action until the Maker submits.',
        });
      }
    }
  }
  return { count: planned.length };
}

// Change maker / checker / due date / target while the stage concerned has not yet passed.
async function updateAssignment(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const L = await lookups(ctx);
  const result = await ctx.store.transaction(async (tx) => {
    const a = await tx.get(COL.assignments, d.id);
    const s = await tx.get(COL.submissions, d.id);
    if (!a || !s) throw u.notFound('Assignment not found.');
    if (s.status === STATUS.APPROVED) throw u.conflict('This record is finally approved and locked.');
    const next = { ...a };
    if (d.makerId) next.makerId = d.makerId;
    if (d.checkerId) next.checkerId = d.checkerId;
    if (d.dueDate) next.dueDate = u.date(d.dueDate, 'Due date');
    if (d.target !== undefined && d.target !== '') next.target = u.num(d.target, 'Target');
    const editable = [STATUS.NOT_STARTED, STATUS.DRAFT, STATUS.RETURNED_BY_CHECKER, STATUS.RETURNED_BY_ADMIN].includes(s.status);
    if (!editable && (next.makerId !== a.makerId || next.target !== a.target || next.dueDate !== a.dueDate)) {
      throw u.conflict('Maker, target and due date cannot change after submission. Only the Checker can be reassigned while it awaits checking.');
    }
    if (next.checkerId !== a.checkerId && s.status === STATUS.PENDING_ADMIN) throw u.conflict('The Checker has already approved this record.');
    checkPeople(L, L.plants.get(a.plantId), L.users.get(next.makerId), L.users.get(next.checkerId));
    if (!!L.users.get(next.makerId).isDemo !== !!a.isDemo || !!L.users.get(next.checkerId).isDemo !== !!a.isDemo) throw u.bad('Demo and genuine records cannot be mixed.');
    const patch = { makerId: next.makerId, checkerId: next.checkerId, dueDate: next.dueDate, target: next.target };
    tx.set(COL.assignments, a.id, next);
    tx.set(COL.submissions, a.id, { ...s, ...patch, rev: s.rev + 1, updatedAt: ctx.now().toISOString() });
    c.auditTx(ctx, tx, 'KPI_REASSIGN', { plantId: a.plantId, recordId: a.id, previous: { makerId: a.makerId, checkerId: a.checkerId, dueDate: a.dueDate, target: a.target }, next: patch, remarks: d.remarks });
    return { before: a, after: next, status: s.status };
  });
  const { before, after } = result;
  // A change of Maker, Checker or target also applies to the periods still to be opened.
  const schedule = await ctx.store.get(COL.schedules, `${after.plantId}_${after.kpiId}`);
  if (schedule) {
    const changed = Object.fromEntries(['makerId', 'checkerId', 'target'].filter((k) => before[k] !== after[k]).map((k) => [k, after[k]]));
    if (Object.keys(changed).length) await ctx.store.set(COL.schedules, schedule.id, { ...schedule, ...changed });
  }
  for (const [role, label] of [['makerId', 'Maker'], ['checkerId', 'Checker']]) {
    if (before[role] !== after[role]) {
      await notify(ctx, {
        eventKey: `reassign:${after.id}:${role}:${ctx.now().toISOString()}`, recordId: after.id, user: L.users.get(after[role]), demo: after.isDemo,
        subject: 'KPI reassigned to you', intro: `You are now the ${label} for this KPI.`,
        rows: [['Plant', L.plants.get(after.plantId).name], ['KPI', L.kpis.get(after.kpiId).name], ['Reporting period', after.periodLabel], ['Due date', after.dueDate]],
        action: 'Review it in your dashboard.',
      });
    }
  }
  return { ok: true };
}

// A user ID is the Employee ID (or the login email).
function findUser(all, id, label) {
  const key = u.str(id, label, { max: 200 }).toLowerCase();
  const found = all.find((x) => x.employeeId.toLowerCase() === key) || all.find((x) => x.email === key);
  if (!found) throw u.bad(`${label}: no user with ID "${String(id).trim()}".`);
  return found;
}

// Why one open record cannot move to the new user (null = it can).
function blocked(s, from, to) {
  const maker = s.makerId === from.id, checker = s.checkerId === from.id;
  if (maker && s.checkerId === to.id) return 'the new user is already its Checker';
  if (checker && s.makerId === to.id) return 'the new user is already its Maker';
  if (checker && s.submittedBy === to.id) return 'the new user submitted it and cannot check it';
  return null;
}

// Staff replacement: every open KPI of one user moves to another, at any stage before final approval.
// Approved records keep the name of the person who did the work.
async function transferUser(ctx, { fromId, toId, dryRun = false, deactivate = false }) {
  c.requireRole(ctx, ROLES.SUPER);
  const L = await lookups(ctx);
  const all = [...L.users.values()];
  const from = findUser(all, fromId, 'Old user ID'), to = findUser(all, toId, 'New user ID');
  if (from.id === to.id) throw u.bad('The old and new user IDs are the same.');
  if (!to.active) throw u.bad(`${to.name} is inactive. Activate the account first.`);
  if (to.roles.includes(ROLES.SUPER)) throw u.bad('A Super Admin cannot be a Maker or Checker.');
  if (!!from.isDemo !== !!to.isDemo) throw u.bad('Demo and genuine users cannot be mixed.');
  if (deactivate && (from.id === ctx.user.id || from.roles.includes(ROLES.SUPER))) throw u.bad('A Super Admin cannot be deactivated here.');

  const held = await Promise.all(['makerId', 'checkerId'].map((key) => ctx.store.query(COL.submissions, { [key]: from.id })));
  const open = [...new Map(held.flat().map((s) => [s.id, s])).values()].filter((s) => s.status !== STATUS.APPROVED);
  // Recurring assignments move too, so that future periods go to the new person.
  const schedules = (await ctx.store.query(COL.schedules)).filter((s) => s.makerId === from.id || s.checkerId === from.id)
    .filter((s) => (s.makerId === from.id ? s.checkerId : s.makerId) !== to.id);
  if (!open.length && !schedules.length && !deactivate) throw u.bad(`${from.name} has no open KPIs to transfer.`);
  const label = (s) => `${L.plants.get(s.plantId)?.name} | ${L.kpis.get(s.kpiId)?.code} ${L.kpis.get(s.kpiId)?.name} | ${s.periodLabel}`;
  const movable = [], skipped = [];
  for (const s of open) {
    const reason = blocked(s, from, to);
    if (reason) skipped.push(`${label(s)}: ${reason}`); else movable.push(s);
  }
  const asMaker = movable.filter((s) => s.makerId === from.id).length;
  const asChecker = movable.length - asMaker;
  const addRoles = [(asMaker || schedules.some((s) => s.makerId === from.id)) && ROLES.MAKER, (asChecker || schedules.some((s) => s.checkerId === from.id)) && ROLES.CHECKER].filter((r) => r && !to.roles.includes(r));
  const addPlants = [...new Set([...movable, ...schedules].map((s) => s.plantId))].filter((p) => !to.plantIds.includes(p));
  const summary = {
    from: { name: from.name, employeeId: from.employeeId, active: from.active }, to: { name: to.name, employeeId: to.employeeId },
    total: movable.length, recurring: schedules.length, asMaker, asChecker, addRoles, addPlants: addPlants.map((p) => L.plants.get(p)?.name), skipped,
  };
  if (dryRun) return summary;

  if (addRoles.length || addPlants.length) {
    const { id, ...record } = to;
    const next = { ...record, roles: [...record.roles, ...addRoles], plantIds: [...record.plantIds, ...addPlants] };
    await ctx.store.set(COL.users, id, next);
    if (addRoles.length) await ctx.auth.revoke(id);
    await c.audit(ctx, 'USER_UPDATE', { recordId: id, previous: { roles: to.roles, plantIds: to.plantIds }, next: { roles: next.roles, plantIds: next.plantIds }, remarks: `KPI transfer from ${from.employeeId}` });
  }
  for (const s of schedules) await ctx.store.set(COL.schedules, s.id, { ...s, ...(s.makerId === from.id ? { makerId: to.id } : { checkerId: to.id }) });
  const moved = [];
  for (const { id } of movable) {
    const done = await ctx.store.transaction(async (tx) => {
      const a = await tx.get(COL.assignments, id);
      const s = await tx.get(COL.submissions, id);
      // The record may have moved on since the list was read.
      if (!s || s.status === STATUS.APPROVED || (s.makerId !== from.id && s.checkerId !== from.id) || blocked(s, from, to)) return null;
      const patch = s.makerId === from.id ? { makerId: to.id } : { checkerId: to.id };
      if (a) tx.set(COL.assignments, id, { ...a, ...patch });
      tx.set(COL.submissions, id, { ...s, ...patch, rev: s.rev + 1, updatedAt: ctx.now().toISOString() });
      c.auditTx(ctx, tx, 'KPI_REASSIGN', { plantId: s.plantId, recordId: id, previous: { makerId: s.makerId, checkerId: s.checkerId }, next: patch, remarks: `User transfer ${from.employeeId} to ${to.employeeId}` });
      return { ...s, ...patch };
    });
    if (done) moved.push(done);
  }
  if (moved.length) {
    await notify(ctx, {
      eventKey: `transfer:${u.newId()}`, view: moved.some((s) => s.makerId === to.id) ? 'entry' : 'checking', user: to, demo: !!to.isDemo, subject: `${moved.length} KPI(s) transferred to you`,
      intro: `The open KPIs of ${from.name} are now yours.`, list: moved.slice(0, 40).map((s) => `${label(s)} | due ${s.dueDate} | ${s.makerId === to.id ? 'Maker' : 'Checker'}`),
      action: 'Review them in your dashboard.',
    });
  }
  if (deactivate && from.active) {
    const { id, ...record } = from;
    await ctx.auth.updateUser(id, { email: from.email, disabled: true });
    await ctx.auth.revoke(id);
    await ctx.store.set(COL.users, id, { ...record, active: false });
    await c.audit(ctx, 'USER_UPDATE', { recordId: id, previous: { active: true }, next: { active: false }, remarks: `Replaced by ${to.employeeId}` });
  }
  return { ...summary, moved: moved.length, deactivated: !!deactivate };
}

async function deleteAssignment(ctx, { id }) {
  c.requireRole(ctx, ROLES.SUPER);
  await ctx.store.transaction(async (tx) => {
    const s = await tx.get(COL.submissions, id);
    if (!s) throw u.notFound('Assignment not found.');
    if (s.status !== STATUS.NOT_STARTED) throw u.conflict('Only assignments with no data entered can be removed.');
    tx.delete(COL.assignments, id); tx.delete(COL.submissions, id);
    c.auditTx(ctx, tx, 'KPI_UNASSIGN', { plantId: s.plantId, recordId: id, previous: s });
  });
  return { ok: true };
}

module.exports = { createAssignments, updateAssignment, transferUser, deleteAssignment, lookups, checkPeople };
