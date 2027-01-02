'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const fn = (p) => require(path.join(__dirname, '../functions', p));
const { memoryDeps } = fn('src/core/store-memory');
const { handle } = fn('src/api');
const esg = () => import(pathToFileURL(path.join(__dirname, '../js/esg.js')));

async function world() {
  const deps = memoryDeps({ now: () => new Date('2026-12-30T12:00:00Z') });
  await deps.store.set('users', 'root', { name: 'Root', email: 'root@co.com', employeeId: 'A1', roles: ['superadmin'], plantIds: [], active: true });
  const call = (uid, action, data) => handle(deps, { action, data }, { uid, authTime: deps.now() / 1000 });
  const sa = (a, d) => call('root', a, d);
  const P1 = (await sa('plants.save', { code: 'P1', name: 'Plant One', location: 'Pune' })).id;
  const P2 = (await sa('plants.save', { code: 'P2', name: 'Plant Two', location: 'Surat' })).id;
  const mk = async (n, roles, plantIds) => (await sa('users.save', { employeeId: n, name: n, email: `${n}@co.com`, roles, plantIds })).id;
  const maker = await mk('M1', ['maker'], [P1]), checker = await mk('C1', ['checker'], [P1]);
  const newbie = await mk('N1', ['maker'], [P2]), admin2 = await mk('PA', ['plantadmin'], [P1]);
  const kpi = (await sa('kpis.save', { code: 'D1', name: 'Diesel', category: 'E', subcategory: 'Energy Consumption', unit: 'KL' })).id;
  const assign = (periodKey) => sa('assignments.create', { items: [{ plantId: P1, kpiId: kpi, makerId: maker, checkerId: checker, periodKey, dueDate: '2026-12-10' }] });
  for (const m of ['2026-07', '2026-08', '2026-09', '2026-10']) await assign(m);
  const id = (m) => `${P1}_${kpi}_${m}`;
  const get = (m) => deps.store.get('esg_submissions', id(m));
  const move = async (m, to) => {
    await call(maker, 'entry.save', { id: id(m), value: 10 });
    if (to === 'draft') return;
    await call(maker, 'entry.submit', { id: id(m) });
    if (to === 'submitted') return;
    await call(checker, 'check.decide', { id: id(m), decision: 'approve', rev: (await get(m)).rev });
    if (to === 'approved') await sa('final.decide', { id: id(m), decision: 'approve', rev: (await get(m)).rev });
  };
  return { deps, call, sa, P1, P2, maker, checker, newbie, admin2, kpi, id, get, move };
}
const rejects = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true; });

test('only the Super Admin changes conversion factors, and a new month does not rewrite the past', async () => {
  const w = await world();
  const f = { kpiId: w.kpi, from: '2026-04', ghg: 2.5, energy: 35, scope: 1, source: 'test' };
  for (const who of [w.maker, w.checker, w.admin2]) {
    await rejects(w.call(who, 'factors.save', f), /permission/i);
    await rejects(w.call(who, 'factors.delete', { id: 'x' }), /permission/i);
  }
  await w.sa('factors.save', f);
  await w.sa('factors.save', { ...f, from: '2026-09', energy: 36 });
  await rejects(w.sa('factors.save', { ...f, ghg: -1 }), /negative/);
  await rejects(w.sa('factors.save', { ...f, scope: 0 }), /Scope/);
  await rejects(w.sa('factors.save', { ...f, source: '' }), /Source/);
  await w.move('2026-07', 'approved'); await w.move('2026-09', 'approved'); await w.move('2026-10', 'submitted');
  const { factors, suggestions } = await w.call(w.maker, 'factors.list');
  assert.equal(factors.length, 2);
  assert.equal(suggestions.length, 0, 'suggestions are for the Super Admin');
  const { converted, sumAmount } = await esg();
  const rows = await w.sa('rows.list', { demo: false });
  const { items } = converted(rows, factors, 'energy');
  assert.deepEqual(items.map((r) => [r.periodEnd, r.amount]), [['2026-07', 350], ['2026-09', 360]]);
  assert.equal(sumAmount(items), 710);
  assert.ok((await w.sa('audit.list', { action: 'FACTOR_CREATE' })).total === 2);
});

test('transfer by user ID moves open records at every stage and grants what the new user lacks', async () => {
  const w = await world();
  await w.move('2026-07', 'approved'); await w.move('2026-08', 'pending'); await w.move('2026-09', 'submitted');
  for (const who of [w.maker, w.admin2]) await rejects(w.call(who, 'assignments.transfer', { fromId: 'M1', toId: 'N1' }), /permission/i);
  await rejects(w.sa('assignments.transfer', { fromId: 'nobody', toId: 'N1' }), /no user/);
  const preview = await w.sa('assignments.transfer', { fromId: 'm1', toId: 'n1', dryRun: true });
  assert.deepEqual([preview.total, preview.asMaker, preview.addRoles, preview.addPlants], [3, 3, [], ['Plant One']]);
  assert.equal((await w.get('2026-10')).makerId, w.maker, 'a check changes nothing');
  const out = await w.sa('assignments.transfer', { fromId: 'M1', toId: 'N1', deactivate: true });
  assert.equal(out.moved, 3);
  for (const m of ['2026-08', '2026-09', '2026-10']) assert.equal((await w.get(m)).makerId, w.newbie);
  assert.equal((await w.get('2026-07')).makerId, w.maker, 'approved history keeps its owner');
  assert.equal((await w.deps.store.get('users', w.maker)).active, false);
  // The new Maker can carry on where the old one stopped.
  await w.call(w.newbie, 'entry.save', { id: w.id('2026-10'), value: 4 });
  await w.call(w.newbie, 'entry.submit', { id: w.id('2026-10') });
});

