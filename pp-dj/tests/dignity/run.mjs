// Dignity Skill Matrix module: runs the REAL module in jsdom with synthetic data (run: npm run test:dignity – needs esbuild + jsdom)
import { build } from 'esbuild'; import { JSDOM } from 'jsdom'; import assert from 'assert';
const here = new URL('.', import.meta.url).pathname;
await build({ entryPoints: [here + 'entry.js'], bundle: true, format: 'esm', platform: 'node', outfile: here + 'out.mjs', logLevel: 'error',
  plugins: [{ name: 'stubs', setup(b) { b.onResolve({ filter: /\/fb\.js$/ }, () => ({ path: here + 'stub_fb.js' })); b.onResolve({ filter: /\/data\.js$/ }, () => ({ path: here + 'stub_data.js' })); } }] });
const w = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true, url: 'http://localhost/' }).window;
Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, sessionStorage: w.sessionStorage, Event: w.Event, HTMLElement: w.HTMLElement });
globalThis.bootstrap = w.bootstrap = { Modal: class { constructor() {} show() {} hide() {} dispose() {} }, Toast: class { constructor() {} show() {} } };
const errs = []; process.on('unhandledRejection', e => errs.push(e)); w.addEventListener('error', e => errs.push(e.error));
const { dig, S, L, crudPage } = await import('./out.mjs'); const F = globalThis.__FIX, W = globalThis.__W;
const sleep = ms => new Promise(r => setTimeout(r, ms)), click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const root = document.getElementById('root'); let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };
const tab = async k => { click(root.querySelector(`[data-t="${k}"]`)); await sleep(30); }, text = () => root.textContent.replace(/\s+/g, ' ');

// ---------- fixtures ----------
const today = new Date(); const y = today.getFullYear(), m = today.getMonth() + 1, fy = m >= 4 ? y : y - 1, d = (mm, dd = 10) => `${mm >= 4 ? fy : fy + 1}-${String(mm).padStart(2, '0')}-${dd}`;
S.ref.plants.push({ id: 'P1', name: 'Polyplastics', active: true }); S.ref.departments.push({ id: 'D1', plantId: 'P1', name: 'Moulding' }, { id: 'D2', plantId: 'P1', name: 'Painting' });
S.ref.sections.push({ id: 'S1', plantId: 'P1', departmentId: 'D1', name: 'Line 1' }); S.indexRef();
S.state.profile = { role: 'superAdmin', name: 'Admin', plantId: 'P1' }; S.state.user = { uid: 'u1' }; S.state.plantFilter = 'P1';
const E = (i, o = {}) => ({ id: 'E' + i, plantId: 'P1', code: '10' + i, name: 'Emp ' + i, departmentId: 'D1', sectionId: 'S1', status: 'Active', doj: '2020-04-01', ...o });
F.employees = [E(1), E(2), E(3, { departmentId: 'D2', sectionId: '' })];
F.workstations = [{ id: 'w1', plantId: 'P1', code: '1', name: 'IMM 100T', departmentId: 'D1', category: 1, tonnage: '100' }, { id: 'w2', plantId: 'P1', code: '2', name: 'IMM 2000T', departmentId: 'D1', category: 4, critical: true }, { id: 'wX', plantId: 'P1', code: '9', name: 'Spray booth', departmentId: 'D2', category: 3 }];
F.theoryTopics = [{ id: 't1', plantId: 'ALL', name: 'Safety & Kaizen', category: 2 }, { id: 't2', plantId: 'P1', name: '5S & FIFO', departmentId: 'D1', category: 1 }];
const rec = (e, k, id, score, date, extra = {}) => ({ id: `${e}${id}${date}`, employeeId: e, [k]: id, score, date, ...extra });
F.wsAssessments = [rec('E1', 'workstationId', 'w1', 80, d(4)), rec('E1', 'workstationId', 'w1', 100, d(6)), rec('E1', 'workstationId', 'w2', 96, d(5))];
F.theoryAssessments = [rec('E1', 'topicId', 't1', 100, d(5)), rec('E1', 'topicId', 't2', 90, d(5))];
F.msPlans = [{ id: 'p1', plantId: 'P1', employeeId: 'E2', workstationId: 'w2', workstationCode: '2', workstationName: 'IMM 2000T', month: d(8).slice(0, 7) }];
await dig.render(root); await sleep(60);

