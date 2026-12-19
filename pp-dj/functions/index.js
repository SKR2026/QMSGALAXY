/**
 * DOJO 2.0 – trusted backend (Cloud Functions v2, region asia-south1)
 *
 *  Callable : manageUser, transferEmployee, generateNewJoinerTraining, submitAssessment,
 *             recordAssessment, completeAssignments, sendTestNotification, getGmailConfig, saveGmailConfig
 *  Triggers : employee created → new-joiner training, assignment/certificate events → notifications,
 *             notifications/{id} created → Gmail delivery
 *  Schedule : daily 07:30 IST – overdue / pending / upcoming / refresher / effectiveness / monthly-report notices
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');
const L = require('./logic');

admin.initializeApp();
const db = admin.firestore(), FV = admin.firestore.FieldValue;
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });

const STAFF = ['superAdmin', 'plantAdmin', 'deptHead', 'trainer'];
const DEFAULT_NOTICES = {
  newEmployee: { roles: ['plantAdmin'], frequency: 'immediate' }, trainingAssigned: { roles: ['employee'], frequency: 'immediate' }, upcomingTraining: { roles: ['employee', 'trainer'], frequency: 'daily' },
  trainingPending: { roles: ['employee', 'deptHead'], frequency: 'weekly' }, trainingOverdue: { roles: ['employee', 'deptHead', 'plantAdmin'], frequency: 'daily' }, assessmentPending: { roles: ['trainer'], frequency: 'weekly' },
  assessmentFailed: { roles: ['employee', 'trainer', 'plantAdmin'], frequency: 'immediate' }, certificationCompleted: { roles: ['employee', 'plantAdmin'], frequency: 'immediate' }, refresherDue: { roles: ['employee', 'deptHead'], frequency: 'daily' },
  effectivenessDue: { roles: ['trainer', 'deptHead'], frequency: 'weekly' }, monthlyReportPending: { roles: ['plantAdmin'], frequency: 'monthly' }
};

// ---------------------------------------------------------------- helpers
const deny = (m = 'Not allowed') => new HttpsError('permission-denied', m);
const bad = m => new HttpsError('invalid-argument', m);
async function caller(req, roles) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required');
  const s = await db.doc(`users/${req.auth.uid}`).get();
  if (!s.exists || s.data().active !== true) throw deny('Account inactive');
  const me = { uid: req.auth.uid, ...s.data() };
  if (me.role !== 'superAdmin' && me.plantId) { const p = await db.doc(`plants/${me.plantId}`).get(); if (p.exists && p.data().active === false) throw deny('Plant inactive'); }
  if (roles && !roles.includes(me.role)) throw deny();
  return me;
}
const samePlant = (me, plantId) => me.role === 'superAdmin' || me.plantId === plantId;
const audit = (me, action, entity, entityId, detail, plantId) =>
  db.collection('activityLogs').add({ userId: me.uid, userName: me.name, role: me.role, plantId: plantId || me.plantId || 'ALL', action, entity, entityId: entityId || '', detail: String(detail || '').slice(0, 300), createdAt: FV.serverTimestamp(), via: 'function' }).catch(() => { });
async function settings() {
  const [g, n] = await Promise.all([db.doc('systemSettings/general').get(), db.doc('systemSettings/notifications').get()]);
  return { general: { newJoinerWindowDays: 90, defaultPassPct: 70, maxAttempts: 3, effectivenessReviewDays: 30, ...(g.data() || {}) }, notif: n.data() || {} };
}
const moduleMap = async () => new Map((await db.collection('trainingModules').get()).docs.map(d => [d.id, { id: d.id, ...d.data() }]));
async function commit(ops) { for (let i = 0; i < ops.length; i += 400) { const b = db.batch(); ops.slice(i, i + 400).forEach(f => f(b)); await b.commit(); } }

// ---------------------------------------------------------------- notifications
const noticeCfg = (S, type) => ({ enabled: true, ...DEFAULT_NOTICES[type], ...(S.notif.types?.[type] || {}) });
const emailOk = e => typeof e === 'string' && /^\S+@\S+\.\S+$/.test(e);
const wrap = (title, html) => `<div style="font-family:Arial,sans-serif;max-width:620px"><div style="background:#0b3c6f;color:#fff;padding:12px 18px;font-size:16px"><b>DOJO 2.0</b> – ${title}</div><div style="padding:16px;border:1px solid #dde4ee">${html}</div><div style="color:#888;font-size:11px;padding:8px">Automated message from the DOJO 2.0 Training Management System.</div></div>`;
const userCache = new Map();
async function usersOf(plantId, role, departmentId) {
  const key = `${plantId}|${role}`;
  if (!userCache.has(key)) userCache.set(key, (await (role === 'superAdmin' ? db.collection('users').where('role', '==', 'superAdmin') : db.collection('users').where('plantId', '==', plantId).where('role', '==', role)).get()).docs.map(d => d.data()).filter(u => u.active));
  return userCache.get(key).filter(u => !departmentId || role !== 'deptHead' || u.departmentId === departmentId);
}
/** queue one e-mail. `key` makes it idempotent (doc id) so repeated runs never double-send. */
async function notify(S, type, { plantId, employeeEmail, trainerEmails = [], departmentId, subject, body, key, onlyRoles }) {
  const cfg = noticeCfg(S, type); if (!cfg.enabled || cfg.frequency === 'off') return false;
  const roles = onlyRoles ? cfg.roles.filter(r => onlyRoles.includes(r)) : cfg.roles, to = new Set();
  for (const r of roles) {
    if (r === 'employee') { if (emailOk(employeeEmail)) to.add(employeeEmail); }
    else if (r === 'trainer' && trainerEmails.length) trainerEmails.filter(emailOk).forEach(e => to.add(e));
    else for (const u of await usersOf(plantId, r, departmentId)) if (emailOk(u.email)) to.add(u.email);
  }
  if (!to.size) return false;
  (S.notif.ccEmails || '').split(',').map(s => s.trim()).filter(emailOk).forEach(e => to.add(e));
  const doc = { type, plantId: plantId || 'ALL', to: [...to], subject, body: wrap(subject, body), status: 'Queued', createdAt: FV.serverTimestamp() };
  try { key ? await db.doc(`notifications/${key.replace(/[\/\s]/g, '_')}`).create(doc) : await db.collection('notifications').add(doc); return true; }
  catch (e) { if (e.code === 6 || /ALREADY_EXISTS/.test(e.message)) return false; throw e; }
}
const li = a => `<li>${a.moduleName} – due ${a.dueDate}${a.employeeName ? ` (${a.employeeName})` : ''}</li>`;

