// All-tabs functional test: seeds the DEMO data into an in-memory Firestore, then renders every menu page for every role and clicks through every sub-tab.
// Fails on thrown errors, console.error output, red "Could not load" / alert-danger boxes and (for staff roles) pages that show no data at all.
// Run: node tests/tabs/run.mjs     (needs esbuild + jsdom)
import { build } from 'esbuild'; import { JSDOM } from 'jsdom'; import fs from 'fs'; import { createRequire } from 'module';
const here = new URL('.', import.meta.url).pathname, root = new URL('../../', import.meta.url).pathname;
await build({ entryPoints: [here + 'entry.js'], bundle: true, format: 'esm', platform: 'node', outfile: here + 'out.mjs', logLevel: 'error', nodePaths: [root + 'node_modules'],
  plugins: [{ name: 's', setup(b) { b.onResolve({ filter: /\/fb\.js$/ }, () => ({ path: here + 'stub_fb.js' })); } }] });
const dom = new JSDOM(fs.readFileSync(root + 'index.html', 'utf8'), { url: 'https://www.example.com/pp-dj/', pretendToBeVisual: true }), w = dom.window;
Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, sessionStorage: w.sessionStorage, location: w.location, history: w.history, CustomEvent: w.CustomEvent, Event: w.Event, MouseEvent: w.MouseEvent, MutationObserver: w.MutationObserver, Node: w.Node, HTMLElement: w.HTMLElement, FormData: w.FormData, URL: w.URL, File: w.File, FileReader: w.FileReader, DOMParser: w.DOMParser, Blob: w.Blob,
  addEventListener: w.addEventListener.bind(w), dispatchEvent: w.dispatchEvent.bind(w), removeEventListener: w.removeEventListener.bind(w), innerWidth: 1400, innerHeight: 900, getComputedStyle: w.getComputedStyle.bind(w), requestAnimationFrame: w.requestAnimationFrame.bind(w) });
try { Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true }); } catch { }
const CH = []; class Chart { constructor(el, cfg) { this.el = el; this.cfg = cfg; CH.push({ id: el?.id, cfg }); } destroy() {} update() {} resize() {} static register() {} }
Chart.defaults = { font: {}, plugins: {} }; globalThis.Chart = w.Chart = Chart;
globalThis.bootstrap = w.bootstrap = { Modal: class { constructor(el) { this.el = el; } show() {} hide() { this.el.dispatchEvent(new w.Event('hidden.bs.modal')); } dispose() {} }, Toast: class { show() {} }, Tooltip: class { }, Dropdown: class { } };
w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,iVBORw0KGgo='; w.HTMLCanvasElement.prototype.getContext = () => null;
const PRINTS = []; w.open = globalThis.open = () => { const o = { document: { write(h) { PRINTS.push(h); }, close() {} }, print() {}, focus() {}, close() {} }; return o; };
const EXP = { xlsx: 0, pdf: 0 };
const noopProxy = () => new Proxy(function () {}, { get: (t, k) => (typeof k === 'symbol' ? (k === Symbol.toPrimitive ? () => 100 : undefined) : Object.prototype.hasOwnProperty.call(t, k) ? t[k] : k === '__col' ? undefined : k === 'then' ? undefined : k === 'save' ? (() => { EXP.pdf++; }) : k === 'getNumberOfPages' ? (() => 1) : k === 'internal' ? { pageSize: { getWidth: () => 595, getHeight: () => 842 } } : noopProxy()), apply: () => noopProxy() });
globalThis.XLSX = w.XLSX = { utils: { aoa_to_sheet: () => ({}), book_new: () => ({}), book_append_sheet() {}, json_to_sheet: () => ({}), sheet_to_json: () => [] }, writeFile() { EXP.xlsx++; }, read: () => ({ SheetNames: [], Sheets: {} }) };
w.jspdf = { jsPDF: class { constructor() { return noopProxy(); } } }; globalThis.jspdf = w.jspdf;
const consoleErrs = []; const origErr = console.error; console.error = (...a) => { consoleErrs.push(a.map(x => x?.message || String(x)).join(' ')); };
const rejections = []; process.on('unhandledRejection', e => rejections.push(e?.message || String(e))); w.addEventListener('error', e => rejections.push(e.error?.message || e.message));
const X = await import('./out.mjs'); const { S, D, DEMO, MODS } = X;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- seed the demo data the way the server does ----------
const STORE = globalThis.__STORE, today = new Date().toISOString().slice(0, 10);
const demoDocs = () => DEMO.build({ today, batch: 'test', ts: { __sentinel: 'ts' } });
const writeDocs = docs => { for (const d of docs) { (STORE[d.col] ||= {})[d.id] = { ...d.data, createdAt: { __ts: true, toMillis: () => Date.now(), toDate: () => new Date() }, updatedAt: { __ts: true, toMillis: () => Date.now(), toDate: () => new Date() } }; } };
globalThis.__FN.seedDemoData = async () => { const docs = demoDocs(); writeDocs(docs); return { written: docs.length, byCollection: docs.reduce((m, x) => (m[x.col] = (m[x.col] || 0) + 1, m), {}) }; };
const demoRefs = () => { const out = []; for (const c of DEMO.CLEAR_COLLECTIONS.concat('plants')) for (const [id, d] of Object.entries(STORE[c] || {})) if (d.isDemo === true || DEMO.isDemoPlant(d.plantId) || (c === 'plants' && DEMO.DEMO_PLANTS.includes(id))) out.push([c, id]); return out; };
globalThis.__FN.clearDemoData = async () => { const l = demoRefs(); l.forEach(([c, id]) => delete STORE[c][id]); return { deleted: l.length, byCollection: l.reduce((m, [c]) => (m[c] = (m[c] || 0) + 1, m), {}) }; };
globalThis.__FN.demoDataStatus = async () => { const l = demoRefs(); return { total: l.length, byCollection: l.reduce((m, [c]) => (m[c] = (m[c] || 0) + 1, m), {}), plants: l.filter(x => x[0] === 'plants').length, usersInDemoPlants: 0 }; };

