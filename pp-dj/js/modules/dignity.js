// Dignity Skill Matrix: workstation-wise practical skills + theory topics per section → dignity score, A–D rating, multi-skill plan and skill card.
// Self-contained: own collections (workstations, theoryTopics, wsAssessments, theoryAssessments, msPlans) and own settings doc (systemSettings/skillrules).
// The older Skill Matrix / Competency Assessment pages and their data are not touched. All scoring rules live in lib/dignity.js (unit-tested).
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, state, opts, nm, role, isSuper, activePlant, competencyScale, levelLabel, canWrite, plantName } from '../state.js';
import { list, save, remove, batchWrite, getOne, general, log } from '../data.js';
import { db, doc, setDoc, serverTimestamp } from '../fb.js';
import { $, esc, openForm, toast, fmtDate } from '../ui.js';
import { ball } from '../lib/skillcard.js';
import { ci, numOr, plantOf, byName, yn } from '../bulk.js';
import { workbook, printElement } from '../exporter.js';
import { today, MONTHS, currentFY, fyLabel } from '../calc.js';
import { DEFAULT_RULES, SYMBOLS, rulesOf, fyRange, compute, planStats, monthLabel, symbolLevel, applies, groupRecs } from '../lib/dignity.js';

const TYPES = ['Monthly observation', 'Poison cake', 'Re-qualification', 'Initial qualification'];
const master = () => isSuper() || role() === 'plantAdmin';
const writer = () => canWrite('dignity');
const fyS = () => Math.min(12, Math.max(1, Number(general().fyStartMonth) || 4));
const rng = () => fyRange(S.fy, fyS());
const fmt = n => (n == null ? '–' : Number.isInteger(n) ? String(n) : Number(n).toFixed(1));
const RC = { A: '#27ae60', B: '#2f80ed', C: '#f2994a', D: '#eb5757' };
const rbadge = r => (r ? `<span class="badge" style="background:${RC[r]};font-size:1em">${r}</span>` : '');
const catBadge = n => { const l = competencyScale().find(x => Number(x.level) === Number(n)); return l ? `<span class="badge" style="background:${l.color};color:#fff;font-weight:500">${esc(l.name)}</span>` : ''; };
const natural = (a, b) => String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });

let D = null;                                                     // loaded data for the current page visit
const S = { dept: '', sec: '', emp: '', ws: '', topic: '', fy: 0, cy: new Date().getFullYear(), basis: '' };

function regroup() { D.wsG = groupRecs(D.wsRecs, 'workstationId'); D.thG = groupRecs(D.thRecs, 'topicId'); }
async function loadAll() {
  const [emps, ws, topics, wsRecs, thRecs, plans, stored] = await Promise.all([list('employees'), list('workstations', [], { shared: true }), list('theoryTopics', [], { shared: true }), list('wsAssessments'), list('theoryAssessments'), list('msPlans'), getOne('systemSettings', 'skillrules')]);
  D = { emps: emps.filter(e => e.status === 'Active'), ws, topics, wsRecs, thRecs, plans, rules: rulesOf(stored) };
  regroup(); if (!S.basis) S.basis = D.rules.basis; if (!S.fy) S.fy = currentFY(fyS());
}
const calc = e => compute(e, { workstations: D.ws, topics: D.topics, wsGroups: D.wsG, thGroups: D.thG }, { basis: S.basis, from: rng().from, to: rng().to, rules: D.rules, today: today() });
const empList = () => D.emps.filter(e => e.departmentId === S.dept && (!S.sec || e.sectionId === S.sec)).sort(natural);
const wsCols = () => D.ws.filter(w => w.active !== false && (w.plantId === 'ALL' || !activePlant() || w.plantId === activePlant()) && w.departmentId === S.dept && (!S.sec || !w.sectionId || w.sectionId === S.sec)).sort(natural);
const base = e => ({ plantId: e.plantId, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '' });
const who = () => ({ assessedBy: state.user.uid, assessedByName: state.profile.name });
const checkScore = v => { const s = Number(v); if (!(s >= 0 && s <= 100)) throw new Error('Score must be between 0 and 100.'); return s; };