test('transfer never makes one person both Maker and Checker', async () => {
  const w = await world();
  await rejects(w.sa('assignments.transfer', { fromId: 'M1', toId: 'M1' }), /same/);
  const out = await w.sa('assignments.transfer', { fromId: 'C1', toId: 'M1' });
  assert.equal(out.moved, 0);
  assert.equal(out.skipped.length, 4);
  assert.deepEqual((await w.deps.store.get('users', w.maker)).roles, ['maker']);
});

test('graph-list library loads once, keeps charts, and every KPI lands in a sub-menu', async () => {
  const w = await world();
  const first = await w.sa('kpis.library', { set: 'graphs' });
  assert.equal(first.added, 136);
  assert.equal((await w.sa('kpis.library', { set: 'graphs' })).added, 0);
  await w.sa('kpis.library');
  const { kpis } = await w.sa('bootstrap');
  const { menuOf, MENUS, chartGroups, rateTable, RATES } = await esg();
  const fixed = kpis.filter((k) => fn('src/services/catalogue-esg').some((x) => x.code === k.code));
  for (const k of fixed) assert.ok(MENUS[k.category].includes(menuOf(k)), `${k.code} ${menuOf(k)}`);
  assert.equal(chartGroups(kpis).get('Employees by gender').length, 4);
  const byCode = (c) => kpis.find((k) => k.code === c).id;
  const row = (code, value) => ({ kpiId: byCode(code), value, status: 'APPROVED', periodEnd: '2026-04', fiscalYear: 2026, plantId: 'p', plantName: 'P', aggregation: kpis.find((k) => k.code === code).aggregation });
  const [rate] = rateTable([row('WFO-EPM', 90), row('WFC-EPM', 110), row('HIR-EPM', 5)], kpis, 'year', 4, RATES[0]);
  assert.deepEqual([rate.all, rate.male, rate.female], [5, 5, null]);
});

test('bell shows only your own notifications and remembers what you read', async () => {
  const w = await world();
  await w.move('2026-07', 'submitted');
  const box = await w.call(w.checker, 'inbox.list');
  assert.ok(box.unread >= 2, 'assignment and submission');
  assert.ok(box.items.some((n) => n.recordId === w.id('2026-07')));
  // Someone else cannot mark them read.
  await w.call(w.newbie, 'inbox.read', { id: box.items[0].id });
  assert.equal((await w.call(w.checker, 'inbox.list')).unread, box.unread);
  assert.equal((await w.call(w.newbie, 'inbox.list')).items.length, 0);
  await w.call(w.checker, 'inbox.read', { id: box.items[0].id });
  assert.equal((await w.call(w.checker, 'inbox.list')).unread, box.unread - 1);
  await w.call(w.checker, 'inbox.read', { all: true });
  assert.equal((await w.call(w.checker, 'inbox.list')).unread, 0);
});

test('BRSR takes approved figures, keeps typed responses and marks gaps; only the Super Admin edits', async () => {
  const w = await world();
  await w.sa('kpis.library', { set: 'graphs' });
  const dsl = (await w.sa('bootstrap')).kpis.find((k) => k.code === 'ENG-DSL').id;
  await w.sa('factors.save', { kpiId: dsl, from: '2026-04', energy: 35, ghg: 2.5, scope: 1, source: 'test' });
  await w.sa('assignments.create', { items: [{ plantId: w.P1, kpiId: dsl, makerId: w.maker, checkerId: w.checker, periodKey: '2026-05', dueDate: '2026-12-10' }] });
  const id = `${w.P1}_${dsl}_2026-05`, rev = async () => (await w.deps.store.get('esg_submissions', id)).rev;
  await w.call(w.maker, 'entry.save', { id, value: 4 });
  await w.call(w.maker, 'entry.submit', { id });
  await w.call(w.checker, 'check.decide', { id, decision: 'approve', rev: await rev() });
  await w.sa('final.decide', { id, decision: 'approve', rev: await rev() });
  await rejects(w.call(w.maker, 'brsr.get', {}), /permission/i);
  await rejects(w.call(w.admin2, 'brsr.save', { year: 2026, responses: {} }), /permission/i);
  await rejects(w.sa('brsr.save', { year: 2026, responses: { nope: 'x' } }), /Unknown/);
  await w.sa('brsr.save', { year: 2026, responses: { P1E4: 'Policy adopted.' }, turnover: 100 });
  const r = await w.sa('brsr.get', { year: 2026 });
  const items = new Map(r.sections.flatMap((s) => s.items).map((i) => [i.id, i]));
  const line = (item, label) => items.get(item).lines.find((l) => l.label === label).current;
  assert.equal(line('P6E1', 'Fuel, non-renewable'), 140);
  assert.equal(line('P6E1', 'Energy intensity'), 1.4);
  assert.equal(line('P6E7', 'Scope 1 from source figures'), 10);
  assert.equal(line('P6E7', 'Scope 2 from source figures'), null);
  assert.deepEqual([items.get('P1E4').response, items.get('P1E4').reported, items.get('P4E1').reported], ['Policy adopted.', true, false]);
  // A single plant gets no company-turnover intensity.
  const one = await w.sa('brsr.get', { year: 2026, plantId: w.P1 });
  assert.equal(one.sections.flatMap((s) => s.items).find((i) => i.id === 'P6E1').lines.at(-1).current, null);
  for (const format of ['pdf', 'xlsx']) assert.ok((await w.sa('brsr.export', { year: 2026, format })).base64.length > 1000);
});

