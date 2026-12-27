// DOJO 2.0 Management Dashboards – all figures computed live from Firestore (onSnapshot), no dummy data
import { state, ref, isSuper, activePlant, nm, plantName, role, competencyScale, opLevelLabel, indexRef } from '../state.js';
import { subscribe, general } from '../data.js';
import { where } from '../fb.js';
import { $, esc, drill as uiDrill, badge, fmtDate } from '../ui.js';
import { MONTHS, mkey, today, pct, sum, fyKeysOf, fyOfKey, currentFY, fyLabel, inFY as inFYc, linearForecast, hiringPlan, isOpen, isOverdue, isPending, completionPct, groupBy, skillCells, defectImplemented } from '../calc.js';
import { workbook } from '../exporter.js';

const C = { navy: '#0b3c6f', blue: '#2f80ed', light: '#8ec5ff', grey: '#9aa5b1', green: '#27ae60', orange: '#f2994a', red: '#eb5757', pale: '#dbe7f5' };
const PAL = [C.navy, C.blue, C.light, C.grey, C.green, C.orange, C.red, '#56ccf2', '#6b7a90', '#b8c4d4'];
const charts = {}; let exportSheets = [], D = null, tab = 'overview', timer = null, root = null, PUB = null;
export const destroy = () => { Object.values(charts).forEach(c => c.destroy()); for (const k in charts) delete charts[k]; clearTimeout(timer); };
// Top Management (no sign-in) sees the very same dashboard; row-level drill-down lists are switched off there (no personal data)
const drill = (...a) => { if (!PUB) uiDrill(...a); };

// financial-year basis (April–March by default; Master → System rules). `fy` = calendar year in which the FY starts.
let fy = 0, fmon = 'ALL';
const fyS = () => Math.min(12, Math.max(1, Number(general().fyStartMonth) || 4));
const inFY = (s, y, m = 'ALL') => inFYc(s, y, m, fyS());
const fyKeys = y => fyKeysOf(y, fyS()), fyName = y => fyLabel(y, fyS());
const fyMonthLabels = () => fyKeys(fy).map(k => MONTHS[Number(k.slice(5)) - 1]);
function mk(id, type, labels, datasets, { onClick, opts = {}, title } = {}) {
  const el = document.getElementById(id); if (!el) return;
  charts[id]?.destroy();
  const circ = type === 'doughnut' || type === 'pie';
  charts[id] = new Chart(el, {
    type, data: { labels, datasets: datasets.map((d, i) => ({ backgroundColor: circ ? PAL : PAL[i % PAL.length], borderColor: type === 'line' ? PAL[i % PAL.length] : undefined, tension: .3, ...d })) },
    options: { maintainAspectRatio: false, plugins: { legend: { display: datasets.length > 1 || circ, position: 'bottom', labels: { boxWidth: 10 } } }, onClick: (e, els) => { if (onClick && els.length) onClick(els[0].index, els[0].datasetIndex); }, onHover: (e, els) => { e.native.target.style.cursor = onClick && els.length ? 'pointer' : 'default'; }, ...opts }
  });
  exportSheets.push({ title: title || id, labels, datasets: datasets.map(d => ({ label: d.label || 'Value', data: d.data })) });
}
const panel = (id, title, w = 'col-md-6 col-xl-4', h = 260) => `<div class="${w}"><div class="panel"><h6>${esc(title)}</h6><div class="chart-box" style="height:${h}px"><canvas id="${id}"></canvas></div></div></div>`;
const kpi = (k, v, l, cls = '', w = 'col-6 col-md-4 col-xl-3') => `<div class="${w}"><div class="kpi ${cls}" data-kpi="${k}"><div class="v">${v}</div><div class="l">${esc(l)}</div></div></div>`;

