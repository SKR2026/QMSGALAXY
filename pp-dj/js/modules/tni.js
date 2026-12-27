// Training Need Identification (TNI) – Department Head identifies training needs of his employees,
// either TOPIC-wise (pick a topic → department employee list opens) or EMPLOYEE-wise (pick an employee → topic list opens).
import { state, role, opts, nm, mod, ref, activePlant, myPlant, canWrite, isSuper } from '../state.js';
import { list, save, batchWrite, remove } from '../data.js';
import { $, esc, toast, badge, fmtDate, tableView, btn, spinner, openForm, confirmBox } from '../ui.js';
import { today, addDays } from '../calc.js';
import { bulkUpload, downloadTemplate } from '../bulk.js';
import { multiDelete } from '../lib/multidel.js';

const PRIO = ['High', 'Medium', 'Low'], TYPES = ['Internal', 'External'];
const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const keyOf = (moduleId, custom) => moduleId || 'custom:' + slug(custom);
let tab = 'topic', dept = 'ALL';                     // 'ALL' = all departments of the plant

const HEAD = ['Employee Code', 'Training Topic', 'Priority', 'Training Type', 'Needed By', 'Reason'];
/** yyyy-mm-dd or dd-mm-yyyy (also with / or .) → yyyy-mm-dd; blank → fallback; anything else → '' */
export function sheetDate(v, fallback) {
  const s = String(v ?? '').trim(); if (!s) return fallback;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), y, mo, d;
  if (m) [, y, mo, d] = m; else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [, d, mo, y] = m; else return '';
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, x = new Date(iso + 'T00:00:00Z');
  return !isNaN(x) && x.toISOString().slice(0, 10) === iso ? iso : '';
}

