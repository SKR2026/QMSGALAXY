// Skill matrix & competency: matrix grid, skill definitions, gap analysis → training requirements, multi-skill operators, approvals
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, state, opts, nm, role, isSuper, isEmployee, activePlant, competencyScale, levelName, levelLabel, masterOpts, canWrite } from '../state.js';
import { list, save, batchWrite } from '../data.js';
import { serverTimestamp } from '../fb.js';
import { $, esc, openForm, toast, badge, fmtDate, confirmBox } from '../ui.js';
import { loadCard, mountCard } from '../lib/skillcard.js';
import { ci, numOr, plantOf, byName } from '../bulk.js';
import { workbook, toPDF } from '../exporter.js';
import { skillCells, currentLevels, today, addDays, OPEN } from '../calc.js';

const approver = () => ['superAdmin', 'plantAdmin', 'deptHead'].includes(role());
let D = { emps: [], skills: [], recs: [] };
const loadAll = async () => { const [emps, skills, recs] = await Promise.all([list('employees'), list('skillMatrices', [], { shared: true }), list('competencyRecords')]); D = { emps: emps.filter(e => e.status === 'Active'), skills, recs }; };

export async function render(root) {
  if (isEmployee()) { window.dispatchEvent(new CustomEvent('dojo:navigate', { detail: 'mytraining' })); return; }
  await loadAll();
  const tabs = [['matrix', 'Skill Matrix'], ['skills', 'Skill Definitions'], ['gaps', 'Skill Gap Analysis'], ['multi', 'Multi-skill Operators'], ['card', 'Employee Skill Card'], ['hist', 'Competency History & Approval']];
  root.innerHTML = `<ul class="nav nav-tabs mb-3" id="st">${tabs.map(([k, l], i) => `<li class="nav-item"><a class="nav-link ${i ? '' : 'active'}" data-t="${k}" href="#">${l}</a></li>`).join('')}</ul><div id="sp"></div>`;
  const pane = $('#sp', root), F = { matrix, skills, gaps, multi, card, hist };
  const show = k => { root.querySelectorAll('#st .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === k)); F[k](pane); };
  $('#st', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  show('matrix');
}

// ---------- matrix ----------
function matrix(pane) {
  const sc = competencyScale(), S = { dept: '', sec: '' };
  const depts = opts('departments', { plantId: activePlant() });
  pane.innerHTML = `<div class="d-flex flex-wrap gap-2 mb-3 align-items-center"><select id="md" class="form-select form-select-sm w-auto">${depts.map(o => `<option value="${o.v}">${esc(o.l)}</option>`).join('')}</select><select id="ms" class="form-select form-select-sm w-auto"></select><button class="btn btn-sm btn-outline-success" id="mxl"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" id="mpf"><i class="bi bi-file-earmark-pdf"></i> PDF</button>
    <div class="ms-auto small d-flex flex-wrap gap-2 align-items-center"><span class="badge" style="background:#eb5757">Gap ≥ 2</span><span class="badge" style="background:#f2994a">Gap 1</span><span class="badge" style="background:#27ae60">Meets</span><span class="badge" style="background:#2f80ed">Exceeds</span><span>▲ improved ▼ declined · dashed = reassessment due · faded = pending approval</span></div></div><div id="mg" class="table-responsive"></div>`;
  const draw = () => {
    S.dept = $('#md', pane).value; S.sec = $('#ms', pane).value;
    const emps = D.emps.filter(e => e.departmentId === S.dept && (!S.sec || e.sectionId === S.sec));
    const skills = D.skills.filter(s => s.active !== false && (!s.departmentId || s.departmentId === S.dept) && (!S.sec || !s.sectionId || s.sectionId === S.sec));
    if (!emps.length || !skills.length) { $('#mg', pane).innerHTML = '<div class="alert alert-info">No employees or skills defined for this selection. Define skills in the “Skill Definitions” tab.</div>'; return; }
    const cells = new Map(skillCells(emps, skills, D.recs).map(c => [c.employee.id + '|' + c.skill.id, c])); S.last = { emps, skills, cells };
    const hist = new Map(); D.recs.forEach(r => { const k = r.employeeId + '|' + r.skillId; (hist.get(k) || hist.set(k, []).get(k)).push(r); });
    const colour = c => c.gap >= 2 ? '#eb5757' : c.gap === 1 ? '#f2994a' : c.actual > c.required ? '#2f80ed' : '#27ae60';
    $('#mg', pane).innerHTML = `<table class="matrix table table-sm table-bordered align-middle"><thead><tr><th>Code</th><th>Employee</th>${skills.map(s => `<th title="${esc(s.name)} (req ${levelLabel(s.requiredLevel ?? 3)})">${esc(s.name)}</th>`).join('')}<th>Avg</th></tr></thead><tbody>${emps.map(e => {
      let tot = 0, n = 0;
      const tds = skills.map(s => {
        const c = cells.get(e.id + '|' + s.id); if (!c) return '<td class="bg-light"></td>';
        const h = (hist.get(e.id + '|' + s.id) || []).filter(r => r.approvalStatus !== 'Rejected').sort((a, b) => (a.assessedDate || '').localeCompare(b.assessedDate)), pend = h.length && h[h.length - 1].approvalStatus === 'Pending';
        const ap = h.filter(r => r.approvalStatus !== 'Pending'), trend = ap.length > 1 ? (ap[ap.length - 1].level > ap[ap.length - 2].level ? '▲' : ap[ap.length - 1].level < ap[ap.length - 2].level ? '▼' : '') : '';
        const due = c.rec && c.rec.assessedDate < addDays(today(), -30 * (c.skill.reassessMonths || 12)); tot += c.actual; n++;
        return `<td class="skill-cell ${pend ? 'pend' : ''} ${due ? 'due' : ''}" style="background:${colour(c)}" data-e="${e.id}" data-s="${s.id}" title="${esc(e.name)} – ${esc(s.name)}\nRequired ${levelLabel(c.required)}, actual ${esc(levelName(c.actual))}">${c.actual}${trend}</td>`;
      }).join('');
      return `<tr><td>${esc(e.code)}</td><td class="text-nowrap">${esc(e.name)}</td>${tds}<td>${n ? (tot / n).toFixed(1) : ''}</td></tr>`;
    }).join('')}<tr class="table-light"><td colspan="2"><b>Required</b></td>${skills.map(s => `<td class="text-center"><b>${esc(levelLabel(s.requiredLevel ?? 3))}</b></td>`).join('')}<td></td></tr></tbody></table>`;
  };
  const fillSec = () => { $('#ms', pane).innerHTML = '<option value="">All sections</option>' + opts('sections', { plantId: activePlant(), filter: s => s.departmentId === $('#md', pane).value }).map(o => `<option value="${o.v}">${esc(o.l)}</option>`).join(''); };
  $('#md', pane).onchange = () => { fillSec(); draw(); }; $('#ms', pane).onchange = draw; fillSec(); draw();
  const grid = () => {                                   // current grid as a table: levels by name, plus the required level row
    if (!S.last) return null; const { emps, skills: sk, cells } = S.last;
    const head = ['Code', 'Employee', ...sk.map(x => x.name), 'Average level'];
    const body = emps.map(e => { let tot = 0, n = 0; const lv = sk.map(x => { const c = cells.get(e.id + '|' + x.id); if (!c) return ''; tot += c.actual; n++; return levelName(c.actual); }); return [e.code, e.name, ...lv, n ? (tot / n).toFixed(1) : '']; });
    body.push(['', 'Required level', ...sk.map(x => levelLabel(x.requiredLevel ?? 3)), '']);
    return { head, body, title: `Skill Matrix – ${nm('departments', S.dept)}${S.sec ? ' / ' + nm('sections', S.sec) : ''}` };
  };
  $('#mxl', pane).onclick = () => { const g = grid(); g ? workbook('skill_matrix', { Matrix: [g.head, ...g.body] }) : toast('Nothing to export for this selection', 'error'); };
  $('#mpf', pane).onclick = () => { const g = grid(); if (!g) return toast('Nothing to export for this selection', 'error'); toPDF('skill_matrix', g.title, g.head.map((h, i) => ({ label: h, key: 'c' + i })), g.body.map(r => Object.fromEntries(r.map((v, i) => ['c' + i, v]))), 'Levels: ' + competencyScale().map(l => `${l.level}=${l.name}`).join(', ')); };
  $('#mg', pane).onclick = e => {
    const c = e.target.closest('.skill-cell'); if (!c || !canWrite('skillmatrix')) return;
    const emp = D.emps.find(x => x.id === c.dataset.e), skill = D.skills.find(x => x.id === c.dataset.s), cur = currentLevels(D.recs).get(emp.id + '|' + skill.id);
    openForm({
      title: `${emp.name} – ${skill.name}`, size: 'md', values: { level: cur?.level ?? 0, assessedDate: today() }, submitLabel: 'Record competency',
      fields: [{ key: 'level', label: `Competency level (required: ${levelLabel(skill.requiredLevel ?? 3)})`, type: 'select', required: true, options: sc.map(l => ({ v: l.level, l: l.name })), col: 12 }, { key: 'assessedDate', label: 'Assessment date', type: 'date', required: true, col: 6 }, { key: 'remarks', label: 'Remarks', type: 'textarea', col: 12 }],
      onSubmit: async v => {
        const rec = { plantId: emp.plantId, employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, departmentId: emp.departmentId, sectionId: emp.sectionId || '', skillId: skill.id, skillName: skill.name, level: Number(v.level), assessedDate: v.assessedDate, remarks: v.remarks || '',
          assessedBy: state.user.uid, assessedByName: state.profile.name, source: 'Manual', approvalStatus: approver() ? 'Approved' : 'Pending' };
        const id = await save('competencyRecords', null, rec, { label: `${emp.code} ${skill.name} ${levelLabel(rec.level)}` }); D.recs.push({ id, ...rec }); toast(approver() ? 'Competency recorded' : 'Recorded – awaiting Department Head approval'); draw();
      }
    });
  };
}

// ---------- skill definitions ----------
export const skillsBulk = () => ({
  name: 'skills', head: ['Plant', 'Skill', 'Skill Category', 'Department', 'Section', 'Required Level', 'Reassess Every (months)', 'Training Module'],
  sample: [['ALL', 'Spot welding', 'Process', 'Assembly', 'Line 1', 'Gold', 12, '']], optionalCols: ['Plant', 'Skill Category', 'Department', 'Section', 'Required Level', 'Reassess Every (months)', 'Training Module'],
  parse: (rows, existing) => {
    const T = (r, k) => String(r[k] ?? '').trim(), sc = competencyScale(), seen = new Set(existing.map(e => `${e.plantId}|${(e.name || '').toLowerCase()}|${e.departmentId || ''}|${e.sectionId || ''}`));
    return rows.map(r => {
      const errs = [], pl = plantOf(r, { allowAll: true }), name = T(r, 'Skill'); if (pl.err) errs.push(pl.err); if (!name) errs.push('Skill missing');
      const cat = T(r, 'Skill Category') ? masterOpts('skillCategory').find(c => ci(c.v, T(r, 'Skill Category'))) : null; if (T(r, 'Skill Category') && !cat) errs.push('Skill category not found');
      const dep = T(r, 'Department') ? byName('departments', T(r, 'Department'), pl.id) : null; if (T(r, 'Department') && !dep) errs.push('Department not found');
      const sec = T(r, 'Section') ? ref.sections.find(x => ci(x.name, T(r, 'Section')) && (!dep || x.departmentId === dep.id) && (x.plantId === 'ALL' || x.plantId === pl.id)) : null; if (T(r, 'Section') && !sec) errs.push('Section not found (give its Department too)');
      const lv = T(r, 'Required Level'), lvl = lv === '' ? 3 : (sc.find(x => ci(x.name, lv))?.level ?? Number(lv)); if (!(lvl >= 1 && lvl <= 4)) errs.push('Required level must be Bronze, Silver, Gold, Diamond or 1–4');
      const mo = numOr(r['Reassess Every (months)'], 12); if (!(mo >= 1)) errs.push('Reassess months must be ≥ 1');
      const mod = T(r, 'Training Module') ? byName('trainingModules', T(r, 'Training Module'), pl.id) : null; if (T(r, 'Training Module') && !mod) errs.push('Training module not found');
      const data = { plantId: pl.id, name, skillCategory: cat?.v || '', departmentId: dep?.id || '', sectionId: sec?.id || '', requiredLevel: Number(lvl), reassessMonths: mo, moduleId: mod?.id || '', active: true };
      const k = `${pl.id}|${name.toLowerCase()}|${data.departmentId}|${data.sectionId}`; if (!errs.length) { if (seen.has(k)) errs.push('Already exists / duplicate in file'); else seen.add(k); }
      return { label: name, errs, op: errs.length ? null : { col: 'skillMatrices', data } };
    });
  }
});

function skills(pane) {
  const w = isSuper() || role() === 'plantAdmin';
  crudPage(pane, {
    collection: 'skillMatrices', title: 'Skills & required competency', single: 'skill', write: w, shared: true, exportName: 'skills', bulk: skillsBulk(), afterBulk: loadAll,
    defaults: { requiredLevel: 3, reassessMonths: 12, active: true, plantId: isSuper() ? 'ALL' : undefined },
    fields: [plantField(true), { key: 'name', label: 'Skill / operation', required: true }, { key: 'skillCategory', label: 'Skill category', type: 'select', options: () => masterOpts('skillCategory') },
      { key: 'departmentId', label: 'Department (blank = all)', type: 'select', dependsOn: 'plantId', options: v => opts('departments', { plantId: v.plantId || activePlant() }) },
      { key: 'sectionId', label: 'Section (blank = all)', type: 'select', dependsOn: 'departmentId', options: v => opts('sections', { plantId: v.plantId || activePlant(), filter: s => s.departmentId === v.departmentId }) },
      { key: 'requiredLevel', label: 'Required level', type: 'select', required: true, options: () => competencyScale().map(l => ({ v: l.level, l: l.name })), col: 4 },
      { key: 'reassessMonths', label: 'Reassess every (months)', type: 'number', min: 1, col: 4 },
      { key: 'moduleId', label: 'Training module for gap', type: 'select', options: () => opts('trainingModules'), col: 4 }, { key: 'active', label: 'Active', type: 'checkbox' }],
    columns: [plantCol(), { key: 'name', label: 'Skill' }, { key: 'skillCategory', label: 'Category' }, { key: 'departmentId', label: 'Department', lookup: 'departments' }, { key: 'sectionId', label: 'Section', lookup: 'sections' },
      { label: 'Required', render: r => levelLabel(r.requiredLevel ?? 3), exp: r => r.requiredLevel }, { key: 'reassessMonths', label: 'Reassess (mo)' }, { key: 'moduleId', label: 'Linked training', lookup: 'trainingModules' }],
    afterSave: loadAll
  });
}

// ---------- gaps ----------
function gaps(pane) {
  const w = canWrite('assessment') || canWrite('existing');
  crudPage(pane, {
    collection: 'skillMatrices', title: 'Required vs actual competency (gaps only)', write: false, pageSize: 30, exportName: 'skill_gap_analysis',
    load: async () => { await loadAll(); return skillCells(D.emps, D.skills, D.recs).filter(c => c.gap > 0).sort((a, b) => b.gap - a.gap).map(c => ({ id: c.employee.id + '|' + c.skill.id, plantId: c.employee.plantId, ...c, empCode: c.employee.code, empName: c.employee.name, departmentId: c.employee.departmentId, sectionId: c.employee.sectionId, skillName: c.skill.name, moduleId: c.skill.moduleId })); },
    columns: [plantCol(), { key: 'empCode', label: 'Code' }, { key: 'empName', label: 'Employee' }, { key: 'departmentId', label: 'Dept', lookup: 'departments' }, { key: 'sectionId', label: 'Section', lookup: 'sections' }, { key: 'skillName', label: 'Skill' },
      { label: 'Required', render: r => levelLabel(r.required), exp: r => r.required }, { label: 'Actual', render: r => levelLabel(r.actual), exp: r => r.actual },
      { label: 'Gap', render: r => `<span class="badge text-bg-${r.gap >= 2 ? 'danger' : 'warning'}">−${r.gap}</span>`, exp: r => r.gap }, { key: 'moduleId', label: 'Linked training', lookup: 'trainingModules' }],
    filters: [{ key: 'departmentId', label: 'Department', options: () => opts('departments', { plantId: activePlant() }) }, { key: 'gap', label: 'Gap', options: ['1', '2', '3', '4', '5'] }],
    toolbar: w ? [{ id: 'gen', label: 'Generate training requirements', icon: 'magic' }] : [],
    onToolbar: async (id, reload, rows) => {
      const todo = rows.filter(r => r.moduleId); if (!todo.length) return toast('No gaps have a linked training module. Link modules in Skill Definitions.', 'warning');
      if (!(await confirmBox(`Create training assignments for ${todo.length} skill gap(s) that have a linked module?`, { okLabel: 'Generate', cls: 'primary' }))) return;
      const open = await list('trainingAssignments'), has = new Set(open.filter(a => OPEN.includes(a.status)).map(a => a.employeeId + '|' + a.moduleId));
      const ops = todo.filter(r => !has.has(r.employee.id + '|' + r.moduleId)).map(r => { const m = ref.byId.trainingModules[r.moduleId]; return { col: 'trainingAssignments', data: { plantId: r.employee.plantId, employeeId: r.employee.id, employeeCode: r.employee.code, employeeName: r.employee.name, departmentId: r.employee.departmentId, sectionId: r.employee.sectionId || '', moduleId: r.moduleId, moduleName: m?.name || r.skillName, categoryId: m?.categoryId || 'seed_skill', type: 'existing', stage: '', status: 'Pending', dueDate: addDays(today(), 30), attempts: 0, assessmentRequired: !!m?.assessmentRequired, source: 'skill-gap', skillId: r.skill.id } }; });
      if (!ops.length) return toast('All gaps already have an open assignment', 'warning');
      try { await batchWrite(ops); toast(`${ops.length} training assignment(s) generated from skill gaps`); } catch (e) { toast(e.message, 'error'); }
    }
  });
}

// ---------- multi-skill ----------
function multi(pane) {
  crudPage(pane, {
    collection: 'employees', title: 'Multi-skill operator identification (skills at L3+ / L4+)', write: false, exportName: 'multi_skill_operators',
    load: async () => { await loadAll(); const cur = currentLevels(D.recs); return D.emps.map(e => { const lv = D.skills.filter(s => (s.plantId === 'ALL' || s.plantId === e.plantId)).map(s => ({ s, l: Number(cur.get(e.id + '|' + s.id)?.level ?? 0) })); const l3 = lv.filter(x => x.l >= 3), l4 = lv.filter(x => x.l >= 4); return { ...e, l3: l3.length, l4: l4.length, names: l3.map(x => x.s.name).join(', ') }; }).sort((a, b) => b.l3 - a.l3); },
    columns: [plantCol(), { key: 'code', label: 'Code' }, { key: 'name', label: 'Employee' }, { key: 'departmentId', label: 'Dept', lookup: 'departments' }, { key: 'l3', label: 'Skills L3+' }, { key: 'l4', label: 'Skills L4+' },
      { label: 'Multi-skilled', render: r => r.l3 >= 3 ? badge('Active').replace('Active', 'Multi-skill') : '', exp: r => r.l3 >= 3 ? 'Yes' : 'No' }, { key: 'names', label: 'Skills' }],
    filters: [{ get: r => r.l3 >= 3 ? 'Yes' : 'No', label: 'Multi-skilled', options: ['Yes', 'No'] }]
  });
}

// ---------- history & approval ----------
function hist(pane) {
  crudPage(pane, {
    collection: 'competencyRecords', title: 'Competency development history', write: false, pageSize: 30, exportName: 'competency_history',
    load: async () => (await list('competencyRecords')).sort((a, b) => (b.assessedDate || '').localeCompare(a.assessedDate || '')),
    columns: [plantCol(), { label: 'Date', render: r => fmtDate(r.assessedDate), exp: r => r.assessedDate }, { key: 'employeeCode', label: 'Code' }, { key: 'employeeName', label: 'Employee' }, { key: 'skillName', label: 'Skill' },
      { label: 'Level', render: r => esc(levelName(r.level)), exp: r => levelName(r.level) }, { key: 'assessedByName', label: 'Assessed by' }, { label: 'Approval', render: r => badge(r.approvalStatus), exp: r => r.approvalStatus }, { key: 'remarks', label: 'Remarks' }],
    filters: [{ key: 'approvalStatus', label: 'Approval', options: ['Pending', 'Approved', 'Rejected'] }],
    rowActions: approver() ? [{ act: 'ok', icon: 'check-lg', title: 'Approve', cls: 'outline-success', show: r => r.approvalStatus === 'Pending' }, { act: 'no', icon: 'x-lg', title: 'Reject', cls: 'outline-danger', show: r => r.approvalStatus === 'Pending' }] : [],
    onAction: async (act, r, reload) => { try { await save('competencyRecords', r.id, { approvalStatus: act === 'ok' ? 'Approved' : 'Rejected', approvedBy: state.user.uid, approvedByName: state.profile.name, approvedAt: serverTimestamp() }, { label: `${r.employeeCode} ${r.skillName}` }); await loadAll(); reload(); } catch (e) { toast(e.message, 'error'); } }
  });
}

// ---------- employee skill card ----------
function card(pane) {
  const depts = opts('departments', { plantId: activePlant() });
  pane.innerHTML = `<div class="d-flex flex-wrap gap-2 mb-3 align-items-center no-print"><select id="cd" class="form-select form-select-sm w-auto"><option value="">All departments</option>${depts.map(o => `<option value="${o.v}">${esc(o.l)}</option>`).join('')}</select>
    <select id="ce" class="form-select form-select-sm w-auto" style="min-width:260px"></select><span class="small text-muted">One-page competency card per employee – print it for the shop-floor skill board or download as PDF.</span></div><div id="cb"></div>`;
  const fill = () => { const dd = $('#cd', pane).value, es = D.emps.filter(e => !dd || e.departmentId === dd).sort((a, b) => a.name.localeCompare(b.name)); $('#ce', pane).innerHTML = '<option value="">Select employee…</option>' + es.map(e => `<option value="${e.id}">${esc(e.code)} – ${esc(e.name)}</option>`).join(''); $('#cb', pane).innerHTML = ''; };
  const show = async id => {
    const e = D.emps.find(x => x.id === id); if (!e) { $('#cb', pane).innerHTML = ''; return; }
    $('#cb', pane).innerHTML = '<div class="text-muted py-4 text-center">Loading…</div>';
    try { mountCard($('#cb', pane), e, await loadCard(e)); } catch (err) { $('#cb', pane).innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`; }
  };
  $('#cd', pane).onchange = fill; $('#ce', pane).onchange = ev => show(ev.target.value); fill();
  const pre = sessionStorage.getItem('skillCardEmp'); if (pre) { sessionStorage.removeItem('skillCardEmp'); const e = D.emps.find(x => x.id === pre); if (e) { $('#ce', pane).value = pre; show(pre); } }
}
