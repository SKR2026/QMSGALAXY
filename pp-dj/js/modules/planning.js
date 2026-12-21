// Training Planning & execution: plans, assignment of employees, attendance, completion, plan-vs-actual
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, role, isSuper, myPlant, activePlant, plantName } from '../state.js';
import { list, listBy, batchWrite, save, callFn } from '../data.js';
import { $, esc, openForm, openModal, toast, badge, fmtDate } from '../ui.js';
import { today, pct } from '../calc.js';
import { assignWizard } from '../lib/assign.js';
import { showAttQr } from '../examqr.js';
import { printAttendanceSheet } from '../lib/trg.js';

const STATUS = ['Planned', 'Scheduled', 'In Progress', 'Completed', 'Postponed', 'Cancelled'];
const TYPES = ['Classroom', 'On-the-Job', 'Practical / Shop-floor', 'Online / Video', 'Workshop', 'External'];
const METHODS = ['Lecture', 'Demonstration', 'Hands-on', 'Video', 'Simulation', 'Case study'];
const P = v => v?.plantId || activePlant() || myPlant();
const newId = () => 'TP-' + new Date().toISOString().slice(2, 7).replace('-', '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();

const fields = ex => [
  plantField(),
  { key: 'trainingId', label: 'Training ID', readonly: true, col: 3, help: 'Auto-generated' },
  { key: 'title', label: 'Training Title', required: true, col: 9 },
  { key: 'categoryId', label: 'Training Category', type: 'select', required: true, options: () => opts('trainingCategories') },
  { key: 'moduleId', label: 'Training Module (optional)', type: 'select', options: () => opts('trainingModules').filter(m => !ref.byId.trainingModules[m.v]?.newJoinerApplies) },
  { key: 'departmentId', label: 'Department', type: 'select', dependsOn: 'plantId', options: v => opts('departments', { plantId: P(v) }), col: 4 },
  { key: 'sectionId', label: 'Section', type: 'select', dependsOn: 'departmentId', options: v => opts('sections', { plantId: P(v), filter: s => s.departmentId === v.departmentId }), col: 4 },
  { key: 'trainingType', label: 'Training Type', type: 'select', options: TYPES, col: 4 },
  { key: 'objective', label: 'Training Objective', type: 'textarea', col: 12 },
  { key: 'plannedDate', label: 'Planned Date', type: 'date', required: true, col: 3 }, { key: 'plannedDuration', label: 'Planned Duration (hrs)', type: 'number', min: 0, step: '0.25', col: 3 },
  { key: 'actualDate', label: 'Actual Date', type: 'date', col: 3 }, { key: 'actualDuration', label: 'Actual Duration (hrs)', type: 'number', min: 0, step: '0.25', col: 3 },
  { key: 'trainerName', label: 'Trainer Name', col: 4 }, { key: 'targetCount', label: 'Target Employees', type: 'number', min: 0, col: 4 },
  { key: 'numTrained', label: 'Employees Trained', type: 'number', min: 0, col: 4, help: 'Updated automatically when training is completed' },
  { key: 'method', label: 'Training Method', type: 'select', options: METHODS, col: 4 }, { key: 'material', label: 'Training Material', col: 4 },
  { key: 'assessmentRequired', label: 'Assessment required', type: 'checkbox', col: 2 }, { key: 'status', label: 'Status', type: 'select', required: true, options: ex?.status === 'Proposed' ? [...STATUS, 'Proposed'] : STATUS, col: 2 },
  { key: 'remarks', label: 'Remarks', type: 'textarea', col: 12 }
];

export async function render(root) {
  const write = canWrite('planning'), head = role() === 'deptHead';
  root.innerHTML = '<div id="psum" class="row g-2 mb-3"></div><div id="ptbl"></div>';
  const summary = rows => {
    const live = rows.filter(r => r.status !== 'Cancelled'), done = live.filter(r => r.status === 'Completed'), late = live.filter(r => r.status !== 'Completed' && r.plannedDate < today());
    const card = (l, v, c = '') => `<div class="col-6 col-md-3"><div class="kpi ${c}"><div class="v">${v}</div><div class="l">${l}</div></div></div>`;
    $('#psum', root).innerHTML = card('Planned', live.length) + card('Completed (actual)', done.length, 'good') + card('Achievement %', pct(done.length, live.length) + '%') + card('Delayed / not done', late.length, late.length ? 'bad' : 'good');
  };
  crudPage($('#ptbl', root), { dateKey: 'plannedDate',
    collection: 'trainingPlans', title: 'Training Plans', single: 'training plan', write, formSize: 'xl', exportName: 'training_plans', pageSize: 20, fields,
    defaults: { status: 'Planned', plannedDate: today(), targetCount: 0, numTrained: 0 },
    load: async () => { const r = (await list('trainingPlans')).sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || '')); summary(r); return r; },
    columns: [plantCol(), { key: 'trainingId', label: 'ID' }, { key: 'title', label: 'Title' }, { key: 'categoryId', label: 'Category', lookup: 'trainingCategories' }, { key: 'departmentId', label: 'Dept', lookup: 'departments' },
      { label: 'Planned', render: r => fmtDate(r.plannedDate), exp: r => r.plannedDate }, { label: 'Actual', render: r => fmtDate(r.actualDate), exp: r => r.actualDate },
      { label: 'Hrs (P/A)', render: r => `${r.plannedDuration ?? '–'} / ${r.actualDuration ?? '–'}`, exp: r => `${r.plannedDuration ?? ''}/${r.actualDuration ?? ''}` },
      { label: 'Trained / Target', render: r => `${r.numTrained ?? 0} / ${r.targetCount ?? 0}`, exp: r => `${r.numTrained ?? 0}/${r.targetCount ?? 0}` }, { key: 'trainerName', label: 'Trainer' },
      { label: 'Status', render: r => badge(r.status !== 'Completed' && r.status !== 'Cancelled' && r.plannedDate < today() ? 'Overdue' : r.status) + (r.status !== 'Completed' && r.status !== 'Cancelled' && r.plannedDate < today() ? ` <small class="text-muted">${r.status}</small>` : ''), exp: r => r.status }],
    filters: [{ key: 'status', label: 'Status', options: [...STATUS, 'Proposed'] }, { key: 'categoryId', label: 'Category', options: () => opts('trainingCategories') }, { key: 'departmentId', label: 'Dept', options: () => opts('departments', { plantId: activePlant() }) }],
    toolbar: head ? [{ id: 'propose', label: 'Propose training', icon: 'lightbulb' }] : [],
    onToolbar: (id, reload) => openForm({ title: 'Propose training requirement', values: { status: 'Proposed', plannedDate: today(), plantId: myPlant() }, fields: fields(null).filter(f => ['title', 'categoryId', 'departmentId', 'sectionId', 'objective', 'plannedDate', 'targetCount', 'remarks'].includes(f.key)),
      onSubmit: async v => { await save('trainingPlans', null, { ...v, status: 'Proposed', trainingId: newId(), departmentId: v.departmentId || '' }); toast('Proposal submitted to Plant Admin'); reload(); } }),
    rowActions: write ? [{ act: 'assign', icon: 'person-plus', title: 'Assign employees' }, { act: 'attend', icon: 'check2-square', title: 'Attendance' }, { act: 'finish', icon: 'flag', title: 'Complete training', cls: 'outline-success', show: r => !['Completed', 'Cancelled'].includes(r.status) }] : [],
    onAction: (act, plan, reload) => act === 'assign' ? assignWizard({ plan, onDone: reload }) : act === 'attend' ? attendance(plan, reload) : finish(plan, reload),
    beforeSave: async d => { if (!d.trainingId) d.trainingId = newId(); return d; }, label: r => r.title
  });
}

