// Employee self-service portal: assigned training, online MCQ assessments, history, certificates, skills, materials
import { state, ref, nm, mod, levelName, competencyScale, opts } from '../state.js';
import { list, listBy, getOne, save, callFn } from '../data.js';
import { $, esc, openModal, toast, badge, fmtDate, tableView, spinner } from '../ui.js';
import { isOverdue, isOpen, today, addDays, skillCells, OPEN } from '../calc.js';
import { effStatus } from '../lib/assign.js';
import { makeCertificate } from '../certpdf.js';
import { buildCard, mountCard } from '../lib/skillcard.js';
import { pendingExam, clearPendingExam } from '../examqr.js';
import { tx, examLang, setExamLang, LANGS, langName } from '../i18n.js';

export async function render(root) {
  const eid = state.profile.employeeId;
  if (!eid) { root.innerHTML = '<div class="alert alert-warning">Your login is not linked to an employee record yet. Ask your Plant Admin.</div>'; return; }
  root.innerHTML = spinner();
  const [emp, asg, certs, comp, skills, assessments, mats] = await Promise.all([getOne('employees', eid), listBy('trainingAssignments', 'employeeId', eid), listBy('certificates', 'employeeId', eid),
    listBy('competencyRecords', 'employeeId', eid), list('skillMatrices', [], { shared: true }), list('assessments', [], { shared: true }), list('learningMaterials', [], { shared: true })]);
  const open = asg.filter(isOpen), over = open.filter(a => isOverdue(a)), soon = open.filter(a => !isOverdue(a) && a.dueDate <= addDays(today(), 7));
  root.innerHTML = `<div class="panel mb-3"><div class="d-flex align-items-center gap-3">${emp?.photo?.url ? `<img src="${esc(emp.photo.url)}" class="rounded-circle" width="56" height="56">` : '<i class="bi bi-person-circle display-5 text-primary"></i>'}
    <div><h5 class="mb-0">${esc(emp?.name)} <small class="text-muted">${esc(emp?.code)}</small></h5><div class="text-muted small">${esc(nm('departments', emp?.departmentId))} · ${esc(emp?.category || '')} · Joined ${fmtDate(emp?.doj)}</div></div></div></div>
    ${over.length ? `<div class="alert alert-danger"><i class="bi bi-exclamation-triangle"></i> ${over.length} training(s) overdue – please complete them as soon as possible.</div>` : ''}
    ${soon.length ? `<div class="alert alert-warning"><i class="bi bi-bell"></i> Reminder: ${soon.length} training(s) due within 7 days.</div>` : ''}
    <ul class="nav nav-tabs mb-3" id="mt">${[['open', 'Assigned training'], ['hist', 'Training history'], ['cert', 'Certificates'], ['card', 'My skill card'], ['skill', 'My skill matrix'], ['lib', 'Learning material']].map(([k, l], i) => `<li class="nav-item"><a class="nav-link ${i ? '' : 'active'}" data-t="${k}" href="#">${l}</a></li>`).join('')}</ul><div id="mp"></div>`;
  const pane = $('#mp', root);
  const T = {
    open: () => tableView(pane, {
      cols: [{ label: 'Training', render: r => `<b>${esc(r.moduleName)}</b>` }, { label: 'Due', render: r => fmtDate(r.dueDate) }, { label: 'Status', render: r => badge(effStatus(r)) }, { label: 'Tries', render: r => r.attempts || 0 }],
      rows: open.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).concat(asg.filter(a => a.type === 'learning' && !a.ackAt && a.status !== 'Completed' && !open.includes(a))),
      actions: r => assess(r) ? `<button class="btn btn-sm btn-primary py-0" data-act="take">Take assessment</button>` : r.type === 'learning' ? `<button class="btn btn-sm btn-outline-success py-0" data-act="ack">Mark as read</button>` : '',
      onAction: (act, a) => act === 'take' ? takeQuiz(a, assess(a)) : ack(a), empty: 'No pending training 🎉'
    }),
    hist: () => tableView(pane, { cols: [{ label: 'Training', render: r => esc(r.moduleName) }, { label: 'Type', render: r => esc(r.type) }, { label: 'Completed', render: r => fmtDate(r.completedDate) }, { label: 'Score', render: r => r.lastScore != null ? r.lastScore + '%' : '' }, { label: 'Status', render: r => badge(effStatus(r)) }], rows: asg.filter(a => !isOpen(a)).sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || '')) }),
    cert: () => tableView(pane, { cols: [{ label: 'Certificate No', render: r => esc(r.certNo || '—') }, { label: 'Training', render: r => esc(r.moduleName) }, { label: 'Completed', render: r => fmtDate(r.completedDate) }, { label: 'Status', render: r => badge(r.status) }], rows: certs, actions: r => r.status === 'Issued' ? `<button class="btn btn-sm btn-outline-danger py-0" data-act="pdf"><i class="bi bi-file-earmark-pdf"></i> PDF</button>` : '', onAction: (a, c) => makeCertificate({ ...c, departmentName: nm('departments', c.departmentId) }), empty: 'No certificates yet.' }),
    card: () => mountCard(pane, emp, buildCard(emp, { skills, comp, asg, certs })),
    skill: () => {
      const cells = skillCells([emp], skills, comp), sc = competencyScale();
      pane.innerHTML = cells.length ? `<table class="table table-sm align-middle"><thead><tr><th>Skill</th><th>Required</th><th>Current</th><th style="width:35%">Progress</th></tr></thead><tbody>${cells.map(c => `<tr><td>${esc(c.skill.name)}</td><td>${esc(levelName(c.required))}</td><td>${esc(levelName(c.actual))}</td><td><div class="progress" style="height:14px"><div class="progress-bar ${c.gap ? 'bg-warning' : 'bg-success'}" style="width:${Math.min(100, 100 * c.actual / Math.max(1, c.required))}%"></div></div></td></tr>`).join('')}</tbody></table>` : '<p class="text-muted">No skills defined for your department yet.</p>';
    },
    lib: () => {
      const rows = mats.filter(m => m.status !== 'Obsolete' && (!m.departmentId || m.departmentId === emp?.departmentId));
      tableView(pane, { cols: [{ label: 'Title', render: r => esc(r.title) }, { label: 'Category', render: r => esc(r.category) }, { label: 'Scope', render: r => esc(r.scope) }, { label: 'Rev', render: r => esc(r.version || '1') }, { label: 'File', render: r => r.file?.url ? `<a href="${esc(r.file.url)}" target="_blank">Open</a>` : '' }], rows });
    }
  };
  const assess = a => { const m = mod(a.moduleId); return (m?.assessmentRequired || a.assessmentRequired) && a.status !== 'Failed' ? assessments.find(x => x.moduleId === a.moduleId && x.active !== false && x.method === 'MCQ (online)' && x.questions?.length) : null; };
  const show = k => { root.querySelectorAll('#mt .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === k)); T[k](); };
  $('#mt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  const ack = async a => { await save('trainingAssignments', a.id, { ackAt: new Date().toISOString() }, { label: a.moduleName }); toast('Acknowledged'); render(root); };
  show('open');
  const wanted = pendingExam();                       // opened by scanning an exam QR code
  if (wanted) {
    clearPendingExam();
    const hit = open.map(a => [a, assess(a)]).find(([, x]) => x?.id === wanted);
    if (hit) takeQuiz(hit[0], hit[1]);
    else root.insertAdjacentHTML('afterbegin', '<div class="alert alert-warning alert-dismissible">The exam you scanned is not pending for you (it may not be assigned to you, already passed, or closed). Please contact your trainer.<button class="btn-close" data-bs-dismiss="alert"></button></div>');
  }

  function takeQuiz(a, as) {
    // exam language: English + every language in which at least one question has been translated by the trainer
    const avail = ['en', ...LANGS.map(l => l[0]).filter(c => c !== 'en' && as.questions.some(q => q.tr?.[c]?.text))];
    let ql = avail.includes(examLang()) ? examLang() : 'en';
    const t = (k, v) => tx(ql, k, v);                    // exam-window labels follow the exam language const picked = {};
    const view = q => { const x = ql !== 'en' ? q.tr?.[ql] : null; return { text: x?.text || q.text, opts: q.options.map((o, j) => x?.options?.[j] || o) }; };
    const body = () => as.questions.map((q, i) => { const v = view(q); return `<div class="mb-3"><b>${i + 1}. ${esc(v.text)}</b> <small class="text-muted">${t('({n} mark)', { n: q.marks })}</small>${v.opts.map((o, j) => `<div class="form-check"><input class="form-check-input" type="radio" name="${q.id}" value="${j}" id="${q.id}_${j}" ${picked[q.id] === j ? 'checked' : ''}><label class="form-check-label" for="${q.id}_${j}">${esc(o)}</label></div>`).join('')}</div>`; }).join('');
    const m = openModal(as.title, `${avail.length > 1 ? `<div class="d-flex align-items-center gap-2 mb-3"><i class="bi bi-translate text-info"></i><label class="small fw-semibold mb-0">${t('Exam language')}</label><select id="qlang" class="form-select form-select-sm w-auto">${avail.map(c => `<option value="${c}" ${c === ql ? 'selected' : ''}>${langName(c)}</option>`).join('')}</select></div>` : ''}
      <p class="text-muted small">${esc(as.instructions || '')} ${t('Pass mark: {p}%. Attempt {a}.', { p: as.passPct, a: (a.attempts || 0) + 1 })}</p><div id="qbody" lang="${ql}">${body()}</div>`,
      { size: 'lg', footer: `<button class="btn btn-light" data-bs-dismiss="modal">${t('Cancel')}</button><button class="btn btn-primary" id="sub">${t('Submit answers')}</button>` });
    const grab = () => as.questions.forEach(q => { const c = m.el.querySelector(`[name="${q.id}"]:checked`); if (c) picked[q.id] = Number(c.value); });
    const ql$ = $('#qlang', m.el); if (ql$) ql$.onchange = () => { grab(); ql = ql$.value; setExamLang(ql); const qb = $('#qbody', m.el); qb.lang = ql; qb.innerHTML = body(); };
    $('#sub', m.el).onclick = async () => {
      grab(); const answers = { ...picked };
      if (Object.keys(answers).length < as.questions.length && !confirm(t('Some questions are unanswered. Submit anyway?'))) return;
      $('#sub', m.el).disabled = true;
      try {
        const r = await callFn('submitAssessment', { assignmentId: a.id, assessmentId: as.id, answers }); m.close();
        openModal(t('Result'), `<div class="text-center py-3"><div class="display-4 ${r.result === 'Pass' ? 'text-success' : 'text-danger'}">${r.pct}%</div><h5>${r.result === 'Pass' ? t('Passed 🎉') : t('Not passed')}</h5><p class="text-muted">${r.result === 'Pass' ? t('Training completed.') : r.status === 'Failed' ? t('Maximum attempts reached – your Plant Admin has been informed.') : t('You can attempt the reassessment.')}</p></div>`, { size: 'sm' });
        render(root);
      } catch (e) { toast(e.message, 'error'); $('#sub', m.el).disabled = false; }
    };
  }
}
