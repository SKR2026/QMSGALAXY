// Competence test desk: pick an employee → topics by Section (Associate) or Department (STAMAN) → single or combined test, S1 before S2 … / Step 1 before Step 2 …
import { ref, state, isSuper, activePlant, myPlant, plantOpts, nm } from '../state.js';
import { list, listBy, batchWrite, save, general } from '../data.js';
import { $, esc, toast, badge, fmtDate, spinner } from '../ui.js';
import { today, addDays, OPEN } from '../calc.js';
import { STAGES, STAGE_NAMES, groupOf, topicMatches, orderOf, orderCode, orderTitle, lowestPending, notYetAssigned, attemptEvery, waitUntil, ATTEMPT_TEXT, isLocked, byOrder } from '../lib/qualify.js';
import { takeExam, examOf } from '../lib/readflow.js';
import { showExamQr } from '../examqr.js';

let picked = '';                                                   // the chosen employee survives refreshes

export async function render(pane) {
  pane.innerHTML = spinner();
  const [emps, assessments] = await Promise.all([list('employees'), list('assessments', [], { shared: true })]);
  const active = emps.filter(e => e.status === 'Active').sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const label = e => `${e.code} – ${e.name}`;
  const plants = plantOpts();
  pane.innerHTML = `<div class="panel mb-3"><h6>Dojo combined test for Associates (QR)</h6>
      <div class="d-flex flex-wrap gap-2 align-items-center"><span class="small text-muted me-auto">Associates scan, enter employee code and session PIN, and answer all their pending topics of one stage in a single paper.</span>
      ${isSuper() ? `<select class="form-select form-select-sm w-auto" id="tt-plant" aria-label="Plant">${plants.map(p => `<option value="${esc(p.v)}" ${p.v === activePlant() ? 'selected' : ''}>${esc(p.l)}</option>`).join('')}</select>` : ''}
      <select class="form-select form-select-sm w-auto" id="tt-stage" aria-label="Stage">${STAGES.map(s => `<option value="${s}">${s} – ${STAGE_NAMES[s]}</option>`).join('')}</select>
      <button class="btn btn-sm btn-primary" id="tt-qr"><i class="bi bi-qr-code"></i> Show QR</button></div></div>
    <div class="panel"><h6>Test one employee</h6>
      <input class="form-control mb-3" id="tt-emp" list="tt-list" placeholder="Type employee code or name…" autocomplete="off"><datalist id="tt-list">${active.map(e => `<option value="${esc(label(e))}"></option>`).join('')}</datalist>
      <div id="tt-body"></div></div>`;
  $('#tt-qr', pane).onclick = () => {
    const plant = isSuper() ? $('#tt-plant', pane).value : myPlant(), stage = $('#tt-stage', pane).value;
    if (!plant) return toast('Choose a plant', 'error');
    showExamQr({ id: `combo~${stage}~${plant}`, title: `Dojo combined test – ${stage} ${STAGE_NAMES[stage]}` });
  };
  const input = $('#tt-emp', pane), body = $('#tt-body', pane);
  let shown = '';                                                  // picking from the list fires "input" and later "change": load once
  const choose = () => {
    const v = input.value.trim().toLowerCase(), e = active.find(x => label(x).toLowerCase() === v) || active.find(x => String(x.code).toLowerCase() === v);
    if (e) { picked = e.id; if (shown !== e.id) { shown = e.id; show(e, body, assessments); } } else if (!v) { picked = shown = ''; body.innerHTML = ''; }
  };
  input.onchange = choose; input.oninput = () => { if (input.value.includes(' – ')) choose(); };
  const again = active.find(e => e.id === picked); if (again) { input.value = label(again); choose(); }
}