Object.assign(globalThis.__FN, { resetAppStatus: async () => ({ records: { trainingPlans: 3 }, setup: { employees: 2 }, logins: 1 }), resetAppData: async () => ({ deleted: 0, byCollection: {}, logins: 0, loginsNotDeleted: [], files: 0 }), generateNewJoinerTraining: async () => ({ created: 0, employees: 0 }), transferEmployee: async () => ({ moved: 0 }), completeAssignments: async () => ({ completed: 0, rejected: [] }), recordAssessment: async () => ({ pct: 80, result: 'Pass', status: 'Completed', attempt: 1 }), manageUser: async () => ({ uid: 'x' }), attendanceKey: async () => ({}), attendanceUpload: async () => ({}), submitTrainingRequest: async () => ({ count: 1, mail: [] }), decideTrainingRequest: async () => ({ mail: [] }) });
globalThis.__FN.getGmailConfig = async () => ({ user: '', fromName: 'DOJO 2.0', hasPassword: false }); globalThis.__FN.saveGmailConfig = async () => ({ ok: true }); globalThis.__FN.sendTestNotification = async () => ({ to: 'a@b.c' });
let pass = 0, fail = 0; const failures = [];
const ok = (c, m) => { if (c) { pass++; } else { fail++; failures.push(m); console.log('  ✗', m); } };
const view = () => document.getElementById('view');
async function mount(id, { settle = 120 } = {}) {
  const old = view(), v = old.cloneNode(false); old.replaceWith(v); consoleErrs.length = 0; rejections.length = 0; CH.length = 0;
  await MODS[id].render(v); await sleep(settle); return v;
}
const problems = v => { const p = [...consoleErrs, ...rejections]; const FAIL = /could not|failed|error|no fake|not a function|undefined|cannot read|is not defined|permission|missing or insufficient|invalid/i; const al = [...v.querySelectorAll('.alert-danger')].filter(a => FAIL.test(a.textContent)).map(a => 'alert: ' + a.textContent.trim().slice(0, 160)); return [...p, ...al]; };
const click = (el, ctor = w.MouseEvent) => el.dispatchEvent(new ctor('click', { bubbles: true, cancelable: true }));

