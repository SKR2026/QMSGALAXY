// Employee self-service portal: assigned training, online MCQ assessments, history, certificates, skills, materials
import { state, ref, nm, mod, levelName, competencyScale, opts, isSuper } from '../state.js';
import { list, listBy, getOne, save, callFn, general } from '../data.js';
import { $, esc, openModal, toast, badge, fmtDate, tableView, spinner, btn } from '../ui.js';
import { openMaterial, assignmentFor, takeExam, examOf } from '../lib/readflow.js';
import { isOverdue, isOpen, today, addDays, skillCells, OPEN } from '../calc.js';
import { effStatus } from '../lib/assign.js';
import { makeCertificate, trainerOf } from '../certpdf.js';
import { lowestPending, notYetAssigned, groupOf, attemptEvery, waitUntil, isLocked, orderOf, orderCode, byOrder } from '../lib/qualify.js';
import { buildCard, mountCard } from '../lib/skillcard.js';
import { examFlow } from '../public.js';
import { openExtFeedback, openEffSheet, printExtFeedback, printEffSheet, pendingExternal, furtherCell, feedbackState, dtLabel, sheetDue, sheetState, sheetLate } from '../lib/trg.js';

export async function render(root) {
  const eid = state.profile.employeeId;
  if (!eid) { root.innerHTML = `<div class="alert alert-warning"><b>Your login is not linked to an employee record yet.</b><br>My Training needs your own employee record so assigned training, exams and certificates can be shown. ${isSuper() ? 'Open <b>User Management</b>, edit your own user, choose the plant and type your <b>Employee code</b>.' : 'Ask your Plant Admin (or the Super Admin) to open <b>User Management → Edit</b> on your login and enter your <b>Employee code</b>.'} The employee record must exist first under Employee Management.</div>`; return; }
  root.innerHTML = spinner();
  const [emp, asg, certs, comp, skills, assessments, mats] = await Promise.all([getOne('employees', eid), listBy('trainingAssignments', 'employeeId', eid), listBy('certificates', 'employeeId', eid),
    listBy('competencyRecords', 'employeeId', eid), list('skillMatrices', [], { shared: true }), list('assessments', [], { shared: true }), list('learningMaterials', [], { shared: true })]);
  const open = asg.filter(isOpen), over = open.filter(a => isOverdue(a)), soon = open.filter(a => !isOverdue(a) && a.dueDate <= addDays(today(), 7));
  root.innerHTML = `<div class="panel mb-3"><div class="d-flex align-items-center gap-3">${emp?.photo?.url ? `<img src="${esc(emp.photo.url)}" class="rounded-circle" width="56" height="56">` : '<i class="bi bi-person-circle display-5 text-primary"></i>'}
    <div><h5 class="mb-0">${esc(emp?.name)} <small class="text-muted">${esc(emp?.code)}</small></h5><div class="text-muted small">${esc(nm('departments', emp?.departmentId))} · ${esc(emp?.category || '')} · Joined ${fmtDate(emp?.doj)}</div></div></div></div>
    ${over.length ? `<div class="alert alert-danger"><i class="bi bi-exclamation-triangle"></i> ${over.length} training(s) overdue – please complete them as soon as possible.</div>` : ''}
    ${soon.length ? `<div class="alert alert-warning"><i class="bi bi-bell"></i> Reminder: ${soon.length} training(s) due within 7 days.</div>` : ''}
    <ul class="nav nav-tabs mb-3" id="mt">${[['open', 'Assigned training'], ['hist', 'Training history'], ['cert', 'Certificates'], ['card', 'My skill card'], ['skill', 'My skill matrix'], ['lib', 'Learning material'], ['trg', 'Feedback & effectiveness']].map(([k, l], i) => `<li class="nav-item"><a class="nav-link ${i ? '' : 'active'}" data-t="${k}" href="#">${l}</a></li>`).join('')}</ul><div id="mp"></div>`;
  const pane = $('#mp', root);
  const T = {
    open: () => { const n = combinable().length;
      pane.innerHTML = `${n > 1 ? `<div class="text-end mb-2"><button class="btn btn-sm btn-success" id="mt-combo"><i class="bi bi-ui-checks"></i> Combined test (${n} topics)</button></div>` : ''}<div id="mt-open"></div>`;
      $('#mt-combo', pane)?.addEventListener('click', combinedTest);
      tableView($('#mt-open', pane), {
      cols: [{ label: 'Stage / Step', render: r => esc(r.level || '') }, { label: 'Training', render: r => `<b>${esc(r.moduleName)}</b>${matsFor(r).length ? `<div class="small text-muted"><i class="bi bi-book"></i> ${matsFor(r).length} learning material${assess(r) ? ' · exam after reading' : ''}</div>` : ''}` },
        { label: 'What to do', render: r => nextStep(r) },
        { label: 'Due', render: r => fmtDate(r.dueDate) }, { label: 'Status', render: r => badge(effStatus(r)) }, { label: 'Tries', render: r => r.attempts || 0 }],
      rows: open.sort((a, b) => (order(a) || 999) - (order(b) || 999) || a.dueDate.localeCompare(b.dueDate)).concat(asg.filter(a => a.type === 'learning' && !a.ackAt && a.status !== 'Completed' && !open.includes(a))),
      onAction: (act, a) => act === 'take' ? takeQuiz(a, assess(a)) : act === 'read' ? readMaterial(a) : ack(a), empty: 'No pending training 🎉'
    }); },
    trg: async () => {
      pane.innerHTML = spinner();
      const [plansL, fbs, sheets] = await Promise.all([list('trainingPlans').catch(() => []), listBy('externalFeedback', 'employeeId', eid).catch(() => []), listBy('effectivenessSheets', 'employeeId', eid).catch(() => [])]);
      const pend = pendingExternal(asg, plansL, fbs), reload = () => T.trg(), todo = sheets.filter(x => x.status === 'Pending').length;
      pane.innerHTML = `<div class="panel mb-3"><div class="d-flex align-items-center mb-2"><h6 class="me-auto mb-0">External training feedback form <small class="text-muted">– submit within 24 hours of the training</small></h6><button class="btn btn-sm btn-primary" id="xf-new"><i class="bi bi-plus-lg"></i> New feedback form</button></div>
        ${pend.length ? `<div class="alert alert-warning py-2 small mb-2"><b>${pend.length} external training(s) need your feedback form.</b></div><div id="xf-pend" class="mb-3"></div>` : ''}<div id="xf-list"></div></div>
        <div class="panel"><h6>Training effectiveness sheet <small class="text-muted">– complete within 90 days of the training</small></h6>${todo ? `<div class="alert alert-warning py-2 small mb-2">${todo} sheet(s) waiting for you.</div>` : ''}<div id="ef-list"></div></div>`;
      if (pend.length) tableView($('#xf-pend', pane), { rows: pend, pageSize: 6, cols: [{ label: 'Training', render: x => `<b>${esc(x.plan.title)}</b>` }, { label: 'Trained on', render: x => fmtDate(x.trainingDate) }, { label: 'Submit by', render: x => esc(dtLabel(x.deadline)) }, { label: '', render: x => badge(new Date() > x.deadline ? 'Overdue' : 'Due') }],
        actions: () => '<button class="btn btn-sm btn-primary py-0" data-act="fill">Fill form</button>', onAction: (a, x) => openExtFeedback({ emp, prefill: x.prefill, onSaved: reload }) });
      tableView($('#xf-list', pane), { rows: fbs.sort((a, b) => (b.trainingDate || '').localeCompare(a.trainingDate || '')), pageSize: 6, empty: 'No feedback forms submitted yet.', cols: [{ label: 'Training', render: r => esc(r.topic) }, { label: 'Trained on', render: r => fmtDate(r.trainingDate) }, { label: 'Submitted', render: r => esc(dtLabel(new Date(r.submittedAt))) }, { label: '24 h', render: r => badge(feedbackState(r) === 'Submitted late' ? 'Late' : 'On time') }, { label: 'Further training', render: furtherCell }, { label: 'HOD sign', render: r => r.hodSign ? '<i class="bi bi-check-circle-fill text-success"></i>' : '<span class="text-muted">pending</span>' }],
        actions: () => btn('open', 'eye', 'Open') + ' ' + btn('print', 'printer', 'Print'), onAction: (a, r) => a === 'print' ? printExtFeedback(r) : openExtFeedback({ rec: r, emp, onSaved: reload }) });
      tableView($('#ef-list', pane), { rows: sheets.sort((a, b) => sheetDue(a).localeCompare(sheetDue(b))), pageSize: 6, empty: 'No effectiveness sheets yet. One is created automatically when you submit an external training feedback form.', cols: [{ label: 'Training', render: r => esc(r.topic) }, { label: 'Trained on', render: r => fmtDate(r.trainingDate) }, { label: 'Complete by', render: r => fmtDate(sheetDue(r)) }, { label: 'Status', render: r => badge(sheetState(r)) + (sheetLate(r) ? ' <span class="badge text-bg-danger">Late</span>' : '') }],
        actions: r => `<button class="btn btn-sm ${r.status === 'Pending' ? 'btn-primary' : 'btn-outline-secondary'} py-0" data-act="open">${r.status === 'Pending' ? 'Fill sheet' : 'View'}</button> ${btn('print', 'printer', 'Print')}`, onAction: (a, r) => a === 'print' ? printEffSheet(r) : openEffSheet({ rec: r, onSaved: reload }) });
      $('#xf-new', pane).onclick = () => openExtFeedback({ emp, onSaved: reload });
    },
    hist: () => tableView(pane, { cols: [{ label: 'Training', render: r => esc(r.moduleName) }, { label: 'Type', render: r => esc(r.type) }, { label: 'Completed', render: r => fmtDate(r.completedDate) }, { label: 'Score', render: r => r.lastScore != null ? r.lastScore + '%' : '' }, { label: 'Status', render: r => badge(effStatus(r)) }], rows: asg.filter(a => !isOpen(a)).sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || '')) }),
    cert: () => tableView(pane, { cols: [{ label: 'Certificate No', render: r => esc(r.certNo || '—') }, { label: 'Training', render: r => esc(r.moduleName) }, { label: 'Completed', render: r => fmtDate(r.completedDate) }, { label: 'Status', render: r => badge(r.status) }], rows: certs, actions: r => r.status === 'Issued' ? `<button class="btn btn-sm btn-outline-danger py-0" data-act="pdf"><i class="bi bi-file-earmark-pdf"></i> PDF</button>` : '', onAction: (a, c) => (async () => makeCertificate({ ...c, trainerName: await trainerOf(c), departmentName: nm('departments', c.departmentId) }))(), empty: 'No certificates yet.' }),
    card: () => mountCard(pane, emp, buildCard(emp, { skills, comp, asg, certs })),
    skill: () => {
      const cells = skillCells([emp], skills, comp), sc = competencyScale();
      pane.innerHTML = cells.length ? `<table class="table table-sm align-middle"><thead><tr><th>Skill</th><th>Required</th><th>Current</th><th style="width:35%">Progress</th></tr></thead><tbody>${cells.map(c => `<tr><td>${esc(c.skill.name)}</td><td>${esc(levelName(c.required))}</td><td>${esc(levelName(c.actual))}</td><td><div class="progress" style="height:14px"><div class="progress-bar ${c.gap ? 'bg-warning' : 'bg-success'}" style="width:${Math.min(100, 100 * c.actual / Math.max(1, c.required))}%"></div></div></td></tr>`).join('')}</tbody></table>` : '<p class="text-muted">No skills defined for your department yet.</p>';
    },
    lib: () => {
      const rows = mats.filter(m => m.status !== 'Obsolete' && (!m.departmentId || m.departmentId === emp?.departmentId));
      tableView(pane, { cols: [{ label: 'Title', render: r => esc(r.title) }, { label: 'Category', render: r => esc(r.category) }, { label: 'Scope', render: r => esc(r.scope) }, { label: 'Rev', render: r => esc(r.version || '1') }, ], rows, actions: r => r.file?.url ? btn('view', 'eye', 'Read online', 'outline-primary') : '', onAction: (act, r) => openMaterial(r, assignmentFor(r, asg), ctx()) });
    }
  };
  // learning material of an assignment: the one it was assigned from, or any material linked to its training module (or whose exam belongs to that module)
  const matsFor = a => mats.filter(m => m.status !== 'Obsolete' && m.file?.url && (m.id === a.materialId || (a.moduleId && (m.moduleId === a.moduleId || assessments.find(x => x.id === m.examId)?.moduleId === a.moduleId))));
  const assess = a => { const m = mod(a.moduleId); return (m?.assessmentRequired || a.assessmentRequired || matsFor(a).length) && a.status !== 'Failed' ? examOf(a, assessments.filter(x => x.method === 'MCQ (online)')) : null; };
  // the single next action for a row: read first (if there is material), then the exam
  // S1 before S2 …: a later stage stays locked until the earlier topics are qualified
  const examModules = new Set(assessments.filter(x => x.method === 'MCQ (online)' && x.active !== false && x.questions?.length).map(x => x.moduleId));
  const group = groupOf(emp?.category, ref.masters, general().operatorKeyword);
  const todo = emp ? notYetAssigned(ref.trainingModules, asg, emp, group, addDays(today(), -general().newJoinerWindowDays)) : [];
  const lowest = lowestPending([...asg, ...todo], ref.byId.trainingModules, examModules, group), order = a => orderOf(a, ref.byId.trainingModules, group), locked = a => isLocked(order(a), lowest);
  asg.forEach(a => { a.level = orderCode(order(a), group); });
  const every = attemptEvery(emp?.category, ref.masters, general().operatorKeyword), wait = a => waitUntil(a, every, today());
  const combinable = () => open.filter(a => OPEN.includes(a.status) && !locked(a) && !wait(a) && assess(a) && !(matsFor(a).length && !a.ackAt)).sort((a, b) => byOrder({ order: order(a), name: a.moduleName }, { order: order(b), name: b.moduleName }));
  const combinedTest = () => {
    const list_ = combinable();
    const m = openModal('Combined test – choose topics', list_.map(a => `<div class="form-check py-1"><input class="form-check-input" type="checkbox" value="${a.id}" id="cb-${a.id}" checked><label class="form-check-label" for="cb-${a.id}">${a.level ? `<b>${a.level}</b> · ` : ''}${esc(a.moduleName)}</label></div>`).join(''),
      { size: 'md', footer: '<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-success" data-go><i class="bi bi-play-fill"></i> Start test</button>' });
    m.el.querySelector('[data-go]').onclick = () => {
      const ids = [...m.el.querySelectorAll('input:checked')].map(c => c.value); if (!ids.length) return toast('Select at least one topic', 'error');
      m.el.addEventListener('hidden.bs.modal', () => takeExam({ id: `combo~ids~${ids.join('~')}`, title: `Combined test – ${ids.length} topic(s)` }, emp?.code, () => render(root)), { once: true }); m.close();
    };
  };
  const nextStep = r => locked(r) ? `<span class="text-muted small"><i class="bi bi-lock"></i> Opens after ${orderCode(lowest, group)} is passed</span>` : wait(r) ? `<span class="text-muted small"><i class="bi bi-clock"></i> Next attempt from ${fmtDate(wait(r))}</span>` : matsFor(r).length && !r.ackAt ? `<button class="btn btn-sm btn-primary" data-act="read"><i class="bi bi-book"></i> Read material</button>`
    : assess(r) ? `<button class="btn btn-sm btn-success" data-act="take"><i class="bi bi-pencil-square"></i> Take exam</button>`
    : r.type === 'learning' && !r.materialId ? `<button class="btn btn-sm btn-outline-success" data-act="ack">Mark as read</button>` : '<span class="text-muted small">Your trainer will complete this</span>';
  const show = k => { root.querySelectorAll('#mt .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === k)); T[k](); };
  $('#mt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  const ctx = () => ({ assessments, code: emp?.code, onDone: () => render(root) });
  const readMaterial = a => { const mat = matsFor(a)[0]; return mat ? openMaterial(mat, a, ctx()) : toast('This material is no longer available.', 'error'); };
  const ack = async a => { await save('trainingAssignments', a.id, { ackAt: new Date().toISOString() }, { label: a.moduleName }); toast('Acknowledged'); render(root); };
  show('open');

  function takeQuiz(a, as) { takeExam(as, emp?.code, () => render(root)); }
}
