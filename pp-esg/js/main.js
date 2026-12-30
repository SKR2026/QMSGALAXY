import * as backend from './backend.js';
import { html, state, $, has, run, formData, closeDrawer, toast } from './ui.js';
import { dashboardView } from './views/dashboard.js';
import { recordsView } from './views/records.js';
import { plantsView, usersView, kpisView, assignView } from './views/masters.js';
import { bulkView, reportsView, auditView, settingsView } from './views/tools.js';

const NAV = [
  ['dashboard', 'Dashboard', null, dashboardView],
  ['assignments', 'My KPI Assignments', ['maker']],
  ['entry', 'Data Entry', ['maker']],
  ['submissions', 'My Submissions', ['maker']],
  ['checking', 'Checker Approvals', ['checker']],
  ['final', 'Super Admin Approvals', ['superadmin']],
  ['all', 'All Submissions', ['superadmin', 'management', 'plantadmin']],
  ['kpis', 'ESG KPI Master', ['superadmin'], kpisView],
  ['users', 'User Management', ['superadmin', 'plantadmin'], usersView],
  ['plants', 'Plant Management', ['superadmin'], plantsView],
  ['assign', 'KPI Assignment', ['superadmin'], assignView],
  ['bulk', 'Bulk Upload', ['superadmin', 'maker'], bulkView],
  ['reports', 'Reports', null, reportsView],
  ['audit', 'Audit Trail', ['superadmin'], auditView],
  ['settings', 'Settings', ['superadmin'], settingsView],
];
const allowed = () => NAV.filter(([, , roles]) => !roles || has(...roles));
const app = $('#app');

function loginView() {
  app.innerHTML = String(html`<div class="login"><form>
    <h1>ESG Management System</h1><div class="note">Environment · Social · Governance</div>
    <label>Email<input name="email" type="email" required autocomplete="username"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn">Sign in</button><button type="button" class="link" id="forgot">Forgot password?</button></form></div>`);
  const form = $('form', app);
  form.onsubmit = (e) => { e.preventDefault(); const v = formData(form); run(e.submitter, () => backend.signIn(v.email, v.password)); };
  $('#forgot', app).onclick = (e) => {
    const email = form.elements.email.value;
    if (!email) return toast('Type your email first.', true);
    run(e.target, () => backend.api('password.forgot', { email }), 'If that account exists, a reset link has been emailed.');
  };
}

async function refreshBootstrap() {
  const b = await backend.api('bootstrap');
  Object.assign(state, b);
  if (b.user.isDemo) state.demo = true;
  else if (!b.demoExists) state.demo = false;
  document.documentElement.style.setProperty('--brand', b.company.primaryColor);
  document.title = `${b.company.name} — ESG`;
}

let renderSeq = 0;
async function render(refresh) {
  if (!state.user) return;
  if (refresh === true) { await refreshBootstrap(); shell(); }
  // The screen is kept in history state, so the address never changes.
  const key = history.state?.view || 'dashboard';
  const item = allowed().find(([k]) => k === key) || NAV[0];
  const [id, title, , view] = item;
  $('#title').textContent = title;
  document.querySelectorAll('aside a').forEach((a) => a.classList.toggle('on', a.dataset.view === id));
  $('aside').classList.remove('open');
  const seq = ++renderSeq;
  const holder = document.createElement('div');
  if (!$('#view').children.length) $('#view').innerHTML = '<div class="loading">Loading…</div>';
  const ok = await run(null, async () => { await (view ? view(holder, render) : recordsView(holder, id, render)); });
  if (seq === renderSeq) $('#view').replaceChildren(...(ok ? [holder] : []));
}

function shell() {
  app.innerHTML = String(html`<div class="shell"><aside>
      <div class="co">${state.company.logo ? html`<img src="${state.company.logo}" alt="Company logo">` : ''}${state.company.name}</div>
      ${allowed().map(([k, label]) => html`<a href="./" data-view="${k}">${label}</a>`)}
      <div class="who">${state.user.name}<br><button class="link" id="logout">Logout</button></div></aside>
    <main><div class="top"><div><button class="btn alt sm menu" aria-label="Menu">☰ Menu</button> <h1 id="title"></h1></div>
      <span id="clmsStatus" class="pill" style="display:none;margin-left:auto"></span>
      ${state.demoExists && !state.user.isDemo ? html`<label class="note">Data <select id="dataset" style="width:auto"><option value="">Live</option><option value="1" ${state.demo ? 'selected' : ''}>Demo</option></select></label>` : ''}</div>
      ${state.demo ? html`<div class="demo-banner">DEMO DATA — for demonstration only. Not real company figures.</div>` : ''}
      <div id="view"></div></main></div>`);
  $('#logout').onclick = () => backend.signOut();
  $('.menu').onclick = () => $('aside').classList.toggle('open');
  const set = $('#dataset');
  if (set) set.onchange = () => { state.demo = !!set.value; state.filters = {}; shell(); render(); };
}

// Drop any old "#/..." part left in a bookmark.
if (location.hash) history.replaceState(history.state, '', location.pathname);
document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-view]');
  if (!link) return;
  e.preventDefault();
  if (history.state?.view !== link.dataset.view) history.pushState({ view: link.dataset.view }, '', location.pathname);
  closeDrawer(); render();
});
window.addEventListener('popstate', () => { closeDrawer(); render(); });

// Sign out after 30 idle minutes.
let idle;
const touch = () => { clearTimeout(idle); idle = setTimeout(() => { if (state.user) backend.signOut(); }, 30 * 60e3); };
['click', 'keydown'].forEach((e) => window.addEventListener(e, touch));

backend.init(async (user) => {
  closeDrawer();
  if (!user) { history.replaceState(null, '', location.pathname); state.user = null; state.filters = {}; state.demo = false; return loginView(); }
  const ok = await run(null, async () => {
    await backend.api('session.start');
    await refreshBootstrap();
  });
  if (!ok) return backend.signOut();
  shell(); touch(); render();
}).catch(() => { app.innerHTML = '<div class="loading">Could not start. Open the app from Firebase Hosting (or the emulator), then reload.</div>'; });
