// Reports: 18 standard reports, common filters, Excel / PDF / print export
import { ref, state, isSuper, opts, nm, plantName, plantOpts, activePlant, levelName, levelLabel, periodYear } from '../state.js';
import { list } from '../data.js';
import { $, esc, tableView, spinner, toast } from '../ui.js';
import { today, pct, sum, inPeriod, isOpen, isOverdue, isPending, groupBy, skillCells, defectImplemented, MONTHS, monthKeys, EFF_AREAS, improvement } from '../calc.js';
import { toExcel, toPDF, printElement } from '../exporter.js';

const C = (label, fn) => ({ label, render: r => esc(fn(r)), exp: fn });
const PL = isSuper;
const plantC = () => PL() ? [C('Plant', r => plantName(r.plantId))] : [];
const dept = r => nm('departments', r.departmentId), cat = r => nm('trainingCategories', r.categoryId);
const st = a => isOverdue(a) ? 'Overdue' : a.status;
const NEED = { employees: 'employees', asg: 'trainingAssignments', plans: 'trainingPlans', results: 'assessmentResults', certs: 'certificates', rev: 'effectivenessReviews', comp: 'competencyRecords', def: 'defectLearning', mp: 'manpowerPlanning', abs: 'absenteeismRecords', attr: 'attritionRecords', vol: 'productionVolume' };
const asgBase = D => D.asg.filter(a => a.type !== 'learning');
const asgCols = () => [...plantC(), C('Code', r => r.employeeCode), C('Employee', r => r.employeeName), C('Department', dept), C('Training', r => r.moduleName), C('Type', r => r.type), C('Category', cat), C('Due', r => r.dueDate), C('Completed', r => r.completedDate || ''), C('Score %', r => r.lastScore ?? ''), C('Status', st)];
function agg(rows, keyFn, labelFn, label) {
  return { cols: [C(label, r => r.k), C('Assigned', r => r.n), C('Completed', r => r.d), C('Pending', r => r.p), C('Overdue', r => r.o), C('Completion %', r => r.pc)],
    rows: [...groupBy(rows.filter(a => a.status !== 'Cancelled'), keyFn).entries()].map(([k, l]) => ({ k: labelFn(k), n: l.length, d: l.filter(a => a.status === 'Completed').length, p: l.filter(a => isPending(a)).length, o: l.filter(a => isOverdue(a)).length, pc: pct(l.filter(a => a.status === 'Completed').length, l.length) })) };
}

