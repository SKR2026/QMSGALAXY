import { createClient } from './backend-client.js';
import { bars, check, field, h, panel, pill, table, values } from './ui.js';
import * as exporter from './export.js';
import { poweredBy } from '../../shared-components/brand.js';

const root = document.getElementById('root');
let api;
let me;
let notice = null;

const TYPES = [['trial', 'Trial'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['half_yearly', 'Half-Yearly'], ['annual', 'Annual'], ['custom', 'Custom duration'], ['perpetual', 'Perpetual']];
const POLICIES = [['warning', 'Warning only'], ['restricted', 'Restricted mode'], ['read_only', 'Read-only'], ['full_lock', 'Full lock']];
const STAGES = [['registered', '1. Registered'], ['testing', '2. Testing'], ['parallel', '3. Parallel validation'], ['live', '4. Live (policy enforced)']];
const STATUSES = ['active', 'expiring_soon', 'expired', 'suspended', 'revoked', 'not_activated', 'perpetual'];
const isSuper = () => me.role === 'super_admin';
const label = (list, v) => list.find((x) => x[0] === v)?.[1] || v || '—';
const when = (s) => (s ? new Date(s).toLocaleString('en-GB') : '—');
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

async function run(fn, success) {
  try {
    const result = await fn();
    if (success) notice = { text: success };
    return result ?? true;
  } catch (e) {
    notice = { text: e.message, error: true };
    showNotice();
    return false;
  }
}
function showNotice() {
  document.querySelector('.msg')?.remove();
  if (notice) document.querySelector('main')?.prepend(h('div', { class: `msg${notice.error ? ' err' : ''}`, role: 'alert' }, notice.text));
  notice = null;
}
// Submit handler: disable while saving so a double click cannot create two records.
const submit = (fn) => async (e) => {
  e.preventDefault();
  const buttons = [...e.target.querySelectorAll('button')];
  buttons.forEach((b) => { b.disabled = true; });
  await fn(values(e.target), e.target);
  buttons.forEach((b) => { b.disabled = false; });
};

// The sign-in page cannot read settings, so this browser keeps a copy of the logo.
const LOGO_KEY = 'clms:brandLogo';
function rememberLogo(logo) {
  try { if (logo) localStorage.setItem(LOGO_KEY, logo); else localStorage.removeItem(LOGO_KEY); } catch { /* storage unavailable */ }
}
function savedLogo() {
  try { return localStorage.getItem(LOGO_KEY) || ''; } catch { return ''; }
}
// A signed-out browser has no saved copy yet, so ask the server for the logo.
async function publicLogo() {
  try {
    const res = await fetch(`${api.serviceUrl}/api/v1/brand`);
    return res.ok ? (await res.json()).brandLogo : null;
  } catch { return null; }
}

// ---- filters & dashboard ---------------------------------------------------
const filters = { company: '', application: '', status: '', type: '', from: '', to: '' };
function applyFilters(apps) {
  return apps.filter((a) => (!filters.company || a.companyId === filters.company)
    && (!filters.application || a.id === filters.application)
    && (!filters.status || a.state.status === filters.status)
    && (!filters.type || a.state.licenseType === filters.type)
    && (!filters.from || (a.state.expiryDate && a.state.expiryDate >= filters.from))
    && (!filters.to || (a.state.expiryDate && a.state.expiryDate <= filters.to)));
}
function filterBar(data) {
  const select = (key, all, options) => h('select', { 'aria-label': all, onchange: (e) => { filters[key] = e.target.value; render(); } },
    [['', all], ...options].map(([v, t]) => h('option', { value: v, selected: filters[key] === v }, t)));
  const date = (key, text) => h('input', { type: 'date', 'aria-label': text, title: text, value: filters[key], onchange: (e) => { filters[key] = e.target.value; render(); } });
  return h('div', { class: 'row' },
    select('company', 'All companies', data.companies.map((c) => [c.id, c.name])),
    select('application', 'All applications', data.applications.map((a) => [a.id, a.name])),
    select('status', 'All statuses', STATUSES.map((s) => [s, s.replace('_', ' ')])),
    select('type', 'All license types', TYPES),
    date('from', 'Expiry from'), date('to', 'Expiry to'),
    h('button', { class: 'alt', onclick: () => { Object.keys(filters).forEach((k) => { filters[k] = ''; }); render(); } }, 'Clear'));
}
const appLink = (a) => h('a', { href: `#/app/${a.id}` }, a.name);
const appTable = (apps) => table(['Application', 'Company', 'License', 'Expiry', 'Days', 'Status'],
  apps.map((a) => [appLink(a), a.companyName, label(TYPES, a.state.licenseType), a.state.expiryDate || '—', a.state.remainingDays ?? '—', pill(a.state)]));

async function dashboard() {
  const data = await api.call('overview');
  const apps = applyFilters(data.applications);
  const count = (s) => apps.filter((a) => a.state.status === s).length;
  const within30 = apps.filter((a) => a.state.remainingDays !== null && a.state.remainingDays >= 0 && a.state.remainingDays <= 30)
    .sort((a, b) => a.state.remainingDays - b.state.remainingDays);
  const active = count('active') + count('expiring_soon') + count('perpetual');
  const byCompany = data.companies.map((c) => [c.name, apps.filter((a) => a.companyId === c.id).length]).filter((x) => x[1]);
  const months = [...Array(12)].map((_, i) => { const d = new Date(`${data.today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 11 + i); return d.toISOString().slice(0, 7); });
  const ids = new Set(apps.map((a) => a.id));
  const kpi = (n, t) => h('div', { class: 'card' }, h('b', {}, String(n)), h('span', {}, t));
  return [h('h2', {}, 'Dashboard'), filterBar(data),
    h('div', { class: 'cards' },
      kpi(new Set(filters.company ? [filters.company] : data.companies.map((c) => c.id)).size, 'Total Companies'),
      kpi(apps.length, 'Total Applications'), kpi(active, 'Active Licenses'), kpi(count('expiring_soon'), 'Expiring Licenses'),
      kpi(count('expired'), 'Expired Licenses'), kpi(count('suspended'), 'Suspended Licenses'), kpi(within30.length, 'Expiring in Next 30 Days')),
    h('div', { class: 'grid2' },
      panel('Applications by company', bars(byCompany)),
      panel('Active vs expired', bars([['Active', active, '#15803d'], ['Expired', count('expired'), '#dc2626']])),
      panel('Renewals and extensions, last 12 months', bars(months.map((m) => [m, data.renewals.filter((r) => ids.has(r.applicationId) && r.at.startsWith(m)).length]))),
      panel('Upcoming expiries (30 days)', table(['Application', 'Expiry', 'Days'], within30.slice(0, 10).map((a) => [appLink(a), a.state.expiryDate, a.state.remainingDays]))))];
}

// ---- companies -------------------------------------------------------------
async function companies(editId) {
  const data = await api.call('overview');
  const c = data.companies.find((x) => x.id === editId) || { active: true };
  const form = h('form', {
    class: 'form',
    onsubmit: submit(async (v) => { if (await run(() => api.call('saveCompany', { ...v, id: c.id }), 'Company saved')) go('#/companies'); }),
  },
  field('Company name', 'name', c.name, { required: true }), field('Contact email', 'contactEmail', c.contactEmail),
  field('Company admin emails (comma separated)', 'adminEmails', (c.adminEmails || []).join(', ')),
  field('Timezone (blank = system default)', 'timezone', c.timezone), field('Address', 'address', c.address, { wide: true }),
  check('Active', 'active', c.active), h('div', { class: 'wide' }, h('button', {}, c.id ? 'Save changes' : 'Add company')));
  return [h('h2', {}, 'Companies'), isSuper() && panel(c.id ? `Edit ${c.name}` : 'New company', form),
    panel(null, table(['Company', 'Applications', 'License status', 'Active', ''], data.companies.map((x) => {
      const mine = data.applications.filter((a) => a.companyId === x.id);
      return [x.name, String(mine.length), mine.map((a) => h('div', { class: 'status-row' }, pill(a.state), appLink(a))), x.active ? 'Yes' : 'No',
        isSuper() && h('a', { href: `#/companies/${x.id}` }, 'Edit')];
    })))];
}