// ---------------------------------------------------------------- Gmail configuration
// Credentials live in `mailConfig/gmail` – a collection that NO client can read or write (see firestore.rules).
// Only these functions touch it; the password is never returned to the browser.
async function mailCfg() {
  const s = await db.doc('mailConfig/gmail').get(), c = s.exists ? s.data() : null;
  if (!c || !c.user || !c.pass) throw new Error('Gmail is not configured. Super Admin: Notifications → E-mail (Gmail) setup.');
  return c;
}
const transportFor = c => nodemailer.createTransport({ service: 'gmail', auth: { user: c.user, pass: c.pass } });
const fromOf = c => `"${(c.fromName || 'DOJO 2.0').replace(/["\r\n]/g, '')}" <${c.user}>`;

exports.getGmailConfig = onCall(async req => {
  await caller(req, ['superAdmin']);
  const s = await db.doc('mailConfig/gmail').get(), c = s.exists ? s.data() : {};
  return { user: c.user || '', fromName: c.fromName || 'DOJO 2.0', hasPassword: !!c.pass, updatedAt: c.updatedAt ? c.updatedAt.toMillis() : null };
});

exports.saveGmailConfig = onCall(async req => {
  const me = await caller(req, ['superAdmin']), d = req.data || {}, ref = db.doc('mailConfig/gmail');
  const user = String(d.user || '').trim().toLowerCase(), fromName = String(d.fromName || 'DOJO 2.0').trim().slice(0, 60) || 'DOJO 2.0';
  if (!L.isValidEmail(user)) throw bad('Enter a valid Gmail address.');
  const cur = (await ref.get()).data() || {}, data = { user, fromName, updatedAt: FV.serverTimestamp(), updatedBy: me.uid };
  if (d.appPassword) {                                          // blank = keep the stored password
    if (!L.isValidAppPassword(d.appPassword)) throw bad('The Gmail app password must be exactly 16 letters/digits (spaces are ignored).');
    data.pass = L.normalizeAppPassword(d.appPassword);
  } else if (!cur.pass) throw bad('Enter the 16-character Gmail app password.');
  await ref.set(data, { merge: true });
  await audit(me, 'Update', 'mailConfig', 'gmail', `Gmail sender set to ${user}${d.appPassword ? ' (password changed)' : ''}`, 'ALL');
  return { ok: true };
});

