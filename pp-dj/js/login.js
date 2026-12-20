// Sign-in view (lives inside index.html so the address bar never changes)
import { auth, signInWithEmailAndPassword, sendPasswordResetEmail } from './fb.js';
import { APP_VERSION } from './version.js';
import { pendingExam } from './examqr.js';
import { cachedLogo, fetchLogo, applyLogo } from './brand.js';
const $ = s => document.querySelector(s);
const msg = (text, kind = 'danger') => { const m = $('#msg'); m.className = `alert alert-${kind}`; m.textContent = text; };
let wired = false;

export function showLogin(reason) {
  $('#boot')?.classList.add('d-none'); $('#app').classList.add('d-none'); $('#login-view').classList.remove('d-none');
  applyLogo(cachedLogo()); fetchLogo().then(applyLogo);
  if (pendingExam() && reason !== 'inactive') msg('Please sign in to start your exam.', 'info');
  if (reason === 'inactive') msg('Your account is inactive or not registered. Contact your administrator.', 'warning');
  if (wired) return; wired = true;
  $('#ver').textContent = APP_VERSION;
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