test('yearly turnover uses the first opening head count', async () => {
  const { rateTable, RATES } = await esg();
  const kpis = [['o', 'Opening employees by gender'], ['c', 'Employees by gender'], ['x', 'Employee turnover by gender']].map(([id, group]) => ({ id, charts: [{ group, part: 'Male' }] }));
  const row = (kpiId, month, value, aggregation) => ({ kpiId, value, aggregation, status: 'APPROVED', periodEnd: month, fiscalYear: 2026, plantId: 'p', plantName: 'P' });
  const [rate] = rateTable([row('o', '2026-04', 100, 'last'), row('o', '2026-05', 150, 'last'), row('c', '2026-05', 100, 'last'), row('x', '2026-05', 10, 'sum')], kpis, 'year', 4, RATES[2]);
  assert.equal(rate.all, 10);
});

test('paged lists show each user only their own queue, 100 at a time', async () => {
  const w = await world();
  await w.move('2026-07', 'submitted'); await w.move('2026-08', 'pending');
  const queue = await w.call(w.checker, 'rows.page', { scope: 'checking' });
  assert.deepEqual(queue.rows.map((r) => r.periodEnd), ['2026-07']);
  assert.equal((await w.sa('rows.page', { scope: 'final' })).total, 1);
  assert.equal((await w.call(w.newbie, 'rows.page', { scope: 'all' })).total, 0);
  const entry = await w.call(w.maker, 'rows.page', { scope: 'entry' });
  assert.ok(entry.total >= 1 && entry.rows.every((r) => !['SUBMITTED', 'PENDING_ADMIN', 'APPROVED'].includes(r.status)));
  // 250 extra records make three pages.
  const one = await w.get('2026-07');
  for (let i = 0; i < 250; i++) await w.deps.store.set('esg_submissions', `x${i}`, { ...one, id: `x${i}`, status: 'APPROVED' });
  // Written behind the app's back, so say that the records changed.
  await fn('src/core/cache').bump(w.deps.store);
  const last = await w.sa('rows.page', { scope: 'all', year: 2026, page: 99 });
  assert.equal(last.page, last.pages);
  assert.equal(last.pages, 3);
  assert.equal((await w.sa('rows.page', { scope: 'all', year: 2026 })).rows.length, 100);
});

test('net-zero tracker and flows use approved figures; only the Super Admin sets the target', async () => {
  const w = await world();
  await w.sa('factors.save', { kpiId: w.kpi, from: '2025-04', ghg: 2, energy: 10, scope: 1, source: 'test' });
  await w.move('2026-07', 'approved'); await w.move('2026-08', 'submitted');
  await rejects(w.call(w.admin2, 'insights.target', { baseYear: 2026, targetYear: 2030, reductionPct: 50 }), /permission/i);
  await rejects(w.call(w.maker, 'insights.netzero', {}), /permission/i);
  await rejects(w.sa('insights.target', { baseYear: 2030, targetYear: 2026, reductionPct: 50 }), /after/);
  await w.sa('insights.target', { baseYear: 2026, targetYear: 2030, reductionPct: 40 });
  const approved = (await w.get('2026-07')).value;
  const d = await w.sa('insights.netzero', {});
  assert.equal(d.base, approved * 2, 'the submitted entry is left out');
  assert.equal(d.years.at(-1).goal, approved * 2 * 0.6);
  assert.equal(d.years.find((y) => y.year === 2026).status, 'progress');
  const flow = await w.sa('insights.flow', { kind: 'energy', year: 2026 });
  assert.deepEqual(flow.links.map((l) => l.value), [approved * 10, approved * 10]);
});

test('the browser cache reuses reads and empties after a change', async () => {
  const { cached, clearCache } = await import(pathToFileURL(path.join(__dirname, '../js/cache.js')));
  clearCache();
  let calls = 0;
  const call = async () => ++calls;
  assert.equal(await cached('dashboard', {}, call), 1);
  assert.equal(await cached('dashboard', {}, call), 1);
  await cached('rows.detail', {}, call);
  assert.equal(await cached('dashboard', {}, call), 1);
  await cached('entry.save', {}, call);
  assert.equal(await cached('dashboard', {}, call), 4);
});

