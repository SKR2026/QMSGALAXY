'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fn = (p) => require(path.join(__dirname, '../functions', p));
const { memoryDeps } = fn('src/core/store-memory');
const { handle } = fn('src/api');
const { daily, restore } = fn('src/services/admin');
const { compile } = fn('src/core/formula');
const ExcelJS = require(path.join(__dirname, '../functions/node_modules/exceljs'));

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function world() {
  const deps = memoryDeps({ now: () => new Date('2026-12-30T12:00:00Z') });
  await deps.store.set('users', 'root', { name: 'Root Admin', email: 'root@co.com', employeeId: 'A1', roles: ['superadmin'], plantIds: [], active: true });
  const call = (uid, action, data) => handle(deps, { action, data }, { uid, authTime: deps.now() / 1000 });
  const sa = (a, d) => call('root', a, d);
  const P1 = (await sa('plants.save', { code: 'P1', name: 'Plant One', location: 'Pune' })).id;
  const P2 = (await sa('plants.save', { code: 'P2', name: 'Plant Two', location: 'Surat' })).id;
  const mk = async (n, roles, plantIds) => (await sa('users.save', { employeeId: n, name: n, email: `${n}@co.com`, roles, plantIds })).id;
  const maker = await mk('maker1', ['maker'], [P1]), checker = await mk('checker1', ['checker'], [P1]);
  const maker2 = await mk('maker2', ['maker'], [P2]), checker2 = await mk('checker2', ['checker'], [P2]);
  const mgmt = await mk('mgmt', ['management'], []), padmin = await mk('padmin', ['plantadmin'], [P1]);
  const kpi = (await sa('kpis.save', { code: 'E1', name: 'Water', category: 'E', unit: 'kL', direction: 'lower', target: 100 })).id;
  const ratio = (await sa('kpis.save', { code: 'E2', name: 'Recycled', category: 'E', unit: '%', valueType: 'percent', formula: 'r / g * 100', target: 50 })).id;
  const assign = (extra) => sa('assignments.create', { items: [{ plantId: P1, kpiId: kpi, makerId: maker, checkerId: checker, periodKey: '2026-11', dueDate: '2026-12-10', ...extra }] });
  await assign({});
  const id = `${P1}_${kpi}_2026-11`;
  const get = () => deps.store.get('esg_submissions', id);
  return { deps, call, sa, P1, P2, maker, checker, maker2, checker2, mgmt, padmin, kpi, ratio, id, get, assign };
}
const rejects = (p, re) => assert.rejects(p, (e) => { assert.match(`${e.message} ${JSON.stringify(e.details || '')}`, re); return true; });

test('formula parser computes and rejects code', () => {
  assert.equal(compile('(a + b) * 100 / c').evaluate({ a: 1, b: 2, c: 4 }), 75);
  assert.equal(compile('a / b').evaluate({ a: 1, b: 0 }), null);
  assert.throws(() => compile('process.exit()'));
});

