// External training feedback and Training effectiveness sheet: rules, forms, sign-offs and printing.
//   Feedback – the trainee submits within 24 hours of an external training; HOD / QMS / Training Exec sign afterwards.
//   Sheet    – due 90 days after the training: trainee writes 4 sections → HOD rates 8 questions (average < 2.0 = inadequate → re-training decision) → MR reviews.
import { nm, role, isSuper, state, myPlant, activePlant, headDept } from '../state.js';
import { save, batchWrite, getOne } from '../data.js';
import { esc, openModal, toast, fmtDate, badge } from '../ui.js';
import { today } from '../calc.js';

export const FB_HOURS = 24, EFF_DAYS = 90, MIN_AVG = 2.0;
export const QUESTIONS = ['Was training relevant to his working area?', 'Has trainee learnt the essence of training & its importance?', 'Has Organization benefited by this training?', 'Is trainee able to apply what he learnt to improve work performance?',
  "Has trainee's competency level enhanced?", 'Has Horizontal Deployment taken place?', 'Is trainee fully understand the content & can guide subordinates?', 'Is any substantial impact visible on trainee after attending this program?'];
export const RATING = [[1, 'Fair'], [2, 'Good'], [3, 'V.Good'], [4, 'Excellent']];

// ---------- deadlines ----------
export const addDaysISO = (d, n) => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
/** feedback deadline = end of the training (Time "to", else 23:59 of the training date) + 24 hours */
export const feedbackDeadline = f => new Date(new Date(`${String(f.trainingDate).slice(0, 10)}T${f.timeTo || '23:59'}:00`).getTime() + FB_HOURS * 3600e3);
export const dtLabel = d => d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** 'Submitted' | 'Submitted late' | 'Overdue' | 'Due' */
export function feedbackState(f) {
  const dl = feedbackDeadline(f);
  if (f.submittedAt) return new Date(f.submittedAt) > dl ? 'Submitted late' : 'Submitted';
  return new Date() > dl ? 'Overdue' : 'Due';
}
/** further training by the trainee is due one calendar month after the training date */
export const furtherDue = d => { const [y, m, day] = String(d).slice(0, 10).split('-').map(Number); const x = new Date(Date.UTC(y, m, Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))); return x.toISOString().slice(0, 10); };
/** '' when no further training is required | 'Done' | 'Done late' | 'Overdue' | 'Due' */
export function furtherState(f) {
  if (f.imparted !== 'Yes' || !f.trainingDate) return '';
  const due = furtherDue(f.trainingDate);
  if (f.furtherDone) return f.furtherDone > due ? 'Done late' : 'Done';
  return today() > due ? 'Overdue' : 'Due';
}
export const furtherCell = f => { const s = furtherState(f); return s ? `<span class="badge text-bg-${s === 'Done' ? 'success' : s === 'Due' ? 'warning' : 'danger'}">${s}</span> <small class="text-muted">${fmtDate(s.startsWith('Done') ? f.furtherDone : furtherDue(f.trainingDate))}</small>` : '<span class="text-muted">Not required</span>'; };

export const sheetDue = s => s.dueDate || addDaysISO(s.trainingDate, EFF_DAYS);
export const avgScore = r => { const v = QUESTIONS.map((_, i) => Number(r[`q${i + 1}`])).filter(x => x >= 1 && x <= 4); return v.length === QUESTIONS.length ? Math.round(100 * v.reduce((a, b) => a + b, 0) / v.length) / 100 : null; };
/** 'Closed' | 'Overdue' | status */
export const sheetState = s => s.status === 'Closed' ? 'Closed' : sheetDue(s) < today() && s.status === 'Pending' ? 'Overdue' : s.status;
export const sheetLate = s => !!s.traineeSign?.at && s.traineeSign.at.slice(0, 10) > sheetDue(s);

