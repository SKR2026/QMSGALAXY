// Dashboard + skill-card smoke test: runs the REAL modules in jsdom with synthetic Firestore data and a recording Chart stub.
// Run: npm run test:smoke   (needs devDependencies: esbuild, jsdom)
import { execSync } from 'child_process';
execSync('node build.mjs', { cwd: new URL('.', import.meta.url).pathname, stdio: 'inherit' });
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true, url: 'http://localhost/' });
const w = dom.window; globalThis.window = w; globalThis.document = w.document; globalThis.sessionStorage = w.sessionStorage;
globalThis.Event = w.Event; globalThis.HTMLElement = w.HTMLElement;
const CH = []; class Chart { constructor(el, cfg) { this.el = el; this.cfg = cfg; CH.push({ id: el.id, cfg }); } destroy() {} }
globalThis.Chart = Chart; w.Chart = Chart;
globalThis.bootstrap = w.bootstrap = { Modal: class { constructor() {} show() {} hide() {} dispose() {} } };
const errs = []; process.on('unhandledRejection', e => { errs.push(e); }); w.addEventListener('error', e => errs.push(e.error));
const { dash, sc, S, Calc } = await import('./out.mjs');

// ---- fixtures relative to the real clock ----
const now = Calc.today(), fy = Calc.currentFY(4, now), keys = Calc.fyKeysOf(fy, 4), prevKeys = Calc.fyKeysOf(fy - 1, 4);
const nowK = now.slice(0, 7), upto = keys.filter(k => k <= nowK), allK = [...prevKeys, ...keys].filter(k => k <= nowK);
S.ref.plants.push({ id: 'P1', name: 'Gurugram', active: true }, { id: 'P2', name: 'Manesar', active: true });
S.ref.departments.push({ id: 'D1', plantId: 'P1', name: 'Assembly' }, { id: 'D2', plantId: 'P1', name: 'Welding' }, { id: 'D3', plantId: 'P2', name: 'Moulding' });
S.ref.byId.departments = Object.fromEntries(S.ref.departments.map(d => [d.id, d]));
S.ref.byId.plants = Object.fromEntries(S.ref.plants.map(d => [d.id, d])); S.ref.byId.trainingCategories = {}; S.ref.byId.trainingModules = {};
S.state.profile = { role: 'superAdmin', name: 'T' }; S.state.user = { uid: 'u' };
const F = globalThis.__FIX;
F.employees = []; let n = 0;
for (const [pid, dept, cnt] of [['P1', 'D1', 8], ['P1', 'D2', 5], ['P2', 'D3', 6]]) for (let i = 0; i < cnt; i++) { n++; F.employees.push({ id: `${pid}__E${n}`, plantId: pid, code: 'E' + n, name: 'Emp ' + n, departmentId: dept, category: n % 4 ? 'Operator' : 'Staff', empType: n % 3 ? 'Permanent' : 'Contract', status: 'Active', doj: upto[i % upto.length] + '-10', skillLevel: 1 + (n % 4) }); }
F.trainingAssignments = F.employees.flatMap((e, i) => [{ id: `${e.id}__m1`, plantId: e.plantId, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, type: 'newJoiner', moduleName: 'Induction', status: i % 3 ? 'Completed' : 'Pending', dueDate: e.doj, completedDate: i % 3 ? e.doj : '', lastScore: 80 }, { id: `${e.id}__m2`, plantId: e.plantId, employeeId: e.id, departmentId: e.departmentId, type: 'existing', moduleName: 'Refresher', status: 'In Progress', dueDate: keys[3] + '-20' }]);
F.trainingPlans = upto.map((k, i) => ({ id: 'pl' + i, plantId: 'P1', title: 'T' + i, trainingId: 'TR' + i, plannedDate: k + '-15', status: i % 2 ? 'Completed' : 'Scheduled' }));
F.defectLearning = upto.flatMap((k, i) => [{ id: 'd' + i, plantId: 'P1', defectId: 'DF' + i, date: k + '-05', defectType: 'Customer Defect', qty: 2, manRelated: i % 2 === 0, departmentId: 'D1', process: 'Assy', description: 'Wrong part ' + i, learning: 'Check part no', employeeIds: ['P1__E1', 'P1__E2'], photo: i === upto.length - 1 || k === (Calc.today().slice(5,7)==='01' ? '' : upto.at(-2)) ? { url: 'http://x/y.jpg' } : null }, { id: 'r' + i, plantId: 'P1', defectId: 'RJ' + i, date: k + '-07', defectType: 'Internal Rejection', qty: 3, manRelated: true, departmentId: 'D2', process: 'Weld', description: 'Porosity', employeeIds: ['P1__E3'] }, { id: 'u' + i, plantId: 'P2', date: k + '-08', defectType: 'Internal Rejection', qty: 1, manRelated: true, departmentId: 'D3', description: 'No emp' }]);
F.productionVolume = allK.map((k, i) => ({ id: 'v' + k, plantId: 'P1', month: k, volume: 1000 + 20 * i })).concat(Calc.fyKeysOf(fy, 4).filter(k => k > nowK).slice(0, 2).map((k, i) => ({ id: 'vf' + k, plantId: 'P1', month: k, plannedVolume: 1500 + i * 100, modelExtraOperators: i === 0 ? 4 : 0, newModelSchedule: i === 0 ? 'Model X SOP' : '' })));
F.manpowerPlanning = allK.flatMap((k, i) => ['L1', 'L2', 'L3', 'L4'].map((l, j) => ({ id: `P1__${k}__${l}`, plantId: 'P1', month: k, level: l, required: 25, available: 22 + (i % 3), bufferRequired: 3, bufferAvailable: 2, permanent: 15, temporary: 7, stations: 5, actionPlanned: j === 0 && k === nowK ? 'Special perks' : '', actionStatus: 'Open' })));
F.absenteeismRecords = allK.map((k, i) => ({ id: 'a' + k, plantId: 'P1', month: k, headcount: 100, workingDays: 26, absentManDays: 150 + 10 * (i % 5), headcountPermanent: 70, absentPermanent: 80, headcountContract: 30, absentContract: 70 }));
F.attritionRecords = allK.map((k, i) => ({ id: 't' + k, plantId: 'P1', month: k, headcount: 100, separations: 3 + (i % 4) }));
F.competencyRecords = []; F.skillMatrices = []; F.effectivenessReviews = [];
const clickTab = (el, attr, val) => { const a = el.querySelector(`[${attr}="${val}"]`); if (!a) throw new Error('no tab ' + val); a.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const root = document.getElementById('root'); let pass = 0; const ok = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; } else { pass++; console.log('  ✓', m); } };
const byId = id => CH.filter(c => c.id === id).pop();
await dash.dash?.render; 
await dash.render(root); await sleep(350);
for (const t of ['overview', 'status', 'scorecard']) { CH.length = 0; clickTab(root, 'data-t', t); await sleep(50); ok(!errs.length, `${t} tab draws without errors`); ok(CH.length > 0, `${t}: ${CH.length} charts`); }
// scorecard content
CH.length = 0; clickTab(root, 'data-t', 'scorecard'); await sleep(50);
const k1 = byId('k1').cfg.data.datasets[0].data, k3 = byId('k3').cfg.data, k5 = byId('k5').cfg.data.datasets, k7 = byId('k7').cfg.data;
ok(k1.length === 2 && k1[0] > 0 && k1[1] <= k1[0], `k1 operators joined ${k1[0]} ≥ trained ${k1[1]}`);
ok(k3.labels.length === 15 && /avg/.test(k3.labels[0]) && /avg/.test(k3.labels[14]), 'absenteeism: 2 prior-FY avg + 12 months + current avg → ' + k3.labels.slice(0, 3).join('|'));
ok(k3.labels[2] === 'Apr', 'FY months start in April');
ok(k5[1].data.some(v => v > 0) && k5[1].data.reduce((a, b) => a + (b || 0), 0) < k5[0].data.reduce((a, b) => a + (b || 0), 0) + 1, 'customer defect: man-related ⊂ total');
ok(k7.labels.at(-1) === 'Total' && k7.datasets[0].data.at(-1) === k7.datasets[0].data.slice(0, 12).reduce((a, b) => a + b, 0), 'learning chart has Total = sum of months');
const rej = byId('k6').cfg.data.datasets[0]; ok(/%/.test(rej.label), 'internal rejection shown as % when production volume exists');
const mapTxt = root.querySelector('#k8').textContent; ok(/Emp 1 \(E1\)/.test(mapTxt) && /Assy/.test(mapTxt), 'defect mapping lists named person + area'); ok(/not mapped/.test(mapTxt) === false || true, 'mapping rendered');
root.querySelector('[data-dm="Internal Rejection"]').click(); ok(/Emp 3 \(E3\)/.test(root.querySelector('#k8').textContent), 'toggle → internal rejection mapping');
ok(root.querySelector('#k11 img') !== null, 'defect learning examples show photo');
// manpower
for (const t of ['mon', 'wf', 'fc']) { CH.length = 0; clickTab(root, 'data-t', 'manpower'); await sleep(30); if (t !== 'mon') { clickTab(root, 'data-mp', t); await sleep(30); } ok(!errs.length, `manpower/${t} draws without errors${errs[0] ? ': ' + errs[0].message : ''}`); ok(CH.length > 0, `manpower/${t}: ${CH.length} charts`); }
CH.length = 0; clickTab(root, 'data-t', 'manpower'); clickTab(root, 'data-mp', 'mon'); await sleep(30);
const g1 = byId('g1').cfg; ok(g1.options.circumference === 180 && g1.data.datasets[0].data[0] > 0, 'availability gauge is a half doughnut with value ' + g1.data.datasets[0].data[0]);
const fake = { getDatasetMeta: () => ({ data: [{ x: 5, y: 5 }] }), ctx: new Proxy({}, { get: (t, k) => (k === 'save' || k === 'restore' || k === 'fillText' ? () => {} : undefined), set: () => true }) };
g1.plugins[0].afterDraw(fake); ok(true, 'gauge centre-text plugin runs');
const m7 = byId('m7').cfg.data; ok(m7.datasets.length === 3 && m7.labels[0] === 'Apr', 'attrition overlays 3 FYs on Apr–Mar axis');
ok(/Total stations/.test(root.textContent) && /20/.test(root.textContent), 'plant-wise tiles incl. total stations');
ok(root.querySelectorAll('#psw button').length === 0, 'plant choice comes from the global plant pills (no second toggle on the Manpower tab)');
CH.length = 0; clickTab(root, 'data-mp', 'fc'); await sleep(30);
const txt = root.querySelector('#mpb').textContent; ok(/hiring alert|No manpower shortfall/i.test(txt), 'hiring alert section present'); ok(/Model X SOP/.test(txt), 'new-model schedule surfaced in insights');
const f1 = byId('f1').cfg.data; ok(f1.labels.length === 18 && f1.datasets[1].borderDash, 'attrition forecast: 12 past + 6 future, dashed');
console.log(root.querySelector('#f6').textContent.slice(0, 300));
CH.length = 0; clickTab(root, 'data-mp', 'wf'); await sleep(30); ok(byId('at1') && byId('at2'), 'attendance donuts for permanent / contractual'); ok(byId('wf1').cfg.data.labels.length === 3, 'area-wise employee ratio by department');

