import { PRIORITIES, STAGES, STAGE_KEYS } from '../../shared/constants.js';
import { addMonths, diffDays } from '../../shared/dates.js';
import { defaultStages, formatFrmNo, isEmail } from '../../shared/frm.js';
import { buildStageSummary, closureMetrics, commitmentStatus, overallRyg, stageStatus } from '../../shared/ryg.js';
import { audit, denied, diff, fail, getDoc, getProfile, invalid, loadSettings, need, notify, nowIso, queryAll, requirePerm, str, strip, todayOf, ymd } from '../core.js';
import { can, plantAllowed } from '../../shared/rbac.js';

const aid = (cid, key) => `${cid}_${key}`;

async function resolveUser(ctx, uid, plantId) {
  if (!uid) return null;
  const s = await ctx.db.collection('users').doc(uid).get();
  if (!s.exists || s.data().active === false) invalid('Selected responsible user is not an active user');
  const u = s.data();
  if (!['superAdmin', 'corporateQms'].includes(u.role) && !(u.plantIds || []).includes(plantId)) invalid('Selected user does not belong to this plant');
  return { id: uid, name: u.name, email: u.email };
}

export async function loadStages(ctx, concernId) {
  const list = await queryAll(ctx, 'corrective_actions', [['concernId', '==', concernId]], { limit: 50 });
  return Object.fromEntries(list.map((a) => [a.stageKey, a]));
}

// Recompute RYG for the concern and its stages, write back only what changed.
export async function refreshConcern(ctx, concernId, cache = {}) {
  const today = todayOf(ctx);
  const c = cache.concern || (await getDoc(ctx, 'frm_concerns', concernId, 'Concern'));
  const stages = cache.stages || (await loadStages(ctx, concernId));
  const cfg = cache.cfg || (await loadSettings(ctx, c.plantId));
  const stageList = STAGE_KEYS.map((k) => stages[k]).filter(Boolean);
  for (const a of stageList) {
    const st = c.status === 'closed' && !a.actualDate && !a.na ? 'NA' : stageStatus(a, today, cfg);
    const done = !!a.actualDate || !!a.na;
    if (a.status !== st || a.done !== done || a.concernStatus !== c.status) {
      await ctx.db.collection('corrective_actions').doc(a.id).update({ status: st, done, concernStatus: c.status });
      Object.assign(a, { status: st, done, concernStatus: c.status });
    }
  }
  const upd = {
    ryg: overallRyg(c, stageList, today, cfg), st: buildStageSummary(stages, today, cfg), ageDays: diffDays(c.dateOpened, c.status === 'closed' && c.actualCloseDate ? c.actualCloseDate : today),
    commitment: commitmentStatus(c), ...closureMetrics(c), updatedAt: nowIso(ctx),
    overdueStages: stageList.filter((a) => !a.na && !a.actualDate && a.targetDate && a.targetDate < today).length,
  };
  const changed = Object.keys(upd).some((k) => k !== 'updatedAt' && JSON.stringify(upd[k]) !== JSON.stringify(c[k]));
  if (changed) await ctx.db.collection('frm_concerns').doc(concernId).update(upd);
  return { ...c, ...upd };
}

async function syncDenorm(ctx, c, stageList) {
  for (const a of stageList) await ctx.db.collection('corrective_actions').doc(a.id).update({ frmNo: c.frmNo, issueDescription: c.issueDescription, priority: c.priority, deptId: c.deptId });
}

const CONCERN_FIELDS = ['whoCalled', 'whoAnswered', 'source', 'customerConcernNo', 'customerId', 'customerName', 'productId', 'productName', 'issueDescription', 'deptId', 'ownerUserId', 'ownerName', 'ownerEmail', 'priority', 'nextReportDate', 'forecastCloseDate', 'customerCloseDate', 'dateOpened'];