const me = () => state.profile || {};
const canHod = () => ['deptHead', 'plantAdmin', 'superAdmin'].includes(role());
const canMr = () => ['plantAdmin', 'superAdmin'].includes(role());
const canQms = () => ['plantAdmin', 'superAdmin'].includes(role());
const canExec = () => ['trainer', 'plantAdmin', 'superAdmin'].includes(role());
const stamp = () => ({ name: me().name || me().email || '', at: new Date().toISOString() });
const rg = (k, opts, v) => opts.map(o => `<label class="me-3 text-nowrap"><input type="radio" data-k="${k}" name="${k}" value="${esc(o)}" ${v === o ? 'checked' : ''}> ${esc(o)}</label>`).join('');
const inp = (k, v, { type = 'text', ro = false, cls = '', ph = '' } = {}) => `<input class="form-control form-control-sm ${cls}" data-k="${k}" type="${type}" value="${esc(v ?? '')}" ${ro ? 'readonly' : ''} placeholder="${esc(ph)}">`;
const area = (k, v, rows = 3, ro = false) => `<textarea class="form-control form-control-sm" data-k="${k}" rows="${rows}" ${ro ? 'readonly' : ''}>${esc(v ?? '')}</textarea>`;
const lab = t => `<label class="form-label small fw-semibold mb-1">${t}</label>`;
const readForm = el => { const o = {}; el.querySelectorAll('[data-k]').forEach(i => { const k = i.dataset.k; if (i.type === 'radio') { if (i.checked) o[k] = i.value; else if (!(k in o)) o[k] = ''; } else o[k] = (i.value || '').trim(); }); return o; };
const signBox = (label, s) => `<div class="col-6 col-md-3"><div class="border rounded p-2 small h-100"><div class="text-muted">${label}</div>${s ? `<b>${esc(s.name)}</b><div class="text-muted">${esc(dtLabel(new Date(s.at)))}</div>` : '<span class="text-muted">— not signed —</span>'}</div></div>`;

/** employee fields copied onto a record */
export const empFields = e => ({ employeeId: e.id, employeeCode: e.code, employeeName: e.name, designation: nm('designations', e.designationId) || '', departmentId: e.departmentId || '', plantId: e.plantId });
export async function employeeByCode(code) {
  const pid = activePlant() || myPlant(); if (!pid) throw new Error('Select one plant in the plant bar first.');
  const e = await getOne('employees', `${pid}__${String(code).trim().toUpperCase()}`); if (!e) throw new Error(`Employee code ${String(code).toUpperCase()} not found in this plant.`);
  if (headDept() && e.departmentId !== headDept()) throw new Error(`Employee code ${String(code).toUpperCase()} is not in your department.`); return e;
}

/** external-training assignments for which no feedback form exists yet (training already held) */
export function pendingExternal(asg, plans, fbs) {
  const ext = new Map(plans.filter(p => p.trainingType === 'External').map(p => [p.id, p])), doneA = new Set(fbs.map(f => f.assignmentId).filter(Boolean)), doneP = new Set(fbs.map(f => `${f.employeeId}|${f.planId}`));
  return asg.filter(a => ext.has(a.planId) && !doneA.has(a.id) && !doneP.has(`${a.employeeId}|${a.planId}`) && ['Completed', 'In Progress', 'Assessment Pending'].includes(a.status))
    .map(a => { const p = ext.get(a.planId), date = p.actualDate || p.plannedDate; return { a, plan: p, trainingDate: date, deadline: feedbackDeadline({ trainingDate: date }), prefill: { topic: p.title, trainingDate: date, faculty: p.trainerName || '', assignmentId: a.id, planId: p.id } }; })
    .filter(x => x.trainingDate && x.trainingDate <= today());
}

