// Year/Month pills + exam QR link (run: npm run test:period)
import { build } from 'esbuild'; import { JSDOM } from 'jsdom'; import assert from 'assert'; import fs from 'fs';
const here = new URL('.', import.meta.url).pathname;
fs.writeFileSync(here + 'p_entry.js', "export * from '../js/state.js'; export * from '../js/examqr.js'; export { renderFilterBar, PERIOD_PAGES } from '../js/filterbar.js';");
await build({ entryPoints: [here + 'p_entry.js'], bundle: true, format: 'esm', platform: 'node', outfile: here + 'p_out.mjs', logLevel: 'error',
  plugins: [{ name: 's', setup(b) { b.onResolve({ filter: /\/fb\.js$/ }, () => ({ path: here + 'nav/stub_fb.js' })); b.onResolve({ filter: /\/data\.js$/ }, () => ({ path: here + 'nav/stub_data.js' })); } }] });
const dom = new JSDOM('<div id="fb"></div>', { url: 'https://www.example.com/pp-dj/?exam=A1b2', pretendToBeVisual: true }), w = dom.window;
Object.assign(globalThis, { window: w, document: w.document, location: w.location, history: w.history, sessionStorage: w.sessionStorage, localStorage: w.localStorage });
const M = await import('./p_out.mjs'); let n = 0; const T = (s, f) => { f(); n++; console.log('  ✓', s); };
T('period filter: year/month combinations', () => {
  M.state.year = 'ALL'; M.state.month = 'ALL'; assert.ok(M.inSelPeriod('')); assert.ok(M.inSelPeriod('2026-03-04'));
  M.state.year = 2026; assert.ok(M.inSelPeriod('2026-12-31')); assert.ok(!M.inSelPeriod('2025-12-31')); assert.ok(!M.inSelPeriod(''));
  M.state.month = 3; assert.ok(M.inSelPeriod('2026-03-04')); assert.ok(!M.inSelPeriod('2026-04-04'));
  M.state.year = 'ALL'; assert.ok(M.inSelPeriod('2024-03-09')); assert.ok(!M.inSelPeriod('2024-04-09')); assert.strictEqual(M.periodYear(), new Date().getFullYear());
});
T('scanned link is remembered and removed from the address bar', () => {
  M.captureExamLink(); assert.strictEqual(M.pendingExam(), 'A1b2'); assert.strictEqual(location.href, 'https://www.example.com/pp-dj/');
  M.clearPendingExam(); assert.strictEqual(M.pendingExam(), '');
});
T('exam URL + QR svg', () => { assert.strictEqual(M.examUrl('x y'), 'https://www.example.com/pp-dj/?exam=x%20y'); assert.ok(M.qrSvg(M.examUrl('abc')).startsWith('<svg')); });
T('filter bar: plant pills for super admin, locked pill otherwise, period pills only on dated pages', () => {
  M.state.profile = { role: 'superAdmin' }; M.ref.plants = [{ id: 'p1', name: 'Plant 1' }, { id: 'p2', name: 'Plant 2' }]; M.state.year = 2026; M.state.month = 'ALL';
  const el = document.getElementById('fb'); let hit = null; M.renderFilterBar(el, 'planning', g => hit = g);
  assert.strictEqual(el.querySelectorAll('[data-g=plant]').length, 3); assert.strictEqual(el.querySelectorAll('[data-g=month]').length, 13); assert.strictEqual(el.querySelectorAll('.fsep').length, 2);
  el.querySelector('[data-g=month][data-v="4"]').click(); assert.strictEqual(M.state.month, 4); assert.strictEqual(hit, 'month');
  el.querySelector('[data-g=plant][data-v=p2]').click(); assert.strictEqual(M.state.plantFilter, 'p2');
  M.renderFilterBar(el, 'dashboard', () => { }); assert.strictEqual(el.querySelectorAll('[data-g=year]').length, 0);
  M.state.profile = { role: 'plantAdmin', plantId: 'p1' }; M.renderFilterBar(el, 'planning', () => { });
  assert.strictEqual(el.querySelectorAll('[data-g=plant]').length, 1); assert.ok(el.querySelector('[data-g=plant]').disabled);
});
fs.rmSync(here + 'p_entry.js'); fs.rmSync(here + 'p_out.mjs'); console.log(`${n} period/QR tests passed`);