function cleanBasic(d, today) {
  const o = {};
  if (d.dateOpened !== undefined) { ymd(d.dateOpened, 'dateOpened'); if (d.dateOpened > today) invalid('Date opened cannot be in the future'); o.dateOpened = d.dateOpened; }
  for (const k of ['whoCalled', 'whoAnswered', 'customerConcernNo', 'customerId', 'customerName', 'productId', 'productName', 'ownerName']) if (d[k] !== undefined) o[k] = str(d[k], 200);
  if (d.issueDescription !== undefined) { o.issueDescription = str(d.issueDescription, 2000); if (o.issueDescription.length < 3) invalid('Issue description is required'); }
  if (d.source !== undefined) { if (!['CC', 'INT'].includes(d.source)) invalid("source must be 'CC' or 'INT'"); o.source = d.source; }
  if (d.priority !== undefined) { if (!PRIORITIES.includes(d.priority)) invalid('Invalid priority'); o.priority = d.priority; }
  if (d.ownerEmail !== undefined) { if (d.ownerEmail && !isEmail(d.ownerEmail)) invalid('Owner e-mail is invalid'); o.ownerEmail = str(d.ownerEmail, 200).toLowerCase(); }
  for (const k of ['nextReportDate', 'forecastCloseDate', 'customerCloseDate']) if (d[k] !== undefined) o[k] = d[k] ? ymd(d[k], k) : null;
  if (d.deptId !== undefined) o.deptId = str(d.deptId, 100);
  if (d.ownerUserId !== undefined) o.ownerUserId = d.ownerUserId || null;
  return o;
}

export async function createConcern(ctx, d) {
  need(d, ['plantId', 'dateOpened', 'issueDescription', 'deptId']);
  const p = await requirePerm(ctx, 'concern.create', d.plantId);
  const today = todayOf(ctx);
  const plant = await getDoc(ctx, 'plants', d.plantId, 'Plant'); if (plant.active === false) invalid('Plant is inactive');
  const dept = await getDoc(ctx, 'departments', d.deptId, 'Department'); if (dept.plantId !== d.plantId || dept.active === false) invalid('Department does not belong to this plant');
  const basic = cleanBasic({ source: 'INT', priority: 'Normal', ...d }, today);
  const owner = await resolveUser(ctx, d.ownerUserId, d.plantId);
  if (owner) { basic.ownerName = basic.ownerName || owner.name; basic.ownerEmail = basic.ownerEmail || owner.email; }
  if (!basic.ownerName) invalid('Action owner is required');
  const cfg = await loadSettings(ctx, d.plantId);
  const stages = defaultStages(basic.dateOpened, cfg);
  const overrides = d.stageOwners || {};
  const year = basic.dateOpened.slice(0, 4);
  const cref = ctx.db.collection('counters').doc(`${d.plantId}_${year}`);
  const ref = ctx.db.collection('frm_concerns').doc();
  let frmNo;
  const base = { ...basic, plantId: d.plantId, deleted: false, status: 'open', ownerUserId: basic.ownerUserId || null, createdBy: p.uid, createdAt: nowIso(ctx), updatedAt: nowIso(ctx), actualCloseDate: null, customerCloseDate: basic.customerCloseDate || null, forecastCloseDate: basic.forecastCloseDate || null };
  await ctx.db.runTransaction(async (t) => {
    const s = await t.get(cref); const seq = (s.exists ? s.data().seq : 0) + 1;
    frmNo = formatFrmNo(plant.code, year, seq);
    t.set(cref, { plantId: d.plantId, year, seq });
    t.set(ref, strip({ ...base, frmNo, year: Number(year), ryg: 'Y', eff: [null, null, null] }));
    for (const sd of STAGES) {
      const st = stages[sd.key]; const ov = overrides[sd.key] || {};
      t.set(ctx.db.collection('corrective_actions').doc(aid(ref.id, sd.key)), strip({
        ...st, concernId: ref.id, plantId: d.plantId, stageKey: sd.key, frmNo, issueDescription: base.issueDescription, priority: base.priority, deptId: base.deptId,
        responsibleId: ov.responsibleId || base.ownerUserId || null, responsibleName: ov.responsibleName || base.ownerName, responsibleEmail: (ov.responsibleEmail || base.ownerEmail || '').toLowerCase(),
        done: false, status: 'R', concernStatus: 'open', createdAt: nowIso(ctx),
      }));
    }
  });
  const c = await refreshConcern(ctx, ref.id);
  await audit(ctx, { plantId: d.plantId, entity: 'concern', entityId: ref.id, frmNo, action: 'create', changes: { issueDescription: { from: null, to: base.issueDescription } } });
  if (base.ownerUserId) await notify(ctx, { userId: base.ownerUserId, plantId: d.plantId, title: `New concern assigned: ${frmNo}`, body: base.issueDescription, link: `/concerns/${ref.id}`, type: 'assignment' });
  return { id: ref.id, frmNo, ryg: c.ryg };
}