// ================= External training feedback form =================
/** rec = existing record (or null); prefill = fields for a new one; emp = employee record the form belongs to */
export function openExtFeedback({ rec = null, emp, prefill = {}, onSaved }) {
  const r = { ...prefill, ...(rec || {}) }, own = state.profile?.employeeId === (rec?.employeeId || emp?.id), locked = !!(rec && rec.hodSign) && role() === 'employee', ro = locked;
  const d = { ...empFields(emp || { id: rec.employeeId, code: rec.employeeCode, name: rec.employeeName, departmentId: rec.departmentId, plantId: rec.plantId }), ...r };
  const dl = r.trainingDate ? feedbackDeadline(r) : null, st = rec ? feedbackState(rec) : '';
  const yn = (k, o = ['Yes', 'No']) => rg(k, o, r[k]);
  const body = `${dl ? `<div class="alert alert-${st === 'Overdue' || st === 'Submitted late' ? 'danger' : 'info'} py-2 small mb-3"><i class="bi bi-clock"></i> This form must be submitted <b>within ${FB_HOURS} hours</b> of the training – deadline <b>${esc(dtLabel(dl))}</b>${st ? ` · ${esc(st)}` : ''}.</div>` : `<div class="alert alert-info py-2 small mb-3"><i class="bi bi-clock"></i> Submit within <b>${FB_HOURS} hours</b> of the training. The deadline is calculated from the training date and end time.</div>`}
    <div class="row g-2">
      <div class="col-md-3">${lab('Employee’s name')}${inp('employeeName', d.employeeName, { ro: true })}</div><div class="col-md-3">${lab('Designation')}${inp('designation', d.designation, { ro: true })}</div>
      <div class="col-md-3">${lab('Department')}${inp('dept', nm('departments', d.departmentId), { ro: true })}</div><div class="col-md-3">${lab('Code No.')}${inp('employeeCode', d.employeeCode, { ro: true })}</div>
      <div class="col-12">${lab('Training topic *')}${inp('topic', r.topic, { ro })}</div>
      <div class="col-md-4">${lab('Training agency *')}${inp('agency', r.agency, { ro })}</div><div class="col-md-3">${lab('Date of training *')}${inp('trainingDate', r.trainingDate, { type: 'date', ro })}</div>
      <div class="col-md-5"><div class="row g-2"><div class="col-6">${lab('Time from')}${inp('timeFrom', r.timeFrom, { type: 'time', ro })}</div><div class="col-6">${lab('Time to')}${inp('timeTo', r.timeTo, { type: 'time', ro })}</div></div></div>
      <div class="col-md-4">${lab('Venue')}${inp('venue', r.venue, { ro })}</div><div class="col-md-8">${lab('Address')}${inp('address', r.address, { ro })}</div>
      <div class="col-md-4">${lab('Faculty')}${inp('faculty', r.faculty, { ro })}</div><div class="col-md-4">${lab('Agency name, if hired')}${inp('hiredAgency', r.hiredAgency, { ro })}</div><div class="col-md-4">${lab('Contact no / e-mail')}${inp('contact', r.contact, { ro })}</div>
      <div class="col-12">${lab('Brief up of training *')}${area('briefUp', r.briefUp, 4, ro)}</div>
    </div>
    <table class="table table-sm table-bordered align-middle mt-3 mb-2"><tbody>
      <tr><td style="width:46%">Received training material</td><td>${yn('materialReceived')}</td><td class="small">If “Yes” ${rg('materialFormat', ['Hard copy', 'Soft copy'], r.materialFormat)}</td></tr>
      <tr><td>Received training certificate</td><td>${yn('certReceived')}</td><td class="small">If “Yes” ${rg('certFormat', ['Hard copy', 'Soft copy'], r.certFormat)}</td></tr>
      <tr><td>Is training material deposited in library</td><td colspan="2">${yn('materialInLibrary', ['Yes', 'No', 'NA'])}</td></tr>
      <tr><td>Is certificate deposited in HR</td><td colspan="2">${yn('certInHR', ['Yes', 'No', 'NA'])}</td></tr>
      <tr><td>Is certificate uploaded in DMS</td><td colspan="2">${yn('certInDMS', ['Yes', 'No', 'NA'])}</td></tr>
      <tr class="table-light"><td colspan="3" class="small fw-semibold">Further training by the trainee – if required, it must be imparted within one month${r.trainingDate ? ` (by <b>${fmtDate(furtherDue(r.trainingDate))}</b>)` : ''}</td></tr>
      <tr><td>Is training to be imparted further</td><td colspan="2">${yn('imparted')}</td></tr>
      <tr><td>Department / personnel, in case “Yes”</td><td colspan="2">${inp('furtherTo', r.furtherTo, { ro })}</td></tr>
      <tr><td>Training tentative date <span class="text-muted small">(within one month)</span></td><td colspan="2"><div class="row g-2"><div class="col-md-4">${inp('furtherDate', r.furtherDate, { type: 'date', ro })}</div><div class="col-md-4">${inp('furtherFrom', r.furtherFrom, { type: 'time', ro })}</div><div class="col-md-4">${inp('furtherTo2', r.furtherTo2, { type: 'time', ro })}</div></div></td></tr>
      <tr><td>Actual date of further training <span class="text-muted small">(enter after it is done)</span></td><td colspan="2"><div class="row g-2 align-items-center"><div class="col-md-4">${inp('furtherDone', r.furtherDone, { type: 'date' })}</div><div class="col-md-8">${rec && furtherState(rec) ? furtherCell(rec) : ''}</div></div></td></tr>
    </tbody></table>
    <div>${lab('Remarks')}${area('remarks', r.remarks, 2, ro)}</div>
    ${rec ? `<div class="row g-2 mt-2">${signBox('Sign (Trainee)', rec.traineeSign)}${signBox('Sign (HOD)', rec.hodSign)}${signBox('Sign (QMS)', rec.qmsSign)}${signBox('Sign (Training Exec.)', rec.execSign)}</div>` : ''}`;
  const sign = rec ? [['hodSign', 'Sign as HOD', canHod(), 'hod'], ['qmsSign', 'Sign as QMS', canQms(), 'qms'], ['execSign', 'Sign as Training Exec.', canExec(), 'exec']].filter(([k, , ok]) => ok && !rec[k]) : [];
  const m = openModal('External Training Feedback Form', body, { size: 'xl', footer: `<button class="btn btn-light me-auto" data-bs-dismiss="modal">Close</button>${rec ? '<button class="btn btn-outline-secondary" data-print><i class="bi bi-printer"></i> Print</button>' : ''}${sign.map(([k, l]) => `<button class="btn btn-outline-primary" data-sign="${k}">${l}</button>`).join('')}${ro ? (rec.imparted === 'Yes' && own ? '<button class="btn btn-primary" data-done>Save further-training date</button>' : '') : `<button class="btn btn-primary" data-save>${rec ? 'Update' : 'Submit'} feedback</button>`}` });
  m.el.querySelector('[data-print]')?.addEventListener('click', () => printExtFeedback({ ...rec, ...d }));
  m.el.querySelectorAll('[data-sign]').forEach(b => b.onclick = async () => { try { await save('externalFeedback', rec.id, { [b.dataset.sign]: stamp() }, { label: rec.topic }); toast('Signed'); m.close(); onSaved?.(); } catch (e) { toast(e.message, 'error'); } });
  const doneError = (done, from) => done && (done < from || done > today()) ? 'Actual date of further training must be between the training date and today.' : '';
  m.el.querySelector('[data-done]')?.addEventListener('click', async e => {
    const done = readForm(m.el).furtherDone, err = !done ? 'Enter the actual date of the further training.' : doneError(done, rec.trainingDate);
    if (err) return toast(err, 'error');
    e.target.disabled = true;
    try { await save('externalFeedback', rec.id, { furtherDone: done }, { label: rec.topic }); toast('Further training recorded'); m.close(); onSaved?.(); } catch (x) { toast(x.message, 'error'); e.target.disabled = false; }
  });
  m.el.querySelector('[data-save]')?.addEventListener('click', async e => {
    const v = readForm(m.el), errs = [];
    if (!v.topic) errs.push('Training topic'); if (!v.agency) errs.push('Training agency'); if (!v.trainingDate) errs.push('Date of training'); if (!v.briefUp) errs.push('Brief up of training');
    ['materialReceived', 'certReceived', 'materialInLibrary', 'certInHR', 'certInDMS', 'imparted'].forEach(k => { if (!v[k]) errs.push(k.replace(/([A-Z])/g, ' $1').toLowerCase()); });
    if (errs.length) return toast('Please fill: ' + errs.join(', '), 'error');
    if (v.imparted === 'Yes') {
      if (!v.furtherTo || !v.furtherDate) return toast('Training to be imparted further: enter the department / personnel and the tentative date.', 'error');
      if (v.furtherDate < v.trainingDate || v.furtherDate > furtherDue(v.trainingDate)) return toast('The further training must be planned within one month from the date of training.', 'error');
      const bad = doneError(v.furtherDone, v.trainingDate); if (bad) return toast(bad, 'error');
    } else v.furtherDone = '';
    e.target.disabled = true;
    try {
      const keys = ['topic', 'agency', 'trainingDate', 'timeFrom', 'timeTo', 'venue', 'address', 'faculty', 'hiredAgency', 'contact', 'briefUp', 'materialReceived', 'materialFormat', 'certReceived', 'certFormat', 'materialInLibrary', 'certInHR', 'certInDMS', 'imparted', 'furtherTo', 'furtherDate', 'furtherFrom', 'furtherTo2', 'furtherDone', 'remarks'];
      const data = Object.fromEntries(keys.map(k => [k, v[k] ?? '']));
      if (rec) { await save('externalFeedback', rec.id, data, { label: v.topic }); toast('Feedback updated'); }
      else {
        const id = 'xf_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), now = new Date(), base = empFields(emp);
        const fb = { ...base, ...data, status: 'Submitted', submittedAt: now.toISOString(), traineeSign: stamp(), assignmentId: r.assignmentId || '', planId: r.planId || '' };
        fb.late = now > feedbackDeadline(fb);
        await batchWrite([{ col: 'externalFeedback', id, data: fb },
          { col: 'effectivenessSheets', id: 'eff_' + id, data: { ...base, topic: v.topic, faculty: v.faculty || v.hiredAgency || v.agency, trainingDate: v.trainingDate, dueDate: addDaysISO(v.trainingDate, EFF_DAYS), source: 'External', status: 'Pending', feedbackId: id } }]);
        toast(fb.late ? 'Feedback submitted – recorded as LATE (after 24 hours). Effectiveness sheet created (due in 90 days).' : 'Feedback submitted. Effectiveness sheet created – due in 90 days.', fb.late ? 'warning' : 'success');
      }
      m.close(); onSaved?.();
    } catch (x) { toast(x.message, 'error'); e.target.disabled = false; }
  });
  return m;
}

