/**
 * DOJO 2.0 – trusted backend (Cloud Functions v2, region asia-south1)
 *
 *  Callable : manageUser, transferEmployee, generateNewJoinerTraining, submitAssessment,
 *             recordAssessment, completeAssignments, sendTestNotification, getGmailConfig, saveGmailConfig,
 *             demoDataStatus, seedDemoData, clearDemoData (Super Admin – demo plants & records, never e-mailed), resetAppStatus, resetAppData
 *  Triggers : employee created → new-joiner training, assignment/certificate events → notifications,
 *             notifications/{id} created → Gmail delivery
 *  Schedule : daily 07:30 IST – overdue / pending / upcoming / refresher / effectiveness / monthly-report notices
 */
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated, onDocumentUpdated, onDocumentWritten, onDocumentDeleted } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');
const L = require('./logic');
const DEMO = require('./demo');
const TR = require('./translate');
const RESET = require('./reset');

admin.initializeApp();
const db = admin.firestore(), FV = admin.firestore.FieldValue;
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });

const STAFF = ['superAdmin', 'plantAdmin', 'deptHead', 'trainer'];
const DEFAULT_NOTICES = {
  newEmployee: { roles: ['plantAdmin'], frequency: 'immediate' }, trainingAssigned: { roles: ['employee'], frequency: 'immediate' }, upcomingTraining: { roles: ['employee', 'trainer'], frequency: 'daily' },
  trainingPending: { roles: ['employee', 'deptHead'], frequency: 'weekly' }, trainingOverdue: { roles: ['employee', 'deptHead', 'plantAdmin'], frequency: 'daily' }, assessmentPending: { roles: ['trainer'], frequency: 'weekly' },
  assessmentFailed: { roles: ['employee', 'trainer', 'plantAdmin'], frequency: 'immediate' }, certificationCompleted: { roles: ['employee', 'plantAdmin'], frequency: 'immediate' }, refresherDue: { roles: ['employee', 'deptHead'], frequency: 'daily' },
  effectivenessDue: { roles: ['trainer', 'deptHead'], frequency: 'weekly' }, monthlyReportPending: { roles: ['plantAdmin'], frequency: 'monthly' },
  extFeedbackDue: { roles: ['employee', 'deptHead'], frequency: 'daily' }, effSheetDue: { roles: ['employee', 'deptHead', 'plantAdmin'], frequency: 'daily' },
  trainingRequestRaised: { roles: ['superAdmin'], frequency: 'immediate' }, trainingRequestDecided: { roles: ['deptHead', 'plantAdmin'], frequency: 'immediate' }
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
// ---- e-mail template: rounded card, coloured header per notification type, styled lists, "Open DOJO" button (inline CSS so Gmail/Outlook keep it)
const APP_URL = 'https://www.qmsgalaxy.com/pp-dj/';
const LOOK = {
  trainingAssigned: ['📘', '#1f78c8'], upcomingTraining: ['⏰', '#e08a00'], trainingPending: ['🕒', '#e08a00'], trainingOverdue: ['🔴', '#d64545'], assessmentPending: ['📝', '#7a52d1'], assessmentFailed: ['⚠️', '#d64545'],
  certificationCompleted: ['🏅', '#1f9d62'], trainingRequestRaised: ['📨', '#e08a00'], trainingRequestDecided: ['📋', '#1f78c8'], refresherDue: ['🔁', '#e08a00'], effectivenessDue: ['📊', '#7a52d1'], extFeedbackDue: ['📝', '#e08a00'], effSheetDue: ['📊', '#7a52d1'], monthlyReportPending: ['🗓️', '#1f78c8'], newEmployee: ['👋', '#1f9d62'], test: ['✅', '#1f9d62']
};
const style = html => String(html)
  .replace(/<p>/g, '<p style="margin:0 0 14px;font-size:14.5px;line-height:1.65;color:#33415c">')
  .replace(/<ul>/g, '<ul style="margin:0 0 14px;padding:0;list-style:none">')
  .replace(/<li>/g, '<li style="margin:0 0 8px;padding:11px 14px;background:#f3f7fd;border-left:4px solid #1f78c8;border-radius:10px;font-size:13.5px;line-height:1.5;color:#33415c">')
  .replace(/<b>/g, '<b style="color:#0b3c6f">');
const escHtml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const wrap = (title, html, type = '', url = APP_URL) => {
  // training request decision: the whole card is green when approved, red when rejected
  const decided = type !== 'trainingRequestDecided' ? null : /^Training request rejected/i.test(title) ? { icon: '❌', accent: '#d64545', dark: '#8f1d1d', soft: '#fdecec' } : { icon: '✅', accent: '#1f9d62', dark: '#0f5c38', soft: '#e9f7ef' };
  const [icon, accent] = decided ? [decided.icon, decided.accent] : LOOK[type] || ['🔔', '#1f78c8'];
  const head = decided ? `background:${decided.dark};background-image:linear-gradient(135deg,${decided.dark},${decided.accent})` : 'background:#0b3c6f;background-image:linear-gradient(135deg,#0b3c6f,#2f80ed)';
  const inner = decided ? style(html).replace(/background:#f3f7fd;border-left:4px solid #1f78c8/g, `background:${decided.soft};border-left:4px solid ${decided.accent}`).replace(/color:#0b3c6f/g, `color:${decided.dark}`) : style(html);
  return `<div style="background:#eef2f8;padding:26px 12px;font-family:'Segoe UI',Roboto,Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;border-spacing:0;max-width:600px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e1e8f2">
<tr><td style="${head};padding:24px 28px;color:#ffffff"><div style="font-size:11px;letter-spacing:2.5px;color:${decided ? '#ffffff' : '#cfe3f8'};font-weight:600">DOJO 2.0 &nbsp;·&nbsp; TRAINING MANAGEMENT</div>
<div style="font-size:21px;line-height:1.3;font-weight:700;margin-top:8px">${icon}&nbsp; ${escHtml(title)}</div></td></tr>
<tr><td style="height:5px;line-height:5px;font-size:0;background:${accent}">&nbsp;</td></tr>
<tr><td style="padding:26px 28px 6px">${inner}</td></tr>
<tr><td style="padding:6px 28px 30px"><a href="${url}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 26px;border-radius:999px">Open DOJO 2.0 &rarr;</a></td></tr>
<tr><td style="background:#f6f8fc;border-top:1px solid #e6ebf3;padding:16px 28px;text-align:center;color:#8a97ab;font-size:11.5px;line-height:1.6">This is an automated message from the DOJO 2.0 Training Management System.<br>Please do not reply to this e-mail.</td></tr>
</table></td></tr></table></div>`;
};
const userCache = new Map(), USER_CACHE_MS = 60000;            // short-lived: a warm instance must notice new or changed users
async function usersOf(plantId, role, departmentId) {
  const key = `${plantId}|${role}`;
  let hit = userCache.get(key);
  if (!hit || Date.now() - hit.t > USER_CACHE_MS) {
    const q = role === 'superAdmin' ? db.collection('users').where('role', '==', 'superAdmin') : db.collection('users').where('plantId', '==', plantId).where('role', '==', role);
    hit = { t: Date.now(), list: (await q.get()).docs.map(d => ({ ...d.data(), uid: d.id })).filter(u => u.active) };
    userCache.set(key, hit);
  }
  return hit.list.filter(u => !departmentId || role !== 'deptHead' || u.departmentId === departmentId);
}
// ---------------------------------------------------------------- in-app alerts (bell icon)
const ALERT_PAGE = { trainingRequestRaised: 'trainingrequest', trainingRequestDecided: 'trainingrequest', newEmployee: 'employees', assessmentPending: 'assessment', assessmentFailed: 'assessment', certificationCompleted: 'certification', effectivenessDue: 'effectiveness', effSheetDue: 'effectiveness', monthlyReportPending: 'reports', trainingOverdue: 'dashboard', trainingPending: 'dashboard', refresherDue: 'planning', upcomingTraining: 'calendar', extFeedbackDue: 'mytraining', trainingAssigned: 'mytraining' };
const plainText = html => String(html).replace(/<\/(p|li)>/g, ' ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** one bell entry per login. Same `key` = same entry, so a repeated run never duplicates it. Never blocks the e-mail. */
async function alertUsers(uids, type, { plantId, subject, body, key }) {
  for (const [uid, asEmployee] of uids) {
    const data = { uid, type, plantId: plantId || 'ALL', title: subject, text: plainText(body).slice(0, 220), page: asEmployee ? 'mytraining' : ALERT_PAGE[type] || '', read: false, createdAt: FV.serverTimestamp() };
    try { key ? await db.doc(`userAlerts/${`${key}__${uid}`.replace(/[\/\s]/g, '_')}`).create(data) : await db.collection('userAlerts').add(data); }
    catch (e) { if (!(e.code === 6 || /ALREADY_EXISTS/.test(e.message))) console.warn('bell alert failed', e.message); }
  }
}
/** logins of an employee / trainer, for the bell */
async function loginIds(field, value) {
  if (!value) return [];
  try { return (await db.collection('users').where(field, '==', value).get()).docs.filter(d => d.data().active).map(d => d.id); } catch (e) { return []; }
}
/** queue one e-mail. `key` makes it idempotent (doc id) so repeated runs never double-send. */
async function notify(S, type, { plantId, employeeId, employeeEmail, trainerEmails = [], departmentId, subject, body, key, onlyRoles, extraUsers = [], now = false }) {
  const skip = why => (now ? { status: 'Skipped', to: [], error: why } : false);
  if (DEMO.isDemoPlant(plantId)) return skip('Demo plants never send e-mail.');   // demo plants never send e-mail
  const cfg = noticeCfg(S, type); if (!cfg.enabled || cfg.frequency === 'off') return skip('This e-mail is switched off under Notifications → Notification Settings.');
  const roles = onlyRoles ? cfg.roles.filter(r => onlyRoles.includes(r)) : cfg.roles, to = new Set();
  const bell = new Map();                                                        // uid -> alerted as the trainee?
  const addStaff = uid => bell.set(uid, false);
  for (const r of roles) {
    if (r === 'employee') {
      if (emailOk(employeeEmail)) to.add(employeeEmail);
      let ids = await loginIds('employeeId', employeeId); if (!ids.length && emailOk(employeeEmail)) ids = await loginIds('email', employeeEmail);
      ids.forEach(uid => { if (!bell.has(uid)) bell.set(uid, true); });
    } else if (r === 'trainer' && trainerEmails.length) {
      for (const e of trainerEmails.filter(emailOk)) { to.add(e); (await loginIds('email', e)).forEach(addStaff); }
    } else for (const u of await usersOf(plantId, r, departmentId)) { if (emailOk(u.email)) to.add(u.email); addStaff(u.uid); }
  }
  for (const u of extraUsers) { if (emailOk(u.email)) to.add(u.email); addStaff(u.uid); }     // named people, whatever their role
  await alertUsers(bell, type, { plantId, subject, body, key });
  if (!to.size) {
    if ((type === 'trainingAssigned' || type.startsWith('trainingRequest')) && key) { try { await db.doc(`notifications/${key.replace(/[\/\s]/g, '_')}`).create({ type, plantId: plantId || 'ALL', to: [], subject, status: 'Skipped', error: type === 'trainingAssigned' ? 'No e-mail address found for the employee (add it in Employees → Email, or link a login with an e-mail).' : 'No active user with an e-mail address for this event (check User Management).', createdAt: FV.serverTimestamp() }); } catch (x) { /* already logged */ } }
    return skip('No active user with an e-mail address was found (check User Management).');
  }
  (S.notif.ccEmails || '').split(',').map(s => s.trim()).filter(emailOk).forEach(e => to.add(e));
  const doc = { type, plantId: plantId || 'ALL', to: [...to], subject, body: wrap(subject, body, type, S.general?.appUrl || APP_URL), status: 'Queued', createdAt: FV.serverTimestamp() };
  const ref = key ? db.doc(`notifications/${key.replace(/[\/\s]/g, '_')}`) : null;
  if (now) return sendNow(ref, doc);
  try { ref ? await ref.create(doc) : await db.collection('notifications').add(doc); return true; }
  catch (e) { if (e.code === 6 || /ALREADY_EXISTS/.test(e.message)) return false; throw e; }
}
/** only one sender may take a queued e-mail (the direct send and the Firestore trigger can both see it) */
const claim = ref => db.runTransaction(async tx => {
  const s = await tx.get(ref); if (!s.exists || ['Sent', 'Sending'].includes(s.data().status)) return false;
  tx.update(ref, { status: 'Sending' }); return true;
});
/** send inside the request (like the test e-mail), so it does not depend on the delivery trigger and the user sees the real result */
async function sendNow(ref, doc) {
  try { await ref.create({ ...doc, status: 'Sending' }); }
  catch (e) { if (!(e.code === 6 || /ALREADY_EXISTS/.test(e.message))) throw e; if (!(await claim(ref))) return { status: 'Sent', to: doc.to }; }
  try {
    const c = await mailCfg();
    await transportFor(c).sendMail({ from: fromOf(c), to: doc.to.join(','), subject: doc.subject, html: doc.body });
    await ref.update({ status: 'Sent', sentAt: FV.serverTimestamp() }); return { status: 'Sent', to: doc.to };
  } catch (e) {
    const error = String(e.message).slice(0, 300); console.warn('e-mail failed', doc.subject, error);
    await ref.update({ status: 'Failed', error }); return { status: 'Failed', to: doc.to, error };
  }
}
/** e-mail of an employee: the e-mail on the employee record, else the e-mail of the login linked to that employee */
async function empEmail(employeeId, e) {
  if (emailOk(e?.email)) return e.email;
  try { const q = await db.collection('users').where('employeeId', '==', employeeId).limit(1).get(); const m = q.docs[0]?.data()?.email; if (emailOk(m)) return m; } catch (x) { /* optional */ }
  return '';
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
  return { user: c.user || '', fromName: c.fromName || 'DOJO 2.0', hasPassword: !!c.pass, updatedAt: c.updatedAt?.toMillis?.() ?? null };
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
  if (d.type?.startsWith('trainingRequest') && !(await claim(ev.data.ref))) return;
  try {
    const c = await mailCfg();
    await transportFor(c).sendMail({ from: fromOf(c), to: d.to.join(','), subject: d.subject, html: d.body });
    await ev.data.ref.update({ status: 'Sent', sentAt: FV.serverTimestamp() });
  } catch (e) { await ev.data.ref.update({ status: 'Failed', error: String(e.message).slice(0, 300) }); }
});

/** sends immediately so the Super Admin sees the real Gmail error (wrong password, 2-step verification off, …) */
exports.sendTestNotification = onCall(async req => {
  const me = await caller(req, ['superAdmin']);
  const rec = { type: 'test', plantId: 'ALL', to: [me.email], subject: 'DOJO 2.0 test notification', body: wrap('Test e-mail', '<p>Hello ' + (me.name || '') + ',</p><p><b>Gmail integration is working.</b> Notifications from DOJO 2.0 will now be delivered from this address.</p><ul><li>New training assigned</li><li>Reminders and overdue alerts</li><li>Certificates issued</li></ul>', 'test'), createdAt: FV.serverTimestamp() };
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
    if (!roleOk(d.role)) throw deny('Role not permitted'); if (!d.name || !emailOk(d.email)) throw bad('Valid name and email required'); if (!d.password || d.password.length < 6) throw bad('Password must be at least 6 characters');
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
    if (String(d.employeeCode || '').trim()) upd.employeeId = await link(plantId, d.employeeCode);     // blank = keep the existing link (never silently unlink a login)
    await ref.update(upd); await audit(me, 'USER', 'users', d.uid, `updated ${u.email}`, plantId); return { ok: true };
  }
  if (d.action === 'setActive') {
    if (d.uid === me.uid) throw bad('You cannot deactivate yourself'); const { ref, u } = await target();
    await auth.updateUser(d.uid, { disabled: !d.active }); if (!d.active) await auth.revokeRefreshTokens(d.uid);
    await ref.update({ active: !!d.active, updatedAt: FV.serverTimestamp(), updatedBy: me.uid }); await audit(me, 'USER', 'users', d.uid, `${d.active ? 'activated' : 'deactivated'} ${u.email}`, u.plantId); return { ok: true };
  }
  if (d.action === 'resetPassword') { const { u } = await target(); return { link: await auth.generatePasswordResetLink(u.email) }; }
  if (d.action === 'delete') {                       // Super Admin only – removes the sign-in account and the user profile (the employee record is kept)
    if (!isSuper) throw deny('Only the Super Admin can delete users'); if (d.uid === me.uid) throw bad('You cannot delete your own account');
    const { ref, u } = await target();
    try { await auth.deleteUser(d.uid); } catch (e) { if (e.code !== 'auth/user-not-found') throw bad(e.message); }
    await ref.delete(); await audit(me, 'USER', 'users', d.uid, `deleted ${u.role} ${u.email}`, u.plantId); return { ok: true };
  }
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
const masterList = async () => (await db.collection('masters').get()).docs.map(d => d.data());
const groupFor = (emp, masters, S) => L.groupOf(emp.category, masters, S?.general?.operatorKeyword || 'operator');
/** removes auto-generated, untouched assignments that no longer apply (topic deleted / re-mapped, employee moved section or category) */
async function prune(docs, stillApplies) {
  const dead = docs.filter(d => d.data().source === 'auto-new-joiner' && L.untouched(d.data()) && !stillApplies(d.data()));
  await commit(dead.map(d => b => b.delete(d.ref))); return dead.length;
}
async function ensureNewJoiner(emp, mods, group) {
  const list = [...mods.values()].filter(m => L.moduleApplies(m, emp, group)); if (!list.length) return 0;
  const refs = list.map(m => db.doc(`trainingAssignments/${emp.id}__${m.id}`)), snaps = await db.getAll(...refs); const ops = [];
  snaps.forEach((s, i) => { if (s.exists) return; const m = list[i];
    ops.push(b => b.set(refs[i], { plantId: emp.plantId, employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, departmentId: emp.departmentId, sectionId: emp.sectionId || '', moduleId: m.id, moduleName: m.name, categoryId: m.categoryId || '', type: 'newJoiner', stage: group === 'Associate' ? m.stage || 'S1' : '',
      status: 'Pending', dueDate: L.dueDateFor(emp, m), attempts: 0, assessmentRequired: !!m.assessmentRequired, trainerName: emp.trainerName || '', source: 'auto-new-joiner', createdAt: FV.serverTimestamp(), createdBy: 'system', updatedAt: FV.serverTimestamp() })); });
  await commit(ops); return ops.length;
}
exports.generateNewJoinerTraining = onCall(async req => {
  const me = await caller(req, ['superAdmin', 'plantAdmin', 'trainer']), d = req.data || {}, S = await settings(), mods = await moduleMap(); let emps = [];
  if (d.employeeId) { const s = await db.doc(`employees/${d.employeeId}`).get(); if (!s.exists) throw bad('Employee not found'); if (!samePlant(me, s.data().plantId)) throw deny(); emps = [{ id: s.id, ...s.data() }]; }
  else { const plant = me.role === 'superAdmin' ? d.plantId : me.plantId; const q = plant ? db.collection('employees').where('plantId', '==', plant) : db.collection('employees'); emps = (await q.get()).docs.map(x => ({ id: x.id, ...x.data() })).filter(e => L.isNewJoiner(e, S.general.newJoinerWindowDays)); }
  const masters = await masterList(); let created = 0;
  for (const e of emps) {
    const group = groupFor(e, masters, S);
    await prune((await db.collection('trainingAssignments').where('employeeId', '==', e.id).get()).docs, a => mods.has(a.moduleId) && L.moduleApplies(mods.get(a.moduleId), e, group));
    created += await ensureNewJoiner(e, mods, group);
  }
  await audit(me, 'CREATE', 'trainingAssignments', '', `new-joiner generation: ${created} for ${emps.length} employee(s)`); return { created, employees: emps.length };
});
exports.onEmployeeCreated = onDocumentCreated('employees/{id}', async ev => {
  if (ev.data.data().isDemo) return;                                              // seeded demo employees already come with their assignments
  const emp = { id: ev.params.id, ...ev.data.data() }, S = await settings(); let n = 0;
  if (L.isNewJoiner(emp, S.general.newJoinerWindowDays)) n = await ensureNewJoiner(emp, await moduleMap(), groupFor(emp, await masterList(), S));
  await notify(S, 'newEmployee', { plantId: emp.plantId, departmentId: emp.departmentId, subject: `New employee added: ${emp.code} ${emp.name}`, body: `<p><b>${emp.name}</b> (${emp.code}) joined on ${emp.doj}.</p><p>${n} new-joiner training assignment(s) were generated automatically.</p>`, key: `newEmp_${emp.id}`, onlyRoles: ['plantAdmin', 'deptHead', 'superAdmin'] });
  if (n) await notify(S, 'trainingAssigned', { plantId: emp.plantId, employeeId: emp.id, employeeEmail: emp.email, subject: 'Your induction & new-joiner training plan', body: `<p>Welcome ${emp.name}! ${n} training modules have been scheduled for you. Sign in to DOJO 2.0 to view your calendar and due dates.</p>`, key: `welcome_${emp.id}`, onlyRoles: ['employee'] });
});

// ---------------------------------------------------------------- keep assignments in step with edits and deletes
exports.onModuleChanged = onDocumentWritten('trainingModules/{id}', async ev => {
  const before = ev.data.before.exists ? ev.data.before.data() : null, after = ev.data.after.exists ? ev.data.after.data() : null;
  if (!before || before.isDemo || after?.isDemo) return;                          // a new topic is assigned by "Generate training"
  const id = ev.params.id, docs = (await db.collection('trainingAssignments').where('moduleId', '==', id).get()).docs;
  if (!after) { await commit(docs.filter(d => L.untouched(d.data())).map(d => b => b.delete(d.ref))); return; }   // history is kept
  const changed = keys => keys.some(k => (before[k] ?? '') !== (after[k] ?? ''));
  let gone = new Set();
  if (changed(['sectionId', 'departmentId', 'audience', 'newJoinerApplies', 'plantId', 'active'])) {
    const S = await settings(), masters = await masterList(), mod = { id, ...after };
    const emps = (await db.collection('employees').where('status', '==', 'Active').get()).docs.map(x => ({ id: x.id, ...x.data() }));
    const byId = new Map(emps.map(e => [e.id, e]));
    const stale = docs.filter(d => { const a = d.data(), e = byId.get(a.employeeId); return a.source === 'auto-new-joiner' && L.untouched(a) && (!e || !L.moduleApplies(mod, e, groupFor(e, masters, S))); });
    gone = new Set(stale.map(d => d.id)); await commit(stale.map(d => b => b.delete(d.ref)));
    for (const e of emps) if (!e.isDemo && L.isNewJoiner(e, S.general.newJoinerWindowDays)) await ensureNewJoiner(e, new Map([[id, mod]]), groupFor(e, masters, S));
  }
  if (changed(['name', 'stage', 'categoryId', 'assessmentRequired', 'dueAfterDays'])) {
    const emp = new Map();
    const open = docs.filter(d => !gone.has(d.id) && L.OPEN.includes(d.data().status));
    if (changed(['dueAfterDays'])) for (const d of open) { const k = d.data().employeeId; if (!emp.has(k)) emp.set(k, (await db.doc(`employees/${k}`).get()).data()); }
    await commit(open.map(d => b => {
      const a = d.data(), up = { moduleName: after.name, categoryId: after.categoryId || '', assessmentRequired: !!after.assessmentRequired, updatedAt: FV.serverTimestamp() };
      if (a.type === 'newJoiner' && a.stage) up.stage = after.stage || 'S1';        // STAMAN assignments carry no stage
      const e = emp.get(a.employeeId); if (e?.doj && a.source === 'auto-new-joiner' && L.untouched(a)) up.dueDate = L.dueDateFor(e, after);
      b.update(d.ref, up);
    }));
  }
});
exports.onEmployeeChanged = onDocumentUpdated('employees/{id}', async ev => {
  const before = ev.data.before.data(), emp = { id: ev.params.id, ...ev.data.after.data() };
  if (emp.isDemo || before.plantId !== emp.plantId || !['category', 'departmentId', 'sectionId', 'doj'].some(k => (before[k] ?? '') !== (emp[k] ?? ''))) return;
  const S = await settings(), mods = await moduleMap(), group = groupFor(emp, await masterList(), S);
  await prune((await db.collection('trainingAssignments').where('employeeId', '==', emp.id).get()).docs, a => mods.has(a.moduleId) && L.moduleApplies(mods.get(a.moduleId), emp, group));
  if (L.isNewJoiner(emp, S.general.newJoinerWindowDays)) await ensureNewJoiner(emp, mods, group);
});
exports.onEmployeeDeleted = onDocumentDeleted('employees/{id}', async ev => {
  const docs = (await db.collection('trainingAssignments').where('employeeId', '==', ev.params.id).get()).docs;
  await commit(docs.filter(d => L.untouched(d.data())).map(d => b => b.delete(d.ref)));
});
exports.onAssessmentDeleted = onDocumentDeleted('assessments/{id}', async ev => { await db.doc(`assessmentKeys/${ev.params.id}`).delete(); });

// ---------------------------------------------------------------- attempt frequency (once a day / month …)
async function frequencyOf(emp, S) { return L.attemptEvery(emp?.category, await masterList(), S.general.operatorKeyword || 'operator'); }
const waitMsg = (name, every, date) => `${name}: only one attempt a ${every}. Next attempt from ${date.split('-').reverse().join('-')}`;

// ---------------------------------------------------------------- qualification order: S1 → S4 (Associates), Step 1, 2, 3 … (STAMAN)
/** ids of the training modules that have a usable online exam */
const examModules = list => new Set(list.filter(x => x.active !== false && x.method === 'MCQ (online)' && x.questions?.length).map(x => x.moduleId));
const assessmentList = async () => (await db.collection('assessments').get()).docs.map(d => ({ id: d.id, ...d.data() }));
const assignmentsOf = async employeeId => (await db.collection('trainingAssignments').where('employeeId', '==', employeeId).get()).docs.map(d => ({ id: d.id, ...d.data() }));
const lockedMsg = (order, lowest, group) => `${L.orderCode(order, group)} is locked – first qualify all ${L.orderCode(lowest, group)} topics`;
/** lowest stage (Associate) or step (STAMAN) the employee still has to qualify */
async function pendingOrder(emp, mine, mods, exams, group, S) {
  const todo = emp ? L.notYetAssigned([...mods.values()], mine, emp, group, L.addDays(L.today(), -S.general.newJoinerWindowDays)) : [];
  return L.lowestPending([...mine, ...todo], Object.fromEntries(mods), examModules(exams), group);
}
async function assertUnlocked(asg) {
  const map = await moduleMap(), mods = Object.fromEntries(map), e = await db.doc(`employees/${asg.employeeId}`).get(), S = await settings();
  const emp = e.exists ? { id: e.id, ...e.data() } : null, group = groupFor(emp || {}, await masterList(), S);
  const order = L.orderOf(asg, mods, group), lowest = await pendingOrder(emp, await assignmentsOf(asg.employeeId), map, await assessmentList(), group, S);
  if (L.isLocked(order, lowest)) throw bad(lockedMsg(order, lowest, group));
}

// ---------------------------------------------------------------- grading / completion
/** trainer of an assignment: its own trainer, else the plan's, else the employee's assigned trainer */
async function trainerFor(a) {
  let t = a.trainerName || ''; try { if (!t && a.planId) t = (await db.doc(`trainingPlans/${a.planId}`).get()).data()?.trainerName || ''; if (!t) t = (await db.doc(`employees/${a.employeeId}`).get()).data()?.trainerName || ''; } catch (e) { /* optional */ }
  return t;
}
async function issueCertificate(a, mod, pct, passPct) {
  // Exams taken after reading Library material (assignment carries materialId) are issued automatically – no admin approval step.
  const auto = !!(a.materialId || a.ackAt);           // material was read online first (assigned from Library, or linked to the module)
  if (!mod?.certificate && !auto) return;
  const trainerName = await trainerFor(a);
  const base = { trainerName, plantId: a.plantId, employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, departmentId: a.departmentId, assignmentId: a.id, moduleId: a.moduleId, moduleName: a.moduleName, score: pct ?? null, passPct: passPct ?? null, completedDate: L.today(), createdAt: FV.serverTimestamp() };
  if (auto) {
    const code = ((await db.doc(`plants/${a.plantId}`).get()).data() || {}).code || 'PL';
    Object.assign(base, { status: 'Issued', certNo: `${code}/${new Date().getFullYear()}/${Math.random().toString(36).slice(2, 8).toUpperCase()}`, approvedByName: 'Automatic (online exam passed)', issuedAt: FV.serverTimestamp() });
  } else Object.assign(base, { status: 'Pending Approval', certNo: '' });
  try { await db.doc(`certificates/${a.id}`).create(base); } catch (e) { if (e.code !== 6) throw e; return; }
  if (auto) { try { const S = await settings(), e = (await db.doc(`employees/${a.employeeId}`).get()).data() || {}; await notify(S, 'certificationCompleted', { plantId: a.plantId, employeeId: a.employeeId, employeeEmail: await empEmail(a.employeeId, e), subject: `Certificate issued: ${a.moduleName} – ${a.employeeName}`, body: `<p>Certificate <b>${base.certNo}</b> has been issued to ${a.employeeName} for <b>${a.moduleName}</b>. You can download it from My Training → Certificates.</p>`, key: `cert_${a.id}` }); } catch (x) { console.warn('certificate mail failed', x.message); } }
}
/** shared by online MCQ and staff-recorded assessments – transactional so attempts cannot be double-counted */
async function applyResult({ assignmentId, method, score, maxScore, assessmentId, passPct, assessor, remarks, requireEmployee }) {
  const aRef = db.doc(`trainingAssignments/${assignmentId}`), mods = await moduleMap(), S = await settings();
  const first = await aRef.get(); if (!first.exists) throw bad('Assignment not found');
  const empS = await db.doc(`employees/${first.data().employeeId}`).get(), every = await frequencyOf(empS.data(), S);
  let out;
  await db.runTransaction(async tx => {
    const s = await tx.get(aRef); if (!s.exists) throw bad('Assignment not found'); const a = { id: s.id, ...s.data() };
    if (requireEmployee && a.employeeId !== requireEmployee) throw deny('This assessment is not assigned to you');
    if (!L.OPEN.includes(a.status)) throw bad(`Assignment is ${a.status} – assessment not allowed`);
    const mod = mods.get(a.moduleId), max = Number(mod?.maxAttempts || S.general.maxAttempts), pp = mod?.passPct ?? passPct ?? S.general.defaultPassPct;     // Master Settings (training module) first
    const pct = maxScore ? Math.round(1000 * score / maxScore) / 10 : 0, st = L.nextState({ attempts: a.attempts || 0, maxAttempts: max, pct, passPct: pp });
    const wait = L.waitUntil(a, every, L.today()); if (wait) throw bad(waitMsg(a.moduleName, every, wait));
    const upd = { attempts: st.attempt, lastAttemptDate: L.today(), lastScore: pct, lastResult: st.result, status: st.status, updatedAt: FV.serverTimestamp(), updatedBy: assessor.uid };
    if (st.status === 'Completed') Object.assign(upd, { completedDate: L.today(), completedAt: FV.serverTimestamp(), completedBy: assessor.uid });
    tx.update(aRef, upd);
    tx.set(db.collection('assessmentResults').doc(), { plantId: a.plantId, assignmentId: a.id, assessmentId: assessmentId || '', employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, moduleId: a.moduleId, moduleName: a.moduleName, method, score, maxScore, pct, passPct: pp, result: st.result, attempt: st.attempt, date: L.today(), assessorId: assessor.uid, assessorName: assessor.name, remarks: remarks || '', createdAt: FV.serverTimestamp() });
    out = { pct, result: st.result, status: st.status, attempt: st.attempt, a, mod, pp, nextAttempt: st.status === 'Reassessment Required' ? L.nextAttemptDate(L.today(), every) : '' };
  });
  if (out.status === 'Completed') await issueCertificate(out.a, out.mod, out.pct, out.pp);
  return { pct: out.pct, result: out.result, status: out.status, attempt: out.attempt, nextAttempt: out.nextAttempt };
}
exports.submitAssessment = onCall(async req => {
  const me = await caller(req, ['employee']), { assignmentId, assessmentId, answers } = req.data || {};
  if (!me.employeeId) throw deny('Your login is not linked to an employee'); if (!assignmentId || !assessmentId) throw bad('Missing assessment');
  const [as, key, a] = await Promise.all([db.doc(`assessments/${assessmentId}`).get(), db.doc(`assessmentKeys/${assessmentId}`).get(), db.doc(`trainingAssignments/${assignmentId}`).get()]);
  if (!as.exists || !key.exists || !a.exists) throw bad('Assessment not available'); const A = as.data(), asg = a.data();
  if (A.active === false || A.method !== 'MCQ (online)' || A.moduleId !== asg.moduleId || ![asg.plantId, 'ALL'].includes(A.plantId)) throw deny('This assessment does not apply to this training');
  await assertUnlocked(asg);
  const g = L.gradeMcq(A.questions || [], answers || {}, key.data().answers || {});
  return applyResult({ assignmentId, method: 'MCQ', score: g.got, maxScore: g.max, assessmentId, passPct: A.passPct, assessor: { uid: me.uid, name: 'System (online MCQ)' }, requireEmployee: me.employeeId });
});
const TRAINING_STAFF = ['superAdmin', 'plantAdmin', 'trainer'];   // a Department Head does not grade or complete trainings
exports.recordAssessment = onCall(async req => {
  const me = await caller(req, TRAINING_STAFF), d = req.data || {}, score = Number(d.score), max = Number(d.maxScore);
  if (!(max > 0) || !(score >= 0) || score > max) throw bad('Score must be between 0 and the maximum score');
  const a = await db.doc(`trainingAssignments/${d.assignmentId}`).get(); if (!a.exists) throw bad('Assignment not found'); if (!samePlant(me, a.data().plantId)) throw deny();
  await assertUnlocked(a.data());
  const r = await applyResult({ assignmentId: d.assignmentId, method: d.method || 'Practical Examination', score, maxScore: max, assessor: me, remarks: d.remarks });
  await audit(me, 'ASSESSMENT', 'trainingAssignments', d.assignmentId, `${d.method} ${r.pct}% ${r.result}`, a.data().plantId); return r;
});
exports.completeAssignments = onCall(async req => {
  const me = await caller(req, TRAINING_STAFF), ids = (req.data?.ids || []).slice(0, 400), date = req.data?.completedDate || L.today();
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
  if (ev.data.data().isDemo) return;
  const a = { id: ev.params.id, ...ev.data.data() }; if (a.type === 'newJoiner' || a.source === 'refresher') return;          // new joiners get one summary mail instead
  const S = await settings(), e = (await db.doc(`employees/${a.employeeId}`).get()).data() || {};
  await notify(S, 'trainingAssigned', { plantId: a.plantId, employeeId: a.employeeId, employeeEmail: await empEmail(a.employeeId, e), subject: `New training assigned: ${a.moduleName}`, body: `<p>Hello ${a.employeeName},</p><p><b>${a.moduleName}</b> has been assigned to you. Due date: <b>${a.dueDate}</b>.</p>`, key: `assigned_${a.id}`, onlyRoles: ['employee'] });
});
exports.onAssignmentUpdated = onDocumentUpdated('trainingAssignments/{id}', async ev => {
  const b = ev.data.before.data(), a = { id: ev.params.id, ...ev.data.after.data() }; if (b.status === a.status || !['Reassessment Required', 'Failed'].includes(a.status)) return;
  const S = await settings(), e = (await db.doc(`employees/${a.employeeId}`).get()).data() || {};
  await notify(S, 'assessmentFailed', { plantId: a.plantId, departmentId: a.departmentId, employeeId: a.employeeId, employeeEmail: e.email, subject: `Assessment failed: ${a.moduleName} – ${a.employeeName}`, key: `fail_${a.id}_${a.attempts}`,
    body: `<p>${a.employeeName} (${a.employeeCode}) scored ${a.lastScore}% in <b>${a.moduleName}</b> (attempt ${a.attempts}).</p><p>${a.status === 'Failed' ? 'Maximum attempts reached – management action is required.' : 'A reassessment is required.'}</p>` });
});
exports.onCertificateUpdated = onDocumentUpdated('certificates/{id}', async ev => {
  const b = ev.data.before.data(), c = ev.data.after.data(); if (b.status === c.status || c.status !== 'Issued') return;
  const S = await settings(), e = (await db.doc(`employees/${c.employeeId}`).get()).data() || {};
  await notify(S, 'certificationCompleted', { plantId: c.plantId, employeeId: c.employeeId, employeeEmail: e.email, subject: `Certificate issued: ${c.moduleName} – ${c.employeeName}`, body: `<p>Certificate <b>${c.certNo}</b> has been issued to ${c.employeeName} for <b>${c.moduleName}</b>.</p>`, key: `cert_${ev.params.id}` });
});

// ---------------------------------------------------------------- training requests: Dept Head → Super Admin → Dept Head + Plant Admin
async function requestMailBody(r, lead, next) {
  const [deps, plant] = await Promise.all([Promise.all((r.departmentIds || [r.departmentId]).map(d => nameOf('departments', d))), nameOf('plants', r.plantId)]), dep = deps.filter(Boolean).join(', ');
  const rows = [['Program', r.title], ['Plant', plant], ['Department', dep], ['Proposed date', r.proposedDate], ['Organised by', r.agency], ['Venue', r.venue],
    ['Employees', (r.employees || []).map(e => `${e.name} (${e.code})`).join(', ')], ['Need / justification', r.justification], ['Requested by', r.requestedByName], ['Remarks', r.decisionRemarks]];
  return `<p>${escHtml(lead)}</p><ul>${rows.filter(x => x[1]).map(([k, v]) => `<li><b>${k}:</b> ${escHtml(v)}</li>`).join('')}</ul><p>${escHtml(next)}</p>`;
}
async function mailRaised(S, id, r, now) {
  return notify(S, 'trainingRequestRaised', { plantId: r.plantId, now, subject: `Training request awaiting approval: ${r.title}`, key: `trqNew_${id}`,
    body: await requestMailBody(r, `${r.requestedByName || 'A user'} has raised a training request.`, 'Open Training Request in DOJO 2.0 to approve or reject it.') });
}
/** approval / rejection → the person who raised it; approval also → the Plant Admin and the Department Heads concerned */
async function mailDecided(S, id, r, now) {
  const ok = r.status === 'Approved', u = r.requestedBy ? (await db.doc(`users/${r.requestedBy}`).get()).data() : null;
  const extraUsers = u && u.active ? [{ uid: r.requestedBy, email: u.email }] : [];
  if (ok) for (const dep of r.departmentIds || [r.departmentId]) if (dep) (await usersOf(r.plantId, 'deptHead', dep)).forEach(h => extraUsers.push({ uid: h.uid, email: h.email }));
  const cfg = noticeCfg(S, 'trainingRequestDecided');
  return notify(S, 'trainingRequestDecided', { plantId: r.plantId, now, extraUsers, onlyRoles: ok ? cfg.roles.filter(x => x !== 'deptHead') : [],   // heads are picked above, per department
    subject: `Training request ${r.status.toLowerCase()}: ${r.title}`, key: `trq${r.status}_${id}`,
    body: await requestMailBody(r, `${r.decidedByName || 'The Super Admin'} has ${r.status.toLowerCase()} this training request.`, ok ? 'The Plant Admin can now plan it under Training Request.' : 'Please see the remarks above.') });
}
/** a mail problem must never undo a saved request */
const tryMail = async fn => { try { return await fn(); } catch (e) { console.error('training request mail', e); return { status: 'Failed', to: [], error: String(e.message).slice(0, 200) }; } };

const REQUESTERS = ['superAdmin', 'plantAdmin', 'deptHead'];
/** Raise (or edit) a request. Who may pick whom: Super Admin → any plant, Plant Admin → own plant, Department Head → own department. */
exports.submitTrainingRequest = onCall(async req => {
  const me = await caller(req, REQUESTERS), { id, data = {} } = req.data || {};
  const txt = (k, n = 120) => String(data[k] ?? '').trim().slice(0, n);
  const f = { title: txt('title'), agency: txt('agency'), venue: txt('venue'), proposedDate: txt('proposedDate', 10), fee: txt('fee'), justification: txt('justification', 1000) };
  if (!f.title) throw bad('Enter the program / topic.'); if (!/^\d{4}-\d{2}-\d{2}$/.test(f.proposedDate)) throw bad('Enter the proposed date.');
  if (f.proposedDate < L.today()) throw bad('The proposed date cannot be in the past.'); if (!f.justification) throw bad('Enter the need / justification.');
  const ids = [...new Set((data.employeeIds || []).map(String))];
  if (!ids.length || ids.some(x => !x || x.includes('/'))) throw bad('Select at least one employee.'); if (ids.length > 500) throw bad('Select at most 500 employees per request.');
  if (me.role === 'deptHead' && !me.departmentId) throw bad('Your login has no department. Ask the Plant Admin to set it in User Management.');
  const emps = (await db.getAll(...ids.map(x => db.doc(`employees/${x}`)))).map(s => (s.exists ? { ...s.data(), id: s.id } : null));
  if (emps.some(e => !e || (e.status || 'Active') !== 'Active')) throw bad('One of the selected employees is not active any more – reload and select again.');
  if (emps.some(e => !samePlant(me, e.plantId))) throw deny('You can only request training for employees of your own plant.');
  if (me.role === 'deptHead' && emps.some(e => e.departmentId !== me.departmentId)) throw deny('You can only request training for employees of your own department.');
  const byPlant = new Map(); emps.forEach(e => (byPlant.get(e.plantId) || byPlant.set(e.plantId, []).get(e.plantId)).push(e));
  const fields = list => { const deps = [...new Set(list.map(e => e.departmentId || ''))]; return { ...f, departmentId: deps.length === 1 ? deps[0] : '', departmentIds: deps.filter(Boolean), employeeIds: list.map(e => e.id), employees: list.map(e => ({ id: e.id, code: e.code, name: e.name })) }; };
  const stamp = { updatedAt: FV.serverTimestamp(), updatedBy: me.uid }, S = await settings();

  if (id) {
    const ref = db.doc(`trainingRequests/${id}`);
    await db.runTransaction(async tx => {
      const s = await tx.get(ref); if (!s.exists) throw bad('Request not found'); const r = s.data();
      if (r.status !== 'Pending Approval') throw bad('Only a request awaiting approval can be edited.');
      if (!(r.requestedBy === me.uid || (me.role === 'deptHead' && r.plantId === me.plantId && r.departmentId === me.departmentId))) throw deny();
      if (byPlant.size !== 1 || !byPlant.has(r.plantId)) throw bad('A request stays with its plant – raise a new request for another plant.');
      tx.update(ref, { ...fields(emps), ...stamp });
    });
    await audit(me, 'UPDATE', 'trainingRequests', id, f.title); return { count: 1, mail: [] };
  }
  const auto = me.role === 'superAdmin', mail = [];                             // the Super Admin is the approver, so his own request is approved at once
  for (const [plantId, list] of byPlant) {
    const ref = db.collection('trainingRequests').doc(), name = me.name || me.email || '';
    const r = { ...fields(list), plantId, status: auto ? 'Approved' : 'Pending Approval', requestedBy: me.uid, requestedByName: name, requestedByRole: me.role, requestedDate: L.today(),
      ...(auto ? { decidedBy: me.uid, decidedByName: name, decidedDate: L.today(), decisionRemarks: '' } : {}) };
    await ref.set({ ...r, createdAt: FV.serverTimestamp(), createdBy: me.uid, ...stamp });
    await audit(me, 'CREATE', 'trainingRequests', ref.id, f.title, plantId);
    mail.push(await tryMail(() => (auto ? mailDecided(S, ref.id, r, true) : mailRaised(S, ref.id, r, true))));
  }
  return { count: byPlant.size, mail };
});
exports.decideTrainingRequest = onCall(async req => {
  const me = await caller(req, ['superAdmin']), { id, approve, remarks } = req.data || {}, note = String(remarks || '').trim().slice(0, 500);
  if (!id || String(id).includes('/')) throw bad('Request not found'); if (!approve && !note) throw bad('Enter the reason for rejection.');
  const ref = db.doc(`trainingRequests/${id}`), upd = { status: approve ? 'Approved' : 'Rejected', decisionRemarks: note, decidedBy: me.uid, decidedByName: me.name || me.email || '', decidedDate: L.today() };
  let r;
  await db.runTransaction(async tx => {
    const s = await tx.get(ref); if (!s.exists) throw bad('Request not found');
    if (s.data().status !== 'Pending Approval') throw bad('This request has already been decided – reload the page.');
    r = { ...s.data(), ...upd }; tx.update(ref, { ...upd, updatedAt: FV.serverTimestamp(), updatedBy: me.uid });
  });
  await audit(me, 'UPDATE', 'trainingRequests', id, `${upd.status}: ${r.title}`, r.plantId);
  return { mail: [await tryMail(async () => mailDecided(await settings(), id, r, true))] };
});
// backstop: the callables above send the mail themselves; the same key means these never send it twice
exports.onTrainingRequestCreated = onDocumentCreated('trainingRequests/{id}', async ev => {
  const r = ev.data.data(); if (r.isDemo || r.status !== 'Pending Approval') return;
  await mailRaised(await settings(), ev.params.id, r);
});
exports.onTrainingRequestUpdated = onDocumentUpdated('trainingRequests/{id}', async ev => {
  const b = ev.data.before.data(), r = ev.data.after.data(); if (r.isDemo || b.status === r.status || !['Approved', 'Rejected'].includes(r.status)) return;
  await mailDecided(await settings(), ev.params.id, r);
});

// ---------------------------------------------------------------- demo data (Super Admin only)
// Seeds two demo plants with ~2,000 linked records so every tab can be tried out, and removes them again.
// Everything is tagged (isDemo:true, ids "demo_…", plantId "demo_p1"/"demo_p2"); clearing deletes ONLY records carrying that tag or sitting in a demo plant.
// Logins (Auth users) are never created or deleted here; e-mails are never sent for demo plants (see notify()).
async function demoRefs() {
  const refs = new Map(), plants = DEMO.DEMO_PLANTS;
  await Promise.all(DEMO.CLEAR_COLLECTIONS.flatMap(c => [
    db.collection(c).where('isDemo', '==', true).select().get().then(s => s.docs.forEach(d => refs.set(d.ref.path, { ref: d.ref, col: c, isDemo: true }))),
    db.collection(c).where('plantId', 'in', plants).select().get().then(s => s.docs.forEach(d => { if (!refs.has(d.ref.path)) refs.set(d.ref.path, { ref: d.ref, col: c }); }))
  ]));
  const pl = await db.getAll(...plants.map(id => db.doc(`plants/${id}`)));
  pl.forEach(s => { if (s.exists) refs.set(s.ref.path, { ref: s.ref, col: 'plants' }); });
  return [...refs.values()];
}
const tally = list => list.reduce((m, x) => (m[x.col] = (m[x.col] || 0) + 1, m), {});
exports.demoDataStatus = onCall(async req => {
  await caller(req, ['superAdmin']);
  const list = await demoRefs(), users = (await db.collection('users').where('plantId', 'in', DEMO.DEMO_PLANTS).select().get()).size;
  return { total: list.length, byCollection: tally(list), plants: list.filter(x => x.col === 'plants').length, usersInDemoPlants: users };
});
exports.seedDemoData = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async req => {
  const me = await caller(req, ['superAdmin']), batch = `demo_${Date.now().toString(36)}`;
  const docs = DEMO.build({ today: L.today(), batch, ts: FV.serverTimestamp() });
  const old = (await demoRefs()).filter(x => x.isDemo);                          // a refresh starts clean: earlier demo records go, anything typed into the demo plants stays
  for (let i = 0; i < old.length; i += 400) { const b = db.batch(); old.slice(i, i + 400).forEach(x => b.delete(x.ref)); await b.commit(); }
  const named = new Set((await db.collection('masters').get()).docs.map(d => `${d.data().type}|${String(d.data().name || '').toLowerCase()}`));
  for (const [id, data] of DEMO.DEFAULT_MASTERS) { if (named.has(`${data.type}|${String(data.name).toLowerCase()}`)) continue;     // never a second copy of your own category
    const r = db.doc(`masters/${id}`); if (!(await r.get()).exists) await r.set({ ...data, plantId: 'ALL', active: true, createdAt: FV.serverTimestamp(), createdBy: me.uid }); }   // drop-down lists, added only if missing
  for (let i = 0; i < docs.length; i += 400) { const b = db.batch(); docs.slice(i, i + 400).forEach(d => b.set(db.doc(`${d.col}/${d.id}`), d.data)); await b.commit(); }
  await audit(me, 'DEMO', 'demoData', batch, `demo data added: ${docs.length} records in ${DEMO.DEMO_PLANTS.length} demo plants`, 'ALL');
  return { written: docs.length, byCollection: tally(docs), plants: DEMO.PLANTS.map(p => p.name) };
});
exports.clearDemoData = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async req => {
  const me = await caller(req, ['superAdmin']), list = await demoRefs();
  for (let i = 0; i < list.length; i += 400) { const b = db.batch(); list.slice(i, i + 400).forEach(x => b.delete(x.ref)); await b.commit(); }
  await audit(me, 'DEMO', 'demoData', '', `demo data deleted: ${list.length} records`, 'ALL');
  return { deleted: list.length, byCollection: tally(list) };
});

// ---------------------------------------------------------------- start afresh (Super Admin only) – see reset.js
exports.resetAppStatus = onCall({ timeoutSeconds: 120 }, async req => { await caller(req, ['superAdmin']); return RESET.status(db); });
exports.resetAppData = onCall({ timeoutSeconds: 540, memory: '512MiB' }, async req => {
  const me = await caller(req, ['superAdmin']), { mode, logins, confirm } = req.data || {};
  if (confirm !== 'DELETE') throw bad('Type DELETE to confirm');
  if (!['records', 'all'].includes(mode)) throw bad('Choose what to delete');
  const r = await RESET.run({ db, auth: admin.auth(), bucket: admin.storage().bucket(), mode, logins: logins === true });
  await audit(me, 'DELETE', 'appData', mode, `app reset (${mode}): ${r.deleted} records, ${r.logins} logins, ${r.files} files`, 'ALL');
  return r;
});

// ---------------------------------------------------------------- daily scheduled job
// ---------------------------------------------------------------- public (no sign-in) exam + Top Management view
// These callables are reachable without login on purpose; they only ever return what the exam / summary needs and the Super Admin can switch each off
// (Master Settings → Branding & public access).
const IST = v => (v ? new Date(`${v}:00+05:30`) : null);            // "2026-12-20T09:30" is entered and read as Indian time
const pubOn = async key => ((await db.doc('systemSettings/public').get()).data() || {})[key] !== false;
const upCode = c => String(c || '').trim().toUpperCase();
const GRACE_MS = 45000;                                              // network delay allowed after the timer ends

// ---------------------------------------------------------------- session PIN: shown by the supervisor, needed for exam / attendance without sign-in
const PIN_MAX_FAILS = 30, PIN_LOCK_MS = 10 * 60000;               // 30 wrong PINs in 10 minutes blocks that exam / training until the window ends or a new PIN is made
const pinRef = (kind, id) => db.doc(`sessionPins/${kind}__${id}`);   // no Firestore rule matches this collection, so browsers cannot read it
const livePins = d => Object.entries(d?.pins || {}).filter(([, p]) => p.expiresAt > Date.now());
/** the signed-in DOJO user, or null. A Firebase sign-in without an active DOJO user counts as "not signed in". */
async function dojoUser(req) {
  if (!req.auth) return null;
  const u = (await db.doc(`users/${req.auth.uid}`).get()).data();
  return u && u.active === true ? u : null;
}
/** returns the plants whose live PIN matches; throws otherwise */
async function checkPin(kind, id, pin) {
  pin = String(pin || '').trim(); const ref = pinRef(kind, id), d = (await ref.get()).data(), live = livePins(d);
  if (!live.length) throw bad('The session is not open. Please ask your supervisor for the PIN.');
  if ((d.fails || 0) >= PIN_MAX_FAILS && Date.now() - d.failFrom < PIN_LOCK_MS) throw bad('Too many wrong PIN attempts. Please ask your supervisor for a new PIN.');
  if (!pin) throw bad('Enter the session PIN shown by your supervisor');
  const keys = live.filter(([, p]) => p.pin === pin).map(([k]) => k);
  if (keys.length) return keys;
  await db.runTransaction(async tx => {
    const x = (await tx.get(ref)).data() || {}, fresh = Date.now() - (x.failFrom || 0) >= PIN_LOCK_MS;
    tx.update(ref, { fails: fresh ? 1 : (x.fails || 0) + 1, failFrom: fresh ? Date.now() : x.failFrom });
  });
  throw bad('Wrong session PIN');
}
/** staff: read, create or end the PIN of an exam (kind "exam") or a training attendance (kind "att") */
exports.sessionPin = onCall(async req => {
  const me = await caller(req, STAFF), { kind, id, action = 'get', hours } = req.data || {};
  if (!['exam', 'att'].includes(kind) || !id || String(id).includes('/') || !['get', 'new', 'end'].includes(action)) throw bad('Invalid request');
  const combo = kind === 'exam' ? parseCombo(id) : null; let plantId;
  if (combo) { if (!combo.stage || !combo.plantId) throw bad('Invalid request'); plantId = combo.plantId; }
  else {
    const s = await db.doc(`${kind === 'exam' ? 'assessments' : 'trainingPlans'}/${id}`).get(); if (!s.exists) throw bad(kind === 'exam' ? 'Exam not found' : 'Training not found');
    plantId = s.data().plantId || 'ALL';
  }
  if (plantId !== 'ALL' && !samePlant(me, plantId)) throw deny();
  const key = plantId !== 'ALL' ? plantId : me.role === 'superAdmin' ? 'ALL' : me.plantId;   // a shared exam keeps one PIN per plant
  if (!key) throw deny();
  const ref = pinRef(kind, id), d = (await ref.get()).data() || {}, pins = Object.fromEntries(livePins(d));
  if (action === 'get') return { pin: pins[key]?.pin || '', expiresAt: pins[key]?.expiresAt || 0 };
  if (action === 'new') {
    const h = Math.min(12, Math.max(1, Number(hours) || 2));
    pins[key] = { pin: String(require('crypto').randomInt(0, 1000000)).padStart(6, '0'), expiresAt: Date.now() + h * 3600000 };
  } else delete pins[key];
  await ref.set({ pins, fails: 0, failFrom: 0 });
  await audit(me, 'UPDATE', kind === 'exam' ? 'assessments' : 'trainingPlans', id, action === 'new' ? 'Session PIN created' : 'Session ended', plantId);
  return { pin: pins[key]?.pin || '', expiresAt: pins[key]?.expiresAt || 0 };
});

/** "combo~S1~<plantId>" = all pending topics of a stage (Dojo QR) · "combo~ids~<assignmentId>~…" = selected topics (signed-in only) */
function parseCombo(id) {
  if (!String(id || '').startsWith('combo~')) return null;
  const [, kind, ...rest] = String(id).split('~');
  if (kind === 'ids' && rest.length && rest.length <= 40 && rest.every(x => x && !x.includes('/'))) return { ids: [...new Set(rest)] };
  if (L.STAGES.includes(kind) && rest[0]) return { stage: kind, plantId: rest[0] };
  throw bad('This exam link is not valid');
}
const inWindow = (A, now = new Date()) => !(IST(A.startAt) && now < IST(A.startAt)) && !(IST(A.endAt) && now > IST(A.endAt));

/** → { emp, items: [{ A, asg, mod, maxAtt, passPct }], combo } – one item for an ordinary exam, several for a combined test */
async function examTarget(examId, code, req) {
  const user = await dojoUser(req);
  if (!user && !(await pubOn('exam'))) throw deny('Exams without sign-in are switched off by the administrator');
  code = upCode(code); if (!examId) throw bad('This exam link is not valid'); if (!code) throw bad('Enter your employee code');
  const combo = parseCombo(examId), usable = x => x.active !== false && x.method === 'MCQ (online)' && (x.questions || []).length;
  const all = await assessmentList(); let single = null;
  if (!combo) {
    single = all.find(x => x.id === examId); if (!single) throw bad('This exam link is not valid');
    if (!usable(single) || single.publicAccess === false) throw bad('This exam is not open');
    const now = new Date(), st = IST(single.startAt), en = IST(single.endAt);
    if (st && now < st) throw bad(`This exam opens on ${String(single.startAt).replace('T', ' at ')}`);
    if (en && now > en) throw bad('The time for this exam is over');
  }
  if (combo?.ids && !user) throw deny('Please sign in to take a test of selected topics');
  const pinPlants = user ? null : await checkPin('exam', examId, (req.data || {}).pin);
  let emp = null;
  const plant = combo ? combo.plantId : single.plantId !== 'ALL' ? single.plantId : '';
  if (combo?.ids) {
    const first = await db.doc(`trainingAssignments/${combo.ids[0]}`).get(); if (!first.exists) throw bad('This training is no longer assigned');
    const e = await db.doc(`employees/${first.data().employeeId}`).get(); if (e.exists && upCode(e.data().code) === code) emp = { id: e.id, ...e.data() };
  } else if (plant) { const e = await db.doc(`employees/${plant}__${code}`).get(); if (e.exists) emp = { id: e.id, ...e.data() }; }
  else { const q = await db.collection('employees').where('code', '==', code).get(); if (q.docs.length > 1) throw bad('This code exists in more than one plant – please contact your trainer'); if (q.docs.length === 1) emp = { id: q.docs[0].id, ...q.docs[0].data() }; }
  if (!emp || emp.status !== 'Active') throw bad('Employee code not found');
  if (user?.role === 'employee' && user.employeeId !== emp.id) throw deny('This employee code does not belong to your login');
  if (combo && user && !['superAdmin', 'employee'].includes(user.role) && user.plantId !== emp.plantId) throw deny('This employee belongs to another plant');
  if (pinPlants && !pinPlants.includes('ALL') && !pinPlants.includes(emp.plantId)) throw bad('This session PIN is for another plant');

  const mods = await moduleMap(), modObj = Object.fromEntries(mods), mine = await assignmentsOf(emp.id), S = await settings();
  const group = groupFor(emp, await masterList(), S);
  if (combo?.stage && group !== 'Associate') throw bad('The S1–S4 combined test is for Associates. STAMAN: please sign in and take your department topics from My Training.');
  const lowest = await pendingOrder(emp, mine, mods, all, group, S);
  const order = a => L.orderOf(a, modObj, group), locked = a => L.isLocked(order(a), lowest), lockMsg = a => lockedMsg(order(a), lowest, group);
  const every = await frequencyOf(emp, S), wait = a => L.waitUntil(a, every, L.today());
  const examFor = a => {
    const ok = x => usable(x) && inWindow(x) && [a.plantId, 'ALL'].includes(x.plantId) && (user || x.publicAccess !== false);
    return all.find(x => x.id === a.examId && ok(x)) || all.find(x => x.moduleId === a.moduleId && ok(x)) || null;
  };
  const item = (A, asg) => {
    const mod = mods.get(asg.moduleId);
    return { A, asg, mod, maxAtt: Number(mod?.maxAttempts || S.general.maxAttempts), passPct: mod?.passPct ?? A.passPct ?? S.general.defaultPassPct };
  };
  let items;
  if (!combo) {
    const own = mine.filter(a => a.moduleId === single.moduleId), asg = own.find(a => L.OPEN.includes(a.status));
    if (!asg) throw bad(own.some(a => a.status === 'Completed') ? 'You have already passed this exam' : own.some(a => a.status === 'Failed') ? 'You have used all attempts for this exam – please contact your trainer' : 'This exam is not assigned to you – please contact your trainer');
    if (locked(asg)) throw bad(lockMsg(asg));
    if (wait(asg)) throw bad(waitMsg(asg.moduleName, every, wait(asg)));
    items = [item(single, asg)];
  } else if (combo.ids) {
    items = combo.ids.map(id => {
      const asg = mine.find(a => a.id === id);
      if (!asg || !L.OPEN.includes(asg.status)) throw bad(`${asg?.moduleName || 'A selected topic'} is not pending any more – please refresh and select again`);
      if (locked(asg)) throw bad(lockMsg(asg));
      if (wait(asg)) throw bad(waitMsg(asg.moduleName, every, wait(asg)));
      const A = examFor(asg); if (!A) throw bad(`No question bank is open for ${asg.moduleName}`);
      return item(A, asg);
    });
  } else {
    const due = mine.filter(a => L.OPEN.includes(a.status) && L.stageOf(a, modObj) === combo.stage);
    if (due.length && locked(due[0])) throw bad(lockMsg(due[0]));
    const seen = new Set();
    const ready = due.filter(a => !wait(a));
    if (due.length && !ready.length) throw bad(waitMsg(`${combo.stage} topics`, every, due.map(wait).sort()[0]));
    items = ready.sort((a, b) => String(a.moduleName).localeCompare(String(b.moduleName))).filter(a => !seen.has(a.moduleId) && seen.add(a.moduleId)).map(a => ({ a, A: examFor(a) })).filter(x => x.A).map(x => item(x.A, x.a)).slice(0, 40);
    if (!items.length) throw bad(due.length ? `No question bank is open for your ${combo.stage} topics – please contact your trainer` : `You have no pending ${combo.stage} topics`);
  }
  return { emp, items, combo };
}
const nameOf = async (col, id) => (id ? (await db.doc(`${col}/${id}`).get()).data()?.name || '' : '');

const comboTitle = (combo, items) => combo.stage ? `Combined test – ${combo.stage}` : items.length === 1 ? items[0].asg.moduleName : `Combined test – ${items.length} topics`;
const comboMinutes = items => items.every(i => Number(i.A.timeLimitMin) > 0) ? items.reduce((t, i) => t + Number(i.A.timeLimitMin), 0) : 0;
const sameOr = (values, other) => values.every(v => v === values[0]) ? values[0] : other;

exports.examLookup = onCall(async req => {
  const { emp, items, combo } = await examTarget((req.data || {}).examId, (req.data || {}).code, req), { A, asg, maxAtt, passPct } = items[0];
  const [dep, des, pl] = await Promise.all([nameOf('departments', emp.departmentId), nameOf('designations', emp.designationId), nameOf('plants', emp.plantId)]);
  const employee = { name: emp.name, code: emp.code || upCode((req.data || {}).code), department: dep, designation: des, plant: pl, category: emp.category || '' };
  if (!combo) return { employee, exam: { title: A.title, instructions: A.instructions || '', passPct, timeLimitMin: Number(A.timeLimitMin) || 0, endAt: A.endAt || '', questionCount: A.questions.length, attempt: (asg.attempts || 0) + 1, maxAttempts: maxAtt, moduleName: asg.moduleName } };
  const common = sameOr(items.map(i => i.passPct), null);             // when pass marks differ, each topic shows its own
  return { employee, exam: { title: comboTitle(combo, items), combined: true, topics: items.map(i => i.asg.moduleName + (common == null ? ` (pass ${i.passPct}%)` : '')), moduleName: '',
    instructions: items.length > 1 ? 'Each topic is passed or failed on its own. Only failed topics need to be taken again.' : items[0].A.instructions || '',
    passPct: common, timeLimitMin: comboMinutes(items), endAt: items.map(i => i.A.endAt).filter(Boolean).sort()[0] || '',
    questionCount: items.reduce((t, i) => t + i.A.questions.length, 0) } };
});

/** question ids repeat across question banks, so a combined paper prefixes them with the topic number */
const qid = (combo, k, id) => combo ? `k${k}_${id}` : id;

exports.examStart = onCall(async req => {
  const examId = (req.data || {}).examId, { emp, items, combo } = await examTarget(examId, (req.data || {}).code, req), now = Date.now();
  const limit = (combo ? comboMinutes(items) : Number(items[0].A.timeLimitMin) || 0) * 60000, list = items.map(i => ({ assessmentId: i.A.id, assignmentId: i.asg.id }));
  const sig = l => l.map(x => `${x.assessmentId}:${x.assignmentId}`).join(',');
  const open = (await db.collection('examSessions').where('assignmentId', '==', list[0].assignmentId).get()).docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(x => !x.submitted && sig(x.items || [x]) === sig(list) && !!x.combined === !!combo && (!x.expiresAt || x.expiresAt + GRACE_MS > now)).sort((a, b) => b.startedAt - a.startedAt)[0];     // a page refresh resumes the same timer
  // choosing a different set of topics must not restart the clock of a paper that is still running
  const running = open || !limit ? [] : (await db.collection('examSessions').where('employeeId', '==', emp.id).get()).docs.map(d => d.data())
    .filter(x => !x.submitted && x.expiresAt > now && (x.items || [x]).some(y => list.some(z => z.assignmentId === y.assignmentId))).map(x => x.expiresAt);
  const ses = open || { id: db.collection('examSessions').doc().id, ...list[0], items: list, combined: !!combo, employeeId: emp.id, plantId: items[0].asg.plantId, startedAt: now, expiresAt: limit ? Math.min(now + limit, ...running) : 0, submitted: false };
  if (!open) { const { id, ...rest } = ses; await db.doc(`examSessions/${id}`).set({ ...rest, createdAt: FV.serverTimestamp() }); }
  return { sessionId: ses.id, now, expiresAt: ses.expiresAt || 0, questions: items.flatMap((i, k) => i.A.questions.map(q => ({ id: qid(combo, k, q.id), text: q.text, options: q.options, marks: q.marks || 1, tr: q.tr || {}, ...(combo ? { topic: i.asg.moduleName } : {}) }))) };
});

/** the trainee picked a local language during the exam: questions in that language (grading and results stay on the English master) */
exports.examTranslate = onCall(async req => {
  const { sessionId, lang } = req.data || {}; if (!sessionId || String(sessionId).includes('/')) throw bad('Exam session missing');
  if (!TR.LANGS.includes(lang)) throw bad('This language is not available');
  const ss = await db.doc(`examSessions/${sessionId}`).get(); if (!ss.exists) throw bad('Exam session not found');
  const ses = ss.data(); if (ses.submitted || (ses.expiresAt && Date.now() > ses.expiresAt + GRACE_MS)) throw bad('This exam is already closed');
  if (!req.auth && !(await pubOn('exam'))) throw deny('Exams without sign-in are switched off by the administrator');
  try {
    const tr = {};
    for (const [k, it] of (ses.items || [ses]).entries()) {
      const as = await db.doc(`assessments/${it.assessmentId}`).get(); if (!as.exists) throw new Error('Exam not available');
      const one = await TR.translateQuestions({ admin, db, assessmentId: it.assessmentId, questions: as.data().questions || [], lang });
      for (const [id, v] of Object.entries(one)) tr[qid(ses.combined, k, id)] = v;
    }
    return { tr };
  }
  catch (e) { console.error('examTranslate', e.message); throw new HttpsError('unavailable', 'Translation is not available right now'); }
});

exports.examSubmit = onCall(async req => {
  const { sessionId, answers } = req.data || {}; if (!sessionId) throw bad('Exam session missing');
  const sRef = db.doc(`examSessions/${sessionId}`), ss = await sRef.get(); if (!ss.exists) throw bad('Exam session not found');
  const ses = ss.data(); if (ses.submitted) throw bad('This exam was already submitted');
  if (!req.auth && !(await pubOn('exam'))) throw deny('Exams without sign-in are switched off by the administrator');
  if (ses.expiresAt && Date.now() > ses.expiresAt + GRACE_MS) { await sRef.update({ submitted: true, outcome: 'expired' }); throw bad('Time is over – your answers could not be accepted. Please contact your trainer.'); }
  const S = await settings(), every = await frequencyOf((await db.doc(`employees/${ses.employeeId}`).get()).data(), S);
  let blocked = '';
  const found = await Promise.all((ses.items || [ses]).map(async (it, k) => {
    const [as, key, asgS] = await Promise.all([db.doc(`assessments/${it.assessmentId}`).get(), db.doc(`assessmentKeys/${it.assessmentId}`).get(), db.doc(`trainingAssignments/${it.assignmentId}`).get()]);
    if (!as.exists || !key.exists || !asgS.exists || !L.OPEN.includes(asgS.data().status)) return null;     // topic deleted or closed while the test was running
    const wait = L.waitUntil(asgS.data(), every, L.today());
    if (wait) { blocked = waitMsg(asgS.data().moduleName, every, wait); return null; }
    return { k, assessmentId: it.assessmentId, A: as.data(), asg: { id: asgS.id, ...asgS.data() }, K: key.data().answers || {} };
  }));
  const items = found.filter(Boolean); if (!items.length) throw bad(blocked || 'Exam not available');
  await sRef.update({ submitted: true, outcome: 'graded', submittedAt: FV.serverTimestamp() });         // closed first: a double click cannot count two attempts
  const topics = [], certificates = [], review = [], mods = await moduleMap();
  for (const { k, assessmentId, A, asg, K } of items) {
    const own = Object.fromEntries((A.questions || []).map(q => [q.id, answers?.[qid(ses.combined, k, q.id)]]).filter(([, v]) => v !== undefined));
    const g = L.gradeMcq(A.questions || [], own, K);
    const r = await applyResult({ assignmentId: asg.id, method: 'MCQ', score: g.got, maxScore: g.max, assessmentId, passPct: A.passPct, assessor: { uid: 'public-exam', name: 'System (online MCQ, no sign-in)' } });
    const show = A.showResult !== false;
    topics.push({ name: asg.moduleName, show, ...(show ? { nextAttempt: r.nextAttempt, pct: r.pct, score: g.got, maxScore: g.max, result: r.result, status: r.status, attempt: r.attempt } : {}) });
    if (A.showAnswers === 'afterSubmit') review.push(...(A.questions || []).map(q => ({ id: qid(ses.combined, k, q.id), picked: own[q.id] ?? null, correct: Number(K[q.id]) })));
    const mod = mods.get(asg.moduleId);
    if (A.allowCertificate && show && r.result === 'Pass' && (mod?.certificate || asg.materialId || asg.ackAt)) {
      const [c, dep, pl] = await Promise.all([db.doc(`certificates/${asg.id}`).get(), nameOf('departments', asg.departmentId), nameOf('plants', asg.plantId)]);
      certificates.push({ id: asg.id, trainerName: await trainerFor(asg), passPct: mod?.passPct ?? A.passPct ?? null, employeeName: asg.employeeName, employeeCode: asg.employeeCode, departmentName: dep, plantName: pl, moduleName: asg.moduleName, score: r.pct, completedDate: L.today(), certNo: c.data()?.certNo || '', provisional: !c.data()?.certNo });
    }
  }
  const out = { submitted: true, showResult: topics.some(t => t.show) };
  if (review.length) out.review = review;
  if (!ses.combined) {
    const t = topics[0]; if (t.show) Object.assign(out, { nextAttempt: t.nextAttempt, pct: t.pct, score: t.score, maxScore: t.maxScore, result: t.result, status: t.status, attempt: t.attempt });
    if (certificates[0]) out.certificate = certificates[0];
    return out;
  }
  Object.assign(out, { combined: true, topics, certificates });
  if (topics.every(t => t.show)) {
    const score = topics.reduce((n, t) => n + t.score, 0), maxScore = topics.reduce((n, t) => n + t.maxScore, 0), pass = topics.every(t => t.result === 'Pass');
    Object.assign(out, { score, maxScore, pct: maxScore ? Math.round(1000 * score / maxScore) / 10 : 0, result: pass ? 'Pass' : 'Fail' });
  }
  return out;
});

/** public check behind the QR code on a certificate: shows only whether it is genuine, who it was issued to and for what */
exports.certVerify = onCall(async req => {
  const id = String((req.data || {}).id || '').trim(); if (!id || id.includes('/')) throw bad('Certificate not found');
  const s = await db.doc(`certificates/${id}`).get(); if (!s.exists) throw bad('Certificate not found – this QR code does not match any certificate');
  const c = s.data();
  return { valid: c.status === 'Issued', status: c.status, employeeName: c.employeeName, employeeCode: c.employeeCode, moduleName: c.moduleName, score: c.score ?? null, completedDate: c.completedDate, certNo: c.certNo || '', plant: await nameOf('plants', c.plantId) };
});

const topCache = new Map();
// ---------------------------------------------------------------- Attendance + feedback by QR (TRG-F-04)
const ATT_DAYS = 2;                                   // the QR stays open from the training date until 2 days after it
async function attTarget(planId, code, req) {
  const user = await dojoUser(req);
  if (!user && !(await pubOn('attendance'))) throw deny('Attendance by QR is switched off by the administrator');
  code = upCode(code); if (!planId) throw bad('This attendance link is not valid'); if (!code) throw bad('Enter your employee code');
  const ps = await db.doc(`trainingPlans/${planId}`).get(); if (!ps.exists) throw bad('This attendance link is not valid');
  const plan = { id: ps.id, ...ps.data() }, day = plan.actualDate || plan.plannedDate, t = L.today();
  if (plan.status === 'Cancelled') throw bad('This training was cancelled');
  if (!day || t < day) throw bad(`Attendance opens on the training date (${day || 'not set'})`);
  if (t > L.addDays(day, ATT_DAYS)) throw bad('The attendance / feedback window for this training is closed. Please contact your trainer.');
  if (!user) await checkPin('att', plan.id, (req.data || {}).pin);
  const es = await db.doc(`employees/${plan.plantId}__${code}`).get(); if (!es.exists || es.data().status !== 'Active') throw bad('Employee code not found for this plant');
  if (user?.role === 'employee' && user.employeeId !== es.id) throw deny('This employee code does not belong to your login');
  const emp = { id: es.id, ...es.data() }, asg = (await db.collection('trainingAssignments').where('planId', '==', planId).get()).docs.find(d => d.data().employeeId === emp.id);
  if (!asg) throw bad('You are not on the participant list of this training. Please inform your trainer.');
  return { plan, emp, asg: { id: asg.id, ...asg.data() }, day };
}
const guard = (name, fn) => async req => { try { return await fn(req); } catch (e) { if (e instanceof HttpsError) throw e; console.error(name, e); throw new HttpsError('failed-precondition', `Could not complete (${name}): ${e.message}`); } };
exports.attLookup = onCall(guard('attLookup', async req => {
  const { plan, emp, day } = await attTarget((req.data || {}).planId, (req.data || {}).code, req);
  const [dep, des] = await Promise.all([nameOf('departments', emp.departmentId), nameOf('designations', emp.designationId)]);
  const prev = (await db.doc(`trainingAttendance/${plan.id}__${emp.id}`).get()).data() || {};
  return { employee: { name: emp.name, code: emp.code, department: dep, designation: des }, training: { title: plan.title, date: day, faculty: plan.trainerName || '' }, already: !!prev.rating, rating: prev.rating || 0 };
}));
exports.attSubmit = onCall(guard('attSubmit', async req => {
  const d = req.data || {}, rating = Number(d.rating); if (![1, 2, 3, 4].includes(rating)) throw bad('Please choose a rating from 1 to 4');
  const { plan, emp, asg, day } = await attTarget(d.planId, d.code, req), id = `${plan.id}__${emp.id}`, ref = db.doc(`trainingAttendance/${id}`);
  if ((await ref.get()).data()?.rating) throw bad('You have already given your attendance and feedback for this training');
  await ref.set({ plantId: plan.plantId, planId: plan.id, assignmentId: asg.id, employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, departmentId: emp.departmentId || '', present: true, date: day, rating, feedback: String(d.comment || '').slice(0, 500), via: 'QR', signedAt: FV.serverTimestamp(), createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() }, { merge: true });
  if (asg.status === 'Pending') await db.doc(`trainingAssignments/${asg.id}`).update({ status: 'In Progress', startedDate: day });
  if (rating === 1) {   // "Not understand the contents, retraining required" → becomes a training need for the Dept Head
    const key = plan.moduleId || 'custom:' + String(plan.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    await db.doc('trainingNeeds/' + `${emp.id}__${key}`.replace(/\//g, '_')).set({ plantId: plan.plantId, departmentId: emp.departmentId || '', employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, topicKey: key, moduleId: plan.moduleId || '', topic: plan.title, trainingType: plan.trainingType || 'Internal', priority: 'High', reason: 'Training feedback rating 1 – retraining required', targetDate: L.addDays(L.today(), 30), status: 'Identified', identifiedByName: 'Feedback (QR)', identifiedDate: L.today(), createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp() }, { merge: true });
  }
  return { ok: true, name: emp.name, title: plan.title };
}));

exports.topMgmt = onCall(async req => {
  if (!(await pubOn('topMgmt'))) throw deny('The Top Management view is switched off by the administrator');
  const d = req.data || {}, plantId = d.plantId && d.plantId !== 'ALL' ? String(d.plantId) : '', year = Number(d.year) || 0, month = Number(d.month) || 0, ck = `${plantId}|${year}|${month}`, hit = topCache.get(ck);
  if (hit && Date.now() - hit.t < 60000) return hit.v;
  const get = c => (plantId ? db.collection(c).where('plantId', '==', plantId) : db.collection(c)).get().then(s => s.docs.map(x => ({ id: x.id, ...x.data() })));
  const [plantsS, emps, asgAll, plans, results, certs, revs] = await Promise.all([db.collection('plants').get(), get('employees'), get('trainingAssignments'), get('trainingPlans'), get('assessmentResults'), get('certificates'), get('effectivenessReviews')]);
  const plants = plantsS.docs.map(x => ({ id: x.id, ...x.data() })).filter(p => p.active !== false);
  const inP = v => { if (!year && !month) return true; const t = String(v || ''); if (!/^\d{4}-\d{2}/.test(t)) return false; return (!year || +t.slice(0, 4) === year) && (!month || +t.slice(5, 7) === month); };
  const today = L.today(), pct = (n, t) => (t ? Math.round(1000 * n / t) / 10 : 0), act = emps.filter(e => e.status === 'Active');
  const asg = asgAll.filter(a => a.type !== 'learning' && a.status !== 'Cancelled');
  const block = (list, pid) => {
    const A = list.filter(a => (!pid || a.plantId === pid) && inP(a.dueDate)), done = A.filter(a => a.status === 'Completed'), open = A.filter(a => L.OPEN.includes(a.status)), over = open.filter(a => a.dueDate && a.dueDate < today);
    const R = results.filter(r => (!pid || r.plantId === pid) && inP(r.date)), C = certs.filter(c => (!pid || c.plantId === pid) && inP(c.completedDate) && c.status === 'Issued');
    return { employees: act.filter(e => !pid || e.plantId === pid).length, assigned: A.length, completed: done.length, pending: open.length - over.length, overdue: over.length, failed: A.filter(a => a.status === 'Failed').length, completionPct: pct(done.length, A.length),
      trained: new Set(done.map(a => a.employeeId)).size, assessments: R.length, avgScore: R.length ? Math.round(10 * R.reduce((t, r) => t + (Number(r.pct) || 0), 0) / R.length) / 10 : 0, passRate: pct(R.filter(r => r.result === 'Pass').length, R.length), certificates: C.length };
  };
  const P = plans.filter(x => x.status !== 'Cancelled' && inP(x.plannedDate)), RV = revs.filter(r => inP(r.reviewDate)), ty = year || +today.slice(0, 4);
  const out = {
    generatedAt: Date.now(), plants: plants.map(p => ({ id: p.id, name: p.name })), scope: { plantId: plantId || 'ALL', year, month },
    kpi: { ...block(asg, plantId), plansPlanned: P.length, plansDone: P.filter(x => x.status === 'Completed').length, plansPct: pct(P.filter(x => x.status === 'Completed').length, P.length), reviews: RV.length, effectivePct: pct(RV.filter(r => r.verdict === 'Effective').length, RV.length) },
    trend: Array.from({ length: 12 }, (_, i) => { const k = `${ty}-${String(i + 1).padStart(2, '0')}`, A = asg.filter(a => String(a.dueDate || '').startsWith(k)), Pm = plans.filter(x => x.status !== 'Cancelled' && String(x.plannedDate || '').startsWith(k)); return { m: i + 1, assigned: A.length, completed: A.filter(a => a.status === 'Completed').length, pct: pct(A.filter(a => a.status === 'Completed').length, A.length), planned: Pm.length, done: Pm.filter(x => x.status === 'Completed').length }; }),
    trendYear: ty, byPlant: plantId ? [] : plants.map(p => ({ id: p.id, name: p.name, ...block(asg, p.id) }))
  };
  topCache.set(ck, { t: Date.now(), v: out }); return out;
});

// ---------------------------------------------------------------- Top Management: the SAME dashboard as the Super Admin, without signing in
// The browser draws the Super Admin dashboard (js/modules/dashboard.js) from this snapshot. Personal data never leaves the server:
// employee names/codes are replaced, contact/photo/comment fields and audit stamps are dropped. Switch: Master Settings → Public access → Top Management.
const TM_COLS = { employees: 'employees', asg: 'trainingAssignments', plans: 'trainingPlans', skills: 'skillMatrices', comp: 'competencyRecords', rev: 'effectivenessReviews', def: 'defectLearning', mp: 'manpowerPlanning', abs: 'absenteeismRecords', attr: 'attritionRecords', vol: 'productionVolume' };
const TM_REF = ['departments', 'sections', 'designations', 'trainingCategories', 'trainingModules', 'masters'];
const TM_EMP_KEEP = ['plantId', 'departmentId', 'sectionId', 'designationId', 'status', 'category', 'doj', 'empType', 'gender'];
const TM_ASG_KEEP = ['plantId', 'employeeId', 'departmentId', 'type', 'status', 'dueDate', 'completedDate', 'categoryId', 'moduleId', 'moduleName', 'defectId', 'examId', 'ackAt', 'assessmentRequired', 'sectionId'];
const TM_DROP = /^(created|updated|assessed|approved|reviewed|verified)(By|At)?$|By(Name|Id)?$|^(assessorName|assessorId|userName|userId|displayName|fromName|employeeCodes|employeeNames|email|phone|mobile|photo|signature|comment|comments|remarks|note|notes|address|employeeName|employeeCode|trainer|trainerName|faculty|evidence|attachments?|url)$/i;
/** employee ids are "PLANT__CODE": swap every one (and every row id built from one) for a meaningless number */
function tmAnonymise(out) {
  const emps = new Set(out.employees.map(e => e.id));
  for (const k of Object.keys(TM_COLS)) for (const r of out[k]) for (const v of [r.employeeId, ...(Array.isArray(r.employeeIds) ? r.employeeIds : [])]) if (v) emps.add(String(v));
  const map = new Map([...emps].map((id, i) => [id, `e${i + 1}`])); let n = 0;
  const hasEmp = id => { if (map.has(id)) return true; const p = String(id).split('__'); return p.some((x, i) => i && map.has(`${p[i - 1]}__${x}`)) || p.some(x => map.has(x)); };
  for (const k of Object.keys(TM_COLS)) for (const r of out[k]) if (!map.has(r.id) && hasEmp(r.id)) map.set(r.id, `r${++n}`);
  const swap = v => typeof v === 'string' ? (map.get(v) ?? v) : Array.isArray(v) ? v.map(swap)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [map.get(k) ?? k, swap(x)])) : v;
  for (const k of Object.keys(TM_COLS)) out[k] = swap(out[k]);
}
const tmVal = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : v);
function tmClean(d, keep) {
  const o = {}; for (const [k, v] of Object.entries(d)) { if (keep ? !(keep.includes(k) || k === 'id') : TM_DROP.test(k)) continue; if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.toMillis !== 'function') { if (k === 'photo') continue; } o[k] = tmVal(v); }
  return o;
}
let tmCache = null;
exports.topMgmtDashboard = onCall({ timeoutSeconds: 120, memory: '1GiB' }, async () => {
  if (!(await pubOn('topMgmt'))) throw deny('The Top Management view is switched off by the administrator');
  if (tmCache && Date.now() - tmCache.t < 300000) return tmCache.v;
  const all = async c => (await db.collection(c).get()).docs.map(x => ({ id: x.id, ...x.data() }));
  const [plants, ...refs] = await Promise.all([all('plants'), ...TM_REF.map(all)]);
  const out = { generatedAt: Date.now(), plants: plants.map(p => ({ id: p.id, name: p.name, code: p.code || '', active: p.active !== false })).sort((a, b) => String(a.name).localeCompare(String(b.name))) };
  TM_REF.forEach((c, i) => { out[c] = refs[i].map(x => ({ id: x.id, name: x.name || '', ...(c === 'masters' ? { type: x.type || '', group: x.group || '' } : {}), plantId: x.plantId || 'ALL', departmentId: x.departmentId || '', active: x.active !== false, code: x.code || '' })); });
  const sets = await Promise.all(Object.values(TM_COLS).map(all));
  Object.keys(TM_COLS).forEach((k, i) => {
    let rows = sets[i];
    if (k === 'employees') rows = rows.map((e, n) => ({ ...tmClean(e, TM_EMP_KEEP), id: e.id, name: `Employee ${n + 1}`, code: '' }));
    else if (k === 'asg') rows = rows.map(a => ({ ...tmClean(a, TM_ASG_KEEP), id: a.id, employeeName: '', employeeCode: '' }));
    else rows = rows.map(r => ({ ...tmClean(r), id: r.id }));
    out[k] = rows;
  });
  out.def = out.def.map(({ photo, ...d }) => d);
  tmAnonymise(out);
  const st = async k => ((await db.doc('systemSettings/' + k).get()).data() || {});
  const [gen, comp] = await Promise.all([st('general'), st('competency')]);
  out.settings = { general: { fyStartMonth: gen.fyStartMonth, operatorKeyword: gen.operatorKeyword, newJoinerWindowDays: gen.newJoinerWindowDays, hiringLeadMonths: gen.hiringLeadMonths, effectivenessThresholdPct: gen.effectivenessThresholdPct }, competency: { levels: comp.levels || null } };
  tmCache = { t: Date.now(), v: out }; return out;
});

