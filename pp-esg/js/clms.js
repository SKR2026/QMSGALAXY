// CLMS (Centralized Licensing Management System) connection.
// Change these only if the CLMS address or the Application ID differ.
const CLMS_URL = 'https://skr-clms.web.app';
const CLMS_APP_ID = 'esg-management';
const CACHE = `clms:config:${CLMS_APP_ID}`;

// Actions that only view or export. Everything else is refused while the license is not active.
const READ_ONLY_OK = new Set(['session.start', 'bootstrap', 'users.list', 'rows.list', 'rows.detail', 'dashboard', 'audit.list', 'notifications.list',
  'doc.download', 'import.template', 'import.history', 'report.export', 'table.export', 'backup.create', 'password.forgot', 'brand.get', 'mail.pending', 'schedules.list', 'factors.list', 'vems.status', 'brsr.get', 'brsr.export', 'inbox.list', 'inbox.read', 'rows.page', 'rows.work', 'insights.flow', 'insights.netzero']);
export function assertLicensed(action) {
  const blocked = ['read_only', 'restricted', 'full_lock'].includes(document.documentElement.dataset.clmsMode);
  if (blocked && !READ_ONLY_OK.has(action)) throw new Error('The license is not active. Changes cannot be saved.');
}

// Controls that only view, and must keep working in Read-only.
const VIEW = '.filters select,#reportForm select,[data-format],[data-open],[data-get],#tpl,#dataset,.menu,#logout,[data-tab],[data-f],[data-user],[data-menu],[data-chart],#bell,[data-note],#readAll,[data-page]';
let status = null;

function paint() {
  const el = document.getElementById('clmsStatus');
  if (!el || !status || el.dataset.painted === status.text) return;
  el.dataset.painted = status.text;
  el.textContent = status.text;
  el.title = status.tip;
  el.style.cssText = `background:${status.bg};color:${status.fg};display:inline-block`;
}
function refresh() {
  document.querySelectorAll(VIEW).forEach((el) => { if (!el.hasAttribute('data-clms-allow')) el.setAttribute('data-clms-allow', ''); });
  paint();
}
new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true });

function problem(reason) {
  const tip = `CLMS is not connected. ${reason} Application ID: ${CLMS_APP_ID}. Allowed origin needed: ${location.origin}`;
  console.warn(`[CLMS] ${tip}`);
  status = { text: '⚠ CLMS NOT CONNECTED', bg: '#fef3c7', fg: '#92400e', tip };
  paint();
}

document.addEventListener('clms:status', (e) => {
  const d = e.detail, b = d.badge || {};
  if (b.enabled === false) { status = null; return; }
  const color = b.color || '#6b7280';
  const till = d.status === 'active' && d.expiryDate
    ? `till ${new Date(`${d.expiryDate}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`
    : b.shortText || b.text;
  status = { text: `LICENSE · ${till}`, bg: color, fg: ['#facc15', '#f97316'].includes(color) ? '#111827' : '#fff', tip: `CLMS: ${b.text}` };
  paint();
});

async function start() {
  let config;
  try {
    const res = await fetch(`${CLMS_URL}/api/v1/config?app=${encodeURIComponent(CLMS_APP_ID)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    config = await res.json();
    try { localStorage.setItem(CACHE, JSON.stringify(config)); } catch { /* storage unavailable */ }
  } catch (e) {
    try { config = JSON.parse(localStorage.getItem(CACHE)); } catch { /* none saved */ }
    if (!config) return problem(`Settings did not load (${e.message}).`);
  }
  // The app draws the status itself, so the SDK's floating badge is turned off.
  window.clms = window.CLMS.init({ ...config, apiBase: `${CLMS_URL}/api`, badge: { slot: '#clms-badge-off' } });
  if (!(await window.clms.ready)) problem('The license check failed or could not be verified.');
}

// Loaded without blocking: if CLMS is unreachable the app still works.
const tag = document.createElement('script');
tag.src = `${CLMS_URL}/sdk/clms-sdk.js`;
tag.onload = () => start().catch((e) => problem(e.message));
tag.onerror = () => problem('The CLMS script could not be loaded.');
document.body.appendChild(tag);
