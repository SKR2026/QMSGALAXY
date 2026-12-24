// No-sign-in exam, Top Management summary and user deletion, run against an in-memory Firestore (npm test)
const Module = require('module'), assert = require('assert');
const store = new Map(); let auto = 0; const deletedAuth = [];
const cmp = (d, c) => c.every(([f, v]) => d[f] === v);
const colDocs = (c, cons = []) => [...store].filter(([k, d]) => k.startsWith(c + '/') && !k.slice(c.length + 1).includes('/') && cmp(d, cons)).map(([k, d]) => snap(k, d));
const snap = (p, d = store.get(p)) => ({ exists: d !== undefined, data: () => d, id: p.split('/').pop(), ref: docRef(p) });
const docRef = p => ({ get: async () => snap(p), set: async (d, o) => store.set(p, o?.merge ? { ...(store.get(p) || {}), ...d } : d), update: async d => store.set(p, { ...store.get(p), ...d }), delete: async () => store.delete(p),
  create: async d => { if (store.has(p)) { const e = new Error('exists'); e.code = 6; throw e; } store.set(p, d); } });
const query = (c, cons = []) => ({ where: (f, op, v) => query(c, [...cons, [f, v]]), get: async () => ({ docs: colDocs(c, cons), size: colDocs(c, cons).length }) });
const fs = { doc: docRef, collection: c => ({ ...query(c), doc: id => (id ? docRef(`${c}/${id}`) : { ...docRef(`${c}/auto${++auto}`), id: `auto${auto}` }), add: async d => { store.set(`${c}/auto${++auto}`, d); return { id: 'x' }; } }),
  runTransaction: async fn => fn({ get: async r => r.get(), update: (r, d) => r.update(d), set: (r, d) => r.set(d) }), batch: () => ({ set() {}, update() {}, delete() {}, commit: async () => { } }) };
