// Who gets the e-mail and the bell entry when a training request is raised / decided
const assert = require('assert'), Module = require('module');
const store = new Map(); let auto = 0;
const snap = (path) => ({ id: path.split('/').pop(), exists: store.has(path), data: () => store.get(path), ref: docRef(path) });
const docRef = path => ({ path, get: async () => snap(path), set: async d => store.set(path, d), update: async d => store.set(path, { ...store.get(path), ...d }),
  create: async d => { if (store.has(path)) { const e = new Error('ALREADY_EXISTS'); e.code = 6; throw e; } store.set(path, d); } });
const query = (col, filters = []) => ({ where: (f, op, v) => query(col, [...filters, [f, v]]), limit() { return this; },
  get: async () => ({ docs: [...store.keys()].filter(k => k.startsWith(col + '/') && filters.every(([f, v]) => store.get(k)[f] === v)).map(snap) }) });
const fs = { doc: docRef, collection: col => ({ ...query(col), add: async d => store.set(`${col}/auto${++auto}`, d), doc: () => { const id = `new${++auto}`; return { ...docRef(`${col}/${id}`), id }; } }),
  getAll: async (...refs) => refs.map(r => snap(r.path)), runTransaction: async fn => fn({ get: r => r.get(), update: (r, d) => r.update(d) }) };
const sent = []; let smtpDown = false;
class HttpsError extends Error { constructor(code, m) { super(m); this.code = code; } }
const pass = (a, b) => b || a;
const mocks = {
  'firebase-functions/v2/https': { onCall: pass, onRequest: pass, HttpsError }, 'firebase-functions/v2/firestore': { onDocumentCreated: pass, onDocumentUpdated: pass, onDocumentWritten: pass, onDocumentDeleted: pass },
  'firebase-functions/v2/scheduler': { onSchedule: pass }, 'firebase-functions/v2': { setGlobalOptions() {} },
  'firebase-admin': { initializeApp() {}, firestore: Object.assign(() => fs, { FieldValue: { serverTimestamp: () => 'TS' } }) }, nodemailer: { createTransport: () => ({ sendMail: async m => { if (smtpDown) throw new Error('smtp down'); sent.push(m); } }) }
};
const load = Module._load; Module._load = function (r, ...a) { return mocks[r] || load.call(this, r, ...a); };
const F = require('../index.js'); Module._load = load;

const user = (id, role, plantId, departmentId = '') => store.set(`users/${id}`, { role, plantId, departmentId, active: true, email: `${id}@x.com`, name: id });
user('sa', 'superAdmin', ''); user('pa', 'plantAdmin', 'P1'); user('head', 'deptHead', 'P1', 'D1'); user('otherHead', 'deptHead', 'P1', 'D2'); user('pa2', 'plantAdmin', 'P2'); user('trainer', 'trainer', 'P1');
const req = { plantId: 'P1', departmentId: 'D1', title: 'GD&T <basics>', proposedDate: '2027-01-10', justification: 'Need', employees: [{ name: 'Ravi', code: 'E1' }], requestedBy: 'head', requestedByName: 'Head', status: 'Pending Approval' };
const mails = () => [...store].filter(([k]) => k.startsWith('notifications/')).map(([k, v]) => ({ k: k.slice(14), to: [...v.to].sort(), status: v.status, body: v.body }));
const bells = prefix => [...store].filter(([k]) => k.startsWith(`userAlerts/${prefix}`)).map(([, v]) => v.uid).sort();
const created = (id, d) => F.onTrainingRequestCreated({ params: { id }, data: { data: () => d } });
const updated = (id, b, a) => F.onTrainingRequestUpdated({ params: { id }, data: { before: { data: () => b }, after: { data: () => a } } });