export async function render(el) {
  root = el; D = { employees: [], asg: [], plans: [], skillsP: [], skillsA: [], comp: [], rev: [], def: [], mp: [], abs: [], attr: [], vol: [] };
  fy = currentFY(fyS()); fmon = 'ALL'; const years = []; for (let y = fy + 1; y >= fy - 5; y--) years.push(y);
  root.innerHTML = `<div class="d-flex flex-wrap gap-2 align-items-center mb-3 no-print">
    <ul class="nav nav-pills" id="dt">${[['overview', 'Corporate Overview'], ['status', 'Training Status'], ['scorecard', 'DOJO Effectiveness Scorecard'], ['manpower', 'Manpower Planning']].map(([k, l]) => `<li class="nav-item"><a href="#" class="nav-link ${k === tab ? 'active' : ''}" data-t="${k}">${l}</a></li>`).join('')}</ul>
    <div class="ms-auto d-flex gap-2"><select id="fy" class="form-select form-select-sm w-auto">${years.map(y => `<option value="${y}" ${y === fy ? 'selected' : ''}>FY ${fyName(y)}</option>`).join('')}</select>
    <select id="fm" class="form-select form-select-sm w-auto"><option value="ALL">All months</option>${fyKeys(fy).map(k => `<option value="${Number(k.slice(5))}">${MONTHS[Number(k.slice(5)) - 1]}</option>`).join('')}</select>
    <button class="btn btn-sm btn-outline-success" id="xl"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" id="pf"><i class="bi bi-file-earmark-pdf"></i> PDF</button></div></div>
    <div class="small text-muted mb-2" id="scope"></div><div id="dbody"></div>`;
  $('#dt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); tab = a.dataset.t; root.querySelectorAll('#dt .nav-link').forEach(x => x.classList.toggle('active', x === a)); draw(); } };
  $('#fy', root).onchange = e => { fy = Number(e.target.value); draw(); }; $('#fm', root).onchange = e => { fmon = e.target.value; draw(); };
  $('#xl', root).onclick = excel; $('#pf', root).onclick = pdf;
  $('#dbody', root).onclick = e => { const k = e.target.closest('[data-kpi]'); if (k) drillKpi(k.dataset.kpi); };
  if (PUB) { loadPub(); return draw(); }
  const upd = key => rows => { D[key] = rows; clearTimeout(timer); timer = setTimeout(draw, 200); };
  const sub = { employees: 'employees', asg: 'trainingAssignments', plans: 'trainingPlans', comp: 'competencyRecords', rev: 'effectivenessReviews', def: 'defectLearning', mp: 'manpowerPlanning', abs: 'absenteeismRecords', attr: 'attritionRecords', vol: 'productionVolume' };
  for (const [k, c] of Object.entries(sub)) subscribe(c, [], upd(k));
  subscribe('skillMatrices', [], upd('skillsP'));
  if (!(isSuper() && !activePlant())) subscribe('skillMatrices', [where('plantId', '==', 'ALL')], upd('skillsA'), { scoped: false });
  draw();
}

// ---------- Top Management (public) mode: same screens, data comes from one sanitised snapshot ----------
const PUB_MAP = { employees: 'employees', asg: 'asg', plans: 'plans', comp: 'comp', rev: 'rev', def: 'def', mp: 'mp', abs: 'abs', attr: 'attr', vol: 'vol' };
function loadPub() {
  const p = activePlant(), pick = rows => (p ? rows.filter(x => x.plantId === p) : rows);
  for (const [k, c] of Object.entries(PUB_MAP)) D[k] = pick(PUB[c] || []);
  D.skillsP = pick(PUB.skills || []); D.skillsA = p ? (PUB.skills || []).filter(x => x.plantId === 'ALL') : [];
}
/** Draws the Super Admin dashboard inside `el` for the sign-in-free Top Management view. snap = result of the topMgmtDashboard function. */
export async function renderPublic(el, snap) {
  PUB = snap; ref.plants = snap.plants; for (const k of ['departments', 'sections', 'designations', 'trainingCategories', 'trainingModules', 'masters']) ref[k] = snap[k] || []; indexRef();
  state.settings = { general: snap.settings?.general || {}, competency: snap.settings?.competency || {}, notifications: {} };
  state.profile = { role: 'superAdmin', name: 'Top Management' }; state.plantFilter = 'ALL';
  const pills = () => `<div class="filter-bar tm-bar mb-3 no-print"><div class="fgroup"><span class="flabel"><i class="bi bi-building"></i></span>${[['ALL', 'All Plants'], ...snap.plants.filter(p => p.active).map(p => [p.id, p.name])].map(([id, l]) => `<button type="button" class="fpill ${state.plantFilter === id ? 'on' : ''}" data-pl="${esc(id)}">${esc(l)}</button>`).join('')}</div></div>`;
  el.innerHTML = `<div id="tmplants">${pills()}</div><div id="tmdash"></div>`;
  $('#tmplants', el).onclick = e => { const b = e.target.closest('[data-pl]'); if (!b) return; state.plantFilter = b.dataset.pl; $('#tmplants', el).innerHTML = pills(); loadPub(); draw(); };
  await render($('#tmdash', el));
}
/** Leaving the public view: forget the borrowed Super Admin look so nothing leaks into a later sign-in */
export function leavePublic() { destroy(); PUB = null; root = null; state.profile = null; state.plantFilter = 'ALL'; }

// ---------- shared calculations ----------
const g = () => general();
function ctx() {
  const y = fy, m = fmon, t = today(), empById = new Map(D.employees.map(e => [e.id, e]));
  const A = D.asg.filter(a => a.type !== 'learning'), Ap = A.filter(a => inFY(a.dueDate, y, m));
  const act = D.employees.filter(e => e.status === 'Active'), opRe = new RegExp(g().operatorKeyword || 'operator', 'i'), ops = act.filter(e => opRe.test(e.category || '') || ref.masters.some(x => x.type === 'employeeCategory' && x.name === e.category && x.group === 'Associate'));
  const skills = [...new Map([...D.skillsP, ...D.skillsA].map(s => [s.id, s])).values()];
  const dOf = a => a.departmentId || empById.get(a.employeeId)?.departmentId || '';
  return { y, m, t, empById, A, Ap, act, ops, opRe, skills, dOf, ks: fyKeys(y), ml: fyMonthLabels(), plans: D.plans.filter(p => p.status !== 'Cancelled' && p.status !== 'Proposed') };
}
const njOf = (A) => groupBy(A.filter(a => a.type === 'newJoiner'), a => a.employeeId);
const byMonthSum = (rows, field, f, ks) => ks.map(k => sum(rows.filter(r => r.month === k), f || field));
const monthRate = (rows, ks, num, den) => ks.map(k => { const r = rows.filter(x => x.month === k); return r.length ? pct(sum(r, num), sum(r, den)) : null; });

const aCols = [{ label: 'Code', render: r => esc(r.employeeCode) }, { label: 'Employee', render: r => esc(r.employeeName) }, { label: 'Department', render: r => esc(nm('departments', r.departmentId)) }, { label: 'Training', render: r => esc(r.moduleName) }, { label: 'Due', render: r => fmtDate(r.dueDate) }, { label: 'Status', render: r => badge(isOverdue(r) ? 'Overdue' : r.status) }];
const eCols = [{ label: 'Code', render: r => esc(r.code) }, { label: 'Name', render: r => esc(r.name) }, { label: 'Department', render: r => esc(nm('departments', r.departmentId)) }, { label: 'Category', render: r => esc(r.category) }, { label: 'DOJ', render: r => fmtDate(r.doj) }, { label: 'Status', render: r => badge(r.status) }];

function drillKpi(k) {
  const c = ctx(), joiners = c.act.filter(e => inFY(e.doj, c.y, c.m));
  const map = {
    emp: ['Active employees', eCols, c.act], ops: ['Operators', eCols, c.ops], nj: ['New joiners in period', eCols, joiners],
    trained: ['Employees trained in period', aCols, c.A.filter(a => a.status === 'Completed' && inFY(a.completedDate, c.y, c.m))],
    pend: ['Pending training', aCols, c.Ap.filter(a => isPending(a))], over: ['Overdue training', aCols, c.Ap.filter(a => isOverdue(a))],
    comp: ['Training completion (period)', aCols, c.Ap]
  };
  if (map[k]) drill(...map[k]);
}

function draw() {
  if (!root || !$('#dbody', root)) return;
  Object.values(charts).forEach(ch => ch.destroy()); for (const k in charts) delete charts[k]; exportSheets = [];
  const c = ctx(); $('#scope', root).textContent = `Showing: ${isSuper() ? (activePlant() ? plantName(activePlant()) : 'All plants (consolidated)') : plantName(activePlant())} · FY ${fyName(c.y)}${c.m === 'ALL' ? '' : ' · ' + MONTHS[c.m - 1]} · live data`;
  const body = $('#dbody', root);
  if (!D.employees.length && !D.plans.length && !D.asg.length) body.innerHTML = '<div class="alert alert-info">No data yet for this selection. Add employees and training plans to see live dashboards.</div>';
  ({ overview, status, scorecard, manpower })[tab](body, c);
}

// ---------- A. corporate overview ----------
function overview(body, c) {
  const joiners = c.act.filter(e => inFY(e.doj, c.y, c.m)), trainedSet = new Set(c.A.filter(a => a.status === 'Completed' && inFY(a.completedDate, c.y, c.m)).map(a => a.employeeId));
  const pend = c.Ap.filter(a => isPending(a)).length, over = c.Ap.filter(a => isOverdue(a)).length, plansP = c.plans.filter(p => inFY(p.plannedDate, c.y, c.m)), plansDone = plansP.filter(p => p.status === 'Completed').length;
  const cells = skillCells(c.act, c.skills, D.comp), gapCells = cells.filter(x => x.gap > 0), meet = cells.length ? pct(cells.length - gapCells.length, cells.length) : 0;
  const revs = D.rev.filter(r => inFY(r.reviewDate, c.y, c.m)), eff = revs.length ? pct(revs.filter(r => r.verdict === 'Effective').length, revs.length) : 0, cp = completionPct(c.Ap);
  body.innerHTML = `<div class="row g-3 mb-3">${kpi('emp', c.act.length, 'Total employees')}${kpi('ops', c.ops.length, 'Total operators')}${kpi('nj', joiners.length, 'New joiners (period)', 'warn')}${kpi('trained', trainedSet.size, 'Employees trained', 'good')}
    ${kpi('comp', cp + '%', 'Training completion', cp >= 80 ? 'good' : cp >= 50 ? 'warn' : 'bad')}${kpi('pend', pend, 'Pending training', 'warn')}${kpi('over', over, 'Overdue training', over ? 'bad' : 'good')}
    ${kpi('plan', `${plansDone} / ${plansP.length}`, 'Training plan vs actual', 'grey')}${kpi('gap', gapCells.length, `Skill gaps (${sum(gapCells, 'gap')} pts)`, gapCells.length ? 'bad' : 'good')}${kpi('meet', meet + '%', 'Competency at required level', 'grey')}${kpi('eff', eff + '%', `Training effectiveness (${revs.length} reviews)`, 'good')}${kpi('plants', isSuper() && !activePlant() ? ref.plants.filter(p => p.active !== false).length : 1, isSuper() && !activePlant() ? 'Active plants' : 'Plant', 'grey')}</div>
    <div class="row g-3">${isSuper() && !activePlant() ? panel('c_plant', 'Plant-wise training performance (completion %)', 'col-xl-6') : ''}${panel('c_pva', 'Training plan vs actual (monthly)', 'col-xl-6')}${panel('c_dept', 'Department-wise completion %', 'col-xl-6')}${panel('c_comp', 'Competency status (all employee-skill cells)', 'col-md-6 col-xl-3')}${panel('c_eff', 'Effectiveness verdicts', 'col-md-6 col-xl-3')}</div>`;
  if ($('#c_plant')) {
    const pl = ref.plants.filter(p => p.active !== false), val = pl.map(p => completionPct(c.Ap.filter(a => a.plantId === p.id))), trn = pl.map(p => new Set(c.A.filter(a => a.plantId === p.id && a.status === 'Completed' && inFY(a.completedDate, c.y, c.m)).map(a => a.employeeId)).size);
    mk('c_plant', 'bar', pl.map(p => p.name), [{ label: 'Completion %', data: val, backgroundColor: C.navy }, { label: 'Employees trained', data: trn, backgroundColor: C.light }], { title: 'Plant performance', onClick: i => drill(`${pl[i].name} – training in period`, aCols, c.Ap.filter(a => a.plantId === pl[i].id)) });
  }
  planVsActual('c_pva', c);
  deptCompletion('c_dept', c);
  const lv = competencyScale(), cnt = lv.map(l => cells.filter(x => x.actual === Number(l.level)).length);
  const na = cells.filter(x => !x.actual).length; mk('c_comp', 'doughnut', [...lv.map(l => l.name), 'Not assessed'], [{ data: [...cnt, na], backgroundColor: [...lv.map(l => l.color), C.pale] }], { title: 'Competency status' });
  const vs = ['Effective', 'Partially Effective', 'Not Effective'];
  mk('c_eff', 'doughnut', vs, [{ data: vs.map(v => revs.filter(r => r.verdict === v).length), backgroundColor: [C.green, C.orange, C.red] }], { title: 'Effectiveness' });
}
function planVsActual(id, c) {
  const pl = c.plans.filter(p => inFY(p.plannedDate, c.y));
  mk(id, 'bar', c.ml, [{ label: 'Planned', data: c.ks.map(k => pl.filter(p => p.plannedDate.startsWith(k)).length), backgroundColor: C.light }, { label: 'Actual (completed)', data: c.ks.map(k => pl.filter(p => p.plannedDate.startsWith(k) && p.status === 'Completed').length), backgroundColor: C.navy }], { title: 'Plan vs actual', onClick: i => drill(`Trainings planned in ${c.ml[i]} ${c.ks[i].slice(0, 4)}`, [{ label: 'ID', render: r => esc(r.trainingId) }, { label: 'Title', render: r => esc(r.title) }, { label: 'Planned', render: r => fmtDate(r.plannedDate) }, { label: 'Actual', render: r => fmtDate(r.actualDate) }, { label: 'Status', render: r => badge(r.status) }], pl.filter(p => p.plannedDate.startsWith(c.ks[i]))) });
}
function deptCompletion(id, c) {
  const by = groupBy(c.Ap, c.dOf), ids = [...by.keys()].filter(Boolean);
  mk(id, 'bar', ids.map(i => nm('departments', i)), [{ label: 'Completion %', data: ids.map(i => completionPct(by.get(i))), backgroundColor: C.blue }], { title: 'Department completion', opts: { indexAxis: 'y', scales: { x: { max: 100 } } }, onClick: i => drill(`${nm('departments', ids[i])} – training`, aCols, by.get(ids[i])) });
}

// ---------- B. training status ----------
function status(body, c) {
  body.innerHTML = `<div class="row g-3">${panel('s1', '1 · Employees joined vs trained')}${panel('s2', '2 · Monthly training plan vs actual')}${panel('s3', '3 · Department-wise completion %')}${panel('s4', '4 · New-joiner training status')}${panel('s5', '5 · Existing-employee training status')}${panel('s6', '6 · Category-wise distribution')}${panel('s7', '7 · Pending & overdue by department')}${panel('s8', '8 · Learning identified vs implemented')}</div>`;
  const nj = njOf(c.A), joined = D.employees.filter(e => inFY(e.doj, c.y));
  const trainedJ = k => joined.filter(e => e.doj.startsWith(k) && (nj.get(e.id) || []).length && nj.get(e.id).every(a => a.status === 'Completed')).length;
  mk('s1', 'bar', c.ml, [{ label: 'Joined', data: c.ks.map(k => joined.filter(e => e.doj.startsWith(k)).length), backgroundColor: C.light }, { label: 'Trained (new-joiner training complete)', data: c.ks.map(trainedJ), backgroundColor: C.navy }], { title: 'Joined vs trained' });
  planVsActual('s2', c); deptCompletion('s3', c);
  // mutually exclusive classification so the doughnut slices add up to the assignment count
  const cls = a => a.status === 'Completed' ? 0 : a.status === 'Failed' ? 4 : a.status === 'Cancelled' ? -1 : isOverdue(a) ? 3 : ['In Progress', 'Assessment Pending'].includes(a.status) ? 1 : 2;
  const stat = list => [0, 1, 2, 3, 4].map(i => list.filter(a => cls(a) === i).length);
  const L = ['Completed', 'In progress / assessment', 'Pending', 'Overdue', 'Failed'], COL = [C.green, C.blue, C.light, C.red, C.grey];
  const njA = c.Ap.filter(a => a.type === 'newJoiner'), exA = c.Ap.filter(a => a.type !== 'newJoiner');
  mk('s4', 'doughnut', L, [{ data: stat(njA), backgroundColor: COL }], { title: 'New joiner status', onClick: i => drill(`New joiner – ${L[i]}`, aCols, njA.filter(a => cls(a) === i)) });
  mk('s5', 'doughnut', L, [{ data: stat(exA), backgroundColor: COL }], { title: 'Existing employee status', onClick: i => drill(`Existing – ${L[i]}`, aCols, exA.filter(a => cls(a) === i)) });
  const cat = groupBy(c.Ap, a => a.categoryId || 'other'), cids = [...cat.keys()];
  mk('s6', 'pie', cids.map(i => nm('trainingCategories', i) || 'Other'), [{ data: cids.map(i => cat.get(i).length) }], { title: 'Category distribution', onClick: i => drill(`Category – ${nm('trainingCategories', cids[i])}`, aCols, cat.get(cids[i])) });
  const dm = groupBy(c.Ap.filter(a => isOpen(a)), c.dOf), dids = [...dm.keys()].filter(Boolean);
  mk('s7', 'bar', dids.map(i => nm('departments', i)), [{ label: 'Pending', data: dids.map(i => dm.get(i).filter(a => isPending(a)).length), backgroundColor: C.light }, { label: 'Overdue', data: dids.map(i => dm.get(i).filter(a => isOverdue(a)).length), backgroundColor: C.red }], { title: 'Pending & overdue', opts: { scales: { x: { stacked: true }, y: { stacked: true } } }, onClick: i => drill(`${nm('departments', dids[i])} – open training`, aCols, dm.get(dids[i])) });
  learnVsImpl('s8', c);
}
function learnVsImpl(id, c) {
  const by = groupBy(D.asg.filter(a => a.defectId), a => a.defectId), yr = D.def.filter(d => inFY(d.date, c.y) && d.learning);
  const ident = c.ks.map(k => yr.filter(d => mkey(d.date) === k).length), impl = c.ks.map(k => yr.filter(d => mkey(d.date) === k && defectImplemented(d, by)).length);
  mk(id, 'bar', [...c.ml, 'Total'], [{ label: 'Learnings identified', data: [...ident, sum(ident, x => x)], backgroundColor: C.light }, { label: 'Learnings implemented', data: [...impl, sum(impl, x => x)], backgroundColor: C.navy }], { title: 'Learning identified vs implemented', onClick: (i) => drill(i < 12 ? `Defect learnings – ${c.ml[i]}` : 'Defect learnings – FY total', [{ label: 'Date', render: r => fmtDate(r.date) }, { label: 'Type', render: r => esc(r.defectType) }, { label: 'Learning', render: r => esc(r.learning) }, { label: 'Implemented', render: r => badge(defectImplemented(r, by) ? 'Completed' : 'Pending') }], i < 12 ? yr.filter(d => mkey(d.date) === c.ks[i]) : yr) });
}

// ---------- helpers for the new scorecard / manpower views ----------
const shiftKey = (k, n) => { const m0 = Number(k.slice(5, 7)) - 1 + n, yy = Number(k.slice(0, 4)) + Math.floor(m0 / 12); return `${yy}-${String(((m0 % 12) + 12) % 12 + 1).padStart(2, '0')}`; };
const monLbl = k => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;
const qtyOf = d => (d.qty == null || d.qty === '' ? 1 : Number(d.qty) || 0);
const fmt = n => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
const fyRateOf = (rows, y, num, den) => { const r = rows.filter(x => inFY(x.month, y)); return r.length ? pct(sum(r, num), sum(r, den)) : null; };
const level4 = ['L1', 'L2', 'L3', 'L4'];
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/** half-doughnut gauge with the value in the centre (reference style: "91 of 100", "22 of 25") */
function gauge(id, value, max, { label = 'Value', colour = C.blue, suffix = '' } = {}) {
  const el = document.getElementById(id); if (!el) return;
  charts[id]?.destroy();
  const v = Math.max(0, Number(value) || 0), m = Math.max(Number(max) || 0, v, 0.0001);
  charts[id] = new Chart(el, {
    type: 'doughnut', data: { labels: [label, 'Remaining to target'], datasets: [{ data: [v, Math.max(0, m - v)], backgroundColor: [colour, '#e3eaf3'], borderWidth: 0 }] },
    options: { rotation: -90, circumference: 180, cutout: '68%', maintainAspectRatio: false, plugins: { legend: { display: false } } },
    plugins: [{ id: 'gtxt', afterDraw(ch) { const a = ch.getDatasetMeta(0).data[0], x = ch.ctx; if (!a) return; x.save(); x.textAlign = 'center'; x.fillStyle = '#12263f'; x.font = 'bold 22px sans-serif'; x.fillText(fmt(v) + suffix, a.x, a.y - 14); x.font = '11px sans-serif'; x.fillStyle = '#6b7a90'; x.fillText('of ' + fmt(Number(max) || 0) + suffix, a.x, a.y + 2); x.restore(); } }]
  });
  exportSheets.push({ title: label, labels: [label, 'Target / required'], datasets: [{ label: 'Value', data: [v, Number(max) || 0] }] });
}
const gaugeCol = (avail, req) => (!req ? C.grey : avail / req >= 0.95 ? C.green : avail / req >= 0.85 ? C.blue : avail / req >= 0.7 ? C.orange : C.red);
const gaugePanel = (id, title, w = 'col-6 col-md-3 col-xl-2') => `<div class="${w}"><div class="panel text-center py-2"><div class="small fw-semibold">${esc(title)}</div><div class="chart-box" style="height:105px"><canvas id="${id}"></canvas></div></div></div>`;
const pillNav = (items, cur, attr) => `<ul class="nav nav-pills nav-sm mb-3 no-print">${items.map(([k, l]) => `<li class="nav-item"><a href="#" class="nav-link py-1 ${k === cur ? 'active' : ''}" ${attr}="${k}">${l}</a></li>`).join('')}</ul>`;

// ---------- C. DOJO effectiveness scorecard (reference: Guidance Manual p.15) ----------
let dmType = 'Customer Defect';
function scorecard(body, c) {
  const yrDef = D.def.filter(d => inFY(d.date, c.y)), nj = njOf(c.A), opJoined = D.employees.filter(e => inFY(e.doj, c.y) && c.opRe.test(e.category || ''));
  const trainedE = e => (nj.get(e.id) || []).length && nj.get(e.id).every(a => a.status === 'Completed');
  body.innerHTML = `<div class="row g-3">
    ${panel('k1', `Training status – FY ${fyName(c.y)}`, 'col-md-6 col-xl-4', 250)}${panel('k2', 'Training plan (planned vs actual)', 'col-md-6 col-xl-4', 250)}
    <div class="col-xl-4"><div class="row g-3">${panel('k3', 'Absenteeism (%)', 'col-12', 120)}${panel('k4', 'Attrition (%)', 'col-12', 120)}</div></div>
    ${panel('k5', 'Customer defect trend (total vs man-related)', 'col-md-6 col-xl-4', 250)}${panel('k6', 'Internal rejection trend (total vs man-related)', 'col-md-6 col-xl-4', 250)}
    <div class="col-xl-4"><div class="panel h-100"><div class="d-flex justify-content-between align-items-center mb-2"><h6 class="mb-0">Defect mapping with man (top 5)</h6><div class="btn-group btn-group-sm no-print" id="dmsw">${['Customer Defect', 'Internal Rejection'].map(t => `<button class="btn btn-outline-primary ${t === dmType ? 'active' : ''}" data-dm="${t}">${t === 'Customer Defect' ? 'Customer defect' : 'Internal rejection'}</button>`).join('')}</div></div><div id="k8"></div></div></div>
    ${panel('k7', 'Learning implementation status', 'col-lg-6', 250)}
    <div class="col-lg-6"><div class="panel h-100"><h6>Top 5 recurring defects &amp; areas</h6><div class="row"><div class="col-6" id="k9"></div><div class="col-6" id="k10"></div></div></div></div>
    <div class="col-12"><div class="panel"><h6>Defect learning examples – <span id="k11t"></span></h6><div class="row g-2" id="k11"></div></div></div></div>`;

  // 1. operators joined vs trained (FY totals)
  const trainedN = opJoined.filter(trainedE).length;
  mk('k1', 'bar', ['Operators joined', 'Operators trained'], [{ label: 'Count', data: [opJoined.length, trainedN], backgroundColor: [C.blue, C.navy] }], { title: 'Operators joined vs trained', opts: { plugins: { legend: { display: false } } }, onClick: i => drill(i ? 'Operators trained' : 'Operators joined', eCols, i ? opJoined.filter(trainedE) : opJoined) });
  // 2. plan vs actual
  planVsActual('k2', c);
  // 3/4. absenteeism & attrition: previous-FY averages, 12 months, current-FY average (as in the reference)
  const withAvg = (rows, num, den) => ({ labels: [`${fyName(c.y - 2)} (avg)`, `${fyName(c.y - 1)} (avg)`, ...c.ml, `${fyName(c.y)} (avg)`], data: [fyRateOf(rows, c.y - 2, num, den), fyRateOf(rows, c.y - 1, num, den), ...monthRate(rows, c.ks, num, den), fyRateOf(rows, c.y, num, den)] });
  const isAvg = (_, i, a) => i < 2 || i === a.length - 1;
  for (const [id, rows, num, den, nmx, col] of [['k3', D.abs, 'absentManDays', r => r.headcount * r.workingDays, 'Absenteeism %', C.orange], ['k4', D.attr, 'separations', 'headcount', 'Attrition %', C.blue]]) {
    const w = withAvg(rows, num, den);
    mk(id, 'bar', w.labels, [{ label: nmx, data: w.data, backgroundColor: w.data.map((v, i, a) => (isAvg(v, i, a) ? C.grey : col)) }], { title: nmx, opts: { plugins: { legend: { display: false } }, scales: { x: { ticks: { font: { size: 9 } } } } } });
  }
  // 5/6. defect trends
  const volM = k => sum(D.vol.filter(v => v.month === k), 'volume'), hasVol = D.vol.some(v => inFY(v.month, c.y) && Number(v.volume) > 0);
  const series = (type, manOnly) => c.ks.map(k => { const q = sum(yrDef.filter(d => d.defectType === type && mkey(d.date) === k && (!manOnly || d.manRelated)), qtyOf); return type === 'Internal Rejection' && hasVol ? (volM(k) ? Math.round(1000 * q / volM(k)) / 10 : null) : q; });
  mk('k5', 'line', c.ml, [{ label: 'Customer defects', data: series('Customer Defect', false), borderColor: C.navy, backgroundColor: C.navy }, { label: 'Man-related defects', data: series('Customer Defect', true), borderColor: C.orange, backgroundColor: C.orange }], { title: 'Customer defect trend', opts: { spanGaps: true } });
  mk('k6', 'line', c.ml, [{ label: hasVol ? 'Internal rejection %' : 'Internal rejection (qty)', data: series('Internal Rejection', false), borderColor: C.navy, backgroundColor: C.navy }, { label: hasVol ? 'Man-related %' : 'Man-related (qty)', data: series('Internal Rejection', true), borderColor: C.orange, backgroundColor: C.orange }], { title: 'Internal rejection trend', opts: { spanGaps: true } });
  // 8. defect mapping with man
  const elapsed = Math.max(1, c.ks.filter(k => k <= today().slice(0, 7)).length), mapRows = type => {
    const by = new Map(); let unmapped = 0;
    yrDef.filter(d => d.manRelated && d.defectType === type).forEach(d => { if (!(d.employeeIds || []).length) { unmapped += qtyOf(d); return; } d.employeeIds.forEach(id => { const o = by.get(id) || { id, qty: 0, areas: new Map() }; o.qty += qtyOf(d); const a = d.process || nm('departments', d.departmentId) || '–'; o.areas.set(a, (o.areas.get(a) || 0) + qtyOf(d)); by.set(id, o); }); });
    const rows = [...by.values()].sort((a, b) => b.qty - a.qty).slice(0, 5).map(o => { const e = c.empById.get(o.id); return { name: e ? `${e.name}${e.code ? ` (${e.code})` : ''}` : o.id, area: [...o.areas.entries()].sort((a, b) => b[1] - a[1])[0][0], avg: Math.round(10 * o.qty / elapsed) / 10, total: o.qty }; });
    return { rows, unmapped };
  };
  const dmAll = { 'Customer Defect': mapRows('Customer Defect'), 'Internal Rejection': mapRows('Internal Rejection') };
  for (const [t, v] of Object.entries(dmAll)) exportSheets.push({ title: `Defect mapping – ${t}`, labels: v.rows.map(r => `${r.name} / ${r.area}`), datasets: [{ label: 'Monthly avg', data: v.rows.map(r => r.avg) }, { label: 'Total till date', data: v.rows.map(r => r.total) }] });
  const drawMap = () => {
    const v = dmAll[dmType];
    $('#k8').innerHTML = v.rows.length ? `<table class="table table-sm table-bordered align-middle mb-1 text-center"><thead style="background:#d36bd3;color:#fff"><tr><th rowspan="2" class="align-middle">Name of person</th><th rowspan="2" class="align-middle">Area</th><th colspan="2">Defect data</th></tr><tr style="background:#e9a6e9"><th>Monthly avg</th><th>Total till date</th></tr></thead><tbody>${v.rows.map(r => `<tr style="background:#5bb8f0"><td>${esc(r.name)}</td><td>${esc(r.area)}</td><td>${r.avg}</td><td>${r.total}</td></tr>`).join('')}</tbody></table>`
      : '<div class="text-muted small">No man-related defects with employee codes recorded. Tick “Man-related defect” and list the employee codes in the Defect Learning register.</div>';
    if (v.unmapped) $('#k8').insertAdjacentHTML('beforeend', `<div class="small text-muted">${v.unmapped} man-related defect(s) have no employee code and are not mapped.</div>`);
  };
  drawMap(); $('#dmsw').onclick = e => { const b = e.target.closest('[data-dm]'); if (!b) return; dmType = b.dataset.dm; $('#dmsw').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b)); drawMap(); };
  // 7. learning implementation status (monthly + total)
  learnVsImpl('k7', c);
  // 9/10. top recurring defects and areas
  const top = (arr, f, n = 5) => [...groupBy(arr, f).entries()].filter(([k]) => k).sort((a, b) => b[1].length - a[1].length).slice(0, n);
  const olist = (rows, name) => rows.length ? `<ol class="mb-0 ps-3 small">${rows.map(([k, v]) => `<li>${esc(name(k))} <span class="badge text-bg-secondary">${v.length}</span></li>`).join('')}</ol>` : '<span class="text-muted small">No data</span>';
  $('#k9').innerHTML = '<b class="small">Recurring defects</b>' + olist(top(yrDef, d => (d.description || '').toLowerCase().trim().slice(0, 50)), k => k);
  $('#k10').innerHTML = '<b class="small">Areas</b>' + olist(top(yrDef, d => d.process || nm('departments', d.departmentId)), k => k);
  // 11. defect learning examples – last month, with photographs
  const [py, pm] = today().split('-').map(Number), prev = pm === 1 ? `${py - 1}-12` : `${py}-${String(pm - 1).padStart(2, '0')}`;
  const lm = c.m !== 'ALL' ? c.ks.find(k => Number(k.slice(5)) === Number(c.m)) : (c.ks.includes(prev) ? prev : (c.ks.filter(k => k <= prev).pop() || c.ks[11]));
  $('#k11t').textContent = `${monLbl(lm)}${c.m === 'ALL' && lm === prev ? ' (last month)' : ''}`;
  const byD = groupBy(D.asg.filter(a => a.defectId), a => a.defectId), ex = D.def.filter(d => mkey(d.date) === lm && (d.learning || d.photo?.url)).slice(0, 6);
  $('#k11').innerHTML = ex.length ? ex.map(r => `<div class="col-md-4"><div class="border rounded p-2 h-100">${r.photo?.url ? `<img src="${esc(r.photo.url)}" alt="Defect photograph" class="rounded mb-2" style="width:100%;height:150px;object-fit:cover">` : ''}<div class="small text-muted">${fmtDate(r.date)} · ${esc(nm('departments', r.departmentId))} · ${esc(r.process || '')} · ${esc(r.defectType)}</div><b>${esc((r.description || '').slice(0, 90))}</b>${r.learning ? `<div class="small mt-1"><i class="bi bi-lightbulb"></i> ${esc(r.learning.slice(0, 140))}</div>` : ''}<div class="mt-1">${r.learning ? badge(defectImplemented(r, byD) ? 'Completed' : 'Pending') : ''}</div></div></div>`).join('')
    : '<div class="text-muted small">No defect learning recorded for this month.</div>';
}