test('full workflow with locking, return, resubmission, final approval and reopen', async () => {
  const w = await world();
  const { call, sa, id, get, maker, checker } = w;
  await rejects(call(maker, 'entry.submit', { id }), /Enter a value/);
  await call(maker, 'entry.save', { id, value: 90 });
  await rejects(sa('final.decide', { id, decision: 'approve', rev: (await get()).rev }), /Checker approval first/);
  await call(maker, 'entry.submit', { id });
  await rejects(call(maker, 'entry.save', { id, value: 1 }), /Locked/);
  await rejects(call(maker, 'doc.upload', { id, name: 'a.png', base64: PNG }), /Locked/);
  await rejects(sa('final.decide', { id, decision: 'approve', rev: (await get()).rev }), /Checker approval first/);
  await rejects(call(checker, 'entry.save', { id, value: 5 }), /permission/i);
  await rejects(call(checker, 'check.decide', { id, decision: 'return', rev: (await get()).rev }), /Remarks is required/);
  await rejects(call(checker, 'check.decide', { id, decision: 'approve', rev: 0 }), /changed since/);
  await call(checker, 'check.decide', { id, decision: 'return', remarks: 'Wrong meter', rev: (await get()).rev });
  await call(maker, 'entry.save', { id, value: 95 });
  await call(maker, 'entry.submit', { id });
  await call(checker, 'check.decide', { id, decision: 'approve', rev: (await get()).rev });
  await rejects(sa('final.decide', { id, decision: 'return', rev: (await get()).rev }), /Remarks is required/);
  await sa('final.decide', { id, decision: 'approve', rev: (await get()).rev });
  assert.equal((await get()).status, 'APPROVED');
  await rejects(call(maker, 'entry.save', { id, value: 1 }), /Locked/);
  await rejects(sa('assignments.update', { id, target: 1 }), /locked/);
  await rejects(sa('final.reopen', { id }), /Reason/);
  await sa('final.reopen', { id, remarks: 'Audit finding' });
  await call(maker, 'entry.save', { id, value: 97 });
  await call(maker, 'entry.submit', { id });
  const detail = await sa('rows.detail', { id });
  assert.deepEqual(detail.versions.map((v) => v.value), [97, 95, 90]);
  assert.deepEqual(detail.history.map((h) => h.action), ['submit', 'checker-return', 'resubmit', 'checker-approve', 'admin-approve', 'reopen', 'resubmit']);
  assert.ok(detail.history.every((h) => h.userId && h.timestamp));
});

test('plant isolation and role restrictions', async () => {
  const w = await world();
  const { call, id, maker, maker2, checker2, mgmt, padmin, P2 } = w;
  assert.equal((await call(maker2, 'rows.list', {})).length, 0);
  assert.equal((await call(checker2, 'rows.list', { plantId: w.P1 })).length, 0);
  await rejects(call(maker2, 'rows.detail', { id }), /not found/);
  await rejects(call(maker2, 'entry.save', { id, value: 1 }), /not found/);
  assert.equal((await call(maker, 'bootstrap')).plants.length, 1);
  for (const [who, action] of [[maker, 'plants.save'], [mgmt, 'entry.save'], [mgmt, 'check.decide'], [mgmt, 'company.save'], [padmin, 'final.decide'], [maker, 'audit.list'], [padmin, 'company.save']]) {
    await rejects(call(who, action, {}), /permission/i);
  }
  await rejects(call(padmin, 'users.save', { employeeId: 'z', name: 'z', email: 'z@co.com', roles: ['superadmin'], plantIds: [] }), /Plant Admins|outside/);
  await rejects(call(padmin, 'users.save', { employeeId: 'z', name: 'z', email: 'z@co.com', roles: ['maker'], plantIds: [P2] }), /outside/);
  await rejects(handle(w.deps, { action: 'bootstrap' }, null), /sign in/);
  await rejects(call('nobody', 'bootstrap'), /not active/);
  await call(maker, 'entry.save', { id, value: 42 });
  assert.equal((await call(mgmt, 'rows.list', {}))[0].value, null, 'management sees no unapproved figures');
  const up = await call(maker, 'doc.upload', { id, name: 'x.csv', base64: Buffer.from('a,b').toString('base64') });
  await rejects(call(mgmt, 'doc.download', { documentId: up.documentId }), /not found/);
  const m = await w.deps.store.get('users', maker);
  await rejects(call(padmin, 'users.save', { ...m, id: maker, email: 'taken@co.com' }), /login email/);
  const { id: nid } = await call(padmin, 'users.save', { employeeId: 'n', name: 'n', email: 'n@co.com', roles: ['checker'], plantIds: [w.P1], password: 'chosen-by-admin' });
  assert.equal(w.deps._test.accounts.get(nid).password, undefined);
  assert.equal((await call(maker2, 'bootstrap')).kpis.length, 0);
});

