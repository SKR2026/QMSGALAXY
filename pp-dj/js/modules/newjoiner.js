// New Joiner Training: 4-stage tracker generated automatically from joining date
import { crudPage, plantCol } from '../crud.js';
import { ref, state, opts, canWrite, nm } from '../state.js';
import { list, listBy, callFn, general, remove } from '../data.js';
import { $, esc, openModal, toast, badge, fmtDate, tableView, drill } from '../ui.js';
import { addDays, today, isOverdue, pct, OPEN } from '../calc.js';
import { assignmentCols, assignmentActions, handleAssignmentAction } from '../lib/assign.js';
import { multiDelete } from '../lib/multidel.js';
import { groupOf, orderOf, orderCode } from '../lib/qualify.js';
import { activePlant } from '../state.js';

const STAGES = [['S1', 'Induction'], ['S2', 'Departmental'], ['S3', 'Practical / OJT'], ['S4', 'Final Assessment']];

async function build() {
  const win = general().newJoinerWindowDays, since = addDays(today(), -win);
  const [emps, asg] = await Promise.all([list('employees'), list('trainingAssignments', [])]);
  const nj = asg.filter(a => a.type === 'newJoiner'), by = new Map();
  nj.forEach(a => { if (!by.has(a.employeeId)) by.set(a.employeeId, []); by.get(a.employeeId).push(a); });
  return emps.filter(e => e.status === 'Active' && (e.doj >= since || by.has(e.id) && by.get(e.id).some(a => OPEN.includes(a.status)))).map(e => {
    const l = by.get(e.id) || [], stg = {}, group = groupOf(e.category, ref.masters, general().operatorKeyword);
    l.forEach(a => { a.order = orderOf(a, ref.byId.trainingModules, group); a.level = orderCode(a.order, group); });
    const next = Math.min(...l.filter(a => OPEN.includes(a.status)).map(a => a.order).filter(Boolean), Infinity), current = Number.isFinite(next) ? orderCode(next, group) : '';
    STAGES.forEach(([k]) => { const s = group === 'Associate' ? l.filter(a => a.stage === k) : [], c = s.filter(a => a.status === 'Completed').length; stg[k] = s.length ? pct(c, s.length) : null; });
    const done = l.filter(a => a.status === 'Completed').length, overall = l.length ? pct(done, l.length) : 0;
    const nstatus = !l.length ? 'Not Generated' : done === l.length ? 'Completed' : l.some(a => isOverdue(a)) ? 'Overdue' : done || l.some(a => a.status === 'In Progress') ? 'In Progress' : 'Pending';
    return { ...e, group, current, asg: l, stg, overall, nstatus, pendingCnt: l.filter(a => OPEN.includes(a.status)).length, overdueCnt: l.filter(a => isOverdue(a)).length, daysIn: Math.floor((Date.now() - new Date(e.doj)) / 864e5) };
  });
}