exports.deliverNotification = onDocumentCreated('notifications/{id}', async ev => {
  const d = ev.data.data(); if (d.status !== 'Queued') return;
  try {
    const c = await mailCfg();
    await transportFor(c).sendMail({ from: fromOf(c), to: d.to.join(','), subject: d.subject, html: d.body });
    await ev.data.ref.update({ status: 'Sent', sentAt: FV.serverTimestamp() });
  } catch (e) { await ev.data.ref.update({ status: 'Failed', error: String(e.message).slice(0, 300) }); }
});

/** sends immediately so the Super Admin sees the real Gmail error (wrong password, 2-step verification off, …) */
exports.sendTestNotification = onCall(async req => {
  const me = await caller(req, ['superAdmin']);
  const rec = { type: 'test', plantId: 'ALL', to: [me.email], subject: 'DOJO 2.0 test notification', body: wrap('Test', '<p>Gmail integration is working.</p>'), createdAt: FV.serverTimestamp() };
  try {
    const c = await mailCfg();
    await transportFor(c).sendMail({ from: fromOf(c), to: me.email, subject: rec.subject, html: rec.body });
    await db.collection('notifications').add({ ...rec, status: 'Sent', sentAt: FV.serverTimestamp() });
    return { ok: true, to: me.email };
  } catch (e) {
    const msg = /Invalid login|Username and Password not accepted|535/.test(e.message) ? 'Gmail rejected the login. Check the address and the 16-character app password (2-step verification must be on).' : String(e.message).slice(0, 200);
    await db.collection('notifications').add({ ...rec, status: 'Failed', error: msg });
    throw new HttpsError('failed-precondition', msg);
  }
});

// ---------------------------------------------------------------- user management (Admin SDK)
exports.manageUser = onCall(async req => {
  const me = await caller(req, ['superAdmin', 'plantAdmin']), d = req.data || {}, isSuper = me.role === 'superAdmin';
  const roleOk = r => isSuper ? ['superAdmin', 'plantAdmin', 'deptHead', 'trainer', 'employee'].includes(r) : ['deptHead', 'trainer', 'employee'].includes(r);
  const auth = admin.auth();
  const target = async () => { const s = await db.doc(`users/${d.uid}`).get(); if (!s.exists) throw bad('User not found'); const u = s.data(); if (!isSuper && (u.plantId !== me.plantId || !roleOk(u.role))) throw deny('Outside your plant / role scope'); return { ref: s.ref, u }; };
  async function link(plantId, code) { if (!code) return ''; const id = `${plantId}__${String(code).trim().toUpperCase()}`; if (!(await db.doc(`employees/${id}`).get()).exists) throw bad(`Employee code ${code} not found in this plant`); return id; }

  if (d.action === 'create') {
    if (!roleOk(d.role)) throw deny('Role not permitted'); if (!d.name || !emailOk(d.email)) throw bad('Valid name and email required'); if (!d.password || d.password.length < 8) throw bad('Password must be at least 8 characters');
    const plantId = isSuper ? d.plantId || '' : me.plantId;
    if (d.role !== 'superAdmin') { if (!plantId || !(await db.doc(`plants/${plantId}`).get()).exists) throw bad('Valid plant required'); }
    const employeeId = d.role === 'employee' || d.employeeCode ? await link(plantId, d.employeeCode) : '';
    if (d.role === 'employee' && !employeeId) throw bad('Employee code is required for the Employee role');
    let rec; try { rec = await auth.createUser({ email: d.email.trim().toLowerCase(), password: d.password, displayName: d.name }); } catch (e) { throw bad(e.message); }
    await db.doc(`users/${rec.uid}`).set({ name: d.name.trim(), email: rec.email, role: d.role, plantId: d.role === 'superAdmin' ? '' : plantId, departmentId: d.departmentId || '', employeeId, active: true, createdAt: FV.serverTimestamp(), createdBy: me.uid });
    await audit(me, 'USER', 'users', rec.uid, `created ${d.role} ${rec.email}`, plantId); return { uid: rec.uid };
  }
  if (d.action === 'update') {
    const { ref, u } = await target(); if (d.role && !roleOk(d.role)) throw deny('Role not permitted');
    const plantId = isSuper ? (d.plantId ?? u.plantId) : u.plantId, upd = { updatedAt: FV.serverTimestamp(), updatedBy: me.uid };
    if (d.name) { upd.name = d.name.trim(); await admin.auth().updateUser(d.uid, { displayName: upd.name }); }
    if (d.role) upd.role = d.role; if (isSuper && d.plantId !== undefined) upd.plantId = plantId; if (d.departmentId !== undefined) upd.departmentId = d.departmentId || '';
    if (d.employeeCode !== undefined) upd.employeeId = await link(plantId, d.employeeCode);
    await ref.update(upd); await audit(me, 'USER', 'users', d.uid, `updated ${u.email}`, plantId); return { ok: true };
  }
  if (d.action === 'setActive') {
    if (d.uid === me.uid) throw bad('You cannot deactivate yourself'); const { ref, u } = await target();
    await auth.updateUser(d.uid, { disabled: !d.active }); if (!d.active) await auth.revokeRefreshTokens(d.uid);
    await ref.update({ active: !!d.active, updatedAt: FV.serverTimestamp(), updatedBy: me.uid }); await audit(me, 'USER', 'users', d.uid, `${d.active ? 'activated' : 'deactivated'} ${u.email}`, u.plantId); return { ok: true };
  }
  if (d.action === 'resetPassword') { const { u } = await target(); return { link: await auth.generatePasswordResetLink(u.email) }; }
  throw bad('Unknown action');
});