test('demo data fills every tab and can be reloaded without touching live records', async () => {
  const w = await world();
  const liveBefore = (await w.sa('rows.list', { demo: false })).length;
  await w.sa('demo.generate', { password: 'Demo-only-9482' });
  await rejects(w.sa('demo.generate', { password: 'Demo-only-9482' }), /already exists/);
  const first = (await w.deps.store.query('esg_submissions', { isDemo: true })).length;
  await w.sa('demo.generate', { password: 'Demo-only-9482', refresh: true });
  assert.equal((await w.deps.store.query('esg_submissions', { isDemo: true })).length, first);
  assert.equal((await w.sa('rows.list', { demo: false })).length, liveBefore);
  for (const kind of ['energy', 'ghg', 'water', 'waste']) assert.ok((await w.sa('insights.flow', { demo: true, kind, year: 2026 })).links.length >= 2, kind);
  const zero = await w.sa('insights.netzero', { demo: true });
  assert.equal(zero.years.filter((y) => y.status === 'on' || y.status === 'off').length, 3);
  const report = await w.sa('brsr.get', { demo: true, year: 2026 });
  const empty = report.sections.flatMap((s) => s.items).filter((i) => !i.reported).map((i) => i.id);
  assert.deepEqual(empty, []);
  const { MENUS, menuOf } = await esg();
  const rows = await w.sa('rows.list', { demo: true, year: 2026 });
  const kpis = new Map((await w.sa('bootstrap')).kpis.map((k) => [k.id, k]));
  const filled = new Set(rows.filter((r) => r.status === 'APPROVED').map((r) => `${r.category}:${menuOf(kpis.get(r.kpiId))}`));
  for (const [cat, menus] of Object.entries(MENUS)) for (const m of menus.filter((x) => x !== 'Waste Targets')) assert.ok(filled.has(`${cat}:${m}`), `${cat} ${m}`);
});

test('the server reuses record lists until something changes, and each user still sees only their own', async () => {
  const w = await world();
  let read = 0;
  const real = w.deps.store.query;
  w.deps.store.query = async (...a) => { const out = await real(...a); if (a[0] === 'esg_submissions') read += out.length; return out; };
  const first = await w.sa('dashboard', { year: 2026 });
  const cold = read;
  assert.ok(cold > 0);
  assert.deepEqual(await w.sa('dashboard', { year: 2026 }), first);
  assert.equal(read, cold, 'nothing read again');
  await w.move('2026-07', 'approved');
  const after = await w.sa('dashboard', { year: 2026 });
  assert.equal(after.counts.approved, first.counts.approved + 1);
  assert.equal((await w.call(w.newbie, 'rows.list', { year: 2026 })).length, 0);
});

test('the sign-in page gets the company logo and name, and nothing else, without signing in', async () => {
  const w = await world();
  const logo = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')}`;
  await w.sa('company.save', { name: 'Acme', logo });
  const b = await handle(w.deps, { action: 'brand.get' }, null);
  assert.deepEqual(Object.keys(b).sort(), ['logo', 'name', 'primaryColor']);
  assert.equal(b.name, 'Acme');
  assert.equal(b.logo, logo);
});

test('the Super Admin bulk deletes KPIs that hold no data; one with data is kept', async () => {
  const w = await world();
  const spare = (await w.sa('kpis.save', { code: 'D2', name: 'Spare', category: 'E', subcategory: 'Energy Consumption', unit: 'KL' })).id;
  await w.sa('assignments.create', { items: [{ plantId: w.P1, kpiId: spare, makerId: w.maker, checkerId: w.checker, periodKey: '2026-04', dueDate: '2026-05-10' }] });
  await w.sa('assignments.create', { items: [{ plantId: w.P1, kpiId: w.kpi, makerId: w.maker, checkerId: w.checker, periodKey: '2026-04', dueDate: '2026-05-10' }] });
  await w.call(w.maker, 'entry.save', { id: `${w.P1}_${w.kpi}_2026-04`, value: 5 });
  await assert.rejects(w.call(w.maker, 'kpis.delete', { ids: [spare], confirm: 'DELETE' }));
  await assert.rejects(w.sa('kpis.delete', { ids: [spare], confirm: 'no' }), /DELETE/);
  const out = await w.sa('kpis.delete', { ids: [spare, w.kpi], confirm: 'DELETE' });
  assert.equal(out.deleted, 1);
  assert.match(out.failures[0].message, /1 entries with data/);
  assert.equal(await w.deps.store.get('kpi_master', spare), null);
  assert.ok(await w.deps.store.get('kpi_master', w.kpi));
  assert.deepEqual(await w.deps.store.query('kpi_assignments', { kpiId: spare }), []);
  assert.ok((await w.deps.store.query('kpi_assignments', { kpiId: w.kpi })).length > 0);
});

