import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOW } from './helpers/seed.js';
import * as C from '../src/handlers/concerns.js';
import * as M from '../src/handlers/meetings.js';
import * as MA from '../src/handlers/master.js';
import * as U from '../src/handlers/users.js';
import { runReminders, runRecompute } from '../src/handlers/jobs.js';
import { retryEmails, senderResolver } from '../src/mail.js';
import { loadSettings } from '../src/core.js';

const base = { plantId: 'ynr', dateOpened: '2026-12-10', issueDescription: 'Short moulding on rear door', deptId: 'ynr_mld', ownerUserId: 'dh_y', source: 'CC', priority: 'Normal', customerConcernNo: 'CC-77' };
const rejects = (p, code) => assert.rejects(p, (e) => (code ? e.code === code : true));

test('createConcern: FRM number, 10 stages, RYG, audit, notification', async () => {
  const s = setup(); const a = await C.createConcern(s.ctxFor('qms_y'), base);
  assert.equal(a.frmNo, 'FRM-YNR-2026-0001');
  const b = await C.createConcern(s.ctxFor('qms_y'), { ...base, issueDescription: 'Scratch on panel' });
  assert.equal(b.frmNo, 'FRM-YNR-2026-0002');
  assert.equal(s.db.dump('corrective_actions').filter((x) => x.concernId === a.id).length, 10);
  const c = s.db.dump('frm_concerns').find((x) => x.id === a.id);
  assert.equal(c.plantId, 'ynr'); assert.equal(c.ryg, 'Y'); assert.equal(c.ownerName, 'dh_y');
  const cont = s.db.col('corrective_actions').get(`${a.id}_containment`);
  assert.equal(cont.targetDate, '2026-12-11'); assert.equal(cont.responsibleId, 'dh_y');
  assert.equal(s.db.dump('audit_logs').length, 2); assert.equal(s.db.dump('notifications').length, 2);
  // sequence is per plant and year
  const y = await C.createConcern(s.ctxFor('qms_b'), { ...base, plantId: 'bwl', deptId: 'bwl_mld', ownerUserId: undefined, ownerName: 'Ravi' });
  assert.equal(y.frmNo, 'FRM-BWL-2026-0001');
});

test('RBAC + plant isolation on create', async () => {
  const s = setup();
  await rejects(C.createConcern(s.ctxFor('qms_b'), base), 'permission-denied');           // other plant
  await rejects(C.createConcern(s.ctxFor('part_y'), base), 'permission-denied');          // role
  await rejects(C.createConcern(s.ctxFor('top'), base), 'permission-denied');             // view-only
  await rejects(C.createConcern(s.ctxFor(null), base), 'unauthenticated');
  await rejects(C.createConcern(s.ctxFor('qms_y'), { ...base, deptId: 'bwl_mld' }), 'invalid-argument'); // dept of other plant
  await rejects(C.createConcern(s.ctxFor('qms_y'), { ...base, dateOpened: '2027-01-01' }), 'invalid-argument');
  await rejects(C.createConcern(s.ctxFor('qms_y'), { ...base, issueDescription: '' }), 'invalid-argument');
  s.put('users', 'gone', { email: 'g@x', role: 'plantQms', plantIds: ['ynr'], active: false });
  await rejects(C.createConcern(s.ctxFor('gone'), base), 'permission-denied');
  assert.ok((await C.createConcern(s.ctxFor('corp'), base)).id);                          // corporate: any plant
});