// ---------------------------------------------------------------- employee transfer
const TRANSFER_COLLECTIONS = ['trainingAssignments', 'trainingAttendance', 'assessmentResults', 'competencyRecords', 'certificates', 'effectivenessReviews'];
exports.transferEmployee = onCall(async req => {
  const me = await caller(req, ['superAdmin']), { employeeId, toPlantId, departmentId, sectionId, effectiveDate, reason } = req.data || {};
  const ref = db.doc(`employees/${employeeId}`), s = await ref.get(); if (!s.exists) throw bad('Employee not found'); const emp = s.data();
  if (emp.plantId === toPlantId) throw bad('Employee is already in that plant');
  const plant = await db.doc(`plants/${toPlantId}`).get(); if (!plant.exists || plant.data().active === false) throw bad('Destination plant not available');
  const dep = await db.doc(`departments/${departmentId}`).get(); if (!dep.exists || ![toPlantId, 'ALL'].includes(dep.data().plantId)) throw bad('Department does not belong to the destination plant');
  const entry = { fromPlantId: emp.plantId, toPlantId, fromDepartmentId: emp.departmentId, date: effectiveDate || L.today(), reason: reason || '', by: me.uid };
  await ref.update({ plantId: toPlantId, departmentId, sectionId: sectionId || '', status: 'Active', originPlantId: emp.originPlantId || emp.plantId, transferHistory: FV.arrayUnion(entry), updatedAt: FV.serverTimestamp(), updatedBy: me.uid });
  // training history is NEVER deleted – records simply follow the employee into the new plant
  let moved = 0;
  for (const c of TRANSFER_COLLECTIONS) {
    const q = await db.collection(c).where('employeeId', '==', employeeId).get(); moved += q.size;
    await commit(q.docs.map(d => b => b.update(d.ref, { plantId: toPlantId, transferredFrom: d.data().transferredFrom || emp.plantId })));
  }
  const us = await db.collection('users').where('employeeId', '==', employeeId).get(); await commit(us.docs.map(d => b => b.update(d.ref, { plantId: toPlantId, departmentId: '' })));
  await audit(me, 'TRANSFER', 'employees', employeeId, `${emp.code} ${emp.plantId} → ${toPlantId}; ${moved} records retained`, toPlantId); return { moved };
});