export async function render(root) {
  const canGen = canWrite('newjoiner');
  crudPage(root, {
    title: 'New Joiner Training Tracker', collection: 'employees', write: false, exportName: 'new_joiner_tracker', load: build,
    columns: [plantCol(), { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'departmentId', label: 'Department', lookup: 'departments' }, { label: 'DOJ', render: r => fmtDate(r.doj), exp: r => r.doj },
      { label: 'Days', render: r => r.daysIn, exp: r => r.daysIn },
      ...STAGES.map(([k, n]) => ({ label: n, render: r => r.stg[k] == null ? '<span class="text-muted">–</span>' : `${r.stg[k]}%`, exp: r => r.stg[k] ?? '' })),
      { label: 'Current stage / step', render: r => esc(r.current || '–'), exp: r => r.current },
      { label: 'Overall', render: r => `<div class="progress" style="height:14px;min-width:90px"><div class="progress-bar ${r.overall >= 100 ? 'bg-success' : ''}" style="width:${r.overall}%">${r.overall}%</div></div>`, exp: r => r.overall },
      { label: 'Pending', render: r => r.pendingCnt, exp: r => r.pendingCnt }, { label: 'Overdue', render: r => r.overdueCnt ? `<b class="text-danger">${r.overdueCnt}</b>` : 0, exp: r => r.overdueCnt },
      { label: 'Status', render: r => r.nstatus === 'Not Generated' ? '<span class="badge text-bg-light border">Not generated</span>' : badge(r.nstatus), exp: r => r.nstatus }],
    filters: [{ key: 'departmentId', label: 'Department', options: () => opts('departments', { plantId: activePlant() }) }, { key: 'nstatus', label: 'Status', options: ['Not Generated', 'Pending', 'In Progress', 'Overdue', 'Completed'] }],
    toolbar: canGen ? [{ id: 'gen', label: 'Generate training for all joiners', icon: 'magic' }] : [],
    onToolbar: async (id, reload) => {
      try { const r = await callFn('generateNewJoinerTraining', { all: true, plantId: activePlant() }); toast(`${r.created} new assignment(s) generated for ${r.employees} employee(s)`); reload(); } catch (e) { toast(e.message, 'error'); }
    },
    rowActions: [{ act: 'open', icon: 'list-check', title: 'Open stage-wise training' }, ...(canGen ? [{ act: 'regen', icon: 'arrow-repeat', title: 'Generate / refresh training' }] : [])],
    onAction: async (act, row, reload) => {
      if (act === 'regen') { try { const r = await callFn('generateNewJoinerTraining', { employeeId: row.id }); toast(`${r.created} assignment(s) added`); reload(); } catch (e) { toast(e.message, 'error'); } }
      else openEmployee(row, reload);
    }
  });
}

async function openEmployee(emp, parentReload) {
  const m = openModal(`New joiner – ${emp.code} ${emp.name}`, '<div data-bd></div><div data-t></div>', { size: 'xl' });
  let rows = [], multi, table;
  const load = async () => {
    rows = (await listBy('trainingAssignments', 'employeeId', emp.id)).filter(a => a.type === 'newJoiner')
      .map(a => { const order = orderOf(a, ref.byId.trainingModules, emp.group); return { ...a, order, level: orderCode(order, emp.group) }; })
      .sort((a, b) => (a.order || 999) - (b.order || 999) || (a.dueDate || '').localeCompare(b.dueDate || ''));
    multi ??= multiDelete({ bar: $('[data-bd]', m.el), table: $('[data-t]', m.el), visible: () => rows, redraw: () => { table.redraw(); multi.sync(); }, canPick: a => a.status !== 'Completed', title: `${emp.code} ${emp.name}`,
      nameOf: a => a.moduleName, warning: 'Completed trainings cannot be selected.', delOne: a => remove('trainingAssignments', a.id, `${a.employeeCode} ${a.moduleName}`, a.plantId), after: async () => { await load(); parentReload(); } });
    table = tableView($('[data-t]', m.el), {
      cols: [...(multi ? [multi.column] : []), { label: emp.group === 'Associate' ? 'Stage' : 'Step', render: r => esc(emp.group === 'Associate' ? STAGES.find(s => s[0] === r.level)?.[1] || r.level : r.level) }, ...assignmentCols().filter(c => !['Code', 'Employee', 'Dept', 'Stage / Step'].includes(c.label))], rows, pageSize: 50,
      actions: r => assignmentActions.filter(a => (!a.show || a.show(r)) && canWrite('newjoiner')).map(a => `<button class="btn btn-sm btn-${a.cls || 'outline-secondary'} py-0 px-1" data-act="${a.act}" title="${esc(a.title)}"><i class="bi bi-${a.icon}"></i></button>`).join(' '),
      onAction: (act, a) => handleAssignmentAction(act, a, () => { load(); parentReload(); })
    });
    multi?.sync();
  };
  load();
}
