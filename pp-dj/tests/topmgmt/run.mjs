// Top Management (no sign-in) shows the SAME dashboard as the Super Admin: all four tabs, plant pills, FY/month filters, no personal data, no drill-down.
// Needs the snapshot written by functions/test/topmgmt.test.js.  Run: node functions/test/topmgmt.test.js && node tests/topmgmt/run.mjs
import { build } from 'esbuild'; import { JSDOM } from 'jsdom'; import fs from 'fs';
const here = new URL('.', import.meta.url).pathname, root = new URL('../../', import.meta.url).pathname;
if (!fs.existsSync(here + 'snapshot.json')) throw new Error('run functions/test/topmgmt.test.js first');
await build({ entryPoints: [here + 'entry.js'], bundle: true, format: 'esm', platform: 'node', outfile: here + 'out.mjs', logLevel: 'error', nodePaths: [root + 'node_modules'],
  plugins: [{ name: 's', setup(b) {
    b.onResolve({ filter: /\/fb\.js$/ }, () => ({ path: 'fb', namespace: 'stub' })); b.onResolve({ filter: /\/certpdf\.js$/ }, () => ({ path: 'cp', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ loader: 'js', contents: a.path === 'fb' ? 'export const db={},auth={},storage={},functions={};export const httpsCallable=()=>async()=>({data:globalThis.__SNAP});export const collection=()=>{},doc=()=>{},getDoc=async()=>({exists:()=>false}),getDocs=async()=>({docs:[]}),setDoc=async()=>{},addDoc=async()=>{},deleteDoc=async()=>{},query=()=>{},where=()=>{},onSnapshot=()=>()=>{},serverTimestamp=()=>0,writeBatch=()=>{},orderBy=()=>{},limit=()=>{},ref=()=>{},uploadBytes=async()=>{},getDownloadURL=async()=>"";' : 'export const makeCertificate=()=>{};' })); } }] });
const dom = new JSDOM('<div id="r"></div>', { url: 'https://www.example.com/pp-dj/', pretendToBeVisual: true }), w = dom.window;
Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, sessionStorage: w.sessionStorage, location: w.location, CustomEvent: w.CustomEvent, Event: w.Event, MouseEvent: w.MouseEvent, HTMLElement: w.HTMLElement, innerWidth: 1400, getComputedStyle: w.getComputedStyle.bind(w) });
try { Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true }); } catch { }
const CH = []; class Chart { constructor(el, cfg) { CH.push({ id: el?.id, cfg }); } destroy() {} static register() {} } Chart.defaults = { font: {}, plugins: {} }; globalThis.Chart = w.Chart = Chart;
globalThis.bootstrap = w.bootstrap = { Modal: class { constructor(el) { this.el = el; } show() { globalThis.__MODALS = (globalThis.__MODALS || 0) + 1; } hide() {} dispose() {} }, Toast: class { show() {} } };
globalThis.XLSX = w.XLSX = { utils: { aoa_to_sheet: () => ({}), book_new: () => ({}), book_append_sheet() {} }, writeFile() { globalThis.__XL = (globalThis.__XL || 0) + 1; } };
w.HTMLCanvasElement.prototype.getContext = () => null; w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,AA==';
const errs = []; console.error = (...a) => errs.push(a.join(' ')); process.on('unhandledRejection', e => errs.push(String(e?.message || e)));
globalThis.__SNAP = JSON.parse(fs.readFileSync(here + 'snapshot.json', 'utf8'));
const { S, Dash, topMgmtView } = await import('./out.mjs'); const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const el = document.getElementById('r'), snap = globalThis.__SNAP;