export async function updateConcern(ctx, d) {
  need(d, ['concernId']);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  const p = await requirePerm(ctx, 'concern.edit', c.plantId);
  if (c.deleted) fail('failed-precondition', 'Concern is deleted');
  if (c.status === 'closed') fail('failed-precondition', 'Closed concern is locked. Re-open it first.');
  const patch = cleanBasic(d.patch || {}, todayOf(ctx));
  if (patch.deptId && patch.deptId !== c.deptId) { const dept = await getDoc(ctx, 'departments', patch.deptId, 'Department'); if (dept.plantId !== c.plantId) invalid('Department does not belong to this plant'); }
  if (patch.ownerUserId) { const o = await resolveUser(ctx, patch.ownerUserId, c.plantId); patch.ownerName = patch.ownerName || o.name; patch.ownerEmail = patch.ownerEmail || o.email; }
  const changes = diff(c, patch, Object.keys(patch));
  if (!Object.keys(changes).length) return { id: c.id, changed: 0 };
  if (!d.reason && (changes.dateOpened || changes.priority)) invalid('A reason is required to change the opening date or priority');
  await ctx.db.collection('frm_concerns').doc(c.id).update({ ...patch, updatedAt: nowIso(ctx) });
  const merged = { ...c, ...patch };
  await syncDenorm(ctx, merged, Object.values(await loadStages(ctx, c.id)));
  await refreshConcern(ctx, c.id);
  await audit(ctx, { plantId: c.plantId, entity: 'concern', entityId: c.id, frmNo: c.frmNo, action: 'update', changes, reason: d.reason });
  return { id: c.id, changed: Object.keys(changes).length };
}