async function attendance(plan, reload) {
  const asg = await listBy('trainingAssignments', 'planId', plan.id), att = new Map((await listBy('trainingAttendance', 'planId', plan.id)).map(a => [a.employeeId, a]));
  if (!asg.length) return toast('Assign employees to this training first', 'warning');
  const m = openModal(`Attendance – ${plan.title}`, `<div class="mb-2"><label class="form-label small">Session date</label><input type="date" id="at-d" class="form-control form-control-sm w-auto" value="${plan.actualDate || plan.plannedDate || today()}"></div>
    <table class="table table-sm"><thead><tr><th>Present</th><th>Code</th><th>Employee</th><th>Status</th><th>Feedback rating</th></tr></thead><tbody>${asg.map(a => { const t = att.get(a.employeeId); return `<tr><td><input type="checkbox" data-a="${a.id}" ${t?.present ? 'checked' : ''}></td><td>${esc(a.employeeCode)}</td><td>${esc(a.employeeName)}</td><td>${badge(a.status)}</td><td>${t?.rating ? `<b>${t.rating}</b>${t.rating <= 2 ? ' <span class="badge text-bg-warning">retraining</span>' : ''}${t.via === 'QR' ? ' <i class="bi bi-qr-code" title="Signed by QR"></i>' : ''}` : '<span class="text-muted">–</span>'}</td></tr>`; }).join('')}</tbody></table>`,
    { size: 'lg', footer: '<button class="btn btn-outline-dark me-auto" id="at-q"><i class="bi bi-qr-code"></i> QR for trainees</button><button class="btn btn-outline-secondary" id="at-p"><i class="bi bi-printer"></i> Print sheet (TRG-F-04)</button><button class="btn btn-light" data-bs-dismiss="modal">Close</button><button class="btn btn-primary" id="at-s">Save attendance</button>' });
  $('#at-q', m.el).onclick = () => showAttQr(plan);
  $('#at-p', m.el).onclick = () => printAttendanceSheet(plan, asg, att);
  $('#at-s', m.el).onclick = async () => {
    const date = $('#at-d', m.el).value, ops = [];
    asg.forEach(a => {
      const present = $(`[data-a="${a.id}"]`, m.el).checked;
      ops.push({ col: 'trainingAttendance', id: `${plan.id}__${a.employeeId}`, merge: true, data: { plantId: plan.plantId, planId: plan.id, assignmentId: a.id, employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, present, date } });
      if (present && a.status === 'Pending') ops.push({ col: 'trainingAssignments', id: a.id, merge: true, data: { status: 'In Progress', startedDate: date } });
    });
    try { await batchWrite(ops); toast('Attendance saved'); m.close(); reload(); } catch (e) { toast(e.message, 'error'); }
  };
}

