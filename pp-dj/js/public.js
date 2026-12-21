// Screens that work WITHOUT signing in: the exam (employee code only) and the Top Management summary.
// They talk to Cloud Functions that return only what is needed; the Super Admin can switch each off (Master Settings → Branding & public access).
import { callFn } from './data.js';
import { esc } from './ui.js';
import { LANGS, langName, tx, examLang, setExamLang } from './i18n.js';
import { makeCertificate } from './certpdf.js';
import { MONTHS } from './calc.js';

const err = m => `<div class="alert alert-danger py-2">${esc(m)}</div>`;

// =========================================================== EXAM
/**
 * Runs the whole exam flow inside `root`: code → confirm details → exam (timer) → result / answers / certificate.
 * opts: { examId, code?, onFinish() } – with `code` given (signed-in employee) the code step is skipped.
 */
export function examFlow(root, { examId, code = '', onFinish }) {
  let info = null, ses = null, ql = 'en', timer = null, offset = 0, picked = {}, busy = false, grab = () => {};
  const t = (k, v) => tx(ql, k, v);
  const done = () => { clearInterval(timer); onFinish?.(); };
  const codeStep = (msg = '') => {
    root.innerHTML = `<div class="mx-auto" style="max-width:380px"><h5 class="mb-3 text-center">Enter your employee code</h5>${msg ? err(msg) : ''}
      <input id="xc" class="form-control form-control-lg text-center text-uppercase" placeholder="e.g. E001" autocomplete="off" autocapitalize="characters" value="${esc(code)}">
      <button class="btn btn-primary btn-lg w-100 mt-3" id="xg">Continue</button><div class="text-muted small text-center mt-3">Your name, department and other details are picked up automatically.</div></div>`;
    const go = () => lookup(root.querySelector('#xc').value);
    root.querySelector('#xg').onclick = go; root.querySelector('#xc').onkeydown = e => { if (e.key === 'Enter') go(); }; root.querySelector('#xc').focus();
  };
  async function lookup(c) {
    c = String(c || '').trim(); if (!c) return codeStep('Please enter your employee code.');
    root.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
    try { info = await callFn('examLookup', { examId, code: c }); code = info.employee.code; confirmStep(); } catch (e) { code = ''; codeStep(e.message); }
  }
  const confirmStep = () => {
    const { employee: e, exam: x } = info, row = (l, v) => v ? `<tr><th class="text-muted fw-normal" style="width:42%">${l}</th><td class="fw-semibold">${esc(v)}</td></tr>` : '';
    root.innerHTML = `<div class="mx-auto" style="max-width:520px"><h5 class="text-center mb-3">${esc(x.title)}</h5>
      <div class="panel mb-3"><table class="table table-sm mb-0">${row('Name', e.name)}${row('Employee code', e.code)}${row('Department', e.department)}${row('Designation', e.designation)}${row('Plant', e.plant)}</table></div>
      <div class="panel mb-3"><table class="table table-sm mb-0">${row('Training', x.moduleName)}${row('Questions', String(x.questionCount))}${row('Pass mark', x.passPct + '%')}${row('Time limit', x.timeLimitMin ? x.timeLimitMin + ' minutes' : 'No time limit')}${row('Attempt', `${x.attempt} of ${x.maxAttempts}`)}${row('Closes at', String(x.endAt || '').replace('T', ' '))}</table></div>
      ${x.instructions ? `<p class="small text-muted">${esc(x.instructions)}</p>` : ''}
      <div class="d-flex gap-2"><button class="btn btn-light flex-fill" id="xn">Not me</button><button class="btn btn-success flex-fill btn-lg" id="xs"><i class="bi bi-play-fill"></i> Start exam</button></div>
      ${x.timeLimitMin ? '<div class="small text-center text-muted mt-2">The timer starts when you press Start and cannot be paused.</div>' : ''}</div>`;
    root.querySelector('#xn').onclick = () => { code = ''; codeStep(); }; root.querySelector('#xs').onclick = start;
  };
  async function start() {
    root.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
    try { ses = await callFn('examStart', { examId, code }); } catch (e) { return codeStep(e.message); }
    offset = ses.now - Date.now(); picked = {};
    const avail = ['en', ...LANGS.map(l => l[0]).filter(c => c !== 'en' && ses.questions.some(q => q.tr?.[c]?.text))];
    ql = avail.includes(examLang(code)) ? examLang(code) : 'en';
    const view = q => { const v = ql !== 'en' ? q.tr?.[ql] : null; return { text: v?.text || q.text, opts: q.options.map((o, j) => v?.options?.[j] || o) }; };
    const body = () => ses.questions.map((q, i) => { const v = view(q); return `<div class="mb-3 pb-2 border-bottom"><b>${i + 1}. ${esc(v.text)}</b> <small class="text-muted">${t('({n} mark)', { n: q.marks })}</small>${v.opts.map((o, j) => `<div class="form-check py-1"><input class="form-check-input" type="radio" name="${q.id}" value="${j}" id="${q.id}_${j}" ${picked[q.id] === j ? 'checked' : ''}><label class="form-check-label" for="${q.id}_${j}">${esc(o)}</label></div>`).join('')}</div>`; }).join('');
    const x = info.exam, draw = () => {
      root.innerHTML = `<div class="exam-head"><div><b>${esc(x.title)}</b><div class="small text-muted">${esc(info.employee.name)} · ${esc(info.employee.code)}</div></div>
        <div class="ms-auto d-flex align-items-center gap-3">${avail.length > 1 ? `<i class="bi bi-translate text-info" title="Language / भाषा"></i><select id="xl" class="form-select form-select-sm w-auto" title="${t('Exam language')}" aria-label="Exam language">${avail.map(c => `<option value="${c}" ${c === ql ? 'selected' : ''}>${langName(c)}</option>`).join('')}</select>` : ''}${ses.expiresAt ? '<div class="exam-timer" id="xt">--:--</div>' : ''}</div></div>
        <div id="xb" lang="${ql}" class="mt-3">${body()}</div><div class="text-end mb-4"><button class="btn btn-primary btn-lg" id="xsub">${t('Submit answers')}</button></div>`;
      root.querySelector('#xl')?.addEventListener('change', e => { grab(); ql = e.target.value; setExamLang(ql, code); draw(); });
      root.querySelector('#xsub').onclick = () => submit(false);
    };
    grab = () => ses.questions.forEach(q => { const c = root.querySelector(`[name="${q.id}"]:checked`); if (c) picked[q.id] = Number(c.value); });
    draw(); tick();
    clearInterval(timer); if (ses.expiresAt) timer = setInterval(tick, 500);
  }
  function tick() {
    const el = root.querySelector('#xt'); if (!el || !ses.expiresAt) return;
    const left = Math.max(0, ses.expiresAt - (Date.now() + offset)), m = Math.floor(left / 60000), s = Math.floor(left / 1000) % 60;
    el.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; el.classList.toggle('low', left < 60000);
    if (left <= 0) { clearInterval(timer); submit(true); }
  }
  async function submit(auto) {
    if (busy) return; busy = true; grab();
    if (!auto && Object.keys(picked).length < ses.questions.length && !confirm(t('Some questions are unanswered. Submit anyway?'))) { busy = false; return; }
    clearInterval(timer); root.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div><div class="mt-2">Submitting…</div></div>';
    try { resultStep(await callFn('examSubmit', { sessionId: ses.sessionId, answers: picked }), auto); }
    catch (e) { root.innerHTML = `<div class="mx-auto" style="max-width:480px">${err(e.message)}<button class="btn btn-primary w-100" id="xo">OK</button></div>`; root.querySelector('#xo').onclick = done; }
    busy = false;
  }
  function resultStep(r, auto) {
    const view = q => { const v = ql !== 'en' ? q.tr?.[ql] : null; return { text: v?.text || q.text, opts: q.options.map((o, j) => v?.options?.[j] || o) }; };
    const head = !r.showResult ? `<div class="text-center py-4"><i class="bi bi-check-circle display-3 text-success"></i><h4 class="mt-2">Your answers have been submitted</h4><p class="text-muted">The result will be shared by your trainer.</p></div>`
      : `<div class="text-center py-3"><div class="display-3 ${r.result === 'Pass' ? 'text-success' : 'text-danger'}">${r.pct}%</div><div class="text-muted">${r.score} / ${r.maxScore} marks</div>
         <h4 class="mt-2">${r.result === 'Pass' ? t('Passed 🎉') : t('Not passed')}</h4><p class="text-muted">${r.result === 'Pass' ? t('Training completed.') : r.status === 'Failed' ? t('Maximum attempts reached – your Plant Admin has been informed.') : t('You can attempt the reassessment.')}</p>${auto ? '<p class="small text-warning">Time ended – answers were submitted automatically.</p>' : ''}</div>`;
    const rev = r.review ? `<h6 class="mt-3">Your answers</h6>${r.review.map((x, i) => { const q = ses.questions.find(z => z.id === x.id), v = view(q), ok = x.picked === x.correct;
      return `<div class="border rounded p-2 mb-2 ${ok ? 'border-success' : 'border-danger'}"><div class="fw-semibold">${i + 1}. ${esc(v.text)} <i class="bi bi-${ok ? 'check-circle-fill text-success' : 'x-circle-fill text-danger'}"></i></div>
        <div class="small">Your answer: <b>${x.picked == null ? '— not answered —' : esc(v.opts[x.picked])}</b></div>${ok ? '' : `<div class="small text-success">Correct answer: <b>${esc(v.opts[x.correct])}</b></div>`}</div>`; }).join('')}` : '';
    root.innerHTML = `<div class="mx-auto" style="max-width:640px">${head}${rev}
      <div class="d-flex gap-2 justify-content-center mt-3 flex-wrap">${r.certificate ? '<button class="btn btn-outline-primary" id="xcert"><i class="bi bi-award"></i> Download certificate</button>' : ''}<button class="btn btn-primary" id="xdone">Finish</button></div>
      ${r.certificate?.provisional ? '<div class="small text-muted text-center mt-2">The certificate is provisional until your Plant Admin approves it.</div>' : ''}</div>`;
    root.querySelector('#xcert')?.addEventListener('click', () => makeCertificate(r.certificate)); root.querySelector('#xdone').onclick = done;
  }
  code ? lookup(code) : codeStep();
}