await topMgmtView(el); await sleep(400);
ok(!errs.length, 'renders without errors ' + errs.slice(0, 2).join(' | '));
ok([...el.querySelectorAll('#dt .nav-link')].map(a => a.textContent).join('|') === 'Corporate Overview|Training Status|DOJO Effectiveness Scorecard|Manpower Planning', 'same four dashboard tabs as the Super Admin');
ok(el.querySelectorAll('.kpi').length >= 10, 'overview KPI tiles drawn (' + el.querySelectorAll('.kpi').length + ')');
const kpis = Object.fromEntries([...el.querySelectorAll('.kpi')].map(k => [k.querySelector('.l').textContent, k.querySelector('.v').textContent]));
const activeAll = snap.employees.filter(e => e.status === 'Active').length; ok(Number(kpis['Total employees']) === activeAll && activeAll > 20, 'Total employees = ' + kpis['Total employees'] + ' (matches the register)');
ok(/\d+%/.test(kpis['Training completion']), 'Training completion = ' + kpis['Training completion']);
ok(CH.some(c => c.id === 'c_plant'), 'plant-wise chart present for All Plants (consolidated view)');
ok(CH.filter(c => c.cfg.data.datasets.some(d => d.data.some(v => v))).length >= 4, 'charts carry real numbers');
const pills = [...el.querySelectorAll('[data-pl]')]; ok(pills.length === snap.plants.filter(p => p.active).length + 1 && pills[0].textContent === 'All Plants', 'plant pills: All Plants + one per plant');
ok(/All plants \(consolidated\)/.test(el.querySelector('#scope').textContent), 'scope line says consolidated');

// plant pill filters the numbers
click(pills[1]); await sleep(300);
const k2 = Object.fromEntries([...el.querySelectorAll('.kpi')].map(k => [k.querySelector('.l').textContent, k.querySelector('.v').textContent]));
const pid = pills[1].dataset.pl, expEmp = snap.employees.filter(e => e.plantId === pid && e.status === 'Active').length;
ok(Number(k2['Total employees']) === expEmp && expEmp < Number(kpis['Total employees']), `plant pill filters: ${expEmp} employees in ${pills[1].textContent}`);
ok(!el.querySelector('#c_plant'), 'plant-wise chart hidden for a single plant');
click(el.querySelector('[data-pl="ALL"]')); await sleep(300);

// every tab renders charts, no errors, no names
for (const [t, label] of [['status', 'Training Status'], ['scorecard', 'DOJO Effectiveness Scorecard'], ['manpower', 'Manpower Planning']]) {
  errs.length = 0; CH.length = 0; click(el.querySelector(`#dt [data-t="${t}"]`)); await sleep(400);
  ok(!errs.length, `${label}: no errors ${errs.slice(0, 2).join(' | ')}`); ok(CH.length >= 3, `${label}: ${CH.length} charts drawn`);
  ok(!/undefined|NaN|\[object/.test(el.textContent.replace(/Snapshot.*/s, '')), `${label}: no undefined / NaN text`);
}
// manpower sub-tabs
for (const k of ['wf', 'fc', 'mon']) { errs.length = 0; click(el.querySelector(`[data-mp="${k}"]`)); await sleep(300); ok(!errs.length, `Manpower sub-tab ${k}: no errors ${errs.slice(0, 2).join(' | ')}`); }
// scorecard shows anonymised names only
click(el.querySelector('#dt [data-t="scorecard"]')); await sleep(300);
const txt = el.textContent; ok(!snap.employees.some(e => e.name && !/^Employee \d+$/.test(e.name)) , 'snapshot names are anonymised'); ok(!/\(\)/.test(txt), 'no empty "()" code placeholders');
// no drill-down: KPI click and chart click open nothing
globalThis.__MODALS = 0; click(el.querySelector('#dt [data-t="overview"]')); await sleep(300); click(el.querySelector('[data-kpi="emp"]')); await sleep(150);
ok(!globalThis.__MODALS && !document.querySelector('.modal.show'), 'KPI click opens no employee list (drill-down off)');
const c0 = CH.find(c => c.id === 'c_dept' || c.id === 'c_plant'); c0?.cfg.options.onClick?.({}, [{ index: 0, datasetIndex: 0 }]); await sleep(100); ok(!globalThis.__MODALS, 'chart click opens no row list');
// filters + exports work
const fy = el.querySelector('#fy'); fy.value = String(Number(fy.value) - 1); fy.dispatchEvent(new w.Event('change')); await sleep(300); ok(!errs.length, 'previous FY selectable');
click(el.querySelector('#xl')); await sleep(100); ok(globalThis.__XL === 1, 'Excel export works');
// leaving the public view restores a clean state
Dash.leavePublic(); ok(S.state.profile === null, 'leaving clears the borrowed Super Admin role');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
