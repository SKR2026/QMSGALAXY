// Employee self-service portal: assigned training, online MCQ assessments, history, certificates, skills, materials
import { state, ref, nm, mod, levelName, competencyScale, opts } from '../state.js';
import { list, listBy, getOne, save, callFn } from '../data.js';
import { $, esc, openModal, toast, badge, fmtDate, tableView, spinner, btn } from '../ui.js';
import { viewMaterial } from '../lib/viewer.js';
import { isOverdue, isOpen, today, addDays, skillCells, OPEN } from '../calc.js';
import { effStatus } from '../lib/assign.js';
import { makeCertificate, trainerOf } from '../certpdf.js';
import { buildCard, mountCard } from '../lib/skillcard.js';
import { examFlow } from '../public.js';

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
      actions: r => r.materialId && !r.ackAt ? `<button class="btn btn-sm btn-primary py-0" data-act="read"><i class="bi bi-book"></i> Read material</button>` : assess(r) ? `<button class="btn btn-sm btn-primary py-0" data-act="take">Take exam</button>` : r.type === 'learning' && !r.materialId ? `<button class="btn btn-sm btn-outline-success py-0" data-act="ack">Mark as read</button>` : '',
      onAction: (act, a) => act === 'take' ? takeQuiz(a, assess(a)) : act === 'read' ? readMaterial(a) : ack(a), empty: 'No pending training 🎉'
    }),
    hist: () => tableView(pane, { cols: [{ label: 'Training', render: r => esc(r.moduleName) }, { label: 'Type', render: r => esc(r.type) }, { label: 'Completed', render: r => fmtDate(r.completedDate) }, { label: 'Score', render: r => r.lastScore != null ? r.lastScore + '%' : '' }, { label: 'Status', render: r => badge(effStatus(r)) }], rows: asg.filter(a => !isOpen(a)).sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || '')) }),
    cert: () => tableView(pane, { cols: [{ label: 'Certificate No', render: r => esc(r.certNo || '—') }, { label: 'Training', render: r => esc(r.moduleName) }, { label: 'Completed', render: r => fmtDate(r.completedDate) }, { label: 'Status', render: r => badge(r.status) }], rows: certs, actions: r => r.status === 'Issued' ? `<button class="btn btn-sm btn-outline-danger py-0" data-act="pdf"><i class="bi bi-file-earmark-pdf"></i> PDF</button>` : '', onAction: (a, c) => (async () => makeCertificate({ ...c, trainerName: await trainerOf(c), departmentName: nm('departments', c.departmentId) }))(), empty: 'No certificates yet.' }),
    card: () => mountCard(pane, emp, buildCard(emp, { skills, comp, asg, certs })),
    skill: () => {
      const cells = skillCells([emp], skills, comp), sc = competencyScale();
      pane.innerHTML = cells.length ? `<table class="table table-sm align-middle"><thead><tr><th>Skill</th><th>Required</th><th>Current</th><th style="width:35%">Progress</th></tr></thead><tbody>${cells.map(c => `<tr><td>${esc(c.skill.name)}</td><td>${esc(levelName(c.required))}</td><td>${esc(levelName(c.actual))}</td><td><div class="progress" style="height:14px"><div class="progress-bar ${c.gap ? 'bg-warning' : 'bg-success'}" style="width:${Math.min(100, 100 * c.actual / Math.max(1, c.required))}%"></div></div></td></tr>`).join('')}</tbody></table>` : '<p class="text-muted">No skills defined for your department yet.</p>';
    },
    lib: () => {
      const rows = mats.filter(m => m.status !== 'Obsolete' && (!m.departmentId || m.departmentId === emp?.departmentId));
      tableView(pane, { cols: [{ label: 'Title', render: r => esc(r.title) }, { label: 'Category', render: r => esc(r.category) }, { label: 'Scope', render: r => esc(r.scope) }, { label: 'Rev', render: r => esc(r.version || '1') }, ], rows, actions: r => r.file?.url ? btn('view', 'eye', 'Read online', 'outline-primary') : '', onAction: (act, r) => viewMaterial(r) });
    }
  };
  const assess = a => { const m = mod(a.moduleId); return (m?.assessmentRequired || a.assessmentRequired) && a.status !== 'Failed' ? assessments.find(x => x.moduleId === a.moduleId && x.active !== false && x.method === 'MCQ (online)' && x.questions?.length) : null; };
  const show = k => { root.querySelectorAll('#mt .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === k)); T[k](); };
  $('#mt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  // read online → mark as read → offer the exam (pass = certificate available automatically)
  const readMaterial = a => {
    const mat = mats.find(x => x.id === a.materialId); if (!mat) return toast('This material is no longer available.', 'error');
    viewMaterial(mat, { onRead: async () => {
      try { await save('trainingAssignments', a.id, { ackAt: new Date().toISOString() }, { label: a.moduleName }); a.ackAt = new Date().toISOString(); } catch (e) { return toast(e.message, 'error'); }
      const ex = a.examId ? assess(a) : null;
      if (!ex) { toast('Marked as read'); return render(root); }
      const q = openModal('Take the exam now?', `<p class="mb-1">You have finished reading <b>${esc(mat.title)}</b>.</p><p class="mb-0">Do you want to take the exam now? <span class="text-muted small">If you pass, your certificate is available to download immediately.</span></p>`,
        { size: 'md', footer: '<button class="btn btn-light" data-later>Later</button><button class="btn btn-success" data-yes><i class="bi bi-play-fill"></i> Yes, take the exam</button>' });
      q.el.querySelector('[data-later]').onclick = () => { q.close(); render(root); };
      q.el.querySelector('[data-yes]').onclick = () => { q.close(); q.el.addEventListener('hidden.bs.modal', () => takeQuiz(a, ex), { once: true }); };
    } });
  };
  const ack = async a => { await save('trainingAssignments', a.id, { ackAt: new Date().toISOString() }, { label: a.moduleName }); toast('Acknowledged'); render(root); };
  show('open');

  function takeQuiz(a, as) {
    const m = openModal(as.title, '<div id="exroot" class="p-1"></div>', { size: 'lg' });
    examFlow(m.el.querySelector('#exroot'), { examId: as.id, code: emp?.code, onFinish: () => { m.close(); render(root); } });
  }
}