// ---------------------------------------------------------------- new joiner training generation
async function ensureNewJoiner(emp, mods) {
  const list = [...mods.values()].filter(m => L.moduleApplies(m, emp)); if (!list.length) return 0;
  const refs = list.map(m => db.doc(`trainingAssignments/${emp.id}__${m.id}`)), snaps = await db.getAll(...refs); const ops = [];
  snaps.forEach((s, i) => { if (s.exists) return; const m = list[i];
    ops.push(b => b.set(refs[i], { plantId: emp.plantId, employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, departmentId: emp.departmentId, sectionId: emp.sectionId || '', moduleId: m.id, moduleName: m.name, categoryId: m.categoryId || '', type: 'newJoiner', stage: m.stage || 'S1',
      status: 'Pending', dueDate: L.dueDateFor(emp, m), attempts: 0, assessmentRequired: !!m.assessmentRequired, trainerName: emp.trainerName || '', source: 'auto-new-joiner', createdAt: FV.serverTimestamp(), createdBy: 'system', updatedAt: FV.serverTimestamp() })); });
  await commit(ops); return ops.length;
}
exports.generateNewJoinerTraining = onCall(async req => {
  const me = await caller(req, ['superAdmin', 'plantAdmin', 'trainer']), d = req.data || {}, S = await settings(), mods = await moduleMap(); let emps = [];
  if (d.employeeId) { const s = await db.doc(`employees/${d.employeeId}`).get(); if (!s.exists) throw bad('Employee not found'); if (!samePlant(me, s.data().plantId)) throw deny(); emps = [{ id: s.id, ...s.data() }]; }
  else { const plant = me.role === 'superAdmin' ? d.plantId : me.plantId; const q = plant ? db.collection('employees').where('plantId', '==', plant) : db.collection('employees'); emps = (await q.get()).docs.map(x => ({ id: x.id, ...x.data() })).filter(e => L.isNewJoiner(e, S.general.newJoinerWindowDays)); }
  let created = 0; for (const e of emps) created += await ensureNewJoiner(e, mods);
  await audit(me, 'CREATE', 'trainingAssignments', '', `new-joiner generation: ${created} for ${emps.length} employee(s)`); return { created, employees: emps.length };
});
exports.onEmployeeCreated = onDocumentCreated('employees/{id}', async ev => {
  const emp = { id: ev.params.id, ...ev.data.data() }, S = await settings(); let n = 0;
  if (L.isNewJoiner(emp, S.general.newJoinerWindowDays)) n = await ensureNewJoiner(emp, await moduleMap());
  await notify(S, 'newEmployee', { plantId: emp.plantId, departmentId: emp.departmentId, subject: `New employee added: ${emp.code} ${emp.name}`, body: `<p><b>${emp.name}</b> (${emp.code}) joined on ${emp.doj}.</p><p>${n} new-joiner training assignment(s) were generated automatically.</p>`, key: `newEmp_${emp.id}`, onlyRoles: ['plantAdmin', 'deptHead', 'superAdmin'] });
  if (n) await notify(S, 'trainingAssigned', { plantId: emp.plantId, employeeEmail: emp.email, subject: 'Your induction & new-joiner training plan', body: `<p>Welcome ${emp.name}! ${n} training modules have been scheduled for you. Sign in to DOJO 2.0 to view your calendar and due dates.</p>`, key: `welcome_${emp.id}`, onlyRoles: ['employee'] });
});