test('stage update: owner can complete own stage but not change targets; RYG recalculated', async () => {
  const s = setup(); const { id } = await C.createConcern(s.ctxFor('qms_y'), base);
  const r = await C.updateStage(s.ctxFor('dh_y'), { concernId: id, stageKey: 'containment', patch: { actualDate: '2026-12-11', remarks: 'Breakpoint in place' } });
  assert.equal(r.changed, 3); // actualDate, remarks and auto 'initiated'
  const stg = s.db.col('corrective_actions').get(`${id}_containment`);
  assert.equal(stg.done, true); assert.equal(stg.status, 'G');
  await rejects(C.updateStage(s.ctxFor('dh_y'), { concernId: id, stageKey: 'rootCause', patch: { targetDate: '2026-12-30' } }), 'permission-denied');
  await rejects(C.updateStage(s.ctxFor('dh_y2'), { concernId: id, stageKey: 'rootCause', patch: { remarks: 'x' } }), 'permission-denied'); // other dept
  await rejects(C.updateStage(s.ctxFor('dh_y'), { concernId: id, stageKey: 'rootCause', patch: { actualDate: '2027-02-01' } }), 'invalid-argument');
  await rejects(C.updateStage(s.ctxFor('qms_b'), { concernId: id, stageKey: 'rootCause', patch: { remarks: 'x' } }), 'permission-denied');
  // extension needs reason and is recorded
  await rejects(C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: 'rootCause', patch: { targetDate: '2026-12-30' } }), 'invalid-argument');
  await C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: 'rootCause', patch: { targetDate: '2026-12-30' }, reason: 'Waiting for customer sample' });
  assert.equal(s.db.col('corrective_actions').get(`${id}_rootCause`).targetHistory.length, 1);
  assert.equal(s.db.col('frm_concerns').get(id).st.containment, 'G');
  assert.ok(s.db.dump('audit_logs').some((l) => l.entity === 'stage' && l.reason === 'Waiting for customer sample'));
});

test('overall RED when open > 40 days, and critical overdue', async () => {
  const s = setup();
  const old = await C.createConcern(s.ctxFor('qms_y'), { ...base, dateOpened: '2026-10-01' });
  assert.equal(s.db.col('frm_concerns').get(old.id).ryg, 'R');
  const crit = await C.createConcern(s.ctxFor('qms_y'), { ...base, priority: 'Critical', dateOpened: '2026-12-15' });
  assert.equal(s.db.col('frm_concerns').get(crit.id).ryg, 'R'); // containment target 12-16 missed
  const normal = await C.createConcern(s.ctxFor('qms_y'), { ...base, dateOpened: '2026-12-15' });
  assert.equal(s.db.col('frm_concerns').get(normal.id).ryg, 'Y');
});

test('RYG override needs authorised role + justification; audited; cleared', async () => {
  const s = setup(); const { id } = await C.createConcern(s.ctxFor('qms_y'), base);
  await rejects(C.overrideRyg(s.ctxFor('qms_y'), { concernId: id, value: 'G', reason: 'Because I said so, really' }), 'permission-denied');
  await rejects(C.overrideRyg(s.ctxFor('head_y'), { concernId: id, value: 'G', reason: 'short' }), 'invalid-argument');
  assert.equal((await C.overrideRyg(s.ctxFor('head_y'), { concernId: id, value: 'G', reason: 'Customer accepted deviation in writing' })).ryg, 'G');
  assert.equal((await C.overrideRyg(s.ctxFor('head_y'), { concernId: id, value: null })).ryg, 'Y');
  assert.equal(s.db.dump('audit_logs').filter((l) => l.action.startsWith('ryg-override')).length, 2);
});

test('close flow: blocked until stages complete, creates effectiveness checks, GREEN, metrics', async () => {
  const s = setup(); const { id } = await C.createConcern(s.ctxFor('qms_y'), base);
  await rejects(C.closeConcern(s.ctxFor('qms_y'), { concernId: id, actualCloseDate: '2026-12-20' }), 'invalid-argument');
  await rejects(C.closeConcern(s.ctxFor('dh_y'), { concernId: id, actualCloseDate: '2026-12-20' }), 'permission-denied');
  const keys = ['containment', 'rootCause', 'correctiveAction', 'errorProof', 'lpa', 'validated', 'pfmea', 'standardWork', 'lessons', 'actionPlan'];
  for (const k of keys) await C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: k, patch: k === 'lessons' ? { na: true } : { actualDate: '2026-12-18' } });
  const r = await C.closeConcern(s.ctxFor('qms_y'), { concernId: id, actualCloseDate: '2026-12-20', customerCloseDate: '2026-12-21' });
  assert.equal(r.ryg, 'G'); assert.equal(r.avgDaysToClose, 10);
  const c = s.db.col('frm_concerns').get(id);
  assert.equal(c.status, 'closed'); assert.equal(c.openingWeek, 50); assert.equal(c.closingWeek, 52);
  const checks = s.db.dump('effectiveness_checks').filter((k) => k.concernId === id);
  assert.deepEqual(checks.map((k) => k.dueDate).sort(), ['2027-01-20', '2027-02-20', '2027-03-20']);
  await rejects(C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: 'containment', patch: { remarks: 'late edit' } }), 'failed-precondition'); // locked
  await C.saveEffectiveness(s.ctxFor('qms_y'), { concernId: id, month: 1, result: 'NOK', checkedDate: '2026-12-21', remarks: 'recurred' });
  assert.equal(s.db.col('frm_concerns').get(id).eff[0].result, 'NOK');
  assert.ok(s.db.dump('notifications').some((n) => /NOK/.test(n.title)));
  await rejects(C.reopenConcern(s.ctxFor('qms_y'), { concernId: id, reason: 'Recurrence found' }), 'permission-denied');
  await C.reopenConcern(s.ctxFor('head_y'), { concernId: id, reason: 'Recurrence found at customer' });
  assert.equal(s.db.col('frm_concerns').get(id).status, 'open');
  assert.equal(s.db.col('effectiveness_checks').get(`${id}_m2`).status, 'cancelled');
});