export async function updateStage(ctx, d) {
  need(d, ['concernId', 'stageKey']);
  if (!STAGE_KEYS.includes(d.stageKey)) invalid('Unknown stage');
  const p = await getProfile(ctx);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  if (!plantAllowed(p, c.plantId)) denied('You do not have access to this plant');
  if (c.deleted) fail('failed-precondition', 'Concern is deleted');
  if (c.status === 'closed') fail('failed-precondition', 'Closed concern is locked. Re-open it first.');
  const ref = ctx.db.collection('corrective_actions').doc(aid(c.id, d.stageKey));
  const a = await getDoc(ctx, 'corrective_actions', aid(c.id, d.stageKey), 'Stage');
  const manage = can(p, 'stage.manage', c.plantId);
  if (!manage) {
    if (!can(p, 'stage.update', c.plantId)) denied();
    const mine = a.responsibleId === p.uid || c.ownerUserId === p.uid || (p.deptId && p.deptId === c.deptId && p.role === 'deptHead');
    if (!mine) denied('Only the responsible person or their department head can update this action');
  }
  const x = d.patch || {}; const today = todayOf(ctx); const upd = {};
  const managed = ['targetDate', 'na', 'verification', 'responsibleId', 'responsibleName', 'responsibleEmail'];
  if (!manage && managed.some((k) => x[k] !== undefined)) denied('Target date, responsible person, N/A and verification can only be changed by QMS / Plant Head');
  if (x.remarks !== undefined) upd.remarks = str(x.remarks, 2000);
  if (x.initiated !== undefined) upd.initiated = !!x.initiated;
  if (x.actualDate !== undefined) {
    if (x.actualDate === null || x.actualDate === '') { if (!manage) denied('Only QMS / Plant Head can clear a completion date'); upd.actualDate = null; }
    else { ymd(x.actualDate, 'actualDate'); if (x.actualDate > today) invalid('Completion date cannot be in the future'); if (x.actualDate < c.dateOpened) invalid('Completion date cannot be before the concern was opened'); upd.actualDate = x.actualDate; upd.initiated = true; }
  }
  if (x.na !== undefined) upd.na = !!x.na;
  if (x.targetDate !== undefined) {
    ymd(x.targetDate, 'targetDate'); if (x.targetDate < c.dateOpened) invalid('Target cannot be before the opening date');
    if (x.targetDate > a.targetDate && !(str(d.reason).length >= 5)) invalid('A justification (reason) is required to extend a target date');
    upd.targetDate = x.targetDate;
    if (x.targetDate !== a.targetDate) upd.targetHistory = [...(a.targetHistory || []), { from: a.targetDate, to: x.targetDate, reason: str(d.reason), by: p.uid, at: nowIso(ctx) }];
  }
  if (x.responsibleId !== undefined) { if (x.responsibleId) { const u = await resolveUser(ctx, x.responsibleId, c.plantId); upd.responsibleId = u.id; upd.responsibleName = u.name; upd.responsibleEmail = u.email; } else upd.responsibleId = null; }
  if (x.responsibleName !== undefined && x.responsibleId === undefined) upd.responsibleName = str(x.responsibleName, 200);
  if (x.responsibleEmail !== undefined && x.responsibleId === undefined) { if (x.responsibleEmail && !isEmail(x.responsibleEmail)) invalid('E-mail is invalid'); upd.responsibleEmail = str(x.responsibleEmail, 200).toLowerCase(); }
  if (x.verification !== undefined) {
    if (!['pending', 'verified', 'rejected'].includes(x.verification.status)) invalid('Invalid verification status');
    if (x.verification.status === 'verified' && !(upd.actualDate ?? a.actualDate) && !(upd.na ?? a.na)) invalid('Only a completed stage can be verified');
    upd.verification = { status: x.verification.status, note: str(x.verification.note, 500), by: p.uid, byName: p.name, at: nowIso(ctx) };
  }
  const changes = diff(a, upd, Object.keys(upd).filter((k) => k !== 'targetHistory'));
  if (!Object.keys(changes).length) return { changed: 0 };
  await ref.update({ ...upd, updatedAt: nowIso(ctx), updatedBy: p.uid });
  const fresh = await refreshConcern(ctx, c.id);
  await audit(ctx, { plantId: c.plantId, entity: 'stage', entityId: `${c.id}/${d.stageKey}`, frmNo: c.frmNo, action: 'update', changes, reason: d.reason });
  return { changed: Object.keys(changes).length, ryg: fresh.ryg };
}

export async function addEvidence(ctx, d) {
  need(d, ['concernId', 'stageKey', 'path', 'name']);
  const p = await getProfile(ctx);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  if (!plantAllowed(p, c.plantId)) denied();
  const prefix = `plants/${c.plantId}/concerns/${c.id}/`;
  if (!String(d.path).startsWith(prefix) || String(d.path).includes('..')) invalid('Invalid storage path');
  const a = await getDoc(ctx, 'corrective_actions', aid(c.id, d.stageKey), 'Stage');
  const manage = can(p, 'stage.manage', c.plantId);
  if (!manage && !(a.responsibleId === p.uid || c.ownerUserId === p.uid || (p.deptId && p.deptId === c.deptId))) denied();
  const ev = [...(a.evidence || []), { path: d.path, name: str(d.name, 200), contentType: str(d.contentType, 100), size: Number(d.size) || 0, by: p.uid, byName: p.name, at: nowIso(ctx) }];
  await ctx.db.collection('corrective_actions').doc(a.id).update({ evidence: ev, initiated: true });
  await refreshConcern(ctx, c.id);
  await audit(ctx, { plantId: c.plantId, entity: 'stage', entityId: `${c.id}/${d.stageKey}`, frmNo: c.frmNo, action: 'evidence-add', changes: { evidence: { from: null, to: d.name } } });
  return { count: ev.length };
}

