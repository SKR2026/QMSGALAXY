// Training Need Identification (TNI) – Department Head identifies training needs of his employees,
// either TOPIC-wise (pick a topic → department employee list opens) or EMPLOYEE-wise (pick an employee → topic list opens).
import { state, role, opts, nm, mod, ref, activePlant, myPlant, canWrite, isSuper } from '../state.js';
import { list, save, batchWrite, remove } from '../data.js';
import { $, esc, toast, badge, fmtDate, tableView, btn, spinner, openForm, confirmBox } from '../ui.js';
import { today, addDays } from '../calc.js';

const PRIO = ['High', 'Medium', 'Low'], TYPES = ['Internal', 'External'];
const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const keyOf = (moduleId, custom) => moduleId || 'custom:' + slug(custom);
let tab = 'topic', dept = '';

export async function render(root) {
  const plant = activePlant() || myPlant();
  if (!plant) { root.innerHTML = '<div class="alert alert-warning">Select one plant in the plant bar to identify training needs.</div>'; return; }
  const own = state.profile?.role === 'deptHead' && state.profile.departmentId;
  const depts = opts('departments', { plantId: plant });
  dept = own || (depts.some(d => d.v === dept) ? dept : depts[0]?.v || '');
  root.innerHTML = spinner();
  const [emps, needs, asg] = await Promise.all([list('employees'), list('trainingNeeds'), list('trainingAssignments')]);
  const mods = ref.trainingModules.filter(m => m.active !== false && (m.plantId === 'ALL' || m.plantId === plant)).sort((a, b) => a.name.localeCompare(b.name));
  const write = canWrite('tni');
  const draw = () => {
    const E = emps.filter(e => e.departmentId === dept && (e.status || 'Active') === 'Active').sort((a, b) => a.name.localeCompare(b.name));
    const N = needs.filter(n => n.departmentId === dept);
    const open = N.filter(n => n.status === 'Identified').length;
    root.innerHTML = `<div class="d-flex flex-wrap align-items-center gap-2 mb-3"><h5 class="mb-0 me-auto"><i class="bi bi-bullseye"></i> Training Need Identification</h5>
      <label class="small text-muted">Department</label><select id="dp" class="form-select form-select-sm w-auto" ${own ? 'disabled' : ''}>${depts.map(d => `<option value="${d.v}" ${d.v === dept ? 'selected' : ''}>${esc(d.l)}</option>`).join('')}</select></div>
      <div class="row g-2 mb-3">${[['Employees', E.length], ['Needs identified', open], ['Planned', N.filter(n => n.status === 'Planned').length], ['High priority open', N.filter(n => n.status === 'Identified' && n.priority === 'High').length]].map(([l, v]) => `<div class="col-6 col-md-3"><div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div></div>`).join('')}</div>
      <ul class="nav nav-pills mb-3" id="tt">${[['topic', 'By training topic'], ['emp', 'By employee'], ['list', `Identified needs (${N.length})`]].map(([k, l]) => `<li class="nav-item"><a href="#" class="nav-link ${k === tab ? 'active' : ''}" data-t="${k}">${l}</a></li>`).join('')}</ul><div id="tp"></div>`;
    $('#dp', root).onchange = e => { dept = e.target.value; draw(); };
    $('#tt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); tab = a.dataset.t; draw(); } };
    ({ topic: byTopic, emp: byEmp, list: listing })[tab]($('#tp', root), E, N);
  };
  const reload = async () => { const [n] = await Promise.all([list('trainingNeeds')]); needs.length = 0; needs.push(...n); draw(); };
  const doneSet = new Set(asg.filter(a => a.status === 'Completed').map(a => `${a.employeeId}|${a.moduleId}`)), openSet = new Set(asg.filter(a => a.status !== 'Completed' && a.moduleId).map(a => `${a.employeeId}|${a.moduleId}`));
  const state_ = (e, moduleId, N) => N.find(n => n.employeeId === e.id && n.topicKey === moduleId && n.status !== 'Rejected' && n.status !== 'Closed') ? 'Identified' : doneSet.has(`${e.id}|${moduleId}`) ? 'Completed' : openSet.has(`${e.id}|${moduleId}`) ? 'Assigned' : '';
  const hint = s => s ? `<span class="badge text-bg-${s === 'Completed' ? 'success' : s === 'Assigned' ? 'primary' : 'info'}">${s === 'Completed' ? 'Already completed' : s === 'Assigned' ? 'Already assigned' : 'Already identified'}</span>` : '';
  const common = `<div class="row g-2 mb-3"><div class="col-md-3"><label class="form-label small mb-1">Priority</label><select id="pr" class="form-select form-select-sm">${PRIO.map((p, i) => `<option ${i === 1 ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
    <div class="col-md-3"><label class="form-label small mb-1">Training type</label><select id="ty" class="form-select form-select-sm">${TYPES.map(p => `<option>${p}</option>`).join('')}</select></div>
    <div class="col-md-3"><label class="form-label small mb-1">Needed by</label><input id="td" type="date" class="form-control form-control-sm" value="${addDays(today(), 60)}"></div>
    <div class="col-md-3"><label class="form-label small mb-1">Reason / gap observed</label><input id="rs" class="form-control form-control-sm" placeholder="e.g. rejection, new machine, audit finding"></div></div>`;
  async function submit(items, pane) {   // items: [{emp, moduleId, topic}]
    if (!items.length) return toast('Nothing selected.', 'error');
    const c = { priority: $('#pr', pane).value, trainingType: $('#ty', pane).value, targetDate: $('#td', pane).value, reason: $('#rs', pane).value.trim() };
    const ops = items.map(({ emp, moduleId, topic }) => ({ col: 'trainingNeeds', id: `${emp.id}__${keyOf(moduleId, topic)}`.replace(/[\/]/g, '_'), data: { plantId: emp.plantId, departmentId: emp.departmentId, employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, topicKey: keyOf(moduleId, topic), moduleId: moduleId || '', topic, ...c, status: 'Identified', identifiedBy: state.user?.uid || '', identifiedByName: state.profile?.name || state.profile?.email || '', identifiedDate: today() }, merge: true }));
    await batchWrite(ops); toast(`${ops.length} training need(s) recorded`); reload();
  }
  // ----- topic-wise: choose topic → department employees open for selection
  function byTopic(pane, E, N) {
    pane.innerHTML = `<div class="panel"><div class="row g-2 mb-3"><div class="col-md-6"><label class="form-label small mb-1">1. Select training topic</label><select id="tm" class="form-select form-select-sm"><option value="">— choose topic —</option>${mods.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}<option value="__other">Other / external topic (type below)</option></select></div>
      <div class="col-md-6 d-none" id="cw"><label class="form-label small mb-1">Topic name</label><input id="ct" class="form-control form-control-sm" placeholder="Type the training topic"></div></div><div id="el" class="text-muted small">Select a topic – the employees of ${esc(nm('departments', dept))} will open for selection.</div></div>`;
    const sel = $('#tm', pane), paint = () => {
      const v = sel.value; $('#cw', pane).classList.toggle('d-none', v !== '__other');
      if (!v) { $('#el', pane).innerHTML = 'Select a topic – the department employees will open for selection.'; return; }
      const mid = v === '__other' ? '' : v;
      $('#el', pane).innerHTML = `<div class="d-flex align-items-center mb-1"><b class="me-auto small">2. Select employees who need this training</b><label class="small"><input type="checkbox" id="all"> Select all</label></div>
        <div class="border rounded mb-3" style="max-height:340px;overflow:auto"><table class="table table-sm mb-0 align-middle"><tbody>${E.map(e => { const s = mid ? state_(e, mid, N) : ''; return `<tr><td style="width:34px"><input type="checkbox" class="pk" value="${e.id}" ${s ? 'disabled' : ''}></td><td>${esc(e.name)} <small class="text-muted">${esc(e.code)}</small></td><td class="small text-muted">${esc(nm('designations', e.designationId))}</td><td>${hint(s)}</td></tr>`; }).join('') || '<tr><td class="text-muted p-3">No active employees in this department.</td></tr>'}</tbody></table></div>${common}${write ? '<button class="btn btn-primary" id="sv"><i class="bi bi-check2-square"></i> Save training need(s)</button>' : ''}`;
      $('#all', pane).onchange = e => pane.querySelectorAll('.pk:not(:disabled)').forEach(c => c.checked = e.target.checked);
      $('#sv', pane)?.addEventListener('click', async b => {
        const topic = mid ? mod(mid)?.name : $('#ct', pane).value.trim(); if (!topic) return toast('Please type the topic name.', 'error');
        const picked = [...pane.querySelectorAll('.pk:checked')].map(c => E.find(e => e.id === c.value));
        b.target.disabled = true; try { await submit(picked.map(emp => ({ emp, moduleId: mid, topic })), pane); } catch (x) { toast(x.message, 'error'); b.target.disabled = false; }
      });
    };
    sel.onchange = paint; $('#ct', pane).oninput = () => {};
  }
  // ----- employee-wise: choose employee → topic list opens
  function byEmp(pane, E, N) {
    pane.innerHTML = `<div class="panel"><div class="row g-2 mb-3"><div class="col-md-6"><label class="form-label small mb-1">1. Select employee</label><select id="em" class="form-select form-select-sm"><option value="">— choose employee —</option>${E.map(e => `<option value="${e.id}">${esc(e.name)} (${esc(e.code)})</option>`).join('')}</select></div></div><div id="tl" class="text-muted small">Select an employee – training topics will open for selection.</div></div>`;
    $('#em', pane).onchange = ev => {
      const emp = E.find(e => e.id === ev.target.value); if (!emp) { $('#tl', pane).innerHTML = 'Select an employee – training topics will open for selection.'; return; }
      $('#tl', pane).innerHTML = `<div class="small fw-semibold mb-1">2. Select training topics needed by ${esc(emp.name)}</div><input id="q" class="form-control form-control-sm mb-2" placeholder="Search topics…">
        <div class="border rounded mb-2" style="max-height:300px;overflow:auto"><table class="table table-sm mb-0 align-middle" id="mt"><tbody>${mods.map(m => { const s = state_(emp, m.id, N); return `<tr data-n="${esc(m.name.toLowerCase())}"><td style="width:34px"><input type="checkbox" class="pk" value="${m.id}" ${s ? 'disabled' : ''}></td><td>${esc(m.name)}</td><td class="small text-muted">${esc(nm('trainingCategories', m.categoryId))}</td><td>${hint(s)}</td></tr>`; }).join('') || '<tr><td class="p-3 text-muted">No training modules defined.</td></tr>'}</tbody></table></div>
        <div class="mb-3"><label class="form-label small mb-1">Other / external topic (optional)</label><input id="ct" class="form-control form-control-sm" placeholder="Type a topic that is not in the list"></div>${common}${write ? '<button class="btn btn-primary" id="sv"><i class="bi bi-check2-square"></i> Save training need(s)</button>' : ''}`;
      $('#q', pane).oninput = e => pane.querySelectorAll('#mt tr').forEach(r => r.classList.toggle('d-none', !r.dataset.n.includes(e.target.value.toLowerCase())));
      $('#sv', pane)?.addEventListener('click', async b => {
        const items = [...pane.querySelectorAll('.pk:checked')].map(c => ({ emp, moduleId: c.value, topic: mod(c.value)?.name })), ct = $('#ct', pane).value.trim(); if (ct) items.push({ emp, moduleId: '', topic: ct });
        b.target.disabled = true; try { await submit(items, pane); } catch (x) { toast(x.message, 'error'); b.target.disabled = false; }
      });
    };
  }
  // ----- consolidated list
  function listing(pane, E, N) {
    const canPlan = ['superAdmin', 'plantAdmin'].includes(role()), rows = N.slice().sort((a, b) => (a.status === 'Identified' ? 0 : 1) - (b.status === 'Identified' ? 0 : 1) || (a.targetDate || '').localeCompare(b.targetDate || ''));
    pane.innerHTML = `<div class="d-flex align-items-center mb-2"><span class="me-auto text-muted small">${canPlan ? 'Plant Admin can turn identified needs into a training plan (Training Planning).' : 'The Plant Admin converts identified needs into the training plan.'}</span>${canPlan ? '<button class="btn btn-sm btn-primary" id="mk">Create training plan from topic…</button>' : ''}</div><div id="nt"></div>`;
    tableView($('#nt', pane), { rows, pageSize: 20, empty: 'No training needs identified for this department yet.',
      cols: [{ label: 'Employee', render: r => `${esc(r.employeeName)} <small class="text-muted">${esc(r.employeeCode)}</small>` }, { label: 'Topic', render: r => esc(r.topic) }, { label: 'Type', render: r => esc(r.trainingType) }, { label: 'Priority', render: r => badge(r.priority === 'High' ? 'Overdue' : r.priority === 'Medium' ? 'Due' : 'Pending') + ' ' + esc(r.priority) }, { label: 'Needed by', render: r => fmtDate(r.targetDate) }, { label: 'Reason', render: r => esc(r.reason) }, { label: 'Identified by', render: r => esc(r.identifiedByName) }, { label: 'Status', render: r => badge(r.status) }],
      actions: r => write && r.status === 'Identified' ? btn('del', 'x-circle', 'Withdraw this need', 'outline-danger') : '', onAction: async (a, r) => { if (!(await confirmBox(`Withdraw the need "${r.topic}" for ${r.employeeName}?`))) return; await save('trainingNeeds', r.id, { status: 'Rejected' }, { label: r.topic }); toast('Withdrawn'); reload(); } });
    $('#mk', pane)?.addEventListener('click', () => {
      const topics = [...new Map(N.filter(n => n.status === 'Identified').map(n => [n.topicKey, n])).values()];
      if (!topics.length) return toast('No open needs to plan.', 'info');
      openForm({ title: 'Create training plan from identified needs', size: 'md', values: { topicKey: topics[0].topicKey, plannedDate: addDays(today(), 30) },
        fields: [{ key: 'topicKey', label: 'Topic', type: 'select', options: topics.map(n => ({ v: n.topicKey, l: `${n.topic} (${N.filter(x => x.topicKey === n.topicKey && x.status === 'Identified').length} employees)` })), required: true, col: 12 }, { key: 'plannedDate', label: 'Planned date', type: 'date', required: true, col: 6 }],
        onSubmit: async v => {
          const g = N.filter(x => x.topicKey === v.topicKey && x.status === 'Identified'), f = g[0], id = 'tp_' + Date.now().toString(36);
          await batchWrite([{ col: 'trainingPlans', id, data: { plantId: f.plantId, title: f.topic, departmentId: f.departmentId, trainingType: f.trainingType, moduleId: f.moduleId || '', plannedDate: v.plannedDate, status: 'Planned', objective: `Identified via TNI for: ${g.map(x => x.employeeName).join(', ')}` } }, ...g.map(x => ({ col: 'trainingNeeds', id: x.id, data: { status: 'Planned', planId: id }, merge: true }))]);
          toast('Training plan created – assign participants from Training Planning.'); reload();
        } });
    });
  }
  draw();
}