test('soft delete keeps the record and is audited', async () => {
  const s = setup(); const { id } = await C.createConcern(s.ctxFor('qms_y'), base);
  await C.deleteConcern(s.ctxFor('qms_y'), { concernId: id, reason: 'Duplicate entry' });
  assert.equal(s.db.col('frm_concerns').get(id).deleted, true); assert.equal(s.db.col('corrective_actions').get(`${id}_containment`).concernStatus, 'deleted');
  assert.ok(s.db.dump('audit_logs').some((l) => l.action === 'soft-delete'));
  await C.restoreConcern(s.ctxFor('qms_y'), { concernId: id });
  assert.equal(s.db.col('frm_concerns').get(id).deleted, false); assert.equal(s.db.col('corrective_actions').get(`${id}_containment`).concernStatus, 'open');
});

test('evidence path must stay inside the concern folder', async () => {
  const s = setup(); const { id } = await C.createConcern(s.ctxFor('qms_y'), base);
  await rejects(C.addEvidence(s.ctxFor('qms_y'), { concernId: id, stageKey: 'containment', path: 'plants/bwl/concerns/x/a.jpg', name: 'a.jpg' }), 'invalid-argument');
  await C.addEvidence(s.ctxFor('dh_y'), { concernId: id, stageKey: 'containment', path: `plants/ynr/concerns/${id}/a.jpg`, name: 'a.jpg', size: 10 });
  assert.equal(s.db.col('corrective_actions').get(`${id}_containment`).evidence.length, 1);
  assert.equal(s.db.col('corrective_actions').get(`${id}_containment`).initiated, true);
  assert.equal(s.db.col('frm_concerns').get(id).st.containment, 'R'); // evidence started it, but target already missed
});