// ---------------------------------------------------------------- grading / completion
async function issueCertificate(a, mod, pct) {
  if (!mod?.certificate) return;
  try { await db.doc(`certificates/${a.id}`).create({ plantId: a.plantId, employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, departmentId: a.departmentId, assignmentId: a.id, moduleId: a.moduleId, moduleName: a.moduleName, score: pct ?? null, completedDate: L.today(), status: 'Pending Approval', certNo: '', createdAt: FV.serverTimestamp() }); } catch (e) { if (e.code !== 6) throw e; }
}
/** shared by online MCQ and staff-recorded assessments – transactional so attempts cannot be double-counted */
async function applyResult({ assignmentId, method, score, maxScore, assessmentId, passPct, assessor, remarks, requireEmployee }) {
  const aRef = db.doc(`trainingAssignments/${assignmentId}`), mods = await moduleMap(), S = await settings();
  let out;
  await db.runTransaction(async tx => {
    const s = await tx.get(aRef); if (!s.exists) throw bad('Assignment not found'); const a = { id: s.id, ...s.data() };
    if (requireEmployee && a.employeeId !== requireEmployee) throw deny('This assessment is not assigned to you');
    if (!L.OPEN.includes(a.status)) throw bad(`Assignment is ${a.status} – assessment not allowed`);
    const mod = mods.get(a.moduleId), max = Number(mod?.maxAttempts || S.general.maxAttempts), pp = passPct ?? mod?.passPct ?? S.general.defaultPassPct;
    const pct = maxScore ? Math.round(1000 * score / maxScore) / 10 : 0, st = L.nextState({ attempts: a.attempts || 0, maxAttempts: max, pct, passPct: pp });
    const upd = { attempts: st.attempt, lastScore: pct, lastResult: st.result, status: st.status, updatedAt: FV.serverTimestamp(), updatedBy: assessor.uid };
    if (st.status === 'Completed') Object.assign(upd, { completedDate: L.today(), completedAt: FV.serverTimestamp(), completedBy: assessor.uid });
    tx.update(aRef, upd);
    tx.set(db.collection('assessmentResults').doc(), { plantId: a.plantId, assignmentId: a.id, assessmentId: assessmentId || '', employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, moduleId: a.moduleId, moduleName: a.moduleName, method, score, maxScore, pct, passPct: pp, result: st.result, attempt: st.attempt, date: L.today(), assessorId: assessor.uid, assessorName: assessor.name, remarks: remarks || '', createdAt: FV.serverTimestamp() });
    out = { pct, result: st.result, status: st.status, attempt: st.attempt, a, mod };
  });
  if (out.status === 'Completed') await issueCertificate(out.a, out.mod, out.pct);
  return { pct: out.pct, result: out.result, status: out.status, attempt: out.attempt };
}
exports.submitAssessment = onCall(async req => {
  const me = await caller(req, ['employee']), { assignmentId, assessmentId, answers } = req.data || {};
  if (!me.employeeId) throw deny('Your login is not linked to an employee'); if (!assignmentId || !assessmentId) throw bad('Missing assessment');
  const [as, key, a] = await Promise.all([db.doc(`assessments/${assessmentId}`).get(), db.doc(`assessmentKeys/${assessmentId}`).get(), db.doc(`trainingAssignments/${assignmentId}`).get()]);
  if (!as.exists || !key.exists || !a.exists) throw bad('Assessment not available'); const A = as.data(), asg = a.data();
  if (A.active === false || A.method !== 'MCQ (online)' || A.moduleId !== asg.moduleId || ![asg.plantId, 'ALL'].includes(A.plantId)) throw deny('This assessment does not apply to this training');
  const g = L.gradeMcq(A.questions || [], answers || {}, key.data().answers || {});
  return applyResult({ assignmentId, method: 'MCQ', score: g.got, maxScore: g.max, assessmentId, passPct: A.passPct, assessor: { uid: me.uid, name: 'System (online MCQ)' }, requireEmployee: me.employeeId });
});
exports.recordAssessment = onCall(async req => {
  const me = await caller(req, STAFF), d = req.data || {}, score = Number(d.score), max = Number(d.maxScore);
  if (!(max > 0) || !(score >= 0) || score > max) throw bad('Score must be between 0 and the maximum score');
  const a = await db.doc(`trainingAssignments/${d.assignmentId}`).get(); if (!a.exists) throw bad('Assignment not found'); if (!samePlant(me, a.data().plantId)) throw deny();
  const r = await applyResult({ assignmentId: d.assignmentId, method: d.method || 'Practical Examination', score, maxScore: max, assessor: me, remarks: d.remarks });
  await audit(me, 'ASSESSMENT', 'trainingAssignments', d.assignmentId, `${d.method} ${r.pct}% ${r.result}`, a.data().plantId); return r;
});
exports.completeAssignments = onCall(async req => {
  const me = await caller(req, STAFF), ids = (req.data?.ids || []).slice(0, 400), date = req.data?.completedDate || L.today();
  if (!ids.length) throw bad('No assignments given'); const mods = await moduleMap(), snaps = await db.getAll(...ids.map(i => db.doc(`trainingAssignments/${i}`))), ops = [], rejected = [], certs = [];
  for (const s of snaps) {
    if (!s.exists) continue; const a = { id: s.id, ...s.data() }; if (!samePlant(me, a.plantId)) { rejected.push({ id: a.id, reason: 'other plant' }); continue; } if (a.status === 'Completed') continue;
    if (!L.OPEN.includes(a.status)) { rejected.push({ id: a.id, reason: a.status }); continue; }
    const mod = mods.get(a.moduleId); if ((mod ? mod.assessmentRequired : a.assessmentRequired) && a.lastResult !== 'Pass') { rejected.push({ id: a.id, reason: 'assessment required – record a passing result first' }); continue; }
    ops.push(b => b.update(s.ref, { status: 'Completed', completedDate: date, completedAt: FV.serverTimestamp(), completedBy: me.uid, updatedAt: FV.serverTimestamp(), updatedBy: me.uid })); certs.push([a, mod]);
  }
  if (!ops.length && rejected.length) throw new HttpsError('failed-precondition', rejected[0].reason);
  await commit(ops); for (const [a, m] of certs) await issueCertificate(a, m, a.lastScore);
  await audit(me, 'COMPLETE', 'trainingAssignments', '', `${ops.length} completed, ${rejected.length} rejected`); return { completed: ops.length, rejected };
});

