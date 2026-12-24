// App shell: auth guard, sidebar, header and in-memory page router (the address bar never changes)
import { auth, onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from './fb.js';
import { renderFilterBar } from './filterbar.js';
import { captureExamLink, pendingExam, pendingVerify, pendingAtt } from './examqr.js';
captureExamLink();
import { state, MENU, canView, isSuper, isEmployee, plantOpts, ROLES, plantName, myPlant } from './state.js';
import { getOne, loadRef } from './data.js';
import { $, esc, spinner, toast, openModal, confirmBox } from './ui.js';
import { log } from './data.js';
import { cachedLogo, fetchLogo, applyLogo } from './brand.js';
import { showLogin, openPublic } from './login.js';
import { APP_VERSION } from './version.js';
import { watchSelects } from './sortselects.js';
import { initBell } from './bell.js';
watchSelects();

// one colour per menu item (readable on the dark-navy sidebar)
const ICON_COLORS = {
  dashboard: '#4dabf7', mytraining: '#69db7c', employees: '#ffa94d', newjoiner: '#63e6be', existing: '#74c0fc', calendar: '#ff8787', planning: '#ffd43b',
  skillmatrix: '#da77f2', dignity: '#f783ac', assessment: '#38d9a9', certification: '#fcc419', effectiveness: '#51cf66', tni: '#ff922b', trainingrequest: '#22b8cf', library: '#a9e34b', defects: '#ff6b6b',
  manpower: '#66d9e8', reports: '#e599f7', notifications: '#ffa8a8', master: '#b197fc', users: '#8ce99a', audit: '#ced4da'
};

let current = null;

function shell() {
  const p = state.profile;
  $('#sidebar-menu').innerHTML = MENU.filter(m => canView(m.id)).map(m =>
    `<a class="nav-link" href="#" data-id="${m.id}" title="${esc(m.label)}"><i class="bi bi-${m.icon}" style="color:${ICON_COLORS[m.id] || '#8ec5ff'}"></i><span>${esc(m.label)}</span></a>`).join('');
  $('#user-box').innerHTML = `<div class="d-flex align-items-center gap-2 justify-content-center justify-content-lg-start" title="${esc(p.name)} – ${esc(ROLES[p.role])}"><span class="avatar flex-shrink-0">${esc((p.name || '?').trim().charAt(0).toUpperCase())}</span><div class="uname text-truncate"><div class="fw-semibold text-truncate">${esc(p.name)}</div><div class="small text-white-50">${esc(ROLES[p.role])}</div></div></div>`;
  $('#user-box').insertAdjacentHTML('beforeend', `<div class="uname small text-white-50 mt-2" style="font-size:.65rem">${esc(APP_VERSION)}</div>`);
  applyLogo(cachedLogo()); fetchLogo().then(applyLogo);
  $('#logout').onclick = async () => { if (await confirmBox('Sign out of DOJO 2.0?', { okLabel: 'Sign out' })) signOut(auth).then(() => location.reload()); };   // reload = clean state; the address stays as it is
  $('#chpw').onclick = changePassword;
  $('#toggle').onclick = () => { document.body.classList.toggle('sidebar-collapsed'); if (innerWidth >= 900) { try { localStorage.setItem('dojo_sb', document.body.classList.contains('sidebar-collapsed') ? '1' : '0'); } catch { } } };
  let sbSaved = null; try { sbSaved = localStorage.getItem('dojo_sb'); } catch { }
  if (innerWidth < 900 || sbSaved === '1') document.body.classList.add('sidebar-collapsed');   // mobile: menu closed; desktop: remembered icon-rail state
  $('#sidebar-menu').onclick = e => { const a = e.target.closest('[data-id]'); if (!a) return; e.preventDefault(); go(a.dataset.id); if (innerWidth < 900) document.body.classList.add('sidebar-collapsed'); };
}

/** Any signed-in user can change their own password (Firebase Auth; needs the current password again). */
function changePassword() {
  const { el, close } = openModal('Change password', `<form id="cpf" autocomplete="off">
    <div id="cpm" class="alert alert-danger d-none py-2"></div>
    <div class="mb-3"><label class="form-label small fw-semibold">Current password</label><input id="cp0" type="password" class="form-control" required autocomplete="current-password"></div>
    <div class="mb-3"><label class="form-label small fw-semibold">New password</label><input id="cp1" type="password" class="form-control" required minlength="6" autocomplete="new-password"><div class="form-text">At least 6 characters.</div></div>
    <div class="mb-3"><label class="form-label small fw-semibold">Confirm new password</label><input id="cp2" type="password" class="form-control" required autocomplete="new-password"></div>
    <div class="text-end"><button type="button" class="btn btn-light me-2" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" id="cps">Update password</button></div></form>`, { size: 'md' });
  const err = t => { const m = $('#cpm', el); m.textContent = t; m.classList.remove('d-none'); };
  $('#cpf', el).onsubmit = async e => {
    e.preventDefault(); const cur = $('#cp0', el).value, n1 = $('#cp1', el).value, n2 = $('#cp2', el).value;
    if (n1.length < 6) return err('New password must be at least 6 characters.');
    if (n1 !== n2) return err('The two new passwords do not match.');
    if (n1 === cur) return err('The new password must be different from the current one.');
    const b = $('#cps', el); b.disabled = true;
    try {
      const u = auth.currentUser; await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, cur)); await updatePassword(u, n1);
      log('Change password', 'users', u.uid, 'User changed own password'); close(); toast('Password updated');
    } catch (ex) {
      b.disabled = false;
      err(/wrong-password|invalid-credential/.test(ex.code) ? 'Current password is incorrect.' : ex.code === 'auth/weak-password' ? 'That password is too weak.' : ex.code === 'auth/too-many-requests' ? 'Too many attempts – try again later.' : ex.code === 'auth/requires-recent-login' ? 'Please sign out and sign in again, then retry.' : (ex.message || 'Could not update the password.'));
    }
  };
}