// =========================================================== TOP MANAGEMENT
const num = v => (v ?? 0).toLocaleString('en-IN');
export async function topMgmtView(root) {
  const cy = new Date().getFullYear(), S = { plantId: 'ALL', year: cy, month: 'ALL' }; let plants = [];
  const years = []; for (let y = cy + 1; y >= cy - 4; y--) years.push(y);
  const pill = (g, v, l, on) => `<button type="button" class="fpill ${on ? 'on' : ''}" data-g="${g}" data-v="${esc(String(v))}">${esc(l)}</button>`, sep = '<span class="fsep"></span>';
  const bar = () => `<div class="filter-bar tm-bar"><div class="fgroup"><span class="flabel"><i class="bi bi-building"></i></span>${pill('plantId', 'ALL', 'All Plants', S.plantId === 'ALL')}${plants.map(p => pill('plantId', p.id, p.name, S.plantId === p.id)).join('')}</div>${sep}
    <div class="fgroup"><span class="flabel"><i class="bi bi-calendar3"></i></span>${pill('year', 'ALL', 'All', S.year === 'ALL')}${years.map(y => pill('year', y, y, S.year === y)).join('')}</div>${sep}
    <div class="fgroup">${pill('month', 'ALL', 'All', S.month === 'ALL')}${MONTHS.map((m, i) => pill('month', i + 1, m, S.month === i + 1)).join('')}</div></div>`;
  const card = (l, v, cls = '', sub = '') => `<div class="col-6 col-md-4 col-xl-3"><div class="kpi ${cls}"><div class="v">${v}</div><div class="l">${esc(l)}</div>${sub ? `<div class="small text-muted">${sub}</div>` : ''}</div></div>`;
  const trend = (r, ty) => { const W = 640, H = 180, bw = W / 12; return `<svg viewBox="0 0 ${W} ${H + 24}" class="w-100" role="img" aria-label="Monthly completion %">${r.map((m, i) => { const h = Math.round((m.pct / 100) * H), x = i * bw + 8; return `<g><rect x="${x}" y="${H - h}" width="${bw - 16}" height="${Math.max(h, 1)}" rx="3" fill="${m.pct >= 80 ? '#2e9d5b' : m.pct >= 50 ? '#e0a800' : '#d9534f'}" opacity="${m.assigned ? 1 : .25}"><title>${MONTHS[i]} ${ty}: ${m.completed}/${m.assigned} completed (${m.pct}%)</title></rect>
      <text x="${x + (bw - 16) / 2}" y="${H + 16}" text-anchor="middle" font-size="12" fill="#6b7a90">${MONTHS[i]}</text>${m.assigned ? `<text x="${x + (bw - 16) / 2}" y="${H - h - 4}" text-anchor="middle" font-size="11" fill="#3a4a63">${m.pct}%</text>` : ''}</g>`; }).join('')}</svg>`; };
  async function load() {
    const box = root.querySelector('#tmb'); box.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
    try {
      const d = await callFn('topMgmt', { plantId: S.plantId, year: S.year === 'ALL' ? 0 : S.year, month: S.month === 'ALL' ? 0 : S.month }), k = d.kpi;
      if (!plants.length) { plants = d.plants; root.querySelector('#tmbar').innerHTML = bar(); }
      box.innerHTML = `<div class="row g-3 mb-3">${card('Active employees', num(k.employees))}${card('Trainings assigned', num(k.assigned))}${card('Completed', num(k.completed), 'good')}${card('Completion %', k.completionPct + '%', k.completionPct >= 80 ? 'good' : k.completionPct >= 50 ? 'warn' : 'bad')}
        ${card('Pending', num(k.pending), 'warn')}${card('Overdue', num(k.overdue), k.overdue ? 'bad' : 'good')}${card('Employees trained', num(k.trained))}${card('Certificates issued', num(k.certificates))}
        ${card('Assessments taken', num(k.assessments), '', `Pass rate ${k.passRate}%`)}${card('Average score', k.avgScore + '%')}${card('Training plan adherence', k.plansPct + '%', '', `${k.plansDone} of ${k.plansPlanned} sessions held`)}${card('Training effectiveness', k.effectivePct + '%', '', `${k.reviews} review(s)`)}</div>
        <div class="panel mb-3"><h6>Monthly completion % – ${d.trendYear}</h6>${trend(d.trend, d.trendYear)}</div>
        ${d.byPlant.length ? `<div class="panel"><h6>Plant-wise</h6><div class="table-responsive"><table class="table table-sm align-middle mb-0"><thead><tr><th>Plant</th><th class="text-end">Employees</th><th class="text-end">Assigned</th><th class="text-end">Completed</th><th class="text-end">Completion %</th><th class="text-end">Overdue</th><th class="text-end">Avg score</th><th class="text-end">Certificates</th></tr></thead><tbody>${d.byPlant.map(p => `<tr><td>${esc(p.name)}</td><td class="text-end">${num(p.employees)}</td><td class="text-end">${num(p.assigned)}</td><td class="text-end">${num(p.completed)}</td><td class="text-end fw-semibold">${p.completionPct}%</td><td class="text-end ${p.overdue ? 'text-danger' : ''}">${num(p.overdue)}</td><td class="text-end">${p.avgScore}%</td><td class="text-end">${num(p.certificates)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
        <div class="small text-muted mt-2">Updated ${new Date(d.generatedAt).toLocaleString('en-IN')} · summary figures only, no personal data.</div>`;
    } catch (e) { box.innerHTML = err(e.message); }
  }
  root.innerHTML = `<div id="tmbar">${bar()}</div><div id="tmb" class="mt-3"></div>`;
  root.querySelector('#tmbar').onclick = e => {
    const b = e.target.closest('.fpill'); if (!b) return; const { g, v } = b.dataset;
    S[g] = g === 'plantId' ? v : v === 'ALL' ? 'ALL' : Number(v); root.querySelector('#tmbar').innerHTML = bar(); load();
  };
  await load();
}

// =========================================================== CERTIFICATE VERIFY (QR on the certificate)
export async function verifyView(root, id, onClose) {
  root.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
  try {
    const c = await callFn('certVerify', { id }), row = (l, v) => v ? `<tr><th class="text-muted fw-normal" style="width:40%">${l}</th><td class="fw-semibold">${esc(v)}</td></tr>` : '';
    root.innerHTML = `<div class="mx-auto" style="max-width:520px"><div class="text-center mb-3"><i class="bi bi-${c.valid ? 'patch-check-fill text-success' : 'hourglass-split text-warning'} display-3"></i>
      <h4 class="mt-2">${c.valid ? 'Genuine certificate' : 'Certificate pending approval'}</h4><div class="text-muted">${c.valid ? 'This certificate was issued through DOJO 2.0.' : 'The assessment is recorded, but the certificate has not been approved yet.'}</div></div>
      <div class="panel"><table class="table table-sm mb-0">${row('Name', c.employeeName)}${row('Employee code', c.employeeCode)}${row('Plant', c.plant)}${row('Training', c.moduleName)}${row('Score', c.score != null ? c.score + '%' : '')}${row('Completed on', c.completedDate)}${row('Certificate no.', c.certNo)}</table></div>
      <div class="text-center mt-3"><button class="btn btn-outline-secondary" id="vc">Close</button></div></div>`;
  } catch (e) { root.innerHTML = `<div class="mx-auto" style="max-width:480px">${err(e.message)}<div class="text-center"><button class="btn btn-outline-secondary" id="vc">Close</button></div></div>`; }
  root.querySelector('#vc').onclick = onClose;
}

/** Attendance + feedback after a training (TRG-F-04), opened from the trainer's QR code – no sign-in */
const RATE = [[4, 'Fully understand the content & can guide subordinates'], [3, 'Well understood, training will have effect on my work'], [2, 'Learn somehow, interested in retraining'], [1, 'Not understand the contents, retraining required']];
export function attFlow(root, { planId, onFinish }) {
  let info = null, code = '';
  const wrap = h => { root.innerHTML = `<div class="mx-auto" style="max-width:480px">${h}</div>`; };
  const codeStep = (msg = '') => {
    wrap(`<h5 class="mb-3 text-center">Training attendance &amp; feedback</h5>${msg ? err(msg) : ''}<input id="ac" class="form-control form-control-lg text-center text-uppercase" placeholder="Employee code, e.g. E001" autocomplete="off" autocapitalize="characters" value="${esc(code)}"><button class="btn btn-primary btn-lg w-100 mt-3" id="ag">Continue</button>`);
    const go = () => lookup(root.querySelector('#ac').value); root.querySelector('#ag').onclick = go; root.querySelector('#ac').onkeydown = e => { if (e.key === 'Enter') go(); }; root.querySelector('#ac').focus();
  };
  async function lookup(c) {
    c = String(c || '').trim(); if (!c) return codeStep('Please enter your employee code.');
    wrap('<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>');
    try { info = await callFn('attLookup', { planId, code: c }); code = info.employee.code; info.already ? doneStep(true) : rateStep(); } catch (e) { code = ''; codeStep(e.message); }
  }
  const rateStep = () => {
    const { employee: e, training: t } = info;
    wrap(`<h5 class="text-center mb-1">${esc(t.title)}</h5><div class="text-center text-muted small mb-3">${esc(t.date)}${t.faculty ? ' · Faculty: ' + esc(t.faculty) : ''}</div>
      <div class="panel mb-3"><b>${esc(e.name)}</b> <span class="text-muted">(${esc(e.code)})</span><div class="small text-muted">${esc(e.department)} ${e.designation ? '· ' + esc(e.designation) : ''}</div></div>
      <div class="fw-semibold mb-2">How well did you understand the training?</div>
      ${RATE.map(([n, d]) => `<label class="d-flex gap-2 align-items-start border rounded p-2 mb-2"><input type="radio" name="rt" value="${n}" class="mt-1"><span><b>${n}</b> – ${esc(d)}</span></label>`).join('')}
      <textarea id="cm" class="form-control mt-2" rows="2" maxlength="500" placeholder="Comment (optional)"></textarea>
      <div class="d-flex gap-2 mt-3"><button class="btn btn-light flex-fill" id="an">Not me</button><button class="btn btn-success flex-fill btn-lg" id="as">Submit</button></div><div class="small text-muted text-center mt-2">Submitting marks you present for this training.</div>`);
    root.querySelector('#an').onclick = () => { code = ''; codeStep(); };
    root.querySelector('#as').onclick = async ev => {
      const r = root.querySelector('input[name=rt]:checked'); if (!r) return alert('Please choose a rating.');
      ev.target.disabled = true;
      try { await callFn('attSubmit', { planId, code, rating: Number(r.value), comment: root.querySelector('#cm').value }); doneStep(false); } catch (e) { ev.target.disabled = false; alert(e.message); }
    };
  };
  const doneStep = already => wrap(`<div class="text-center py-4"><i class="bi bi-check-circle-fill text-success" style="font-size:64px"></i><h4 class="mt-2">${already ? 'Already recorded' : 'Thank you!'}</h4><p>${already ? 'Your attendance and feedback for this training were already recorded.' : 'Your attendance and feedback have been recorded.'}</p><button class="btn btn-primary" id="ad">Done</button></div>`) || root.querySelector('#ad').addEventListener('click', () => onFinish?.());
  codeStep();
}