test('KPI units come from the Unit Master that only the Super Admin changes', async () => {
  const w = await world();
  const kpi = (unit, code) => w.sa('kpis.save', { code, name: code, category: 'E', subcategory: 'Water', unit });
  await assert.rejects(kpi('litres', 'U1'), /not in the Unit Master/);
  await assert.rejects(w.call(w.maker, 'units.save', { add: 'litres' }));
  await w.sa('units.save', { add: 'm3' });
  await assert.rejects(w.sa('units.save', { add: 'M3' }), /already/);
  const id = (await kpi('M3', 'U2')).id;
  assert.equal((await w.deps.store.get('kpi_master', id)).unit, 'm3');
  await assert.rejects(w.sa('units.save', { remove: 'm3' }), /used by 1/);
  await w.sa('units.save', { remove: 'SCM' });
  await w.sa('system.save', { reminderDaysBefore: 3, overdueEveryDays: 3, maxFileMB: 5 });
  const units = (await w.sa('bootstrap')).units;
  assert.ok(units.includes('m3') && !units.includes('SCM'));
});

test('entry updates are emailed together, once, and only if they still apply', async () => {
  const { sendDigests } = require('../functions/src/services/notify');
  const w = await world();
  const run = () => sendDigests({ ...w.deps, user: null });
  const ids = ['2026-04', '2026-05'].map((p) => `${w.P1}_${w.kpi}_${p}`);
  await w.sa('assignments.create', { items: ids.map((_, i) => ({ plantId: w.P1, kpiId: w.kpi, makerId: w.maker, checkerId: w.checker, periodKey: `2026-0${4 + i}`, dueDate: '2026-12-31' })) });
  await run();
  const before = w.deps._test.sent.length;
  for (const id of ids) { await w.call(w.maker, 'entry.save', { id, value: 5 }); await w.call(w.maker, 'entry.submit', { id }); }
  assert.equal(w.deps._test.sent.length, before, 'nothing goes out per entry');
  assert.equal((await run()).emails, 1);
  assert.equal(w.deps._test.sent.length, before + 1);
  assert.match(w.deps._test.sent.at(-1).subject, /2 Submitted for checking/);
  assert.equal((await run()).emails, 0, 'already sent');
  // Returned and submitted again before the next run: the Checker is told once; the old return is dropped for the Maker.
  const rev = async () => (await w.deps.store.get('esg_submissions', ids[0])).rev;
  await w.call(w.checker, 'check.decide', { id: ids[0], decision: 'return', remarks: 'Recheck', rev: await rev() });
  await w.call(w.maker, 'entry.submit', { id: ids[0] });
  assert.deepEqual(await run(), { emails: 1, entries: 1, failed: 0 });
  assert.equal(w.deps._test.sent.at(-1).to, (await w.deps.store.get('users', w.checker)).email);
});

test('a Maker or Checker dashboard holds only their own assigned KPIs', async () => {
  const w = await world();
  const other = (await w.sa('kpis.save', { code: 'X9', name: 'Not mine', category: 'E', subcategory: 'Water', unit: 'KL' })).id;
  const someone = (await w.sa('users.save', { name: 'Other Maker', email: 'other@co.com', employeeId: 'E99', roles: ['maker'], plantIds: [w.P1], active: true, password: 'Password-123456' })).id;
  const item = (kpiId, makerId) => ({ plantId: w.P1, kpiId, makerId, checkerId: w.checker, periodKey: '2026-05', dueDate: '2026-12-31' });
  await w.sa('assignments.create', { items: [item(w.kpi, w.maker), item(other, someone)] });
  const mine = await w.call(w.maker, 'rows.list', { year: 2026 });
  assert.ok(mine.length && mine.every((r) => r.kpiId === w.kpi));
  assert.ok((await w.call(w.maker, 'dashboard', { year: 2026 })).kpis.every((k) => !JSON.stringify(k).includes('Not mine')));
  assert.ok((await w.call(w.checker, 'rows.list', { year: 2026 })).some((r) => r.kpiId === other));
});

test('the Super Admin approves several Checker-approved entries at once', async () => {
  const w = await world();
  const ids = ['2026-04', '2026-05'].map((p) => `${w.P1}_${w.kpi}_${p}`);
  await w.sa('assignments.create', { items: ['2026-04', '2026-05'].map((periodKey) => ({ plantId: w.P1, kpiId: w.kpi, makerId: w.maker, checkerId: w.checker, periodKey, dueDate: '2026-12-31' })) });
  const get = (id) => w.deps.store.get('esg_submissions', id);
  for (const id of ids) { await w.call(w.maker, 'entry.save', { id, value: 5 }); await w.call(w.maker, 'entry.submit', { id }); }
  await w.call(w.checker, 'check.decide', { id: ids[0], decision: 'approve', rev: (await get(ids[0])).rev });
  const items = await Promise.all(ids.map(async (id) => ({ id, rev: (await get(id)).rev })));
  await assert.rejects(w.call(w.checker, 'final.bulk', { items }));
  const out = await w.sa('final.bulk', { items });
  assert.equal(out.approved, 1);
  assert.equal(out.failures.length, 1, 'one not yet checked is refused');
  assert.equal((await get(ids[0])).status, 'APPROVED');
  assert.equal((await get(ids[1])).status, 'SUBMITTED');
});

