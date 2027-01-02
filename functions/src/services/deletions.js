'use strict';
// Super Admin deletion of entries, KPIs and users. The audit trail is never deleted.
const { COL, ROLES, STATUS } = require('../core/constants');
const u = require('../core/util');
const c = require('./common');

const { deleteAssignment } = require('./assignments');
const { deleteFactor } = require('./factors');
function checkRequest(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const ids = [...new Set([].concat(d.ids || []).filter((x) => typeof x === 'string' && x && !x.includes('/')))];
  if (!ids.length) throw u.bad('Select at least one record.');
  if (ids.length > 200) throw u.bad('Delete at most 200 records at a time.');
  if (d.confirm !== 'DELETE') throw u.bad('Type DELETE to confirm.');
  return ids;
}

// Removes each entry with its assignment, versions, approval history and documents.
async function deleteEntries(ctx, d) {
  let deleted = 0;
  for (const id of checkRequest(ctx, d)) {
    const s = await ctx.store.get(COL.submissions, id);
    if (!s) continue;
    // The figures are written to the audit trail before anything is removed.
    await c.audit(ctx, 'DATA_DELETE', { plantId: s.plantId, recordId: id,
      previous: { kpiId: s.kpiId, period: s.periodLabel, status: s.status, value: s.value, inputs: s.inputs, target: s.target } });
    for (const doc of await ctx.store.query(COL.documents, { submissionId: id })) {
      try { await ctx.files.delete(doc.path); } catch { /* file already gone or storage unavailable */ }
      await ctx.store.delete(COL.documents, doc.id);
    }
    for (const key of ['versions', 'approvals']) {
      for (const x of await ctx.store.query(COL[key], { submissionId: id })) await ctx.store.delete(COL[key], x.id);
    }
    await ctx.store.delete(COL.assignments, id);
    await ctx.store.delete(COL.submissions, id);
    deleted++;
  }
  return { deleted };
}

async function deleteUsers(ctx, d) {
  const ids = checkRequest(ctx, d);
  const failures = [];
  let deleted = 0;
  for (const id of ids) {
    const all = await ctx.store.query(COL.users);
    const user = all.find((x) => x.id === id);
    if (!user) continue;
    const subs = await ctx.store.query(COL.submissions);
    const open = subs.filter((s) => (s.makerId === id || s.checkerId === id) && s.status !== STATUS.APPROVED);
    const why = id === ctx.user.id ? 'You cannot delete your own account.'
      : user.roles.includes(ROLES.DEV) ? 'This account is protected and cannot be deleted.'
      : user.roles.includes(ROLES.SUPER) && !all.some((x) => x.id !== id && x.active && x.roles.includes(ROLES.SUPER)) ? 'At least one active Super Admin is required.'
        : open.length ? `Still Maker or Checker on ${open.length} open entries. Reassign or delete those first.` : '';
    if (why) { failures.push({ id, name: user.name, message: why }); continue; }
    // Keep the person's name on approved history.
    for (const s of subs) {
      const names = {};
      if (s.makerId === id) names.makerName = user.name;
      if (s.checkerId === id) names.checkerName = user.name;
      if (s.approvedBy === id) names.approverName = user.name;
      if (Object.keys(names).length) await ctx.store.set(COL.submissions, s.id, { ...s, ...names });
    }
    try { await ctx.auth.deleteUser(id); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; }
    await ctx.store.delete(COL.users, id);
    await c.audit(ctx, 'USER_DELETE', { recordId: id, previous: user });
    deleted++;
  }
  return { deleted, failures };
}

// A KPI goes only while it holds no data, so that no figure is ever left without its KPI.
// Its empty assignments and conversion factors go with it.
async function deleteKpis(ctx, d) {
  const ids = checkRequest(ctx, d);
  const failures = [];
  let deleted = 0;
  for (const id of ids) {
    const kpi = await ctx.store.get(COL.kpis, id);
    if (!kpi) continue;
    const subs = await ctx.store.query(COL.submissions, { kpiId: id });
    const used = subs.filter((s) => s.status !== STATUS.NOT_STARTED || s.documentIds?.length);
    if (used.length) {
      failures.push({ id, name: kpi.code, message: `has ${used.length} entries with data. Delete them first under All Submissions.` });
      continue;
    }
    for (const s of subs) await ctx.store.delete(COL.submissions, s.id);
    for (const key of ['assignments', 'schedules', 'factors']) {
      for (const x of await ctx.store.query(COL[key], { kpiId: id })) await ctx.store.delete(COL[key], x.id);
    }
    await ctx.store.delete(COL.kpis, id);
    await c.audit(ctx, 'KPI_DELETE', { recordId: id, previous: kpi });
    deleted++;
  }
  return { deleted, failures };
}

// Several assignments at once. As singly, only those with no data entered go; the rest are reported.
async function deleteAssignments(ctx, d) {
  const failures = [];
  let deleted = 0;
  for (const id of checkRequest(ctx, d)) {
    const s = await ctx.store.get(COL.submissions, id);
    if (!s) continue;
    if (s.status !== STATUS.NOT_STARTED) { failures.push({ id, name: s.periodLabel, message: 'Data has been entered.' }); continue; }
    await deleteAssignment(ctx, { id });
    deleted++;
  }
  return { deleted, failures };
}

async function deleteFactors(ctx, d) {
  let deleted = 0;
  for (const id of checkRequest(ctx, d)) {
    if (!(await ctx.store.get(COL.factors, id))) continue;
    await deleteFactor(ctx, { id });
    deleted++;
  }
  return { deleted, failures: [] };
}

module.exports = { deleteEntries, deleteKpis, deleteUsers, deleteAssignments, deleteFactors };