// ---------- D. advanced manpower planning (reference: Guidance Manual p.30–32) ----------
let mpTab = 'mon';
function manpower(body, c) {
  const rowsY = D.mp.filter(r => inFY(r.month, c.y)), months = [...new Set(rowsY.map(r => r.month))].sort();
  const cur = c.m !== 'ALL' ? c.ks.find(k => Number(k.slice(5)) === Number(c.m)) : months[months.length - 1], R = D.mp.filter(r => r.month === cur);
  // plant selection is done once, in the plant bar at the top of the page (no second switch here)
  body.innerHTML = `<div class="d-flex flex-wrap align-items-center mb-2">${pillNav([['mon', 'Monitoring dashboard'], ['wf', 'Workforce analytics'], ['fc', 'Forecasting & hiring alert']], mpTab, 'data-mp')}<span class="small text-muted ms-auto">Snapshot month: <b>${cur ? monLbl(cur) : 'no data'}</b> · inputs are maintained under Manpower Planning</span></div><div id="mpb"></div>`;
  body.firstElementChild.onclick = e => {
    const t = e.target.closest('[data-mp]'); if (t) { e.preventDefault(); mpTab = t.dataset.mp; draw(); return; }
  };
  const box = $('#mpb', body);
  if (!D.mp.length && !D.abs.length && !D.attr.length) { box.innerHTML = '<div class="alert alert-info">No manpower data yet. Enter requirement/availability, absenteeism, attrition and production volume under <b>Manpower Planning</b>.</div>'; return; }
  ({ mon: () => mpMonitor(box, c, { rowsY, cur, R }), wf: () => mpWorkforce(box, c, { rowsY, cur, R }), fc: () => mpForecast(box, c, { cur }) })[mpTab]();
}

