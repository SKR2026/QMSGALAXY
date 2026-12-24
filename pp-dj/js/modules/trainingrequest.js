// Training Request (open house programs): raised → Super Admin approves → Plant Admin plans it.
// Department Head: own department · Plant Admin: own plant · Super Admin: any plant (approved at once). Saving and e-mails run on the server.
import { state, role, nm, opts, plantName, isSuper, activePlant, myPlant } from '../state.js';
import { list, getOne, remove, batchWrite, callFn } from '../data.js';
import { $, esc, toast, badge, fmtDate, openModal, openForm, tableView, btn, spinner, confirmBox } from '../ui.js';
import { today, addDays } from '../calc.js';

export const REQ_STATUS = ['Pending Approval', 'Approved', 'Planned', 'Rejected'];
let filter = '';

const who = r => (r.employees || []).map(e => `${e.name} (${e.code})`).join(', ');
const stamp = () => ({ by: state.user.uid, byName: state.profile.name || state.profile.email || '' });
const deptIds = r => r.departmentIds || (r.departmentId ? [r.departmentId] : []);
const deptNames = r => deptIds(r).map(d => nm('departments', d)).join(', ');

/** tell the user what really happened to the e-mail */
function mailToast(done, mail = []) {
  const bad = mail.filter(m => m.status !== 'Sent'), to = [...new Set(mail.filter(m => m.status === 'Sent').flatMap(m => m.to))];
  if (bad.length) toast(`${done}, but the e-mail was not sent: ${[...new Set(bad.map(m => m.error))].join(' ')}`, 'error');
  else toast(to.length ? `${done} – e-mail sent to ${to.join(', ')}` : done);
}

export async function render(root) {
  const R = role(), head = R === 'deptHead', myDept = head ? state.profile.departmentId || '' : '';
  root.innerHTML = spinner();
  let rows = await list('trainingRequests');
  if (head) rows = rows.filter(r => deptIds(r).includes(myDept) || r.requestedBy === state.user.uid);
  rows.sort((a, b) => REQ_STATUS.indexOf(a.status) - REQ_STATUS.indexOf(b.status) || String(a.proposedDate).localeCompare(String(b.proposedDate)));
  const reload = () => render(root), n = s => rows.filter(r => r.status === s).length;
  const hint = { deptHead: 'Raise a request for the employees of your department. It goes to the Super Admin for approval, then to the Plant Admin for planning.', superAdmin: 'Raise a request for any employee in any plant (approved at once), or approve / reject requests from Plant Admins and Department Heads.', plantAdmin: 'Raise a request for any employee of your plant (goes to the Super Admin), and plan the approved requests.' }[R] || '';
  const canRaise = R === 'superAdmin' || R === 'plantAdmin' || (head && !!myDept);
  root.innerHTML = `<div class="d-flex flex-wrap align-items-center gap-2 mb-1"><h5 class="mb-0 me-auto"><i class="bi bi-send-check"></i> Training Request <small class="text-muted fs-6">– open house programs</small></h5>
      <select id="rf" class="form-select form-select-sm w-auto"><option value="">Status: All</option>${REQ_STATUS.map(s => `<option ${s === filter ? 'selected' : ''}>${s}</option>`).join('')}</select>
      ${canRaise ? '<button class="btn btn-sm btn-primary" id="rn"><i class="bi bi-plus-lg"></i> New request</button>' : ''}</div>
    <p class="text-muted small">${hint}</p>
    ${head && !myDept ? '<div class="alert alert-warning">Your login has no department. Ask the Plant Admin to set it in User Management, then you can raise requests.</div>' : ''}
    <div class="row g-2 mb-3">${[['Awaiting approval', n('Pending Approval'), R === 'superAdmin'], ['Approved – to be planned', n('Approved'), R === 'plantAdmin'], ['Planned', n('Planned')], ['Rejected', n('Rejected')]].map(([l, v, act]) => `<div class="col-6 col-md-3"><div class="kpi ${act && v ? 'bad' : ''}"><div class="v">${v}</div><div class="l">${l}</div></div></div>`).join('')}</div><div id="rt"></div>`;
  const draw = () => tableView($('#rt', root), {
    rows: rows.filter(r => !filter || r.status === filter), pageSize: 20, empty: 'No training requests yet.',
    cols: [...(isSuper() ? [{ label: 'Plant', render: r => esc(plantName(r.plantId)) }] : []), { label: 'Department', render: r => esc(deptNames(r)) }, { label: 'Program', render: r => `<b>${esc(r.title)}</b>${r.agency ? `<div class="small text-muted">${esc(r.agency)}</div>` : ''}` },
      { label: 'Employees', render: r => `<span title="${esc(who(r))}">${(r.employees || []).length}</span>` }, { label: 'Proposed date', render: r => fmtDate(r.proposedDate) }, { label: 'Requested by', render: r => esc(r.requestedByName) },
      { label: 'Status', render: r => badge(r.status) + (r.status === 'Planned' ? `<div class="small text-muted">on ${fmtDate(r.plannedDate)}</div>` : r.status === 'Rejected' && r.decisionRemarks ? `<div class="small text-muted">${esc(r.decisionRemarks)}</div>` : '') }],
    actions: r => [btn('view', 'eye', 'View request'),
      r.status === 'Pending Approval' && (r.requestedBy === state.user.uid || (head && r.departmentId === myDept)) ? btn('edit', 'pencil', 'Edit') + ' ' + btn('del', 'trash', 'Withdraw', 'outline-danger') : '',
      R === 'superAdmin' && r.status === 'Pending Approval' ? '<button class="btn btn-sm btn-success py-0" data-act="approve">Approve</button> <button class="btn btn-sm btn-outline-danger py-0" data-act="reject">Reject</button>' : '',
      R === 'plantAdmin' && r.status === 'Approved' ? '<button class="btn btn-sm btn-primary py-0" data-act="plan">Plan training</button>' : ''].filter(Boolean).join(' '),
    onAction: (a, r) => a === 'view' ? view(r) : a === 'edit' ? requestForm(r, reload) : a === 'approve' || a === 'reject' ? decide(r, a === 'approve', reload) : a === 'plan' ? plan(r, reload) : withdraw(r, reload)
  });
  $('#rf', root).onchange = e => { filter = e.target.value; draw(); };
  $('#rn', root)?.addEventListener('click', () => requestForm(null, reload));
  draw();
}