export async function closeConcern(ctx, d) {
  need(d, ['concernId', 'actualCloseDate']);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  const p = await requirePerm(ctx, 'concern.close', c.plantId);
  if (c.status === 'closed') fail('failed-precondition', 'Already closed');
  ymd(d.actualCloseDate, 'actualCloseDate');
  const today = todayOf(ctx);
  if (d.actualCloseDate > today) invalid('Closure date cannot be in the future');
  if (d.actualCloseDate < c.dateOpened) invalid('Closure date cannot be before opening date');
  const stages = await loadStages(ctx, c.id);
  const pending = STAGE_KEYS.filter((k) => stages[k] && !stages[k].na && !stages[k].actualDate);
  if (pending.length) {
    if (!d.force) invalid(`Cannot close: ${pending.length} stage(s) not completed (${pending.map((k) => k).join(', ')})`);
    if (!can(p, 'ryg.override', c.plantId) || str(d.reason).length < 5) denied('Forced closure needs Plant Head / Corporate approval role and a reason');
  }
  const unverified = STAGE_KEYS.filter((k) => stages[k] && !stages[k].na && stages[k].actualDate && stages[k].verification?.status === 'rejected');
  if (unverified.length) invalid('Some stages are rejected in verification');
  const upd = { status: 'closed', actualCloseDate: d.actualCloseDate, customerCloseDate: d.customerCloseDate ? ymd(d.customerCloseDate, 'customerCloseDate') : c.customerCloseDate || null, closure: { verified: true, verifiedBy: p.uid, verifiedByName: p.name, verifiedAt: nowIso(ctx), remarks: str(d.remarks, 1000), forced: !!pending.length }, updatedAt: nowIso(ctx) };
  const checks = [1, 2, 3].map((m) => ({ concernId: c.id, plantId: c.plantId, frmNo: c.frmNo, month: m, dueDate: addMonths(d.actualCloseDate, m), result: null, checkedDate: null, remarks: '', status: 'pending' }));
  upd.eff = checks.map((k) => ({ month: k.month, dueDate: k.dueDate, result: null, checkedDate: null }));
  await ctx.db.collection('frm_concerns').doc(c.id).update(upd);
  for (const k of checks) await ctx.db.collection('effectiveness_checks').doc(`${c.id}_m${k.month}`).set({ ...k, createdAt: nowIso(ctx) });
  const fresh = await refreshConcern(ctx, c.id);
  await audit(ctx, { plantId: c.plantId, entity: 'concern', entityId: c.id, frmNo: c.frmNo, action: 'close', changes: { status: { from: 'open', to: 'closed' }, actualCloseDate: { from: null, to: d.actualCloseDate } }, reason: d.reason || d.remarks });
  return { ryg: fresh.ryg, avgDaysToClose: fresh.avgDaysToClose };
}

export async function reopenConcern(ctx, d) {
  need(d, ['concernId', 'reason']);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  await requirePerm(ctx, 'concern.reopen', c.plantId);
  if (c.status !== 'closed') fail('failed-precondition', 'Concern is not closed');
  if (str(d.reason).length < 5) invalid('Please give a reason (min 5 characters)');
  await ctx.db.collection('frm_concerns').doc(c.id).update({ status: 'open', actualCloseDate: null, closure: null, eff: [null, null, null], updatedAt: nowIso(ctx) });
  for (const m of [1, 2, 3]) { const r = ctx.db.collection('effectiveness_checks').doc(`${c.id}_m${m}`); const s = await r.get(); if (s.exists) await r.update({ status: 'cancelled' }); }
  await refreshConcern(ctx, c.id);
  await audit(ctx, { plantId: c.plantId, entity: 'concern', entityId: c.id, frmNo: c.frmNo, action: 'reopen', changes: { status: { from: 'closed', to: 'open' } }, reason: d.reason });
  return { ok: true };
}

export async function overrideRyg(ctx, d) {
  need(d, ['concernId']);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  const p = await requirePerm(ctx, 'ryg.override', c.plantId);
  if (d.value && !['R', 'Y', 'G'].includes(d.value)) invalid('Invalid RYG value');
  if (d.value && str(d.reason).length < 10) invalid('A justification of at least 10 characters is required to override RYG');
  const rygOverride = d.value ? { value: d.value, reason: str(d.reason, 500), approvedBy: p.uid, approvedByName: p.name, approvedAt: nowIso(ctx) } : null;
  await ctx.db.collection('frm_concerns').doc(c.id).update({ rygOverride });
  const fresh = await refreshConcern(ctx, c.id);
  await audit(ctx, { plantId: c.plantId, entity: 'concern', entityId: c.id, frmNo: c.frmNo, action: d.value ? 'ryg-override' : 'ryg-override-clear', changes: { rygOverride: { from: c.rygOverride?.value || null, to: d.value || null } }, reason: d.reason });
  return { ryg: fresh.ryg };
}