await T('menu entry exists for staff roles and is hidden from employees', () => {
  const mi = S.MENU.find(x => x.id === 'dignity'); assert.ok(mi); assert.ok(S.MENU.find(x => x.id === 'skillmatrix' && x.label === 'Skill Matrix'), 'old Skill Matrix still there');
  for (const r of ['superAdmin', 'plantAdmin', 'deptHead', 'trainer']) assert.ok(mi.view.includes(r)); assert.ok(!mi.view.includes('employee'));
});
await T('employee skill matrix: practical (100 + 96) ÷ 2 = 98, theory (100 + 90) ÷ 2 = 95, dignity 96.5, rating A', () => {
  const t = text(); assert.ok(/Practical score\s*98/.test(t), t.slice(0, 400)); assert.ok(/Theory score\s*95/.test(t)); assert.ok(/Dignity score\s*96\.5/.test(t));
  assert.ok(/IMM 100T/.test(t) && /IMM 2000T/.test(t) && !/Spray booth/.test(t), 'only workstations of the employee’s department'); assert.ok(/★/.test(root.innerHTML), 'critical operation star');
  assert.ok(/Coverage: 2 of 2 workstations · 2 of 2 theory topics/.test(t));
});
await T('score basis toggle: All = average of 80 and 100 on IMM 100T → practical 93, dignity 94', async () => {
  click(root.querySelector('#mb2')); await sleep(20); const t = text(); assert.ok(/Practical score\s*93/.test(t), t.slice(0, 500)); assert.ok(/Dignity score\s*94/.test(t));
  click(root.querySelector('#mb1')); await sleep(20); assert.ok(/Dignity score\s*96\.5/.test(text()));
});
await T('pass gate: rating A stays while every assessed item passes; one workstation below 92.5 % caps it at C', async () => {
  assert.ok(/>A</.test(root.querySelector('#dsheet').innerHTML)); F.wsAssessments.push(rec('E1', 'workstationId', 'w2', 90, d(7))); await dig.render(root); await sleep(40);
  const h = root.querySelector('#dsheet').innerHTML; assert.ok(/Rating capped at C/.test(h) && />C</.test(h));
  F.wsAssessments.pop(); await dig.render(root); await sleep(40);
});
await T('another employee with nothing assessed → dignity 0, rating D, coverage 0', async () => {
  const sel = root.querySelector('#me'); sel.value = 'E2'; sel.dispatchEvent(new w.Event('change')); await sleep(20); const t = text(); assert.ok(/Dignity score\s*0/.test(t) && /Coverage: 0 of 2 workstations/.test(t)); assert.ok(/>D</.test(root.querySelector('#dsheet').innerHTML));
  sel.value = 'E1'; sel.dispatchEvent(new w.Event('change'));
});
await T('department change brings in that department’s workstations only', async () => {
  const md = root.querySelector('#md'); md.value = 'D2'; md.dispatchEvent(new w.Event('change')); await sleep(20); const t = text(); assert.ok(/Spray booth/.test(t) && !/IMM 100T/.test(t)); md.value = 'D1'; md.dispatchEvent(new w.Event('change')); await sleep(20);
});
await T('multi-skill matrix: grid, plan / actual, compliance and operators-at-independent counts', async () => {
  await tab('multi'); const t = text(); assert.ok(/IMM 100T/.test(t) && /Plan/.test(t) && /Mark “O” for compliance/.test(t)); assert.strictEqual(root.querySelectorAll('td.cl').length, 4, '2 employees × 2 workstations');
  const rows = [...root.querySelectorAll('tbody tr')]; assert.ok(/Operators at “independent” or above/.test(rows.at(-1).textContent));
  const e2 = rows.find(r => r.textContent.includes('Emp 2')); const cells = [...e2.children].map(c => c.textContent.trim()); assert.ok(cells.includes('1') && cells.includes('0'), 'plan 1 / actual 0 for Emp 2: ' + cells.join('|'));
});
await T('clicking a grid circle records a practical score through save() with the right fields', async () => {
  W.length = 0; click(root.querySelector('td.cl[data-e="E2"][data-w="w1"]')); await sleep(20);
  const m = document.querySelector('.modal'); m.querySelector('[name=score]').value = '95'; m.querySelector('[name=date]').value = d(9); click(m.querySelector('[data-save]')); await sleep(40);
  const s = W.find(x => x.op === 'create' && x.name === 'wsAssessments'); assert.ok(s, JSON.stringify(W)); assert.deepStrictEqual([s.data.employeeId, s.data.workstationId, s.data.score, s.data.plantId, s.data.type], ['E2', 'w1', 95, 'P1', 'Monthly observation']); assert.ok(s.data.departmentId === 'D1' && s.data.assessedByName === 'Admin');
  document.querySelectorAll('.modal').forEach(x => x.remove());
});
await T('score outside 0–100 is rejected', async () => {
  W.length = 0; click(root.querySelector('td.cl[data-e="E2"][data-w="w2"]')); await sleep(20); const m = document.querySelector('.modal'); m.querySelector('[name=score]').value = '140'; m.querySelector('[name=date]').value = d(9); click(m.querySelector('[data-save]')); await sleep(40);
  assert.ok(!W.some(x => x.name === 'wsAssessments')); assert.ok(/between 0 and 100/.test(m.querySelector('[data-err]').textContent)); m.remove();
});
await T('planning a workstation for a month creates / removes msPlans documents', async () => {
  W.length = 0; const mk = d(10).slice(0, 7); click(root.querySelector(`td.pm[data-e="E1"][data-m="${mk}"]`)); await sleep(20); const m = document.querySelector('.modal'), sel = m.querySelector('[name=ws]');
  [...sel.options].forEach(o => (o.selected = o.value === 'w2')); click(m.querySelector('[data-save]')); await sleep(40);
  const c = W.find(x => x.op === 'create' && x.name === 'msPlans'); assert.ok(c && c.data.workstationId === 'w2' && c.data.month === mk && c.data.employeeId === 'E1'); m.remove();
  click(root.querySelector(`td.pm[data-e="E1"][data-m="${mk}"]`)); await sleep(20); const m2 = document.querySelector('.modal'); [...m2.querySelector('[name=ws]').options].forEach(o => (o.selected = false)); click(m2.querySelector('[data-save]')); await sleep(40);
  assert.ok(W.some(x => x.op === 'delete' && x.name === 'msPlans')); m2.remove();
});
await T('skill card: photo area, dignity number, rating and assigned workstations', async () => {
  await tab('card'); const h = root.innerHTML; assert.ok(/EMPLOYEE SKILL CARD/.test(h) && /Work Station Assigned/.test(h) && /IMM 100T/.test(h) && /Dignity/.test(h)); assert.ok(/96\.5/.test(text()));
});
await T('monthly observation sheet: employees × 12 months for one workstation, latest score of the month', async () => {
  await tab('observe'); const t = text(); assert.ok(/Jan.*Dec/.test(t) && /IMM 100T/.test(t)); assert.strictEqual(root.querySelectorAll('td.oc').length, 24, '2 employees × 12 months');
  const my = root.querySelector('#my'); my.value = String(fy); my.dispatchEvent(new w.Event('change')); await sleep(20);
  const e1 = [...root.querySelectorAll('tbody tr')].find(r => r.textContent.includes('Emp 1')); assert.ok(/100/.test(e1.textContent), 'June score 100 shown for Emp 1'); assert.ok(/Can train others/.test(e1.textContent));
});
await T('theory scores: whole-section entry writes one theoryAssessments row per typed score', async () => {
  await tab('theory'); const ts = root.querySelector('#mt'); ts.value = 't1'; ts.dispatchEvent(new w.Event('change')); await sleep(20); W.length = 0; const ins = [...root.querySelectorAll('input[data-e]')]; assert.strictEqual(ins.length, 2);
  ins[0].value = '88'; root.querySelector('#td').value = d(9); click(root.querySelector('#ts')); await sleep(50);
  const b = W.find(x => x.op === 'batch'); assert.ok(b && b.ops.length === 1 && b.ops[0].col === 'theoryAssessments' && b.ops[0].data.score === 88 && b.ops[0].data.employeeId === 'E1' && b.ops[0].data.topicId === 't1' && b.ops[0].data.date === d(9));
  ins[0].value = '101'; W.length = 0; click(root.querySelector('#ts')); await sleep(30); assert.ok(!W.some(x => x.op === 'batch'), 'out-of-range score rejected');
});
await T('rules tab: Super Admin saves validated rules; plant admin sees them read-only', async () => {
  await tab('rules'); (globalThis.__SET ||= []).length = 0; const pp = root.querySelector('[data-k=practicalPass]'); pp.value = '90'; click(root.querySelector('#rs')); await sleep(40);
  const s = globalThis.__SET.find(x => x.path === 'systemSettings/skillrules'); assert.ok(s && s.v.practicalPass === 90 && s.v.gate === true && s.o.merge);
  await tab('rules'); root.querySelector('[data-k=bandIndependent]').value = '40'; globalThis.__SET.length = 0; click(root.querySelector('#rs')); await sleep(30); assert.strictEqual(globalThis.__SET.length, 0, 'bands out of order rejected');
  S.state.profile = { role: 'plantAdmin', name: 'PA', plantId: 'P1' }; await dig.render(root); await sleep(40); await tab('rules'); assert.ok([...root.querySelectorAll('[data-k]')].every(i => i.disabled) && !root.querySelector('#rs'));
  await tab('ws'); assert.ok(root.querySelector('[data-add]'), 'plant admin can maintain workstations');
  S.state.profile = { role: 'trainer', name: 'T', plantId: 'P1' }; await dig.render(root); await sleep(40); await tab('ws'); assert.ok(!root.querySelector('[data-add]'), 'trainer cannot edit masters'); await tab('records'); assert.ok(root.querySelector('[data-add]'), 'trainer can enter assessments');
  S.state.profile = { role: 'superAdmin', name: 'Admin', plantId: 'P1' };
});
await T('every tab renders for super admin without errors, incl. empty data', async () => {
  await dig.render(root); await sleep(40); for (const k of ['matrix', 'multi', 'card', 'observe', 'theory', 'records', 'ws', 'topics', 'rules']) { await tab(k); assert.ok(root.querySelector('#dp').innerHTML.length > 50, k); }
  const keep = { ...F }; for (const k of Object.keys(F)) F[k] = []; await dig.render(root); await sleep(40); for (const k of ['matrix', 'multi', 'card', 'observe', 'theory', 'records', 'ws', 'topics', 'rules']) await tab(k); Object.assign(F, keep);
});
await T('exports: Excel workbook, PDF and print are produced from the selected employee / grid', async () => {
  const sheets = [], pdf = [], opened = []; globalThis.XLSX = w.XLSX = { utils: { book_new: () => ({ s: [] }), aoa_to_sheet: a => a, book_append_sheet: (wb, ws, n) => sheets.push({ n, ws }) }, writeFile: () => {} };
  class PDF { constructor() { this.internal = { pageSize: { getWidth: () => 595 } }; this.lastAutoTable = { finalY: 300 }; } autoTable(o) { pdf.push(['table', o.head[0][0], o.body.length]); if (o.didParseCell) o.body.forEach((_, i) => o.didParseCell({ section: 'body', row: { index: i }, cell: { styles: {} } })); } save(f) { pdf.push(['save', f]); } }
  for (const m of ['setFillColor', 'rect', 'setTextColor', 'setFontSize', 'text', 'line']) PDF.prototype[m] = function () {}; w.jspdf = { jsPDF: PDF }; w.open = () => ({ document: { write: h => opened.push(h), close() {} }, print() {} });
  await dig.render(root); await sleep(40); click(root.querySelector('#xx')); const sh = sheets.pop(); assert.strictEqual(sh.n, 'Skill Matrix'); assert.ok(sh.ws.some(r => r[0] === 'IMM 100T' && r[2] === 100) && sh.ws.some(r => r.includes('Dignity score') && r.includes(93.5)));
  click(root.querySelector('#xf')); assert.deepStrictEqual(pdf.filter(x => x[0] === 'table').map(x => [x[1], x[2]]), [['Practical skill (workstation)', 2], ['Theory knowledge', 2]]); assert.ok(pdf.some(x => x[0] === 'save' && x[1] === 'SkillMatrix_101.pdf'));
  click(root.querySelector('#xp')); assert.ok(opened.length === 1 && /Dignity score/.test(opened[0]) && /IMM 2000T/.test(opened[0]));
  await tab('multi'); click(root.querySelector('#xx')); const ms = sheets.pop(); assert.strictEqual(ms.n, 'Multi-skill matrix'); assert.ok(ms.ws[0].includes('Dignity score') && ms.ws[0].includes('Plan') && ms.ws.length === 3);
  await tab('card'); click(root.querySelector('#ca')); assert.ok(opened.length === 2 && (opened[1].match(/EMPLOYEE SKILL CARD/g) || []).length === 2, 'prints one card per employee in the selection');
});
await T('records tab lists practical and theory rows, newest first, with Excel / PDF / bulk buttons', async () => {
  await dig.render(root); await sleep(40); await tab('records'); await sleep(40); assert.ok(root.querySelector('[data-xl]') && root.querySelector('[data-pf]') && root.querySelector('[data-bulk]') && root.querySelector('[data-btpl]'));
  const dates = [...root.querySelectorAll('tbody tr')].map(r => r.children[1]?.textContent); assert.ok(dates.length >= 4); click(root.querySelector('[data-k=th]')); await sleep(40); assert.ok(/Safety & Kaizen/.test(text()));
});
await T('bulk upload parsers: practical + theory rows validated against employees, workstations / topics, dates and scores', () => {
  S.state.profile = { role: 'superAdmin', name: 'Admin' }; S.state.plantFilter = 'P1';
  const p = dig.recordsBulk('ws').parse([{ 'Employee Code': '101', Workstation: 'imm 100t', Date: '2026-12-01', 'Score (%)': 95 }, { 'Employee Code': '101', Workstation: '2', Date: '2026-12-01', 'Score (%)': 90, Type: 'Poison cake' }, { 'Employee Code': '999', Workstation: 'IMM 100T', Date: '2026-12-01', 'Score (%)': 95 },
    { 'Employee Code': '101', Workstation: 'Spray booth', Date: '2026-12-01', 'Score (%)': 95 }, { 'Employee Code': '101', Workstation: 'IMM 100T', Date: '01-12-2026', 'Score (%)': 95 }, { 'Employee Code': '101', Workstation: 'IMM 100T', Date: '2026-12-01', 'Score (%)': 120 }, { 'Employee Code': '101', Workstation: 'IMM 100T', Date: '2026-12-01', 'Score (%)': 90, Type: 'Nope' }]);
  assert.deepStrictEqual(p.map(x => !x.errs.length), [true, true, false, false, false, false, false]); assert.strictEqual(p[0].op.col, 'wsAssessments'); assert.strictEqual(p[0].op.data.workstationId, 'w1'); assert.strictEqual(p[1].op.data.type, 'Poison cake');
  const q = dig.recordsBulk('th').parse([{ 'Employee Code': '101', 'Theory Topic': 'safety & kaizen', Date: '2026-12-01', 'Score (%)': 80 }, { 'Employee Code': '103', 'Theory Topic': '5S & FIFO', Date: '2026-12-01', 'Score (%)': 80 }]);
  assert.deepStrictEqual(q.map(x => !x.errs.length), [true, false]); assert.strictEqual(q[0].op.data.topicId, 't1');
  const ws = dig.workstationsBulk().parse([{ Plant: 'Polyplastics', 'Workstation No.': '5', Workstation: 'IMM 500T', Department: 'Moulding', Criticality: 'Silver', 'Machine Tonnage': 500, 'Critical Operation': 'Y' }, { Plant: 'Polyplastics', Workstation: 'IMM 100T', Department: 'Moulding' }, { Plant: 'Polyplastics', Workstation: 'X', Department: 'Nowhere' }, { Plant: 'Polyplastics', Workstation: 'Y', Department: 'Moulding', Criticality: 'Platinum' }, { Plant: 'Polyplastics', Workstation: 'Z' }], F.workstations);
  assert.deepStrictEqual(ws.map(x => !x.errs.length), [true, false, false, false, false]); assert.deepStrictEqual([ws[0].op.data.category, ws[0].op.data.critical, ws[0].op.data.departmentId], [2, true, 'D1']);
  const tp = dig.topicsBulk().parse([{ Plant: 'Polyplastics', 'Theory Topic': 'Visual aids', Department: 'Moulding', Section: 'Line 1', Criticality: 4 }, { Plant: 'Polyplastics', 'Theory Topic': 'safety & kaizen' }], [{ plantId: 'P1', name: 'Safety & Kaizen', departmentId: '', sectionId: '' }]);
  assert.deepStrictEqual(tp.map(x => !x.errs.length), [true, false]); assert.strictEqual(tp[0].op.data.sectionId, 'S1');
});
await new Promise(r => setTimeout(r, 30)); assert.deepStrictEqual(errs.map(e => e?.stack || String(e)), []); console.log(`${n} dignity module tests passed`);