function view(r) {
  const row = (k, v) => v ? `<tr><th class="text-muted fw-normal" style="width:34%">${k}</th><td>${v}</td></tr>` : '';
  openModal(`Training request – ${r.title}`, `<table class="table table-sm">${row('Status', badge(r.status))}${row('Plant', esc(plantName(r.plantId)))}${row('Department', esc(deptNames(r)))}${row('Program', esc(r.title))}${row('Organised by', esc(r.agency))}${row('Venue', esc(r.venue))}${row('Proposed date', fmtDate(r.proposedDate))}${row('Fee per participant', esc(r.fee))}${row('Need / justification', esc(r.justification))}
    ${row(`Employees (${(r.employees || []).length})`, (r.employees || []).map(e => `${esc(e.name)} <small class="text-muted">${esc(e.code)}</small>`).join('<br>'))}${row('Requested by', `${esc(r.requestedByName)} on ${fmtDate(r.requestedDate)}`)}
    ${row(r.status === 'Rejected' ? 'Rejected by' : 'Approved by', r.decidedByName ? `${esc(r.decidedByName)} on ${fmtDate(r.decidedDate)}` : '')}${row('Approver’s remarks', esc(r.decisionRemarks))}${row('Planned by', r.plannedByName ? `${esc(r.plannedByName)} for ${fmtDate(r.plannedDate)}` : '')}</table>`, { size: 'lg' });
}