test('meetings + attendance: mark, correction needs reason and QMS role', async () => {
  const s = setup();
  s.put('employees', 'e1', { plantId: 'ynr', name: 'Krishan', deptId: 'ynr_qaf', inFrm: true, active: true, email: 'k@poly.test' });
  s.put('employees', 'e2', { plantId: 'ynr', name: 'Rakesh', deptId: 'ynr_mld', inFrm: true, active: true });
  const m = await M.saveMeeting(s.ctxFor('qms_y'), { plantId: 'ynr', date: '2026-12-21', venue: 'Conf room', agenda: 'Review' });
  assert.deepEqual(s.db.col('meetings').get(m.id).participantIds.sort(), ['e1', 'e2']);
  await rejects(M.saveMeeting(s.ctxFor('qms_y'), { plantId: 'ynr', date: '2026-12-21' }), 'invalid-argument'); // duplicate day
  await rejects(M.saveMeeting(s.ctxFor('qms_b'), { plantId: 'ynr', date: '2026-12-22' }), 'permission-denied');
  const r = await M.saveAttendance(s.ctxFor('qms_y'), { plantId: 'ynr', date: '2026-12-21', entries: [{ employeeId: 'e1', code: 'P' }, { employeeId: 'e2', code: 'A' }] });
  assert.equal(r.marked, 2);
  assert.equal(s.db.col('meeting_attendance').get('ynr_2026-12-21_e1').meetingId, m.id);
  await rejects(M.saveAttendance(s.ctxFor('qms_y'), { plantId: 'ynr', date: '2026-12-21', entries: [{ employeeId: 'e2', code: 'P' }] }), 'invalid-argument'); // no reason
  await rejects(M.saveAttendance(s.ctxFor('head_y'), { plantId: 'ynr', date: '2026-12-21', entries: [{ employeeId: 'e2', code: 'P' }], reason: 'He was present' }), 'permission-denied');
  const c = await M.saveAttendance(s.ctxFor('qms_y'), { plantId: 'ynr', date: '2026-12-21', entries: [{ employeeId: 'e2', code: 'D' }], reason: 'Arrived late, was marked absent' });
  assert.equal(c.corrected, 1);
  assert.ok(s.db.dump('audit_logs').some((l) => l.action === 'correct' && l.reason));
  await rejects(M.saveAttendance(s.ctxFor('qms_y'), { plantId: 'ynr', date: '2026-12-21', entries: [{ employeeId: 'e1', code: 'X' }] }), 'invalid-argument');
  await rejects(M.saveAttendance(s.ctxFor('qms_y'), { plantId: 'ynr', date: '2027-01-01', entries: [{ employeeId: 'e1', code: 'P' }] }), 'invalid-argument');
  await M.saveMinutes(s.ctxFor('qms_y'), { meetingId: m.id, discussion: 'Reviewed', decisions: ['Escalate FRM-1'], actionItems: [{ text: 'Fix', ownerName: 'X', dueDate: '2026-12-28' }] });
  assert.equal(s.db.col('meetings').get(m.id).status, 'held');
});

test('master data + settings: plant admin only for own plant, plants superAdmin only', async () => {
  const s = setup();
  await rejects(MA.saveMaster(s.ctxFor('qms_y'), { col: 'plants', data: { code: 'KHR', name: 'Kharkhoda' } }), 'permission-denied');
  const p = await MA.saveMaster(s.ctxFor('sa'), { col: 'plants', data: { code: 'KHR', name: 'Kharkhoda' } });
  assert.equal(p.id, 'khr'); assert.equal(s.db.dump('departments').filter((d) => d.plantId === 'khr').length, 14);
  await rejects(MA.saveMaster(s.ctxFor('sa'), { col: 'plants', data: { code: 'KHR', name: 'dup' } }), 'invalid-argument');
  await MA.saveMaster(s.ctxFor('sa'), { col: 'plants', id: 'khr', data: { name: 'Kharkhoda Plant' } });
  await C.createConcern(s.ctxFor('qms_y'), base);
  await rejects(MA.saveMaster(s.ctxFor('sa'), { col: 'plants', id: 'ynr', data: { active: false } }), 'invalid-argument'); // open concerns
  await rejects(MA.saveMaster(s.ctxFor('qms_b'), { col: 'customers', plantId: 'ynr', data: { name: 'Maruti' } }), 'permission-denied');
  await MA.saveMaster(s.ctxFor('qms_y'), { col: 'customers', plantId: 'ynr', data: { name: 'Maruti' } });
  await rejects(MA.saveMaster(s.ctxFor('qms_y'), { col: 'departments', plantId: 'ynr', data: { code: 'mld', name: 'dup' } }), 'invalid-argument');
  await rejects(MA.saveSettings(s.ctxFor('qms_y'), { scope: 'global', data: { openRedDays: 30 } }), 'permission-denied');
  await rejects(MA.saveSettings(s.ctxFor('corp'), { scope: 'global', data: { openRedDays: 0 } }), 'invalid-argument');
  await rejects(MA.saveSettings(s.ctxFor('corp'), { scope: 'global', data: { email: { senderEmail: 'nope' } } }), 'invalid-argument');
  await MA.saveSettings(s.ctxFor('qms_y'), { scope: 'ynr', data: { stageDays: { containment: 2 } } });
  const { id } = await C.createConcern(s.ctxFor('qms_y'), { ...base, issueDescription: 'Second' });
  assert.equal(s.db.col('corrective_actions').get(`${id}_containment`).targetDate, '2026-12-12'); // plant timeline override
});