// ---------- set up roles ----------
const ROLES = {
  superAdmin: { role: 'superAdmin', name: 'Super Admin', plantId: '', employeeId: '' },
  plantAdmin: { role: 'plantAdmin', name: 'Plant Admin', plantId: 'demo_p1', employeeId: '' },
  deptHead: { role: 'deptHead', name: 'Dept Head', plantId: 'demo_p1', departmentId: 'demo_p1_d_asm', employeeId: '' },
  trainer: { role: 'trainer', name: 'Ravi Trainer', plantId: 'demo_p1', employeeId: '' },
  employee: { role: 'employee', name: 'Emp', plantId: 'demo_p1', employeeId: 'demo_p1__DP1010' }
};
async function as(roleKey, plantFilter = 'ALL') {
  S.state.user = { uid: 'u_' + roleKey }; S.state.profile = { ...ROLES[roleKey], active: true, email: roleKey + '@x.y' }; S.state.plantFilter = plantFilter; S.state.year = new Date().getFullYear(); S.state.month = 'ALL';
  await D.loadRef();
}

// =====================================================================
console.log('\n[1] demo data generator');
const docs = demoDocs();
ok(docs.length > 1500, `generator produced ${docs.length} documents`);
ok(docs.every(d => d.id.startsWith('demo_') && d.data.isDemo === true), 'every id starts with demo_ and every doc is tagged isDemo');
ok(docs.every(d => d.col === 'plants' || DEMO.isDemoPlant(d.data.plantId)), 'every record lives in a demo plant');
ok(!docs.some(d => JSON.stringify(d.data).includes('@')), 'no e-mail address anywhere (nothing can be mailed)');
ok(new Set(docs.map(d => d.col + '/' + d.id)).size === docs.length, 'no duplicate ids');
ok(!docs.some(d => d.col === 'users'), 'no login accounts are created');

// pre-existing REAL data must survive seeding and clearing untouched
STORE.plants = { real1: { name: 'Real Plant', code: 'RP', active: true } }; STORE.employees = { real1__E1: { plantId: 'real1', code: 'E1', name: 'Real Emp', departmentId: 'rd', status: 'Active', doj: '2020-01-01', category: 'Operator', empType: 'Permanent' } };
STORE.departments = { rd: { plantId: 'real1', name: 'Real Dept', active: true } }; STORE.users = { u_superAdmin: { role: 'superAdmin', active: true, name: 'Super Admin' } };
STORE.activityLogs = { l1: { plantId: 'real1', action: 'x' } }; const realSnap = JSON.stringify([STORE.plants.real1, STORE.employees.real1__E1, STORE.departments.rd, STORE.users, STORE.activityLogs.l1]);
await as('superAdmin');