async function requestForm(rec, onSaved) {
  const R = role(), head = R === 'deptHead', group = R === 'superAdmin';
  const all = group ? await list('employees', [], { scoped: false }) : await list('employees');
  const emps = all.filter(e => (e.status || 'Active') === 'Active' && (!head || e.departmentId === state.profile.departmentId) && (!rec || e.plantId === rec.plantId))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const sel = new Set(rec?.employeeIds || []), r = rec || {};
  const where = e => [group ? plantName(e.plantId) : '', head ? '' : nm('departments', e.departmentId), nm('designations', e.designationId)].filter(Boolean).join(' · ');
  const inp = (k, l, { type = 'text', col = 6, req = false, max = 120 } = {}) => `<div class="col-md-${col}"><label class="form-label small fw-semibold">${l}${req ? ' <span class="text-danger">*</span>' : ''}</label><input id="rq-${k}" type="${type}" class="form-control form-control-sm" maxlength="${max}" value="${esc(r[k] ?? '')}"></div>`;
  const m = openModal(rec ? 'Edit training request' : 'New training request', `<div class="alert alert-danger d-none py-2" id="rq-err"></div><div class="row g-2">
      ${inp('title', 'Open house program / topic', { col: 12, req: true })}${inp('agency', 'Organised by (agency)')}${inp('venue', 'Venue')}${inp('proposedDate', 'Proposed date', { type: 'date', req: true })}${inp('fee', 'Fee per participant (if known)')}
      <div class="col-12"><label class="form-label small fw-semibold">Need / justification <span class="text-danger">*</span></label><textarea id="rq-justification" class="form-control form-control-sm" rows="3" maxlength="1000">${esc(r.justification ?? '')}</textarea></div>
      <div class="col-12"><label class="form-label small fw-semibold">Employees to attend <span class="text-danger">*</span> <span class="text-muted fw-normal" id="rq-n"></span></label><input id="rq-q" class="form-control form-control-sm mb-1" placeholder="Search code / name${head ? '' : group ? ' / plant / department' : ' / department'}…">
        <div class="border rounded" style="max-height:220px;overflow:auto"><table class="table table-sm mb-0"><tbody>${emps.map(e => `<tr data-n="${esc(`${e.code} ${e.name} ${where(e)}`.toLowerCase())}"><td style="width:34px"><input type="checkbox" class="rq-e" value="${e.id}" ${sel.has(e.id) ? 'checked' : ''}></td><td>${esc(e.name)} <small class="text-muted">${esc(e.code)}</small></td><td class="small text-muted">${esc(where(e))}</td></tr>`).join('') || `<tr><td class="text-muted p-3">No active employees${head ? ' in your department' : ''}.</td></tr>`}</tbody></table></div>
        ${group && !rec ? '<div class="form-text">Employees from several plants are saved as one request per plant.</div>' : ''}</div></div>`,
    { size: 'lg', footer: `<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" id="rq-go">${rec ? 'Save changes' : group ? 'Submit (approved)' : 'Send for approval'}</button>` });
  const count = () => { $('#rq-n', m.el).textContent = `${m.el.querySelectorAll('.rq-e:checked').length} selected`; };
  m.el.addEventListener('change', e => { if (e.target.classList.contains('rq-e')) count(); }); count();
  $('#rq-q', m.el).oninput = e => m.el.querySelectorAll('tr[data-n]').forEach(tr => tr.classList.toggle('d-none', !tr.dataset.n.includes(e.target.value.toLowerCase())));
  $('#rq-go', m.el).onclick = async ev => {
    const v = k => $(`#rq-${k}`, m.el).value.trim(), err = t => { const x = $('#rq-err', m.el); x.textContent = t; x.classList.remove('d-none'); };
    const employeeIds = [...m.el.querySelectorAll('.rq-e:checked')].map(c => c.value);
    if (!v('title')) return err('Enter the program / topic.'); if (!v('proposedDate')) return err('Enter the proposed date.'); if (v('proposedDate') < today()) return err('The proposed date cannot be in the past.');
    if (!v('justification')) return err('Enter the need / justification.'); if (!employeeIds.length) return err('Select at least one employee.');
    const data = { title: v('title'), agency: v('agency'), venue: v('venue'), proposedDate: v('proposedDate'), fee: v('fee'), justification: v('justification'), employeeIds };
    ev.target.disabled = true;
    try {
      const res = await callFn('submitTrainingRequest', { id: rec?.id || null, data });
      mailToast(rec ? 'Request updated' : group ? 'Request approved – the Plant Admin can now plan it' : 'Request sent to the Super Admin for approval', res.mail);
      m.close(); onSaved();
    } catch (e) { err(e.message); ev.target.disabled = false; }
  };
}

