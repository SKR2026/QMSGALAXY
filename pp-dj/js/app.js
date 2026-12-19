// App shell: auth guard, sidebar, header, hash router
import { auth, onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from './fb.js';
import { state, MENU, canView, isSuper, isEmployee, plantOpts, ROLES, plantName, myPlant } from './state.js';
import { getOne, loadRef } from './data.js';
import { $, esc, spinner, toast, openModal, confirmBox } from './ui.js';
import { log } from './data.js';
import { cachedLogo, fetchLogo, applyLogo } from './brand.js';

// one colour per menu item (readable on the dark-navy sidebar)
const ICON_COLORS = {
  dashboard: '#4dabf7', mytraining: '#69db7c', employees: '#ffa94d', newjoiner: '#63e6be', existing: '#74c0fc', calendar: '#ff8787', planning: '#ffd43b',
  skillmatrix: '#da77f2', assessment: '#38d9a9', certification: '#fcc419', effectiveness: '#51cf66', library: '#a9e34b', defects: '#ff6b6b',
  manpower: '#66d9e8', reports: '#e599f7', notifications: '#ffa8a8', master: '#b197fc', users: '#8ce99a', audit: '#ced4da'
};

let current = null;

function shell() {
  const p = state.profile;
  $('#sidebar-menu').innerHTML = MENU.filter(m => canView(m.id)).map(m =>
    `<a class="nav-link" href="#/${m.id}" data-id="${m.id}" title="${esc(m.label)}"><i class="bi bi-${m.icon}" style="color:${ICON_COLORS[m.id] || '#8ec5ff'}"></i><span>${esc(m.label)}</span></a>`).join('');
  $('#user-box').innerHTML = `<div class="d-flex align-items-center gap-2 justify-content-center justify-content-lg-start" title="${esc(p.name)} – ${esc(ROLES[p.role])}"><span class="avatar flex-shrink-0">${esc((p.name || '?').trim().charAt(0).toUpperCase())}</span><div class="uname text-truncate"><div class="fw-semibold text-truncate">${esc(p.name)}</div><div class="small text-white-50">${esc(ROLES[p.role])}</div></div></div>`;
  applyLogo(cachedLogo()); fetchLogo().then(applyLogo);
  $('#plant-box').innerHTML = isSuper()
    ? `<i class="bi bi-building me-1"></i><select id="plant-sel" class="form-select form-select-sm d-inline-block w-auto"><option value="ALL">All Plants (Consolidated)</option>${plantOpts().map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('')}</select>`
    : `<i class="bi bi-building me-1"></i><strong>${esc(plantName(myPlant()))}</strong>`;
  if (isSuper()) $('#plant-sel').onchange = e => { state.plantFilter = e.target.value; route(); };
  $('#logout').onclick = async () => { if (await confirmBox('Sign out of DOJO 2.0?', { okLabel: 'Sign out' })) signOut(auth).then(() => (location.href = 'login.html')); };
  $('#chpw').onclick = changePassword;
  $('#toggle').onclick = () => { document.body.classList.toggle('sidebar-collapsed'); if (innerWidth >= 900) { try { localStorage.setItem('dojo_sb', document.body.classList.contains('sidebar-collapsed') ? '1' : '0'); } catch { } } };
  let saved = null; try { saved = localStorage.getItem('dojo_sb'); } catch { }
  if (innerWidth < 900 || saved === '1') document.body.classList.add('sidebar-collapsed');   // mobile: menu closed; desktop: remembered icon-rail state
  $('#sidebar-menu').onclick = () => { if (innerWidth < 900) document.body.classList.add('sidebar-collapsed'); };
}

/** Any signed-in user can change their own password (Firebase Auth; needs the current password again). */
function changePassword() {
  const { el, close } = openModal('Change password', `<form id="cpf" autocomplete="off">
    <div id="cpm" class="alert alert-danger d-none py-2"></div>
    <div class="mb-3"><label class="form-label small fw-semibold">Current password</label><input id="cp0" type="password" class="form-control" required autocomplete="current-password"></div>
    <div class="mb-3"><label class="form-label small fw-semibold">New password</label><input id="cp1" type="password" class="form-control" required minlength="8" autocomplete="new-password"><div class="form-text">At least 8 characters, with letters and numbers.</div></div>
    <div class="mb-3"><label class="form-label small fw-semibold">Confirm new password</label><input id="cp2" type="password" class="form-control" required autocomplete="new-password"></div>
    <div class="text-end"><button type="button" class="btn btn-light me-2" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" id="cps">Update password</button></div></form>`, { size: 'md' });
  const err = t => { const m = $('#cpm', el); m.textContent = t; m.classList.remove('d-none'); };
  $('#cpf', el).onsubmit = async e => {
    e.preventDefault(); const cur = $('#cp0', el).value, n1 = $('#cp1', el).value, n2 = $('#cp2', el).value;
    if (n1.length < 8 || !/[A-Za-z]/.test(n1) || !/\d/.test(n1)) return err('New password must be at least 8 characters and contain letters and numbers.');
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

async function route() {
  state.unsubs.splice(0).forEach(u => { try { u(); } catch { } });
  try { current?.destroy?.(); } catch { } current = null;
  let id = (location.hash.replace('#/', '') || '').split('?')[0];
  if (!id || !canView(id)) { id = isEmployee() ? 'mytraining' : 'dashboard'; if (location.hash !== '#/' + id) { history.replaceState(null, '', '#/' + id); } }
  document.querySelectorAll('#sidebar-menu .nav-link').forEach(a => a.classList.toggle('active', a.dataset.id === id));
  $('#page-title').textContent = MENU.find(m => m.id === id)?.label || '';
  const view = $('#view'); view.innerHTML = spinner();
  try { current = await import(`./modules/${id}.js`); await current.render(view); }
  catch (e) { console.error(e); view.innerHTML = `<div class="alert alert-danger"><b>Could not load this page.</b><br>${esc(e.message)}</div>`; }
}

onAuthStateChanged(auth, async user => {
  if (!user) { location.href = 'login.html'; return; }
  try {
    state.user = user; state.profile = await getOne('users', user.uid);
    if (!state.profile || state.profile.active !== true) { await signOut(auth); location.href = 'login.html?reason=inactive'; return; }
    await loadRef();
    if (!isSuper() && ref_plantInactive()) { await signOut(auth); location.href = 'login.html?reason=inactive'; return; }
    shell(); addEventListener('hashchange', route); route();
    $('#boot').remove();
  } catch (e) {
    console.error(e); $('#boot').innerHTML = `<div class="alert alert-danger m-4">Failed to start: ${esc(e.message)}<br><a href="login.html">Back to login</a></div>`;
  }
});
import { ref } from './state.js';
function ref_plantInactive() { return ref.byId.plants?.[myPlant()]?.active === false; }