import { groupOf } from '../lib/qualify.js';
// each report: needs[] datasets, date field(s) used for Month/Year filter, build(D, F) → {cols, rows}
const REPORTS = [
  { name: '1. Employee-wise Training History', needs: ['asg'], date: 'dueDate', build: D => ({ cols: asgCols(), rows: asgBase(D).sort((a, b) => (a.employeeCode || '').localeCompare(b.employeeCode) || (a.dueDate || '').localeCompare(b.dueDate)) }) },
  { name: '2. New Joiner Training Report', needs: ['employees', 'asg'], date: null, build: (D, F) => {
    const by = groupBy(D.asg.filter(a => a.type === 'newJoiner'), a => a.employeeId), S = k => l => { const s = l.filter(a => a.stage === k); return s.length ? pct(s.filter(a => a.status === 'Completed').length, s.length) : ''; };
    const rows = D.employees.filter(e => by.has(e.id) && (!F.year || inPeriod(e.doj, F.year, F.month))).map(e => { const l = by.get(e.id); const assoc = groupOf(e.category, ref.masters, general().operatorKeyword) === 'Associate', st = assoc ? l : [];     // S1–S4 are for Associates only
      return { ...e, S1: S('S1')(st), S2: S('S2')(st), S3: S('S3')(st), S4: S('S4')(st), all: pct(l.filter(a => a.status === 'Completed').length, l.length), pend: l.filter(a => isPending(a)).length, over: l.filter(a => isOverdue(a)).length }; });
    return { cols: [...plantC(), C('Code', r => r.code), C('Name', r => r.name), C('Department', dept), C('DOJ', r => r.doj), C('Induction %', r => r.S1), C('Departmental %', r => r.S2), C('OJT %', r => r.S3), C('Final %', r => r.S4), C('Overall %', r => r.all), C('Pending', r => r.pend), C('Overdue', r => r.over), C('Final status', r => r.all >= 100 ? 'Completed' : r.over ? 'Overdue' : 'In Progress')], rows };
  } },
  { name: '3. Existing Employee Training Report', needs: ['asg'], date: 'dueDate', build: D => ({ cols: asgCols(), rows: asgBase(D).filter(a => a.type !== 'newJoiner') }) },
  { name: '4. Monthly Training Plan vs Actual', needs: ['plans'], date: 'plannedDate', build: D => ({ cols: [...plantC(), C('ID', r => r.trainingId), C('Title', r => r.title), C('Category', cat), C('Dept', dept), C('Planned date', r => r.plannedDate), C('Actual date', r => r.actualDate || ''), C('Delay (days)', r => r.actualDate ? Math.round((new Date(r.actualDate) - new Date(r.plannedDate)) / 864e5) : (r.plannedDate < today() && r.status !== 'Cancelled' ? Math.round((new Date(today()) - new Date(r.plannedDate)) / 864e5) : '')), C('Planned hrs', r => r.plannedDuration ?? ''), C('Actual hrs', r => r.actualDuration ?? ''), C('Target', r => r.targetCount ?? ''), C('Trained', r => r.numTrained ?? ''), C('Status', r => r.status)], rows: D.plans.filter(p => p.status !== 'Proposed') }) },
  { name: '5. Annual Training Plan vs Actual', needs: ['plans'], date: null, build: (D, F) => { const y = F.year || periodYear(), pl = D.plans.filter(p => (p.plannedDate || '').startsWith(y) && !['Cancelled', 'Proposed'].includes(p.status));
    return { cols: [C('Month', r => r.m), C('Planned', r => r.pl), C('Completed', r => r.cm), C('Achievement %', r => r.ac), C('Planned hrs', r => r.ph), C('Actual hrs', r => r.ah), C('Target employees', r => r.tg), C('Trained', r => r.tr)],
      rows: monthKeys(y).map((k, i) => { const l = pl.filter(p => p.plannedDate.startsWith(k)); return { m: `${MONTHS[i]} ${y}`, pl: l.length, cm: l.filter(p => p.status === 'Completed').length, ac: pct(l.filter(p => p.status === 'Completed').length, l.length), ph: sum(l, 'plannedDuration'), ah: sum(l, 'actualDuration'), tg: sum(l, 'targetCount'), tr: sum(l, 'numTrained') }; }) }; } },
  { name: '6. Department-wise Training Status', needs: ['asg'], date: 'dueDate', build: D => agg(asgBase(D), a => (isSuper() ? a.plantId + '|' : '') + a.departmentId, k => (isSuper() ? plantName(k.split('|')[0]) + ' – ' + nm('departments', k.split('|')[1]) : nm('departments', k)), 'Department') },
  { name: '7. Plant-wise Training Status', needs: ['asg'], date: 'dueDate', build: D => agg(asgBase(D), a => a.plantId, plantName, 'Plant') },
  { name: '8. Employee Skill Matrix', needs: ['employees', 'skills', 'comp'], date: null, build: (D, F) => {
    const sk = D.skills.filter(s => s.active !== false && (!F.dept || !s.departmentId || s.departmentId === F.dept)), emps = D.employees.filter(e => e.status === 'Active'), cells = new Map(skillCells(emps, sk, D.comp).map(c => [c.employee.id + '|' + c.skill.id, c]));
    return { cols: [...plantC(), C('Code', r => r.code), C('Employee', r => r.name), C('Department', dept), ...sk.map(s => C(`${s.name} (req ${levelLabel(s.requiredLevel ?? 3)})`, r => { const c = cells.get(r.id + '|' + s.id); return c ? levelLabel(c.actual) : ''; }))], rows: emps };
  } },
  { name: '9. Skill Gap Analysis', needs: ['employees', 'skills', 'comp'], date: null, build: D => ({ cols: [...plantC(), C('Code', r => r.employee.code), C('Employee', r => r.employee.name), C('Department', r => nm('departments', r.employee.departmentId)), C('Skill', r => r.skill.name), C('Required', r => levelLabel(r.required)), C('Actual', r => levelLabel(r.actual)), C('Gap', r => r.gap), C('Linked training', r => nm('trainingModules', r.skill.moduleId))],
    rows: skillCells(D.employees, D.skills, D.comp).filter(c => c.gap > 0).map(c => ({ ...c, plantId: c.employee.plantId, departmentId: c.employee.departmentId, sectionId: c.employee.sectionId, employeeId: c.employee.id })) }) },
  { name: '10. Training Effectiveness Report', needs: ['rev'], date: 'reviewDate', build: D => ({ cols: [...plantC(), C('Date', r => r.reviewDate), C('Training', r => r.moduleName), C('Employee', r => r.employeeName || 'Group'), C('Area', r => r.improvementArea || ''), ...EFF_AREAS.map(a => C(a.label + ' Δ%', r => improvement(r, a) ?? '')), C('Avg Δ%', r => r.avgImprovement ?? ''), C('Verdict', r => r.verdict), C('Trainer remarks', r => r.trainerRemarks || ''), C('Dept head remarks', r => r.deptHeadRemarks || '')], rows: D.rev }) },
  { name: '11. Assessment & Certification Report', needs: ['results', 'certs'], date: 'date', build: D => { const cn = new Map(D.certs.map(c => [c.assignmentId, c])); return { cols: [...plantC(), C('Date', r => r.date), C('Code', r => r.employeeCode), C('Employee', r => r.employeeName), C('Training', r => r.moduleName), C('Method', r => r.method), C('Attempt', r => r.attempt), C('Score', r => `${r.score}/${r.maxScore}`), C('%', r => r.pct), C('Result', r => r.result), C('Assessor', r => r.assessorName || 'System (online)'), C('Certificate', r => { const c = cn.get(r.assignmentId); return c ? `${c.certNo || 'pending'} (${c.status})` : ''; })], rows: D.results }; } },
  { name: '12. Pending Training Report', needs: ['asg'], date: 'dueDate', build: D => ({ cols: asgCols(), rows: asgBase(D).filter(a => isPending(a)) }) },
  { name: '13. Overdue Training Report', needs: ['asg'], date: 'dueDate', build: D => ({ cols: [...asgCols(), C('Days overdue', r => Math.round((new Date(today()) - new Date(r.dueDate)) / 864e5))], rows: asgBase(D).filter(a => isOverdue(a)).sort((a, b) => a.dueDate.localeCompare(b.dueDate)) }) },
  { name: '14. Trainer-wise Training Report', needs: ['plans', 'asg'], date: 'plannedDate', build: D => { const by = groupBy(D.plans.filter(p => p.status !== 'Proposed' && p.trainerName), p => p.trainerName);
    return { cols: [C('Trainer', r => r.k), C('Sessions planned', r => r.n), C('Completed', r => r.d), C('Hours delivered', r => r.h), C('Employees trained', r => r.t), C('Assessments recorded', r => r.a)], rows: [...by.entries()].map(([k, l]) => ({ k, n: l.length, d: l.filter(p => p.status === 'Completed').length, h: sum(l.filter(p => p.status === 'Completed'), 'actualDuration'), t: sum(l, 'numTrained'), a: D.asg.filter(a => a.trainerName === k && a.lastResult).length })) }; } },
  { name: '15. Defect Learning Implementation Report', needs: ['def', 'asg'], date: 'date', build: D => { const by = groupBy(D.asg.filter(a => a.defectId), a => a.defectId); return { cols: [...plantC(), C('Defect ID', r => r.defectId), C('Date', r => r.date), C('Type', r => r.defectType), C('Dept', dept), C('Process', r => r.process || ''), C('Description', r => r.description), C('Learning identified', r => r.learning || ''), C('Employees to train', r => r.employeeIds?.length || 0), C('Trained', r => (by.get(r.id) || []).filter(a => a.status === 'Completed').length), C('Implemented', r => r.learning ? (defectImplemented(r, by) ? 'Yes' : 'No') : 'n/a'), C('Effectiveness', r => r.effectiveness || '')], rows: D.def }; } },
  { name: '16. Operator Availability Report', needs: ['mp'], date: 'month', build: D => ({ cols: [...plantC(), C('Month', r => r.month), C('Level', r => r.level), C('Required', r => r.required ?? 0), C('Available', r => r.available ?? 0), C('Gap', r => (r.available || 0) - (r.required || 0)), C('Availability %', r => pct(r.available, r.required)), C('Buffer req', r => r.bufferRequired ?? 0), C('Buffer avail', r => r.bufferAvailable ?? 0), C('Permanent', r => r.permanent ?? 0), C('Temporary', r => r.temporary ?? 0)], rows: D.mp.sort((a, b) => b.month.localeCompare(a.month)) }) },
  { name: '17. Manpower Planning Report', needs: ['mp', 'vol'], date: 'month', build: D => { const v = new Map(D.vol.map(x => [x.plantId + x.month, x.volume])); return { cols: [...plantC(), C('Month', r => r.month), C('Level', r => r.level), C('Volume', r => v.get(r.plantId + r.month) ?? ''), C('Required', r => r.required ?? 0), C('Available', r => r.available ?? 0), C('Shortage', r => Math.max(0, (r.required || 0) - (r.available || 0))), C('Action planned', r => r.actionPlanned || ''), C('Owner', r => r.actionOwner || ''), C('Target', r => r.actionTarget || ''), C('Action status', r => r.actionStatus || '')], rows: D.mp }; } },
  { name: '18. Attrition & Absenteeism Trends', needs: ['abs', 'attr'], date: 'month', build: D => { const m = new Map(); const get = (p, mo) => { const k = p + '|' + mo; if (!m.has(k)) m.set(k, { plantId: p, month: mo }); return m.get(k); }; D.abs.forEach(a => Object.assign(get(a.plantId, a.month), { ah: a.headcount, wd: a.workingDays, am: a.absentManDays })); D.attr.forEach(a => Object.assign(get(a.plantId, a.month), { th: a.headcount, sp: a.separations }));
    return { cols: [...plantC(), C('Month', r => r.month), C('Headcount (abs.)', r => r.ah ?? ''), C('Absent man-days', r => r.am ?? ''), C('Absenteeism %', r => r.ah ? pct(r.am, r.ah * r.wd) : ''), C('Headcount (attr.)', r => r.th ?? ''), C('Separations', r => r.sp ?? ''), C('Attrition %', r => r.th ? pct(r.sp, r.th) : '')], rows: [...m.values()].sort((a, b) => b.month.localeCompare(a.month)) }; } }
];

