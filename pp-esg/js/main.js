import * as backend from './backend.js';
import { html, state, $, has, run, formData, closeDrawer, toast } from './ui.js';
import { dashboardView } from './views/dashboard.js';
import { recordsView } from './views/records.js';
import { plantsView, usersView, kpisView, assignView } from './views/masters.js';
import { factorsView } from './views/factors.js';
import { brsrView } from './views/brsr.js';
import { flowView, netZeroView } from './views/insights.js';
import { clearCache } from './cache.js';
import { canExport, exportScreen } from './export.js';
import { refreshBell, bindBell, resetBell } from './views/bell.js';
import { bulkView, reportsView, auditView, settingsView, emailsView } from './views/tools.js';

const NAV = [
  ['dashboard', 'Dashboard', null, dashboardView],
  ['flow', 'Sankey Flow', ['superadmin', 'management', 'plantadmin'], flowView],
  ['netzero', 'Net-Zero Tracker', ['superadmin', 'management', 'plantadmin'], netZeroView],
  ['assignments', 'My KPI Assignments', ['maker']],
  ['entry', 'Data Entry', ['maker', 'superadmin']],
  ['submissions', 'My Submissions', ['maker']],
  ['checking', 'Checker Approvals', ['checker', 'superadmin']],
  ['final', 'Super Admin Approvals', ['superadmin']],
  ['all', 'All Submissions', ['superadmin', 'management', 'plantadmin']],
  ['kpis', 'ESG KPI Master', ['superadmin'], kpisView],
  ['users', 'User Management', ['superadmin', 'plantadmin'], usersView],
  ['plants', 'Plant Management', ['superadmin'], plantsView],
  ['assign', 'KPI Assignment', ['superadmin'], assignView],
  ['factors', 'Conversion Factors', ['superadmin'], factorsView],
  ['bulk', 'Bulk Upload', ['superadmin', 'maker'], bulkView],
  ['reports', 'Reports', null, reportsView],
  ['brsr', 'BRSR Report', ['superadmin', 'management', 'plantadmin'], brsrView],
  ['emails', 'Email Notifications', ['superadmin'], emailsView],
  ['audit', 'Audit Trail', ['superadmin'], auditView],
  ['settings', 'Settings', ['superadmin'], settingsView],
];
const allowed = () => NAV.filter(([, , roles]) => !roles || has(...roles));
const app = $('#app');

// Sidebar icons (24x24 line drawings).
const ICONS = {
  dashboard: 'M3 3h8v10H3zM13 3h8v6h-8zM13 11h8v10h-8zM3 15h8v6H3z',
  flow: 'M3 6h13M3 12h15M3 18h13M13 3l4 3-4 3M15 9l4 3-4 3M13 15l4 3-4 3',
  netzero: 'M12 4a8 8 0 100 16 8 8 0 000-16z',
  assignments: 'M9 4h6v3H9zM9 5H5v16h14V5h-4M8 12h8M8 16h5',
  entry: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
  submissions: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  checking: 'M9 11l3 3 8-8M20 12v8H4V4h11',
  final: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-4.5',
  all: 'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
  kpis: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 11.5v1',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 010 7M18 15c2.5.7 4 2.800 4 6',
  plants: 'M3 21V10l6 4v-4l6 4V5h6v16zM7 17h2M13 17h2',
  assign: 'M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1',
  brsr: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7',
  factors: 'M4 8h14l-4-4M20 16H6l4 4',
  bulk: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
  reports: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  emails: 'M3 6h18v12H3zM3 7l9 7 9-7',
  audit: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l4 2',
  settings: 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4M16 4v4M8 10v4M14 16v4',
};
const icon = (d) => html`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
// [colour, name]; the bright ones use pure white lettering.
const THEMES = { blue: ['#0b2545', 'Blue'], green: ['#14532d', 'Green'], sky: ['#5271e2', 'Bright blue'], mint: ['#00a65a', 'Bright green'] };
const BRIGHT = ['sky', 'mint'];

// Look-and-feel choices are remembered in this browser only.
const pref = {
  get: (k) => { try { return localStorage.getItem(`esg.${k}`) || ''; } catch { return ''; } },
  set: (k, v) => { try { localStorage.setItem(`esg.${k}`, v); } catch { /* storage blocked: lasts until reload */ } },
};
const look = { mini: pref.get('mini') === '1', theme: pref.get('theme') };

function applyLook() {
  const side = THEMES[look.theme]?.[0];
  if (side) document.documentElement.style.setProperty('--side', side);
  $('aside').classList.toggle('bright', BRIGHT.includes(look.theme));
  $('.shell').classList.toggle('mini', look.mini);
  $('aside').classList.toggle('mini', look.mini);
  const toggle = $('#collapse');
  toggle.title = look.mini ? 'Expand sidebar' : 'Collapse sidebar';
  toggle.setAttribute('aria-expanded', String(!look.mini));
  document.querySelectorAll('[data-theme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === (look.theme || 'blue'))));
}

// The logo and name are remembered in this browser, so the sign-in page can show them at once.
const BRAND = 'esgBrand';
const keepBrand = ({ name, logo, primaryColor }) => { try { localStorage.setItem(BRAND, JSON.stringify({ name, logo, primaryColor })); } catch { /* not remembered */ } };
const keptBrand = () => { try { return JSON.parse(localStorage.getItem(BRAND)) || {}; } catch { return {}; } };
function showBrand(box, { name, logo, primaryColor }) {
  if (primaryColor) document.documentElement.style.setProperty('--brand', primaryColor);
  box.innerHTML = logo ? String(html`<img src="${logo}" alt="${name || 'Company'} logo">`) : '';
}

function loginView() {
  app.innerHTML = String(html`<div class="login"><form>
    <div class="brand"></div>
    <h1>ESG Management System</h1><div class="note">Environment · Social · Governance</div>
    <label>Email<input name="email" type="email" required autocomplete="username"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn">Sign in</button><button type="button" class="link" id="forgot">Forgot password?</button></form></div>`);
  const form = $('form', app);
  const box = $('.brand', form);
  showBrand(box, keptBrand());
  backend.api('brand.get').then((b) => { keepBrand(b); if (box.isConnected) showBrand(box, b); }).catch(() => { /* the remembered logo stays */ });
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
  keepBrand(b.company);
  if (b.user.isDemo) state.demo = true;
  else if (!b.demoExists) state.demo = false;
  document.documentElement.style.setProperty('--brand', b.company.primaryColor);
  document.title = `${b.company.name} — ESG`;
}