console.log('\n[2] Master Settings → Demo data: add');
const confirmYes = async () => { await sleep(10); const b = document.querySelector('.modal [data-ok]'); if (!b) throw new Error('no confirm dialog'); click(b); await sleep(10); };
async function openDemoTab() { const v = await mount('master'); const a = [...v.querySelectorAll('#mtabs .nav-link')].find(x => x.dataset.t === 'demo'); ok(!!a, 'Master Settings has a “Demo data” tab'); click(a); await sleep(80); return v; }
{
  let v = await openDemoTab();
  ok(/No demo data present/.test(v.textContent), 'status shows “No demo data present” before seeding');
  ok(!!v.querySelector('#dd-add') && !!v.querySelector('#dd-del'), 'Add / Delete buttons present');
  document.getElementById('filter-bar').innerHTML = '';
  click(v.querySelector('#dd-add')); await confirmYes(); await sleep(400);
  ok(/Added \/ refreshed/.test(v.textContent), 'add → success message: ' + v.querySelector('#dd-out')?.textContent.slice(0, 60));
  ok(Object.keys(STORE.employees).filter(k => k.startsWith('demo_p')).length === 52, '52 demo employees written');
  ok(S.ref.plants.some(p => p.id === 'demo_p1') && S.ref.plants.some(p => p.id === 'demo_p2'), 'reference data reloaded – both demo plants are selectable');
  ok(document.querySelectorAll('#filter-bar .fpill[data-g="plant"]').length >= 4, 'plant pills redrawn (All + real + 2 demo)');
  const after = JSON.stringify([STORE.plants.real1, STORE.employees.real1__E1, STORE.departments.rd, STORE.users, STORE.activityLogs.l1]); ok(after === realSnap, 'real plant / employee / user records untouched by seeding');
  click(v.querySelector('#dd-ref')); await sleep(60); ok(/demo record\(s\) present/.test(v.textContent), 'status after seeding reports the records');
  click(v.querySelector('#dd-add')); await confirmYes(); await sleep(400);
  ok(Object.keys(STORE.employees).filter(k => k.startsWith('demo_p')).length === 52, 're-adding is idempotent (still 52 employees, no duplicates)');
}


