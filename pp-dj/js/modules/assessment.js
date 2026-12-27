// Competency assessment: pending assessments, question bank (answer keys kept server-side only), results
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, activePlant, myPlant, isSuper, nm } from '../state.js';
import { list, getOne, save, general } from '../data.js';
import { db, doc, setDoc, serverTimestamp } from '../fb.js';
import { $, esc, openModal, toast, badge, fmtDate } from '../ui.js';
import { OPEN } from '../calc.js';
import { LANGS, langName } from '../i18n.js';
import { showExamQr } from '../examqr.js';
import { render as takeTest } from './taketest.js';
import { STAGES, groupOf, orderOf, orderCode } from '../lib/qualify.js';
import { bulkUpload, downloadTemplate, numOr } from '../bulk.js';
import { workbook, toPDF } from '../exporter.js';
import { assignmentCols, handleAssignmentAction, assignmentActions, effStatus } from '../lib/assign.js';

const METHODS = ['MCQ (online)', 'Written Examination', 'Practical Examination', 'Verbal Assessment', 'Trainer Evaluation', 'Department Head Evaluation'];

export async function render(root) {
  root.innerHTML = `<ul class="nav nav-tabs mb-3" id="at"><li class="nav-item"><a class="nav-link active" data-t="pending" href="#">Pending Assessments</a></li>${canWrite('assessment') ? '<li class="nav-item"><a class="nav-link" data-t="take" href="#">Take Test (single / combined)</a></li>' : ''}<li class="nav-item"><a class="nav-link" data-t="bank" href="#">Assessments &amp; Question Bank</a></li><li class="nav-item"><a class="nav-link" data-t="results" href="#">Results &amp; History</a></li></ul><div id="ap"></div>`;
  const pane = $('#ap', root);
  const show = t => {
    root.querySelectorAll('#at .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === t));
    pane.onclick = null; pane.onchange = null;
    t === 'pending' ? pending(pane) : t === 'take' ? takeTest(pane) : t === 'bank' ? bank(pane) : results(pane);
  };
  $('#at', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  show('pending');
}

function pending(pane) {
  crudPage(pane, { dateKey: 'dueDate',
    title: 'Employees awaiting assessment / reassessment', collection: 'trainingAssignments', write: false, exportName: 'pending_assessments',
    load: async () => {
      const [asg, emps] = await Promise.all([list('trainingAssignments'), list('employees')]), cat = new Map(emps.map(e => [e.id, e.category]));
      return asg.filter(a => OPEN.includes(a.status) && (ref.byId.trainingModules[a.moduleId]?.assessmentRequired ?? a.assessmentRequired)).map(a => {
        const group = groupOf(cat.get(a.employeeId), ref.masters, general().operatorKeyword), order = orderOf(a, ref.byId.trainingModules, group);
        return { ...a, order, level: orderCode(order, group) };
      }).sort((a, b) => (a.order || 999) - (b.order || 999) || (a.dueDate || '').localeCompare(b.dueDate || ''));
    },
    columns: [plantCol(), ...assignmentCols()], rowActions: canWrite('assessment') ? assignmentActions.filter(a => ['assess', 'prog'].includes(a.act)) : [],
    filters: [{ key: 'level', label: 'Stage / Step', options: () => [...STAGES, ...[...new Set(ref.trainingModules.map(m => Number(m.step)).filter(n => n > 0))].sort((a, b) => a - b).map(n => `Step ${n}`)] }, { get: effStatus, label: 'Status', options: ['Pending', 'In Progress', 'Assessment Pending', 'Reassessment Required', 'Overdue'] }],
    onAction: (act, a, reload) => handleAssignmentAction(act, a, reload)
  });
}

function bank(pane) {
  crudPage(pane, {
    collection: 'assessments', title: 'Assessments', single: 'assessment', write: canWrite('assessment'), shared: true, exportName: 'assessments',
    defaults: { method: 'MCQ (online)', passPct: general().defaultPassPct, maxScore: 100, active: true, timeLimitMin: 0, showResult: true, showAnswers: 'never', allowCertificate: true, publicAccess: true, plantId: isSuper() ? 'ALL' : undefined },
    fields: [plantField(true), { key: 'title', label: 'Assessment title', required: true, col: 8 }, { key: 'method', label: 'Method', type: 'select', required: true, options: METHODS, col: 4 },
      { key: 'moduleId', label: 'Training module', type: 'select', required: true, options: () => opts('trainingModules') },
      { key: 'passPct', label: 'Passing % (only if the module has none)', type: 'number', required: true, min: 0, max: 100, col: 3 }, { key: 'maxScore', label: 'Max score (non-MCQ)', type: 'number', min: 1, col: 3 },
      { key: 'active', label: 'Active', type: 'checkbox' }, { key: 'instructions', label: 'Instructions / criteria', type: 'textarea', col: 12 },
      { key: 'timeLimitMin', label: 'Exam setting – time limit (minutes, 0 = none)', type: 'number', min: 0, col: 4 }, { key: 'startAt', label: 'Exam opens at (Indian time)', type: 'datetime-local', col: 4, help: 'Blank = open from now' }, { key: 'endAt', label: 'Exam closes at (Indian time)', type: 'datetime-local', col: 4, help: 'Blank = no closing time' },
      { key: 'showResult', label: 'Show result to the employee', type: 'checkbox', col: 4 }, { key: 'allowCertificate', label: 'Allow certificate download after passing', type: 'checkbox', col: 4 }, { key: 'publicAccess', label: 'Allow QR / link exam without sign-in', type: 'checkbox', col: 4 },
      { key: 'showAnswers', label: 'Employee can view answers after submitting', type: 'select', options: [{ v: 'never', l: 'No' }, { v: 'afterSubmit', l: 'Yes – show correct answers' }], col: 6 }],
    load: async () => (await list('assessments', [], { shared: true })).map(r => ({ ...r, showResult: r.showResult !== false, publicAccess: r.publicAccess !== false, showAnswers: r.showAnswers || 'never' })),
    columns: [plantCol(), { key: 'title', label: 'Assessment' }, { key: 'moduleId', label: 'Training', lookup: 'trainingModules' }, { key: 'method', label: 'Method' }, { key: 'passPct', label: 'Pass %', render: r => esc(ref.byId.trainingModules[r.moduleId]?.passPct ?? r.passPct ?? ''), exp: r => ref.byId.trainingModules[r.moduleId]?.passPct ?? r.passPct ?? '' },
      { label: 'Questions', render: r => r.questions?.length || 0, exp: r => r.questions?.length || 0 }, { label: 'Status', render: r => badge(r.active === false ? 'Inactive' : 'Active'), exp: r => r.active === false ? 'Inactive' : 'Active' }],
    rowActions: [...(canWrite('assessment') ? [{ act: 'q', icon: 'list-ol', title: 'Edit questions', show: r => r.method === 'MCQ (online)' }] : []), { act: 'qr', icon: 'qr-code', title: 'Exam QR code (scan to take exam)', show: r => r.method === 'MCQ (online)' && r.questions?.length }],
    toolbar: canWrite('assessment') ? [{ id: 'bank', label: 'Question bank upload', icon: 'upload' }] : [], onToolbar: (id, reload) => bankUpload(reload),
    onAction: (act, r, reload) => act === 'qr' ? showExamQr(r) : questionEditor(r, reload)
  });
}

/** editor-shaped questions [{text, options(raw, may hold blanks), correct, marks, tr}] → what is stored: { questions, answers } */
export function normalizeQuestions(list) {
  const keep = q => q.options.map((o, j) => ((o || '').trim() ? j : -1)).filter(j => j >= 0);
  const questions = list.map((q, i) => {
    const idx = keep(q), trs = {};
    for (const [c, v] of Object.entries(q.tr || {})) if ((v.text || '').trim() || (v.options || []).some(x => (x || '').trim())) trs[c] = { text: (v.text || '').trim(), options: idx.map(j => (v.options?.[j] || '').trim()) };
    return { id: 'q' + (i + 1), text: q.text.trim(), options: idx.map(j => q.options[j].trim()), marks: q.marks || 1, ...(Object.keys(trs).length ? { tr: trs } : {}) };
  });
  const answers = Object.fromEntries(list.map((q, i) => [questions[i].id, Math.max(0, q.options.map((o, j) => ((o || '').trim() ? j : -1)).filter(j => j >= 0).indexOf(q.correct))]));
  return { questions, answers };
}

const QB_CODES = LANGS.map(l => l[0]).filter(c => c !== 'en');
const QB_BASE = ['Question', 'Option 1', 'Option 2', 'Option 3', 'Option 4', 'Correct Option (1-4)', 'Marks'];
const qbTr = cs => cs.flatMap(c => [`Question [${c}]`, ...[1, 2, 3, 4].map(j => `Option ${j} [${c}]`)]);
const QB_SAMPLE = [['Which colour means STOP on a safety sign?', 'Green', 'Red', 'Blue', 'Yellow', 2, 1]];
const QB_HELP = 'One row per question with 2–4 options. <b>Correct Option</b> is 1–4. Translation columns (e.g. <code>Question [hi]</code>, <code>Option 2 [gu]</code>) are optional – leave them out and trainees get an automatic translation. If used, keep the same option order as English. Delete the sample row first.';

/** "Question bank upload" button on the assessments list: pick an MCQ assessment, upload the Excel, it is saved straight away */
async function bankUpload(reload) {
  const mcq = (await list('assessments', [], { shared: true })).filter(a => a.method === 'MCQ (online)' && a.active !== false);
  if (!mcq.length) return toast('First create an assessment with method “MCQ (online)” (+ Add), then upload its questions.', 'error');
  bulkUpload({
    title: 'Question bank', name: 'question_bank', head: [...QB_BASE, ...qbTr(QB_CODES)], sample: QB_SAMPLE, optionalCols: qbTr(QB_CODES), help: QB_HELP + ' Questions are saved immediately.',
    select: { label: 'Assessment', options: mcq.map(a => ({ v: a.id, l: `${a.title} (${a.questions?.length || 0} questions)` })) },
    choices: [{ v: 'append', l: 'Add to existing questions' }, { v: 'replace', l: 'Replace all existing questions' }],
    parse: rows => parseQuestionRows(rows, QB_CODES),
    commit: async (ops, choice, _m, id) => {
      const a = mcq.find(x => x.id === id), key = (await getOne('assessmentKeys', id))?.answers || {};
      const existing = choice === 'replace' ? [] : (a.questions || []).map(q => ({ ...q, correct: key[q.id] ?? 0 }));
      const { questions, answers } = normalizeQuestions([...existing, ...ops]);
      await save('assessments', id, { questions, questionCount: questions.length }, { label: a.title });
      await setDoc(doc(db, 'assessmentKeys', id), { plantId: a.plantId, answers, updatedAt: serverTimestamp() });
    },
    doneMsg: n => `${n} question(s) saved`, onDone: reload
  });
}

/** Excel rows → [{label, errs, op}] for the question bank (op = question object ready for the editor) */
export const parseQuestionRows = (rows, codes) => rows.map(r => {
  const T = k => String(r[k] ?? '').trim(), errs = [], text = T('Question'), o = [1, 2, 3, 4].map(j => T(`Option ${j}`));
  if (!text) errs.push('Question missing'); if (o.filter(Boolean).length < 2) errs.push('At least two options needed');
  const c = Number(T('Correct Option (1-4)')); if (!Number.isInteger(c) || c < 1 || c > 4 || !o[c - 1]) errs.push('Correct Option must be 1–4 and point to a filled option');
  const mk = numOr(r.Marks, 1); if (!(mk >= 1)) errs.push('Marks must be 1 or more');
  const tr = {}; for (const cd of codes) { const t = T(`Question [${cd}]`), ot = [1, 2, 3, 4].map(j => T(`Option ${j} [${cd}]`)); if (t || ot.some(Boolean)) tr[cd] = { text: t, options: ot }; }
  return { label: text.slice(0, 80), errs, op: errs.length ? null : { text, options: o, correct: c - 1, marks: mk, ...(Object.keys(tr).length ? { tr } : {}) } };
});

/** After a NEW training module is saved: offer to add its question bank right away (creates the module's MCQ assessment, then opens the question editor) or skip. */
export function offerQuestionBank(moduleId, mod, reload) {
  if (!canWrite('assessment')) return;
  const m = openModal('Add question bank?', `<p class="mb-1">Training module <b>${esc(mod.name)}</b> is saved.</p><p class="mb-0 text-muted small">Do you want to add its assessment questions now (one by one or Excel upload)? You can skip and add them later from Competency Assessment → Assessments.</p>`,
    { size: 'md', footer: '<button class="btn btn-light" data-skip>Skip for now</button><button class="btn btn-primary" data-add>Add questions now</button>' });
  m.el.querySelector('[data-skip]').onclick = () => m.close();
  m.el.querySelector('[data-add]').onclick = async e => {
    e.target.disabled = true;
    try {
      let a = (await list('assessments', [], { shared: true })).find(x => x.moduleId === moduleId);
      if (!a) {
        const id = await save('assessments', null, { title: mod.name, moduleId, plantId: mod.plantId || (isSuper() ? 'ALL' : myPlant()), method: 'MCQ (online)', passPct: mod.passPct ?? general().defaultPassPct, maxScore: 100, active: true, timeLimitMin: 0, showResult: true, showAnswers: 'never', allowCertificate: true, publicAccess: true, questions: [] }, { label: mod.name });
        a = await getOne('assessments', id);
      }
      m.close(); m.el.addEventListener('hidden.bs.modal', () => questionEditor(a, reload), { once: true });
    } catch (ex) { toast(ex.message, 'error'); e.target.disabled = false; }
  };
}

async function questionEditor(a, reload) {
  const key = (await getOne('assessmentKeys', a.id))?.answers || {};
  const qs = (a.questions || []).map(q => ({ ...q, correct: key[q.id] ?? 0 }));
  let lang = 'en';                                   // 'en' = master question; other codes = translations shown to employees who pick that exam language
  const m = openModal(`Question bank – ${a.title}`, `<div class="d-flex flex-wrap align-items-center gap-2 mb-3 p-2 bg-light rounded"><i class="bi bi-translate text-info"></i><label class="small fw-semibold mb-0">Editing language</label>
      <select id="qlang" class="form-select form-select-sm w-auto">${LANGS.map(([c, n]) => `<option value="${c}">${n}${c === 'en' ? ' (master – marks &amp; correct answer)' : ''}</option>`).join('')}</select>
      <span class="small text-muted" id="qlnote"></span>
      <span class="ms-auto d-flex flex-wrap gap-1"><button class="btn btn-sm btn-outline-secondary" id="qtpl"><i class="bi bi-download"></i> Template</button><button class="btn btn-sm btn-outline-primary" id="qbulk"><i class="bi bi-upload"></i> Bulk upload</button><button class="btn btn-sm btn-outline-success" id="qxl"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" id="qpf"><i class="bi bi-file-earmark-pdf"></i> PDF</button></span></div><div id="qs"></div><button class="btn btn-sm btn-outline-primary mt-2" id="addq">+ Add question</button>`,
    { size: 'xl', footer: '<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" id="saveq">Save questions</button>' });
  const tr = q => q.tr?.[lang] || {};
  const draw = () => {
    const en = lang === 'en';
    $('#addq', m.el).disabled = !en;
    $('#qlnote', m.el).textContent = en ? 'Type the questions in English only – trainees can switch language during the exam and they are translated automatically. To correct a translation, pick that language and type your own.'
      : `Translating to ${langName(lang)} – ${qs.filter(q => tr(q).text).length}/${qs.length} questions done. The rest are translated automatically.`;
    $('#qs', m.el).innerHTML = qs.map((q, i) => `<div class="border rounded p-2 mb-2" data-i="${i}">${en ? '' : `<div class="small text-muted mb-1">${esc(q.text)}</div>`}<div class="d-flex gap-2 mb-2"><b>Q${i + 1}</b><input class="form-control form-control-sm" data-k="text" lang="${lang}" placeholder="${en ? 'Question text' : 'Question in ' + esc(langName(lang))}" value="${esc(en ? q.text : tr(q).text || '')}"><input class="form-control form-control-sm" style="width:80px" type="number" min="1" data-k="marks" value="${q.marks || 1}" title="Marks" ${en ? '' : 'disabled'}><button class="btn btn-sm btn-outline-danger" data-del="${i}" ${en ? '' : 'disabled'}>✕</button></div>
      <div class="row g-2">${[0, 1, 2, 3].filter(j => en || q.options?.[j]).map(j => `<div class="col-md-6"><div class="input-group input-group-sm"><div class="input-group-text"><input type="radio" name="c${i}" data-c="${j}" ${q.correct === j ? 'checked' : ''} ${en ? '' : 'disabled'} title="Correct answer"></div><input class="form-control" data-o="${j}" lang="${lang}" placeholder="${en ? 'Option ' + (j + 1) : esc(q.options[j])}" value="${esc(en ? q.options?.[j] || '' : tr(q).options?.[j] || '')}"></div></div>`).join('')}</div></div>`).join('') || '<p class="text-muted">No questions yet.</p>';
  };
  const sync = () => $('#qs', m.el).querySelectorAll('[data-i]').forEach(row => {
    const q = qs[row.dataset.i];
    if (lang === 'en') {
      q.text = $('[data-k=text]', row).value; q.marks = Number($('[data-k=marks]', row).value) || 1;
      q.options = [...row.querySelectorAll('[data-o]')].map(o => o.value); const c = row.querySelector('[data-c]:checked'); q.correct = c ? Number(c.dataset.c) : 0;
    } else {
      const o = []; row.querySelectorAll('[data-o]').forEach(x => { o[Number(x.dataset.o)] = x.value; });
      (q.tr ||= {})[lang] = { text: $('[data-k=text]', row).value, options: o };
    }
  });
  draw();
  $('#qlang', m.el).onchange = e => { sync(); lang = e.target.value; draw(); };
  $('#qs', m.el).onclick = e => { const d = e.target.closest('[data-del]'); if (d && lang === 'en') { sync(); qs.splice(Number(d.dataset.del), 1); draw(); } };
  $('#addq', m.el).onclick = () => { sync(); qs.push({ text: '', options: ['', '', '', ''], marks: 1, correct: 0 }); draw(); };
  // ----- Excel bulk upload / export (columns: Question, Option 1–4, Correct Option, Marks + "Question [hi]" / "Option 1 [hi]" … per language) -----
  const codes = QB_CODES, opt4 = q => [0, 1, 2, 3].map(j => q.options?.[j] || ''), trCols = qbTr, BASE = QB_BASE, qSample = QB_SAMPLE;
  $('#qtpl', m.el).onclick = () => downloadTemplate('question_bank', [...BASE, ...trCols(codes)], qSample);
  $('#qxl', m.el).onclick = () => {
    sync(); const used = codes.filter(c => qs.some(q => q.tr?.[c]?.text));
    workbook(`questions_${a.title.replace(/[^\w-]+/g, '_')}`, { Questions: [[...BASE, ...trCols(used)], ...qs.filter(q => q.text.trim()).map(q => [q.text, ...opt4(q), (q.correct ?? 0) + 1, q.marks || 1, ...used.flatMap(c => [q.tr?.[c]?.text || '', ...[0, 1, 2, 3].map(j => q.tr?.[c]?.options?.[j] || '')])])] });
  };
  $('#qpf', m.el).onclick = () => {                       // question paper with answers, English only (built-in PDF fonts have no Indic glyphs)
    sync(); const rows = qs.filter(q => q.text.trim()).map((q, i) => { const o = opt4(q); return { n: i + 1, q: q.text, a: o[0], b: o[1], c: o[2], d: o[3], k: 'ABCD'[q.correct ?? 0], mk: q.marks || 1 }; });
    toPDF(`questions_${a.title.replace(/[^\w-]+/g, '_')}`, `Question bank – ${a.title}`, [{ label: 'No', key: 'n' }, { label: 'Question', key: 'q' }, { label: 'A', key: 'a' }, { label: 'B', key: 'b' }, { label: 'C', key: 'c' }, { label: 'D', key: 'd' }, { label: 'Answer', key: 'k' }, { label: 'Marks', key: 'mk' }], rows, `Pass mark ${a.passPct}% · English version with answer key – confidential`);
  };
  $('#qbulk', m.el).onclick = () => bulkUpload({
    title: 'Question bank', name: 'question_bank', head: [...BASE, ...trCols(codes)], sample: qSample, optionalCols: trCols(codes), choices: [{ v: 'append', l: 'Add to existing questions' }, { v: 'replace', l: 'Replace all existing questions' }],
    help: QB_HELP + ' Loaded questions appear in the editor for review; nothing is saved until you press <b>Save questions</b>.',
    parse: rows => parseQuestionRows(rows, codes),
    commit: async (ops, choice) => { sync(); if (choice === 'replace') qs.length = 0; ops.forEach(q => qs.push(q)); lang = 'en'; $('#qlang', m.el).value = 'en'; draw(); },
    doneMsg: n => `${n} question(s) loaded into the editor – review them and press “Save questions”`
  });
  $('#saveq', m.el).onclick = async () => {
    sync();
    const clean = qs.filter(q => q.text.trim());
    if (clean.some(q => q.options.filter(o => o.trim()).length < 2)) return toast('Each question needs at least two options', 'error');
    const { questions, answers } = normalizeQuestions(clean);
    try {
      await save('assessments', a.id, { questions, questionCount: questions.length }, { label: a.title });
      await setDoc(doc(db, 'assessmentKeys', a.id), { plantId: a.plantId, answers, updatedAt: serverTimestamp() });
      toast('Questions saved (answer key stored securely)'); m.close(); reload();
    } catch (e) { toast(e.message, 'error'); }
  };
}

function results(pane) {
  crudPage(pane, { dateKey: 'date',
    collection: 'assessmentResults', title: 'Assessment results', write: false, pageSize: 30, exportName: 'assessment_results',
    load: async () => (await list('assessmentResults')).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    columns: [plantCol(), { label: 'Date', render: r => fmtDate(r.date), exp: r => r.date }, { key: 'employeeCode', label: 'Code' }, { key: 'employeeName', label: 'Employee' }, { key: 'moduleName', label: 'Training' }, { key: 'method', label: 'Method' },
      { key: 'attempt', label: 'Attempt' }, { label: 'Score', render: r => `${r.score}/${r.maxScore} (${r.pct}%)`, exp: r => `${r.score}/${r.maxScore} (${r.pct}%)` }, { label: 'Result', render: r => badge(r.result), exp: r => r.result }, { key: 'assessorName', label: 'Assessed by' }, { key: 'remarks', label: 'Remarks' }],
    filters: [{ key: 'result', label: 'Result', options: ['Pass', 'Fail'] }, { key: 'method', label: 'Method', options: METHODS.concat(['MCQ']) }]
  });
}