// ---------------------------------------------------------------- event notifications
exports.onAssignmentCreated = onDocumentCreated('trainingAssignments/{id}', async ev => {
  const a = { id: ev.params.id, ...ev.data.data() }; if (a.type === 'newJoiner' || a.source === 'refresher') return;          // new joiners get one summary mail instead
  const S = await settings(), e = (await db.doc(`employees/${a.employeeId}`).get()).data() || {};
  await notify(S, 'trainingAssigned', { plantId: a.plantId, employeeEmail: e.email, subject: `New training assigned: ${a.moduleName}`, body: `<p>Hello ${a.employeeName},</p><p><b>${a.moduleName}</b> has been assigned to you. Due date: <b>${a.dueDate}</b>.</p>`, key: `assigned_${a.id}`, onlyRoles: ['employee'] });
});
exports.onAssignmentUpdated = onDocumentUpdated('trainingAssignments/{id}', async ev => {
  const b = ev.data.before.data(), a = { id: ev.params.id, ...ev.data.after.data() }; if (b.status === a.status || !['Reassessment Required', 'Failed'].includes(a.status)) return;
  const S = await settings(), e = (await db.doc(`employees/${a.employeeId}`).get()).data() || {};
  await notify(S, 'assessmentFailed', { plantId: a.plantId, departmentId: a.departmentId, employeeEmail: e.email, subject: `Assessment failed: ${a.moduleName} – ${a.employeeName}`, key: `fail_${a.id}_${a.attempts}`,
    body: `<p>${a.employeeName} (${a.employeeCode}) scored ${a.lastScore}% in <b>${a.moduleName}</b> (attempt ${a.attempts}).</p><p>${a.status === 'Failed' ? 'Maximum attempts reached – management action is required.' : 'A reassessment is required.'}</p>` });
});
exports.onCertificateUpdated = onDocumentUpdated('certificates/{id}', async ev => {
  const b = ev.data.before.data(), c = ev.data.after.data(); if (b.status === c.status || c.status !== 'Issued') return;
  const S = await settings(), e = (await db.doc(`employees/${c.employeeId}`).get()).data() || {};
  await notify(S, 'certificationCompleted', { plantId: c.plantId, employeeEmail: e.email, subject: `Certificate issued: ${c.moduleName} – ${c.employeeName}`, body: `<p>Certificate <b>${c.certNo}</b> has been issued to ${c.employeeName} for <b>${c.moduleName}</b>.</p>`, key: `cert_${ev.params.id}` });
});