export async function render(root) {
  await loadAll();
  const tabs = [['matrix', 'Employee Skill Matrix'], ['multi', 'Multi-Skill Matrix'], ['card', 'Skill Card'], ['observe', 'Monthly Observation'], ['theory', 'Theory Scores'], ['records', 'Assessment Records'], ['ws', 'Workstations'], ['topics', 'Theory Topics'], ['rules', 'Rules']];
  root.innerHTML = `<ul class="nav nav-tabs mb-3" id="dt">${tabs.map(([k, l], i) => `<li class="nav-item"><a class="nav-link ${i ? '' : 'active'}" data-t="${k}" href="#">${l}</a></li>`).join('')}</ul><div id="dp"></div>`;
  const pane = $('#dp', root), F = { matrix, multi, card, observe, theory, records, ws: wsMaster, topics: topicMaster, rules };
  const show = k => { root.querySelectorAll('#dt .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === k)); F[k](pane); };
  $('#dt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  show('matrix');
}

// ---------- shared filter bar ----------
/** f = { emp, ws, topic, fy, cy, basis, acts }. Returns { out, redraw } – draw() is called whenever a filter changes. */
function bar(pane, f, draw) {
  const depts = opts('departments', { plantId: activePlant() });
  if (!depts.some(d => d.v === S.dept)) S.dept = depts[0]?.v || '';
  const fyNow = currentFY(fyS()), years = Array.from({ length: 6 }, (_, i) => fyNow + 1 - i);
  const sel = (id, w) => `<select id="${id}" class="form-select form-select-sm w-auto" ${w ? `style="min-width:${w}px"` : ''}></select>`;
  pane.innerHTML = `<div class="d-flex flex-wrap gap-2 mb-3 align-items-center no-print">${sel('md')}${sel('ms')}${f.emp ? sel('me', 240) : ''}${f.ws ? sel('mw', 240) : ''}${f.topic ? sel('mt', 240) : ''}
    ${f.cy ? `<select id="my" class="form-select form-select-sm w-auto">${Array.from({ length: 6 }, (_, i) => new Date().getFullYear() + 1 - i).map(y => `<option>${y}</option>`).join('')}</select>` : ''}
    ${f.fy ? `<select id="mf" class="form-select form-select-sm w-auto" title="Financial year">${years.map(y => `<option value="${y}">FY ${fyLabel(y, fyS())}</option>`).join('')}</select>` : ''}
    ${f.basis ? `<div class="btn-group btn-group-sm" role="group" title="Score basis: Latest = most recent assessment in the year · All = average of every assessment in the year"><input type="radio" class="btn-check" name="mb" id="mb1" value="latest"><label class="btn btn-outline-primary" for="mb1">Latest</label><input type="radio" class="btn-check" name="mb" id="mb2" value="all"><label class="btn btn-outline-primary" for="mb2">All</label></div>` : ''}
    <span class="ms-auto d-flex gap-2">${f.acts || ''}</span></div><div id="out"></div>`;
  const opt = (arr, cur, all) => (all ? `<option value="">${all}</option>` : '') + arr.map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(cur) ? 'selected' : ''}>${esc(o.l)}</option>`).join('');
  const fill = {
    dept: () => { $('#md', pane).innerHTML = opt(depts, S.dept); },
    sec: () => { const s = opts('sections', { plantId: activePlant(), filter: x => x.departmentId === S.dept }); if (!s.some(o => o.v === S.sec)) S.sec = ''; $('#ms', pane).innerHTML = opt(s, S.sec, 'All sections'); },
    emp: () => { if (!f.emp) return; const es = empList().map(e => ({ v: e.id, l: `${e.code} – ${e.name}` })); if (!es.some(o => o.v === S.emp)) S.emp = es[0]?.v || ''; $('#me', pane).innerHTML = opt(es, S.emp) || '<option value="">No employees</option>'; },
    ws: () => { if (!f.ws) return; const w = wsCols().map(x => ({ v: x.id, l: `${x.code ? x.code + ' · ' : ''}${x.name}` })); if (!w.some(o => o.v === S.ws)) S.ws = w[0]?.v || ''; $('#mw', pane).innerHTML = opt(w, S.ws) || '<option value="">No workstations</option>'; },
    topic: () => { if (!f.topic) return; const t = D.topics.filter(x => x.active !== false && (!x.departmentId || x.departmentId === S.dept) && (!x.sectionId || !S.sec || x.sectionId === S.sec)).sort((a, b) => a.name.localeCompare(b.name)).map(x => ({ v: x.id, l: x.name })); if (!t.some(o => o.v === S.topic)) S.topic = t[0]?.v || ''; $('#mt', pane).innerHTML = opt(t, S.topic) || '<option value="">No topics</option>'; }
  };
  const dependents = () => { fill.sec(); fill.emp(); fill.ws(); fill.topic(); };
  fill.dept(); dependents();
  if (f.fy) $('#mf', pane).value = S.fy; if (f.cy) $('#my', pane).value = S.cy; if (f.basis) pane.querySelector(`#mb${S.basis === 'all' ? 2 : 1}`).checked = true;
  $('#md', pane).onchange = e => { S.dept = e.target.value; S.sec = ''; dependents(); draw(); };
  $('#ms', pane).onchange = e => { S.sec = e.target.value; fill.emp(); fill.ws(); fill.topic(); draw(); };
  if (f.emp) $('#me', pane).onchange = e => { S.emp = e.target.value; draw(); };
  if (f.ws) $('#mw', pane).onchange = e => { S.ws = e.target.value; draw(); };
  if (f.topic) $('#mt', pane).onchange = e => { S.topic = e.target.value; draw(); };
  if (f.fy) $('#mf', pane).onchange = e => { S.fy = Number(e.target.value); draw(); };
  if (f.cy) $('#my', pane).onchange = e => { S.cy = Number(e.target.value); draw(); };
  if (f.basis) pane.querySelectorAll('[name=mb]').forEach(r => r.onchange = () => { S.basis = r.value; draw(); });
  return { out: $('#out', pane), redraw: draw };
}

// ---------- recording one practical assessment (used by the matrix cells and the monthly observation sheet) ----------
function recordPractical(e, w, done, date = today()) {
  openForm({
    title: `${e.name} – ${w.name}`, size: 'md', values: { date, type: TYPES[0] }, submitLabel: 'Save score',
    fields: [{ key: 'score', label: 'Observation score (%)', type: 'number', min: 0, max: 100, step: '0.1', required: true, col: 6 }, { key: 'date', label: 'Date', type: 'date', required: true, col: 6 },
      { key: 'type', label: 'Assessment type', type: 'select', required: true, options: TYPES, col: 12 }, { key: 'remarks', label: 'Remarks', type: 'textarea', col: 12 }],
    onSubmit: async v => {
      const rec = { ...base(e), workstationId: w.id, workstationCode: w.code || '', workstationName: w.name, date: v.date, score: checkScore(v.score), type: v.type, remarks: v.remarks || '', ...who() };
      const id = await save('wsAssessments', null, rec, { label: `${e.code} ${w.name} ${rec.score}%` }); D.wsRecs.push({ id, ...rec }); regroup(); toast('Score saved'); done();
    }
  });
}

// =====================================================================================================================
// 1. Employee skill matrix (the competence criteria & qualification record)
// =====================================================================================================================
const symbolLegend = () => [1, 2, 3, 4].map(l => `<div class="d-flex align-items-center gap-1">${ball(l, 4, 16)} <span>${SYMBOLS[l]}</span></div>`).join('');
function itemRows(rows, basis) {
  if (!rows.length) return '<tr><td colspan="4" class="text-center text-muted small py-3">Nothing defined for this department / section.</td></tr>';
  return rows.map(x => `<tr class="${x.pass === false ? 'table-danger' : ''}"><td>${x.critical ? '<span class="text-danger" title="Critical operation">★ </span>' : ''}${esc(x.name)}${x.code ? ` <small class="text-muted">(${esc(x.code)})</small>` : ''}</td><td class="text-center">${catBadge(x.category)}</td>
    <td class="text-center">${fmt(x.score)}${basis === 'all' && x.count > 1 ? `<sup class="text-muted" title="average of ${x.count} assessments">${x.count}</sup>` : ''}</td><td class="text-center text-nowrap">${ball(x.symbol, 4, 20)}${x.due ? ' <span class="text-danger" title="Re-qualification due">⟳</span>' : ''}</td></tr>`).join('');
}
function sheetHtml(e, r) {
  const R = D.rules, g = rng(), C = r.coverage, sec = nm('sections', e.sectionId);
  const th = (a, b) => `<thead class="table-light"><tr><th>${a}</th><th class="text-center">${b} Cat.</th><th class="text-center">Score (%)</th><th class="text-center">Symbol</th></tr></thead>`;
  return `<div class="dsheet border bg-white p-0" id="dsheet" style="font-size:.85rem">
    <div class="d-flex border-bottom"><div class="flex-grow-1 text-center p-2"><div class="fw-bold fs-5" style="color:#0b3c6f;letter-spacing:1px">${esc(plantName(e.plantId)).toUpperCase()}</div><div class="fw-semibold">COMPETENCE CRITERIA AND QUALIFICATION RECORD (SKILL MATRIX)</div></div>
      <div class="border-start p-2 small"><div>Join date: <b>${fmtDate(e.doj) || '–'}</b></div><div>Prep. date: <b>${fmtDate(today())}</b></div></div></div>
    <div class="row g-0 border-bottom small"><div class="col-md-4 p-2 border-end"><span class="text-muted">Employee code</span><div class="fw-bold">${esc(e.code)}</div></div><div class="col-md-8 p-2">Skill matrix based on data from <b>${fmtDate(g.from)}</b> to <b>${fmtDate(g.to)}</b> · score basis: <b>${S.basis === 'all' ? 'All assessments (average)' : 'Latest assessment'}</b></div></div>
    <div class="row g-0 border-bottom small"><div class="col-md-8 p-2 border-end"><span class="text-muted">Employee name</span><div class="fw-bold">${esc(e.name)}</div></div><div class="col-md-4 p-2"><span class="text-muted">Dept. / section</span><div class="fw-bold">${esc(nm('departments', e.departmentId))}${sec ? ' / ' + esc(sec) : ''}${(D.ws.find(w => w.id === e.workstationId) || {}).name ? '<div class="small text-muted">Workstation: ' + esc(D.ws.find(w => w.id === e.workstationId).name) + '</div>' : ''}</div></div></div>
    <div class="row g-0 border-bottom"><div class="col-md-5 d-flex gap-3 p-2 align-items-center border-end">${e.photo?.url ? `<img src="${esc(e.photo.url)}" style="width:80px;height:92px;object-fit:cover" class="border">` : '<div class="border d-flex align-items-center justify-content-center text-muted" style="width:80px;height:92px"><i class="bi bi-person fs-1"></i></div>'}<div class="small">${symbolLegend()}</div></div>
      <div class="col-md-7 p-2"><div class="row text-center g-2"><div class="col-4"><div class="text-muted small">Practical score</div><div class="fs-3 fw-bold">${fmt(r.P)}</div></div><div class="col-4"><div class="text-muted small">Theory score</div><div class="fs-3 fw-bold">${fmt(r.T)}</div></div>
        <div class="col-4 border rounded" style="background:#eef4fb"><div class="small fw-semibold" style="color:#0b3c6f">Dignity score</div><div class="fs-2 fw-bold" style="color:#0b3c6f;line-height:1.1">${fmt(r.dignity)}</div><div>${rbadge(r.rating)}</div></div></div>
        <div class="small text-muted mt-1 text-center">Coverage: ${C.ws} of ${C.wsTotal} workstations · ${C.th} of ${C.thTotal} theory topics assessed (not yet assessed counts as 0)</div>
        ${r.capped ? `<div class="small text-danger text-center">Rating capped at C: ${r.failed.length} assessed item(s) below the pass mark.</div>` : ''}${r.dueRows.length ? `<div class="small text-danger text-center">${r.dueRows.length} item(s) due for re-qualification (⟳).</div>` : ''}</div></div>
    <div class="row g-0"><div class="col-lg-6 border-end"><table class="table table-sm table-bordered mb-0 align-middle">${th('Practical skill (workstation)', 'WS')}<tbody>${itemRows(r.practical, S.basis)}</tbody></table></div>
      <div class="col-lg-6"><table class="table table-sm table-bordered mb-0 align-middle">${th('Theory knowledge', 'Topic')}<tbody>${itemRows(r.theory, S.basis)}</tbody></table></div></div>
    <div class="row g-0 border-top border-bottom small fw-semibold bg-light"><div class="col-lg-6 p-2 border-end d-flex justify-content-between"><span>P-Avg. marks in practical [Σ marks ÷ (workstations × 100)] × 100</span><span>${fmt(r.P)}</span></div><div class="col-lg-6 p-2 d-flex justify-content-between"><span>T-Avg. marks in theory [Σ marks ÷ (topics × 100)] × 100</span><span>${fmt(r.T)}</span></div></div>
    <div class="row g-0"><div class="col-md-9 p-2 small"><b>Instructions:</b><ol class="mb-0 ps-3"><li>Theory knowledge is assessed by written test and practical skill by practical observation / poison cake.</li><li>Theory pass mark is minimum ${R.theoryPass}% and practical pass mark is minimum ${R.practicalPass}%.</li><li>Re-qualification is assessed once in ${R.requalMonths} months.</li><li>Vision &amp; colour blindness test is done once in a year.</li><li>Critical operations are marked with ★.</li><li>Dignity score = average of practical and theory score over <u>all</u> workstations and topics of the section.</li></ol></div>
      <div class="col-md-3 border-start small">${['Prepared by', 'Appd. by', 'Received by'].map(t => `<div class="border-bottom p-2" style="height:48px">${t}</div>`).join('')}</div></div></div>`;
}
function sheetAoa(e, r) {
  const g = rng();
  return [[plantName(e.plantId)], ['Competence criteria and qualification record (skill matrix)'], ['Employee code', e.code, 'Name', e.name], ['Department', nm('departments', e.departmentId), 'Section', nm('sections', e.sectionId)], ['Data from', g.from, 'to', g.to, 'Basis', S.basis === 'all' ? 'All (average)' : 'Latest'], [],
    ['Practical score', r.P, 'Theory score', r.T, 'Dignity score', r.dignity, 'Rating', r.rating], [],
    ['PRACTICAL SKILL (WORKSTATION)', 'Category', 'Score (%)', 'Skill level'], ...r.practical.map(x => [x.name, levelLabel(x.category), x.score ?? 'Not assessed', SYMBOLS[x.symbol]]), [],
    ['THEORY KNOWLEDGE', 'Category', 'Score (%)', 'Skill level'], ...r.theory.map(x => [x.name, levelLabel(x.category), x.score ?? 'Not assessed', SYMBOLS[x.symbol]])];
}
function sheetPdf(e, r) {
  const { jsPDF } = window.jspdf, d = new jsPDF({ unit: 'pt', format: 'a4' }), W = d.internal.pageSize.getWidth(), g = rng();
  d.setFillColor(11, 60, 111); d.rect(0, 0, W, 54, 'F'); d.setTextColor(255); d.setFontSize(9); d.text(`${plantName(e.plantId)} · COMPETENCE CRITERIA AND QUALIFICATION RECORD (SKILL MATRIX)`, 40, 20);
  d.setFontSize(15); d.text(`${e.name}  (${e.code})`, 40, 41); d.setFontSize(20); d.text(`${fmt(r.dignity)}  ${r.rating}`, W - 40, 38, { align: 'right' }); d.setFontSize(7); d.text('DIGNITY SCORE · RATING', W - 40, 48, { align: 'right' });
  d.setTextColor(40); d.setFontSize(9); d.text(`Department: ${nm('departments', e.departmentId)}   Section: ${nm('sections', e.sectionId) || '–'}   Period: ${g.from} to ${g.to}   Basis: ${S.basis === 'all' ? 'All (average)' : 'Latest'}`, 40, 72);
  d.text(`Practical score ${fmt(r.P)}   Theory score ${fmt(r.T)}   Coverage: ${r.coverage.ws}/${r.coverage.wsTotal} workstations, ${r.coverage.th}/${r.coverage.thTotal} topics`, 40, 86);
  const rows = l => l.map(x => [(x.critical ? '* ' : '') + x.name, levelLabel(x.category), x.score == null ? 'Not assessed' : fmt(x.score), SYMBOLS[x.symbol] + (x.due ? ' (re-qual. due)' : '')]);
  const tbl = (title, l, y, col) => d.autoTable({ head: [[title, 'Category', 'Score (%)', 'Skill level']], body: rows(l), startY: y, styles: { fontSize: 8 }, headStyles: { fillColor: col }, didParseCell: h => { if (h.section === 'body' && l[h.row.index]?.pass === false) h.cell.styles.fillColor = [253, 228, 228]; } });
  tbl('Practical skill (workstation)', r.practical, 98, [11, 60, 111]); tbl('Theory knowledge', r.theory, d.lastAutoTable.finalY + 14, [47, 128, 237]);
  let y = d.lastAutoTable.finalY + 16; if (y > 740) { d.addPage(); y = 60; } y = Math.max(y + 10, 770);
  d.setFontSize(8); d.setTextColor(110); ['Prepared by', 'Appd. by', 'Received by'].forEach((t, i) => { const x = 40 + i * 175; d.line(x, y, x + 150, y); d.text(t, x, y + 10); });
  d.save(`SkillMatrix_${e.code}.pdf`);
}
function matrix(pane) {
  const acts = '<button class="btn btn-sm btn-outline-secondary" id="xp"><i class="bi bi-printer"></i> Print</button><button class="btn btn-sm btn-outline-success" id="xx"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" id="xf"><i class="bi bi-file-earmark-pdf"></i> PDF</button>';
  const B = bar(pane, { emp: true, fy: true, basis: true, acts }, draw); let last = null;
  function draw() {
    const e = D.emps.find(x => x.id === S.emp); last = null;
    if (!e) { B.out.innerHTML = '<div class="alert alert-info">No employees in this department / section.</div>'; return; }
    last = { e, r: calc(e) }; B.out.innerHTML = sheetHtml(e, last.r);
  }
  const need = f => () => (last ? f(last.e, last.r) : toast('Select an employee first', 'error'));
  $('#xp', pane).onclick = need((e) => printElement($('#dsheet', pane), `Skill Matrix – ${e.code} ${e.name}`));
  $('#xx', pane).onclick = need((e, r) => workbook(`skill_matrix_${e.code}`, { 'Skill Matrix': sheetAoa(e, r) }));
  $('#xf', pane).onclick = need(sheetPdf); draw();
}

// =====================================================================================================================
// 2. Multi-skill matrix (employees × workstations) with the monthly upgrade plan
// =====================================================================================================================
function multi(pane) {
  const B = bar(pane, { fy: true, basis: true, acts: '<button class="btn btn-sm btn-outline-success" id="xx"><i class="bi bi-file-earmark-excel"></i> Excel</button>' }, draw); let snap = null;
  function draw() {
    const emps = empList(), cols = wsCols(), keys = rng().keys;
    if (!emps.length || !cols.length) { snap = null; B.out.innerHTML = '<div class="alert alert-info">No employees or workstations defined for this selection. Add workstations in the “Workstations” tab.</div>'; return; }
    const res = new Map(emps.map(e => [e.id, calc(e)])), st = new Map(emps.map(e => [e.id, planStats(e, D.plans, res.get(e.id), keys, D.rules)]));
    snap = { emps, cols, res, st, keys };
    const vt = 'writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;max-height:150px;margin:auto';
    const cell = (e, w) => { const x = res.get(e.id).practical.find(p => p.id === w.id); return x ? `<td class="text-center p-0 cl ${writer() ? 'clickable' : ''}" data-e="${e.id}" data-w="${w.id}" title="${esc(e.name)} – ${esc(w.name)}: ${x.score == null ? 'not assessed' : fmt(x.score) + '%'}">${ball(x.symbol, 4, 18)}</td>` : '<td class="bg-light"></td>'; };
    B.out.innerHTML = `<div class="table-responsive"><table class="table table-sm table-bordered align-middle text-center mb-2" style="font-size:.78rem"><thead class="table-light"><tr><th rowspan="2">S.No.</th><th rowspan="2">Code</th><th rowspan="2" class="text-start">Name</th>
      ${cols.map(w => `<th style="height:150px" title="${esc(w.name)}${w.critical ? ' (critical)' : ''}"><div style="${vt}">${w.critical ? '★ ' : ''}${esc(w.name)}</div></th>`).join('')}<th rowspan="2">Rating</th><th rowspan="2">Dignity</th><th rowspan="2">Plan</th><th rowspan="2">Actual</th><th rowspan="2" title="O = planned workstations all qualified">Mark “O” for compliance</th><th rowspan="2">% plan completed</th><th colspan="12">Multi-skill plan (workstation to qualify in the month)</th></tr>
      <tr>${cols.map(w => `<th class="p-0"><div>${catBadge(w.category)}</div><div class="fw-bold">${esc(w.code || '')}</div></th>`).join('')}${keys.map(k => `<th>${monthLabel(k)}</th>`).join('')}</tr></thead><tbody>
      ${emps.map((e, i) => { const r = res.get(e.id), s = st.get(e.id); return `<tr><td>${i + 1}</td><td>${esc(e.code)}</td><td class="text-start text-nowrap">${esc(e.name)}</td>${cols.map(w => cell(e, w)).join('')}<td>${rbadge(r.rating)}</td><td class="fw-bold">${fmt(r.dignity)}</td><td>${s.plan}</td><td>${s.actual}</td><td class="fw-bold text-success">${s.compliant ? 'O' : ''}</td><td>${s.plan ? fmt(s.pct) : ''}</td>
        ${keys.map(k => { const ps = s.mine.filter(p => p.month === k); return `<td class="pm ${writer() ? 'clickable' : ''}" data-e="${e.id}" data-m="${k}" style="min-width:42px">${ps.map(p => `<span class="badge text-bg-primary">${esc(p.workstationCode || '•')}</span>`).join(' ')}</td>`; }).join('')}</tr>`; }).join('')}
      <tr class="table-light fw-semibold"><td colspan="3" class="text-start">Operators at “independent” or above</td>${cols.map(w => `<td>${emps.filter(e => (res.get(e.id).practical.find(p => p.id === w.id)?.symbol || 0) >= 3).length}</td>`).join('')}<td colspan="18"></td></tr></tbody></table></div>
      <div class="small text-muted d-flex flex-wrap gap-3">${symbolLegend()}<span>Click a circle to record a score · click a month to plan workstations · Actual = planned workstations now at or above the practical pass mark (${D.rules.practicalPass}%)</span></div>`;
  }
  B.out.onclick = ev => {
    if (!writer() || !snap) return;
    const c = ev.target.closest('.cl'), p = ev.target.closest('.pm');
    if (c) { const e = snap.emps.find(x => x.id === c.dataset.e), w = snap.cols.find(x => x.id === c.dataset.w); recordPractical(e, w, draw); }
    else if (p) {
      const e = snap.emps.find(x => x.id === p.dataset.e), month = p.dataset.m, cur = D.plans.filter(x => x.employeeId === e.id && x.month === month);
      openForm({ title: `Plan – ${e.name} – ${monthLabel(month)}`, size: 'md', values: { ws: cur.map(x => x.workstationId) }, submitLabel: 'Save plan',
        fields: [{ key: 'ws', label: 'Workstations to be qualified in this month', type: 'multiselect', col: 12, options: () => snap.cols.filter(w => applies(w, e)).map(w => ({ v: w.id, l: `${w.code ? w.code + ' · ' : ''}${w.name} (${levelLabel(w.category)})` })), help: 'Ctrl / Cmd-click to select several. Un-select to remove from the plan.' }],
        onSubmit: async v => {
          const want = new Set(v.ws || []);
          for (const x of cur) if (!want.has(x.workstationId)) { await remove('msPlans', x.id, `${e.code} ${x.workstationName} ${month}`, x.plantId); D.plans = D.plans.filter(y => y.id !== x.id); }
          for (const id of want) if (!cur.some(x => x.workstationId === id)) { const w = snap.cols.find(x => x.id === id), rec = { ...base(e), workstationId: id, workstationCode: w.code || '', workstationName: w.name, month }; D.plans.push({ id: await save('msPlans', null, rec, { label: `${e.code} ${w.name} ${month}` }), ...rec }); }
          toast('Plan saved'); draw();
        } });
    }
  };
  $('#xx', pane).onclick = () => {
    if (!snap) return toast('Nothing to export for this selection', 'error'); const { emps, cols, res, st, keys } = snap;
    const head = ['S.No.', 'Code', 'Name', ...cols.map(w => `${w.code || ''} ${w.name} (${levelLabel(w.category)})`), 'Rating', 'Dignity score', 'Plan', 'Actual', 'Compliance (O)', '% plan completed', ...keys.map(monthLabel)];
    const body = emps.map((e, i) => { const r = res.get(e.id), s = st.get(e.id); return [i + 1, e.code, e.name, ...cols.map(w => { const x = r.practical.find(p => p.id === w.id); return x ? (x.score == null ? '' : x.score) : ''; }), r.rating, r.dignity ?? '', s.plan, s.actual, s.compliant ? 'O' : '', s.plan ? s.pct : '', ...keys.map(k => s.mine.filter(p => p.month === k).map(p => p.workstationCode || p.workstationName).join(', '))]; });
    workbook('multi_skill_matrix', { 'Multi-skill matrix': [head, ...body] });
  };
  draw();
}

// =====================================================================================================================
// 3. Employee skill card (one-page, printable for the shop-floor skill board)
// =====================================================================================================================
function cardHtml(e, r) {
  const assigned = r.practical.filter(x => x.score != null), lines = Math.max(10, assigned.length);
  return `<div class="dcard border bg-white" style="width:340px;font-size:.85rem;break-inside:avoid;display:inline-block;vertical-align:top;margin:0 12px 12px 0">
    <div class="d-flex align-items-center border-bottom" style="background:#f8d5bd"><div class="fw-bold text-center flex-grow-1 py-2" style="color:#0b3c6f">${esc(plantName(e.plantId)).toUpperCase()}<div class="small fw-semibold" style="color:#333">EMPLOYEE SKILL CARD</div></div></div>
    <table class="table table-sm table-bordered mb-0"><tbody><tr><th class="text-end" style="width:30%">Code</th><td class="fw-bold text-center">${esc(e.code)}</td></tr><tr><th class="text-end">Name</th><td class="fw-bold text-center">${esc(e.name)}</td></tr><tr><th class="text-end">Dept.</th><td class="fw-bold text-center">${esc(nm('departments', e.departmentId))}${e.sectionId ? ' / ' + esc(nm('sections', e.sectionId)) : ''}</td></tr></tbody></table>
    <div class="d-flex border-top"><div class="p-2 text-center fw-bold" style="width:42%;background:#fce8d9"><div class="small">Photo</div>${e.photo?.url ? `<img src="${esc(e.photo.url)}" style="width:100%;height:120px;object-fit:cover" class="border">` : '<div class="border bg-white d-flex align-items-center justify-content-center text-muted" style="height:120px"><i class="bi bi-person fs-1"></i></div>'}
        <div class="mt-2 py-1 fs-5" style="background:#ddd">Dignity</div><div class="py-3 fw-bold" style="background:#ddd;font-size:3.2rem;line-height:1">${fmt(r.dignity)}</div><div class="py-1" style="background:#ddd">${rbadge(r.rating)}</div></div>
      <div style="width:58%" class="border-start"><div class="fw-bold text-center py-1" style="background:#ddd">Work Station Assigned</div>${Array.from({ length: lines }, (_, i) => { const x = assigned[i]; return `<div class="d-flex justify-content-between align-items-center border-bottom px-2" style="min-height:30px;background:#eef3e6"><span class="small">${x ? esc(x.name) : ''}</span><span>${x ? ball(x.symbol, 4, 18) : ''}</span></div>`; }).join('')}</div></div>
    <div class="small text-muted text-center py-1 border-top">Practical ${fmt(r.P)} · Theory ${fmt(r.T)} · ${fmtDate(rng().from)} – ${fmtDate(rng().to)} · ${S.basis === 'all' ? 'All (avg)' : 'Latest'}</div></div>`;
}
function card(pane) {
  const acts = '<button class="btn btn-sm btn-outline-secondary" id="cp"><i class="bi bi-printer"></i> Print / Save as PDF</button><button class="btn btn-sm btn-outline-secondary" id="ca"><i class="bi bi-printer"></i> Print all in selection</button>';
  const B = bar(pane, { emp: true, fy: true, basis: true, acts }, draw);
  function draw() { const e = D.emps.find(x => x.id === S.emp); B.out.innerHTML = e ? cardHtml(e, calc(e)) : '<div class="alert alert-info">No employees in this department / section.</div>'; }
  $('#cp', pane).onclick = () => { const el = $('.dcard', pane); el ? printElement(el.parentElement, 'Employee Skill Card') : toast('Select an employee first', 'error'); };
  $('#ca', pane).onclick = () => { const es = empList(); if (!es.length) return toast('No employees in this selection', 'error'); const box = document.createElement('div'); box.innerHTML = es.map(e => cardHtml(e, calc(e))).join(''); printElement(box, 'Employee Skill Cards'); };
  draw();
}

// =====================================================================================================================
// 4. Monthly observation sheet (employees × Jan–Dec for one workstation)
// =====================================================================================================================
function observe(pane) {
  const B = bar(pane, { ws: true, cy: true, acts: '<button class="btn btn-sm btn-outline-success" id="xx"><i class="bi bi-file-earmark-excel"></i> Excel</button>' }, draw); let snap = null;
  function draw() {
    const w = D.ws.find(x => x.id === S.ws); snap = null;
    if (!w) { B.out.innerHTML = '<div class="alert alert-info">Select a workstation (add them in the “Workstations” tab).</div>'; return; }
    const emps = empList().filter(e => applies(w, e)), y = S.cy;
    if (!emps.length) { B.out.innerHTML = '<div class="alert alert-info">No employees apply to this workstation.</div>'; return; }
    const info = new Map(emps.map(e => {
      const recs = (D.wsG.get(e.id + '|' + w.id) || []).filter(r => r.date?.startsWith(y + '-')).sort((a, b) => a.date.localeCompare(b.date));
      return [e.id, { recs, byM: MONTHS.map((_, i) => recs.filter(r => r.date.slice(5, 7) === String(i + 1).padStart(2, '0')).pop()), last: recs[recs.length - 1] }];
    }));
    snap = { w, emps, info, y };
    B.out.innerHTML = `<div class="mb-2"><b>${w.critical ? '★ ' : ''}${esc(w.name)}</b> ${catBadge(w.category)} ${w.tonnage ? `<span class="badge text-bg-light border">${esc(w.tonnage)} T</span>` : ''} <span class="text-muted small">· monthly observation sheet ${y}</span></div>
      <div class="table-responsive"><table class="table table-sm table-bordered align-middle text-center" style="font-size:.8rem"><thead class="table-light"><tr><th>S.No.</th><th class="text-start">Operator name</th><th>Code</th><th>Skill level</th>${MONTHS.map(m => `<th>${m}</th>`).join('')}<th class="text-start">Remarks</th></tr></thead><tbody>
      ${emps.map((e, i) => { const x = info.get(e.id); return `<tr><td>${i + 1}</td><td class="text-start text-nowrap">${esc(e.name)}</td><td>${esc(e.code)}</td><td class="small text-nowrap">${x.last ? esc(SYMBOLS[symbolLevel(x.last.score, D.rules)]) : '<span class="text-muted">Not assessed</span>'}</td>
        ${x.byM.map((r, m) => `<td class="oc p-1 ${writer() ? 'clickable' : ''}" data-e="${e.id}" data-m="${m + 1}">${ball(r ? symbolLevel(r.score, D.rules) : 0, 4, 20)}${r ? `<div style="font-size:.65rem">${fmt(Number(r.score))}</div>` : ''}</td>`).join('')}<td class="text-start small">${esc(x.last?.remarks || '')}</td></tr>`; }).join('')}</tbody></table></div>
      <div class="small text-muted d-flex flex-wrap gap-3">${symbolLegend()}<span>Click a month to record that month’s observation score.</span></div>`;
  }
  B.out.onclick = ev => {
    const c = ev.target.closest('.oc'); if (!c || !writer() || !snap) return;
    const e = snap.emps.find(x => x.id === c.dataset.e), m = Number(c.dataset.m), nowM = today().slice(0, 7), key = `${snap.y}-${String(m).padStart(2, '0')}`;
    recordPractical(e, snap.w, draw, key === nowM ? today() : `${key}-15`);
  };
  $('#xx', pane).onclick = () => {
    if (!snap) return toast('Nothing to export for this selection', 'error'); const { w, emps, info, y } = snap;
    workbook(`monthly_observation_${w.code || w.name}_${y}`, { Observation: [['S.No.', 'Operator name', 'Code', 'Skill level', ...MONTHS, 'Remarks'], ...emps.map((e, i) => { const x = info.get(e.id); return [i + 1, e.name, e.code, x.last ? SYMBOLS[symbolLevel(x.last.score, D.rules)] : 'Not assessed', ...x.byM.map(r => (r ? Number(r.score) : '')), x.last?.remarks || '']; })] });
  };
  draw();
}

// =====================================================================================================================
// 5. Theory scores – enter one topic's written-test scores for a whole section at once
// =====================================================================================================================
function theory(pane) {
  const B = bar(pane, { topic: true, fy: true, basis: true, acts: `<input type="date" id="td" class="form-control form-control-sm w-auto" value="${today()}" title="Test date">${writer() ? '<button class="btn btn-sm btn-primary" id="ts"><i class="bi bi-check2-square"></i> Save scores</button>' : ''}` }, draw); let snap = null;
  function draw() {
    const t = D.topics.find(x => x.id === S.topic); snap = null;
    if (!t) { B.out.innerHTML = '<div class="alert alert-info">No theory topic for this selection (add topics in the “Theory Topics” tab).</div>'; return; }
    const emps = empList().filter(e => applies(t, e)), g = rng(); snap = { t, emps };
    B.out.innerHTML = `<div class="mb-2"><b>${esc(t.name)}</b> ${catBadge(t.category)} <span class="text-muted small">· pass mark ${D.rules.theoryPass}% · type the new score for each employee, leave blank to skip</span></div>
      <div class="table-responsive"><table class="table table-sm table-bordered align-middle" style="max-width:760px"><thead class="table-light"><tr><th>Code</th><th>Employee</th><th class="text-center">Score so far (${S.basis === 'all' ? 'avg' : 'latest'})</th><th>Last test</th><th style="width:140px">New score (%)</th></tr></thead><tbody>
      ${emps.map(e => { const p = compute(e, { workstations: [], topics: [t], wsGroups: D.wsG, thGroups: D.thG }, { basis: S.basis, from: g.from, to: g.to, rules: D.rules }).theory[0]; return `<tr><td>${esc(e.code)}</td><td>${esc(e.name)}</td><td class="text-center ${p.pass === false ? 'text-danger fw-bold' : ''}">${fmt(p.score)}</td><td>${p.last ? fmtDate(p.last) : '–'}</td><td><input type="number" class="form-control form-control-sm" data-e="${e.id}" min="0" max="100" step="0.1" ${writer() ? '' : 'disabled'}></td></tr>`; }).join('') || '<tr><td colspan="5" class="text-center text-muted py-3">No employees apply to this topic.</td></tr>'}</tbody></table></div>`;
  }
  const btn = $('#ts', pane); if (btn) btn.onclick = async () => {
    if (!snap) return; const date = $('#td', pane).value; if (!date) return toast('Choose the test date', 'error');
    try {
      const ops = [...B.out.querySelectorAll('input[data-e]')].filter(i => i.value !== '').map(i => { const e = snap.emps.find(x => x.id === i.dataset.e); return { col: 'theoryAssessments', data: { ...base(e), topicId: snap.t.id, topicName: snap.t.name, date, score: checkScore(i.value), type: 'Written test', remarks: '', ...who() } }; });
      if (!ops.length) return toast('Enter at least one score', 'error');
      btn.disabled = true; await batchWrite(ops); log('CREATE', 'theoryAssessments', '', `${ops.length} score(s) – ${snap.t.name}`); toast(`${ops.length} score(s) saved`);
      await loadAll(); draw();
    } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
  };
  draw();
}

// =====================================================================================================================
// 6. Assessment records (list / edit / delete / bulk upload for practical and theory)
// =====================================================================================================================
const empOpts = () => D.emps.map(e => ({ v: e.id, l: `${e.code} – ${e.name}` })).sort((a, b) => a.l.localeCompare(b.l, undefined, { numeric: true }));
const plOf = r => (isSuper() && !String(r.Plant ?? '').trim() && activePlant() ? { id: activePlant() } : plantOf(r));
const isoDate = v => { const s = String(v ?? '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z')) ? s : ''; };
export function recordsBulk(kind) {
  const prac = kind === 'ws', name = prac ? 'practical_assessments' : 'theory_assessments', itemCol = prac ? 'Workstation' : 'Theory Topic';
  return {
    name, head: ['Plant', 'Employee Code', itemCol, 'Date', 'Score (%)', 'Type', 'Remarks'], optionalCols: ['Plant', 'Type', 'Remarks'],
    sample: [['', 'E1001', prac ? 'Packing' : 'Safety & Kaizen', '2026-12-01', 95, prac ? TYPES[0] : 'Written test', '']],
    parse: rows => rows.map(r => {
      const errs = [], T = k => String(r[k] ?? '').trim(), pl = plOf(r); if (pl.err) errs.push(pl.err);
      const e = pl.err ? null : D.emps.find(x => ci(x.code, T('Employee Code')) && (!pl.id || x.plantId === pl.id)); if (!pl.err && !e) errs.push('Employee not found (or not active)');
      const it = e ? (prac ? D.ws : D.topics).find(x => x.active !== false && (ci(x.name, T(itemCol)) || (prac && x.code && ci(x.code, T(itemCol)))) && applies(x, e)) : null; if (e && !it) errs.push(`${itemCol} not found for this employee’s department / section`);
      const date = isoDate(r.Date); if (!date) errs.push('Date must be yyyy-mm-dd'); const sc = numOr(r['Score (%)'], NaN); if (!(sc >= 0 && sc <= 100)) errs.push('Score must be 0–100');
      const type = T('Type') || (prac ? TYPES[0] : 'Written test'); if (prac && !TYPES.some(x => ci(x, type))) errs.push('Type must be one of: ' + TYPES.join(', '));
      const data = !errs.length ? { ...base(e), ...(prac ? { workstationId: it.id, workstationCode: it.code || '', workstationName: it.name } : { topicId: it.id, topicName: it.name }), date, score: sc, type: prac ? TYPES.find(x => ci(x, type)) : type, remarks: T('Remarks'), ...who() } : null;
      return { label: `${T('Employee Code')} – ${T(itemCol)}`, errs, op: data ? { col: prac ? 'wsAssessments' : 'theoryAssessments', data } : null };
    })
  };
}
function records(pane) {
  pane.innerHTML = `<div class="btn-group btn-group-sm mb-3"><button class="btn btn-outline-primary active" data-k="ws">Practical (workstation)</button><button class="btn btn-outline-primary" data-k="th">Theory</button></div><div id="rp"></div>`;
  const rp = $('#rp', pane), canDel = isSuper() || role() === 'plantAdmin';
  const common = prac => ({
    write: writer(), canDelete: canDel, pageSize: 25, bulk: recordsBulk(prac ? 'ws' : 'th'), single: prac ? 'practical assessment' : 'theory score', exportName: prac ? 'practical_assessments' : 'theory_assessments',
    load: async () => { await loadAll(); return [...(prac ? D.wsRecs : D.thRecs)].sort((a, b) => (b.date || '').localeCompare(a.date || '')); },
    defaults: () => ({ date: today(), type: prac ? TYPES[0] : 'Written test' }), label: r => `${r.employeeCode} ${prac ? r.workstationName : r.topicName} ${r.score}%`,
    beforeSave: (d, ex) => { const e = D.emps.find(x => x.id === d.employeeId), it = (prac ? D.ws : D.topics).find(x => x.id === d[prac ? 'workstationId' : 'topicId']); if (!e) throw new Error('Select an employee'); if (!it) throw new Error('Select the ' + (prac ? 'workstation' : 'topic'));
      return { ...base(e), ...(ex ? {} : who()), ...d, ...(prac ? { workstationCode: it.code || '', workstationName: it.name } : { topicName: it.name }), score: checkScore(d.score) }; },
    filters: [{ key: 'departmentId', label: 'Department', options: () => opts('departments', { plantId: activePlant() }) }]
  });
  const col = prac => [plantCol(), { label: 'Date', render: r => fmtDate(r.date), exp: r => r.date }, { key: 'employeeCode', label: 'Code' }, { key: 'employeeName', label: 'Employee' }, prac ? { key: 'workstationName', label: 'Workstation' } : { key: 'topicName', label: 'Topic' }, { key: 'score', label: 'Score (%)' }, { key: 'type', label: 'Type' }, { key: 'assessedByName', label: 'Entered by' }, { key: 'remarks', label: 'Remarks' }];
  const show = k => {
    const prac = k === 'ws'; pane.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('active', b.dataset.k === k));
    crudPage(rp, { ...common(prac), collection: prac ? 'wsAssessments' : 'theoryAssessments', title: prac ? 'Practical (workstation) assessments' : 'Theory test scores', columns: col(prac),
      fields: [{ key: 'employeeId', label: 'Employee', type: 'select', required: true, options: empOpts, col: 12 }, prac ? { key: 'workstationId', label: 'Workstation', type: 'select', required: true, options: () => D.ws.filter(w => w.active !== false).map(w => ({ v: w.id, l: `${w.code ? w.code + ' · ' : ''}${w.name}` })), col: 12 } : { key: 'topicId', label: 'Theory topic', type: 'select', required: true, options: () => D.topics.filter(t => t.active !== false).map(t => ({ v: t.id, l: t.name })), col: 12 },
        { key: 'score', label: 'Score (%)', type: 'number', min: 0, max: 100, step: '0.1', required: true, col: 4 }, { key: 'date', label: 'Date', type: 'date', required: true, col: 4 }, { key: 'type', label: 'Type', type: 'select', required: true, options: prac ? TYPES : ['Written test', 'Re-qualification'], col: 4 }, { key: 'remarks', label: 'Remarks', type: 'textarea', col: 12 }] });
  };
  pane.querySelector('.btn-group').onclick = e => { const b = e.target.closest('[data-k]'); if (b) show(b.dataset.k); }; show('ws');
}