// ---- applications ----------------------------------------------------------
// Picking an expiry date means a custom licence. Without this the date is ignored
// and the selected type (Annual by default) decides the expiry.
function syncExpiry(e) {
  const { type, expiryDate } = e.target.form.elements;
  if (e.target === expiryDate && expiryDate.value) type.value = 'custom';
  else if (e.target === type && type.value !== 'custom') expiryDate.value = '';
}
function appForm(companyList, a) {
  const isNew = !a.id;
  let logo = a.logo || '';
  const logoInput = h('input', {
    type: 'file', accept: 'image/png,image/jpeg,image/webp',
    onchange: (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 100000) { e.target.value = ''; notice = { text: 'Logo must be under 100 KB', error: true }; showNotice(); return; }
      const reader = new FileReader();
      reader.onload = () => { logo = reader.result; };
      reader.readAsDataURL(file);
    },
  });
  return h('form', {
    class: 'form',
    oninput: isNew ? syncExpiry : undefined,
    onsubmit: submit(async (v) => {
      const doc = {
        ...v, id: a.id || v.id, logo,
        badge: { slot: v.slot, header: v.header, align: v.align },
        notify: { enabled: v.nEnabled, companyAdmin: v.nCompany, appOwner: v.nOwner, superAdmin: v.nSuper, extra: v.nExtra },
        license: isNew && v.type ? { type: v.type, startDate: v.startDate, expiryDate: v.expiryDate, activate: v.activate } : undefined,
      };
      const ok = await run(() => api.call(isNew ? 'createApplication' : 'updateApplication', doc), 'Application saved');
      if (ok) go(`#/app/${doc.id}`);
    }),
  },
  field('Application name', 'name', a.name, { required: true }),
  field('Unique Application ID', 'id', a.id, { required: true, readonly: !isNew }),
  field('Company', 'companyId', a.companyId, { options: companyList.map((c) => [c.id, c.name]) }),
  field('Application URL', 'url', a.url), field('Firebase project ID', 'firebaseProjectId', a.firebaseProjectId),
  field('Version', 'version', a.version), field('Application owner email', 'ownerEmail', a.ownerEmail),
  h('label', {}, 'Logo (PNG/JPEG/WebP, under 100 KB)', logoInput),
  field('Description', 'description', a.description, { wide: true, area: true }),
  field('Expired-license policy', 'expiryPolicy', a.expiryPolicy || 'warning', { options: POLICIES }),
  !isNew && field('Migration stage', 'migrationStage', a.migrationStage, { options: STAGES }),
  field('Selectors to restrict (default: main)', 'restrictedSelectors', a.restrictedSelectors),
  field('Badge slot CSS selector (optional)', 'slot', a.badge?.slot), field('Header CSS selector (optional)', 'header', a.badge?.header),
  field('Badge alignment', 'align', a.badge?.align || 'right', { options: [['right', 'Right'], ['center', 'Centre'], ['left', 'Left']] }),
  field('Other notification recipients', 'nExtra', (a.notify?.extra || []).join(', ')),
  h('div', { class: 'wide row' }, check('Active', 'active', a.active !== false), check('Show badge', 'badgeEnabled', a.badgeEnabled !== false),
    check('Email notifications', 'nEnabled', a.notify?.enabled !== false), check('Company admin', 'nCompany', a.notify?.companyAdmin !== false),
    check('App owner', 'nOwner', a.notify?.appOwner !== false), check('Super admin', 'nSuper', a.notify?.superAdmin !== false)),
  isNew && [
    field('First license type', 'type', '', { options: [['', 'None yet'], ...TYPES] }),
    field('License start date', 'startDate', '', { type: 'date' }),
    field('Expiry date (custom type only)', 'expiryDate', '', { type: 'date' }),
    check('Activate immediately', 'activate', true),
  ],
  h('div', { class: 'wide' }, h('button', {}, isNew ? 'Register application' : 'Save changes')));
}