test('user management: scope and last-superadmin guard', async () => {
  const s = setup();
  await rejects(U.manageUser(s.ctxFor('qms_y'), { action: 'create', email: 'a@poly.test', name: 'A', role: 'plantQms', plantIds: ['ynr'] }), 'permission-denied');
  await rejects(U.manageUser(s.ctxFor('qms_y'), { action: 'create', email: 'a@poly.test', name: 'A', role: 'deptHead', plantIds: ['bwl'] }), 'permission-denied');
  const r = await U.manageUser(s.ctxFor('qms_y'), { action: 'create', email: 'new@poly.test', name: 'New', role: 'deptHead', plantIds: ['ynr'], deptId: 'ynr_mld' });
  assert.ok(r.uid); assert.ok(r.inviteMailed || r.passwordSetupLink);
  await rejects(U.manageUser(s.ctxFor('corp'), { action: 'create', email: 'new@poly.test', name: 'N', role: 'plantQms', plantIds: ['ynr'] }), 'invalid-argument'); // duplicate
  await rejects(U.manageUser(s.ctxFor('corp'), { action: 'setActive', uid: 'sa', active: false }), 'permission-denied');
  await rejects(U.manageUser(s.ctxFor('sa'), { action: 'setActive', uid: 'sa', active: false }), 'invalid-argument');
  await U.manageUser(s.ctxFor('qms_y'), { action: 'setActive', uid: r.uid, active: false });
  assert.equal(s.db.col('users').get(r.uid).active, false);
});

test('reminders: due/overdue/escalation/meeting/attendance are sent once (dedupe) with required content', async () => {
  const s = setup();
  s.put('employees', 'e1', { plantId: 'ynr', name: 'Krishan', deptCode: 'QAF', inFrm: true, active: true, email: 'k@poly.test' });
  const { id } = await C.createConcern(s.ctxFor('qms_y'), { ...base, dateOpened: '2026-12-01', priority: 'Critical' });
  await C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: 'containment', patch: { actualDate: '2026-12-02' } });
  await C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: 'actionPlan', patch: { targetDate: '2026-12-24' }, reason: 'Customer visit planned' });  // due in 3 days
  await C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: 'lessons', patch: { targetDate: '2026-12-22' }, reason: 'Customer visit planned' });     // due in 1 day
  await C.updateStage(s.ctxFor('qms_y'), { concernId: id, stageKey: 'pfmea', patch: { targetDate: '2026-12-21' }, reason: 'Customer visit planned' });       // due today
  s.put('meetings', 'm1', { plantId: 'ynr', date: '2026-12-22', startTime: '10:00', venue: 'Hall', agenda: 'Review open items', participantIds: ['e1'], coordinatorEmail: 'qms_y@poly.test', status: 'scheduled' });
  s.put('meetings', 'm0', { plantId: 'ynr', date: '2026-12-21', startTime: '09:00', venue: 'Hall', participantIds: ['e1'], coordinatorEmail: 'qms_y@poly.test', status: 'scheduled' });
  const ctx = s.ctxFor(null);
  const r1 = await runReminders(ctx, {});
  assert.ok(r1.sent >= 5, JSON.stringify(r1));
  const types = s.db.dump('email_logs').map((l) => l.type).sort();
  for (const t of ['due', 'overdue', 'esc-plant', 'meeting']) assert.ok(types.includes(t), `missing ${t}: ${types}`);
  const overdue = s.mailer.sent.find((m) => /OVERDUE/.test(m.subject));
  for (const need of ['Yamuna Nagar', 'FRM-YNR-2026-0001', 'Short moulding', 'Root Cause', 'Open']) assert.match(overdue.html, new RegExp(need));
  assert.match(overdue.html, /https:\/\/frm\.example\/#\/concerns\//); assert.ok(overdue.to.includes('dh_y@poly.test')); assert.ok(overdue.cc.includes('mgmt@poly.test'));
  assert.ok(s.mailer.sent.find((m) => /ESCALATION/.test(m.subject)).to.includes('head_y@poly.test'));
  const meet = s.mailer.sent.find((m) => /tomorrow/.test(m.subject)); assert.match(meet.html, /Review open items/); assert.ok(meet.to.includes('k@poly.test'));
  const n = s.mailer.sent.length;
  const r2 = await runReminders(ctx, {}); assert.equal(s.mailer.sent.length, n); assert.equal(r2.sent, 0); assert.ok(r2.skipped >= 5);
  // attendance missing: only on the evening run, notifies coordinator
  const r3 = await runReminders(ctx, { only: ['attendance'], afterMeetingHours: true });
  assert.equal(r3.sent, 1); assert.ok(s.mailer.sent.at(-1).to.includes('qms_y@poly.test'));
  assert.ok(s.db.dump('notifications').length > 0);
});