// =====================================================================================================================
// 7. Masters: workstations and theory topics
// =====================================================================================================================
const catId = v => { const s = String(v ?? '').trim(); return s === '' ? 2 : (competencyScale().find(x => ci(x.name, s))?.level ?? Number(s)); };
const lookup = (r, pl) => {
  const T = k => String(r[k] ?? '').trim(), errs = [];
  const dep = T('Department') ? byName('departments', T('Department'), pl.id) : null; if (T('Department') && !dep) errs.push('Department not found');
  const sec = T('Section') ? ref.sections.find(x => ci(x.name, T('Section')) && (!dep || x.departmentId === dep.id) && (x.plantId === 'ALL' || x.plantId === pl.id)) : null; if (T('Section') && !sec) errs.push('Section not found (give its Department too)');
  const cat = catId(r.Criticality); if (!(cat >= 1 && cat <= 4)) errs.push('Criticality must be Bronze, Silver, Gold, Diamond or 1–4');
  return { dep, sec, cat, errs };
};
export const workstationsBulk = () => ({
  name: 'workstations', head: ['Plant', 'Workstation No.', 'Workstation', 'Department', 'Section', 'Criticality', 'Machine Tonnage', 'Critical Operation'], optionalCols: ['Plant', 'Workstation No.', 'Section', 'Criticality', 'Machine Tonnage', 'Critical Operation'],
  sample: [['ALL', '1', 'Injection moulding 100T', 'Moulding', '', 'Bronze', 100, 'N'], ['ALL', '2', 'Injection moulding 2000T', 'Moulding', '', 'Diamond', 2000, 'Y']],
  parse: (rows, existing) => {
    const seen = new Set(existing.map(e => `${e.plantId}|${(e.name || '').toLowerCase()}|${e.departmentId}|${e.sectionId || ''}`));
    return rows.map(r => {
      const T = k => String(r[k] ?? '').trim(), pl = plantOf(r, { allowAll: true }), name = T('Workstation'), errs = []; if (pl.err) errs.push(pl.err); if (!name) errs.push('Workstation missing');
      const l = lookup(r, pl); errs.push(...l.errs); if (!l.dep && !T('Department')) errs.push('Department is required');
      const data = { plantId: pl.id, code: T('Workstation No.'), name, departmentId: l.dep?.id || '', sectionId: l.sec?.id || '', category: Number(l.cat), tonnage: T('Machine Tonnage'), critical: yn(r['Critical Operation'], false), active: true };
      const k = `${pl.id}|${name.toLowerCase()}|${data.departmentId}|${data.sectionId}`; if (!errs.length) { if (seen.has(k)) errs.push('Already exists / duplicate in file'); else seen.add(k); }
      return { label: name, errs, op: errs.length ? null : { col: 'workstations', data } };
    });
  }
});
export const topicsBulk = () => ({
  name: 'theory_topics', head: ['Plant', 'Theory Topic', 'Department', 'Section', 'Criticality'], optionalCols: ['Plant', 'Department', 'Section', 'Criticality'],
  sample: [['ALL', 'Safety & Kaizen', '', '', 'Silver'], ['ALL', '5S & FIFO', 'Moulding', '', 'Bronze']],
  parse: (rows, existing) => {
    const seen = new Set(existing.map(e => `${e.plantId}|${(e.name || '').toLowerCase()}|${e.departmentId || ''}|${e.sectionId || ''}`));
    return rows.map(r => {
      const T = k => String(r[k] ?? '').trim(), pl = plantOf(r, { allowAll: true }), name = T('Theory Topic'), errs = []; if (pl.err) errs.push(pl.err); if (!name) errs.push('Theory topic missing');
      const l = lookup(r, pl); errs.push(...l.errs);
      const data = { plantId: pl.id, name, departmentId: l.dep?.id || '', sectionId: l.sec?.id || '', category: Number(l.cat), active: true };
      const k = `${pl.id}|${name.toLowerCase()}|${data.departmentId}|${data.sectionId}`; if (!errs.length) { if (seen.has(k)) errs.push('Already exists / duplicate in file'); else seen.add(k); }
      return { label: name, errs, op: errs.length ? null : { col: 'theoryTopics', data } };
    });
  }
});
const catField = { key: 'category', label: 'Criticality', type: 'select', required: true, options: () => competencyScale().map(l => ({ v: l.level, l: l.name })), col: 4 };
const deptF = req => ({ key: 'departmentId', label: req ? 'Department (section of the plant)' : 'Department (blank = all)', type: 'select', required: req, dependsOn: 'plantId', options: v => opts('departments', { plantId: v.plantId || activePlant() }) });
const secF = { key: 'sectionId', label: 'Section / line (blank = whole department)', type: 'select', dependsOn: 'departmentId', options: v => opts('sections', { plantId: v.plantId || activePlant(), filter: s => s.departmentId === v.departmentId }) };
const catCol = { label: 'Criticality', render: r => catBadge(r.category), exp: r => levelLabel(r.category) };
function wsMaster(pane) {
  crudPage(pane, {
    collection: 'workstations', title: 'Workstations (criticality: Bronze / Silver / Gold / Diamond)', single: 'workstation', write: master(), shared: true, exportName: 'workstations', bulk: workstationsBulk(), afterBulk: loadAll, afterSave: loadAll, beforeSave: d => ({ ...d, category: Number(d.category) }),
    defaults: { category: 2, active: true, critical: false, plantId: isSuper() ? 'ALL' : undefined },
    fields: [plantField(true), { key: 'code', label: 'Workstation No.', col: 3 }, { key: 'name', label: 'Workstation / machine', required: true, col: 5 }, { key: 'tonnage', label: 'Machine tonnage (T, optional)', col: 4 }, deptF(true), secF, catField,
      { key: 'critical', label: 'Critical operation ★', type: 'checkbox', col: 4 }, { key: 'active', label: 'Active', type: 'checkbox', col: 4 }],
    columns: [plantCol(), { key: 'code', label: 'No.' }, { key: 'name', label: 'Workstation' }, { key: 'tonnage', label: 'Tonnage' }, { key: 'departmentId', label: 'Department', lookup: 'departments' }, { key: 'sectionId', label: 'Section', lookup: 'sections' }, catCol,
      { label: 'Critical', render: r => (r.critical ? '★' : ''), exp: r => (r.critical ? 'Yes' : 'No') }, { label: 'Status', render: r => (r.active === false ? 'Inactive' : 'Active'), exp: r => (r.active === false ? 'Inactive' : 'Active') }],
    filters: [{ key: 'departmentId', label: 'Department', options: () => opts('departments', { plantId: activePlant() }) }, { key: 'category', label: 'Criticality', options: () => competencyScale().map(l => ({ v: l.level, l: l.name })) }]
  });
}
function topicMaster(pane) {
  crudPage(pane, {
    collection: 'theoryTopics', title: 'Theory topics', single: 'theory topic', write: master(), shared: true, exportName: 'theory_topics', bulk: topicsBulk(), afterBulk: loadAll, afterSave: loadAll, beforeSave: d => ({ ...d, category: Number(d.category) }),
    defaults: { category: 1, active: true, plantId: isSuper() ? 'ALL' : undefined },
    fields: [plantField(true), { key: 'name', label: 'Theory topic', required: true, col: 12 }, deptF(false), secF, catField, { key: 'active', label: 'Active', type: 'checkbox', col: 4 }],
    columns: [plantCol(), { key: 'name', label: 'Topic' }, { key: 'departmentId', label: 'Department', render: r => (r.departmentId ? esc(nm('departments', r.departmentId)) : '<span class="text-muted">All</span>'), exp: r => (r.departmentId ? nm('departments', r.departmentId) : 'All') }, { key: 'sectionId', label: 'Section', render: r => (r.sectionId ? esc(nm('sections', r.sectionId)) : '<span class="text-muted">All</span>'), exp: r => (r.sectionId ? nm('sections', r.sectionId) : 'All') }, catCol,
      { label: 'Status', render: r => (r.active === false ? 'Inactive' : 'Active'), exp: r => (r.active === false ? 'Inactive' : 'Active') }],
    filters: [{ key: 'departmentId', label: 'Department', options: () => opts('departments', { plantId: activePlant() }) }]
  });
}