function mpMonitor(box, c, { rowsY, cur, R }) {
  const req = sum(R, 'required'), av = sum(R, 'available'), bReq = sum(R, 'bufferRequired'), bAv = sum(R, 'bufferAvailable'), pm = sum(R, 'permanent'), tm = sum(R, 'temporary');
  const avgFY = (yy, f) => { const r = D.mp.filter(x => inFY(x.month, yy)), ms = new Set(r.map(x => x.month)); return ms.size ? sum(r, f) / ms.size : null; };
  const fys = [c.y - 2, c.y - 1, c.y], monthlySum = (f, ks = c.ks) => ks.map(k => { const r = rowsY.filter(x => x.month === k); return r.length ? sum(r, f) : null; });
  box.innerHTML = `<div class="row g-3 mb-3">${kpi('', sum(R, 'stations') || '–', 'Total stations', 'grey', 'col-6 col-md-2')}${kpi('', req, 'Operators required', '', 'col-6 col-md-2')}${kpi('', av, 'Operators available', av >= req ? 'good' : 'bad', 'col-6 col-md-2')}${kpi('', bReq, 'Buffer manpower required', '', 'col-6 col-md-2')}${kpi('', bAv, 'Buffer manpower available', bAv >= bReq ? 'good' : 'warn', 'col-6 col-md-2')}${kpi('', pm + tm ? `${pct(pm, pm + tm)}% : ${pct(tm, pm + tm)}%` : '–', 'Permanent : temporary', 'grey', 'col-6 col-md-2')}</div>
    <div class="row g-3 mb-3">${gaugePanel('g1', 'Operators availability %', 'col-6 col-md-3 col-xl-2')}${gaugePanel('g2', 'Buffer availability', 'col-6 col-md-3 col-xl-2')}${level4.map((l, i) => gaugePanel('gl' + i, `${opLevelLabel(l)} operators (available / required)`)).join('')}</div>
    <div class="row g-3">${panel('m3', 'Ratio – permanent : temporary', 'col-md-6 col-xl-3', 230)}${panel('m4', 'Volume growth (units per FY)', 'col-md-6 col-xl-3', 230)}${panel('m1', 'Manpower availability trend – FY comparison', 'col-md-6 col-xl-6', 230)}
      ${panel('m5', 'Manpower availability trend – monthly (required vs available)', 'col-md-6 col-xl-6', 250)}${panel('m6', 'Buffer manpower availability – FY comparison (% of required operators)', 'col-md-6 col-xl-6', 250)}
      ${panel('m7', 'Attrition rate trend (%) – FY comparison', 'col-md-6 col-xl-6', 250)}${panel('m8', 'Absenteeism rate trend (%) – FY comparison', 'col-md-6 col-xl-6', 250)}${panel('m2', 'Buffer manpower availability – monthly', 'col-md-6 col-xl-6', 250)}
      <div class="col-xl-6"><div class="panel h-100"><h6>Insights</h6><ul class="mb-0" id="m10"></ul></div></div><div class="col-12"><div class="panel"><h6>Actions planned for manpower shortage</h6><div id="m9"></div></div></div></div>`;
  gauge('g1', pct(av, req), 100, { label: 'Operators availability %', colour: gaugeCol(av, req), suffix: '%' });
  gauge('g2', bAv, bReq || bAv, { label: 'Buffer availability', colour: gaugeCol(bAv, bReq) });
  level4.forEach((l, i) => { const r = R.filter(x => x.level === l); gauge('gl' + i, sum(r, 'available'), sum(r, 'required') || sum(r, 'available'), { label: `${opLevelLabel(l)} operators`, colour: gaugeCol(sum(r, 'available'), sum(r, 'required')) }); });
  mk('m3', 'doughnut', ['Permanent', 'Temporary / contract'], [{ data: [pm, tm], backgroundColor: [C.navy, C.blue] }], { title: 'Permanent vs temporary' });
  const vol = fys.map(y => { const r = D.vol.filter(v => inFY(v.month, y)); return r.length ? sum(r, 'volume') : null; });
  mk('m4', 'bar', fys.map(y => 'FY ' + fyName(y)), [{ label: 'Production volume', data: vol, backgroundColor: C.blue }], { title: 'Volume growth', opts: { plugins: { legend: { display: false } } } });
  const rq = fys.map(y => avgFY(y, 'required')), avl = fys.map(y => avgFY(y, 'available'));
  mk('m1', 'bar', fys.map(y => 'FY ' + fyName(y)), [{ label: 'Operators required (avg/month)', data: rq, backgroundColor: C.light }, { label: 'Operators available (avg/month)', data: avl, backgroundColor: C.navy }, { type: 'line', label: 'Availability %', data: rq.map((r, i) => (r && avl[i] != null ? pct(avl[i], r) : null)), borderColor: C.orange, backgroundColor: C.orange, yAxisID: 'y1' }], { title: 'Availability by FY', opts: { scales: { y1: { position: 'right', min: 0, max: 120, grid: { drawOnChartArea: false }, title: { display: true, text: '%' } } } } });
  mk('m5', 'bar', c.ml, [{ label: 'Required', data: monthlySum('required'), backgroundColor: C.light }, { label: 'Available', data: monthlySum('available'), backgroundColor: C.navy }], { title: 'Monthly availability', onClick: i => drill(`${c.ml[i]} – requirement vs availability`, [{ label: 'Plant', render: r => esc(plantName(r.plantId)) }, { label: 'Level', render: r => esc(r.level) }, { label: 'Required', render: r => r.required }, { label: 'Available', render: r => r.available }], D.mp.filter(r => r.month === c.ks[i])) });
  const bpr = fys.map(y => { const r = avgFY(y, 'required'); return r ? [pct(avgFY(y, 'bufferRequired') || 0, r), pct(avgFY(y, 'bufferAvailable') || 0, r)] : [null, null]; });
  mk('m6', 'bar', fys.map(y => 'FY ' + fyName(y)), [{ label: 'Buffer required %', data: bpr.map(x => x[0]), backgroundColor: C.light }, { label: 'Buffer available %', data: bpr.map(x => x[1]), backgroundColor: C.navy }], { title: 'Buffer % by FY' });
  const ov = (rows, num, den) => fys.map((y, i) => ({ label: 'FY ' + fyName(y), data: monthRate(rows, fyKeys(y), num, den), borderColor: [C.light, C.navy, C.orange][i], backgroundColor: rgba([C.light, C.navy, C.orange][i], .25), fill: true }));
  mk('m7', 'line', c.ml, ov(D.attr, 'separations', 'headcount'), { title: 'Attrition by FY', opts: { spanGaps: true } });
  mk('m8', 'line', c.ml, ov(D.abs, 'absentManDays', r => r.headcount * r.workingDays), { title: 'Absenteeism by FY', opts: { spanGaps: true } });
  mk('m2', 'line', c.ml, [{ label: 'Buffer required', data: monthlySum('bufferRequired'), borderColor: C.light, backgroundColor: rgba(C.light, .4), fill: true }, { label: 'Buffer available', data: monthlySum('bufferAvailable'), borderColor: C.navy, backgroundColor: rgba(C.navy, .35), fill: true }], { title: 'Buffer monthly', opts: { spanGaps: true } });
  // auto-generated insights (computed from the data, never typed)
  const ins = [], peak = (rows, num, den) => { const v = monthRate(rows, c.ks, num, den); const m = Math.max(...v.map(x => (x == null ? -1 : x))); return m > 0 ? { v: m, lbl: c.ml[v.indexOf(m)] } : null; };
  if (req) ins.push(av < req ? `Operators availability is ${pct(av, req)}% in ${monLbl(cur)} – ${req - av} operator(s) short of the requirement.` : `Operators availability meets the requirement in ${monLbl(cur)} (${av} of ${req}).`);
  if (bReq) ins.push(bAv < bReq ? `Buffer manpower is less than required (${bAv} available vs ${bReq} required).` : `Buffer manpower meets the requirement (${bAv} available vs ${bReq} required).`);
  const pa = peak(D.attr, 'separations', 'headcount'), pb = peak(D.abs, 'absentManDays', r => r.headcount * r.workingDays);
  if (pa) ins.push(`Highest attrition in FY ${fyName(c.y)} was ${pa.v}% in ${pa.lbl}.`); if (pb) ins.push(`Highest absenteeism in FY ${fyName(c.y)} was ${pb.v}% in ${pb.lbl}.`);
  const lvShort = level4.map(l => { const r = R.filter(x => x.level === l); return [l, sum(r, 'required') - sum(r, 'available')]; }).filter(x => x[1] > 0); if (lvShort.length) ins.push(`Skill-level shortage: ${lvShort.map(x => `${opLevelLabel(x[0])} (−${x[1]})`).join(', ')}.`);
  $('#m10').innerHTML = ins.length ? ins.map(t => `<li>${esc(t)}</li>`).join('') : '<li class="text-muted">Not enough data for insights yet.</li>';
  const acts = rowsY.filter(r => r.actionPlanned && (c.m === 'ALL' || r.month === cur)).sort((a, b) => b.month.localeCompare(a.month));
  $('#m9').innerHTML = acts.length ? `<table class="table table-sm"><thead><tr>${isSuper() ? '<th>Plant</th>' : ''}<th>Month</th><th>Level</th><th>Shortage</th><th>Action planned</th><th>Owner</th><th>Target</th><th>Status</th></tr></thead><tbody>${acts.map(r => `<tr>${isSuper() ? `<td>${esc(plantName(r.plantId))}</td>` : ''}<td>${monLbl(r.month)}</td><td>${esc(r.level)}</td><td>${Math.max(0, (r.required || 0) - (r.available || 0))}</td><td>${esc(r.actionPlanned)}</td><td>${esc(r.actionOwner || '')}</td><td>${fmtDate(r.actionTarget)}</td><td>${badge(r.actionStatus === 'Closed' ? 'Completed' : r.actionStatus)}</td></tr>`).join('')}</tbody></table>` : '<span class="text-muted small">No actions recorded for this period.</span>';
}