// ---------------------------------------------------------------- attendance → absenteeism (Excel upload + API for the attendance software)
const crypto = require('crypto');
const sha = k => crypto.createHash('sha256').update(String(k)).digest('hex');
const isoDate = v => { const s = String(v ?? '').trim(); let y, m, d, t; if ((t = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [, y, m, d] = t; else if ((t = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/))) [, d, m, y] = t; else return ''; const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; const x = new Date(iso + 'T00:00:00Z'); return isNaN(x) || x.toISOString().slice(0, 10) !== iso ? '' : iso; };
/** Save daily attendance for ONE plant and recompute that plant's monthly absenteeism record. Returns {saved, rejected[], months[]} */
async function ingestAttendance(plantId, records, source) {
  if (!Array.isArray(records) || !records.length) throw bad('No attendance records supplied');
  if (records.length > 5000) throw bad('Send at most 5000 records per request');
  const emps = new Map((await db.collection('employees').where('plantId', '==', plantId).get()).docs.map(d => [d.id, d.data()]));
  const rejected = [], ok = [], months = new Set();
  records.forEach((r, i) => {
    const code = upCode(r.employeeCode ?? r.code), date = isoDate(r.date), kind = L.attendanceKind(r.status), id = `${plantId}__${code}`;
    const why = !code ? 'employee code missing' : !emps.has(id) ? `employee ${code} not found` : !date ? 'date must be YYYY-MM-DD or DD-MM-YYYY' : !kind ? `status "${r.status}" not recognised (use P, A, L, HD, WO, H)` : '';
    if (why) rejected.push({ row: i + 1, reason: why }); else { ok.push({ id, code, date, kind, status: String(r.status).trim() }); months.add(date.slice(0, 7)); }
  });
  await commit(ok.map(r => b => b.set(db.doc(`attendanceDaily/${r.id}__${r.date}`), { plantId, employeeId: r.id, employeeCode: r.code, date: r.date, month: r.date.slice(0, 7), kind: r.kind, status: r.status, source, updatedAt: FV.serverTimestamp() })));
  for (const month of months) {
    const rows = (await db.collection('attendanceDaily').where('plantId', '==', plantId).where('month', '==', month).get()).docs.map(d => d.data()).map(d => ({ employeeId: d.employeeId, date: d.date, kind: d.kind, permanent: (emps.get(d.employeeId)?.empType || 'Permanent') === 'Permanent' }));
    await db.doc(`absenteeismRecords/${plantId}__${month}`).set({ plantId, month, ...L.summariseAttendance(rows), source: 'attendance:' + source, updatedAt: FV.serverTimestamp() }, { merge: true });
  }
  return { saved: ok.length, rejected: rejected.slice(0, 100), rejectedCount: rejected.length, months: [...months].sort() };
}
exports.attendanceUpload = onCall({ timeoutSeconds: 120 }, async req => {
  const me = await caller(req, ['superAdmin', 'plantAdmin']), d = req.data || {}, plantId = me.role === 'superAdmin' ? d.plantId : me.plantId;
  if (!plantId || !(await db.doc(`plants/${plantId}`).get()).exists) throw bad('Valid plant required');
  const r = await ingestAttendance(plantId, d.records, 'excel'); await audit(me, 'attendanceUpload', 'attendance', plantId, `${r.saved} saved, ${r.rejectedCount} rejected, ${r.months.join(',')}`, plantId); return r;
});
/** Super Admin only: create (or replace) the API key for a plant. The key is shown ONCE; only its hash is stored. */
exports.attendanceKey = onCall(async req => {
  const me = await caller(req, ['superAdmin']), d = req.data || {}, plantId = d.plantId;
  if (!plantId || !(await db.doc(`plants/${plantId}`).get()).exists) throw bad('Valid plant required');
  if (d.action === 'revoke') { await db.doc(`attendanceKeys/${plantId}`).delete(); await audit(me, 'attendanceKeyRevoke', 'attendance', plantId, 'API key revoked', plantId); return { revoked: true }; }
  const key = 'dj_' + crypto.randomBytes(24).toString('hex');
  await db.doc(`attendanceKeys/${plantId}`).set({ plantId, hash: sha(key), createdAt: FV.serverTimestamp(), createdBy: me.uid });
  await audit(me, 'attendanceKeyCreate', 'attendance', plantId, 'API key created', plantId); return { key, plantId };
});
exports.attendanceApi = onRequest({ cors: false, timeoutSeconds: 120 }, async (req, res) => {
  try {
    if (req.method !== 'POST') return void res.status(405).json({ ok: false, error: 'Use POST with a JSON body' });
    const key = String(req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '')).trim();
    if (!key) return void res.status(401).json({ ok: false, error: 'API key missing (header x-api-key)' });
    const hit = (await db.collection('attendanceKeys').where('hash', '==', sha(key)).get()).docs[0];
    if (!hit) return void res.status(401).json({ ok: false, error: 'Invalid API key' });
    const plantId = hit.data().plantId, p = await db.doc(`plants/${plantId}`).get(); if (!p.exists || p.data().active === false) return void res.status(403).json({ ok: false, error: 'Plant inactive' });
    const r = await ingestAttendance(plantId, (req.body || {}).records, 'api'); res.json({ ok: true, plant: plantId, ...r });
  } catch (e) { res.status(e.code === 'invalid-argument' ? 400 : 500).json({ ok: false, error: e.code === 'invalid-argument' ? e.message : 'Server error' }); }
});