// ---------- interaction probes: search, filters, Excel/PDF, and add → search → edit → delete through the real form ----------
const modalCount = () => document.querySelectorAll('.modal').length;
const closeModals = () => document.querySelectorAll('.modal').forEach(m => m.remove());
const toasts = () => [...document.querySelectorAll('.toast')].map(t => t.textContent.trim());
function fillForm(form, plant) {
  for (const el of [...form.elements]) {
    if (!el.name || el.disabled || el.readOnly) continue; const t = el.type;
    if (t === 'file') { if (el.closest('div')?.querySelector('label')?.textContent.includes('*')) Object.defineProperty(el, 'files', { value: [new w.File(['demo'], 'demo.pdf', { type: 'application/pdf' })], configurable: true }); continue; } if (t === 'checkbox') continue;
    if (el.tagName === 'SELECT') { if (el.multiple) { if (el.options.length) { el.options[0].selected = true; } continue; } const opts = [...el.options].filter(o => o.value); const want = el.name === 'plantId' ? opts.find(o => o.value === plant) || opts[0] : opts[0]; if (want) { el.value = want.value; el.dispatchEvent(new w.Event('change', { bubbles: true })); } continue; }
    if (t === 'number') el.value = el.min ? Math.max(Number(el.min), 1) : 1; else if (t === 'date') el.value = today; else if (t === 'month') el.value = addM('2010-01', monthSeq++); else if (t === 'datetime-local') el.value = today + 'T10:00';
    else if (t === 'email') el.value = 'zz@test.invalid'; else if (/code/i.test(el.name) && /employee/i.test(el.name)) el.value = 'DP1001'; else el.value = 'ZZTEST' + el.name.slice(0, 6);
  }
}
let monthSeq = 0; const addM = (k, n) => { const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const keysNow = () => new Set(Object.entries(STORE).filter(([k]) => k !== 'activityLogs').flatMap(([k, c]) => Object.keys(c).map(i => k + '/' + i)));
const countAll = () => Object.entries(STORE).reduce((n, [k, c]) => n + (k === 'activityLogs' ? 0 : Object.keys(c).length), 0);
async function probe(label, plant) {
  const v = view(), out = [];
  // search + filters
  const q = v.querySelector('[data-q]'); if (q) { q.value = 'zzzz-nothing'; q.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(10); const empty = /No records/.test(v.querySelector('[data-tbl]')?.textContent || ''); if (!empty && v.querySelector('[data-tbl] tbody tr[data-i]')) out.push('search for gibberish still shows rows'); q.value = ''; q.dispatchEvent(new w.Event('input', { bubbles: true })); }
  for (const sel of v.querySelectorAll('select[data-f]')) { const o = [...sel.options].filter(x => x.value); if (o.length) { sel.value = o.at(-1).value; sel.dispatchEvent(new w.Event('change', { bubbles: true })); sel.value = ''; sel.dispatchEvent(new w.Event('change', { bubbles: true })); } }
  // exports
  for (const [sel, key] of [['[data-xl]', 'xlsx'], ['[data-pf]', 'pdf']]) { const b = v.querySelector(sel); if (!b) continue; const n = EXP[key]; consoleErrs.length = 0; rejections.length = 0; click(b); await sleep(10); if (EXP[key] === n) out.push(`${key} export did not produce a file`); out.push(...[...consoleErrs, ...rejections].map(e => `${key} export error: ${e}`)); }
  // add → search → edit → delete
  const add = v.querySelector('[data-add]');
  if (add) {
    closeModals(); const before = countAll(), keys0 = keysNow(); consoleErrs.length = 0; rejections.length = 0; click(add); await sleep(40);
    const form = document.querySelector('.modal form'); if (!form) return out.concat('Add button opened no form');
    fillForm(form, plant); const first = [...form.elements].find(e => e.name && e.type === 'text' && /^ZZTEST/.test(e.value)); const marker = first?.value;
    click(document.querySelector('.modal [data-save]')); await sleep(80);
    const err = document.querySelector('.modal [data-err]:not(.d-none)'); if (err) { out.push('Add form could not be saved: ' + err.textContent); closeModals(); return out; }
    ok(true, `${label}: Add → saved`); if (countAll() <= before) out.push('Add reported success but nothing was written');
    await sleep(60);
    if (marker && v.querySelector('[data-q]')) {
      const q2 = v.querySelector('[data-q]'); q2.value = marker.toLowerCase(); q2.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(10);
      const row = v.querySelector('[data-tbl] tbody tr[data-i]'); if (!row) { /* the typed value is in a field the table does not show – remove the test record directly */ for (const k of keysNow()) if (!keys0.has(k)) { const [c, ...id] = k.split('/'); delete STORE[c][id.join('/')]; } } else {
        const ed = row.querySelector('[data-act="edit"]'); if (ed) { click(ed); await sleep(40); const f2 = document.querySelector('.modal form'); if (f2) { click(document.querySelector('.modal [data-save]')); await sleep(80); const e2 = document.querySelector('.modal [data-err]:not(.d-none)'); if (e2) { out.push('Edit form could not be saved: ' + e2.textContent); closeModals(); } else ok(true, `${label}: Edit → saved`); } else out.push('Edit opened no form'); }
        await sleep(40); const row2 = v.querySelector('[data-tbl] tbody tr[data-i]'); const del = row2?.querySelector('[data-act="del"]');
        if (del) { const b2 = countAll(); click(del); await confirmYes(); await sleep(80); if (countAll() >= b2) out.push('Delete did not remove the record'); else ok(true, `${label}: Delete → removed`); }
      }
    }
    out.push(...[...consoleErrs, ...rejections].map(e => 'console: ' + e)); closeModals();
  }
  return out;
}

console.log('\n[2b] Master Settings → Defaults (Load defaults) – required before employees / modules can be created');
{ const v = await mount('master'); click([...v.querySelectorAll('#mtabs .nav-link')].find(x => x.dataset.t === 'seed')); await sleep(30); click(v.querySelector('#go')); await confirmYes(); await sleep(600);
  ok(/Done – \d+ new default record/.test(v.textContent), 'Load defaults: ' + v.querySelector('#out')?.textContent.slice(0, 60)); ok(S.ref.masters.some(m => m.type === 'employeeCategory'), 'employee categories available after Load defaults'); }

// ---------- fuzz-click: every button / row action on the page once; fails only on crashes (exceptions, console errors, “not a function”, missing fakes) ----------
const BAD = /no fake|not a function|is not defined|cannot read|undefined|TypeError|ReferenceError/i;
const sig = b => (b.dataset.act || '') + '|' + (b.dataset.tb || '') + '|' + (b.id || '') + '|' + b.textContent.trim().slice(0, 25) + '|' + (b.getAttribute('title') || '') + '|' + (b.dataset.t || b.dataset.mp || b.dataset.dm || b.dataset.k || '');
async function fuzz(label) {
  const out = [], seen = new Set(); let guard = 0;
  while (guard++ < 30) {
    const v = view(); const b = [...v.querySelectorAll('button:not([disabled]), a.btn')].filter(x => !x.closest('.modal')).find(x => { const s = sig(x); const act = x.dataset.act; return !seen.has(s) && act !== 'del' && !x.hasAttribute('data-add') && !x.hasAttribute('data-xl') && !x.hasAttribute('data-pf') && !x.hasAttribute('data-pg') && !x.hasAttribute('data-del') && !/delete|remove|clear|reset|void|reject/i.test((x.getAttribute('title') || '') + x.textContent) && !x.hasAttribute('data-ok'); });
    if (!b) break; seen.add(sig(b)); closeModals(); consoleErrs.length = 0; rejections.length = 0; document.getElementById('toasts')?.replaceChildren();
    try { click(b); } catch (e) { out.push(`click “${sig(b)}” threw ${e.message}`); continue; }
    await sleep(70);
    const errs = [...consoleErrs, ...rejections].filter(e => BAD.test(e) || true).map(e => `“${sig(b)}” → ${e}`); out.push(...errs);
    out.push(...toasts().filter(x => BAD.test(x)).map(x => `“${sig(b)}” toast: ${x}`));
    out.push(...[...document.querySelectorAll('.modal .alert-danger:not(.d-none)')].filter(a => BAD.test(a.textContent)).map(a => `“${sig(b)}” modal: ${a.textContent.trim().slice(0, 100)}`));
    // a modal that opened with a form: submit it empty once to exercise validation (must not crash)
    const sv = document.querySelector('.modal [data-save]'); if (sv) { consoleErrs.length = 0; rejections.length = 0; click(sv); await sleep(60); out.push(...[...consoleErrs, ...rejections].map(e => `“${sig(b)}” save → ${e}`)); out.push(...[...document.querySelectorAll('.modal [data-err]:not(.d-none)')].filter(a => BAD.test(a.textContent)).map(a => `“${sig(b)}” save: ${a.textContent.trim().slice(0, 100)}`)); }
    closeModals();
  }
  return out;
}

// ---------- [3] every page, every role, every sub-tab ----------
const seenLinks = new Set();
async function walk(id, label) {
  let v; try { v = await mount(id, { settle: 200 }); } catch (e) { ok(false, `${label}: render threw ${e.message}`); return; }
  const base = problems(v); ok(!base.length, `${label}: renders without errors${base.length ? ' → ' + base.join(' | ') : ''}`);
  const txt = v.textContent.replace(/\s+/g, ' ').trim(); const len = txt.length;
  return { v, len, txt };
}
const subTabs = v => [...v.querySelectorAll('.nav-link[data-t], .nav-link[data-mp], .nav-link[data-k], [data-tab], #mtabs .nav-link, .nav-pills .nav-link')];
const results = {};
async function pageSuite(roleKey, plant, { expectData = true, probes = false, fuzzing = false } = {}) {
  await as(roleKey, plant); const pages = S.MENU.filter(m => S.canView(m.id)).map(m => m.id);
  console.log(`\n[3] role=${roleKey} plant=${plant} → ${pages.length} pages`);
  for (const id of pages) {
    const label = `${roleKey}/${plant === 'ALL' ? 'all' : plant.replace('demo_', '')}/${id}`;
    const r = await walk(id, label); if (!r) continue; results[label] = r.len;
    if (fuzzing) { const fz = await fuzz(label); ok(!fz.length, `${label}: buttons${fz.length ? ' → ' + fz.slice(0, 4).join(' | ') : ''}`); if (view().textContent.length < 20) await mount(id); }
    if (probes) { const pr = await probe(label, plant); ok(!pr.length, `${label}: interactions${pr.length ? ' → ' + pr.join(' | ') : ''}`); }
    if (expectData && !(id === 'tni' && plant === 'ALL')) ok(r.len > 120, `${label}: shows content (${r.len} chars)`);
    // click every sub-tab once (and nested ones that appear after a click)
    const done = new Set(); let guard = 0;
    while (guard++ < 40) {
      const v = view(), t = subTabs(v).find(a => !done.has((a.dataset.t || a.dataset.mp || a.dataset.k || a.textContent.trim()) + '|' + a.textContent.trim()));
      if (!t) break; done.add((t.dataset.t || t.dataset.mp || t.dataset.k || t.textContent.trim()) + '|' + t.textContent.trim());
      consoleErrs.length = 0; rejections.length = 0; click(t); await sleep(220);
      if (fuzzing) { const fz = await fuzz(label + ' ▸ ' + t.textContent.trim().slice(0, 20)); ok(!fz.length, `${label} ▸ tab “${t.textContent.trim().slice(0, 30)}”: buttons${fz.length ? ' → ' + fz.slice(0, 4).join(' | ') : ''}`); if (view().textContent.length < 20) await mount(id); }
      if (probes) { const ip = await probe(label + ' ▸ ' + t.textContent.trim().slice(0, 20), plant); ok(!ip.length, `${label} ▸ tab “${t.textContent.trim().slice(0, 30)}”: interactions${ip.length ? ' → ' + ip.join(' | ') : ''}`); }
      const pr = problems(view()); ok(!pr.length, `${label} ▸ tab “${t.textContent.trim().slice(0, 30)}”${pr.length ? ' → ' + pr.join(' | ') : ''}`);
    }
  }
}
await pageSuite('superAdmin', 'ALL'); await pageSuite('superAdmin', 'demo_p1', { probes: true, fuzzing: true }); await pageSuite('superAdmin', 'demo_p2');
await pageSuite('plantAdmin', 'demo_p1', { probes: true, fuzzing: true }); await pageSuite('deptHead', 'demo_p1'); await pageSuite('trainer', 'demo_p1'); await pageSuite('employee', 'demo_p1', { expectData: false });

console.log('\n[4] Master Settings → Demo data: delete');
{
  await as('superAdmin', 'demo_p1'); let v = await openDemoTab();
  const before = demoRefs().length; ok(before > 1500, `${before} demo records present before delete`);
  click(v.querySelector('#dd-del')); await confirmYes(); await sleep(500);
  ok(/Deleted/.test(v.textContent), 'delete → success message');
  ok(demoRefs().length === 0, 'no demo records remain in any collection');
  ok(!S.ref.plants.some(p => DEMO.isDemoPlant(p.id)), 'demo plants removed from reference data');
  ok(S.state.plantFilter === 'ALL', 'plant filter that pointed at a deleted demo plant falls back to All Plants');
  const after = JSON.stringify([STORE.plants.real1, STORE.employees.real1__E1, STORE.departments.rd, STORE.users, STORE.activityLogs.l1]); ok(after === realSnap, 'real plant / employee / user / audit records untouched by deletion');
  { const left = Object.entries(STORE.plants).length + '/' + Object.keys(STORE.employees).join(','); ok(STORE.plants.real1 && !Object.keys(STORE.plants).some(DEMO.isDemoPlant) && Object.keys(STORE.employees).length === 1, 'real plant + real employee left, no demo plant remains (' + left + ')'); }
  const w2 = await (async () => { await as('plantAdmin'); return 1; })();
  click(v.querySelector('#dd-ref')); await sleep(30);
  // non-super roles never see the tab at all
  await as('plantAdmin', 'demo_p1'); ok(!S.canView('master'), 'Plant Admin cannot open Master Settings (demo tools are Super-Admin only)');
  { const { demoPanel } = X; const d = document.createElement('div'); await as('plantAdmin', 'real1'); demoPanel(d); ok(/Only the Super Admin/.test(d.textContent), 'demo panel refuses a non-Super-Admin even if called directly'); }
}
console.log(`\n${pass} checks passed, ${fail} failed`); if (fail) { console.log('\nFAILURES:\n' + failures.map(f => ' - ' + f).join('\n')); process.exitCode = 1; }
