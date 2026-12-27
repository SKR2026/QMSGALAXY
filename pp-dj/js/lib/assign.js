// Shared assignment helpers: assign wizard, progress editor, result recording, completion
import { ref, state, isSuper, activePlant, myPlant, opts, nm, plantOpts, mod, canWrite } from '../state.js';
import { listBy, batchWrite, callFn, save, remove, general } from '../data.js';
import { $, esc, openModal, openForm, toast, badge, fmtDate, confirmBox, btn } from '../ui.js';
import { today, isOverdue, OPEN } from '../calc.js';

export const effStatus = a => (isOverdue(a) ? 'Overdue' : a.status);
export const assignmentCols = () => [
  { key: 'employeeCode', label: 'Code' }, { key: 'employeeName', label: 'Employee' }, { key: 'departmentId', label: 'Dept', lookup: 'departments' },
  { key: 'moduleName', label: 'Training' }, { key: 'stage', label: 'Stage / Step', render: r => esc(r.level ?? r.stage ?? ''), exp: r => r.level ?? r.stage ?? '' }, { label: 'Due', render: r => fmtDate(r.dueDate), exp: r => r.dueDate },
  { label: 'Completed', render: r => fmtDate(r.completedDate), exp: r => r.completedDate }, { label: 'Score', render: r => r.lastScore != null ? r.lastScore + '%' : '', exp: r => r.lastScore },
  { label: 'Tries', render: r => r.attempts || 0, exp: r => r.attempts || 0 }, { label: 'Status', render: r => badge(effStatus(r)), exp: r => effStatus(r) }
];
export const assignmentActions = [
  { act: 'prog', icon: 'pencil-square', title: 'Update progress', show: a => OPEN.includes(a.status) },
  { act: 'assess', icon: 'clipboard2-check', title: 'Record assessment result', show: a => OPEN.includes(a.status) && (mod(a.moduleId)?.assessmentRequired ?? a.assessmentRequired) },
  { act: 'complete', icon: 'check2-circle', title: 'Mark completed', cls: 'outline-success', show: a => OPEN.includes(a.status) && !(mod(a.moduleId)?.assessmentRequired ?? a.assessmentRequired) },
  { act: 'rm', icon: 'trash', title: 'Delete assignment', cls: 'outline-danger', show: a => a.status !== 'Completed' && canWrite('planning') }
];

/** returns true when it handled the action */
export async function handleAssignmentAction(act, a, done) {
  try {
    if (act === 'prog') return progress(a, done);
    if (act === 'assess') return recordResult(a, done);
    if (act === 'complete') {
      if (!(await confirmBox(`Mark "${a.moduleName}" completed for ${a.employeeName}?`, { okLabel: 'Complete', cls: 'success' }))) return true;
      await callFn('completeAssignments', { ids: [a.id], completedDate: today() }); toast('Completed'); done(); return true;
    }
    if (act === 'rm') {
      if (!(await confirmBox(`Delete this assignment (${a.moduleName} – ${a.employeeName})?`))) return true;
      await remove('trainingAssignments', a.id, `${a.employeeCode} ${a.moduleName}`, a.plantId); done(); return true;
    }
  } catch (e) { toast(e.message, 'error'); return true; }
  return false;
}

function progress(a, done) {
  return openForm({
    title: `Update – ${a.moduleName} (${a.employeeName})`, size: 'md', values: a,
    fields: [{ key: 'status', label: 'Status', type: 'select', required: true, options: ['Pending', 'In Progress', 'Assessment Pending', 'Cancelled'], col: 12 },
      { key: 'dueDate', label: 'Due date', type: 'date', required: true, col: 6 }, { key: 'startedDate', label: 'Training start date', type: 'date', col: 6 },
      { key: 'trainerRemarks', label: 'Trainer remarks', type: 'textarea', col: 12 }],
    onSubmit: async v => { await save('trainingAssignments', a.id, { status: v.status, dueDate: v.dueDate, startedDate: v.startedDate || '', trainerRemarks: v.trainerRemarks || '' }, { label: `${a.employeeCode} ${a.moduleName}` }); toast('Updated'); done(); }
  });
}