function finish(plan, reload) {
  openForm({
    title: `Complete training – ${plan.title}`, size: 'md', submitLabel: 'Complete', values: { actualDate: today(), actualDuration: plan.plannedDuration },
    fields: [{ key: 'actualDate', label: 'Actual date', type: 'date', required: true, col: 6 }, { key: 'actualDuration', label: 'Actual duration (hrs)', type: 'number', required: true, col: 6 }, { key: 'remarks', label: 'Remarks', type: 'textarea', col: 12, help: 'Employees marked present are completed (or moved to assessment if the module needs one). Absentees stay pending.' }],
    onSubmit: async v => {
      const [asg, att] = await Promise.all([listBy('trainingAssignments', 'planId', plan.id), listBy('trainingAttendance', 'planId', plan.id)]);
      const present = new Set(att.filter(a => a.present).map(a => a.employeeId)), pres = asg.filter(a => present.has(a.employeeId) && a.status !== 'Completed');
      const needAssess = pres.filter(a => plan.assessmentRequired || a.assessmentRequired), direct = pres.filter(a => !needAssess.includes(a));
      if (direct.length) await callFn('completeAssignments', { ids: direct.map(a => a.id), completedDate: v.actualDate });
      if (needAssess.length) await batchWrite(needAssess.map(a => ({ col: 'trainingAssignments', id: a.id, merge: true, data: { status: 'Assessment Pending' } })));
      await save('trainingPlans', plan.id, { status: 'Completed', actualDate: v.actualDate, actualDuration: v.actualDuration, numTrained: present.size, remarks: v.remarks || plan.remarks || '' }, { label: plan.title });
      toast(`Training completed – ${present.size} attended`); reload();
    }
  });
}
