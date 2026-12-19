// App shell: auth guard, sidebar, header, hash router
import { auth, onAuthStateChanged, signOut } from './fb.js';
import { state, MENU, canView, isSuper, isEmployee, plantOpts, ROLES, plantName, myPlant } from './state.js';
import { getOne, loadRef } from './data.js';
import { $, esc, spinner, toast } from './ui.js';

let current = null;

function shell() {
  const p = state.profile;
  $('#sidebar-menu').innerHTML = MENU.filter(m => canView(m.id)).map(m =>
    `<a class="nav-link" href="#/${m.id}" data-id="${m.id}"><i class="bi bi-${m.icon}"></i><span>${esc(m.label)}</span></a>`).join('');
  $('#user-box').innerHTML = `<div class="fw-semibold">${esc(p.name)}</div><div class="small text-white-50">${esc(ROLES[p.role])}</div>`;
  $('#plant-box').innerHTML = isSuper()
    ? `<i class="bi bi-building me-1"></i><select id="plant-sel" class="form-select form-select-sm d-inline-block w-auto"><option value="ALL">All Plants (Consolidated)</option>${plantOpts().map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('')}</select>`
    : `<i class="bi bi-building me-1"></i><strong>${esc(plantName(myPlant()))}</strong>`;
  if (isSuper()) $('#plant-sel').onchange = e => { state.plantFilter = e.target.value; route(); };
  $('#logout').onclick = () => signOut(auth).then(() => (location.href = 'login.html'));
  $('#toggle').onclick = () => document.body.classList.toggle('sidebar-collapsed');
  if (innerWidth < 900) document.body.classList.add('sidebar-collapsed');          // mobile: start with the menu closed
  $('#sidebar-menu').onclick = () => { if (innerWidth < 900) document.body.classList.add('sidebar-collapsed'); };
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
