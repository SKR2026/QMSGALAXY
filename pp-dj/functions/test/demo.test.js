// Demo-data backend test: loads the REAL functions/index.js with mocked firebase modules and an in-memory Firestore,
// then checks seed → status → clear, role protection, isolation of real data and that demo plants never send e-mail.
// Run: node functions/test/demo.test.js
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
  'firebase-functions/v2/firestore': { onDocumentCreated: (p, h) => h, onDocumentUpdated: (p, h) => h, onDocumentWritten: (p, h) => h, onDocumentDeleted: (p, h) => h },
  'firebase-functions/v2/scheduler': { onSchedule: (o, h) => h }, 'firebase-functions/v2': { setGlobalOptions() {} },
  'firebase-admin': Object.assign({ initializeApp() {}, auth: () => ({}) }, { firestore: Object.assign(() => fakeDb, { FieldValue: { serverTimestamp: () => ({ __ts: 1 }), arrayUnion: (...v) => v } }) }),
  nodemailer: { createTransport: () => ({ sendMail: async m => { SENT.push(m); } }) }
};
const orig = Module._load; Module._load = function (req, ...r) { return mocks[req] || orig.call(this, req, ...r); };
const fn = require(path.join(__dirname, '..', 'index.js')); const DEMO = require('../demo');
let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };
const asUser = (uid) => ({ auth: { uid }, data: {} });
const count = f => Object.keys(DB).filter(k => f(DB[k], k)).length;
const isDemoDoc = d => d.isDemo === true || DEMO.isDemoPlant(d.plantId);