// reference p.32: attendance, employee ratio, area-wise ratio, skill matrix, buffer manpower
function mpWorkforce(box, c, { cur, R }) {
  const A = D.abs.filter(r => inFY(r.month, c.y, c.m)), den = f => sum(A, r => (Number(r[f]) || 0) * r.workingDays);
  const att = (absent, denom) => (denom ? [Math.round(1000 * (1 - absent / denom)) / 10, Math.round(1000 * absent / denom) / 10] : null);
  const perm = att(sum(A, 'absentPermanent'), den('headcountPermanent')), con = att(sum(A, 'absentContract'), den('headcountContract')), all = att(sum(A, 'absentManDays'), sum(A, r => r.headcount * r.workingDays));
  const nodata = '<div class="text-muted small text-center pt-5">Enter the permanent / contractual split under Manpower Planning → Absenteeism</div>';
  box.innerHTML = `<div class="small text-muted mb-2">Attendance rate covers ${c.m === 'ALL' ? 'FY ' + fyName(c.y) : monLbl(c.ks.find(k => Number(k.slice(5)) === Number(c.m)))}. Employee ratio and area-wise ratio are read live from the employee master.</div>
    <div class="row g-3">${['at0', 'at1', 'at2'].map((id, i) => `<div class="col-6 col-md-3"><div class="panel"><h6>Attendance rate – ${['overall', 'permanent', 'contractual'][i]}</h6><div class="chart-box" style="height:200px">${[all, perm, con][i] ? `<canvas id="${id}"></canvas>` : nodata}</div></div></div>`).join('')}
      ${panel('at3', 'Employee ratio (permanent : contractual)', 'col-6 col-md-3', 232)}${panel('wf1', 'Area-wise employee ratio', 'col-md-6', 300)}${panel('wf2', `Skill matrix – required vs actual (${cur ? monLbl(cur) : 'no data'})`, 'col-md-6', 300)}
      ${panel('wf3', 'Buffer manpower', 'col-md-4', 260)}${panel('wf4', 'Buffer manpower skill matrix – required vs actual', 'col-md-8', 260)}</div>`;
  [[all, 'at0'], [perm, 'at1'], [con, 'at2']].forEach(([v, id]) => v && mk(id, 'doughnut', ['Present', 'Absent'], [{ data: v, backgroundColor: [C.navy, C.green] }], { title: 'Attendance ' + id }));
  const isPerm = e => e.empType === 'Permanent', pc = c.act.filter(isPerm).length;
  mk('at3', 'doughnut', ['Permanent', 'Contractual'], [{ data: [pc, c.act.length - pc], backgroundColor: [C.navy, C.green] }], { title: 'Employee ratio' });
  const bd = groupBy(c.act, e => e.departmentId || ''), ids = [...bd.keys()].filter(Boolean);
  mk('wf1', 'bar', ids.map(i => nm('departments', i)), [{ label: 'Permanent', data: ids.map(i => bd.get(i).filter(isPerm).length), backgroundColor: C.navy }, { label: 'Contractual', data: ids.map(i => bd.get(i).filter(e => !isPerm(e)).length), backgroundColor: C.green }], { title: 'Area-wise ratio', onClick: i => drill(`${nm('departments', ids[i])} – employees`, eCols, bd.get(ids[i])) });
  const lv = f => level4.map(l => sum(R.filter(x => x.level === l), f));
  mk('wf2', 'bar', level4.map(opLevelLabel), [{ label: 'Required', data: lv('required'), backgroundColor: C.navy }, { label: 'Actual', data: lv('available'), backgroundColor: C.green }], { title: 'Skill matrix by level' });
  const bR = sum(R, 'bufferRequired'), bA = sum(R, 'bufferAvailable');
  mk('wf3', 'doughnut', ['Available', 'Shortfall'], [{ data: [Math.min(bA, bR || bA), Math.max(0, bR - bA)], backgroundColor: [C.navy, C.green] }], { title: 'Buffer manpower' });
  mk('wf4', 'bar', level4.map(opLevelLabel), [{ label: 'Required', data: lv('bufferRequired'), backgroundColor: C.navy }, { label: 'Actual', data: lv('bufferAvailable'), backgroundColor: C.green }], { title: 'Buffer skill matrix' });
}