test('reminders: prolonged concern escalates to corporate QMS; effectiveness reminder; disabled flag respected', async () => {
  const s = setup();
  const old = await C.createConcern(s.ctxFor('qms_y'), { ...base, dateOpened: '2026-09-01' });
  const ctx = s.ctxFor(null);
  await runReminders(ctx, { only: ['escalation'] });
  assert.ok(s.mailer.sent.some((m) => /beyond 60 days/.test(m.subject) && m.to.includes('corp@poly.test')));
  // effectiveness
  const s2 = setup(); const c = await C.createConcern(s2.ctxFor('qms_y'), { ...base, dateOpened: '2026-11-01' });
  for (const k of ['containment', 'rootCause', 'correctiveAction', 'errorProof', 'lpa', 'validated', 'pfmea', 'standardWork', 'lessons', 'actionPlan']) await C.updateStage(s2.ctxFor('qms_y'), { concernId: c.id, stageKey: k, patch: { actualDate: '2026-11-15' } });
  await C.closeConcern(s2.ctxFor('qms_y'), { concernId: c.id, actualCloseDate: '2026-11-21' });
  await runReminders(s2.ctxFor(null), { only: ['effectiveness'] });   // month-1 due 2026-12-21 = today
  assert.ok(s2.mailer.sent.some((m) => /effectiveness/.test(m.subject)));
  const s3 = setup(); s3.put('application_settings', 'global', { reminders: { enabled: false }, email: { senderEmail: 'frm@poly.test', appBaseUrl: 'https://x' } });
  await C.createConcern(s3.ctxFor('qms_y'), { ...base, dateOpened: '2026-09-01' });
  assert.equal((await runReminders(s3.ctxFor(null), {})).planned, 0);
});

test('delivery log: failure is logged, retried, never duplicated; not-configured is parked', async () => {
  const s = setup();
  await C.createConcern(s.ctxFor('qms_y'), { ...base, dateOpened: '2026-12-01' });
  s.mailer.failNext = 1;
  const r = await runReminders(s.ctxFor(null), { only: ['overdue'] });
  assert.equal(r.failed, 1);
  const log = s.db.dump('email_logs')[0]; assert.equal(log.status, 'failed'); assert.match(log.error, /SMTP/);
  const later = new Date(NOW.getTime() + 3600000);
  const rr = await retryEmails(s.ctxFor(null, later), { senderOf: senderResolver(s.ctxFor(null, later), loadSettings) });
  assert.equal(rr.sent, 1); assert.equal(s.db.dump('email_logs')[0].status, 'sent');
  const again = await runReminders(s.ctxFor(null), { only: ['overdue'] }); assert.equal(again.sent, 0);
  // not configured
  const t = setup(); t.mailer.configured = false;
  await C.createConcern(t.ctxFor('qms_y'), { ...base, dateOpened: '2026-12-01' });
  const rc = await runReminders(t.ctxFor(null), { only: ['overdue'] }); assert.equal(rc.pending, 1);
  t.mailer.configured = true;
  const r4 = await retryEmails(t.ctxFor(null, new Date(NOW.getTime() + 3600000)), { senderOf: senderResolver(t.ctxFor(null), loadSettings) });
  assert.equal(r4.sent, 1);
});

test('nightly recompute turns a concern RED as time passes', async () => {
  const s = setup(); const { id } = await C.createConcern(s.ctxFor('qms_y'), { ...base, dateOpened: '2026-11-20' });
  assert.equal(s.db.col('frm_concerns').get(id).ryg, 'Y');
  await runRecompute(s.ctxFor(null, new Date('2027-01-05T00:00:00Z')));
  assert.equal(s.db.col('frm_concerns').get(id).ryg, 'R');
});