test('assignment validation, no double counting, ratio consolidation, evidence rule', async () => {
  const w = await world();
  const { sa, call, maker, checker, P1, kpi, ratio } = w;
  await rejects(w.assign({ periodKey: 'FY2026-Q3' }), /double count/);
  await rejects(w.assign({ periodKey: '2026-12', checkerId: maker }), /Checker role/);
  await rejects(w.assign({ periodKey: '2026-12', plantId: w.P2 }), /not mapped/);
  await sa('assignments.create', { repeat: 3, items: [{ plantId: P1, kpiId: ratio, makerId: maker, checkerId: checker, periodKey: '2026-09', dueDate: '2026-10-31' }] });
  const rows = await sa('rows.list', { kpiId: ratio, year: 2026 });
  assert.deepEqual(rows.map((r) => r.dueDate), ['2026-10-31', '2026-11-30', '2026-12-31']);
  const vals = [{ r: 10, g: 100 }, { r: 90, g: 100 }, { r: 30, g: 300 }];
  for (const [i, r] of rows.entries()) {
    await call(maker, 'entry.save', { id: r.id, inputs: vals[i] });
    await call(maker, 'entry.submit', { id: r.id });
    await call(checker, 'check.decide', { id: r.id, decision: 'approve', rev: (await w.deps.store.get('esg_submissions', r.id)).rev });
    await sa('final.decide', { id: r.id, decision: 'approve', rev: (await w.deps.store.get('esg_submissions', r.id)).rev });
  }
  const d = await sa('dashboard', { year: 2026, kpiId: ratio });
  assert.equal(d.kpis[0].actual, 26); // 130/500, not the mean of the monthly percentages
  assert.equal(d.kpis[0].achievement, 52);
  assert.equal(d.counts.completion, 100);
  const k = (await sa('kpis.save', { code: 'E3', name: 'Ev', category: 'E', unit: 'kL', evidenceRequired: true })).id;
  await w.assign({ kpiId: k });
  const eid = `${P1}_${k}_2026-11`;
  await call(maker, 'entry.save', { id: eid, value: 1 });
  await rejects(call(maker, 'entry.submit', { id: eid }), /supporting document/);
  await rejects(call(maker, 'doc.upload', { id: eid, name: 'a.pdf', base64: PNG }), /does not match/);
  await rejects(call(maker, 'doc.upload', { id: eid, name: 'a.exe', base64: PNG }), /Allowed files/);
  const up = await call(maker, 'doc.upload', { id: eid, name: 'bill.png', base64: PNG });
  await call(maker, 'entry.submit', { id: eid });
  assert.equal((await call(checker, 'doc.download', { documentId: up.documentId })).base64, PNG);
  await rejects(call(w.maker2, 'doc.download', { documentId: up.documentId }), /not found/);
  assert.ok(kpi);
});