async function applications() {
  const data = await api.call('overview');
  return [h('h2', {}, 'Applications'), filterBar(data), panel(null, appTable(applyFilters(data.applications))),
    isSuper() && panel('Register a new application', data.companies.length ? appForm(data.companies, {}) : h('p', {}, 'Add a company first.'))];
}

async function appDetail(id) {
  const [data, detail] = await Promise.all([api.call('overview'), api.call('appDetail', { applicationId: id })]);
  const app = data.applications.find((a) => a.id === id);
  if (!app) throw new Error('Application not found');
  const current = app.license;
  const act = async (op, extra = {}) => {
    if (await run(() => api.call('licenseAction', { applicationId: id, op, ...extra }), `License ${op} done`)) render();
  };
  const button = (text, op, cls = 'alt') => h('button', {
    class: cls, type: 'button',
    onclick: () => { if (window.confirm(`${text} the license for ${app.name}?`)) act(op); },
  }, text);

  const licensePanel = panel('Current license',
    h('p', {}, pill(app.state), ` ${app.state.text}`),
    current && h('p', {}, `${current.key} · ${label(TYPES, current.type)} · from ${current.startDate} · expires ${current.expiryDate || 'never'}`),
    isSuper() && [
      current && !current.revokedAt && h('div', { class: 'row' },
        !current.activatedAt && button('Activate', 'activate', ''),
        current.type !== 'perpetual' && button('Renew', 'renew', ''),
        current.suspendedAt ? button('Reactivate', 'reactivate', '') : button('Suspend', 'suspend'),
        button('Revoke', 'revoke', 'danger')),
      current && !current.revokedAt && current.type !== 'perpetual' && h('form', { class: 'row', onsubmit: submit((v) => act('extend', v)) },
        h('input', { type: 'date', name: 'expiryDate', required: true, 'aria-label': 'New expiry date' }), h('button', { class: 'alt' }, 'Extend expiry')),
      h('form', {
        class: 'form',
        oninput: syncExpiry,
        onsubmit: submit(async (v) => {
          if (current && !window.confirm('This replaces the current license. Continue?')) return;
          if (await run(() => api.call('generateLicense', { applicationId: id, ...v }), 'License generated')) render();
        }),
      }, field('New license type', 'type', 'annual', { options: TYPES }), field('Start date', 'startDate', data.today, { type: 'date' }),
      field('Expiry (custom only)', 'expiryDate', '', { type: 'date' }), field('Note', 'note', ''), check('Activate now', 'activate', true),
      h('div', { class: 'wide' }, h('button', {}, 'Generate license'))),
    ]);

  const parts = [h('h2', {}, app.logo ? h('img', { src: app.logo, alt: '', style: 'height:28px;vertical-align:middle;margin-right:8px' }) : null, app.name), licensePanel];

  if (isSuper() && detail.integration) {
    const i = detail.integration;
    const secretBox = h('div', {});
    const rotate = async (kind, question) => {
      if (!window.confirm(question)) return;
      const r = await run(() => api.call('rotateKey', { applicationId: id, kind }), 'Credentials updated');
      if (!r) return;
      if (kind === 'secret') secretBox.replaceChildren(h('p', {}, 'Copy this server secret now. It is not shown again.'), h('pre', {}, r.value));
      else render();
    };
    const snippet = `<script src="${api.serviceUrl}/sdk/clms-sdk.js" data-app="${app.id}"></script>`;
    parts.push(panel('Integration',
      h('p', {}, `Last validation: ${when(i.lastValidationAt)}${i.legacyStatus ? ` · old panel says "${i.legacyStatus}" (${i.legacyMatches ? 'matches' : 'DOES NOT MATCH'})` : ''}`),
      h('pre', {}, snippet),
      h('form', { class: 'row', onsubmit: submit(async (v) => { if (await run(() => api.call('setOrigins', { applicationId: id, ...v }), 'Allowed origins saved')) render(); }) },
        h('input', { name: 'origins', value: (i.allowedOrigins || []).join(' '), placeholder: 'https://app.example.com', 'aria-label': 'Allowed origins', style: 'flex:1' }), h('button', { class: 'alt' }, 'Save allowed origins')),
      h('div', { class: 'row' },
        h('button', { class: 'alt', onclick: () => rotate('public', 'Replace the public key? Browser integrations stop validating until updated.') }, 'New public key'),
        h('button', { class: 'alt', onclick: () => rotate('secret', 'Create a new server secret? The old one works for 7 more days.') }, i.hasSecret ? 'Rotate server secret' : 'Create server secret'),
        i.hasSecret && h('button', { class: 'danger', onclick: () => rotate('revoke_secret', 'Revoke the server secret immediately?') }, 'Revoke secret')),
      secretBox));
    parts.push(panel('Notifications', h('button', {
      onclick: async () => {
        if (!window.confirm('Email a reminder to all configured recipients now?')) return;
        const r = await run(() => api.call('sendReminder', { applicationId: id }));
        if (r) { notice = { text: `Reminder: ${r.sent} sent, ${r.failed} failed`, error: r.failed > 0 }; showNotice(); }
      },
    }, 'Send reminder now')));
  }
  if (isSuper()) parts.push(panel('Application settings', appForm(data.companies, app)));
  parts.push(panel('All licenses', table(['License ID', 'Type', 'Start', 'Expiry', 'State'], detail.licenses.map((l) => [l.key, label(TYPES, l.type), l.startDate, l.expiryDate || 'never', l.revokedAt ? 'revoked' : l.supersededAt ? 'previous' : 'current']))));
  parts.push(panel('License history', table(['When', 'Action', 'By', 'Expiry', 'Note'], detail.history.map((x) => [when(x.at), x.action, x.by, x.after?.expiryDate || '—', x.note]))));
  if (isSuper()) {
    const deletable = !current || Boolean(current.revokedAt) || app.state.status === 'expired';
    parts.push(panel('Delete application',
      h('p', {}, deletable
        ? 'Removes this application, its licenses and its keys. License history and the audit log are kept. This cannot be undone.'
        : 'Revoke the current license first. Then this application can be deleted.'),
      h('button', {
        class: 'danger', type: 'button', disabled: !deletable,
        onclick: async () => {
          if (!window.confirm(`Permanently delete ${app.name} (ID: ${app.id})? This cannot be undone.`)) return;
          if (await run(() => api.call('deleteApplication', { applicationId: id }), 'Application deleted')) go('#/applications');
        },
      }, 'Delete application')));
  }
  return parts;
}