class HttpsError extends Error { constructor(code, m) { super(m); this.code = code; } }
const mocks = {
  'firebase-functions/v2/https': { onCall: (a, b) => b || a, onRequest: (o, fn) => fn, HttpsError }, 'firebase-functions/v2/firestore': { onDocumentCreated: (p, fn) => fn, onDocumentUpdated: (p, fn) => fn },
  'firebase-functions/v2/scheduler': { onSchedule: (o, fn) => fn }, 'firebase-functions/v2': { setGlobalOptions() {} },
  'firebase-admin': Object.assign(() => {}, { initializeApp() {}, auth: () => ({ deleteUser: async u => deletedAuth.push(u) }), firestore: Object.assign(() => fs, { FieldValue: { serverTimestamp: () => 'TS', delete: () => null, increment: n => n, arrayUnion: (...a) => a }, Timestamp: { now: () => 'now' } }) }),
  nodemailer: { createTransport: () => ({ sendMail: async () => { } }) }
};
const orig = Module._load; Module._load = function (r, ...a) { return mocks[r] || orig.call(this, r, ...a); };
const F = require('../index.js'); Module._load = orig;
const L = require('../logic');
const set = (p, d) => store.set(p, d);
set('users/sa', { role: 'superAdmin', active: true, name: 'Admin', email: 'a@x.com' }); set('users/pa', { role: 'plantAdmin', active: true, plantId: 'P1', name: 'PA', email: 'pa@x.com' }); set('users/u9', { role: 'trainer', active: true, plantId: 'P1', name: 'T', email: 't@x.com' });
set('plants/P1', { name: 'Plant One', active: true }); set('plants/P2', { name: 'Plant Two', active: true }); set('departments/D1', { name: 'Welding' }); set('designations/G1', { name: 'Operator' });
set('employees/P1__E001', { code: 'E001', name: 'Ravi Kumar', plantId: 'P1', departmentId: 'D1', designationId: 'G1', status: 'Active', category: 'Operator' });
set('employees/P1__E002', { code: 'E002', name: 'Sita', plantId: 'P1', status: 'Active' });
set('trainingModules/M1', { name: 'Safety', plantId: 'P1', certificate: true, maxAttempts: 2, passPct: 60 });
set('trainingAssignments/A1', { plantId: 'P1', employeeId: 'P1__E001', employeeCode: 'E001', employeeName: 'Ravi Kumar', departmentId: 'D1', moduleId: 'M1', moduleName: 'Safety', status: 'Pending', attempts: 0, dueDate: L.today(), type: 'training' });
const Qs = [{ id: 'q1', text: 'Red means?', options: ['Go', 'Stop'], marks: 1 }, { id: 'q2', text: 'PPE?', options: ['Optional', 'Mandatory'], marks: 1, tr: { hi: { text: 'पीपीई?', options: ['वैकल्पिक', 'अनिवार्य'] } } }];
set('assessments/X1', { plantId: 'P1', title: 'Safety exam', method: 'MCQ (online)', moduleId: 'M1', passPct: 60, active: true, questions: Qs, timeLimitMin: 10, showResult: true, showAnswers: 'afterSubmit', allowCertificate: true });
set('assessmentKeys/X1', { plantId: 'P1', answers: { q1: 1, q2: 1 } });
// no sign-in needs the supervisor's session PIN
set('sessionPins/exam__X1', { pins: { P1: { pin: '123456', expiresAt: Date.now() + 3600000 } } });
for (const k of ['examLookup', 'examStart']) { const f0 = F[k]; F[k] = r => f0({ ...r, data: { pin: '123456', ...r.data } }); F[k + 'Raw'] = f0; }
let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };
const rej = (p, re) => assert.rejects(p, e => re.test(e.message));
(async () => {
  await T('lookup: employee code only – name, department, designation, plant are picked from the register', async () => {
    const r = await F.examLookup({ data: { examId: 'X1', code: ' e001 ' } });
    assert.deepStrictEqual(r.employee, { name: 'Ravi Kumar', code: 'E001', department: 'Welding', designation: 'Operator', plant: 'Plant One', category: 'Operator' });
    assert.strictEqual(r.exam.timeLimitMin, 10); assert.strictEqual(r.exam.attempt, 1); assert.ok(!JSON.stringify(r).includes('Stop'), 'no questions at lookup');
  });
  await T('unknown code, unassigned employee, bad link are refused', async () => {
    await rej(F.examLookup({ data: { examId: 'X1', code: 'NOPE' } }), /not found/); await rej(F.examLookup({ data: { examId: 'X1', code: 'E002' } }), /not assigned/);
    await rej(F.examLookup({ data: { examId: 'zzz', code: 'E001' } }), /not valid/); await rej(F.examLookup({ data: { examId: 'X1', code: '' } }), /Enter your employee code/);
  });
  await T('start window: not yet open / already closed', async () => {
    set('assessments/X1', { ...store.get('assessments/X1'), startAt: '2099-01-01T09:00' }); await rej(F.examLookup({ data: { examId: 'X1', code: 'E001' } }), /opens on 2099-01-01 at 09:00/);
    set('assessments/X1', { ...store.get('assessments/X1'), startAt: '2020-01-01T09:00', endAt: '2020-01-02T09:00' }); await rej(F.examLookup({ data: { examId: 'X1', code: 'E001' } }), /over/);
    set('assessments/X1', { ...store.get('assessments/X1'), startAt: '', endAt: '' });
  });
  await T('session PIN: staff create it, without it nothing is shown, other plants refused, guessing is blocked', async () => {
    const look = d => F.examLookupRaw({ data: { examId: 'X1', code: 'E001', ...d } });
    await rej(look({}), /Enter the session PIN/); await rej(look({ pin: '000000' }), /Wrong session PIN/);
    await rej(F.examStartRaw({ data: { examId: 'X1', code: 'E001' } }), /Enter the session PIN/);
    await rej(F.examLookupRaw({ auth: { uid: 'stranger' }, data: { examId: 'X1', code: 'E001' } }), /Enter the session PIN/);   // Firebase login without a DOJO user
    await F.examLookupRaw({ auth: { uid: 'u9' }, data: { examId: 'X1', code: 'E001' } });                                        // signed-in staff need none
    await rej(F.sessionPin({ data: { kind: 'exam', id: 'X1', action: 'new' } }), /Sign in/);
    set('users/other', { role: 'trainer', active: true, plantId: 'P2', name: 'O' }); await rej(F.sessionPin({ auth: { uid: 'other' }, data: { kind: 'exam', id: 'X1', action: 'new' } }), /Not allowed/);
    const made = await F.sessionPin({ auth: { uid: 'u9' }, data: { kind: 'exam', id: 'X1', action: 'new', hours: 1 } });
    assert.match(made.pin, /^\d{6}$/); assert.strictEqual((await F.sessionPin({ auth: { uid: 'u9' }, data: { kind: 'exam', id: 'X1' } })).pin, made.pin);
    await look({ pin: made.pin });
    const wrong = made.pin === '000000' ? '000001' : '000000';
    for (let i = 0; i < 30; i++) await rej(look({ pin: wrong }), /Wrong session PIN/);
    await rej(look({ pin: made.pin }), /Too many wrong PIN/);
    const next = await F.sessionPin({ auth: { uid: 'u9' }, data: { kind: 'exam', id: 'X1', action: 'new' } }); await look({ pin: next.pin });
    await F.sessionPin({ auth: { uid: 'u9' }, data: { kind: 'exam', id: 'X1', action: 'end' } }); await rej(look({ pin: next.pin }), /not open/);
    set('sessionPins/exam__X1', { pins: { P1: { pin: '123456', expiresAt: Date.now() - 1 } } }); await rej(look({ pin: '123456' }), /not open/);
    set('sessionPins/exam__X1', { pins: { P1: { pin: '123456', expiresAt: Date.now() + 3600000 } } });
  });
  let ses;
  await T('translate: English master is translated once, typed text wins, cached, no answers leak', async () => {
    const sent = []; const realFetch = global.fetch;
    mocks['firebase-admin'].credential = { applicationDefault: () => ({ getAccessToken: async () => ({ access_token: 't' }) }) };
    global.fetch = async (url, o) => { const b = JSON.parse(o.body); sent.push(...b.contents); return { ok: true, json: async () => ({ translations: b.contents.map(c => ({ translatedText: 'HI ' + c })) }) }; };
    set('examSessions/t1', { assessmentId: 'X1', assignmentId: 'A1', submitted: false, expiresAt: 0 });
    const r = await F.examTranslate({ data: { sessionId: 't1', lang: 'hi' } });
    assert.deepStrictEqual(r.tr.q1, { text: 'HI Red means?', options: ['HI Go', 'HI Stop'] });
    assert.deepStrictEqual(r.tr.q2, { text: 'पीपीई?', options: ['वैकल्पिक', 'अनिवार्य'] });
    assert.deepStrictEqual(sent, ['Red means?', 'Go', 'Stop']);
    await F.examTranslate({ data: { sessionId: 't1', lang: 'hi' } }); assert.strictEqual(sent.length, 3, 'second time comes from the cache');
    await rej(F.examTranslate({ data: { sessionId: 't1', lang: 'xx' } }), /not available/); await rej(F.examTranslate({ data: { sessionId: 'nope', lang: 'hi' } }), /not found/);
    global.fetch = async () => ({ ok: false, status: 403, text: async () => 'API disabled' });
    await rej(F.examTranslate({ data: { sessionId: 't1', lang: 'ta' } }), /Translation is not available/);
    set('examSessions/t1', { ...store.get('examSessions/t1'), submitted: true }); await rej(F.examTranslate({ data: { sessionId: 't1', lang: 'hi' } }), /closed/);
    store.delete('examSessions/t1'); global.fetch = realFetch;
  });
  await T('start: questions without answers, server timer; refresh resumes the same session', async () => {
    const r = await F.examStart({ data: { examId: 'X1', code: 'E001' } }); ses = r;
    assert.strictEqual(r.questions.length, 2); assert.ok(!JSON.stringify(r.questions).includes('correct')); assert.ok(r.expiresAt - r.now >= 599000 && r.expiresAt - r.now <= 601000);
    const r2 = await F.examStart({ data: { examId: 'X1', code: 'E001' } }); assert.strictEqual(r2.sessionId, r.sessionId); assert.strictEqual(r2.expiresAt, r.expiresAt);
  });
  await T('submit after the time limit is refused', async () => {
    const id = 'late1'; set(`examSessions/${id}`, { assessmentId: 'X1', assignmentId: 'A1', submitted: false, expiresAt: Date.now() - 120000 });
    await rej(F.examSubmit({ data: { sessionId: id, answers: { q1: 1, q2: 1 } } }), /Time is over/); assert.strictEqual(store.get('trainingAssignments/A1').attempts, 0);
  });
  await T('wrong answers → fail, attempt counted, result and review shown, no certificate', async () => {
    set('examSessions/w1', { assessmentId: 'X1', assignmentId: 'A1', submitted: false, expiresAt: 0 });
    const r = await F.examSubmit({ data: { sessionId: 'w1', answers: { q1: 0, q2: 0 } } });
    assert.strictEqual(r.result, 'Fail'); assert.strictEqual(r.pct, 0); assert.deepStrictEqual(r.review, [{ id: 'q1', picked: 0, correct: 1 }, { id: 'q2', picked: 0, correct: 1 }]); assert.ok(!r.certificate);
    assert.strictEqual(store.get('trainingAssignments/A1').attempts, 1); assert.strictEqual(store.get('trainingAssignments/A1').status, 'Reassessment Required');
    await rej(F.examSubmit({ data: { sessionId: 'w1', answers: {} } }), /already submitted/);
  });
  await T('correct answers → pass, assignment completed, provisional certificate offered', async () => {
    const r = await F.examSubmit({ data: { sessionId: ses.sessionId, answers: { q1: 1, q2: 1 } } });
    assert.strictEqual(r.result, 'Pass'); assert.strictEqual(r.pct, 100); assert.strictEqual(store.get('trainingAssignments/A1').status, 'Completed');
    assert.strictEqual(r.certificate.employeeName, 'Ravi Kumar'); assert.strictEqual(r.certificate.departmentName, 'Welding'); assert.strictEqual(r.certificate.provisional, true);
    assert.ok([...store.keys()].some(k => k.startsWith('assessmentResults/'))); await rej(F.examLookup({ data: { examId: 'X1', code: 'E001' } }), /already passed/);
  });
  await T('settings can hide the result, the answers and the certificate', async () => {
    set('trainingAssignments/A1', { ...store.get('trainingAssignments/A1'), status: 'Pending', attempts: 0 }); set('assessments/X1', { ...store.get('assessments/X1'), showResult: false, showAnswers: 'never', allowCertificate: false });
    set('examSessions/h1', { assessmentId: 'X1', assignmentId: 'A1', submitted: false, expiresAt: 0 }); const r = await F.examSubmit({ data: { sessionId: 'h1', answers: { q1: 1, q2: 1 } } });
    assert.deepStrictEqual(r, { submitted: true, showResult: false });
  });
  await T('Super Admin can switch public exams off', async () => {
    set('systemSettings/public', { exam: false }); await assert.rejects(F.examLookup({ data: { examId: 'X1', code: 'E001' } }), e => e.code === 'permission-denied'); store.delete('systemSettings/public');
  });
  await T('Top Management summary: no sign-in, totals + per-plant rows, switchable', async () => {
    set('trainingAssignments/A2', { plantId: 'P2', employeeId: 'P2__E9', moduleId: 'M2', status: 'Pending', dueDate: '2000-01-01', type: 'training' });
    const r = await F.topMgmt({ data: {} }); assert.strictEqual(r.kpi.assigned, 2); assert.strictEqual(r.kpi.completed, 1); assert.strictEqual(r.kpi.overdue, 1); assert.strictEqual(r.kpi.completionPct, 50); assert.strictEqual(r.byPlant.length, 2); assert.strictEqual(r.trend.length, 12);
    const p1 = await F.topMgmt({ data: { plantId: 'P1', year: new Date().getFullYear() } }); assert.strictEqual(p1.kpi.assigned, 1); assert.strictEqual(p1.byPlant.length, 0);
    assert.ok(!JSON.stringify(r).includes('Ravi'), 'no personal data in the summary');
    store.set('systemSettings/public', { topMgmt: false }); await assert.rejects(F.topMgmt({ data: { plantId: 'P2' } }), e => e.code === 'permission-denied'); store.delete('systemSettings/public');
  });
  await T('delete user: Super Admin only, not yourself', async () => {
    await assert.rejects(F.manageUser({ auth: { uid: 'pa' }, data: { action: 'delete', uid: 'u9' } }), e => e.code === 'permission-denied');
    await assert.rejects(F.manageUser({ auth: { uid: 'sa' }, data: { action: 'delete', uid: 'sa' } }), e => /yourself|own account/.test(e.message));
    assert.deepStrictEqual(await F.manageUser({ auth: { uid: 'sa' }, data: { action: 'delete', uid: 'u9' } }), { ok: true });
    assert.ok(!store.has('users/u9')); assert.deepStrictEqual(deletedAuth, ['u9']); assert.ok(store.get('employees/P1__E001'));
  });
  await T('certificate QR: verify shows genuine / pending, never unknown ids', async () => {
    set('certificates/C1', { plantId: 'P1', employeeName: 'Ravi Kumar', employeeCode: 'E001', moduleName: 'Safety', score: 100, completedDate: '2026-12-20', status: 'Issued', certNo: 'P1/2026/ABC' });
    set('certificates/C2', { plantId: 'P1', employeeName: 'Sita', employeeCode: 'E002', moduleName: 'Safety', status: 'Pending Approval', certNo: '' });
    const a = await F.certVerify({ data: { id: 'C1' } }); assert.strictEqual(a.valid, true); assert.strictEqual(a.plant, 'Plant One'); assert.strictEqual(a.certNo, 'P1/2026/ABC');
    assert.strictEqual((await F.certVerify({ data: { id: 'C2' } })).valid, false); await rej(F.certVerify({ data: { id: 'nope' } }), /not found/); await rej(F.certVerify({ data: { id: '' } }), /not found/);
  });
  console.log(`${n} public exam / top management / user delete tests passed`);
})().catch(e => { console.error(e); process.exit(1); });
