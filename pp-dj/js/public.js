// Screens that work WITHOUT signing in: the exam (employee code only) and the Top Management summary.
// They talk to Cloud Functions that return only what is needed; the Super Admin can switch each off (Master Settings → Branding & public access).
import { callFn } from './data.js';
import { esc } from './ui.js';
import { LANGS, langName, tx, examLang, setExamLang } from './i18n.js';
import { makeCertificate } from './certpdf.js';
import { MONTHS } from './calc.js';

const err = m => `<div class="alert alert-danger py-2">${esc(m)}</div>`;
const pinInput = (id, v) => `<input id="${id}" class="form-control form-control-lg text-center mt-2" placeholder="Session PIN (6 digits)" inputmode="numeric" maxlength="6" autocomplete="off" value="${esc(v)}">`;

// =========================================================== EXAM
/**
 * Runs the whole exam flow inside `root`: code → confirm details → exam (timer) → result / answers / certificate.
 * opts: { examId, code?, onFinish() } – with `code` given (signed-in employee) the code step is skipped.
 */
export function examFlow(root, { examId, code = '', onFinish }) {
  const askPin = !code; let pin = '';                       // signed-in employees come with their code and need no PIN
  let info = null, ses = null, ql = 'en', timer = null, offset = 0, picked = {}, busy = false, grab = () => {};
  let redraw = () => {}, translated = new Set(), loading = '', failed = '';
  const t = (k, v) => tx(ql, k, v);
  const done = () => { clearInterval(timer); onFinish?.(); };
  const codeStep = (msg = '') => {
    root.innerHTML = `<div class="mx-auto" style="max-width:380px"><h5 class="mb-3 text-center">Enter your employee code</h5>${msg ? err(msg) : ''}
      <input id="xc" class="form-control form-control-lg text-center text-uppercase" placeholder="e.g. E001" autocomplete="off" autocapitalize="characters" value="${esc(code)}">
      ${askPin ? pinInput('xp', pin) : ''}
      <button class="btn btn-primary btn-lg w-100 mt-3" id="xg">Continue</button><div class="text-muted small text-center mt-3">Your name, department and other details are picked up automatically.</div></div>`;
    const go = () => { if (askPin) pin = root.querySelector('#xp').value.trim(); lookup(root.querySelector('#xc').value); };
    root.querySelector('#xg').onclick = go; root.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') go(); }); root.querySelector('#xc').focus();
  };
  async function lookup(c) {
    c = String(c || '').trim(); if (!c) return codeStep('Please enter your employee code.');
    root.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
    try { info = await callFn('examLookup', { examId, code: c, pin }); code = info.employee.code; confirmStep(); } catch (e) { code = ''; codeStep(e.message); }
  }
  const confirmStep = () => {
    const { employee: e, exam: x } = info, row = (l, v) => v ? `<tr><th class="text-muted fw-normal" style="width:42%">${l}</th><td class="fw-semibold">${esc(v)}</td></tr>` : '';
    root.innerHTML = `<div class="mx-auto" style="max-width:520px"><h5 class="text-center mb-3">${esc(x.title)}</h5>
      <div class="panel mb-3"><table class="table table-sm mb-0">${row('Name', e.name)}${row('Employee code', e.code)}${row('Department', e.department)}${row('Designation', e.designation)}${row('Plant', e.plant)}</table></div>
      <div class="panel mb-3"><table class="table table-sm mb-0">${row('Training', x.moduleName)}${row('Topics', x.combined ? x.topics.join(', ') : '')}${row('Questions', String(x.questionCount))}${row('Pass mark', x.passPct == null ? 'As set for each topic' : x.passPct + '%')}${row('Time limit', x.timeLimitMin ? x.timeLimitMin + ' minutes' : 'No time limit')}${row('Attempt', x.combined ? '' : `${x.attempt} of ${x.maxAttempts}`)}${row('Closes at', String(x.endAt || '').replace('T', ' '))}</table></div>
      ${x.instructions ? `<p class="small text-muted">${esc(x.instructions)}</p>` : ''}
      <div class="d-flex gap-2"><button class="btn btn-light flex-fill" id="xn">Not me</button><button class="btn btn-success flex-fill btn-lg" id="xs"><i class="bi bi-play-fill"></i> Start exam</button></div>
      ${x.timeLimitMin ? '<div class="small text-center text-muted mt-2">The timer starts when you press Start and cannot be paused.</div>' : ''}</div>`;
    root.querySelector('#xn').onclick = () => { code = ''; codeStep(); }; root.querySelector('#xs').onclick = start;
  };
  async function start() {
    root.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>';
    try { ses = await callFn('examStart', { examId, code, pin }); } catch (e) { return codeStep(e.message); }
    offset = ses.now - Date.now(); picked = {}; translated = new Set(); loading = failed = '';
    ql = LANGS.some(l => l[0] === examLang(code)) ? examLang(code) : 'en';
    const view = q => { const v = ql !== 'en' ? q.tr?.[ql] : null; return { text: v?.text || q.text, opts: q.options.map((o, j) => v?.options?.[j] || o) }; };
    const body = () => ses.questions.map((q, i) => { const v = view(q), head = q.topic && q.topic !== ses.questions[i - 1]?.topic ? `<h6 class="mt-3 mb-2 text-primary">${esc(q.topic)}</h6>` : ''; return `${head}<div class="mb-3 pb-2 border-bottom"><b>${i + 1}. ${esc(v.text)}</b> <small class="text-muted">${t('({n} mark)', { n: q.marks })}</small>${v.opts.map((o, j) => `<div class="form-check py-1"><input class="form-check-input" type="radio" name="${q.id}" value="${j}" id="${q.id}_${j}" ${picked[q.id] === j ? 'checked' : ''}><label class="form-check-label" for="${q.id}_${j}">${esc(o)}</label></div>`).join('')}</div>`; }).join('');
    const x = info.exam, draw = () => {
      root.innerHTML = `<div class="exam-head"><div><b>${esc(x.title)}</b><div class="small text-muted">${esc(info.employee.name)} · ${esc(info.employee.code)}</div></div>
        <div class="ms-auto d-flex align-items-center gap-3">${loading === ql ? '<div class="spinner-border spinner-border-sm text-info" role="status" aria-label="Translating"></div>' : ''}<i class="bi bi-translate text-info" title="Language / भाषा"></i><select id="xl" class="form-select form-select-sm w-auto" title="${t('Exam language')}" aria-label="Exam language">${LANGS.map(([c, n]) => `<option value="${c}" ${c === ql ? 'selected' : ''}>${n}</option>`).join('')}</select>${ses.expiresAt ? '<div class="exam-timer" id="xt">--:--</div>' : ''}</div></div>
        ${failed === ql ? `<div class="alert alert-warning py-2 mt-3 mb-0">${t('Translation is not available right now – showing English.')}${ql !== 'en' ? ' (Translation is not available right now.)' : ''}</div>` : ''}
        <div id="xb" lang="${ql}" class="mt-3">${body()}</div><div class="text-end mb-4"><button class="btn btn-primary btn-lg" id="xsub">${t('Submit answers')}</button></div>`;
      root.querySelector('#xl').addEventListener('change', e => { grab(); ql = e.target.value; setExamLang(ql, code); failed = ''; draw(); translate(); });
      root.querySelector('#xsub').onclick = () => submit(false);
    };
    grab = () => ses.questions.forEach(q => { const c = root.querySelector(`[name="${q.id}"]:checked`); if (c) picked[q.id] = Number(c.value); });
    redraw = () => { grab(); draw(); tick(); };
    draw(); tick(); translate();
    clearInterval(timer); if (ses.expiresAt) timer = setInterval(tick, 500);
  }
  /** questions are written in English: fetch the chosen language once (skipped when the administrator typed all of it) */
  async function translate() {
    const lang = ql, s = ses;
    const typed = q => q.tr?.[lang]?.text && q.options.every((o, j) => q.tr[lang].options?.[j]);
    if (lang === 'en' || translated.has(lang) || loading === lang || s.questions.every(typed)) return;
    loading = lang; redraw();
    try {
      const { tr } = await callFn('examTranslate', { sessionId: s.sessionId, lang });
      s.questions.forEach(q => { if (tr[q.id]) q.tr = { ...q.tr, [lang]: tr[q.id] }; }); translated.add(lang);
    } catch { failed = lang; }
    if (loading === lang) loading = '';
    if (s === ses && !busy && root.querySelector('#xb')) redraw();      // never paint over a submitted exam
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
    const byTopic = r.combined && r.showResult ? `<table class="table table-sm align-middle mt-2"><tbody>${r.topics.map(z => `<tr><td>${esc(z.name)}</td><td class="text-end">${z.show ? `${z.pct}%` : ''}</td><td class="text-end">${z.show ? `<span class="badge text-bg-${z.result === 'Pass' ? 'success' : 'danger'}">${z.result === 'Pass' ? 'Pass' : z.status === 'Failed' ? 'Fail – no attempts left' : z.nextAttempt ? `Fail – retake from ${z.nextAttempt.split('-').reverse().join('-')}` : 'Fail – retake'}</span>` : t('The result will be shared by your trainer.')}</td></tr>`).join('')}</tbody></table>` : '';
    const combinedHead = () => `<div class="text-center py-3">${r.pct == null ? `<i class="bi bi-check-circle display-3 text-success"></i><h4 class="mt-2">${t('Your answers have been submitted')}</h4>` : `<div class="display-3 ${r.result === 'Pass' ? 'text-success' : 'text-danger'}">${r.pct}%</div><div class="text-muted">${t('{s} / {m} marks', { s: r.score, m: r.maxScore })}</div><h4 class="mt-2">${r.result === 'Pass' ? t('Passed 🎉') : `${r.topics.filter(z => z.result === 'Pass').length} of ${r.topics.length} topics passed`}</h4>`}${auto ? `<p class="small text-warning">${t('Time ended – answers were submitted automatically.')}</p>` : ''}</div>${byTopic}`;
    const head = r.combined && r.showResult ? combinedHead() : !r.showResult ? `<div class="text-center py-4"><i class="bi bi-check-circle display-3 text-success"></i><h4 class="mt-2">${t('Your answers have been submitted')}</h4><p class="text-muted">${t('The result will be shared by your trainer.')}</p></div>`
      : `<div class="text-center py-3"><div class="display-3 ${r.result === 'Pass' ? 'text-success' : 'text-danger'}">${r.pct}%</div><div class="text-muted">${t('{s} / {m} marks', { s: r.score, m: r.maxScore })}</div>
         <h4 class="mt-2">${r.result === 'Pass' ? t('Passed 🎉') : t('Not passed')}</h4><p class="text-muted">${r.result === 'Pass' ? t('Training completed.') : r.status === 'Failed' ? t('Maximum attempts reached – your Plant Admin has been informed.') : t('You can attempt the reassessment.')}${r.nextAttempt && r.result !== 'Pass' && r.status !== 'Failed' ? ` (${r.nextAttempt.split('-').reverse().join('-')})` : ''}</p>${auto ? `<p class="small text-warning">${t('Time ended – answers were submitted automatically.')}</p>` : ''}</div>`;
    const rev = r.review ? `<h6 class="mt-3">${t('Your answers')}</h6>${r.review.map((x, i) => { const q = ses.questions.find(z => z.id === x.id), v = view(q), ok = x.picked === x.correct;
      return `<div class="border rounded p-2 mb-2 ${ok ? 'border-success' : 'border-danger'}"><div class="fw-semibold">${i + 1}. ${esc(v.text)} <i class="bi bi-${ok ? 'check-circle-fill text-success' : 'x-circle-fill text-danger'}"></i></div>
        <div class="small">${t('Your answer')}: <b>${x.picked == null ? t('— not answered —') : esc(v.opts[x.picked])}</b></div>${ok ? '' : `<div class="small text-success">${t('Correct answer')}: <b>${esc(v.opts[x.correct])}</b></div>`}</div>`; }).join('')}` : '';
    root.innerHTML = `<div class="mx-auto" style="max-width:640px">${head}${rev}
      <div class="d-flex gap-2 justify-content-center mt-3 flex-wrap">${r.certificate ? `<button class="btn btn-outline-primary" id="xcert"><i class="bi bi-award"></i> ${t('Download certificate')}</button>` : ''}${(r.certificates || []).map((c, i) => `<button class="btn btn-outline-primary" data-cert="${i}"><i class="bi bi-award"></i> ${esc(c.moduleName)}</button>`).join('')}<button class="btn btn-primary" id="xdone">${t('Finish')}</button></div>
      ${r.certificate?.provisional || r.certificates?.some(c => c.provisional) ? '<div class="small text-muted text-center mt-2">The certificate is provisional until your Plant Admin approves it.</div>' : ''}</div>`;
    root.querySelector('#xcert')?.addEventListener('click', () => makeCertificate(r.certificate));
    root.querySelectorAll('[data-cert]').forEach(b => b.onclick = () => makeCertificate(r.certificates[Number(b.dataset.cert)])); root.querySelector('#xdone').onclick = done;
  }
  code ? lookup(code) : codeStep();
}

