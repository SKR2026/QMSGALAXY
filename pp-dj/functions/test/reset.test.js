// Unit tests for reset.js with an in-memory Firestore / Auth / Storage
const assert = require('assert'), R = require('../reset');
function fake(data) {
  const DB = JSON.parse(JSON.stringify(data)), gone = { users: [], files: [] };
  const coll = (c, max = Infinity) => {
    const get = async () => { const docs = Object.entries(DB[c] || {}).slice(0, max).map(([id, d]) => ({ id, data: () => d, ref: { c, id, delete: async () => { delete DB[c][id]; } } })); return { docs, size: docs.length }; };
    return { get, select: () => ({ get }), limit: n => coll(c, n) };
  };
  return { DB, gone, db: { collection: c => coll(c), batch: () => { const l = []; return { delete: r => l.push(r), commit: async () => { assert.ok(l.length <= 500); l.forEach(r => delete DB[r.c][r.id]); } }; } },
    auth: { deleteUser: async id => { if (id === 'stuck') throw new Error('nope'); gone.users.push(id); } }, bucket: { file: p => ({ delete: async () => { gone.files.push(p); } }) } };
}
const many = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`a${i}`, { plantId: 'p' }]));
const SEED = { trainingAssignments: many(950), defectLearning: { d: { photo: { path: 'plants/p/defects/x.jpg' } } }, employees: { e: { photo: { path: 'plants/p/employee-photos/e.jpg' } } },
  learningMaterials: { m: { file: { path: 'plants/p/library/a.pdf' }, revisions: [{ file: { path: 'plants/p/library/old.pdf' } }] } }, plants: { p: {} }, systemSettings: { branding: { logo: 'x' } }, mailConfig: { gmail: {} }, attendanceKeys: { k: {} },
  users: { boss: { role: 'superAdmin' }, hd: { role: 'deptHead' }, stuck: { role: 'trainer', email: 's@x' } } };
let n = 0; const T = async (name, fn) => { await fn(); n++; console.log('  ✓', name); };
(async () => {
  await T('records only: transactions go (in batches), set-up and logins stay', async () => {
    const f = fake(SEED), r = await R.run({ ...f, mode: 'records' });
    assert.strictEqual(r.deleted, 951); assert.strictEqual(Object.keys(f.DB.trainingAssignments).length, 0); assert.ok(f.DB.employees.e && f.DB.plants.p && f.DB.learningMaterials.m);
    assert.deepStrictEqual(f.gone.files, ['plants/p/defects/x.jpg']); assert.strictEqual(Object.keys(f.DB.users).length, 3);
  });
  await T('everything: set-up and attached files go too; settings, mail set-up and API key stay', async () => {
    const f = fake(SEED); await R.run({ ...f, mode: 'all' });
    for (const c of R.colsFor('all')) assert.strictEqual(Object.keys(f.DB[c] || {}).length, 0, c);
    assert.ok(f.DB.systemSettings.branding && f.DB.mailConfig.gmail && f.DB.attendanceKeys.k); assert.strictEqual(f.gone.files.length, 4);
  });
  await T('logins: Super Admin is never deleted, a failure is reported', async () => {
    const f = fake(SEED), r = await R.run({ ...f, mode: 'records', logins: true });
    assert.deepStrictEqual(Object.keys(f.DB.users), ['boss', 'stuck']); assert.strictEqual(r.logins, 1); assert.deepStrictEqual(r.loginsNotDeleted, ['s@x']);
  });
  await T('status counts, and an unknown mode is refused', async () => {
    const f = fake(SEED), s = await R.status(f.db);
    assert.strictEqual(s.records.trainingAssignments, 950); assert.strictEqual(s.setup.employees, 1); assert.strictEqual(s.logins, 2);
    await assert.rejects(() => R.run({ ...f, mode: 'x' }));
  });
  console.log(`${n} reset tests passed`);
})().catch(e => { console.error(e); process.exit(1); });
