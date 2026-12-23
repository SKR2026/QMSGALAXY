// Training effectiveness: pre/post comparison across competency, defects, rejection, errors, safety, job performance
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, activePlant, myPlant, isSuper, nm, headDept } from '../state.js';
import { list, getOne, general } from '../data.js';
import { $, esc, toast, badge, fmtDate, openForm, tableView, btn } from '../ui.js';
import { save, batchWrite, listBy } from '../data.js';
import { openExtFeedback, openEffSheet, printExtFeedback, printEffSheet, pendingExternal, furtherCell, feedbackState, feedbackDeadline, dtLabel, sheetDue, sheetState, sheetLate, avgScore, employeeByCode, empFields, addDaysISO, EFF_DAYS } from '../lib/trg.js';
import { state } from '../state.js';
import { EFF_AREAS, improvement, effectivenessVerdict, today, addDays } from '../calc.js';

let chart = null, plans = [], due = [];
export const destroy = () => { chart?.destroy(); chart = null; };
const P = v => v?.plantId || activePlant() || myPlant();
const num = (b, a, label, step) => [{ key: b, label: `${label} – before`, type: 'number', step: step || 'any', col: 3 }, { key: a, label: `${label} – after`, type: 'number', step: step || 'any', col: 3 }];

const fields = () => [
  plantField(),
  { key: 'planId', label: 'Training plan (optional)', type: 'select', dependsOn: 'plantId', options: v => plans.filter(p => p.plantId === P(v)).map(p => ({ v: p.id, l: `${p.trainingId || ''} ${p.title}` })) },
  { key: 'moduleName', label: 'Training / topic reviewed', required: true },
  { key: 'employeeCode', label: 'Employee code (blank = group-level review)', col: 4 }, { key: 'reviewDate', label: 'Review date', type: 'date', required: true, col: 4 },
  { key: 'improvementArea', label: 'Identified improvement area', col: 4 },
  ...num('preLevel', 'postLevel', 'Competency level (0-5)'), ...num('preScore', 'postScore', 'Assessment score %'),
  ...num('custDefBefore', 'custDefAfter', 'Customer defects (qty)'), ...num('intRejBefore', 'intRejAfter', 'Internal rejection (qty / %)'),
  ...num('errBefore', 'errAfter', 'Process-related errors'), ...num('safetyBefore', 'safetyAfter', 'Safety awareness score'), ...num('perfBefore', 'perfAfter', 'Job performance score'),
  { key: 'trainerRemarks', label: 'Trainer remarks', type: 'textarea', col: 6 }, { key: 'deptHeadRemarks', label: 'Department Head remarks', type: 'textarea', col: 6 },
  { key: 'evidence', label: 'Supporting evidence', type: 'file', folder: 'effectiveness', col: 12 }
];