test('the server records the log date, and the Maker is offered the open months', async () => {
  const w = await world();
  const ids = ['2026-04', '2026-05'].map((p) => `${w.P1}_${w.kpi}_${p}`);
  await w.sa('assignments.create', { items: ['2026-04', '2026-05'].map((periodKey) => ({ plantId: w.P1, kpiId: w.kpi, makerId: w.maker, checkerId: w.checker, periodKey, dueDate: '2026-12-31' })) });
  await w.call(w.maker, 'entry.save', { id: ids[0], value: 5, loggedAt: '2001-01-01T00:00:00Z' });
  const first = (await w.deps.store.get('esg_submissions', ids[0])).loggedAt;
  assert.ok(first && !first.startsWith('2001'));
  const d = await w.call(w.maker, 'rows.detail', { id: ids[0] });
  assert.ok(ids.every((id) => d.periods.some((p) => p.id === id)));
  assert.equal(d.row.loggedAt, first);
});

test('a recurring assignment opens each period as it starts, with no count or end', async () => {
  const { runSchedules, keyFor } = require('../functions/src/services/schedules');
  assert.equal(keyFor('quarterly', '2026-12', 4), 'FY2026-Q3');
  assert.equal(keyFor('halfyearly', '2027-02', 4), 'FY2026-H2');
  assert.equal(keyFor('annual', '2027-03', 4), 'FY2026');
  const w = await world();
  const item = { plantId: w.P1, kpiId: w.kpi, makerId: w.maker, checkerId: w.checker };
  const nowMonth = w.deps.now().toISOString().slice(0, 7);
  const out = await w.sa('schedules.create', { items: [item], frequency: 'monthly', startMonth: nowMonth, dueDay: 10 });
  assert.deepEqual(out, { schedules: 1, count: 1 });
  const all = () => w.deps.store.query('kpi_assignments', { kpiId: w.kpi });
  const later = (days) => ({ ...w.deps, user: null, now: () => new Date(w.deps.now().getTime() + days * 86400e3) });
  assert.equal(await runSchedules(later(0)), 0, 'nothing twice');
  const { monthDiff } = require('../functions/src/core/periods');
  const due = monthDiff(nowMonth, later(95).now().toISOString().slice(0, 7));
  assert.equal(await runSchedules(later(95)), due, 'catches up, one per month');
  const opened = await runSchedules(later(800));
  assert.ok(opened > 20);
  assert.ok((await all()).length > 24, 'no cap');
  // Deleted entry: assigning again from the same month brings back only what is missing.
  const id = `${w.P1}_${w.kpi}_${nowMonth}`;
  await w.sa('entries.delete', { ids: [id], confirm: 'DELETE' });
  assert.equal((await w.sa('schedules.create', { items: [item], frequency: 'monthly', startMonth: nowMonth, dueDay: 10 })).count, 1);
  await w.sa('schedules.stop', { id: `${w.P1}_${w.kpi}` });
  assert.equal(await runSchedules(later(1200)), 0);
});

test('an approved entry is locked until the Super Admin accepts the Maker unlock request', async () => {
  const w = await world();
  await w.move('2026-07', 'approved');
  const id = w.id('2026-07');
  const list = async () => (await w.sa('rows.page', { scope: 'unlock' })).rows;
  await rejects(w.call(w.maker, 'entry.save', { id, value: 11 }), /Locked/);
  await rejects(w.call(w.checker, 'unlock.request', { id, remarks: 'x' }), /./);
  await rejects(w.call(w.maker, 'unlock.request', { id, remarks: '' }), /Reason/);
  await w.call(w.maker, 'unlock.request', { id, remarks: 'Wrong meter reading' });
  await rejects(w.call(w.maker, 'unlock.request', { id, remarks: 'again' }), /already/);
  await rejects(w.call(w.maker, 'unlock.decide', { id, decision: 'approve' }), /./);
  assert.equal((await list()).length, 1);
  await w.sa('unlock.decide', { id, decision: 'reject', remarks: 'Figure is right' });
  assert.equal((await list()).length, 0);
  assert.equal((await w.get('2026-07')).status, 'APPROVED');
  await w.call(w.maker, 'unlock.request', { id, remarks: 'Invoice received' });
  await w.sa('unlock.decide', { id, decision: 'approve' });
  assert.equal((await list()).length, 0);
  await w.call(w.maker, 'entry.save', { id, value: 11 });
  assert.equal((await w.get('2026-07')).value, 11);
});

