// Top Management dashboard snapshot: loads the REAL functions/index.js (mocked firebase, in-memory Firestore), seeds the demo data,
// checks the no-sign-in function is switchable, returns every dataset the Super Admin dashboard needs and carries NO personal data.
// Also writes tests/topmgmt/snapshot.json for the browser-side test (node tests/topmgmt/run.mjs). Run: node functions/test/topmgmt.test.js
const assert = require('assert'), Module = require('module'), path = require('path');
const DB = {};                                                      // path-keyed store: { 'col/id': data }
const SENT = [];
const mkSnap = (p, d) => ({ id: p.split('/').pop(), exists: d !== undefined, data: () => d && JSON.parse(JSON.stringify(d)), ref: mkDoc(p) });
function mkDoc(p) { return { path: p, id: p.split('/').pop(), get: async () => mkSnap(p, DB[p]), set: async (d, o) => { DB[p] = o?.merge ? { ...DB[p], ...d } : d; }, create: async d => { if (DB[p]) { const e = new Error('ALREADY_EXISTS'); e.code = 6; throw e; } DB[p] = d; }, update: async d => { if (!DB[p]) throw new Error('NOT_FOUND ' + p); DB[p] = { ...DB[p], ...d }; }, delete: async () => { delete DB[p]; } }; }
const colSnap = (name, f) => Object.keys(DB).filter(k => k.startsWith(name + '/') && !k.slice(name.length + 1).includes('/')).filter(k => f(DB[k])).map(k => mkSnap(k, DB[k]));
function mkQuery(name, cons = []) {
  const q = { where: (f, op, v) => mkQuery(name, [...cons, [f, op, v]]), select: () => q, limit: () => q, orderBy: () => q,
    get: async () => { const docs = colSnap(name, d => cons.every(([f, op, v]) => op === '==' ? d[f] === v : op === 'in' ? v.includes(d[f]) : op === '>=' ? d[f] >= v : op === '<=' ? d[f] <= v : true)); return { docs, size: docs.length, empty: !docs.length, forEach: fn => docs.forEach(fn) }; },
    add: async d => { const id = 'auto' + Math.random().toString(36).slice(2, 9); DB[`${name}/${id}`] = d; return mkDoc(`${name}/${id}`); } };
  return q;
}
const fakeDb = { collection: n => mkQuery(n), doc: mkDoc, getAll: async (...refs) => refs.map(r => mkSnap(r.path, DB[r.path])),
  batch: () => { const ops = []; return { set: (r, d) => ops.push(() => r.set(d)), update: (r, d) => ops.push(() => r.update(d)), delete: r => ops.push(() => r.delete()), commit: async () => { if (ops.length > 500) throw new Error('batch > 500 ops'); ops.forEach(f => f()); } }; },
  runTransaction: async f => f({ get: r => r.get(), set: (r, d) => r.set(d), update: (r, d) => r.update(d) }) };