// ================= Training effectiveness sheet =================
export function openEffSheet({ rec, onSaved }) {
  const s = rec, due = sheetDue(s), trainee = role() === 'employee' || state.profile?.employeeId === s.employeeId;
  const canTrainee = s.status === 'Pending' && (trainee || ['trainer', 'deptHead', 'plantAdmin', 'superAdmin'].includes(role())), canRate = canHod() && ['Trainee Submitted', 'HOD Rated'].includes(s.status), canClose = canMr() && s.status === 'HOD Rated';
  const sec = (k, t, n) => `<div class="mb-2">${lab(`${n}) ${t} <span class="text-muted fw-normal">(to be filled by trainee)</span>`)}${area(k, s[k], 3, !canTrainee)}</div>`;
  const body = `<div class="alert alert-${sheetState(s) === 'Overdue' ? 'danger' : 'info'} py-2 small"><i class="bi bi-calendar-check"></i> To be completed within <b>${EFF_DAYS} days</b> of the training – due <b>${fmtDate(due)}</b> · ${badge(sheetState(s))}${sheetLate(s) ? ' <span class="badge text-bg-danger">Trainee submitted late</span>' : ''}</div>
    <div class="row g-2 mb-2"><div class="col-md-4">${lab('Name')}<input class="form-control form-control-sm" value="${esc(s.employeeName)} (${esc(s.employeeCode)})" readonly></div><div class="col-md-4">${lab('Topic')}<input class="form-control form-control-sm" value="${esc(s.topic)}" readonly></div><div class="col-md-4">${lab('Faculty')}<input class="form-control form-control-sm" value="${esc(s.faculty)}" readonly></div>
      <div class="col-md-4">${lab('Date of training')}<input class="form-control form-control-sm" value="${esc(fmtDate(s.trainingDate))}" readonly></div><div class="col-md-4">${lab('E. due date')}<input class="form-control form-control-sm" value="${esc(fmtDate(due))}" readonly></div><div class="col-md-4">${lab('Source (External / Internal)')}<input class="form-control form-control-sm" value="${esc(s.source)}" readonly></div></div>
    ${sec('learnt', 'What you have learnt?', 1)}${sec('implemented', 'What you have implemented in day to day working', 2)}${sec('benefit', 'Benefit after implementation', 3)}${sec('horizontal', 'Horizontal deployment', 4)}
    <h6 class="mt-3">Training effectiveness questionnaire <span class="text-muted small fw-normal">– to be filled by HOD</span></h6>
    <table class="table table-sm table-bordered align-middle mb-1"><thead class="table-light"><tr><th></th>${RATING.map(([n, l]) => `<th class="text-center" style="width:90px">${l} (${n})</th>`).join('')}</tr></thead><tbody>${QUESTIONS.map((q, i) => `<tr><td class="small">${i + 1}) ${esc(q)}</td>${RATING.map(([n]) => `<td class="text-center"><input type="radio" data-k="q${i + 1}" name="q${i + 1}" value="${n}" ${Number(s[`q${i + 1}`]) === n ? 'checked' : ''} ${canRate ? '' : 'disabled'}></td>`).join('')}</tr>`).join('')}</tbody></table>
    <div class="d-flex justify-content-between small"><span class="text-muted">If the average score is below 2.0 the training is considered inadequate. The re-training decision is taken by the Head of Department.</span><b>Average score: <span id="avg">${avgScore(s) ?? '–'}</span> <span id="avgv"></span></b></div>
    <div id="retr" class="mt-2 d-none"><div class="row g-2"><div class="col-md-4">${lab('Re-training required? (HOD decision)')}<div class="small">${rg('retrain', ['Yes', 'No'], s.retrain)}</div></div><div class="col-md-8">${lab('Re-training remarks')}${area('retrainRemarks', s.retrainRemarks, 1, !canRate)}</div></div></div>
    <div class="mt-2">${lab('5) Final comments')}${area('finalComments', s.finalComments, 2, !(canRate || canClose))}</div>
    <div class="row g-2 mt-1">${signBox('Filled by (Trainee)', s.traineeSign)}${signBox('Approved by (HOD)', s.hodSign)}${signBox('Reviewed by (MR)', s.mrSign)}</div>`;
  const m = openModal('Training Effectiveness Report', body, { size: 'xl', footer: `<button class="btn btn-light me-auto" data-bs-dismiss="modal">Close</button><button class="btn btn-outline-secondary" data-print><i class="bi bi-printer"></i> Print</button>${canTrainee ? '<button class="btn btn-outline-primary" data-act="draft">Save draft</button><button class="btn btn-primary" data-act="submit">Submit to HOD</button>' : ''}${canRate ? '<button class="btn btn-primary" data-act="rate">Save rating &amp; approve (HOD)</button>' : ''}${canClose ? '<button class="btn btn-success" data-act="close">Review &amp; close (MR)</button>' : ''}` });
  const upd = () => { const v = readForm(m.el), a = avgScore(v); m.el.querySelector('#avg').textContent = a ?? '–'; const bad = a != null && a < MIN_AVG; m.el.querySelector('#avgv').innerHTML = a == null ? '' : bad ? '<span class="badge text-bg-danger">Inadequate</span>' : '<span class="badge text-bg-success">Adequate</span>'; m.el.querySelector('#retr').classList.toggle('d-none', !bad); };
  m.el.addEventListener('change', upd); upd();
  m.el.querySelector('[data-print]').onclick = () => printEffSheet({ ...s, ...readForm(m.el) });
  m.el.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const v = readForm(m.el), act = b.dataset.act, T = ['learnt', 'implemented', 'benefit', 'horizontal'], out = {};
    try {
      if (act === 'draft' || act === 'submit') {
        T.forEach(k => out[k] = v[k] || '');
        if (act === 'submit') { if (T.some(k => !out[k])) return toast('Please fill all four sections before submitting.', 'error'); out.status = 'Trainee Submitted'; out.traineeSign = stamp(); }
      } else {
        const a = avgScore(v);
        if (act === 'rate') { if (a == null) return toast('Please tick a rating for all 8 questions.', 'error'); if (a < MIN_AVG && !v.retrain) return toast('Average is below 2.0 – please record the re-training decision.', 'error'); QUESTIONS.forEach((_, i) => out[`q${i + 1}`] = Number(v[`q${i + 1}`])); Object.assign(out, { avg: a, adequate: a >= MIN_AVG, retrain: a < MIN_AVG ? v.retrain : '', retrainRemarks: a < MIN_AVG ? v.retrainRemarks || '' : '', finalComments: v.finalComments || '', status: 'HOD Rated', hodSign: stamp() }); }
        else Object.assign(out, { finalComments: v.finalComments || s.finalComments || '', status: 'Closed', mrSign: stamp() });
      }
      b.disabled = true; await save('effectivenessSheets', s.id, out, { label: s.topic }); toast(act === 'draft' ? 'Draft saved' : 'Saved'); m.close(); onSaved?.();
    } catch (e) { toast(e.message, 'error'); b.disabled = false; }
  });
  return m;
}