test('bulk import: preview, row errors, all-or-nothing, data import obeys locking', async () => {
  const w = await world();
  const { sa, call, maker, id } = w;
  const fill = async (who, type, edit) => {
    const t = await call(who, 'import.template', { type });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(t.base64, 'base64')); edit(wb.worksheets[0]);
    return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  };
  const users = await fill('root', 'users', (ws) => {
    ws.addRow(['U1', 'Asha', 'asha@co.com', 'P1', '', '', 'maker', '', 'Active']);
    ws.addRow(['U1', 'Ravi', 'ravi@co.com', 'P1', '', '', 'maker', '', 'Active']);
    ws.addRow(['U3', 'Mina', 'maker1@co.com', 'P9', '', '', 'maker', '', 'Active']);
  });
  const pre = await sa('import.preview', { type: 'users', base64: users });
  assert.deepEqual(pre.errors.map((e) => e.row), [3, 4]);
  await rejects(sa('import.commit', { type: 'users', base64: users }), /Nothing was imported/);
  const kpis = await fill('root', 'kpis', (ws) => ws.addRow(['X1', 'Bulk KPI', 'S', '', '', 'Count', 'number', '', 'monthly', 5, 'higher', '', '', 'Yes', 'No', 'Active', 'Custom', '']));
  assert.equal((await sa('import.commit', { type: 'kpis', base64: kpis })).imported, 1);
  const asg = await fill('root', 'assignments', (ws) => ws.addRow(['P1', 'X1', 'maker1@co.com', 'checker1@co.com', '2026-11', '2026-12-10', '']));
  assert.equal((await sa('import.commit', { type: 'assignments', base64: asg })).imported, 1);
  const data = await fill(maker, 'data', (ws) => ws.eachRow((r, n) => { if (n > 1) r.getCell(7).value = 80; }));
  assert.equal((await call(maker, 'import.commit', { type: 'data', base64: data, submit: true })).imported, 2);
  assert.equal((await w.get()).status, 'SUBMITTED');
  const again = await call(maker, 'import.preview', { type: 'data', base64: data });
  assert.match(again.errors[0].message, /locked/);
  assert.ok((await call(maker, 'import.history')).length);
  assert.ok(id);
});

test('reports export, logo restriction, notifications, reminders', async () => {
  const w = await world();
  const { sa, call, maker, checker, mgmt, id, deps } = w;
  await rejects(call(mgmt, 'company.save', { logo: `data:image/png;base64,${PNG}` }), /permission/i);
  await rejects(sa('company.save', { logo: 'data:image/png;base64,aGVsbG8=' }), /PNG or JPEG/);
  await sa('company.save', { name: 'Acme', logo: `data:image/png;base64,${PNG}` });
  await daily({ ...deps, user: null });
  const n = deps._test.sent.length;
  await daily({ ...deps, user: null });
  assert.equal(deps._test.sent.length, n, 'no duplicate reminders');
  assert.ok(deps._test.sent.some((m) => /Overdue/.test(m.subject)));
  await call(maker, 'entry.save', { id, value: 90 });
  await call(maker, 'entry.submit', { id });
  assert.ok(!deps._test.sent.some((m) => /Submitted for checking/.test(m.subject)), 'no email for a single entry');
  assert.equal((await call(maker, 'mail.pending')).count, 1);
  assert.equal((await call(maker, 'mail.send')).entries, 1);
  assert.equal((await call(maker, 'mail.send')).entries, 0, 'never sent twice');
  assert.ok(deps._test.sent.some((m) => m.to === 'checker1@co.com' && /Submitted for checking/.test(m.subject)));
  for (const type of ['plant', 'consolidated', 'environment', 'social', 'governance', 'kpi', 'monthly', 'quarterly', 'annual', 'assignments', 'pending', 'approval']) {
    for (const format of ['xlsx', 'pdf']) {
      const out = await sa('report.export', { type, format, year: 2026, plantId: type === 'plant' ? w.P1 : '', kpiId: type === 'kpi' ? w.kpi : '', month: type === 'monthly' ? 11 : '', quarter: type === 'quarterly' ? 3 : '' });
      assert.equal(Buffer.from(out.base64, 'base64').subarray(0, 2).toString(), format === 'pdf' ? '%P' : 'PK', `${type} ${format}`);
    }
  }
  assert.ok((await sa('audit.list', { action: 'DATA_EXPORT' })).total >= 24);
  await call(w.checker, 'session.start');
  assert.ok((await sa('audit.list', { action: 'LOGIN' })).total);
  assert.ok(checker);
});