// =====================================================================================================================
// 8. Rules (pass marks, symbol bands, rating bands, default basis) – Super Admin edits, everyone else reads
// =====================================================================================================================
function rules(pane) {
  const R = D.rules, can = isSuper(), n = (k, label, help, step = '0.1') => `<div class="col-md-4"><label class="form-label small fw-semibold">${label}</label><input type="number" step="${step}" min="0" class="form-control form-control-sm" data-k="${k}" value="${R[k]}" ${can ? '' : 'disabled'}>${help ? `<div class="form-text">${help}</div>` : ''}</div>`;
  pane.innerHTML = `<div class="panel p-3" style="max-width:980px"><h6>Dignity score rules ${can ? '' : '<span class="badge text-bg-secondary">read-only – Super Admin edits</span>'}</h6>
    <p class="small text-muted mb-3">Dignity score = (practical % + theory %) ÷ 2, measured over <b>every</b> workstation and theory topic of the employee’s department / section; items not yet assessed count as 0. Practical % = Σ workstation scores ÷ (number of workstations × 100). Theory % works the same way.</p>
    <div class="row g-3">${n('practicalPass', 'Practical pass mark (%)', 'Per workstation observation')}${n('theoryPass', 'Theory pass mark (%)', 'Per topic written test')}${n('requalMonths', 'Re-qualification every (months)', '', '1')}
      <div class="col-md-4"><label class="form-label small fw-semibold">Default score basis</label><select class="form-select form-select-sm" data-k="basis" ${can ? '' : 'disabled'}><option value="latest" ${R.basis === 'latest' ? 'selected' : ''}>Latest assessment</option><option value="all" ${R.basis === 'all' ? 'selected' : ''}>All assessments (average)</option></select><div class="form-text">Users can still switch on every screen.</div></div>
      ${n('bandSupervision', 'Can work under supervision from (%)', 'Below this = under training')}${n('bandIndependent', 'Can work independently from (%)')}${n('bandTrainer', 'Can train others from (%)')}
      ${n('ratingA', 'Rating A from dignity score')}${n('ratingB', 'Rating B from dignity score')}${n('ratingC', 'Rating C from dignity score', 'Below this = D')}
      <div class="col-md-12"><div class="form-check"><input class="form-check-input" type="checkbox" data-k="gate" ${R.gate ? 'checked' : ''} ${can ? '' : 'disabled'}><label class="form-check-label small">Pass gate – an assessed workstation / topic below its pass mark limits the rating to C</label></div></div></div>
    ${can ? '<div class="mt-3"><button class="btn btn-primary btn-sm" id="rs">Save rules</button> <button class="btn btn-outline-secondary btn-sm" id="rd">Restore defaults</button></div>' : ''}</div>`;
  if (!can) return;
  const read = () => Object.fromEntries([...pane.querySelectorAll('[data-k]')].map(i => [i.dataset.k, i.type === 'checkbox' ? i.checked : i.tagName === 'SELECT' ? i.value : Number(i.value)]));
  const put = async v => {
    if (!(v.bandSupervision < v.bandIndependent && v.bandIndependent <= v.bandTrainer)) throw new Error('Symbol bands must increase: supervision < independent ≤ train others.');
    if (!(v.ratingC < v.ratingB && v.ratingB < v.ratingA)) throw new Error('Rating bands must increase: C < B < A.');
    await setDoc(doc(db, 'systemSettings', 'skillrules'), { ...v, updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true }); log('Update', 'systemSettings', 'skillrules', 'Dignity score rules'); D.rules = rulesOf(v); toast('Rules saved'); rules(pane);
  };
  $('#rs', pane).onclick = async () => { try { await put(read()); } catch (e) { toast(e.message, 'error'); } };
  $('#rd', pane).onclick = async () => { try { await put({ ...DEFAULT_RULES }); } catch (e) { toast(e.message, 'error'); } };
}