// ================= printing (layout follows the two controlled templates) =================
function printDoc(title, html) {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.append(f);
  const css = 'body{font:12px Arial,sans-serif;margin:14mm}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:4px 6px;vertical-align:top}h2,h3{margin:2px 0;text-align:center}.c{text-align:center}.nb td{border:0}.h{height:70px}.s{height:60px;vertical-align:bottom}small{color:#444}';
  f.contentDocument.open(); f.contentDocument.write(`<html><head><title>${esc(title)}</title><style>${css}</style></head><body>${html}</body></html>`); f.contentDocument.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 300);
}
const yn = (v, o) => o.map(x => `${v === x ? '☑' : '☐'} ${x}`).join(' &nbsp; ');
const sg = s => s ? `${esc(s.name)}<br><small>${esc(dtLabel(new Date(s.at)))}</small>` : '';
export function printExtFeedback(f) {
  printDoc('External Training Feedback Form', `<h2>POLYPLASTICS</h2><h3>External Training Feedback Form</h3><table style="margin-top:8px"><tr><th>Employee’s name</th><th>Designation</th><th>Department</th><th>Code No.</th></tr><tr><td>${esc(f.employeeName)}</td><td>${esc(f.designation)}</td><td>${esc(nm('departments', f.departmentId))}</td><td>${esc(f.employeeCode)}</td></tr></table>
  <table><tr><td colspan="4"><b>Training Topic:</b> ${esc(f.topic)}</td></tr><tr><td><b>Training Agency:</b> ${esc(f.agency)}</td><td><b>Date:</b> ${esc(fmtDate(f.trainingDate))}</td><td colspan="2" rowspan="3" class="c"><br>Sign (Training Exec.)<br>${sg(f.execSign)}</td></tr>
  <tr><td><b>Venue:</b> ${esc(f.venue)}</td><td><b>Time:</b> ${esc(f.timeFrom)} – ${esc(f.timeTo)}</td></tr><tr><td colspan="2"><b>Address:</b> ${esc(f.address)}</td></tr>
  <tr><td><b>Faculty:</b> ${esc(f.faculty)}</td><td><b>Agency name, if hired:</b> ${esc(f.hiredAgency)}</td><td colspan="2"><b>Contact No / E-mail:</b> ${esc(f.contact)}</td></tr>
  <tr><td colspan="4" class="h"><b>Brief up of Training:</b><br>${esc(f.briefUp).replace(/\n/g, '<br>')}</td></tr>
  <tr><td>Received Training Material</td><td>${yn(f.materialReceived, ['Yes', 'No'])}</td><td colspan="2">If “Yes” ${yn(f.materialFormat, ['Hard copy', 'Soft copy'])}</td></tr>
  <tr><td>Received Training Certificate</td><td>${yn(f.certReceived, ['Yes', 'No'])}</td><td colspan="2">If “Yes” ${yn(f.certFormat, ['Hard copy', 'Soft copy'])}</td></tr>
  <tr><td>Is Training Material Deposited in Library</td><td colspan="3">${yn(f.materialInLibrary, ['Yes', 'No', 'NA'])}</td></tr><tr><td>Is Certificate Deposited in HR</td><td colspan="3">${yn(f.certInHR, ['Yes', 'No', 'NA'])}</td></tr>
  <tr><td>Is Certificate Uploaded in DMS</td><td colspan="3">${yn(f.certInDMS, ['Yes', 'No', 'NA'])}</td></tr><tr><td>Is Training to be Imparted Further</td><td colspan="3">${yn(f.imparted, ['Yes', 'No'])}</td></tr>
  <tr><td>Department / Personnel, In Case “Yes”</td><td colspan="3">${esc(f.furtherTo)}</td></tr><tr><td>Training Tentative Date:</td><td>${esc(fmtDate(f.furtherDate))}</td><td colspan="2">Time from ${esc(f.furtherFrom)} to ${esc(f.furtherTo2)}</td></tr>
  <tr><td>To be imparted by (within one month):</td><td>${f.imparted === 'Yes' && f.trainingDate ? esc(fmtDate(furtherDue(f.trainingDate))) : ''}</td><td colspan="2">Actual date imparted: ${esc(fmtDate(f.furtherDone))}</td></tr>
  <tr class="c"><td class="s">${sg(f.traineeSign)}<br>Sign (Trainee)</td><td class="s">${sg(f.hodSign)}<br>Sign (HOD)</td><td class="s">${sg(f.qmsSign)}<br>Sign (QMS)</td><td class="s">${sg(f.execSign)}<br>Sign (Training Exec.)</td></tr>
  <tr><td colspan="4" class="h"><b>Remarks:</b> ${esc(f.remarks)}</td></tr></table><p><small>Note: Training must be planned within one month from the date of training.</small></p>`);
}
export function printEffSheet(s) {
  const a = avgScore(s), blk = (t, k) => `<tr><td colspan="9"><b>${t}</b> (To be filled by trainee)<div style="min-height:55px">${esc(s[k]).replace(/\n/g, '<br>')}</div></td></tr>`;
  printDoc('Training Effectiveness Report', `<h2>POLYPLASTICS</h2><h3>Training Effectiveness Report</h3><table style="margin-top:8px"><tr><td colspan="4"><b>Name:</b> ${esc(s.employeeName)} (${esc(s.employeeCode)})</td><td colspan="5"><b>Topic:</b> ${esc(s.topic)}</td></tr>
  <tr><td colspan="4"><b>Faculty:</b> ${esc(s.faculty)}</td><td colspan="3"><b>Date of Training:</b> ${esc(fmtDate(s.trainingDate))}</td><td colspan="2"><b>E. Due Date:</b> ${esc(fmtDate(sheetDue(s)))}</td></tr><tr><td colspan="9"><b>Source (External/Internal):</b> ${esc(s.source)}</td></tr>
  ${blk('1) What you have learnt?', 'learnt')}${blk('2) What you have implemented in day to day working', 'implemented')}${blk('3) Benefit after implementation', 'benefit')}${blk('4) Horizontal Deployment.', 'horizontal')}
  <tr><td colspan="5"><b>Training Effectiveness Questionnaires:</b> To be filled by HOD</td><td colspan="4" class="c"><b>Rating</b> (tick in relevant column)</td></tr><tr class="c"><td colspan="5"></td>${RATING.map(([n, l]) => `<td>${l} (${n})</td>`).join('')}</tr>
  ${QUESTIONS.map((q, i) => `<tr><td colspan="5">${i + 1}) ${esc(q)}</td>${RATING.map(([n]) => `<td class="c">${Number(s[`q${i + 1}`]) === n ? '✔' : ''}</td>`).join('')}</tr>`).join('')}
  <tr><td colspan="7"><small>Note: If average score is &lt;2.0, training will be considered as inadequate. Re-training decision will be taken by Head of Dept.</small>${s.retrain ? `<br>Re-training required: <b>${esc(s.retrain)}</b> ${esc(s.retrainRemarks)}` : ''}</td><td colspan="2"><b>Average Score</b><br>${a ?? ''}</td></tr>
  <tr><td colspan="9"><b>5) Final Comments:</b><div style="min-height:45px">${esc(s.finalComments).replace(/\n/g, '<br>')}</div></td></tr>
  <tr class="c"><td colspan="3" class="s">${sg(s.traineeSign)}<br>Filled by (Trainee)</td><td colspan="3" class="s">${sg(s.hodSign)}<br>Apprd By (HOD)</td><td colspan="3" class="s">${sg(s.mrSign)}<br>Reviewed by (MR)</td></tr></table>`);
}