test('demo data, Start Fresh safeguards, backup and restore', async () => {
  const w = await world();
  const { sa, call, deps, mgmt } = w;
  const before = deps._test.sent.length;
  const demo = await sa('demo.generate', { password: 'Demo-only-9482' });
  assert.equal(demo.assignments, 120);
  assert.equal(deps._test.sent.filter((m) => /demo\.example/.test(m.to)).length, 0);
  assert.equal(deps._test.sent.slice(before).length, 0, 'demo sends no mail at all');
  const live = await sa('dashboard', { year: 2026 });
  const dm = await sa('dashboard', { year: 2026, demo: true });
  assert.equal(live.counts.total, 1);
  assert.ok(dm.counts.total > 120, 'workflow entries plus sample history');
  assert.ok(demo.records > 5000);
  for (const k of ['approved', 'pendingChecker', 'pendingAdmin', 'pendingMaker']) assert.ok(dm.counts[k] > 0, k);
  assert.ok(dm.scores.overall > 0 && dm.scores.overall <= 100);
  await rejects(call(mgmt, 'reset.run', { mode: 'demo', confirm: 'CLEAR DEMO DATA' }), /permission/i);
  await rejects(sa('reset.run', { mode: 'demo' }), /Type/);
  await rejects(handle(deps, { action: 'reset.run', data: { mode: 'demo', confirm: 'CLEAR DEMO DATA' } }, { uid: 'root', authTime: 1 }), /sign in again/);
  await sa('reset.run', { mode: 'demo', confirm: 'CLEAR DEMO DATA', options: { demoMasters: true } });
  assert.equal((await deps.store.query('esg_submissions', { isDemo: true })).length, 0);
  assert.equal((await deps.store.query('plants')).length, 2);
  assert.equal((await deps.store.query('users')).length, 7);
  assert.equal((await deps.store.query('kpi_master')).length, 2);
  await rejects(sa('reset.run', { mode: 'full', confirm: 'RESET ALL DATA' }), /backup/);
  const b = await sa('backup.create');
  await sa('reset.run', { mode: 'full', confirm: 'RESET ALL DATA', backupId: b.id, options: { assignments: true, plants: true, kpis: true, users: true } });
  assert.equal((await deps.store.query('users')).length, 1, 'Super Admin preserved');
  assert.equal((await deps.store.query('plants')).length, 0);
  assert.ok((await deps.store.query('audit_logs', { action: 'RESET_COMPLETE' })).length === 2);
  await restore({ ...deps, user: null }, JSON.parse(Buffer.from(b.base64, 'base64')));
  assert.equal((await deps.store.query('plants')).length, 2);
  assert.equal((await deps.store.query('esg_submissions')).length, 1);
});

test('bulk delete removes entries fully; users with open work are protected; only Super Admin', async () => {
  const w = await world();
  const subs = () => w.deps.store.query('esg_submissions');
  await assert.rejects(w.call(w.maker, 'entries.delete', { ids: [w.id], confirm: 'DELETE' }));
  await assert.rejects(w.sa('entries.delete', { ids: [w.id], confirm: 'yes' }), /DELETE/);
  let out = await w.sa('users.delete', { ids: [w.maker, 'root'], confirm: 'DELETE' });
  assert.equal(out.deleted, 0); assert.equal(out.failures.length, 2);
  assert.equal((await w.sa('entries.delete', { ids: [w.id], confirm: 'DELETE' })).deleted, 1);
  assert.equal((await subs()).length, 0);
  assert.equal((await w.deps.store.query('esg_assignments')).length, 0);
  out = await w.sa('users.delete', { ids: [w.maker], confirm: 'DELETE' });
  assert.equal(out.deleted, 1);
  assert.equal(await w.deps.store.get('users', w.maker), null);
});

