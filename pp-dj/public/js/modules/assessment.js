// Competency assessment: pending assessments, question bank (answer keys kept server-side only), results
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, activePlant, myPlant, isSuper, nm } from '../state.js';
import { list, getOne, save, general } from '../data.js';
import { db, doc, setDoc, serverTimestamp } from '../fb.js';
import { $, esc, openModal, toast, badge, fmtDate } from '../ui.js';
import { OPEN } from '../calc.js';
import { assignmentCols, handleAssignmentAction, assignmentActions, effStatus } from '../lib/assign.js';

const METHODS = ['MCQ (online)', 'Written Examination', 'Practical Examination', 'Verbal Assessment', 'Trainer Evaluation', 'Department Head Evaluation'];

export async function render(root) {
  root.innerHTML = `<ul class="nav nav-tabs mb-3" id="at"><li class="nav-item"><a class="nav-link active" data-t="pending" href="#">Pending Assessments</a></li><li class="nav-item"><a class="nav-link" data-t="bank" href="#">Assessments &amp; Question Bank</a></li><li class="nav-item"><a class="nav-link" data-t="results" href="#">Results &amp; History</a></li></ul><div id="ap"></div>`;
  const pane = $('#ap', root);
  const show = t => {
    root.querySelectorAll('#at .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === t));
    t === 'pending' ? pending(pane) : t === 'bank' ? bank(pane) : results(pane);
  };
  $('#at', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  show('pending');
}

function pending(pane) {
  crudPage(pane, {
    title: 'Employees awaiting assessment / reassessment', collection: 'trainingAssignments', write: false, exportName: 'pending_assessments',
    load: async () => (await list('trainingAssignments')).filter(a => OPEN.includes(a.status) && (ref.byId.trainingModules[a.moduleId]?.assessmentRequired ?? a.assessmentRequired)).sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '')),
    columns: [plantCol(), ...assignmentCols()], rowActions: canWrite('assessment') ? assignmentActions.filter(a => ['assess', 'prog'].includes(a.act)) : [],
    filters: [{ get: effStatus, label: 'Status', options: ['Pending', 'In Progress', 'Assessment Pending', 'Reassessment Required', 'Overdue'] }],
    onAction: (act, a, reload) => handleAssignmentAction(act, a, reload)
  });
}

function bank(pane) {
  crudPage(pane, {
    collection: 'assessments', title: 'Assessments', single: 'assessment', write: canWrite('assessment'), shared: true, exportName: 'assessments',
    defaults: { method: 'MCQ (online)', passPct: general().defaultPassPct, maxScore: 100, active: true, plantId: isSuper() ? 'ALL' : undefined },
    fields: [plantField(true), { key: 'title', label: 'Assessment title', required: true, col: 8 }, { key: 'method', label: 'Method', type: 'select', required: true, options: METHODS, col: 4 },
      { key: 'moduleId', label: 'Training module', type: 'select', required: true, options: () => opts('trainingModules') },
      { key: 'passPct', label: 'Passing %', type: 'number', required: true, min: 0, max: 100, col: 3 }, { key: 'maxScore', label: 'Max score (non-MCQ)', type: 'number', min: 1, col: 3 },
      { key: 'active', label: 'Active', type: 'checkbox' }, { key: 'instructions', label: 'Instructions / criteria', type: 'textarea', col: 12 }],
    columns: [plantCol(), { key: 'title', label: 'Assessment' }, { key: 'moduleId', label: 'Training', lookup: 'trainingModules' }, { key: 'method', label: 'Method' }, { key: 'passPct', label: 'Pass %' },
      { label: 'Questions', render: r => r.questions?.length || 0, exp: r => r.questions?.length || 0 }, { label: 'Status', render: r => badge(r.active === false ? 'Inactive' : 'Active'), exp: r => r.active === false ? 'Inactive' : 'Active' }],
    rowActions: canWrite('assessment') ? [{ act: 'q', icon: 'list-ol', title: 'Edit questions', show: r => r.method === 'MCQ (online)' }] : [],
    onAction: (act, r, reload) => questionEditor(r, reload)
  });
}