// ---------------------------------------------------------------- daily scheduled job
exports.dailyJobs = onSchedule({ schedule: '30 7 * * *', timeZone: L.TZ, timeoutSeconds: 540, memory: '512MiB' }, async () => {
  const S = await settings(), t = L.today(), mods = await moduleMap(), step = async (n, f) => { try { await f(); } catch (e) { console.error('dailyJobs step failed', n, e); } };
  const open = (await db.collection('trainingAssignments').where('status', 'in', L.OPEN).get()).docs.map(d => ({ id: d.id, ...d.data() })).filter(a => a.type !== 'learning');
  const emps = new Map(); const emp = async id => { if (!emps.has(id)) emps.set(id, (await db.doc(`employees/${id}`).get()).data() || {}); return emps.get(id); };

  await step('overdue+pending', async () => {
    for (const [type, pick, title] of [['trainingOverdue', a => a.dueDate < t, 'Overdue training'], ['trainingPending', a => a.dueDate >= t && a.status !== 'Assessment Pending', 'Pending training']]) {
      const cfg = noticeCfg(S, type); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) continue;
      const rows = open.filter(pick), byEmp = new Map(), byPlant = new Map();
      rows.forEach(a => { (byEmp.get(a.employeeId) || byEmp.set(a.employeeId, []).get(a.employeeId)).push(a); (byPlant.get(a.plantId) || byPlant.set(a.plantId, []).get(a.plantId)).push(a); });
      for (const [id, l] of byEmp) { const e = await emp(id); await notify(S, type, { plantId: l[0].plantId, employeeEmail: e.email, subject: `${title}: ${l.length} item(s)`, body: `<p>Hello ${l[0].employeeName}, the following training needs your attention:</p><ul>${l.map(li).join('')}</ul>`, key: `${type}_${id}_${t}`, onlyRoles: ['employee'] }); }
      for (const [plantId, l] of byPlant) await notify(S, type, { plantId, subject: `${title} digest – ${l.length} item(s)`, body: `<ul>${l.slice(0, 200).map(li).join('')}</ul>${l.length > 200 ? '<p>…and more.</p>' : ''}`, key: `${type}_plant_${plantId}_${t}`, onlyRoles: ['deptHead', 'plantAdmin', 'superAdmin'] });
    }
  });
  await step('assessmentPending', async () => {
    const cfg = noticeCfg(S, 'assessmentPending'); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) return; const byPlant = new Map();
    open.filter(a => ['Assessment Pending', 'Reassessment Required'].includes(a.status)).forEach(a => (byPlant.get(a.plantId) || byPlant.set(a.plantId, []).get(a.plantId)).push(a));
    for (const [plantId, l] of byPlant) await notify(S, 'assessmentPending', { plantId, subject: `Assessments pending: ${l.length}`, body: `<ul>${l.slice(0, 200).map(li).join('')}</ul>`, key: `assessPend_${plantId}_${t}` });
  });
  await step('upcoming', async () => {
    const cfg = noticeCfg(S, 'upcomingTraining'); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) return;
    const plans = (await db.collection('trainingPlans').where('plannedDate', '==', L.addDays(t, 1)).get()).docs.map(d => ({ id: d.id, ...d.data() })).filter(p => ['Planned', 'Scheduled'].includes(p.status));
    for (const p of plans) {
      const asg = (await db.collection('trainingAssignments').where('planId', '==', p.id).get()).docs.map(d => d.data()), tr = (await usersOf(p.plantId, 'trainer')).filter(u => u.name === p.trainerName).map(u => u.email);
      for (const a of asg) { const e = await emp(a.employeeId); await notify(S, 'upcomingTraining', { plantId: p.plantId, employeeEmail: e.email, subject: `Training tomorrow: ${p.title}`, body: `<p>Reminder: <b>${p.title}</b> is scheduled for ${p.plannedDate}. Trainer: ${p.trainerName || 'TBA'}.</p>`, key: `upcoming_${p.id}_${a.employeeId}`, onlyRoles: ['employee'] }); }
      await notify(S, 'upcomingTraining', { plantId: p.plantId, trainerEmails: tr, subject: `Training tomorrow: ${p.title} (${asg.length} participants)`, body: `<p><b>${p.title}</b> is scheduled for ${p.plannedDate}.</p>`, key: `upcomingT_${p.id}`, onlyRoles: ['trainer'] });
    }
  });
  await step('refresher', async () => {
    for (const m of mods.values()) {
      if (!(m.frequencyDays > 0) || m.active === false) continue;
      const done = (await db.collection('trainingAssignments').where('moduleId', '==', m.id).where('status', '==', 'Completed').get()).docs.map(d => d.data()), last = new Map();
      done.forEach(a => { if ((a.completedDate || '') > (last.get(a.employeeId)?.completedDate || '')) last.set(a.employeeId, a); });
      const openSet = new Set(open.filter(a => a.moduleId === m.id).map(a => a.employeeId)), created = [];
      for (const [eid, a] of last) {
        const due = L.refresherDue(a.completedDate, m.frequencyDays); if (!due || due > L.addDays(t, 14) || openSet.has(eid)) continue;
        const e = await emp(eid); if (e.status !== 'Active') continue;
        const id = `${eid}__${m.id}__R${due}`, ref = db.doc(`trainingAssignments/${id}`); if ((await ref.get()).exists) continue;
        await ref.set({ plantId: e.plantId, employeeId: eid, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '', moduleId: m.id, moduleName: `${m.name} (Refresher)`, categoryId: 'seed_refresher', type: 'existing', stage: '', status: 'Pending', dueDate: due, attempts: 0, assessmentRequired: !!m.assessmentRequired, source: 'refresher', createdAt: FV.serverTimestamp(), createdBy: 'system', updatedAt: FV.serverTimestamp() });
        created.push({ e, due }); await notify(S, 'refresherDue', { plantId: e.plantId, employeeEmail: e.email, departmentId: e.departmentId, subject: `Refresher due: ${m.name}`, body: `<p>${e.name}: refresher training <b>${m.name}</b> is due on ${due}.</p>`, key: `refresher_${id}` });
      }
    }
  });
  await step('effectiveness', async () => {
    const cfg = noticeCfg(S, 'effectivenessDue'); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) return;
    const from = L.addDays(t, -S.general.effectivenessReviewDays - 6), to = L.addDays(t, -S.general.effectivenessReviewDays);
    const rows = (await db.collection('trainingAssignments').where('status', '==', 'Completed').where('completedDate', '>=', from).where('completedDate', '<=', to).get()).docs.map(d => d.data()).filter(a => a.type !== 'learning'), byPlant = new Map();
    rows.forEach(a => (byPlant.get(a.plantId) || byPlant.set(a.plantId, []).get(a.plantId)).push(a));
    for (const [plantId, l] of byPlant) await notify(S, 'effectivenessDue', { plantId, subject: `Effectiveness reviews due: ${l.length} completed training(s)`, body: `<ul>${[...new Set(l.map(a => a.moduleName))].slice(0, 50).map(n => `<li>${n}</li>`).join('')}</ul>`, key: `effDue_${plantId}_${t}` });
  });
  await step('monthlyReport', async () => {
    const cfg = noticeCfg(S, 'monthlyReportPending'); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) return;
    for (const p of (await db.collection('plants').get()).docs.filter(p => p.data().active !== false)) await notify(S, 'monthlyReportPending', { plantId: p.id, subject: `Monthly training report pending – ${L.addDays(t, -1).slice(0, 7)}`, body: '<p>Please review and submit last month\'s training plan vs actual report from the Reports menu.</p>', key: `monthly_${p.id}_${t.slice(0, 7)}` });
  });
});