/** TRG-F-04 Training – Attendance and Feedback sheet, filled from the recorded attendance (manual or QR) */
export function printAttendanceSheet(plan, asg, att) {
  const rec = asg.map(a => ({ a, t: att.get(a.employeeId) })), pres = rec.filter(r => r.t?.present), abs = rec.filter(r => !r.t?.present), pct = asg.length ? Math.round(1000 * pres.length / asg.length) / 10 : 0;
  const cell = r => r ? `<td>${esc(r.a.employeeName)}</td><td>${esc(r.a.employeeCode)}</td><td>${esc(nm('departments', r.a.departmentId))}</td><td class="c">${r.t?.rating || ''}</td><td class="c">${r.t?.via === 'QR' ? 'QR ✔' : ''}</td>` : '<td>&nbsp;</td><td></td><td></td><td></td><td></td>';
  const n = Math.max(40, Math.ceil(pres.length / 2) * 2), half = n / 2, rows = Array.from({ length: half }, (_, i) => `<tr><td>${i + 1})</td>${cell(pres[i])}<td>${i + 1 + half})</td>${cell(pres[i + half])}</tr>`).join('');
  printDoc('TRG-F-04', `<h2>POLYPLASTICS</h2><h3>TRAINING – ATTENDANCE AND FEED BACK SHEET</h3>
  <table style="margin-top:8px"><tr><td><b>Topic</b></td><td colspan="3">${esc(plan.title)}</td><td><b>Date:</b> ${esc(fmtDate(plan.actualDate || plan.plannedDate))}</td><td colspan="2"><b>Time:</b> ${esc(plan.timeFrom || '____')} to ${esc(plan.timeTo || '____')}</td></tr>
  <tr><td><b>Faculty</b></td><td colspan="3">${esc(plan.trainerName)}</td><td><b>Total Plan:</b> ${asg.length}</td><td colspan="2"><b>Present:</b> ${pres.length}</td></tr>
  <tr><td><b>% Presence</b></td><td colspan="3">[Present / Plan x 100] = ${pct}%</td><td>Faculty Signature</td><td colspan="2"></td></tr></table>
  <table style="margin-top:6px;font-size:10px"><tr><th>S.No.</th><th>Name</th><th>Code</th><th>Dept.</th><th>Rating</th><th>Sign</th><th>S.No.</th><th>Name</th><th>Code</th><th>Dept.</th><th>Rating</th><th>Sign</th></tr>${rows}</table>
  <p style="margin:6px 0 2px"><b>Absentees List</b></p><table style="font-size:10px"><tr><th>S.No.</th><th>Name</th><th>Code</th><th>Dept.</th><th>Rating</th><th>Description</th></tr>
  ${[[4, 'Fully understand the content & can guide subordinates'], [3, 'Well understood, training will have effect on my work'], [2, 'Learn somehow, interested in retraining'], [1, 'Not understand the contents, retraining required']].map(([r, d], i) => `<tr><td>${abs[i] ? i + 1 : ''}</td><td>${esc(abs[i]?.a.employeeName)}</td><td>${esc(abs[i]?.a.employeeCode)}</td><td>${esc(nm('departments', abs[i]?.a.departmentId))}</td><td class="c">${r}</td><td>${d}</td></tr>`).join('')}</table>
  ${abs.length > 4 ? `<p style="font-size:10px">More absentees: ${abs.slice(4).map(r => esc(r.a.employeeName) + ' (' + esc(r.a.employeeCode) + ')').join(', ')}</p>` : ''}
  <p style="margin-top:24px;display:flex;justify-content:space-between"><span>&nbsp;&nbsp;/ &nbsp;/ &nbsp;&nbsp;&nbsp;&nbsp;Reviewed by:</span><span>Approved by:&nbsp;&nbsp;&nbsp; / &nbsp;/</span></p><p><small>TRG-F-04/04/010916/11</small></p>`);
}