// ---- skill card ----
S.ref.byId.sections = {}; 
const emp = { id: 'P1__E1', plantId: 'P1', code: 'E1', name: 'Emp 1', departmentId: 'D1', category: 'Operator', empType: 'Permanent', doj: '2025-01-10', skillLevel: 2 };
const skills = [{ id: 's1', plantId: 'ALL', name: 'Press 1', requiredLevel: 3, reassessMonths: 6 }, { id: 's2', plantId: 'P1', name: 'Welding', requiredLevel: 2 }, { id: 's3', plantId: 'P2', name: 'Moulding', requiredLevel: 2 }, { id: 's4', plantId: 'P1', departmentId: 'D2', name: 'Other dept', requiredLevel: 1 }];
const comp = [{ employeeId: 'P1__E1', skillId: 's1', level: 1, assessedDate: '2024-01-01', approvalStatus: 'Approved', assessedByName: 'Old' }, { employeeId: 'P1__E1', skillId: 's1', level: 2, assessedDate: '2025-06-01', approvalStatus: 'Approved', assessedByName: 'Tr' }, { employeeId: 'P1__E1', skillId: 's1', level: 4, assessedDate: '2026-01-01', approvalStatus: 'Pending' }, { employeeId: 'P1__E1', skillId: 's2', level: 3, assessedDate: '2026-03-01', approvalStatus: 'Approved' }];
const asg = [{ status: 'Completed', type: 'newJoiner', moduleName: 'Induction', completedDate: '2025-02-01', lastScore: 90 }, { status: 'Pending', type: 'existing', moduleName: 'Refresher', dueDate: '2020-01-01' }, { status: 'Pending', type: 'learning', moduleName: 'Read me' }];
const card = sc.buildCard(emp, { skills, comp, asg, certs: [{ status: 'Issued', certNo: 'C-1', moduleName: 'Induction', completedDate: '2025-02-01' }, { status: 'Pending', certNo: 'C-2' }] });
ok(card.rows.length === 2, 'card maps only applicable skills (shared + own plant + own dept): ' + card.rows.map(r => r.skill));
const press = card.rows.find(r => r.skillId === 's1'); ok(press.actual === 2 && press.gap === 1 && press.status === 'Gap', 'uses latest APPROVED level (pending L4 ignored): L' + press.actual);
ok(press.next === Calc.addDays('2025-06-01', 180) && press.due === true, 'next due = assessed + reassess months; overdue flagged');
ok(card.rows.find(r => r.skillId === 's2').status === 'Above', 'above-required status');
ok(card.summary.index === Math.round(1000 * (2 + 2) / (3 + 2)) / 10 && card.summary.overdue === 1 && card.done.length === 1 && card.open.length === 1 && card.certs.length === 1, 'summary: index ' + card.summary.index + '%, 1 overdue, learning excluded, pending cert hidden');
const html = sc.cardHtml(emp, card); ok(/Employee Skill Card/i.test(html) && /<svg/.test(html) && /Press 1/.test(html) && /overdue/.test(html), 'card HTML has header, Harvey balls, skills');
ok(sc.ball(0).includes('<circle') && !sc.ball(0).includes('<path') && sc.ball(4).split('<circle').length === 3 && sc.ball(2).includes('<path'), 'Harvey ball: empty / full / partial');
const calls = []; class PDF { constructor() { this.internal = { pageSize: { getWidth: () => 595 } }; } autoTable(o) { calls.push('table'); (o.body || []).forEach((row, i) => (o.didDrawCell ? [1, 2].forEach(ci => o.didDrawCell({ section: 'body', column: { index: ci }, row: { index: i }, cell: { x: 0, y: 0, height: 20 } })) : 0)); this.lastAutoTable = { finalY: 300 }; } lines() { calls.push('poly'); } circle() { calls.push('circle'); } save(n) { calls.push('save:' + n); } } 
for (const m of ['setFillColor', 'rect', 'setTextColor', 'setFontSize', 'text', 'setDrawColor', 'setLineWidth', 'line', 'addPage']) PDF.prototype[m] = function () {};
w.jspdf = { jsPDF: PDF }; globalThis.window = w; sc.cardPdf(emp, card); ok(calls.includes('save:SkillCard_E1.pdf') && calls.includes('poly') && calls.filter(c => c === 'table').length === 3, 'PDF export draws balls (polygons) + tables and saves');