// ---- reports ---------------------------------------------------------------
let report = 'company';
let search = '';
const REPORTS = [['company', 'Company-wise licenses'], ['application', 'Application-wise licenses'], ['expired', 'Expired licenses'], ['upcoming', 'Upcoming expiry'], ['suspended', 'Suspended licenses'], ['renewals', 'License renewal history'], ['emails', 'Email notification history']];
async function reports() {
  const data = await api.call('overview');
  const names = new Map(data.applications.map((a) => [a.id, a]));
  const apps = applyFilters(data.applications);
  const ids = new Set(apps.map((a) => a.id));
  let headers = ['Company', 'Application', 'Application ID', 'License type', 'Start', 'Expiry', 'Days left', 'Status'];
  let rows;
  if (report === 'renewals' || report === 'emails') {
    const list = (await api.call('report', { kind: report === 'renewals' ? 'license_history' : 'notification_logs' })).filter((r) => ids.has(r.applicationId));
    const app = (r) => names.get(r.applicationId) || {};
    if (report === 'renewals') {
      headers = ['When', 'Company', 'Application', 'Action', 'Old expiry', 'New expiry', 'By'];
      rows = list.filter((r) => ['renew', 'extend'].includes(r.action)).map((r) => [when(r.at), app(r).companyName, app(r).name, r.action, r.before?.expiryDate, r.after?.expiryDate, r.by]);
    } else {
      headers = ['Created', 'Company', 'Application', 'Event', 'Recipient', 'Status', 'Attempts', 'Error'];
      rows = list.map((r) => [when(r.createdAt), app(r).companyName, app(r).name, r.event, r.recipient, r.status, r.attempts, r.error]);
    }
  } else {
    let list = [...apps];
    if (report === 'expired') list = list.filter((a) => a.state.status === 'expired');
    if (report === 'suspended') list = list.filter((a) => a.state.status === 'suspended');
    if (report === 'upcoming') list = list.filter((a) => a.state.status === 'expiring_soon').sort((a, b) => a.state.remainingDays - b.state.remainingDays);
    else list.sort((a, b) => (report === 'company' ? a.companyName.localeCompare(b.companyName) : 0) || a.name.localeCompare(b.name));
    rows = list.map((a) => [a.companyName, a.name, a.id, label(TYPES, a.state.licenseType), a.license?.startDate, a.state.expiryDate, a.state.remainingDays, a.state.status.replace('_', ' ')]);
  }
  const body = h('div', {});
  const shown = () => rows.filter((r) => !search || r.join(' ').toLowerCase().includes(search.toLowerCase()));
  const draw = () => body.replaceChildren(table(headers, shown().map((r) => r.map((c) => c ?? '—'))));
  draw();
  const title = `CLMS-${REPORTS.find((r) => r[0] === report)[1].replace(/ /g, '-')}`;
  const out = (text, fn) => h('button', { class: 'alt', onclick: () => run(() => fn(title, headers, shown())) }, text);
  return [h('h2', {}, 'Reports'), filterBar(data),
    h('div', { class: 'row' },
      h('select', { 'aria-label': 'Report', onchange: (e) => { report = e.target.value; render(); } }, REPORTS.map(([v, t]) => h('option', { value: v, selected: v === report }, t))),
      h('input', { placeholder: 'Search…', value: search, oninput: (e) => { search = e.target.value; draw(); } }),
      out('CSV', exporter.csv), out('Excel', exporter.excel), out('PDF', exporter.pdf), h('button', { class: 'alt', onclick: () => window.print() }, 'Print')),
    panel(REPORTS.find((r) => r[0] === report)[1], body)];
}