export async function render(root) {
  const plant = activePlant() || myPlant();
  if (!plant) { root.innerHTML = '<div class="alert alert-warning">Select one plant in the plant bar to identify training needs.</div>'; return; }
  const own = state.profile?.role === 'deptHead' && state.profile.departmentId;
  const depts = opts('departments', { plantId: plant });
  dept = own || (depts.some(d => d.v === dept) ? dept : 'ALL');
  root.innerHTML = spinner();
  const [emps, needs, asg] = await Promise.all([list('employees'), list('trainingNeeds'), list('trainingAssignments')]);
  const mods = ref.trainingModules.filter(m => m.active !== false && (m.plantId === 'ALL' || m.plantId === plant)).sort((a, b) => a.name.localeCompare(b.name));
  const write = canWrite('tni');
  const draw = () => {
    const inDept = x => dept === 'ALL' || x.departmentId === dept;
    const E = emps.filter(e => e.plantId === plant && inDept(e) && (e.status || 'Active') === 'Active').sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
    const N = needs.filter(n => n.plantId === plant && inDept(n));
    const open = N.filter(n => n.status === 'Identified').length;
    root.innerHTML = `<div class="d-flex flex-wrap align-items-center gap-2 mb-3"><h5 class="mb-0 me-auto"><i class="bi bi-bullseye"></i> Training Need Identification</h5>
      ${write ? '<button class="btn btn-sm btn-outline-secondary" id="tpl" title="Download Excel template"><i class="bi bi-download"></i> Template</button><button class="btn btn-sm btn-outline-primary" id="blk"><i class="bi bi-upload"></i> Bulk upload</button>' : ''}<label class="small text-muted">Department</label><select id="dp" class="form-select form-select-sm w-auto" ${own ? 'disabled' : ''}>${own ? '' : `<option value="ALL" ${dept === 'ALL' ? 'selected' : ''}>All departments</option>`}${depts.map(d => `<option value="${d.v}" ${d.v === dept ? 'selected' : ''}>${esc(d.l)}</option>`).join('')}</select></div>
      <div class="row g-2 mb-3">${[['Employees', E.length], ['Needs identified', open], ['Planned', N.filter(n => n.status === 'Planned').length], ['High priority open', N.filter(n => n.status === 'Identified' && n.priority === 'High').length]].map(([l, v]) => `<div class="col-6 col-md-3"><div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div></div>`).join('')}</div>
      <ul class="nav nav-pills mb-3" id="tt">${[['topic', 'By training topic'], ['emp', 'By employee'], ['list', `Identified needs (${N.length})`]].map(([k, l]) => `<li class="nav-item"><a href="#" class="nav-link ${k === tab ? 'active' : ''}" data-t="${k}">${l}</a></li>`).join('')}</ul><div id="tp"></div>`;
    $('#dp', root).onchange = e => { dept = e.target.value; draw(); };
    $('#tpl', root)?.addEventListener('click', () => downloadTemplate('training_needs', HEAD, sample()));
    $('#blk', root)?.addEventListener('click', bulk);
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
  // ----- bulk upload from Excel: one row = one employee + one topic
  const sample = () => emps.filter(e => e.plantId === plant && (dept === 'ALL' || e.departmentId === dept) && (e.status || 'Active') === 'Active').slice(0, 1).map(e => [e.code, mods[0]?.name || 'Topic name', 'Medium', 'Internal', addDays(today(), 60), 'e.g. new machine']);
  function bulk() {
    bulkUpload({
      title: 'training needs', name: 'training_needs', head: HEAD, optionalCols: HEAD.slice(2), sample: sample(),
      help: `One row per employee and topic. <b>Employee Code</b> and <b>Training Topic</b> are required; Priority (High / Medium / Low), Training Type (Internal / External), Needed By (yyyy-mm-dd or dd-mm-yyyy) and Reason are optional. A topic that is not in the module list is added as an “other” topic.${own ? ' Only employees of your department are accepted.' : ''}`,
      parse: rows => {
        const seen = new Set();
        return rows.map(row => {
          const v = k => String(row[k] ?? '').trim(), errs = [], code = v('Employee Code').toUpperCase(), typed = v('Training Topic');
          const emp = emps.find(e => e.plantId === plant && String(e.code).toUpperCase() === code);
          if (!code) errs.push('Employee Code is required'); else if (!emp) errs.push(`Employee ${code} not found in this plant`);
          else if ((emp.status || 'Active') !== 'Active') errs.push('Employee is not active'); else if (own && emp.departmentId !== own) errs.push('Employee is not in your department');
          if (!typed) errs.push('Training Topic is required');
          const found = mods.find(x => x.name.trim().toLowerCase() === typed.toLowerCase()), moduleId = found?.id || '', topic = found?.name || typed;
          const pick = (list, k, def) => { if (!v(k)) return def; const x = list.find(y => y.toLowerCase() === v(k).toLowerCase()); if (!x) errs.push(`${k} must be ${list.join(' / ')}`); return x; };
          const priority = pick(PRIO, 'Priority', 'Medium'), trainingType = pick(TYPES, 'Training Type', 'Internal'), targetDate = sheetDate(row['Needed By'], addDays(today(), 60));
          if (!targetDate) errs.push('Needed By is not a valid date (use yyyy-mm-dd)');
          let op = null;
          if (emp && typed) {
            const key = keyOf(moduleId, topic), id = `${emp.id}__${key}`.replace(/[\/]/g, '_');
            const s = state_(emp, key, needs);
            if (seen.has(id)) errs.push('Repeated in this file'); else if (s) errs.push(`Already ${s.toLowerCase()}`);
            seen.add(id);
            op = { col: 'trainingNeeds', id, merge: true, data: { plantId: emp.plantId, departmentId: emp.departmentId, employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, topicKey: key, moduleId, topic, priority, trainingType, targetDate, reason: v('Reason'), status: 'Identified', identifiedBy: state.user?.uid || '', identifiedByName: state.profile?.name || state.profile?.email || '', identifiedDate: today() } };
          }
          return { label: `${code} – ${topic || '?'}${moduleId || !typed ? '' : ' (other topic)'}${targetDate ? ` · by ${fmtDate(targetDate)}` : ''}`, errs, op };
        });
      },
      doneMsg: c => `${c} training need(s) recorded`, onDone: () => { tab = 'list'; reload(); }
    });
  }
  const empLabel = e => `${e.code} – ${e.name}`;
  /** all words typed must appear somewhere in the text */
  const matches = (text, q) => q.toLowerCase().split(/\s+/).every(w => text.toLowerCase().includes(w));
  const deptName = x => nm('departments', x.departmentId);
  // ----- topic-wise: choose topic → employees open for selection
  function byTopic(pane, E, N) {
    const who = dept === 'ALL' ? 'all departments' : nm('departments', dept);
    pane.innerHTML = `<div class="panel"><div class="row g-2 mb-3"><div class="col-md-6"><label class="form-label small mb-1" for="tm">1. Search or select training topic (${mods.length})</label>
      <input id="tm" class="form-control form-control-sm" list="tm-list" placeholder="Type any part of the topic name…" autocomplete="off"><datalist id="tm-list">${mods.map(m => `<option value="${esc(m.name)}"></option>`).join('')}</datalist>
      <div class="form-text" id="th">A topic that is not in the list is saved as an “other” topic.</div></div></div><div id="el" class="text-muted small">Choose a topic – the employees of ${esc(who)} will open for selection.</div></div>`;
    const input = $('#tm', pane);
    let shown = null;
    const paint = () => {
      const typed = input.value.trim(), found = mods.find(x => x.name.trim().toLowerCase() === typed.toLowerCase()), mid = found?.id || '';
      if (typed === shown) return; shown = typed;
      $('#th', pane).innerHTML = typed && !found ? '<span class="text-danger">Not in the topic list – it will be saved as an “other” topic.</span>' : 'A topic that is not in the list is saved as an “other” topic.';
      if (!typed) { $('#el', pane).innerHTML = `Choose a topic – the employees of ${esc(who)} will open for selection.`; return; }
      $('#el', pane).innerHTML = `<div class="d-flex flex-wrap align-items-center gap-2 mb-1"><b class="me-auto small">2. Select employees who need this training</b>
          <input id="es" class="form-control form-control-sm w-auto" placeholder="Search code, name, department…" aria-label="Search employees"><label class="small"><input type="checkbox" id="all"> Select all shown</label></div>
        <div class="border rounded mb-3" style="max-height:340px;overflow:auto"><table class="table table-sm mb-0 align-middle"><tbody>${E.map(e => { const st = state_(e, mid || keyOf('', typed), N); return `<tr data-n="${esc(`${e.code} ${e.name} ${deptName(e)} ${nm('designations', e.designationId)}`)}"><td style="width:34px"><input type="checkbox" class="pk" value="${e.id}" ${st ? 'disabled' : ''}></td><td>${esc(e.code)}</td><td>${esc(e.name)}</td><td class="small text-muted">${esc(deptName(e))}</td><td class="small text-muted">${esc(nm('designations', e.designationId))}</td><td>${hint(st)}</td></tr>`; }).join('') || '<tr><td class="text-muted p-3">No active employees.</td></tr>'}</tbody></table></div>${common}${write ? '<button class="btn btn-primary" id="sv"><i class="bi bi-check2-square"></i> Save training need(s)</button>' : ''}`;
      $('#es', pane).oninput = ev => pane.querySelectorAll('tr[data-n]').forEach(r => r.classList.toggle('d-none', !matches(r.dataset.n, ev.target.value)));
      $('#all', pane).onchange = ev => pane.querySelectorAll('tr:not(.d-none) .pk:not(:disabled)').forEach(c => c.checked = ev.target.checked);
      $('#sv', pane)?.addEventListener('click', async ev => {
        const button = ev.currentTarget, picked = [...pane.querySelectorAll('.pk:checked')].map(c => E.find(e => e.id === c.value));
        button.disabled = true; try { await submit(picked.map(emp => ({ emp, moduleId: mid, topic: found?.name || typed })), pane); } catch (x) { toast(x.message, 'error'); }
        button.disabled = false;
      });
    };
    input.onchange = paint;
    input.oninput = () => { if (mods.some(m => m.name.trim().toLowerCase() === input.value.trim().toLowerCase())) paint(); };   // picked from the list
  }
  // ----- employee-wise: choose employee → topic list opens
  function byEmp(pane, E, N) {
    pane.innerHTML = `<div class="panel"><div class="row g-2 mb-3"><div class="col-md-6"><label class="form-label small mb-1" for="em">1. Search or select employee by code or name (${E.length})</label><input id="em" class="form-control form-control-sm" list="em-list" placeholder="Type employee code or name…" autocomplete="off"><datalist id="em-list">${E.map(e => `<option value="${esc(empLabel(e))}">${esc(deptName(e))}</option>`).join('')}</datalist></div></div><div id="tl" class="text-muted small">Select an employee – training topics will open for selection.</div></div>`;
    const input = $('#em', pane);
    let shown = '';
    const pickEmp = () => {
      const v = input.value.trim().toLowerCase(), emp = E.find(e => empLabel(e).toLowerCase() === v) || E.find(e => String(e.code).toLowerCase() === v);
      if ((emp?.id || '') === shown) return; shown = emp?.id || '';
      if (!emp) { $('#tl', pane).innerHTML = 'Select an employee – training topics will open for selection.'; return; }
      $('#tl', pane).innerHTML = `<div class="small fw-semibold mb-1">2. Select training topics needed by ${esc(emp.name)} <span class="text-muted fw-normal">(${esc(emp.code)} · ${esc(deptName(emp))})</span></div><input id="q" class="form-control form-control-sm mb-2" placeholder="Search topics…">
        <div class="border rounded mb-2" style="max-height:300px;overflow:auto"><table class="table table-sm mb-0 align-middle" id="mt"><tbody>${mods.map(m => { const s = state_(emp, m.id, N); return `<tr data-n="${esc(`${m.name} ${nm('trainingCategories', m.categoryId)}`)}"><td style="width:34px"><input type="checkbox" class="pk" value="${m.id}" ${s ? 'disabled' : ''}></td><td>${esc(m.name)}</td><td class="small text-muted">${esc(nm('trainingCategories', m.categoryId))}</td><td>${hint(s)}</td></tr>`; }).join('') || '<tr><td class="p-3 text-muted">No training modules defined.</td></tr>'}</tbody></table></div>
        <div class="mb-3"><label class="form-label small mb-1">Other / external topic (optional)</label><input id="ct" class="form-control form-control-sm" placeholder="Type a topic that is not in the list"></div>${common}${write ? '<button class="btn btn-primary" id="sv"><i class="bi bi-check2-square"></i> Save training need(s)</button>' : ''}`;
      $('#q', pane).oninput = e => pane.querySelectorAll('#mt tr').forEach(r => r.classList.toggle('d-none', !matches(r.dataset.n || '', e.target.value)));
      $('#sv', pane)?.addEventListener('click', async ev => {
        const button = ev.currentTarget, items = [...pane.querySelectorAll('.pk:checked')].map(c => ({ emp, moduleId: c.value, topic: mod(c.value)?.name })), ct = $('#ct', pane).value.trim(); if (ct) items.push({ emp, moduleId: '', topic: ct });
        button.disabled = true; try { await submit(items, pane); } catch (x) { toast(x.message, 'error'); }
        button.disabled = false;
      });
    };
    input.onchange = pickEmp;
    input.oninput = () => { if (input.value.includes(' – ')) pickEmp(); };                   // picked from the list
  }
  // ----- consolidated list
  function listing(pane, E, N) {
    const canPlan = ['superAdmin', 'plantAdmin'].includes(role()), rows = N.slice().sort((a, b) => (a.status === 'Identified' ? 0 : 1) - (b.status === 'Identified' ? 0 : 1) || (a.targetDate || '').localeCompare(b.targetDate || ''));
    pane.innerHTML = `<div class="d-flex align-items-center mb-2"><span class="me-auto text-muted small">${canPlan ? 'Plant Admin can turn identified needs into a training plan (Training Planning).' : 'The Plant Admin converts identified needs into the training plan.'}</span>${canPlan ? '<button class="btn btn-sm btn-primary" id="mk">Create training plan from topic…</button>' : ''}</div>
      <input id="ns" class="form-control form-control-sm mb-2" placeholder="Search employee code, name, department or topic…" aria-label="Search identified needs"><div id="bd"></div><div id="nt"></div>`;
    let shownRows = rows, view, multi = null;
    const table = rows => (view = tableView($('#nt', pane), { rows, pageSize: 20, empty: 'No training needs found.',
      cols: [...(multi ? [multi.column] : []), { label: 'Employee', render: r => `${esc(r.employeeName)} <small class="text-muted">${esc(r.employeeCode)}</small>` }, { label: 'Department', render: r => esc(deptName(r)) }, { label: 'Topic', render: r => esc(r.topic) }, { label: 'Type', render: r => esc(r.trainingType) }, { label: 'Priority', render: r => badge(r.priority === 'High' ? 'Overdue' : r.priority === 'Medium' ? 'Due' : 'Pending') + ' ' + esc(r.priority) }, { label: 'Needed by', render: r => fmtDate(r.targetDate) }, { label: 'Reason', render: r => esc(r.reason) }, { label: 'Identified by', render: r => esc(r.identifiedByName) }, { label: 'Status', render: r => badge(r.status) }],
      actions: r => write && r.status === 'Identified' ? btn('del', 'x-circle', 'Withdraw this need', 'outline-danger') : '', onAction: async (a, r) => { if (!(await confirmBox(`Withdraw the need "${r.topic}" for ${r.employeeName}?`))) return; await save('trainingNeeds', r.id, { status: 'Rejected' }, { label: r.topic }); toast('Withdrawn'); reload(); } }));
    const show = () => { table(shownRows); multi?.sync(); };
    multi = multiDelete({ bar: $('#bd', pane), table: $('#nt', pane), visible: () => shownRows, redraw: show, after: reload, verb: 'Withdraw', title: 'identified needs', canPick: r => r.status === 'Identified',
      nameOf: r => `${r.employeeCode} ${r.topic}`, warning: 'Only needs not yet planned can be selected.', delOne: r => save('trainingNeeds', r.id, { status: 'Rejected' }, { label: r.topic }) });
    show();
    $('#ns', pane).oninput = e => { shownRows = rows.filter(r => matches(`${r.employeeCode} ${r.employeeName} ${deptName(r)} ${r.topic}`, e.target.value)); show(); };
    $('#mk', pane)?.addEventListener('click', () => {
      const topics = [...new Map(N.filter(n => n.status === 'Identified').map(n => [n.topicKey, n])).values()];
      if (!topics.length) return toast('No open needs to plan.', 'info');
      openForm({ title: 'Create training plan from identified needs', size: 'md', values: { topicKey: topics[0].topicKey, plannedDate: addDays(today(), 30) },
        fields: [{ key: 'topicKey', label: 'Topic', type: 'select', options: topics.map(n => ({ v: n.topicKey, l: `${n.topic} (${N.filter(x => x.topicKey === n.topicKey && x.status === 'Identified').length} employees)` })), required: true, col: 12 }, { key: 'plannedDate', label: 'Planned date', type: 'date', required: true, col: 6 }],
        onSubmit: async v => {
          const g = N.filter(x => x.topicKey === v.topicKey && x.status === 'Identified'), f = g[0], id = 'tp_' + Date.now().toString(36);
          await batchWrite([{ col: 'trainingPlans', id, data: { plantId: f.plantId, title: f.topic, departmentId: g.every(x => x.departmentId === f.departmentId) ? f.departmentId : '', trainingType: f.trainingType, moduleId: f.moduleId || '', plannedDate: v.plannedDate, status: 'Planned', objective: `Identified via TNI for: ${g.map(x => x.employeeName).join(', ')}` } }, ...g.map(x => ({ col: 'trainingNeeds', id: x.id, data: { status: 'Planned', planId: id }, merge: true }))]);
          toast('Training plan created – assign participants from Training Planning.'); reload();
        } });
    });
  }
  draw();
}
