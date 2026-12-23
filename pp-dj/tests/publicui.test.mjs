// The no-sign-in exam screens (code → details → timer → result/answers/certificate) and Top Management view (run: npm run test:publicui)
import { build } from 'esbuild'; import { JSDOM } from 'jsdom'; import assert from 'assert'; import fs from 'fs';
const here = new URL('.', import.meta.url).pathname;
fs.writeFileSync(here + 'u_entry.js', "export { examFlow, topMgmtView } from '../js/public.js'; export const calls = globalThis.__calls;");
await build({ entryPoints: [here + 'u_entry.js'], bundle: true, format: 'esm', platform: 'node', outfile: here + 'u_out.mjs', logLevel: 'error',
  plugins: [{ name: 's', setup(b) {
    b.onResolve({ filter: /modules\/dashboard\.js$/ }, () => ({ path: 'x', external: true }));
    b.onResolve({ filter: /\/data\.js$/ }, () => ({ path: 'data-stub', namespace: 'stub' })); b.onResolve({ filter: /\/certpdf\.js$/ }, () => ({ path: 'cert-stub', namespace: 'stub' })); b.onResolve({ filter: /\/ui\.js$/ }, () => ({ path: 'ui-stub', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ loader: 'js', contents: a.path === 'data-stub' ? 'export const callFn = (n, d) => globalThis.__fn(n, d);' : a.path === 'cert-stub' ? 'export const makeCertificate = c => { globalThis.__cert = c; };' : "export const esc = s => String(s ?? '').replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));" }));
  } }] });