async function questionEditor(a, reload) {
  const key = (await getOne('assessmentKeys', a.id))?.answers || {};
  const qs = (a.questions || []).map(q => ({ ...q, correct: key[q.id] ?? 0 }));
  const m = openModal(`Question bank – ${a.title}`, '<div id="qs"></div><button class="btn btn-sm btn-outline-primary mt-2" id="addq">+ Add question</button>',
    { size: 'xl', footer: '<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" id="saveq">Save questions</button>' });
  const draw = () => {
    $('#qs', m.el).innerHTML = qs.map((q, i) => `<div class="border rounded p-2 mb-2" data-i="${i}"><div class="d-flex gap-2 mb-2"><b>Q${i + 1}</b><input class="form-control form-control-sm" data-k="text" placeholder="Question text" value="${esc(q.text)}"><input class="form-control form-control-sm" style="width:80px" type="number" min="1" data-k="marks" value="${q.marks || 1}" title="Marks"><button class="btn btn-sm btn-outline-danger" data-del="${i}">✕</button></div>
      <div class="row g-2">${[0, 1, 2, 3].map(j => `<div class="col-md-6"><div class="input-group input-group-sm"><div class="input-group-text"><input type="radio" name="c${i}" data-c="${j}" ${q.correct === j ? 'checked' : ''} title="Correct answer"></div><input class="form-control" data-o="${j}" placeholder="Option ${j + 1}" value="${esc(q.options?.[j] || '')}"></div></div>`).join('')}</div></div>`).join('') || '<p class="text-muted">No questions yet.</p>';
  };
  const sync = () => $('#qs', m.el).querySelectorAll('[data-i]').forEach(row => {
    const q = qs[row.dataset.i]; q.text = $('[data-k=text]', row).value; q.marks = Number($('[data-k=marks]', row).value) || 1;
    q.options = [...row.querySelectorAll('[data-o]')].map(o => o.value); const c = row.querySelector('[data-c]:checked'); q.correct = c ? Number(c.dataset.c) : 0;
  });
  draw();
  $('#qs', m.el).onclick = e => { const d = e.target.closest('[data-del]'); if (d) { sync(); qs.splice(Number(d.dataset.del), 1); draw(); } };
  $('#addq', m.el).onclick = () => { sync(); qs.push({ text: '', options: ['', '', '', ''], marks: 1, correct: 0 }); draw(); };
  $('#saveq', m.el).onclick = async () => {
    sync();
    const clean = qs.filter(q => q.text.trim());
    if (clean.some(q => q.options.filter(o => o.trim()).length < 2)) return toast('Each question needs at least two options', 'error');
    const questions = clean.map((q, i) => ({ id: 'q' + (i + 1), text: q.text.trim(), options: q.options.map(o => o.trim()).filter(Boolean), marks: q.marks }));
    const answers = Object.fromEntries(clean.map((q, i) => [questions[i].id, Math.min(q.correct, questions[i].options.length - 1)]));
    try {
      await save('assessments', a.id, { questions, questionCount: questions.length }, { label: a.title });
      await setDoc(doc(db, 'assessmentKeys', a.id), { plantId: a.plantId, answers, updatedAt: serverTimestamp() });
      toast('Questions saved (answer key stored securely)'); m.close(); reload();
    } catch (e) { toast(e.message, 'error'); }
  };
}

function results(pane) {
  crudPage(pane, {
    collection: 'assessmentResults', title: 'Assessment results', write: false, pageSize: 30, exportName: 'assessment_results',
    load: async () => (await list('assessmentResults')).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    columns: [plantCol(), { label: 'Date', render: r => fmtDate(r.date), exp: r => r.date }, { key: 'employeeCode', label: 'Code' }, { key: 'employeeName', label: 'Employee' }, { key: 'moduleName', label: 'Training' }, { key: 'method', label: 'Method' },
      { key: 'attempt', label: 'Attempt' }, { label: 'Score', render: r => `${r.score}/${r.maxScore} (${r.pct}%)`, exp: r => `${r.score}/${r.maxScore} (${r.pct}%)` }, { label: 'Result', render: r => badge(r.result), exp: r => r.result }, { key: 'assessorName', label: 'Assessed by' }, { key: 'remarks', label: 'Remarks' }],
    filters: [{ key: 'result', label: 'Result', options: ['Pass', 'Fail'] }, { key: 'method', label: 'Method', options: METHODS.concat(['MCQ']) }]
  });
}