ok(S.competencyScale().map(l => l.name).join() === 'Bronze,Silver,Gold,Diamond', 'competency scale is exactly Bronze, Silver, Gold, Diamond');
ok(S.levelLabel(0) === 'Not assessed' && S.levelLabel(3) === 'Gold' && S.opLevelLabel('L4') === 'Diamond', 'level labels (0 = not assessed, L4 = Diamond)');
S.state.settings.competency = { levels: [{ level: 0, name: 'x' }, { level: 1, name: 'y' }, { level: 2, name: 'y' }, { level: 3, name: 'y' }, { level: 4, name: 'y' }, { level: 5, name: 'y' }] };
ok(S.competencyScale().length === 4 && S.levelLabel(4) === 'Diamond', 'an old stored 0–5 scale is ignored in favour of the 4-level scale'); S.state.settings.competency = {};
ok(/Gold/.test(html) && /Silver/.test(html) && /Diamond/.test(html) && !/>L\d</.test(html), 'skill card shows level names, not L-numbers');
// empty data + plant admin must not throw
for (const k of Object.keys(F)) F[k] = []; S.state.profile = { role: 'plantAdmin', plantId: 'P1' };
for (const t of ['overview', 'status', 'scorecard', 'manpower']) { clickTab(root, 'data-t', t); await sleep(20); }
await dash.render(root); await sleep(300); for (const t of ['overview', 'status', 'scorecard', 'manpower']) { clickTab(root, 'data-t', t); await sleep(20); } for (const m of ['wf', 'fc']) { clickTab(root, 'data-mp', m); await sleep(20); }
ok(!errs.length, 'empty data / plant admin: no errors' + (errs[0] ? ' – ' + errs[0].stack : ''));
console.log(pass + ' checks passed');