// These screens have their own export buttons, or nothing to list.
const NO_EXPORT = ['reports', 'brsr', 'settings'];
let shown = null; // the screen now open, for Excel / PDF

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
  refreshBell();
  const holder = document.createElement('div');
  if (!$('#view').children.length) $('#view').innerHTML = '<div class="loading">Loading…</div>';
  // Show at once that the click was taken.
  $('#view').classList.add('busy');
  const ok = await run(null, async () => { await (view ? view(holder, render) : recordsView(holder, id, render)); });
  if (seq === renderSeq) $('#view').classList.remove('busy');
  if (seq === renderSeq) {
    $('#view').replaceChildren(...(ok ? [holder] : []));
    shown = ok ? { holder, title } : null;
    $('#exporters').hidden = !ok || NO_EXPORT.includes(id) || !canExport(holder);
  }
}

function shell() {
  app.innerHTML = String(html`<div class="shell"><aside>
      <div class="co">${state.company.logo ? html`<img src="${state.company.logo}" alt="Company logo">` : ''}<span class="label">${state.company.name}</span>
        <button type="button" id="collapse" aria-label="Collapse or expand sidebar">${icon('M4 6h16M4 12h16M4 18h16')}</button></div>
      ${allowed().map(([k, label]) => html`<a href="./" data-view="${k}" title="${label}">${icon(ICONS[k])}<span class="label">${label}</span></a>`)}
      <div class="who"><div class="themes" role="group" aria-label="Sidebar colour">
        ${Object.entries(THEMES).map(([key, [colour, name]]) => html`<button type="button" data-theme="${key}" style="background:${colour}" title="${name} sidebar" aria-label="${name} sidebar"></button>`)}</div>
        <span class="label">${state.user.name}</span></div></aside>
    <div class="shade"></div>
    <main><div class="top"><div><button class="btn alt sm menu" aria-label="Menu">☰ Menu</button> <h1 id="title"></h1></div>
      <div class="tools"><div id="exporters" hidden><button type="button" class="btn alt sm" data-export="xlsx">Excel</button> <button type="button" class="btn alt sm" data-export="pdf">PDF</button></div>
        ${state.demoExists && !state.user.isDemo ? html`<label class="note">Data <select id="dataset" style="width:auto"><option value="">Live</option><option value="1" ${state.demo ? 'selected' : ''}>Demo</option></select></label>` : ''}
        <span id="clmsStatus" class="pill" style="display:none"></span>
        <div class="bell"><button type="button" id="bell" title="Notifications" aria-label="Notifications" aria-expanded="false">${icon('M6 9a6 6 0 1112 0c0 6 2 7 2 8H4c0-1 2-2 2-8M10 20a2 2 0 004 0')}</button><span id="bellCount" hidden></span><div id="bellPanel" hidden></div></div>
        <button type="button" id="logout" title="Sign out" aria-label="Sign out">${icon('M12 3v9M7 6.5a8 8 0 1010 0')}</button></div></div>
      ${state.demo ? html`<div class="demo-banner">DEMO DATA — for demonstration only. Not real company figures.</div>` : ''}
      <div id="view"></div></main></div>`);
  $('#logout').onclick = () => backend.signOut();
  document.querySelectorAll('[data-export]').forEach((b) => { b.onclick = () => { if (shown) exportScreen(b, shown.holder, shown.title, b.dataset.export); }; });
  bindBell((view) => { history.pushState({ view }, '', location.pathname); render(); }, render);
  // On a phone the sidebar slides over the page, so this button and a tap outside close it.
  const closeMenu = () => $('aside').classList.remove('open');
  $('#collapse').onclick = () => {
    if (matchMedia('(max-width:860px)').matches) return closeMenu();
    look.mini = !look.mini; pref.set('mini', look.mini ? '1' : ''); applyLook();
  };
  $('.shade').onclick = closeMenu;
  document.querySelectorAll('[data-theme]').forEach((b) => { b.onclick = () => { look.theme = b.dataset.theme; pref.set('theme', look.theme); applyLook(); }; });
  applyLook();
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
  clearCache();
  if (!user) { resetBell(); history.replaceState(null, '', location.pathname); state.user = null; state.filters = {}; state.demo = false; return loginView(); }
  const ok = await run(null, async () => {
    await backend.api('session.start');
    await refreshBootstrap();
  });
  if (!ok) return backend.signOut();
  shell(); touch(); render();
}).catch(() => { app.innerHTML = '<div class="loading">Could not start. Open the app from Firebase Hosting (or the emulator), then reload.</div>'; });