// ---- users, settings, audit -------------------------------------------------
async function users() {
  const [list, data] = await Promise.all([api.call('listUsers'), api.call('overview')]);
  const form = h('form', {
    class: 'form',
    onsubmit: submit(async (v) => {
      if (await run(() => api.call('saveUser', v), 'User saved. New users set a password with "Forgot password" on the sign-in page.')) render();
    }),
  }, field('Email', 'email', '', { required: true, type: 'email' }), field('Name', 'name', ''),
  field('Role', 'role', 'company_admin', { options: [['super_admin', 'Super Admin'], ['company_admin', 'Company Admin'], ['app_admin', 'Application Admin']] }),
  field('Company (Company Admin)', 'companyId', '', { options: data.companies.map((c) => [c.id, c.name]) }),
  field('Application IDs (Application Admin)', 'appIds', ''), check('Active', 'active', true),
  h('div', { class: 'wide' }, h('button', {}, 'Save user')));
  return [h('h2', {}, 'Users'), panel('Add or update (matched by email)', form),
    panel(null, table(['Email', 'Name', 'Role', 'Scope', 'Active'], list.map((u) => [u.email, u.name, u.role, u.role === 'company_admin' ? data.companies.find((c) => c.id === u.companyId)?.name : (u.appIds || []).join(', '), u.active === false ? 'No' : 'Yes'])))];
}
function mailPanel(m) {
  const fallback = m.defaultName ? `${m.defaultName} <${m.defaultAddress}>` : m.defaultAddress;
  const form = h('form', {
    class: 'form', autocomplete: 'off',
    onsubmit: submit(async (v) => { if (await run(() => api.call('saveMailSettings', v), 'Email sender saved')) render(); }),
  },
  h('p', { class: 'wide' }, `Default sender: ${fallback || 'not configured'}. To change only the name, fill in Sender name and leave Sender email blank.`),
  field('Sender name (e.g. QMS Galaxy)', 'fromName', m.fromName),
  field('Sender email (blank = default)', 'user', m.user, { type: 'email' }),
  field(m.hasPassword ? 'App password (blank = keep saved)' : 'App password', 'password', '', { type: 'password' }),
  field('SMTP server', 'host', m.host || 'smtp.gmail.com'),
  field('Port', 'port', String(m.port), { options: [['465', '465 (SSL)'], ['587', '587 (STARTTLS)']] }),
  h('div', { class: 'wide row' }, h('button', {}, 'Save email sender'),
    h('button', {
      type: 'button', class: 'alt',
      onclick: async (e) => {
        const button = e.target;
        button.disabled = true;
        const r = await run(() => api.call('testMail', values(form)));
        button.disabled = false;
        if (r) { notice = { text: `Test email sent to ${r.to}. Check the inbox and Spam. Then click Save email sender.` }; showNotice(); }
      },
    }, 'Send test email')));
  // Stop the browser filling your own CLMS sign-in into these boxes.
  form.elements.user.setAttribute('autocomplete', 'off');
  form.elements.password.setAttribute('autocomplete', 'new-password');
  return panel('Email sender', form);
}

