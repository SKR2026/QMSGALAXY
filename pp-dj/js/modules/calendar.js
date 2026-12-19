// Training Calendar – monthly grid + annual overview (plan vs actual)
import { ref, opts, isEmployee, state, activePlant, nm } from '../state.js';
import { list, listBy, getOne } from '../data.js';
import { $, esc, openModal, badge, fmtDate } from '../ui.js';
import { MONTHS, pct, today } from '../calc.js';
import { printElement, toExcel, toPDF } from '../exporter.js';

export async function render(root) {
  let plans = await list('trainingPlans'), mine = [], dept = '';
  if (isEmployee()) {
    const emp = await getOne('employees', state.profile.employeeId); dept = emp?.departmentId || '';
    mine = await listBy('trainingAssignments', 'employeeId', state.profile.employeeId);
    plans = plans.filter(p => !p.departmentId || p.departmentId === dept);
  }
  const S = { y: new Date().getFullYear(), m: new Date().getMonth(), view: 'month', dept: '', cat: '' };
  root.innerHTML = `<div class="d-flex flex-wrap gap-2 align-items-center mb-3 no-print">
    <div class="btn-group btn-group-sm"><button class="btn btn-outline-primary active" data-v="month">Monthly</button><button class="btn btn-outline-primary" data-v="year">Annual</button></div>
    <div class="btn-group btn-group-sm"><button class="btn btn-outline-secondary" id="prev">‹</button><button class="btn btn-outline-secondary disabled" id="lab" style="min-width:140px"></button><button class="btn btn-outline-secondary" id="next">›</button></div>
    ${isEmployee() ? '' : `<select id="cd" class="form-select form-select-sm w-auto"><option value="">All departments</option>${opts('departments', { plantId: activePlant() }).map(o => `<option value="${o.v}">${esc(o.l)}</option>`).join('')}</select>`}
    <select id="cc" class="form-select form-select-sm w-auto"><option value="">All categories</option>${opts('trainingCategories').map(o => `<option value="${o.v}">${esc(o.l)}</option>`).join('')}</select>
    <button class="btn btn-sm btn-outline-success ms-auto" id="cxl"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" id="cpf"><i class="bi bi-file-earmark-pdf"></i> PDF</button><button class="btn btn-sm btn-outline-secondary" id="pr"><i class="bi bi-printer"></i> Print</button></div><div id="cal"></div>`;
  const flt = () => plans.filter(p => (!S.dept || p.departmentId === S.dept) && (!S.cat || p.categoryId === S.cat));
  const evClass = p => p.status === 'Completed' ? 'done' : p.status === 'Cancelled' ? 'cancel' : '';
  function month() {
    $('#lab', root).textContent = `${MONTHS[S.m]} ${S.y}`;
    const first = new Date(S.y, S.m, 1), start = new Date(S.y, S.m, 1 - first.getDay()), pad = n => String(n).padStart(2, '0'), cells = [];
    const ps = flt(), due = mine.filter(a => !['Cancelled'].includes(a.status));
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const ev = ps.filter(p => (p.actualDate || p.plannedDate) === key).map(p => `<div class="cal-ev ${evClass(p)}" data-p="${p.id}" title="${esc(p.title)}">${esc(p.title)}</div>`).join('');
      const dv = due.filter(a => a.dueDate === key).map(a => `<div class="cal-ev ${a.status === 'Completed' ? 'done' : ''}" style="border-left-color:#f2994a" title="Due: ${esc(a.moduleName)}">⏰ ${esc(a.moduleName)}</div>`).join('');
      cells.push(`<div class="cal-day ${d.getMonth() !== S.m ? 'other' : ''} ${key === today() ? 'border border-primary' : ''}"><b>${d.getDate()}</b>${ev}${dv}</div>`);
    }
    $('#cal', root).innerHTML = `<div class="cal-grid mb-1 text-center fw-semibold small">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<div>${d}</div>`).join('')}</div><div class="cal-grid">${cells.join('')}</div>
      <div class="small text-muted mt-2"><span class="cal-ev d-inline-block">Planned</span> <span class="cal-ev done d-inline-block">Completed</span> <span class="cal-ev cancel d-inline-block">Cancelled</span></div>`;
  }
  function year() {
    $('#lab', root).textContent = S.y; const ps = flt().filter(p => (p.plannedDate || '').startsWith(S.y));
    $('#cal', root).innerHTML = `<div class="panel"><h6>Annual training plan vs actual – ${S.y}</h6><table class="table table-sm align-middle"><thead><tr><th>Month</th><th>Planned</th><th>Completed</th><th>In progress</th><th>Postponed / cancelled</th><th style="width:30%">Achievement</th></tr></thead><tbody>${MONTHS.map((n, i) => {
      const k = `${S.y}-${String(i + 1).padStart(2, '0')}`, l = ps.filter(p => p.plannedDate.startsWith(k)), live = l.filter(p => p.status !== 'Cancelled'), d = live.filter(p => p.status === 'Completed').length;
      return `<tr style="cursor:pointer" data-m="${i}"><td>${n}</td><td>${live.length}</td><td>${d}</td><td>${l.filter(p => p.status === 'In Progress').length}</td><td>${l.filter(p => ['Postponed', 'Cancelled'].includes(p.status)).length}</td><td><div class="progress" style="height:14px"><div class="progress-bar" style="width:${pct(d, live.length)}%">${live.length ? pct(d, live.length) + '%' : ''}</div></div></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  const draw = () => S.view === 'month' ? month() : year();
  root.addEventListener('click', e => {
    const v = e.target.closest('[data-v]'); if (v) { S.view = v.dataset.v; root.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('active', b === v)); draw(); }
    const mm = e.target.closest('tr[data-m]'); if (mm) { S.m = Number(mm.dataset.m); S.view = 'month'; root.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === 'month')); draw(); }
    const ev = e.target.closest('[data-p]'); if (ev) {
      const p = plans.find(x => x.id === ev.dataset.p);
      openModal(p.title, `<dl class="row mb-0"><dt class="col-4">Training ID</dt><dd class="col-8">${esc(p.trainingId)}</dd><dt class="col-4">Category</dt><dd class="col-8">${esc(nm('trainingCategories', p.categoryId))}</dd><dt class="col-4">Department</dt><dd class="col-8">${esc(nm('departments', p.departmentId) || 'All')}</dd><dt class="col-4">Planned / Actual</dt><dd class="col-8">${fmtDate(p.plannedDate)} / ${fmtDate(p.actualDate) || '–'}</dd><dt class="col-4">Duration (hrs)</dt><dd class="col-8">${p.plannedDuration ?? '–'} / ${p.actualDuration ?? '–'}</dd><dt class="col-4">Trainer</dt><dd class="col-8">${esc(p.trainerName)}</dd><dt class="col-4">Objective</dt><dd class="col-8">${esc(p.objective)}</dd><dt class="col-4">Status</dt><dd class="col-8">${badge(p.status)}</dd></dl>`, { size: 'md' });
    }
  });
  $('#prev', root).onclick = () => { if (S.view === 'year') S.y--; else { S.m--; if (S.m < 0) { S.m = 11; S.y--; } } draw(); };
  $('#next', root).onclick = () => { if (S.view === 'year') S.y++; else { S.m++; if (S.m > 11) { S.m = 0; S.y++; } } draw(); };
  $('#cd', root) && ($('#cd', root).onchange = e => { S.dept = e.target.value; draw(); }); $('#cc', root).onchange = e => { S.cat = e.target.value; draw(); };
  const exp = () => {                                    // plans of the month / year on screen (respects the department & category filters)
    const k = S.view === 'month' ? `${S.y}-${String(S.m + 1).padStart(2, '0')}` : String(S.y);
    const rows = flt().filter(p => (p.actualDate || p.plannedDate || '').startsWith(k)).sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || ''));
    const cols = [{ label: 'Planned date', exp: p => p.plannedDate }, { label: 'Actual date', exp: p => p.actualDate || '' }, { label: 'Training ID', exp: p => p.trainingId || '' }, { label: 'Training', exp: p => p.title }, { label: 'Category', exp: p => nm('trainingCategories', p.categoryId) }, { label: 'Department', exp: p => nm('departments', p.departmentId) || 'All' }, { label: 'Status', exp: p => p.status }];
    return { cols, rows, title: `Training Calendar ${S.view === 'month' ? MONTHS[S.m] + ' ' : ''}${S.y}` };
  };
  $('#cxl', root).onclick = () => { const e = exp(); toExcel(`training_calendar_${S.y}${S.view === 'month' ? '_' + String(S.m + 1).padStart(2, '0') : ''}`, e.cols, e.rows, 'Calendar'); };
  $('#cpf', root).onclick = () => { const e = exp(); toPDF(`training_calendar_${S.y}`, e.title, e.cols, e.rows); };
  $('#pr', root).onclick = () => printElement($('#cal', root), `Training Calendar ${S.view === 'month' ? MONTHS[S.m] + ' ' : ''}${S.y}`);
  draw();
}