async function show(emp, box, assessments) {
  box.innerHTML = spinner();
  let asg;
  try { asg = await listBy('trainingAssignments', 'employeeId', emp.id); } catch (e) { box.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; return; }
  const modules = ref.byId.trainingModules, group = groupOf(emp.category, ref.masters, general().operatorKeyword);
  const mcq = assessments.filter(x => x.method === 'MCQ (online)' && x.active !== false && x.questions?.length);
  const examModules = new Set(mcq.map(x => x.moduleId));
  const every = attemptEvery(emp.category, ref.masters, general().operatorKeyword);
  const since = addDays(today(), -general().newJoinerWindowDays);
  const lowest = lowestPending([...asg, ...notYetAssigned(ref.trainingModules, asg, emp, group, since)], modules, examModules, group);
  const plantMcq = mcq.filter(x => [emp.plantId, 'ALL'].includes(x.plantId));
  // every topic that applies to this person, plus anything already assigned to them by name
  const ids = new Set([...ref.trainingModules.filter(m => topicMatches(m, emp, group)).map(m => m.id), ...asg.filter(a => OPEN.includes(a.status) && modules[a.moduleId]).map(a => a.moduleId)]);
  const rows = [...ids].map(id => {
    const m = modules[id], own = asg.filter(a => a.moduleId === id), open = own.find(a => OPEN.includes(a.status));
    const done = own.filter(a => a.status === 'Completed').sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || ''))[0];
    const failed = own.find(a => a.status === 'Failed'), exam = examOf(open || { moduleId: id }, plantMcq);
    const order = orderOf(open || { moduleId: id }, modules, group);
    const status = open ? open.status : failed ? 'Failed' : done ? 'Completed' : 'Not assigned';
    const locked = isLocked(order, lowest);
    const wait = open ? waitUntil(open, every, today()) : '';
    const can = !!exam && !locked && !wait && (open || status === 'Not assigned');
    return { id, m, order, name: m.name, open, done, exam, status, locked, wait, can };
  }).filter(r => r.exam || r.open || r.done || r.m.assessmentRequired).sort(byOrder);

  const where = group === 'Associate' ? `Section / process: <b>${esc(nm('sections', emp.sectionId) || 'not set')}</b>` : `Department: <b>${esc(nm('departments', emp.departmentId))}</b>`;
  const orders = [...new Set(rows.map(r => r.order))];
  box.innerHTML = `<div class="d-flex flex-wrap gap-2 align-items-center mb-2"><span class="badge text-bg-primary">${group}</span><span class="small">${where}</span>
      <span class="small text-muted">· Attempts: <b>${ATTEMPT_TEXT[every].toLowerCase()}</b> per topic</span>
      ${lowest ? `<span class="small text-muted">· Current ${group === 'Associate' ? 'stage' : 'step'} to qualify: <b>${orderCode(lowest, group)}</b></span>` : ''}
      <button class="btn btn-sm btn-outline-secondary ms-auto" data-refresh><i class="bi bi-arrow-repeat"></i> Refresh</button>
      <button class="btn btn-sm btn-success" data-combo disabled><i class="bi bi-play-fill"></i> Start combined test</button></div>
    ${group === 'Associate' && !emp.sectionId ? '<div class="alert alert-warning py-2 small">No Section is set on this employee, so only common topics are listed. Set it in Employee Management.</div>' : ''}
    ${!rows.length ? '<div class="alert alert-info">No assessment topics apply to this employee. Check the Section / Department on the training modules.</div>' : `<div class="table-responsive"><table class="table table-sm align-middle"><thead><tr><th style="width:36px"></th><th>Topic</th><th>Questions</th><th>Status</th><th>Score</th><th></th></tr></thead><tbody>
    ${orders.map(s => {
      const group_ = rows.filter(r => r.order === s), any = group_.some(r => r.can);
      return `<tr class="table-light"><td>${any ? `<input type="checkbox" class="form-check-input" data-all="${s}" aria-label="Select all ${orderCode(s, group) || 'other'} topics">` : ''}</td><td colspan="5"><b>${orderTitle(s, group)}</b>${group_[0].locked ? ` <span class="small text-muted"><i class="bi bi-lock"></i> opens after ${orderCode(lowest, group)} is passed</span>` : ''}</td></tr>` +
        group_.map(r => `<tr><td>${r.can ? `<input type="checkbox" class="form-check-input" data-t="${r.id}" data-s="${s}" aria-label="Select ${esc(r.name)}">` : r.locked ? '<i class="bi bi-lock text-muted"></i>' : ''}</td><td>${esc(r.name)}</td>
          <td>${r.exam ? r.exam.questions.length : '<span class="text-muted small">No question bank</span>'}</td><td>${badge(r.status)}${r.wait ? ` <span class="small text-muted">next attempt ${fmtDate(r.wait)}</span>` : ''}${r.done && !r.open ? ` <span class="small text-muted">${fmtDate(r.done.completedDate)}</span>` : ''}</td>
          <td>${(r.open || r.done)?.lastScore != null ? (r.open || r.done).lastScore + '%' : ''}</td><td class="text-end">${r.can ? `<button class="btn btn-sm btn-outline-success" data-one="${r.id}">Single test</button>` : ''}</td></tr>`).join('');
    }).join('')}</tbody></table></div>`}`;

  const boxes = () => [...box.querySelectorAll('[data-t]')];
  const sync = () => { const n = boxes().filter(c => c.checked).length, b = box.querySelector('[data-combo]'); b.disabled = !n; b.innerHTML = `<i class="bi bi-play-fill"></i> Start combined test${n ? ` (${n})` : ''}`; };
  box.onchange = e => {
    if (e.target.dataset.all !== undefined) boxes().filter(c => c.dataset.s === e.target.dataset.all).forEach(c => c.checked = e.target.checked);
    sync();
  };

  /** assigns what is not yet assigned, then opens one paper for the chosen topics */
  async function start(chosen) {
    const sel = rows.filter(r => chosen.includes(r.id)); if (!sel.length) return;
    const pendingLow = Math.min(...[lowest, ...sel.filter(r => !r.open).map(r => r.order)].filter(Boolean), Infinity);
    if (sel.some(r => isLocked(r.order, pendingLow))) return toast(`Qualify the ${orderCode(pendingLow, group)} topics first, then the later ones.`, 'error');
    try {
      const have = [];
      for (const r of sel) {
        if (r.open) { have.push(r.open.id); continue; }
        const nj = r.m.newJoinerApplies && emp.doj >= since;
        const data = { plantId: emp.plantId, employeeId: emp.id, employeeCode: emp.code, employeeName: emp.name, departmentId: emp.departmentId, sectionId: emp.sectionId || '', moduleId: r.id, moduleName: r.name, categoryId: r.m.categoryId || '',
          type: nj ? 'newJoiner' : 'existing', stage: group === 'Associate' ? r.m.stage || '' : '', status: 'Pending', dueDate: today(), attempts: 0, assessmentRequired: !!r.m.assessmentRequired, trainerName: emp.trainerName || state.profile.name || '' };
        if (nj) { const id = `${emp.id}__${r.id}`; await batchWrite([{ col: 'trainingAssignments', id, data }]); have.push(id); }
        else have.push(await save('trainingAssignments', null, data, { label: `${emp.code} ${r.name}` }));
      }
      const q = takeExam({ id: `combo~ids~${have.join('~')}`, title: sel.length === 1 ? sel[0].name : `Combined test – ${sel.length} topics` }, emp.code, () => show(emp, box, assessments));
      q?.el.addEventListener('hidden.bs.modal', () => show(emp, box, assessments), { once: true });      // closed half-way: still refresh
    } catch (e) { toast(e.message, 'error'); show(emp, box, assessments); }
  }
  box.onclick = e => {
    if (e.target.closest('[data-refresh]')) show(emp, box, assessments);
    else if (e.target.closest('[data-combo]')) start(boxes().filter(c => c.checked).map(c => c.dataset.t));
    else { const b = e.target.closest('[data-one]'); if (b) { b.disabled = true; start([b.dataset.one]); } }
  };
}