async function settings() {
  const [s, mail] = await Promise.all([api.call('getSettings'), api.call('getMailSettings')]);
  let brandLogo = s.brandLogo || '';
  const preview = h('img', { class: 'brand-preview', alt: 'Branding logo preview' });
  const remove = h('button', { type: 'button', class: 'alt', onclick: () => { brandLogo = ''; fileInput.value = ''; show(); } }, 'Remove logo');
  const show = () => {
    if (brandLogo) preview.src = brandLogo; else preview.removeAttribute('src');
    preview.hidden = remove.hidden = !brandLogo;
  };
  const fileInput = h('input', {
    type: 'file', accept: 'image/png,image/jpeg,image/webp',
    onchange: (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 100_000) { e.target.value = ''; notice = { text: 'Logo must be under 100 KB', error: true }; showNotice(); return; }
      const reader = new FileReader();
      reader.onload = () => { brandLogo = reader.result; show(); };
      reader.readAsDataURL(file);
    },
  });
  show();
  return [h('h2', {}, 'Settings'), mailPanel(mail), panel('Licensing and notifications', h('form', {
    class: 'form',
    onsubmit: submit(async (v) => {
      if (await run(() => api.call('saveSettings', { ...v, brandLogo }), 'Settings saved')) { me.logo = brandLogo; rememberLogo(brandLogo); render(); }
    }),
  }, h('div', { class: 'wide' }, h('label', {}, 'QMS Galaxy branding logo (PNG/JPEG/WebP, under 100 KB). Shown with "Powered by" on login windows, sidebars and the lock screen. Choose a file, then click Save settings.', fileInput),
    h('div', { class: 'row' }, preview, remove)),
  field('Default timezone', 'timezone', s.timezone), field('"Expiring soon" from (days)', 'warningDays', s.warningDays, { type: 'number' }),
  field('"Critical" from (days)', 'criticalDays', s.criticalDays, { type: 'number' }), field('Trial length (days)', 'trialDays', s.trialDays, { type: 'number' }),
  field('Remind before expiry (days)', 'reminderDays', s.reminderDays.join(', ')), field('Remind after expiry (days)', 'postExpiryDays', s.postExpiryDays.join(', ')),
  field('Renewal instructions', 'renewalInstructions', s.renewalInstructions, { wide: true, area: true }),
  h('div', { class: 'wide' }, h('button', {}, 'Save settings'))))];
}
async function auditLog() {
  const list = await api.call('auditLog');
  return [h('h2', {}, 'Audit log'), panel('Latest 500 events', table(['When', 'User', 'Action', 'Target', 'Details'], list.map((a) => [when(a.at), a.byEmail, a.action, a.target, JSON.stringify(a.details)])))];
}