class HttpsError extends Error { constructor(code, m) { super(m); this.code = code; } }
const wrap = (a, b) => (typeof a === 'function' ? a : b);
const mocks = {
  'firebase-functions/v2/https': { onCall: wrap, onRequest: wrap, HttpsError },
  'firebase-functions/v2/firestore': { onDocumentCreated: (p, h) => h, onDocumentUpdated: (p, h) => h },
  'firebase-functions/v2/scheduler': { onSchedule: (o, h) => h }, 'firebase-functions/v2': { setGlobalOptions() {} },
  'firebase-admin': Object.assign({ initializeApp() {}, auth: () => ({}) }, { firestore: Object.assign(() => fakeDb, { FieldValue: { serverTimestamp: () => ({ __ts: 1 }), arrayUnion: (...v) => v } }) }),
  nodemailer: { createTransport: () => ({ sendMail: async m => { SENT.push(m); } }) }
};
const orig = Module._load; Module._load = function (req, ...r) { return mocks[req] || orig.call(this, req, ...r); };
const fn = require(path.join(__dirname, '..', 'index.js')); const DEMO = require('../demo'); const fs = require('fs');
let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };
(async () => {
  const today = new Date().toISOString().slice(0, 10);
  for (const d of DEMO.build({ today, batch: 'test', ts: { __ts: 1 } })) DB[`${d.col}/${d.id}`] = d.data;
  // a real-looking person, to prove names / e-mails / phones are not exported
  DB['employees/demo_x__PII1'] = { plantId: Object.values(DB).find(d => d.isDemo && d.code)?.plantId || 'demo_p1', code: 'SECRET77', name: 'Secret Person', email: 'secret@person.test', phone: '9999999999', status: 'Active', doj: '2024-04-01', departmentId: 'd1', empType: 'Permanent', photo: { url: 'https://x/y.png' } };
  DB['trainingAssignments/demo_x_a1'] = { plantId: DB['employees/demo_x__PII1'].plantId, employeeId: 'demo_x__PII1', employeeCode: 'SECRET77', employeeName: 'Secret Person', status: 'Pending', dueDate: today, type: 'existing', moduleName: 'Safety', createdBy: 'uid123', updatedAt: { toMillis: () => 5 } };
  DB['employees/demo_x__CODE42'] = { ...DB['employees/demo_x__PII1'], code: 'CODE42' };
  DB['trainingAssignments/demo_x__CODE42__M1'] = { ...DB['trainingAssignments/demo_x_a1'], employeeId: 'demo_x__CODE42', employeeCode: 'CODE42' };
  DB['defectLearning/pii_def'] = { plantId: DB['employees/demo_x__PII1'].plantId, employeeIds: ['demo_x__CODE42'], employeeCodes: 'CODE42', identifiedByName: 'Secret Person', manRelated: true };
  let snap;
  await T('works without sign-in and returns every dataset the dashboard draws', async () => {
    snap = await fn.topMgmtDashboard({ data: {} });
    for (const k of ['plants', 'departments', 'trainingCategories', 'employees', 'asg', 'plans', 'skills', 'comp', 'rev', 'def', 'mp', 'abs', 'attr', 'vol', 'settings']) assert.ok(snap[k], 'missing ' + k);
    assert.ok(snap.employees.length > 50 && snap.asg.length > 100 && snap.plans.length > 5 && snap.mp.length > 0 && snap.abs.length > 0 && snap.def.length > 0, 'demo data is included');
    assert.ok(snap.plants.length >= 2 && snap.plants.every(p => p.id && p.name));
  });
  await T('no personal data: names, codes, e-mails, phones, photos and audit stamps are gone', async () => {
    const j = JSON.stringify(snap);
    for (const bad of ['SECRET77', 'Secret Person', 'secret@person.test', '9999999999', 'https://x/y.png', 'uid123', 'createdBy', 'updatedBy']) assert.ok(!j.includes(bad), 'leaked: ' + bad);
    const real = Object.entries(DB).filter(([k, v]) => k.startsWith('employees/') && v.name && v.name !== 'Secret Person').map(([, v]) => v.name);
    assert.ok(real.length > 20); for (const nm of real.slice(0, 60)) assert.ok(!j.includes(`"${nm}"`), 'employee name leaked: ' + nm);
    assert.ok(!j.includes('@'), 'no e-mail address'); assert.ok(snap.employees.every(e => /^Employee \d+$/.test(e.name) && e.code === ''));
    assert.ok(snap.def.every(d => !d.photo), 'no defect photographs');
  });
  await T('employee codes cannot be read from any id, and links between rows still work', async () => {
    const j = JSON.stringify(snap);
    assert.ok(!j.includes('CODE42') && !j.includes('PII1'), 'code leaked through an id or list');
    for (const [k, v] of Object.entries(DB)) if (k.startsWith('employees/')) assert.ok(!j.includes(k.split('/')[1]), 'employee id leaked: ' + k);
    const ids = new Set(snap.employees.map(e => e.id));
    assert.ok(snap.asg.every(a => !a.employeeId || ids.has(a.employeeId)), 'assignment still points at its employee');
    const d = snap.def.find(x => x.id === 'pii_def'); assert.ok(d.employeeIds.length === 1 && ids.has(d.employeeIds[0]));
  });
  await T('fields the charts need survive (status, dates, departments, level, month, volumes)', async () => {
    const e = snap.employees.find(x => x.status === 'Active'); assert.ok(e.plantId && e.doj && e.departmentId !== undefined);
    assert.ok(snap.asg.some(a => a.status === 'Completed' && a.completedDate) && snap.asg.some(a => a.dueDate && a.departmentId));
    assert.ok(snap.mp.every(r => r.month && r.level) && snap.vol.some(v => Number(v.volume) > 0) && snap.abs.every(r => r.month));
    assert.ok(snap.plans.some(p => p.plannedDate && p.status));
    assert.ok(snap.asg.every(a => typeof a.ackAt !== 'object'), 'timestamps are plain numbers');
  });
  await T('the Super Admin can switch the view off', async () => {
    DB['systemSettings/public'] = { topMgmt: false };
    await assert.rejects(fn.topMgmtDashboard({ data: {} }), e => e.code === 'permission-denied' && /switched off/.test(e.message)); delete DB['systemSettings/public'];
  });
  fs.mkdirSync(path.join(__dirname, '..', '..', 'tests', 'topmgmt'), { recursive: true }); fs.writeFileSync(path.join(__dirname, '..', '..', 'tests', 'topmgmt', 'snapshot.json'), JSON.stringify(snap));
  console.log(`${n} top-management snapshot tests passed (${Math.round(JSON.stringify(snap).length / 1024)} KB snapshot)`);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