exports.dailyJobs = onSchedule({ schedule: '30 7 * * *', timeZone: L.TZ, timeoutSeconds: 540, memory: '512MiB' }, async () => {
  const S = await settings(), t = L.today(), mods = await moduleMap(), step = async (n, f) => { try { await f(); } catch (e) { console.error('dailyJobs step failed', n, e); } };
  const open = (await db.collection('trainingAssignments').where('status', 'in', L.OPEN).get()).docs.map(d => ({ id: d.id, ...d.data() })).filter(a => a.type !== 'learning' && !DEMO.isDemoPlant(a.plantId));
  const emps = new Map(); const emp = async id => { if (!emps.has(id)) emps.set(id, (await db.doc(`employees/${id}`).get()).data() || {}); return emps.get(id); };

  await step('overdue+pending', async () => {
    for (const [type, pick, title] of [['trainingOverdue', a => a.dueDate < t, 'Overdue training'], ['trainingPending', a => a.dueDate >= t && a.status !== 'Assessment Pending', 'Pending training']]) {
      const cfg = noticeCfg(S, type); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) continue;
      const rows = open.filter(pick), byEmp = new Map(), byPlant = new Map();
      rows.forEach(a => { (byEmp.get(a.employeeId) || byEmp.set(a.employeeId, []).get(a.employeeId)).push(a); (byPlant.get(a.plantId) || byPlant.set(a.plantId, []).get(a.plantId)).push(a); });
      for (const [id, l] of byEmp) { const e = await emp(id); await notify(S, type, { plantId: l[0].plantId, employeeId: id, employeeEmail: e.email, subject: `${title}: ${l.length} item(s)`, body: `<p>Hello ${l[0].employeeName}, the following training needs your attention:</p><ul>${l.map(li).join('')}</ul>`, key: `${type}_${id}_${t}`, onlyRoles: ['employee'] }); }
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
      for (const a of asg) { const e = await emp(a.employeeId); await notify(S, 'upcomingTraining', { plantId: p.plantId, employeeId: a.employeeId, employeeEmail: e.email, subject: `Training tomorrow: ${p.title}`, body: `<p>Reminder: <b>${p.title}</b> is scheduled for ${p.plannedDate}. Trainer: ${p.trainerName || 'TBA'}.</p>`, key: `upcoming_${p.id}_${a.employeeId}`, onlyRoles: ['employee'] }); }
      await notify(S, 'upcomingTraining', { plantId: p.plantId, trainerEmails: tr, subject: `Training tomorrow: ${p.title} (${asg.length} participants)`, body: `<p><b>${p.title}</b> is scheduled for ${p.plannedDate}.</p>`, key: `upcomingT_${p.id}`, onlyRoles: ['trainer'] });
    }
  });
  await step('refresher', async () => {
    for (const m of mods.values()) {
      if (!(m.frequencyDays > 0) || m.active === false || DEMO.isDemoPlant(m.plantId)) continue;
      const done = (await db.collection('trainingAssignments').where('moduleId', '==', m.id).where('status', '==', 'Completed').get()).docs.map(d => d.data()), last = new Map();
      done.forEach(a => { if ((a.completedDate || '') > (last.get(a.employeeId)?.completedDate || '')) last.set(a.employeeId, a); });
      const openSet = new Set(open.filter(a => a.moduleId === m.id).map(a => a.employeeId)), created = [];
      for (const [eid, a] of last) {
        const due = L.refresherDue(a.completedDate, m.frequencyDays); if (!due || due > L.addDays(t, 14) || openSet.has(eid)) continue;
        const e = await emp(eid); if (e.status !== 'Active') continue;
        const id = `${eid}__${m.id}__R${due}`, ref = db.doc(`trainingAssignments/${id}`); if ((await ref.get()).exists) continue;
        await ref.set({ plantId: e.plantId, employeeId: eid, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '', moduleId: m.id, moduleName: `${m.name} (Refresher)`, categoryId: 'seed_refresher', type: 'existing', stage: '', status: 'Pending', dueDate: due, attempts: 0, assessmentRequired: !!m.assessmentRequired, source: 'refresher', createdAt: FV.serverTimestamp(), createdBy: 'system', updatedAt: FV.serverTimestamp() });
        created.push({ e, due }); await notify(S, 'refresherDue', { plantId: e.plantId, employeeId: eid, employeeEmail: e.email, departmentId: e.departmentId, subject: `Refresher due: ${m.name}`, body: `<p>${e.name}: refresher training <b>${m.name}</b> is due on ${due}.</p>`, key: `refresher_${id}` });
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
  await step('extFeedback', async () => {   // external training feedback must be submitted within 24 hours
    const cfg = noticeCfg(S, 'extFeedbackDue'); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) return;
    const plans = (await db.collection('trainingPlans').where('trainingType', '==', 'External').get()).docs.map(d => ({ id: d.id, ...d.data() })).filter(p => { const d = p.actualDate || p.plannedDate; return d && d <= t && d >= L.addDays(t, -60) && ['Completed', 'Planned', 'Scheduled', 'In Progress'].includes(p.status); });
    const byDeptHead = new Map();
    for (const p of plans) {
      const day = p.actualDate || p.plannedDate, dl = new Date(`${day}T23:59:00+05:30`).getTime() + 24 * 3600e3, over = Date.now() > dl;
      const asg = (await db.collection('trainingAssignments').where('planId', '==', p.id).get()).docs.map(d => d.data()), fb = new Set((await db.collection('externalFeedback').where('planId', '==', p.id).get()).docs.map(d => d.data().employeeId));
      for (const a of asg) {
        if (fb.has(a.employeeId) || a.status === 'Cancelled') continue; const e = await emp(a.employeeId), em = await empEmail(a.employeeId, e);
        await notify(S, 'extFeedbackDue', { plantId: p.plantId, employeeId: a.employeeId, employeeEmail: em, onlyRoles: ['employee'], departmentId: a.departmentId, subject: `${over ? 'OVERDUE: ' : ''}External training feedback form – ${p.title}`, body: `<p>Hello ${a.employeeName}, please submit the <b>External Training Feedback Form</b> for <b>${p.title}</b> (${day}). It must be submitted <b>within 24 hours</b> of the training${over ? ' – the deadline has passed, please submit it today' : ''}.</p><p>Open <b>My Training → Feedback &amp; effectiveness</b>.</p>`, key: `extfb_${a.employeeId}_${p.id}_${t}` });
        if (over) (byDeptHead.get(`${p.plantId}|${a.departmentId || ''}`) || byDeptHead.set(`${p.plantId}|${a.departmentId || ''}`, []).get(`${p.plantId}|${a.departmentId || ''}`)).push(`<li>${a.employeeName} – ${p.title} (${day})</li>`);
      }
    }
    for (const [k, l] of byDeptHead) { const [plantId, departmentId] = k.split('|'); await notify(S, 'extFeedbackDue', { plantId, departmentId: departmentId || undefined, onlyRoles: ['deptHead'], subject: `External training feedback overdue: ${l.length} employee(s)`, body: `<p>The external training feedback form was not submitted within 24 hours for:</p><ul>${l.slice(0, 100).join('')}</ul>`, key: `extfbhod_${k}_${t}` }); }
  });
  await step('effSheets', async () => {   // effectiveness sheet within 90 days (trainee fills, HOD rates, MR closes)
    const cfg = noticeCfg(S, 'effSheetDue'); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) return;
    const sheets = (await db.collection('effectivenessSheets').where('status', 'in', ['Pending', 'Trainee Submitted', 'HOD Rated']).get()).docs.map(d => ({ id: d.id, ...d.data() })), hod = new Map();
    for (const x of sheets) {
      const due = x.dueDate || L.addDays(x.trainingDate, 90), left = Math.round((new Date(due) - new Date(t)) / 864e5), over = left < 0, e = await emp(x.employeeId), em = await empEmail(x.employeeId, e);
      if (x.status === 'Pending' && (over || [30, 14, 7, 3, 1, 0].includes(left))) await notify(S, 'effSheetDue', { plantId: x.plantId, employeeId: x.employeeId, employeeEmail: em, onlyRoles: ['employee'], subject: `${over ? 'OVERDUE: ' : ''}Training effectiveness sheet – ${x.topic}`, body: `<p>Hello ${x.employeeName}, please complete the <b>Training Effectiveness Report</b> for <b>${x.topic}</b>. Due date: <b>${due}</b> (${over ? Math.abs(left) + ' day(s) overdue' : left + ' day(s) left'}; to be completed within 90 days of training).</p><p>Open <b>My Training → Feedback &amp; effectiveness</b>.</p>`, key: `effsh_${x.id}_${t}` });
      if (x.status === 'Trainee Submitted' || (x.status === 'Pending' && over) || x.status === 'HOD Rated') { const k = `${x.plantId}|${x.departmentId || ''}|${x.status === 'HOD Rated' ? 'MR' : 'HOD'}`; (hod.get(k) || hod.set(k, []).get(k)).push(`<li>${x.employeeName} – ${x.topic} (due ${due}${over ? ', OVERDUE' : ''}) – ${x.status === 'Pending' ? 'trainee has not filled' : x.status}</li>`); }
    }
    for (const [k, l] of hod) { const [plantId, departmentId, who] = k.split('|'); await notify(S, 'effSheetDue', { plantId, departmentId: who === 'HOD' ? departmentId || undefined : undefined, onlyRoles: [who === 'HOD' ? 'deptHead' : 'plantAdmin'], subject: who === 'HOD' ? `Effectiveness sheets needing HOD action: ${l.length}` : `Effectiveness sheets awaiting MR review: ${l.length}`, body: `<ul>${l.slice(0, 100).join('')}</ul>`, key: `effshd_${k}_${t}` }); }
  });
  await step('monthlyReport', async () => {
    const cfg = noticeCfg(S, 'monthlyReportPending'); if (!cfg.enabled || !L.shouldRun(cfg.frequency, t)) return;
    for (const p of (await db.collection('plants').get()).docs.filter(p => p.data().active !== false)) await notify(S, 'monthlyReportPending', { plantId: p.id, subject: `Monthly training report pending – ${L.addDays(t, -1).slice(0, 7)}`, body: '<p>Please review and submit last month\'s training plan vs actual report from the Reports menu.</p>', key: `monthly_${p.id}_${t.slice(0, 7)}` });
  });
});