async function renderMetrics(root) {
  plans = await list('trainingPlans');
  root.innerHTML = `<div class="row g-3 mb-3"><div class="col-lg-7"><div class="panel"><h6>Average improvement by area (all reviews shown)</h6><div class="chart-box"><canvas id="ec"></canvas></div></div></div>
    <div class="col-lg-5"><div class="panel"><h6>Effectiveness reviews due (${general().effectivenessReviewDays} days after completion)</h6><div id="due" class="small" style="max-height:260px;overflow:auto"></div></div></div></div><div id="et"></div>`;
  const loadDue = async () => {
    const [asg, revs] = await Promise.all([list('trainingAssignments'), list('effectivenessReviews')]), cut = addDays(today(), -general().effectivenessReviewDays), seen = new Set(revs.map(r => r.assignmentId).filter(Boolean));
    due = asg.filter(a => a.status === 'Completed' && a.type !== 'learning' && a.completedDate && a.completedDate <= cut && !seen.has(a.id));
    const by = new Map(); due.forEach(a => { const k = a.moduleId || a.moduleName; if (!by.has(k)) by.set(k, { name: a.moduleName, n: 0 }); by.get(k).n++; });
    $('#due', root).innerHTML = by.size ? `<table class="table table-sm mb-0">${[...by.values()].sort((a, b) => b.n - a.n).slice(0, 12).map(x => `<tr><td>${esc(x.name)}</td><td class="text-end"><span class="badge text-bg-warning">${x.n} employee(s)</span></td></tr>`).join('')}</table>` : '<span class="text-muted">No reviews pending 🎉</span>';
  };
  loadDue();
  const draw = rows => {
    const lbl = EFF_AREAS.map(a => a.label), data = EFF_AREAS.map(a => { const v = rows.map(r => improvement(r, a)).filter(x => x !== null); return v.length ? Math.round(10 * v.reduce((s, x) => s + x, 0) / v.length) / 10 : 0; });
    chart?.destroy(); chart = new Chart($('#ec', root), { type: 'bar', data: { labels: lbl, datasets: [{ label: 'Avg improvement %', data, backgroundColor: data.map(v => v >= 0 ? '#2f80ed' : '#eb5757') }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: '% improvement' } } } } });
  };
  crudPage($('#et', root), { dateKey: 'reviewDate',
    collection: 'effectivenessReviews', title: 'Effectiveness reviews', single: 'effectiveness review', write: canWrite('effectiveness'), formSize: 'xl', exportName: 'training_effectiveness', fields,
    defaults: { reviewDate: today() },
    load: async () => { const r = (await list('effectivenessReviews')).sort((a, b) => (b.reviewDate || '').localeCompare(a.reviewDate || '')); draw(r); return r; },
    columns: [plantCol(), { label: 'Date', render: r => fmtDate(r.reviewDate), exp: r => r.reviewDate }, { key: 'moduleName', label: 'Training' }, { key: 'employeeName', label: 'Employee' }, { key: 'improvementArea', label: 'Improvement area' },
      ...EFF_AREAS.map(a => ({ label: a.label.split(' ')[0], render: r => { const v = improvement(r, a); return v == null ? '<span class="text-muted">–</span>' : `<span class="${v >= 0 ? 'text-success' : 'text-danger'}">${v > 0 ? '+' : ''}${v}%</span>`; }, exp: r => improvement(r, a) ?? '' })),
      { label: 'Avg', render: r => r.avgImprovement == null ? '' : r.avgImprovement + '%', exp: r => r.avgImprovement }, { label: 'Verdict', render: r => badge(r.verdict), exp: r => r.verdict }],
    filters: [{ key: 'verdict', label: 'Verdict', options: ['Effective', 'Partially Effective', 'Not Effective', 'Not Measured'] }],
    beforeSave: async d => {
      const plant = P(d); d.plantId = isSuper() ? d.plantId : myPlant();
      if (d.employeeCode) { const e = await getOne('employees', `${d.plantId}__${String(d.employeeCode).toUpperCase()}`); if (!e) throw new Error('Employee code not found in this plant.'); if (headDept() && e.departmentId !== headDept()) throw new Error('This employee is not in your department.'); Object.assign(d, { employeeId: e.id, employeeName: e.name, departmentId: e.departmentId, employeeCode: e.code }); }
      const v = effectivenessVerdict(d, general().effectivenessThresholdPct); d.avgImprovement = v.avg; d.verdict = v.verdict; return d;
    },
    label: r => r.moduleName
  });
}

// ================= tabs: external training feedback · effectiveness sheets · metric reviews =================
let tab = 'ext';
const myDept = () => (state.profile?.role === 'deptHead' && state.profile.departmentId) || '';
const scoped = rows => (myDept() ? rows.filter(r => !r.departmentId || r.departmentId === myDept()) : rows);
const kpi = (l, v, c = '') => `<div class="col-6 col-md-3"><div class="kpi ${c}"><div class="v">${v}</div><div class="l">${l}</div></div></div>`;