test('past data upload is approved, replaces the same period and refuses unfinished months', async () => {
  const w = await world();
  const upload = async (rows) => {
    const t = await w.sa('import.template', { type: 'history' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(t.base64, 'base64'));
    rows.forEach((r) => wb.worksheets[0].addRow(r));
    const payload = { type: 'history', base64: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64'), fileName: 'past.xlsx' };
    return { preview: await w.sa('import.preview', payload), commit: () => w.sa('import.commit', payload) };
  };
  const bad = await upload([['P1', 'E1', '2026-12', 5], ['P1', 'E1', '2025-04', 'abc'], ['P1', 'E1', 'FY2026', 5]]);
  assert.equal(bad.preview.errors.length, 3);
  const good = await upload([['P1', 'E1', '2025-04', 80], ['P1', 'E1', '2026-11', 90], ['P2', 'E2', '2025-04', '', 'r=20; g=40']]);
  assert.equal(good.preview.errors.length, 0, JSON.stringify(good.preview.errors));
  assert.equal((await good.commit()).imported, 3);
  const rows = await w.sa('rows.list', {});
  assert.ok(rows.every((r) => r.status === 'APPROVED'));
  assert.equal(rows.find((r) => r.id === w.id).value, 90);
  assert.equal((await (await upload([['P1', 'E1', '2025-04', 70]])).commit()).imported, 1);
  assert.equal((await w.sa('rows.list', {})).find((r) => r.periodKey === '2025-04' && r.kpiCode === 'E1').value, 70);
  await assert.rejects(w.sa('final.reopen', { id: `${w.P1}_${w.kpi}_2025-04`, remarks: 'x' }), /Past data upload/);
});

test('an unsent password email is reported, not shown as sent', async () => {
  const w = await world();
  await w.sa('users.reset', { id: w.maker });
  w.deps.config.emailMode = 'off';
  w.deps.now = () => new Date('2026-12-30T13:00:00Z');
  await rejects(w.sa('users.reset', { id: w.maker }), /NOT sent.*switched off/);
  await rejects(w.call(w.maker, 'password.forgot', { email: 'maker1@co.com' }), /switched off/);
  const saved = await w.sa('users.save', { employeeId: 'N1', name: 'New', email: 'new@co.com', roles: ['maker'], plantIds: [w.P1] });
  assert.match(saved.warning, /NOT sent/);
  w.deps.config.emailMode = 'live';
  w.deps.mailer.send = async () => { throw new Error('bad password'); };
  await rejects(w.sa('users.reset', { id: w.checker }), /Gmail did not accept/);
});

test("a supplier's factor replaces the average for a purchased material, and nothing is counted twice", async () => {
  const w = await world();
  await w.sa('units.save', { add: 'MT' }).catch(() => {});
  const kpi = (await w.sa('kpis.save', { code: 'MAT-PBT', name: 'PBT bought', category: 'E', unit: 'MT', valueType: 'number', direction: 'lower', frequency: 'monthly' })).id;
  await w.sa('factors.save', { kpiId: kpi, from: '2024-04', ghg: 4, scope: '3', source: 'average' });
  await w.sa('assignments.create', { items: [{ plantId: w.P1, kpiId: kpi, makerId: w.maker, checkerId: w.checker, periodKey: '2026-11', dueDate: '2026-12-10' }] });
  const id = (await w.deps.store.query('esg_submissions', { kpiId: kpi }))[0].id;
  const total = async () => (await w.sa('insights.netzero')).years.find((y) => y.year === 2026).scope3;
  const figures = { id, value: 100, supplierFactor: 2.5, supplierQty: 60, supplierRef: 'Acme, declaration 12' };
  await rejects(w.sa('entry.save', { ...figures, supplierQty: 200 }), /between 0 and the value/);
  await rejects(w.sa('entry.save', { ...figures, supplierRef: '' }), /required/);
  await w.sa('entry.save', figures);
  await w.sa('entry.save', { id, value: 100 }); // an older screen sends no supplier fields: they stay
  assert.equal((await w.sa('rows.detail', { id })).averageFactor, 4);
  await w.sa('entry.approve', { id });
  assert.equal(await total(), 310); // 60 x 2.5 + 40 x 4
  assert.equal((await w.sa('insights.flow', { kind: 'ghg', year: 2026 })).links.at(-1).value, 310);
});

test("a supplier's factor is refused for own fuel, and clearing it returns to the average", async () => {
  const w = await world();
  await w.sa('factors.save', { kpiId: w.kpi, from: '2024-04', ghg: 2.6, scope: '1', source: 'test' });
  const id = w.id;
  assert.equal((await w.sa('rows.detail', { id })).averageFactor, null);
  await rejects(w.sa('entry.save', { id, value: 10, supplierFactor: 1, supplierRef: 'x' }), /purchased material/);
  await w.sa('entry.save', { id, value: 10, supplierFactor: '', supplierQty: '', supplierRef: '' });
  assert.equal((await w.deps.store.get('esg_submissions', id)).supplierFactor, null);
});

test('VEMS fuel fills open monthly entries as drafts and never replaces typed or approved figures', async () => {
  const w = await world();
  const expenses = [
    { vehicleId: 'v1', plantId: 'A', category: 'Diesel', fuelQty: 400, date: '2026-11-03' },
    { vehicleId: 'v1', plantId: 'A', category: 'Fuel', fuelQty: 600, date: '2026-11-20' },
    { vehicleId: 'v2', plantId: 'A', category: 'Diesel', fuelQty: 999, date: '2026-11-08' }, // employee owned
    { vehicleId: 'v1', plantId: 'Z', category: 'Diesel', fuelQty: 5, date: '2026-11-08' },
    { vehicleId: 'v1', plantId: 'A', category: 'Maintenance', date: '2026-11-08' },
  ];
  w.deps.vems = () => ({
    plants: async () => [{ id: 'A', name: 'Yamuna Nagar' }],
    vehicles: async () => [{ id: 'v1', fuel: 'Diesel', ownerType: 'Company Owned' }, { id: 'v2', fuel: 'Diesel', ownerType: 'Employee Owned' }],
    expenses: async () => expenses,
  });
  const kpi = (await w.sa('kpis.save', { code: 'VEH-DSL', name: 'Vehicle diesel', category: 'E', unit: 'KL', direction: 'lower', frequency: 'monthly' })).id;
  await w.sa('assignments.create', { items: [{ plantId: w.P1, kpiId: kpi, makerId: w.maker, checkerId: w.checker, periodKey: '2026-11', dueDate: '2026-12-10' }] });
  await w.sa('vems.save', { projectId: 'skr-mom', plants: { A: w.P1 }, kpis: { Diesel: kpi }, owners: ['Company Owned', 'Leased'] });
  const entry = async () => (await w.deps.store.query('esg_submissions', { kpiId: kpi }))[0];

  const preview = await w.sa('vems.import', { month: '2026-11', dryRun: true });
  assert.deepEqual([preview.rows[0].value, preview.written, (await entry()).value], [1, 0, null]);
  assert.equal(preview.left.length, 2);
  assert.equal((await w.sa('vems.import', { month: '2026-11' })).written, 1);
  assert.deepEqual([(await entry()).value, (await entry()).status], [1, 'DRAFT']);

  expenses.push({ vehicleId: 'v1', plantId: 'A', category: 'Diesel', fuelQty: 500, date: '2026-11-29' });
  await w.sa('vems.import', { month: '2026-11' }); // an untouched draft follows VEMS
  assert.equal((await entry()).value, 1.5);

  await w.sa('entry.save', { id: (await entry()).id, value: 9 });
  assert.match((await w.sa('vems.import', { month: '2026-11' })).rows[0].result, /Typed figure 9 kept/);
  await w.sa('entry.approve', { id: (await entry()).id });
  assert.match((await w.sa('vems.import', { month: '2026-11' })).rows[0].result, /not changed/);
  assert.equal((await entry()).value, 9);
  await rejects(w.sa('vems.import', { month: '2026-12' }), /has ended/);
  await rejects(w.call(w.maker, 'vems.import', { month: '2026-11' }), /permission|allowed|not/i);
});