export async function saveEffectiveness(ctx, d) {
  need(d, ['concernId', 'month', 'result', 'checkedDate']);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  const p = await getProfile(ctx);
  if (!can(p, 'effectiveness.save', c.plantId)) denied();
  if (c.status !== 'closed') fail('failed-precondition', 'Effectiveness checks start after closure');
  if (![1, 2, 3].includes(Number(d.month))) invalid('Month must be 1, 2 or 3');
  if (!['OK', 'NOK'].includes(d.result)) invalid("Result must be 'OK' or 'NOK'");
  ymd(d.checkedDate, 'checkedDate'); if (d.checkedDate > todayOf(ctx)) invalid('Check date cannot be in the future');
  if (d.checkedDate < c.actualCloseDate) invalid('Check date cannot be before the closure date');
  const m = Number(d.month); const ref = ctx.db.collection('effectiveness_checks').doc(`${c.id}_m${m}`);
  const s = await ref.get(); if (!s.exists) fail('not-found', 'Effectiveness check not found');
  await ref.update({ result: d.result, checkedDate: d.checkedDate, remarks: str(d.remarks, 1000), status: 'done', byUid: p.uid, byName: p.name });
  const eff = [...(c.eff || [null, null, null])]; eff[m - 1] = { month: m, dueDate: s.data().dueDate, result: d.result, checkedDate: d.checkedDate };
  await ctx.db.collection('frm_concerns').doc(c.id).update({ eff, updatedAt: nowIso(ctx) });
  await audit(ctx, { plantId: c.plantId, entity: 'effectiveness', entityId: `${c.id}/m${m}`, frmNo: c.frmNo, action: 'check', changes: { result: { from: s.data().result, to: d.result } }, reason: d.remarks });
  if (d.result === 'NOK') {
    const qms = await queryAll(ctx, 'users', [['role', '==', 'plantQms'], ['active', '==', true]]);
    for (const u of qms.filter((x) => (x.plantIds || []).includes(c.plantId))) await notify(ctx, { userId: u.id, plantId: c.plantId, title: `Effectiveness check NOK: ${c.frmNo}`, body: `Month-${m} check failed – consider re-opening`, link: `/concerns/${c.id}`, type: 'effectiveness' });
  }
  return { ok: true };
}

export async function deleteConcern(ctx, d) {
  need(d, ['concernId', 'reason']);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  await requirePerm(ctx, 'concern.delete', c.plantId);
  if (str(d.reason).length < 5) invalid('Please give a reason (min 5 characters)');
  await ctx.db.collection('frm_concerns').doc(c.id).update({ deleted: true, deletedAt: nowIso(ctx), updatedAt: nowIso(ctx) });
  for (const a of Object.values(await loadStages(ctx, c.id))) await ctx.db.collection('corrective_actions').doc(a.id).update({ concernStatus: 'deleted' });
  await audit(ctx, { plantId: c.plantId, entity: 'concern', entityId: c.id, frmNo: c.frmNo, action: 'soft-delete', reason: d.reason });
  return { ok: true };
}
export async function restoreConcern(ctx, d) {
  need(d, ['concernId']);
  const c = await getDoc(ctx, 'frm_concerns', d.concernId, 'Concern');
  await requirePerm(ctx, 'concern.delete', c.plantId);
  await ctx.db.collection('frm_concerns').doc(c.id).update({ deleted: false, updatedAt: nowIso(ctx) });
  await refreshConcern(ctx, c.id);
  await audit(ctx, { plantId: c.plantId, entity: 'concern', entityId: c.id, frmNo: c.frmNo, action: 'restore' });
  return { ok: true };
}
export { CONCERN_FIELDS };