function decide(r, approve, onSaved) {
  openForm({
    title: `${approve ? 'Approve' : 'Reject'} – ${r.title}`, size: 'md', submitLabel: approve ? 'Approve' : 'Reject',
    fields: [{ key: 'decisionRemarks', label: approve ? 'Remarks (optional)' : 'Reason for rejection', type: 'textarea', required: !approve, col: 12, help: `${(r.employees || []).length} employee(s) · ${who(r)}` }],
    onSubmit: async v => {
      const res = await callFn('decideTrainingRequest', { id: r.id, approve, remarks: v.decisionRemarks || '' });
      mailToast(approve ? 'Approved – the Plant Admin can now plan it' : 'Request rejected', res.mail); onSaved();
    }
  });
}

/** Plant Admin: creates the (External) training plan and assigns the requested employees to it */
function plan(r, onSaved) {
  openForm({
    title: `Plan training – ${r.title}`, size: 'md', submitLabel: 'Create plan', values: { plannedDate: r.proposedDate >= today() ? r.proposedDate : addDays(today(), 7), trainerName: r.agency || '' },
    fields: [{ key: 'categoryId', label: 'Training Category', type: 'select', required: true, options: () => opts('trainingCategories'), col: 12 },
      { key: 'plannedDate', label: 'Planned date', type: 'date', required: true, col: 6 }, { key: 'trainerName', label: 'Faculty / agency', col: 6 },
      { key: 'plannedDuration', label: 'Planned duration (hrs)', type: 'number', min: 0, step: '0.25', col: 6, help: 'The employees below are assigned automatically.' }, { key: 'remarks', label: 'Remarks', type: 'textarea', col: 12, help: who(r) }],
    onSubmit: async v => {
      const fresh = await getOne('trainingRequests', r.id);
      if (fresh?.status !== 'Approved') throw new Error('This request has already been planned or changed – reload the page.');
      const emps = (await Promise.all(r.employees.map(e => getOne('employees', e.id)))).filter(e => e && e.plantId === r.plantId && (e.status || 'Active') === 'Active');
      if (!emps.length) throw new Error('None of the requested employees is still active in this plant.');
      const planId = `tp_tr_${r.id}`, trainingId = 'TP-' + new Date().toISOString().slice(2, 7).replace('-', '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(), s = stamp();
      await batchWrite([
        { col: 'trainingPlans', id: planId, data: { plantId: r.plantId, trainingId, title: r.title, categoryId: v.categoryId, moduleId: '', departmentId: r.departmentId, sectionId: '', trainingType: 'External', objective: r.justification, plannedDate: v.plannedDate, plannedDuration: v.plannedDuration, trainerName: v.trainerName || '', targetCount: emps.length, numTrained: 0, status: 'Planned', requestId: r.id, remarks: v.remarks || '' } },
        ...emps.map(e => ({ col: 'trainingAssignments', id: `tr_${r.id}_${e.id}`, data: { plantId: r.plantId, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '', moduleId: '', moduleName: r.title, categoryId: v.categoryId, type: 'existing', stage: '', status: 'Pending', dueDate: v.plannedDate, planId, trainerName: v.trainerName || '', attempts: 0, assessmentRequired: false } })),
        { col: 'trainingRequests', id: r.id, update: true, data: { status: 'Planned', planId, plannedDate: v.plannedDate, plannedBy: s.by, plannedByName: s.byName } }
      ]);
      const skipped = r.employees.length - emps.length;
      toast(`Training planned and ${emps.length} employee(s) assigned${skipped ? ` – ${skipped} no longer active, skipped` : ''}`); onSaved();
    }
  });
}

async function withdraw(r, onSaved) {
  if (!(await confirmBox(`Withdraw the request "${r.title}"?`, { okLabel: 'Withdraw' }))) return;
  try { await remove('trainingRequests', r.id, r.title, r.plantId); toast('Request withdrawn'); onSaved(); } catch (e) { toast(e.message, 'error'); }
}