test('the Developer has Super Admin functions and the Super Admin cannot touch that account', async () => {
  const w = await world();
  const root = await w.deps.store.get('users', 'root');
  const person = { employeeId: 'DEV', name: 'Dev', email: 'dev@co.com', roles: ['developer'] };
  const dev = (await w.sa('users.save', person)).id;
  assert.deepEqual((await w.deps.store.get('users', dev)).roles, ['superadmin', 'developer']);
  await rejects(w.sa('users.save', { ...person, employeeId: 'D2', email: 'd2@co.com' }), /permission/i);
  await rejects(w.sa('users.save', { ...person, id: dev, roles: ['maker'], plantIds: [w.P1] }), /protected/);
  await rejects(w.sa('users.save', { ...person, id: dev, roles: ['superadmin'], active: false }), /protected/);
  await rejects(w.sa('users.reset', { id: dev }), /protected/);
  assert.equal((await w.sa('users.delete', { ids: [dev], confirm: 'DELETE' })).deleted, 0);
  // the Developer can do what a Super Admin does, and manage the Super Admin
  assert.ok(await w.call(dev, 'audit.list', {}));
  await w.call(dev, 'users.save', { ...root, id: 'root', active: false });
  await rejects(w.call(dev, 'users.save', { ...person, id: dev, roles: ['superadmin'] }), /Developer/);
});

test('a screen can be exported, and All Submissions can be searched by KPI', async () => {
  const w = await world();
  assert.equal((await w.sa('rows.page', { scope: 'all', search: 'dies' })).total, 4);
  assert.equal((await w.sa('rows.page', { scope: 'all', search: 'water' })).total, 0);
  const sections = [{ name: 'Users', head: ['Name', 'Value'], body: [['A', 1], ['=1+1', 2]] }, { name: 'Users', head: ['X'], body: [['y']] }];
  for (const format of ['xlsx', 'pdf']) {
    const out = await w.call(w.maker, 'table.export', { format, title: 'User Management', sections });
    assert.match(out.name, new RegExp(`^User-Management-.*\\.${format}$`));
    assert.ok(out.base64.length > 500);
  }
  await rejects(w.sa('table.export', { format: 'pdf', title: 'x', sections: [] }), /Nothing/);
});

test('assignments and factors can be deleted in bulk; entries with data stay', async () => {
  const w = await world();
  await w.move('2026-07', 'draft');
  const out = await w.sa('assignments.bulkDelete', { ids: [w.id('2026-07'), w.id('2026-08'), w.id('2026-09')], confirm: 'DELETE' });
  assert.equal(out.deleted, 2);
  assert.equal(out.failures.length, 1);
  await w.sa('factors.save', { kpiId: w.kpi, from: '2026-04', ghg: 2.5, energy: 35, scope: 1, source: 'test' });
  const [f] = (await w.sa('factors.list')).factors;
  await rejects(w.call(w.maker, 'factors.bulkDelete', { ids: [f.id], confirm: 'DELETE' }), /./);
  assert.equal((await w.sa('factors.bulkDelete', { ids: [f.id], confirm: 'DELETE' })).deleted, 1);
});

test('the Super Admin enters and bulk uploads for a Maker; the Checker still verifies', async () => {
  const ExcelJS = require(require.resolve('exceljs', { paths: [require('path').join(__dirname, '../functions')] }));
  const w = await world();
  const id = w.id('2026-07');
  await w.sa('entry.save', { id, value: 7 });
  await w.sa('entry.submit', { id });
  assert.equal((await w.get('2026-07')).enteredBy, 'Root');
  await rejects(w.sa('final.decide', { id, decision: 'approve', rev: (await w.get('2026-07')).rev }), /Checker approval/);
  await w.call(w.checker, 'check.decide', { id, decision: 'approve', rev: (await w.get('2026-07')).rev });
  await w.sa('final.decide', { id, decision: 'approve', rev: (await w.get('2026-07')).rev });
  await rejects(w.sa('entry.save', { id, value: 9 }), /Locked/);
  await rejects(w.call(w.newbie, 'entry.save', { id: w.id('2026-08'), value: 1 }), /./);
  assert.equal((await w.sa('rows.page', { scope: 'entry' })).total, 3);
  assert.equal((await w.sa('rows.page', { scope: 'entry', makerId: w.newbie })).total, 0);

  const file = await w.sa('import.template', { type: 'data', plantId: w.P1 });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(file.base64, 'base64'));
  wb.worksheets[0].getCell('G2').value = 42; // the other two rows stay blank
  const base64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  const out = await w.sa('import.commit', { type: 'data', base64, submit: true });
  assert.deepEqual([out.imported, out.failures.length], [1, 0]);
  const s = await w.get('2026-08');
  assert.deepEqual([s.value, s.status, s.enteredBy], [42, 'SUBMITTED', 'Root']);
});

test('the Super Admin can approve directly and act as Checker; others cannot', async () => {
  const w = await world();
  await rejects(w.call(w.maker, 'entry.approve', { id: w.id('2026-07') }), /./);
  await rejects(w.sa('entry.approve', { id: w.id('2026-07') }), /value/i);
  await w.sa('entry.save', { id: w.id('2026-07'), value: 5 });
  await w.sa('entry.approve', { id: w.id('2026-07') });
  const a = await w.get('2026-07');
  assert.deepEqual([a.status, a.approvedBy, a.checkedBy], ['APPROVED', 'root', null]);
  await w.move('2026-08', 'submitted');
  assert.equal((await w.sa('rows.page', { scope: 'checking' })).total, 1);
  await w.sa('check.decide', { id: w.id('2026-08'), decision: 'approve', rev: (await w.get('2026-08')).rev });
  assert.equal((await w.get('2026-08')).status, 'APPROVED');
  await w.move('2026-09', 'draft');
  const out = await w.sa('final.bulk', { direct: true, items: [{ id: w.id('2026-09'), rev: (await w.get('2026-09')).rev }, { id: w.id('2026-10'), rev: 0 }] });
  assert.deepEqual([out.approved, out.failures.length], [1, 1]);
});