const dom = new JSDOM('<div id="r"></div>', { url: 'https://www.example.com/pp-dj/', pretendToBeVisual: true }), w = dom.window;
Object.assign(globalThis, { window: w, document: w.document, localStorage: w.localStorage, confirm: () => true });
const log = []; let expiresAt = 0;
globalThis.__fn = async (n, d) => { log.push([n, d]);
  if (n === 'examLookup') { if (String(d.code).toUpperCase() === 'BAD') throw new Error('Employee code not found'); return { employee: { name: 'Ravi Kumar', code: 'E001', department: 'Welding', designation: 'Operator', plant: 'Plant One' }, exam: { title: 'Safety exam', passPct: 60, timeLimitMin: 10, endAt: '', questionCount: 2, attempt: 1, maxAttempts: 3, moduleName: 'Safety', instructions: '' } }; }
  if (n === 'examStart') return { sessionId: 's1', now: Date.now(), expiresAt, questions: [{ id: 'q1', text: 'Red means?', options: ['Go', 'Stop'], marks: 1, tr: { hi: { text: 'लाल का मतलब?', options: ['जाओ', 'रुको'] } } }, { id: 'q2', text: 'PPE?', options: ['Optional', 'Mandatory'], marks: 1 }] };
  if (n === 'examTranslate') { if (d.lang === 'gu') throw new Error('Translation is not available right now'); return { tr: { q1: { text: `${d.lang}: Red means?`, options: ['जाओ', 'रुको'] }, q2: { text: `${d.lang}: PPE?`, options: ['वैकल्पिक', 'अनिवार्य'] } } }; }
  if (n === 'examSubmit') return { submitted: true, showResult: true, pct: 100, score: 2, maxScore: 2, result: 'Pass', status: 'Completed', attempt: 1, review: [{ id: 'q1', picked: 1, correct: 1 }, { id: 'q2', picked: 0, correct: 1 }], certificate: { employeeName: 'Ravi Kumar', provisional: true } };
  if (n === 'topMgmt') return { generatedAt: Date.now(), plants: [{ id: 'P1', name: 'Plant One' }, { id: 'P2', name: 'Plant Two' }], trendYear: 2026, trend: Array.from({ length: 12 }, (_, i) => ({ m: i + 1, assigned: 4, completed: 2, pct: 50 })), byPlant: d.plantId === 'ALL' ? [{ id: 'P1', name: 'Plant One', employees: 5, assigned: 4, completed: 2, completionPct: 50, overdue: 1, avgScore: 70, certificates: 1 }] : [],
    kpi: { employees: 12, assigned: 8, completed: 4, pending: 3, overdue: 1, failed: 0, completionPct: 50, trained: 4, assessments: 6, avgScore: 72.5, passRate: 66.7, certificates: 3, plansPlanned: 5, plansDone: 4, plansPct: 80, reviews: 2, effectivePct: 100 } };
};
const { examFlow, topMgmtView } = await import('./u_out.mjs'); const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const root = document.getElementById('r'); let n = 0; const T = async (s, f) => { await f(); n++; console.log('  ✓', s); };
let done = false;
await T('code step → wrong code shows the server message', async () => { examFlow(root, { examId: 'X1', onFinish: () => { done = true; } }); assert.ok(root.querySelector('#xc')); root.querySelector('#xc').value = 'bad'; root.querySelector('#xg').click(); await tick(); assert.ok(/Employee code not found/.test(root.textContent)); });
await T('right code → details picked up from the register, time limit and attempt shown', async () => { root.querySelector('#xc').value = ' e001 '; root.querySelector('#xg').click(); await tick(); const t = root.textContent; ['Ravi Kumar', 'Welding', 'Operator', 'Plant One', '10 minutes', '1 of 3'].forEach(x => assert.ok(t.includes(x), x)); assert.strictEqual(log.at(-1)[1].code, 'e001'); });
await T('start → questions, timer, language switch keeps the picked answer', async () => {
  expiresAt = Date.now() + 600000; root.querySelector('#xs').click(); await tick(); assert.strictEqual(root.querySelectorAll('input[type=radio]').length, 4); assert.ok(/^\d\d:\d\d$/.test(root.querySelector('#xt').textContent));
  root.querySelector('#q1_1').checked = true; const sel = root.querySelector('#xl'); assert.ok(sel); sel.value = 'hi'; sel.dispatchEvent(new w.Event('change')); await tick();
  assert.ok(root.textContent.includes('hi: PPE?'), 'untyped question is translated'); assert.ok(root.querySelector('#q1_1').checked);
  assert.deepStrictEqual(log.at(-1), ['examTranslate', { sessionId: 's1', lang: 'hi' }]);
});
await T('translation failure keeps the exam usable in English and keeps the answer', async () => {
  const pick = async v => { const s = root.querySelector('#xl'); s.value = v; s.dispatchEvent(new w.Event('change')); await tick(); };
  await pick('gu'); assert.ok(root.textContent.includes('PPE?') && root.textContent.includes('Translation is not available')); assert.ok(root.querySelector('#q1_1').checked);
  const calls = log.length; await pick('hi'); assert.strictEqual(log.length, calls, 'a language already fetched is not fetched again');
});
await T('submit → pass result, answer review, certificate button', async () => {
  root.querySelector('#q2_0').checked = true; root.querySelector('#xsub').click(); await tick(); const sub = log.at(-1); assert.strictEqual(sub[0], 'examSubmit'); assert.deepStrictEqual(sub[1], { sessionId: 's1', answers: { q1: 1, q2: 0 } });
  const t = root.textContent; assert.ok(t.includes('100%')); assert.ok(t.includes('सही उत्तर')); assert.ok(root.querySelector('#xcert'));
  root.querySelector('#xcert').click(); assert.strictEqual(globalThis.__cert.employeeName, 'Ravi Kumar'); root.querySelector('#xdone').click(); assert.ok(done);
});
await T('timer end submits automatically', async () => {
  expiresAt = Date.now() + 700; log.length = 0; examFlow(root, { examId: 'X1', code: 'E001' }); await tick(); root.querySelector('#xs').click(); await tick(1400); assert.ok(log.some(l => l[0] === 'examSubmit')); assert.ok(root.textContent.includes('अपने-आप'), 'notice is in the remembered language');
});
fs.rmSync(here + 'u_entry.js'); fs.rmSync(here + 'u_out.mjs'); console.log(`${n} public UI tests passed`); process.exit(0);