(async () => {
  await created('r1', req);
  let m = mails().find(x => x.k === 'trqNew_r1');
  assert.deepStrictEqual(m.to, ['sa@x.com']); assert.strictEqual(m.status, 'Queued'); assert.ok(m.body.includes('GD&amp;T &lt;basics&gt;') && !m.body.includes('<basics>'));
  assert.deepStrictEqual(bells('trqNew_r1'), ['sa']); console.log('  ✓ raised → Super Admin');

  const ok = { ...req, status: 'Approved', decidedByName: 'Admin' };
  await updated('r1', req, ok); await updated('r1', req, ok);                                  // redelivered event
  assert.deepStrictEqual(mails().find(x => x.k === 'trqApproved_r1').to, ['head@x.com', 'pa@x.com']);
  assert.deepStrictEqual(bells('trqApproved_r1'), ['head', 'pa']); assert.strictEqual(mails().length, 2); console.log('  ✓ approved → that Dept Head + that Plant Admin, once');

  await updated('r2', req, { ...req, status: 'Rejected', decisionRemarks: 'Budget' });
  assert.deepStrictEqual(mails().find(x => x.k === 'trqRejected_r2').to, ['head@x.com']); console.log('  ✓ rejected → Dept Head only');

  // ---- callables: direct send, scope of each role
  store.set('mailConfig/gmail', { user: 's@gmail.com', pass: 'p' }); store.set('plants/P1', { active: true }); store.set('plants/P2', { active: true });
  const emp = (id, plantId, departmentId) => store.set(`employees/${id}`, { code: id, name: id, plantId, departmentId, status: 'Active' });
  emp('a', 'P1', 'D1'); emp('b', 'P1', 'D2'); emp('c', 'P2', 'D9');
  const data = ids => ({ title: 'Kaizen', proposedDate: '2099-01-01', justification: 'Need', employeeIds: ids });
  const submit = (uid, ids) => F.submitTrainingRequest({ auth: { uid }, data: { data: data(ids) } });
  const rq = () => [...store].filter(([k]) => k.startsWith('trainingRequests/new')).map(([k, v]) => ({ id: k.split('/')[1], ...v }));
  const to = () => sent.splice(0).map(m => m.to.split(',').sort().join(','));
  const no = (p, re) => assert.rejects(p, e => re.test(e.message));

  await no(submit('head', ['a', 'b']), /own department/); await no(submit('pa', ['a', 'c']), /own plant/); await no(submit('trainer', ['a']), /Not allowed/);
  assert.strictEqual(rq().length, 0); console.log('  ✓ scope: Dept Head own department, Plant Admin own plant, others refused');

  let res = await submit('head', ['a']);
  assert.deepStrictEqual(res.mail[0].status, 'Sent'); assert.deepStrictEqual(to(), ['sa@x.com']);
  const one = rq()[0]; await created(one.id, one); assert.strictEqual(to().length, 0); console.log('  ✓ raised → Super Admin mailed at once; trigger does not resend');

  res = await F.decideTrainingRequest({ auth: { uid: 'sa' }, data: { id: one.id, approve: true } });
  assert.deepStrictEqual(to(), ['head@x.com,pa@x.com']); await updated(one.id, one, rq()[0]); assert.strictEqual(to().length, 0);
  await no(F.decideTrainingRequest({ auth: { uid: 'pa' }, data: { id: one.id, approve: true } }), /Not allowed/); console.log('  ✓ approved → requester and Plant Admin');

  await submit('pa', ['a', 'b']); assert.deepStrictEqual(to(), ['sa@x.com']);
  const byPa = rq().find(r => r.requestedBy === 'pa'); assert.deepStrictEqual(byPa.departmentIds, ['D1', 'D2']); assert.strictEqual(byPa.status, 'Pending Approval');
  await F.decideTrainingRequest({ auth: { uid: 'sa' }, data: { id: byPa.id, approve: true } });
  assert.deepStrictEqual(to(), ['head@x.com,otherHead@x.com,pa@x.com']); console.log('  ✓ Plant Admin request → approval to him and both departments’ heads');

  res = await submit('sa', ['a', 'c']); assert.strictEqual(res.count, 2);
  assert.ok(rq().filter(r => r.requestedBy === 'sa').every(r => r.status === 'Approved'));
  assert.deepStrictEqual(to().sort(), ['head@x.com,pa@x.com,sa@x.com', 'pa2@x.com,sa@x.com']); console.log('  ✓ Super Admin: one approved request per plant');

  smtpDown = true; res = await submit('head', ['a']); smtpDown = false;
  assert.strictEqual(res.mail[0].status, 'Failed'); assert.match(res.mail[0].error, /smtp down/); console.log('  ✓ mail failure is reported, request still saved');

  const n = mails().length; await updated('r1', ok, { ...ok, status: 'Planned' }); await created('r3', { ...req, plantId: 'demo_p1' });
  assert.strictEqual(mails().length, n); console.log('  ✓ planning and demo plants send nothing');
})().catch(e => { console.error(e); process.exit(1); });