export async function render(root) {
  const yrs = []; for (let y = new Date().getFullYear() + 1; y >= new Date().getFullYear() - 4; y--) yrs.push(y);
  const sel = (id, label, os) => `<div class="col-6 col-md-3 col-xl-2"><label class="form-label small mb-0">${label}</label><select id="${id}" class="form-select form-select-sm">${os}</select></div>`;
  const o = (arr, all = 'All') => `<option value="">${all}</option>` + arr.map(x => `<option value="${esc(x.v)}">${esc(x.l)}</option>`).join('');
  root.innerHTML = `<div class="panel mb-3 no-print"><div class="row g-2 align-items-end"><div class="col-md-6 col-xl-4"><label class="form-label small mb-0">Report</label><select id="rp" class="form-select form-select-sm">${REPORTS.map((r, i) => `<option value="${i}">${esc(r.name)}</option>`).join('')}</select></div>
    ${isSuper() ? sel('fp', 'Plant', o(plantOpts())) : ''}${sel('fd', 'Department', o(opts('departments', { plantId: activePlant() })))}${sel('fs', 'Section', o(opts('sections', { plantId: activePlant() })))}${sel('fe', 'Employee (code)', '<option value="">All</option>')}
    ${sel('fm', 'Month', o(MONTHS.map((m, i) => ({ v: i + 1, l: m }))))}${sel('fy', 'Year', o(yrs.map(y => ({ v: y, l: y })), 'All years'))}${sel('fc', 'Training category', o(opts('trainingCategories')))}
    <div class="col-auto"><button class="btn btn-sm btn-primary" id="run"><i class="bi bi-play-fill"></i> Run</button></div></div></div>
    <div id="rhead" class="d-flex gap-2 mb-2 no-print d-none"><span class="me-auto fw-semibold" id="rtitle"></span><button class="btn btn-sm btn-outline-success" id="rx"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" id="rpdf"><i class="bi bi-file-earmark-pdf"></i> PDF</button><button class="btn btn-sm btn-outline-secondary" id="rpr"><i class="bi bi-printer"></i> Print</button></div><div id="rout"></div>`;
  const emps = await list('employees'); $('#fe', root).innerHTML += emps.map(e => `<option value="${e.id}">${esc(e.code)} – ${esc(e.name)}</option>`).join('');
  let out = null, cache = {};
  $('#run', root).onclick = async () => {
    const rep = REPORTS[$('#rp', root).value], F = { plant: $('#fp', root)?.value || '', dept: $('#fd', root).value, sec: $('#fs', root).value, emp: $('#fe', root).value, month: $('#fm', root).value || 'ALL', year: $('#fy', root).value, cat: $('#fc', root).value };
    $('#rout', root).innerHTML = spinner('Building report…');
    try {
      const D = {}; await Promise.all(rep.needs.map(async k => { D[k] = k === 'skills' ? await list('skillMatrices', [], { shared: true }) : await list(NEED[k], [], { shared: ['assessments'].includes(NEED[k]) }); }));
      if (!F.year && F.month !== 'ALL') F.year = String(periodYear());
      const empOk = r => { if (!F.emp) return true; const id = r.employeeId ?? r.employee?.id; return id === undefined ? true : id === F.emp; };
      const ok = r => (!F.plant || !r.plantId || r.plantId === F.plant || r.plantId === 'ALL') && (!F.dept || !r.departmentId || r.departmentId === F.dept) && (!F.sec || !r.sectionId || r.sectionId === F.sec) && empOk(r) && (!F.cat || !r.categoryId || r.categoryId === F.cat);
      for (const k of Object.keys(D)) if (k !== 'skills') D[k] = D[k].filter(r => ok(k === 'employees' ? { ...r, employeeId: r.id } : r));
      if (rep.date && F.year) for (const k of Object.keys(D)) if (k !== 'skills') D[k] = D[k].filter(r => !(rep.date in r) || inPeriod(rep.date === 'month' ? r.month + '-01' : r[rep.date], F.year, F.month));
      out = rep.build(D, F); out.rows = out.rows.filter(r => !F.plant || !r.plantId || r.plantId === F.plant);
      out.title = rep.name.replace(/^\d+\.\s*/, ''); $('#rtitle', root).textContent = `${rep.name} – ${out.rows.length} row(s)`; $('#rhead', root).classList.remove('d-none');
      tableView($('#rout', root), { cols: out.cols, rows: out.rows, pageSize: 30, empty: 'No data for the selected filters.' });
    } catch (e) { $('#rout', root).innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
  };
  const need = () => out || (toast('Run a report first', 'warning'), null);
  const sub = () => `${isSuper() ? (activePlant() ? plantName(activePlant()) : 'All plants') : plantName(activePlant())} · generated ${new Date().toLocaleString()}`;
  $('#rx', root).onclick = () => need() && toExcel(out.title.replace(/\W+/g, '_'), out.cols, out.rows, out.title);
  $('#rpdf', root).onclick = () => need() && toPDF(out.title.replace(/\W+/g, '_'), out.title, out.cols, out.rows, sub());
  $('#rpr', root).onclick = () => need() && printElement($('#rout', root), out.title);
}