test('a bulk upload can be taken in batches, with one history record', async () => {
  const w = await world();
  const ExcelJS = require('../functions/node_modules/exceljs');
  const t = await w.sa('import.template', { type: 'plants' });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(t.base64, 'base64'));
  for (let n = 1; n <= 5; n++) wb.worksheets[0].addRow([`BATCH${n}`, `Batch plant ${n}`, 'Pune']);
  const base64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
  const job = 'batch-test-0001';
  const seen = [];
  let from = 0, imported = 0;
  do {
    const out = await w.sa('import.commit', { type: 'plants', base64, job, from, count: 2 });
    imported += out.imported; assert.equal(out.failures.length, 0); assert.equal(out.total, 5);
    from = out.next; seen.push(from);
  } while (from);
  assert.deepEqual(seen, [2, 4, null]);
  assert.equal(imported, 5);
  const history = (await w.sa('import.history')).filter((h) => h.type === 'plants');
  assert.equal(history.length, 1);
  assert.equal(history[0].rows, 5);
  assert.equal(history[0].imported, 5);
});

test('only the Developer can see the Developer role and switch its approval mail', async () => {
  const w = await world();
  const person = { employeeId: 'DEVX', name: 'Sushil', email: 'sushil@co.com', roles: ['developer'] };
  const dev = (await w.sa('users.save', person)).id;
  const asDev = (action, data) => w.call(dev, action, data);
  const other = (await w.sa('users.list')).find((x) => x.id === dev);
  assert.deepEqual([other.roles, other.locked], [['superadmin'], true]);
  assert.deepEqual((await asDev('users.list')).find((x) => x.id === dev).roles, ['superadmin', 'developer']);
  await assert.rejects(w.sa('users.save', { ...person, id: dev, name: 'X' }), /protected/);
  await assert.rejects(w.sa('developer.mail', { on: true }));
  await asDev('developer.mail', { on: true });
  await asDev('session.start');
  assert.equal((await asDev('bootstrap')).system.developerApprovalMail, true);
  assert.ok(!('developerApprovalMail' in (await w.sa('bootstrap')).system));
  assert.ok(!/developer/i.test(JSON.stringify((await w.sa('audit.list')).rows)));
  await w.sa('system.save', { reminderDaysBefore: 3, overdueEveryDays: 3, maxFileMB: 5 });
  assert.equal((await asDev('bootstrap')).system.developerApprovalMail, true);
});

test('totals calculated from factors cannot be assigned', async () => {
  const w = await world();
  const base = { category: 'E', subCategory: 'Emissions', frequency: 'monthly', direction: 'lower', valueType: 'number' };
  const s1 = (await w.sa('kpis.save', { ...base, code: 'ENV-005', name: 'Scope 1', unit: 'tCO2e' })).id;
  const s2 = (await w.sa('kpis.save', { ...base, code: 'ENV-006', name: 'Scope 2', unit: 'tCO2e' })).id;
  const assign = (kpiId) => w.sa('assignments.create', { items: [{ plantId: w.P1, kpiId, makerId: w.maker, checkerId: w.checker, periodKey: '2026-10', dueDate: '2026-11-10' }], dryRun: true });
  assert.equal((await assign(s1)).count, 1);
  const factor = (await w.sa('factors.save', { kpiId: w.kpi, from: '2024-04', energy: 35.7, ghg: 2.6, scope: '1', source: 'test' })).id;
  assert.deepEqual((await w.sa('factors.list')).calculated, [s1]);
  await rejects(assign(s1), /calculated automatically/);
  assert.equal((await assign(s2)).count, 1);
  await w.sa('factors.delete', { id: factor });
  assert.equal((await assign(s1)).count, 1);
});

test('every default factor can be saved, including Scope 3', async () => {
  const w = await world();
  const { defaults } = await w.sa('factors.list');
  assert.ok(defaults.length > 90);
  assert.equal(new Set(defaults.map((d) => d.code)).size, defaults.length);
  for (const [i, d] of defaults.entries()) {
    if (!['kWh', 'KL', 'L', 'kg', 'MT', 'SCM'].includes(d.unit)) await w.sa('units.save', { add: d.unit }).catch(() => {});
    const { id } = await w.sa('kpis.save', { code: d.code, name: `Default ${i}`, category: 'E', unit: d.unit, valueType: 'number', direction: 'lower' });
    for (const v of d.values) await w.sa('factors.save', { ...v, kpiId: id, scope: String(v.scope) });
  }
  assert.ok((await w.sa('factors.list')).factors.some((f) => f.scope === 3));
});