// The address bar never changes: the current page is kept in memory (and in sessionStorage so a refresh stays on the same page).
let page = null;
const saved = () => { try { return sessionStorage.getItem('dojo_page') || ''; } catch { return ''; } };
function go(id) { page = id; try { sessionStorage.setItem('dojo_page', id); } catch { } route(); }
addEventListener('dojo:plant', e => { state.plantFilter = e.detail; route(); });
addEventListener('dojo:navigate', e => go(e.detail));
document.addEventListener('click', e => { if (e.target.closest?.('a[href="#"]')) e.preventDefault(); });   // empty links must never touch the address

async function route() {
  state.unsubs.splice(0).forEach(u => { try { u(); } catch { } });
  try { current?.destroy?.(); } catch { } current = null;
  let id = page || saved();
  if (!id || !canView(id)) id = isEmployee() ? 'mytraining' : 'dashboard';
  page = id;
  document.querySelectorAll('#sidebar-menu .nav-link').forEach(a => a.classList.toggle('active', a.dataset.id === id));
  $('#page-title').textContent = MENU.find(m => m.id === id)?.label || '';
  renderFilterBar($('#filter-bar'), id, () => route());
  // fresh container per page: drops click handlers a previous page attached to #view (they made 'Add' open two modals)
  const old = $('#view'), view = old.cloneNode(false); old.replaceWith(view); view.innerHTML = spinner();
  try { current = await import(`./modules/${id}.js`); await current.render(view); }
  catch (e) { console.error(e); view.innerHTML = `<div class="alert alert-danger"><b>Could not load this page.</b><br>${esc(e.message)}</div>`; }
}

if (pendingVerify()) openPublic('verify', { examId: pendingVerify() });
else if (pendingAtt()) openPublic('att', { examId: pendingAtt() });
else if (pendingExam()) openPublic('exam', { examId: pendingExam() });          // QR scan: straight to the exam, no sign-in
onAuthStateChanged(auth, async user => {
  if (pendingExam() || pendingVerify() || pendingAtt()) return;                          // a scanned exam link runs without sign-in (see openPublic)
  if (!user) { showLogin(); return; }
  try {
    state.user = user; state.profile = await getOne('users', user.uid);
    if (!state.profile || state.profile.active !== true) { await signOut(auth); showLogin('inactive'); return; }
    await loadRef();
    if (!isSuper() && ref_plantInactive()) { await signOut(auth); showLogin('inactive'); return; }
    shell();
    initBell(go);
    route();
    $('#login-view').classList.add('d-none'); $('#app').classList.remove('d-none'); $('#boot').remove();
  } catch (e) {
    console.error(e); $('#boot').classList.remove('d-none'); $('#boot').innerHTML = `<div class="alert alert-danger m-4">Failed to start: ${esc(e.message)}<br><a href="./">Reload</a></div>`;
  }
});
import { ref } from './state.js';
function ref_plantInactive() { return ref.byId.plants?.[myPlant()]?.active === false; }