// ---- shell -----------------------------------------------------------------
const ROUTES = [
  ['dashboard', 'Dashboard', dashboard, ['super_admin', 'company_admin', 'app_admin']],
  ['companies', 'Companies', companies, ['super_admin']],
  ['apps', 'Applications', applications, ['super_admin', 'company_admin', 'app_admin']],
  ['reports', 'Reports', reports, ['super_admin', 'company_admin']],
  ['users', 'Users', users, ['super_admin']],
  ['settings', 'Settings', settings, ['super_admin']],
  ['audit', 'Audit log', auditLog, ['super_admin']],
];
let seq = 0;
async function render() {
  if (!me) return;
  const mine = ++seq;
  const [, name = 'dashboard', arg] = location.hash.split('/');
  const nav = ROUTES.filter((r) => r[3].includes(me.role));
  let content;
  try {
    if (name === 'app') content = await appDetail(arg);
    else content = await (nav.find((r) => r[0] === name) || nav[0])[2](arg);
  } catch (e) {
    content = [h('div', { class: 'msg err' }, e.message)];
  }
  if (mine !== seq) return; // a newer navigation won
  root.replaceChildren(h('div', { class: 'layout' },
    h('aside', {}, h('h1', {}, 'CLMS'), nav.map(([k, t]) => h('a', { href: `#/${k}`, class: k === name ? 'on' : null }, t)),
      h('small', {}, `${me.email} · ${me.role.replace('_', ' ')}`), h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.signOut(); } }, 'Sign out'), poweredBy(me.logo)),
    h('main', {}, content.filter(Boolean))));
  showNotice();
}