// =========================================================== TOP MANAGEMENT
// The same dashboard the Super Admin sees (four tabs, plant pills, FY / month filters, Excel / PDF), drawn from one sanitised snapshot.
// Employee names/codes are replaced and row-level drill-down lists are off, so no personal data is shown.
export async function topMgmtView(root) {
  root.innerHTML = '<div class="text-center py-5"><div class="spinner-border text-primary"></div><div class="text-muted small mt-2">Loading the dashboard…</div></div>';
  try {
    const [snap, mod] = await Promise.all([callFn('topMgmtDashboard', {}), import('./modules/dashboard.js')]);
    await mod.renderPublic(root, snap);
    root.insertAdjacentHTML('beforeend', `<div class="small text-muted mt-2 no-print">Snapshot ${new Date(snap.generatedAt).toLocaleString('en-IN')} (refreshes every 5 minutes) · same figures as the Super Admin dashboard · no personal data.</div>`);
  } catch (e) { root.innerHTML = err(e.message); }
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
  let info = null, code = '', pin = '';
  const wrap = h => { root.innerHTML = `<div class="mx-auto" style="max-width:480px">${h}</div>`; };
  const codeStep = (msg = '') => {
    wrap(`<h5 class="mb-3 text-center">Training attendance &amp; feedback</h5>${msg ? err(msg) : ''}<input id="ac" class="form-control form-control-lg text-center text-uppercase" placeholder="Employee code, e.g. E001" autocomplete="off" autocapitalize="characters" value="${esc(code)}">${pinInput('ap', pin)}<button class="btn btn-primary btn-lg w-100 mt-3" id="ag">Continue</button>`);
    const go = () => { pin = root.querySelector('#ap').value.trim(); lookup(root.querySelector('#ac').value); }; root.querySelector('#ag').onclick = go; root.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') go(); }); root.querySelector('#ac').focus();
  };
  async function lookup(c) {
    c = String(c || '').trim(); if (!c) return codeStep('Please enter your employee code.');
    wrap('<div class="text-center py-5"><div class="spinner-border text-primary"></div></div>');
    try { info = await callFn('attLookup', { planId, code: c, pin }); code = info.employee.code; info.already ? doneStep(true) : rateStep(); } catch (e) { code = ''; codeStep(e.message); }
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
      try { await callFn('attSubmit', { planId, code, pin, rating: Number(r.value), comment: root.querySelector('#cm').value }); doneStep(false); } catch (e) { ev.target.disabled = false; alert(e.message); }
    };
  };
  const doneStep = already => wrap(`<div class="text-center py-4"><i class="bi bi-check-circle-fill text-success" style="font-size:64px"></i><h4 class="mt-2">${already ? 'Already recorded' : 'Thank you!'}</h4><p>${already ? 'Your attendance and feedback for this training were already recorded.' : 'Your attendance and feedback have been recorded.'}</p><button class="btn btn-primary" id="ad">Done</button></div>`) || root.querySelector('#ad').addEventListener('click', () => onFinish?.());
  codeStep();
}