/** practical / verbal / written / trainer / dept-head evaluation → graded server-side with the module's pass mark */
export function recordResult(a, done) {
  const m = mod(a.moduleId);
  return openForm({
    title: `Record assessment – ${a.moduleName} (${a.employeeName})`, size: 'md', submitLabel: 'Record result',
    values: { method: 'Practical Examination', maxScore: 100 },
    fields: [{ key: 'method', label: 'Method', type: 'select', required: true, options: ['Written Examination', 'Practical Examination', 'Verbal Assessment', 'Trainer Evaluation', 'Department Head Evaluation'], col: 12 },
      { key: 'score', label: 'Score obtained', type: 'number', required: true, min: 0, step: '0.5', col: 6 }, { key: 'maxScore', label: 'Maximum score', type: 'number', required: true, min: 1, col: 6 },
      { key: 'remarks', label: 'Trainer remarks', type: 'textarea', col: 12, help: `Pass mark: ${m?.passPct ?? general().defaultPassPct}% · Max attempts: ${m?.maxAttempts ?? general().maxAttempts} · Attempts used: ${a.attempts || 0}` }],
    onSubmit: async v => {
      const r = await callFn('recordAssessment', { assignmentId: a.id, ...v });
      toast(r.result === 'Pass' ? `Passed (${r.pct}%) – training completed` : `Failed (${r.pct}%) – ${r.status}`, r.result === 'Pass' ? 'success' : 'warning'); done();
    }
  });
}

/** Module <option>s for a plant (plus corporate-shared). Regular modules first; new-joiner (auto-assigned) modules in their own group so they can still be picked manually. */
const modOptions = (plantId, selId) => {
  const ok = x => x.active !== false && (!plantId || !x.plantId || x.plantId === 'ALL' || x.plantId === plantId), o = x => `<option value="${x.id}" ${x.id === selId ? 'selected' : ''}>${esc(x.name)}</option>`;
  const all = ref.trainingModules.filter(ok).sort((a, b) => (a.name || '').localeCompare(b.name || '')), reg = all.filter(x => !x.newJoinerApplies), nj = all.filter(x => x.newJoinerApplies);
  if (!all.length) return '<option value="" disabled>No training modules for this plant – add one in Master Settings → Training Modules</option>';
  return reg.map(o).join('') + (nj.length ? `<optgroup label="New-joiner modules (normally auto-assigned)">${nj.map(o).join('')}</optgroup>` : '');
};