// reference p.30: forecasting of attrition / absenteeism / buffer requirement + new-manpower hiring alert from customer volume
function mpForecast(box, c, { cur }) {
  const H = 6, nowK = today().slice(0, 7), past = Array.from({ length: 12 }, (_, i) => shiftKey(nowK, i - 11)), fut = Array.from({ length: H }, (_, i) => shiftKey(nowK, i + 1)), lead = Number(general().hiringLeadMonths) || 2;
  const attr = monthRate(D.attr, past, 'separations', 'headcount'), absn = monthRate(D.abs, past, 'absentManDays', r => r.headcount * r.workingDays);
  const fAttr = linearForecast(attr, H, { max: 100 }), fAbs = linearForecast(absn, H, { max: 100 });
  const lbls = [...past, ...fut].map(monLbl);
  const pair = (actual, fc) => [{ label: 'Actual', data: [...actual, ...Array(H).fill(null)], borderColor: C.navy, backgroundColor: C.navy }, { label: 'Forecast (trend)', data: [...Array(actual.length - 1).fill(null), actual[actual.length - 1] ?? null, ...(fc || [])], borderColor: C.orange, backgroundColor: C.orange, borderDash: [6, 4] }];
  const mpAt = k => D.mp.filter(r => r.month === k), reqAt = k => sum(mpAt(k), 'required');
  const latest = [...past].reverse().find(k => reqAt(k) > 0 && sum(D.vol.filter(v => v.month === k), 'volume') > 0), lastMp = [...past].reverse().find(k => reqAt(k) > 0);
  const volPast = past.map(k => { const r = D.vol.filter(v => v.month === k); return r.length ? sum(r, 'volume') : null; }), volTrend = linearForecast(volPast, H);
  const planned = fut.map(k => { const r = D.vol.filter(v => v.month === k && Number(v.plannedVolume) > 0); return r.length ? sum(r, 'plannedVolume') : null; }), volFut = fut.map((k, i) => planned[i] ?? volTrend?.[i] ?? null);
  const extra = (() => { let acc = 0; return fut.map(k => { acc += sum(D.vol.filter(v => v.month === k), 'modelExtraOperators'); return acc; }); })();
  const opsPerUnit = latest ? reqAt(latest) / sum(D.vol.filter(v => v.month === latest), 'volume') : null, bufRatio = lastMp && reqAt(lastMp) ? sum(mpAt(lastMp), 'bufferRequired') / reqAt(lastMp) : 0;
  const attrM = fut.map((k, i) => fAttr?.[i] ?? (attr.filter(x => x != null).slice(-3).reduce((a, b) => a + b, 0) / (attr.filter(x => x != null).slice(-3).length || 1)));
  const canPlan = opsPerUnit != null && volFut.every(v => v != null) && lastMp;
  const projReq = canPlan ? volFut.map((v, i) => Math.round((opsPerUnit * v + extra[i]) * 10) / 10) : [], projBuf = projReq.map(r => Math.round(r * bufRatio * 10) / 10);
  const plan = canPlan ? hiringPlan({ available: sum(mpAt(lastMp), 'available'), bufferAvailable: sum(mpAt(lastMp), 'bufferAvailable') }, fut.map((k, i) => ({ required: projReq[i], bufferRequired: projBuf[i], attritionPct: attrM[i] })), lead) : [];
  const first = plan.find(p => p.shortfall > 0), maxShort = plan.length ? Math.max(...plan.map(p => p.shortfall)) : 0;
  const bufPast = past.map(k => (mpAt(k).length ? sum(mpAt(k), 'bufferRequired') : null));
  const insights = [];
  if (fAttr) insights.push(`Attrition is projected at about ${fmt(fAttr.reduce((a, b) => a + b, 0) / H)}% per month over the next ${H} months (last 3 months with data: ${fmt(attr.filter(x => x != null).slice(-3).reduce((a, b) => a + b, 0) / Math.max(1, attr.filter(x => x != null).slice(-3).length))}%).`);
  if (fAbs) insights.push(`Absenteeism is projected at about ${fmt(fAbs.reduce((a, b) => a + b, 0) / H)}% per month.`);
  if (canPlan) insights.push(`Buffer manpower required is projected to reach ${projBuf[H - 1]} by ${monLbl(fut[H - 1])} (currently ${fmt(sum(mpAt(lastMp), 'bufferRequired'))}).`);
  const nm0 = D.vol.filter(v => fut.includes(v.month) && v.newModelSchedule); nm0.forEach(v => insights.push(`Customer new model: ${v.newModelSchedule} (${monLbl(v.month)}${v.modelExtraOperators ? `, +${v.modelExtraOperators} operators` : ''}).`));
  box.innerHTML = `<div class="alert alert-secondary py-2 small">Forecasts are a transparent least-squares trend over the last 12 months of recorded data (months without records are skipped; at least 3 recorded months are needed). Hiring alert = volume-driven requirement (operators per unit from the latest month with both requirement and volume) + new-model operators + buffer, against the workforce left after projected attrition. Recruitment lead time: <b>${lead} month(s)</b> (Master → System rules).</div>
    ${!canPlan ? '<div class="alert alert-info">Hiring alert needs: a manpower requirement row and production volume for the same recent month, and projected volume — enter “Planned / customer-projected volume” for upcoming months under Manpower Planning → Production Volume (otherwise the volume trend is used, which needs at least 3 months of volume).</div>'
      : first ? `<div class="alert alert-danger"><i class="bi bi-exclamation-triangle"></i> <b>New manpower hiring alert:</b> shortfall of up to <b>${maxShort}</b> operator(s) (incl. buffer). First shortfall in <b>${monLbl(fut[first.index])}</b> (${first.shortfall}) – start recruitment by <b>${first.recruitByIndex < 0 ? 'now (lead time already exceeded)' : monLbl(fut[first.recruitByIndex])}</b>.</div>` : '<div class="alert alert-success"><i class="bi bi-check-circle"></i> No manpower shortfall projected for the next ' + H + ' months.</div>'}
    <div class="row g-3">${panel('f1', 'Forecast – attrition rate (%)', 'col-md-6 col-xl-4', 250)}${panel('f2', 'Forecast – absenteeism rate (%)', 'col-md-6 col-xl-4', 250)}${panel('f3', 'Forecast – buffer manpower required', 'col-md-6 col-xl-4', 250)}
      ${panel('f4', 'Customer volume (actual, planned / trend)', 'col-md-6', 250)}<div class="col-md-6"><div class="panel h-100"><h6>Insights</h6><ul id="f5" class="mb-0"></ul></div></div>
      <div class="col-12"><div class="panel"><h6>New manpower hiring alert – month by month</h6><div id="f6"></div></div></div></div>`;
  mk('f1', 'line', lbls, pair(attr, fAttr), { title: 'Forecast attrition', opts: { spanGaps: true } });
  mk('f2', 'line', lbls, pair(absn, fAbs), { title: 'Forecast absenteeism', opts: { spanGaps: true } });
  mk('f3', 'line', lbls, pair(bufPast, canPlan ? projBuf : null), { title: 'Forecast buffer required', opts: { spanGaps: true } });
  mk('f4', 'bar', lbls, [{ label: 'Actual volume', data: [...volPast, ...Array(H).fill(null)], backgroundColor: C.navy }, { label: planned.some(x => x != null) ? 'Planned / trend' : 'Trend', data: [...Array(12).fill(null), ...volFut], backgroundColor: C.light }], { title: 'Customer volume' });
  $('#f5').innerHTML = insights.length ? insights.map(t => `<li>${esc(t)}</li>`).join('') : '<li class="text-muted">Not enough history yet – forecasts appear once at least 3 months of attrition / absenteeism are recorded.</li>';
  $('#f6').innerHTML = plan.length ? `<table class="table table-sm text-center align-middle"><thead><tr><th class="text-start">Month</th><th>Volume (units)</th><th>Operators required</th><th>Buffer needed</th><th>Projected attrition %/month</th><th>Projected workforce</th><th>Shortfall to recruit</th><th>Start recruitment by</th></tr></thead><tbody>${plan.map((p, i) => `<tr class="${p.shortfall ? 'table-danger' : ''}"><td class="text-start">${monLbl(fut[i])}</td><td>${Math.round(volFut[i]).toLocaleString()}${planned[i] != null ? '' : ' <small class="text-muted">(trend)</small>'}</td><td>${projReq[i]}</td><td>${projBuf[i]}</td><td>${fmt(attrM[i])}</td><td>${p.projectedWorkforce}</td><td><b>${p.shortfall}</b></td><td>${p.shortfall ? (p.recruitByIndex < 0 ? 'Immediately' : monLbl(fut[p.recruitByIndex])) : '–'}</td></tr>`).join('')}</tbody></table>` : '<span class="text-muted small">Not available – see the note above.</span>';
  if (plan.length) exportSheets.push({ title: 'Hiring alert', labels: fut.map(monLbl), datasets: [{ label: 'Operators required', data: projReq }, { label: 'Buffer needed', data: projBuf }, { label: 'Projected workforce', data: plan.map(p => p.projectedWorkforce) }, { label: 'Shortfall', data: plan.map(p => p.shortfall) }] });
}