function loginView(message) {
  const status = h('p', { role: 'alert' }, message || '');
  const form = h('form', {
    class: 'panel login',
    onsubmit: submit(async (v) => {
      try { await api.signIn(v.email, v.password); } catch { status.textContent = 'Sign-in failed. Check your email and password.'; }
    }),
  }, h('h2', {}, 'CLMS sign in'), field('Email', 'email', '', { type: 'email', required: true }), field('Password', 'password', '', { type: 'password', required: true }),
  h('button', {}, 'Sign in'),
  h('button', {
    type: 'button', class: 'alt',
    onclick: async () => {
      const email = form.elements.email.value;
      if (!email) { status.textContent = 'Enter your email first.'; return; }
      try { await api.resetPassword(email); } catch { /* do not reveal whether the account exists */ }
      status.textContent = 'If that account exists, a password link has been sent.';
    },
  }, 'Forgot password'), status, poweredBy(savedLogo()));
  root.replaceChildren(form);
  publicLogo().then((logo) => {
    if (typeof logo !== 'string' || !form.isConnected) return;
    rememberLogo(logo);
    form.querySelector('[data-clms-powered]').replaceWith(poweredBy(logo));
  });
}

createClient().then((client) => {
  api = client;
  let denied = '';
  api.onUser(async (user) => {
    me = null;
    if (!user) return loginView(denied);
    try { me = await api.call('me'); denied = ''; rememberLogo(me.logo); await render(); } catch (e) { denied = e.message; await api.signOut(); }
  });
  window.addEventListener('hashchange', render);
}).catch((e) => { root.textContent = `Could not start: ${e.message}`; });