/** Assign training to employees. plan: optional trainingPlan doc → assignments are linked via planId. */
export async function assignWizard({ plan = null, type = 'existing', defaults = {}, onDone = () => { } } = {}) {
  let plantId = plan?.plantId || activePlant() || (isSuper() ? '' : myPlant());
  const catOpts = ref.trainingCategories.filter(c => c.kind !== 'New Joiner');
  const m = openModal(plan ? `Assign employees – ${plan.title}` : 'Assign training', `
    <div class="row g-2 mb-2">
      ${!plantId ? `<div class="col-md-3"><label class="form-label small">Plant</label><select id="aw-plant" class="form-select form-select-sm"><option value="">— select —</option>${plantOpts().map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('')}</select></div>` : ''}
      <div class="col-md-5"><label class="form-label small">Training module ${plan ? '(optional)' : ''} <span class="text-muted" id="aw-modn">(${ref.trainingModules.length} loaded)</span></label><select id="aw-mod" class="form-select form-select-sm"><option value="">${plan ? '— use plan title —' : '— select —'}</option>${modOptions(plantId, plan?.moduleId || defaults.moduleId)}</select></div>
      <div class="col-md-2"><label class="form-label small">Due date</label><input id="aw-due" type="date" class="form-control form-control-sm" value="${plan?.plannedDate || defaults.dueDate || today()}"></div>
      <div class="col-md-2"><label class="form-label small">Department</label><select id="aw-dept" class="form-select form-select-sm"><option value="">All</option></select></div>
    </div>
    <div class="d-flex gap-2 mb-2"><input id="aw-q" class="form-control form-control-sm" placeholder="Search code / name…"><button class="btn btn-sm btn-outline-secondary" id="aw-all">Select all shown</button></div>
    <div id="aw-list" class="border rounded" style="max-height:320px;overflow:auto"></div><div class="small text-muted mt-2" id="aw-cnt"></div>`,
    { size: 'xl', footer: '<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" id="aw-go">Assign</button>' });
  let emps = []; const sel = new Set();
  const draw = () => {
    const q = $('#aw-q', m.el).value.toLowerCase(), d = $('#aw-dept', m.el).value;
    const rows = emps.filter(e => (!d || e.departmentId === d) && (!q || (e.code + ' ' + e.name).toLowerCase().includes(q)));
    $('#aw-list', m.el).innerHTML = `<table class="table table-sm mb-0"><tbody>${rows.map(e => `<tr><td width="30"><input type="checkbox" data-e="${e.id}" ${sel.has(e.id) ? 'checked' : ''}></td><td>${esc(e.code)}</td><td>${esc(e.name)}</td><td>${esc(nm('departments', e.departmentId))}</td><td>${esc(nm('sections', e.sectionId))}</td></tr>`).join('') || '<tr><td class="text-muted p-3">No active employees.</td></tr>'}</tbody></table>`;
    $('#aw-cnt', m.el).textContent = `${sel.size} selected`;
    m.el._shown = rows;
  };
  const loadEmps = async () => {
    if (!plantId) return; emps = (await listBy('employees', 'plantId', plantId)).filter(e => e.status === 'Active');
    $('#aw-dept', m.el).innerHTML = '<option value="">All</option>' + opts('departments', { plantId }).map(o => `<option value="${o.v}">${esc(o.l)}</option>`).join('');
    if (plan?.departmentId) $('#aw-dept', m.el).value = plan.departmentId; draw();
  };
  $('#aw-plant', m.el)?.addEventListener('change', e => { plantId = e.target.value; sel.clear(); const ms = $('#aw-mod', m.el), cur = ms.value; ms.innerHTML = `<option value="">${plan ? '— use plan title —' : '— select —'}</option>` + modOptions(plantId, cur); $('#aw-modn', m.el).textContent = `(${ms.options.length - 1} for this plant, ${ref.trainingModules.length} loaded)`; loadEmps(); });
  $('#aw-q', m.el).oninput = draw; $('#aw-dept', m.el).onchange = draw;
  $('#aw-all', m.el).onclick = () => { m.el._shown.forEach(e => sel.add(e.id)); draw(); };
  $('#aw-list', m.el).onchange = e => { const c = e.target.closest('[data-e]'); if (c) { c.checked ? sel.add(c.dataset.e) : sel.delete(c.dataset.e); $('#aw-cnt', m.el).textContent = `${sel.size} selected`; } };
  loadEmps();
  $('#aw-go', m.el).onclick = async () => {
    const mid = $('#aw-mod', m.el).value, module = mod(mid), due = $('#aw-due', m.el).value;
    if (!plantId) return toast('Select a plant', 'error'); if (!sel.size) return toast('Select at least one employee', 'error');
    if (!mid && !plan) return toast('Select a training module', 'error'); if (!due) return toast('Due date required', 'error');
    $('#aw-go', m.el).disabled = true;
    try {
      const exist = plan ? await listBy('trainingAssignments', 'planId', plan.id) : await listBy('trainingAssignments', 'moduleId', mid);
      const skip = new Set(exist.filter(a => plan || OPEN.includes(a.status)).map(a => a.employeeId));
      const ops = emps.filter(e => sel.has(e.id) && !skip.has(e.id)).map(e => ({
        col: 'trainingAssignments', data: {
          plantId, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '',
          moduleId: mid || plan?.moduleId || '', moduleName: module?.name || plan?.title || '', categoryId: module?.categoryId || plan?.categoryId || '',
          type, stage: '', status: 'Pending', dueDate: due, planId: plan?.id || '', trainerName: plan?.trainerName || '', attempts: 0,
          assessmentRequired: module?.assessmentRequired ?? plan?.assessmentRequired ?? false, ...defaults.extra
        }
      }));
      if (!ops.length) { toast('All selected employees already have this training', 'warning'); $('#aw-go', m.el).disabled = false; return; }
      await batchWrite(ops);
      if (plan && !plan.virtual) await save('trainingPlans', plan.id, { targetCount: exist.length + ops.length }, { audit: false });
      const noMail = emps.filter(e => sel.has(e.id) && !skip.has(e.id) && !/^\S+@\S+\.\S+$/.test(e.email || ''));
      if (noMail.length) toast(`${noMail.length} of ${ops.length} employee(s) have no e-mail on their record (${noMail.slice(0, 3).map(e => e.code).join(', ')}${noMail.length > 3 ? '…' : ''}) – no notification mail can be sent to them. Add it in Employees → Email.`, 'warning');
      toast(`${ops.length} assignment(s) created${skip.size ? `, ${[...sel].filter(i => skip.has(i)).length} skipped (already assigned)` : ''}`); m.close(); onDone(ops);
    } catch (e) { toast(e.message, 'error'); $('#aw-go', m.el).disabled = false; }
  };
}