// ---------- exports ----------
function excel() {
  const sheets = {}, c = ctx();
  sheets['Scope'] = [['DOJO 2.0 dashboard'], ['Plant', activePlant() ? plantName(activePlant()) : 'All plants'], ['Year', c.y], ['Month', c.m], ['Tab', tab], ['Generated', new Date().toISOString()]];
  const kp = [...root.querySelectorAll('.kpi')].map(k => [k.querySelector('.l').textContent, k.querySelector('.v').textContent]); if (kp.length) sheets['KPIs'] = [['KPI', 'Value'], ...kp];
  exportSheets.forEach((s, i) => { sheets[`${i + 1}_${s.title}`.replace(/[\\/?*[\]:]/g, '').slice(0, 31)] = [['', ...s.datasets.map(d => d.label)], ...s.labels.map((l, j) => [l, ...s.datasets.map(d => d.data[j] ?? '')])]; });
  workbook(`DOJO_${tab}_FY${fyName(c.y)}`, sheets);
}
function pdf() {
  const { jsPDF } = window.jspdf, d = new jsPDF({ unit: 'pt', format: 'a4' }), c = ctx(); let y = 40;
  d.setFontSize(15); d.setTextColor(11, 60, 111); d.text('DOJO 2.0 – ' + ({ overview: 'Corporate Overview', status: 'Training Status', scorecard: 'Effectiveness Scorecard', manpower: 'Manpower Planning' })[tab], 40, y); y += 16;
  d.setFontSize(9); d.setTextColor(90); d.text($('#scope', root).textContent, 40, y); y += 12;
  const kp = [...root.querySelectorAll('.kpi')].map(k => [k.querySelector('.l').textContent, k.querySelector('.v').textContent]);
  if (kp.length) { d.autoTable({ head: [['KPI', 'Value']], body: kp, startY: y + 6, styles: { fontSize: 8 }, headStyles: { fillColor: [11, 60, 111] }, tableWidth: 300 }); y = d.lastAutoTable.finalY + 14; }
  root.querySelectorAll('canvas').forEach(cv => { const h = 170, w = 250; if (y + h > 800) { d.addPage(); y = 40; } const col = (y === 40 || d.__col == null) ? 0 : d.__col; try { d.addImage(cv.toDataURL('image/png', 1), 'PNG', 40 + (d.__col ? 270 : 0), y, w, h); } catch { } if (d.__col) { d.__col = 0; y += h + 12; } else d.__col = 1; });
  d.save(`DOJO_${tab}_FY${fyName(c.y)}.pdf`);
}
