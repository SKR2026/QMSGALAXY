// Sign-in view (lives inside index.html so the address bar never changes)
import { auth, signInWithEmailAndPassword, sendPasswordResetEmail } from './fb.js';
import { APP_VERSION } from './version.js';
import { pendingExam, clearPendingExam, clearPendingVerify, clearPendingAtt } from './examqr.js';
import { examFlow, topMgmtView, verifyView, attFlow } from './public.js';
import { cachedLogo, fetchLogo, applyLogo } from './brand.js';
const $ = s => document.querySelector(s);
const msg = (text, kind = 'danger') => { const m = $('#msg'); m.className = `alert alert-${kind}`; m.textContent = text; };
let wired = false;

/** Screens that need no sign-in: the exam (opened from a QR code / link) and the Top Management summary */
export function openPublic(kind, { examId } = {}) {
  $('#boot')?.classList.add('d-none'); $('#app').classList.add('d-none'); $('#login-view').classList.add('d-none'); $('#public-view').classList.remove('d-none');
  applyLogo(cachedLogo()); fetchLogo().then(applyLogo);
  const body = $('#pub-body'), back = $('#pub-back'); back.classList.toggle('d-none', kind !== 'topmgmt'); body.classList.toggle('wide', kind === 'topmgmt');
  back.onclick = () => { $('#public-view').classList.add('d-none'); import('./modules/dashboard.js').then(m => m.leavePublic()).catch(() => { }); body.innerHTML = ''; showLogin(); };
  if (kind === 'exam') { $('#pub-title').textContent = 'Online exam'; examFlow(body, { examId, onFinish: () => { clearPendingExam(); location.reload(); } }); }
  else if (kind === 'att') { $('#pub-title').textContent = 'Training attendance & feedback'; attFlow(body, { planId: examId, onFinish: () => { clearPendingAtt(); location.reload(); } }); }
  else if (kind === 'verify') { $('#pub-title').textContent = 'Certificate verification'; verifyView(body, examId, () => { clearPendingVerify(); location.reload(); }); }
  else { $('#pub-title').textContent = 'Top Management dashboard'; topMgmtView(body); }
}

export function showLogin(reason) {
  $('#boot')?.classList.add('d-none'); $('#app').classList.add('d-none'); $('#login-view').classList.remove('d-none');
  applyLogo(cachedLogo()); fetchLogo().then(applyLogo);
  if (reason === 'inactive') msg('Your account is inactive or not registered. Contact your administrator.', 'warning');
  if (wired) return; wired = true;
  $('#ver').textContent = APP_VERSION;
  document.querySelector('.login-tabs').onclick = e => { const a = e.target.closest('[data-lt]'); if (!a) return; e.preventDefault(); if (a.dataset.lt === 'topmgmt') openPublic('topmgmt'); };
  $('#f').onsubmit = async e => {
    e.preventDefault(); const b = $('#go'); b.disabled = true; $('#msg').className = 'alert d-none';
    try { await signInWithEmailAndPassword(auth, $('#email').value.trim(), $('#pw').value); $('#pw').value = ''; }   // app.js continues from onAuthStateChanged
    catch (err) { msg(err.code ? 'Invalid email or password.' : err.message); }
    b.disabled = false;
  };
  $('#forgot').onclick = async () => {
    if (!$('#email').value) return msg('Enter your email first.', 'warning');
    try { await sendPasswordResetEmail(auth, $('#email').value.trim()); msg('Password reset email sent (if the account exists).', 'success'); } catch { msg('Could not send reset email.'); }
  };
}