export async function render(root) {
  root.innerHTML = `<ul class="nav nav-pills mb-3" id="et-tabs">${[['ext', 'External training feedback'], ['sheets', 'Effectiveness sheets'], ['metrics', 'Metric reviews']].map(([k, l]) => `<li class="nav-item"><a href="#" class="nav-link ${k === tab ? 'active' : ''}" data-t="${k}">${l}</a></li>`).join('')}</ul><div id="et-pane"></div>`;
  const show = async k => { destroy(); tab = k; root.querySelectorAll('#et-tabs .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === k)); const pane = $('#et-pane', root); pane.innerHTML = '<div class="text-center text-muted py-5">Loading…</div>'; try { await ({ sheets: renderSheets, ext: renderExt, metrics: renderMetrics })[k](pane); } catch (e) { console.error(e); pane.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; } };
  $('#et-tabs', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  show(tab);
}

async function renderSheets(pane) {
  const write = canWrite('effectiveness');
  let rows = scoped(await list('effectivenessSheets')).sort((a, b) => sheetDue(a).localeCompare(sheetDue(b)));
  const cnt = f => rows.filter(f).length, od = cnt(r => sheetState(r) === 'Overdue');
  pane.innerHTML = `<div class="row g-2 mb-3">${kpi('Awaiting trainee', cnt(r => r.status === 'Pending'))}${kpi('Awaiting HOD rating', cnt(r => r.status === 'Trainee Submitted'), cnt(r => r.status === 'Trainee Submitted') ? 'bad' : '')}${kpi('Overdue (past 90 days)', od, od ? 'bad' : 'good')}${kpi('Inadequate (avg < 2.0)', cnt(r => r.adequate === false), cnt(r => r.adequate === false) ? 'bad' : 'good')}</div>
    <div class="d-flex flex-wrap gap-2 align-items-center mb-2"><h5 class="me-auto mb-0">Training effectiveness sheets <small class="text-muted fs-6">– due ${EFF_DAYS} days after training</small></h5>
      <select id="sf" class="form-select form-select-sm w-auto"><option value="">Status: All</option>${['Pending', 'Overdue', 'Trainee Submitted', 'HOD Rated', 'Closed'].map(s => `<option>${s}</option>`).join('')}</select>
      ${write ? '<button class="btn btn-sm btn-outline-secondary" id="gen"><i class="bi bi-magic"></i> Create for completed trainings</button><button class="btn btn-sm btn-primary" id="new"><i class="bi bi-plus-lg"></i> New sheet</button>' : ''}</div><div id="stbl"></div>`;
  const draw = () => { const f = $('#sf', pane).value, view = rows.filter(r => !f || sheetState(r) === f || r.status === f);
    tableView($('#stbl', pane), { rows: view, pageSize: 20, empty: 'No effectiveness sheets yet. They are created automatically when an external training feedback form is submitted, or use the buttons above.',
      cols: [{ label: 'Employee', render: r => `${esc(r.employeeName)} <small class="text-muted">${esc(r.employeeCode)}</small>` }, { label: 'Topic', render: r => esc(r.topic) }, { label: 'Source', render: r => esc(r.source) }, { label: 'Trained on', render: r => fmtDate(r.trainingDate) }, { label: 'Due', render: r => fmtDate(sheetDue(r)) },
        { label: 'Status', render: r => badge(sheetState(r)) + (sheetLate(r) ? ' <span class="badge text-bg-danger">Late</span>' : '') }, { label: 'Avg', render: r => r.avg == null ? '' : `${r.avg} ${r.adequate ? '' : '<span class="badge text-bg-danger">Inadequate</span>'}` }],
      actions: () => btn('open', 'eye', 'Open') + ' ' + btn('print', 'printer', 'Print'), onAction: (a, r) => a === 'print' ? printEffSheet(r) : openEffSheet({ rec: r, onSaved: () => renderSheets(pane) }) }); };
  $('#sf', pane).onchange = draw; draw();
  $('#new', pane)?.addEventListener('click', () => openForm({ title: 'New effectiveness sheet', size: 'md', values: { source: 'Internal', trainingDate: today() },
    fields: [{ key: 'employeeCode', label: 'Employee code', required: true, col: 6 }, { key: 'source', label: 'Source', type: 'select', options: ['Internal', 'External'], required: true, col: 6 }, { key: 'topic', label: 'Topic', required: true, col: 12 }, { key: 'faculty', label: 'Faculty', col: 6 }, { key: 'trainingDate', label: 'Date of training', type: 'date', required: true, col: 6, help: `Due date = ${EFF_DAYS} days after this date` }],
    onSubmit: async v => { const e = await employeeByCode(v.employeeCode); await save('effectivenessSheets', null, { ...empFields(e), topic: v.topic, faculty: v.faculty || '', trainingDate: v.trainingDate, dueDate: addDaysISO(v.trainingDate, EFF_DAYS), source: v.source, status: 'Pending' }, { label: v.topic }); toast('Sheet created'); renderSheets(pane); } }));
  $('#gen', pane)?.addEventListener('click', async ev => {
    ev.target.disabled = true;
    try {
      const [asg, plansL] = await Promise.all([list('trainingAssignments'), list('trainingPlans')]), pm = new Map(plansL.map(p => [p.id, p])), cut = addDaysISO(today(), -EFF_DAYS);
      const have = new Set(rows.map(r => `${r.employeeId}|${String(r.topic).toLowerCase()}|${r.trainingDate}`)), ops = [];
      scoped(asg).filter(a => a.status === 'Completed' && a.type !== 'learning' && a.completedDate && a.completedDate >= cut).forEach(a => {
        const k = `${a.employeeId}|${String(a.moduleName).toLowerCase()}|${a.completedDate}`; if (have.has(k)) return; have.add(k);
        const p = pm.get(a.planId);
        ops.push({ col: 'effectivenessSheets', id: `eff_a_${a.id}`, data: { plantId: a.plantId, employeeId: a.employeeId, employeeCode: a.employeeCode, employeeName: a.employeeName, departmentId: a.departmentId || '', topic: a.moduleName, faculty: p?.trainerName || '', trainingDate: a.completedDate, dueDate: addDaysISO(a.completedDate, EFF_DAYS), source: p?.trainingType === 'External' ? 'External' : 'Internal', status: 'Pending', assignmentId: a.id } });
      });
      if (!ops.length) toast('Every training completed in the last 90 days already has a sheet.', 'info'); else { await batchWrite(ops); toast(`${ops.length} sheet(s) created`); renderSheets(pane); }
    } catch (e) { toast(e.message, 'error'); } finally { ev.target.disabled = false; }
  });
}

async function renderExt(pane) {
  const write = canWrite('effectiveness');
  const [fbs0, asg, plansL] = await Promise.all([list('externalFeedback'), list('trainingAssignments'), list('trainingPlans')]), fbs = scoped(fbs0).sort((a, b) => (b.trainingDate || '').localeCompare(a.trainingDate || ''));
  const pend = pendingExternal(scoped(asg), plansL, fbs0), late = pend.filter(x => new Date() > x.deadline);
  pane.innerHTML = `<div class="row g-2 mb-3">${kpi('Submitted', fbs.length)}${kpi('Submitted late (after 24 h)', fbs.filter(f => feedbackState(f) === 'Submitted late').length, fbs.some(f => feedbackState(f) === 'Submitted late') ? 'bad' : 'good')}${kpi('Not yet submitted', pend.length)}${kpi('Overdue (24 h passed)', late.length, late.length ? 'bad' : 'good')}</div>
    ${pend.length ? `<div class="panel mb-3"><h6>External trainings without a feedback form</h6><div id="ptbl"></div></div>` : ''}
    <div class="d-flex align-items-center mb-2"><h5 class="me-auto mb-0">External training feedback forms <small class="text-muted fs-6">– to be submitted within 24 hours</small></h5>${write ? '<button class="btn btn-sm btn-primary" id="nf"><i class="bi bi-plus-lg"></i> New feedback (on behalf)</button>' : ''}</div><div id="ftbl"></div>`;
  const reload = () => renderExt(pane), signed = s => s ? '<i class="bi bi-check-circle-fill text-success"></i>' : '<i class="bi bi-dash-circle text-muted"></i>';
  if (pend.length) tableView($('#ptbl', pane), { rows: pend, pageSize: 8, cols: [{ label: 'Employee', render: x => `${esc(x.a.employeeName)} <small class="text-muted">${esc(x.a.employeeCode)}</small>` }, { label: 'Training', render: x => esc(x.plan.title) }, { label: 'Trained on', render: x => fmtDate(x.trainingDate) }, { label: 'Deadline', render: x => esc(dtLabel(x.deadline)) }, { label: 'State', render: x => badge(new Date() > x.deadline ? 'Overdue' : 'Due') }],
    actions: () => write ? btn('fill', 'pencil-square', 'Fill on behalf', 'outline-primary') : '', onAction: async (a, x) => { try { openExtFeedback({ emp: await employeeByCode(x.a.employeeCode), prefill: x.prefill, onSaved: reload }); } catch (e) { toast(e.message, 'error'); } } });
  tableView($('#ftbl', pane), { rows: fbs, pageSize: 20, empty: 'No external training feedback forms yet.',
    cols: [{ label: 'Employee', render: r => `${esc(r.employeeName)} <small class="text-muted">${esc(r.employeeCode)}</small>` }, { label: 'Topic', render: r => esc(r.topic) }, { label: 'Agency', render: r => esc(r.agency) }, { label: 'Trained on', render: r => fmtDate(r.trainingDate) }, { label: 'Submitted', render: r => esc(dtLabel(new Date(r.submittedAt))) },
      { label: '24 h', render: r => badge(feedbackState(r) === 'Submitted late' ? 'Late' : 'On time') }, { label: 'Further training', render: furtherCell }, { label: 'HOD / QMS / Exec', render: r => `${signed(r.hodSign)} ${signed(r.qmsSign)} ${signed(r.execSign)}` }],
    actions: () => btn('open', 'eye', 'Open / sign') + ' ' + btn('print', 'printer', 'Print'), onAction: (a, r) => a === 'print' ? printExtFeedback(r) : openExtFeedback({ rec: r, onSaved: reload }) });
  $('#nf', pane)?.addEventListener('click', () => openForm({ title: 'External training feedback – employee', size: 'sm', fields: [{ key: 'employeeCode', label: 'Employee code', required: true, col: 12 }],
    onSubmit: async v => { const e = await employeeByCode(v.employeeCode); setTimeout(() => openExtFeedback({ emp: e, onSaved: reload }), 450); } }));
}