(async () => {
  DB['users/sa'] = { role: 'superAdmin', active: true, name: 'Super' }; DB['users/pa'] = { role: 'plantAdmin', active: true, name: 'PA', plantId: 'real1' }; DB['plants/real1'] = { name: 'Real', active: true }; DB['systemSettings/notifications'] = {};
  DB['employees/real1__E1'] = { plantId: 'real1', code: 'E1', name: 'Real Emp', status: 'Active', doj: '2020-01-01' }; DB['trainingAssignments/real_a1'] = { plantId: 'real1', employeeId: 'real1__E1', status: 'Pending' };
  const real = JSON.stringify(Object.entries(DB).filter(([k]) => !k.startsWith('activityLogs')));

  await T('only a Super Admin may seed / clear / read status', async () => {
    for (const f of ['seedDemoData', 'clearDemoData', 'demoDataStatus']) { await assert.rejects(() => fn[f](asUser('pa')), e => e.code === 'permission-denied'); await assert.rejects(() => fn[f]({ data: {} }), e => e.code === 'unauthenticated'); }
  });
  await T('status on an empty system → 0', async () => { const s = await fn.demoDataStatus(asUser('sa')); assert.strictEqual(s.total, 0); });
  let seeded;
  await T('seed writes ~2,000 tagged records in two demo plants (batches ≤ 400)', async () => {
    seeded = await fn.seedDemoData(asUser('sa')); assert.ok(seeded.written > 1500, 'written ' + seeded.written);
    assert.strictEqual(count((d, k) => k.startsWith('plants/demo_')), 2);
    assert.ok(count(isDemoDoc) >= seeded.written, 'every written record is demo-tagged');
    assert.ok(Object.entries(DB).filter(([k]) => k.startsWith('employees/demo_p')).every(([k, d]) => d.isDemo && d.createdAt), 'timestamps and flags present');
  });
  await T('real data is untouched by seeding', async () => { assert.strictEqual(JSON.stringify(Object.entries(DB).filter(([k]) => !k.startsWith('activityLogs') && !k.startsWith('masters/seed_') && !isDemoDoc(DB[k]) && !k.startsWith('plants/demo_'))), real); });
  await T('demo log entries carry no address and are never queued; a refresh drops stale demo records but keeps what was typed in', async () => {
    assert.ok(Object.entries(DB).filter(([k]) => k.startsWith('notifications/')).every(([, d]) => d.status === 'Skipped' && !d.to.length));
    DB['trainingPlans/demo_stale'] = { plantId: 'demo_p1', isDemo: true }; DB['trainingPlans/typed'] = { plantId: 'demo_p1' };
    await fn.seedDemoData(asUser('sa')); assert.ok(!DB['trainingPlans/demo_stale']); assert.ok(DB['trainingPlans/typed']); delete DB['trainingPlans/typed'];
  });
  await T('status reports the records per collection', async () => { const s = await fn.demoDataStatus(asUser('sa')); assert.ok(s.total >= seeded.written); assert.strictEqual(s.plants, 2); assert.strictEqual(s.byCollection.employees, 52); });
  await T('seeding again is idempotent (same document ids, no growth)', async () => { const before = Object.keys(DB).length; await fn.seedDemoData(asUser('sa')); assert.strictEqual(Object.keys(DB).length, before + 1 /* one more audit log */); });
  await T('no e-mail can be queued for a demo plant (trigger + notify guard)', async () => {
    const before = count((d, k) => k.startsWith('notifications/') && d.status !== 'Skipped');
    await fn.onEmployeeCreated({ params: { id: 'demo_p1__DP1001' }, data: { data: () => DB['employees/demo_p1__DP1001'] } });
    await fn.onAssignmentCreated({ params: { id: 'x' }, data: { data: () => ({ ...DB['trainingAssignments/demo_p1_pl_001__DP1001'] || Object.values(DB).find(d => d.moduleId && d.type === 'existing'), isDemo: false, plantId: 'demo_p1', type: 'existing' }) } });
    DB['employees/demo_p1__MANUAL'] = { plantId: 'demo_p1', code: 'MANUAL', name: 'Added by hand', status: 'Active', doj: new Date().toISOString().slice(0, 10), email: 'real@person.com' };
    await fn.onEmployeeCreated({ params: { id: 'demo_p1__MANUAL' }, data: { data: () => DB['employees/demo_p1__MANUAL'] } });
    assert.strictEqual(count((d, k) => k.startsWith('notifications/') && d.status !== 'Skipped'), before, 'no notifications queued'); assert.strictEqual(SENT.length, 0);
  });
  await T('daily job skips demo plants (no refresher assignments, no mail)', async () => {
    const beforeA = count((d, k) => k.startsWith('trainingAssignments/'));
    await fn.dailyJobs(); assert.strictEqual(count((d, k) => k.startsWith('notifications/') && d.status !== 'Skipped'), 0); assert.strictEqual(count((d, k) => k.startsWith('trainingAssignments/')), beforeA);
  });
  await T('clear removes every demo record and anything created inside a demo plant – and nothing else', async () => {
    const c = await fn.clearDemoData(asUser('sa')); assert.ok(c.deleted > seeded.written);
    assert.strictEqual(count((d, k) => isDemoDoc(d) || k.startsWith('plants/demo_')), 0, 'no demo record remains');
    assert.strictEqual(JSON.stringify(Object.entries(DB).filter(([k]) => !k.startsWith('activityLogs') && !k.startsWith('masters/seed_'))), real, 'real records identical');
    const s = await fn.demoDataStatus(asUser('sa')); assert.strictEqual(s.total, 0);
  });
  await T('logins are never deleted: a user in a demo plant is reported, not removed', async () => {
    await fn.seedDemoData(asUser('sa')); DB['users/demo_login'] = { role: 'trainer', active: true, plantId: 'demo_p1', name: 'Demo trainer' };
    const s = await fn.demoDataStatus(asUser('sa')); assert.strictEqual(s.usersInDemoPlants, 1); await fn.clearDemoData(asUser('sa')); assert.ok(DB['users/demo_login'], 'user kept');
  });
  console.log(`${n} demo backend tests passed`);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
