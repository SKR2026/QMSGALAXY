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
  runTransaction: async fn => fn({ get: async r => r.get(), update: (r, d) => r.update(d), set: (r, d) => r.set(d) }), batch: () => { const q = []; return { set: (r, d) => q.push(() => r.set(d)), update() {}, delete() {}, commit: async () => { for (const f of q) await f(); } }; } };
class HttpsError extends Error { constructor(code, m) { super(m); this.code = code; } }
const mocks = {
  'firebase-functions/v2/https': { onCall: (a, b) => b || a, onRequest: (o, fn) => fn, HttpsError }, 'firebase-functions/v2/firestore': { onDocumentCreated: (p, fn) => fn, onDocumentUpdated: (p, fn) => fn, onDocumentWritten: (p, fn) => fn, onDocumentDeleted: (p, fn) => fn },
  'firebase-functions/v2/scheduler': { onSchedule: (o, fn) => fn }, 'firebase-functions/v2': { setGlobalOptions() {} },
  'firebase-admin': Object.assign(() => {}, { initializeApp() {}, auth: () => ({ deleteUser: async u => deletedAuth.push(u) }), firestore: Object.assign(() => fs, { FieldValue: { serverTimestamp: () => 'TS', delete: () => null, increment: n => n, arrayUnion: (...a) => a }, Timestamp: { now: () => 'now' } }) }),
  nodemailer: { createTransport: () => ({ sendMail: async () => { } }) }
};
const orig = Module._load; Module._load = function (r, ...a) { return mocks[r] || orig.call(this, r, ...a); };
const F = require('../index.js'); Module._load = orig;
const L = require('../logic'); const set = (p, d) => store.set(p, d);
set('users/sa', { role: 'superAdmin', active: true, name: 'Admin' }); set('users/pa', { role: 'plantAdmin', active: true, plantId: 'P1', name: 'PA' }); set('users/tr', { role: 'trainer', active: true, plantId: 'P1', name: 'T' });
set('plants/P1', { name: 'Plant One', active: true }); set('plants/P2', { name: 'Plant Two', active: true });
set('employees/P1__E1', { code: 'E1', plantId: 'P1', empType: 'Permanent' }); set('employees/P1__E2', { code: 'E2', plantId: 'P1', empType: 'Contract' }); set('employees/P2__E1', { code: 'E1', plantId: 'P2', empType: 'Permanent' });
const rej = (p, re) => assert.rejects(p, e => re.test(e.message)); let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };
const call = (fn, uid, data) => F[fn]({ auth: uid && { uid }, data });
const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
const hit = async (method, headers, body) => { const r = res(); await F.attendanceApi({ method, body, get: h => headers[h.toLowerCase()] }, r); return r; };
(async () => {
  await T('status words: P / A / leave / half day / weekly off, unknown rejected', async () => {
    assert.deepStrictEqual(['P', 'present', 'A', 'CL', 'HD', 'WO', 'H', 'xyz'].map(L.attendanceKind), ['present', 'present', 'absent', 'absent', 'half', 'off', 'off', null]);
  });
  await T('summary: headcount, working days, absent man-days, permanent/contract split; weekly offs ignored', async () => {
    const s = L.summariseAttendance([{ employeeId: 'a', date: 'd1', kind: 'present', permanent: true }, { employeeId: 'a', date: 'd2', kind: 'absent', permanent: true }, { employeeId: 'b', date: 'd1', kind: 'half', permanent: false }, { employeeId: 'b', date: 'd2', kind: 'present', permanent: false }, { employeeId: 'a', date: 'd3', kind: 'off', permanent: true }]);
    assert.deepStrictEqual(s, { headcount: 2, workingDays: 2, absentManDays: 1.5, headcountPermanent: 1, absentPermanent: 1, headcountContract: 1, absentContract: 0.5 });
  });
  await T('upload: plant admin saves daily rows, bad rows are reported, absenteeism month record is created', async () => {
    const r = await call('attendanceUpload', 'pa', { plantId: 'P2', records: [
      { employeeCode: 'e1', date: '2026-12-01', status: 'P' }, { employeeCode: 'E1', date: '02-12-2026', status: 'A' }, { employeeCode: 'E2', date: '2026-12-01', status: 'HD' }, { employeeCode: 'E2', date: '2026-12-02', status: 'P' },
      { employeeCode: 'E9', date: '2026-12-01', status: 'P' }, { employeeCode: 'E1', date: 'bad', status: 'P' }, { employeeCode: 'E1', date: '2026-12-03', status: '??' }] });
    assert.strictEqual(r.saved, 4); assert.strictEqual(r.rejectedCount, 3); assert.deepStrictEqual(r.months, ['2026-12']);
    assert.ok(/not found/.test(r.rejected[0].reason)); assert.ok(store.has('attendanceDaily/P1__E1__2026-12-02'));
    const a = store.get('absenteeismRecords/P1__2026-12'); assert.strictEqual(a.headcount, 2); assert.strictEqual(a.workingDays, 2); assert.strictEqual(a.absentManDays, 1.5); assert.strictEqual(a.plantId, 'P1'); assert.ok(!store.has('attendanceDaily/P2__E1__2026-12-01'));
  });
  await T('re-upload of the same day replaces it (no double counting)', async () => {
    await call('attendanceUpload', 'pa', { records: [{ employeeCode: 'E1', date: '2026-12-02', status: 'P' }] });
    assert.strictEqual(store.get('absenteeismRecords/P1__2026-12').absentManDays, 0.5);
  });
  await T('trainer cannot upload; empty list refused', async () => { await rej(call('attendanceUpload', 'tr', { records: [{}] }), /Not allowed/); await rej(call('attendanceUpload', 'pa', { records: [] }), /No attendance/); });
  let key;
  await T('API key: Super Admin only, shown once, only the hash is stored', async () => {
    await rej(call('attendanceKey', 'pa', { plantId: 'P1' }), /Not allowed/); await rej(call('attendanceKey', 'sa', {}), /Valid plant/);
    const r = await call('attendanceKey', 'sa', { plantId: 'P1' }); key = r.key; assert.strictEqual(r.plantId, 'P1'); assert.ok(/^dj_[0-9a-f]{48}$/.test(key));
    assert.ok(!JSON.stringify(store.get('attendanceKeys/P1')).includes(key)); await rej(call('attendanceKey', 'tr', {}), /Not allowed/);
  });
  await T('API: key required, wrong key refused, POST only', async () => {
    assert.strictEqual((await hit('POST', {}, {})).code, 401); assert.strictEqual((await hit('POST', { 'x-api-key': 'nope' }, {})).code, 401); assert.strictEqual((await hit('GET', { 'x-api-key': key }, {})).code, 405);
  });
  await T('API: valid key saves records for its own plant and returns a summary', async () => {
    const r = await hit('POST', { 'x-api-key': key }, { records: [{ employeeCode: 'E1', date: '2026-12-04', status: 'A' }, { employeeCode: 'E2', date: '2026-12-04', status: 'P' }, { code: 'ZZ', date: '2026-12-04', status: 'P' }] });
    assert.strictEqual(r.code, 200); assert.strictEqual(r.body.saved, 2); assert.strictEqual(r.body.rejectedCount, 1); assert.strictEqual(store.get('absenteeismRecords/P1__2026-12').workingDays, 3);
    assert.strictEqual((await hit('POST', { authorization: 'Bearer ' + key }, { records: [] })).code, 400);
  });
  await T('revoked key stops working', async () => { await call('attendanceKey', 'sa', { plantId: 'P1', action: 'revoke' }); assert.strictEqual((await hit('POST', { 'x-api-key': key }, { records: [{}] })).code, 401); });
  console.log(`\n${n} attendance tests passed`);
})().catch(e => { console.error(e); process.exit(1); });
