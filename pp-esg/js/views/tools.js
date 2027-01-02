// Bulk upload, reports, audit trail and settings.
import { api, signOut } from '../backend.js';
import { vemsCard } from './vems.js';
import { html, state, $, has, run, table, formData, input, select, download, readBase64, toast, withProgress, liveOrDemo, yearOptions, monthOptions, fiscalYear } from '../ui.js';

// Kept in memory only, so it can be shown once after the demo data is added.
let demoPassword = '';

const IMPORTS = { plants: 'Plants', users: 'Users', kpis: 'KPI master', assignments: 'KPI assignments', history: 'Past data (saved as approved)', data: 'KPI data (open entries)' };

export async function bulkView(el, reload) {
  const types = Object.entries(IMPORTS).filter(([k]) => (k === 'data' ? has('maker', 'superadmin') : has('superadmin')));
  const makers = has('superadmin') ? (await api('users.list')).filter((x) => x.roles.includes('maker') && !!x.isDemo === state.demo) : [];
  const history = await api('import.history');
  el.innerHTML = String(html`<div class="card"><form class="form">
    ${select('type', 'What are you uploading?', types, types[0]?.[0])}
    ${has('superadmin') ? html`${select('plantId', 'KPI data: plant', liveOrDemo(state.plants).map((p) => [p.id, p.name]), '', 'All plants')}
      ${select('makerId', 'KPI data: Maker', makers.map((x) => [x.id, `${x.employeeId} ${x.name}`]), '', 'All Makers')}` : ''}
    <label>Excel file (.xlsx)<input type="file" name="file" accept=".xlsx"></label>
    ${has('maker', 'superadmin') ? html`<label class="checks"><span><input type="checkbox" name="submit" data-bool>Submit KPI data to Checker after import</span></label>` : ''}
    ${has('superadmin') ? html`<label class="checks"><span><input type="checkbox" name="approve" data-bool>Approve KPI data directly (no Maker or Checker step)</span></label>` : ''}
    </form>${has('superadmin') ? html`<p class="note">Upload in this order: Plants → Users → KPI master → Assignments or Past data. Past data is for periods already ended: it is saved as finally approved without Maker/Checker review, and replaces an existing figure for the same plant, KPI and period. Up to 500 rows a file.</p><p class="note">KPI data: choose a plant or Maker, download the template, fill the values and upload. Rows left blank are skipped. The figures go to the Checker when you tick Submit.</p>` : ''}<div class="actions"><button class="btn alt" id="tpl">Download template</button><button class="btn" id="preview">Check and preview</button></div><div id="result"></div></div>
    <div class="card"><h2>Import history</h2>${table(['When', 'Who', 'Type', 'File', 'Imported', 'Problems'], history.map((h) => [new Date(h.timestamp).toLocaleString('en-IN'), h.userName, IMPORTS[h.type], h.fileName, `${h.imported} of ${h.rows}`, h.failures.map((f) => `Row ${f.row}: ${f.message}`).join(' ')]))}</div>`);
  const form = $('form', el), result = $('#result', el);
  if (has('superadmin') && !state.demo) vemsCard(el);
  form.onchange = () => { result.innerHTML = ''; };
  $('#tpl', el).onclick = (e) => run(e.target, async () => download(await api('import.template', { type: form.elements.type.value, plantId: form.elements.plantId?.value, makerId: form.elements.makerId?.value, demo: state.demo })));
  $('#preview', el).onclick = (e) => run(e.target, async () => {
    const file = form.elements.file.files[0];
    if (!file) { toast('Choose a file first.', true); return; }
    const payload = { type: form.elements.type.value, base64: await readBase64(file), fileName: file.name, submit: !!formData(form).submit, approve: !!formData(form).approve };
    const p = await withProgress('Uploading and checking the file', () => api('import.preview', payload));
    result.innerHTML = String(html`${p.errors.length ? html`<div class="errors"><b>${p.errors.length} row(s) need fixing. Nothing will be imported until they are fixed.</b>${table(['Row', 'Problem'], p.errors.map((x) => [x.row, x.message]))}</div>` : ''}
      <h2 style="margin-top:14px">${p.valid.length} valid row(s)</h2>${table(['Row', 'Will import'], p.valid.map((x) => [x.row, x.summary]))}
      ${!p.errors.length && p.valid.length ? html`<div class="actions"><button class="btn ok" id="commit">Confirm and import</button></div>` : ''}`);
    const commit = $('#commit', el);
    if (commit) commit.onclick = async () => {
      // Rows go in batches so the bar can show how far the import is. Assignments go in one step, to send one email per person.
      const total = { imported: 0, failures: 0 };
      const ok = await run(commit, () => withProgress('Importing', async (bar) => {
        const job = crypto.randomUUID();
        let from = 0;
        do {
          const out = await api('import.commit', payload.type === 'assignments' ? payload : { ...payload, job, from, count: 20 });
          total.imported += out.imported; total.failures += out.failures.length;
          from = out.next;
          if (out.total) bar.set(from ?? out.total, out.total);
        } while (from);
      }));
      if (ok) toast(`${total.imported} row(s) imported.${total.failures ? ` ${total.failures} need attention, see history.` : ''}`, !!total.failures);
      else if (total.imported) toast(`Stopped after ${total.imported} row(s). Check Import history before uploading again.`, true);
      if (ok || total.imported) reload(true);
    };
  });
}

export async function reportsView(el) {
  const types = [['plant', 'Plant-wise ESG'], ['consolidated', 'Consolidated ESG'], ['environment', 'Environment'], ['social', 'Social'], ['governance', 'Governance'], ['kpi', 'KPI-wise'],
    ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['annual', 'Annual'], ['assignments', 'User-wise assignment'], ['pending', 'Pending submissions'], ['approval', 'Approval status']]
    .filter(([k]) => has('superadmin', 'management', 'plantadmin') || !['assignments', 'pending'].includes(k));
  el.innerHTML = String(html`<div class="card"><form class="form" id="reportForm">
    ${select('type', 'Report', types, 'consolidated')}${select('year', 'Reporting year', yearOptions(), fiscalYear())}
    ${select('plantId', 'Plant', liveOrDemo(state.plants).map((p) => [p.id, p.name]), '', 'All plants')}
    ${select('month', 'Month', monthOptions(), '', 'All')}${select('quarter', 'Quarter', [1, 2, 3, 4].map((q) => [q, `Q${q}`]), '', 'All')}
    ${select('half', 'Half-year', [[1, 'H1'], [2, 'H2']], '', 'All')}
    ${select('kpiId', 'KPI', liveOrDemo(state.kpis).map((k) => [k.id, `${k.code} ${k.name}`]), '', 'All KPIs')}
    </form><div class="actions"><button class="btn" data-format="pdf">Download PDF</button><button class="btn alt" data-format="xlsx">Download Excel</button></div>
    <p class="note">Totals and scores use finally approved data only. Every export is recorded in the audit trail.</p></div>`);
  el.querySelectorAll('[data-format]').forEach((b) => { b.onclick = () => run(b, async () => download(await api('report.export', { ...formData($('form', el)), demo: state.demo, format: b.dataset.format })), 'Report ready.'); });
}

export async function auditView(el, reload) {
  const f = (state.filters.audit ||= {});
  const { rows, total } = await api('audit.list', f);
  const users = new Map((await api('users.list')).map((u) => [u.id, u.name]));
  const brief = (v) => (v === null || v === undefined ? '' : JSON.stringify(v).slice(0, 220));
  const actions = ['LOGIN', 'DATA_CREATE', 'DATA_UPDATE', 'DATA_SUBMIT', 'DATA_RESUBMIT', 'CHECKER_APPROVE', 'CHECKER_RETURN', 'FINAL_APPROVE', 'ADMIN_RETURN', 'CORRECTION_REOPEN', 'UNLOCK_REQUEST', 'UNLOCK_REJECT', 'DIRECT_APPROVE', 'KPI_ASSIGN', 'KPI_REASSIGN', 'USER_CREATE', 'USER_UPDATE', 'USER_DELETE', 'DATA_DELETE', 'FACTOR_CREATE', 'FACTOR_UPDATE', 'FACTOR_DELETE', 'BRSR_UPDATE', 'NETZERO_UPDATE', 'HISTORY_UPLOAD', 'DATA_IMPORT', 'DATA_EXPORT', 'RESET_START', 'RESET_COMPLETE'];
  el.innerHTML = String(html`<form class="filters">${select('action', 'Action', actions.map((a) => [a, a]), f.action, 'All actions')}${select('userId', 'User', [...users], f.userId, 'All users')}</form>
    <div class="card"><p class="note">Showing the newest ${total} record(s), up to 500. Records cannot be edited or deleted from the application.</p>
    ${table(['When', 'User', 'Role', 'Plant', 'Action', 'Record', 'Previous', 'New', 'Remarks'], rows.map((r) => [new Date(r.timestamp).toLocaleString('en-IN'), r.userName, r.role, state.plants.find((p) => p.id === r.plantId)?.name || '', r.action, r.recordId, brief(r.previous), brief(r.next), r.remarks]))}</div>`);
  $('form', el).onchange = (e) => { state.filters.audit = formData(e.currentTarget); reload(); };
}

export async function emailsView(el) {
  const log = await api('notifications.list');
  el.innerHTML = String(html`${has('developer') ? html`<div class="card"><h2>Developer notification</h2>
    <label class="switch"><input type="checkbox" role="switch" id="devMail" ${state.system.developerApprovalMail ? 'checked' : ''}><span></span>Also email the Developer when a Checker approves an entry</label>
    <p class="note">Only you can see this switch. If there is no other active Super Admin, you get these emails even when it is off.</p></div>` : ''}<div class="card"><h2>Email notification log</h2><p class="note">The latest 100 emails, newest first.</p>${table(['When', 'To', 'Subject', 'Status', 'Error'],
    log.slice(0, 100).map((n) => [new Date(n.createdAt).toLocaleString('en-IN'), n.to, n.subject, n.status, n.error]), 'No emails sent yet.')}</div>`);
  const toggle = $('#devMail', el);
  if (toggle) toggle.onchange = async () => {
    const on = toggle.checked;
    if (await run(toggle, () => api('developer.mail', { on }), `Developer email switched ${on ? 'on' : 'off'}.`)) state.system.developerApprovalMail = on;
    else toggle.checked = !on;
  };
}

export async function settingsView(el, reload) {
  const c = state.company, s = state.system;
  el.innerHTML = String(html`
    <div class="two">
      <div class="card"><h2>Company</h2><form class="form" id="company">
        ${input('name', 'Company name', c.name, 'required')}${input('email', 'Corporate email', c.email, 'type="email"')}
        <label class="wide">Company address<textarea name="address" rows="2">${c.address}</textarea></label>
        ${input('primaryColor', 'Theme colour', c.primaryColor, 'type="color"')}
        ${select('fiscalYearStart', 'Financial year starts in', Array.from({ length: 12 }, (_, i) => [i + 1, new Date(2000, i).toLocaleString('en', { month: 'long' })]), c.fiscalYearStart)}
        <label class="wide">Company logo (PNG or JPEG, under 500 KB)<input type="file" id="logo" accept="image/png,image/jpeg"></label>
        <div class="wide actions"><button class="btn">Save company</button></div></form></div>
      <div class="card"><h2>Workflow and reminders</h2><form class="form" id="system">
        ${input('reminderDaysBefore', 'Remind this many days before due date', s.reminderDaysBefore, 'type="number" min="0" max="30"')}
        ${input('overdueEveryDays', 'Repeat overdue reminder every (days)', s.overdueEveryDays, 'type="number" min="1" max="30"')}
        ${input('maxFileMB', 'Largest supporting file (MB)', s.maxFileMB, 'type="number" min="1" max="5"')}
        <div class="wide note">Maker, Checker and due dates are set under KPI Assignment. Final approval belongs to users with the Super Admin role.</div>
        <div class="wide actions"><button class="btn">Save settings</button></div></form>
        <h2 style="margin-top:22px">Custom reporting periods</h2>${table(['Name', 'From', 'To'], state.periods.map((p) => [p.name, p.start, p.end]), 'None defined.')}
        <form class="form" id="period">${input('name', 'Name', '', 'required')}${input('start', 'Start month', '', 'type="month" required')}${input('end', 'End month', '', 'type="month" required')}<div class="actions"><button class="btn alt">Add period</button></div></form></div>
    </div>
    <div class="card"><h2>Measurement units</h2><p class="note">KPIs take their unit from this list. A unit that a KPI uses cannot be removed.</p>
      <div class="units">${state.units.map((unit) => { const used = state.kpis.filter((k) => String(k.unit).toLowerCase() === unit.toLowerCase()).length;
        return html`<span class="pill">${unit}${used ? html` <small>${used} KPI${used > 1 ? 's' : ''}</small>` : html` <button type="button" data-unit="${unit}" aria-label="Remove ${unit}" title="Remove ${unit}">×</button>`}</span>`; })}</div>
      <form class="actions" id="unit"><input name="add" placeholder="New unit, e.g. m3" aria-label="New unit" maxlength="40" required style="width:220px"><button class="btn alt">Add unit</button></form></div>
    <div class="card"><h2>Demonstration data</h2>
      <p class="note">${state.demoExists ? 'Demo data is present. Use the "Data" switch at the top to view it; it never mixes with live data. Reload replaces all demo records with a new set.' : 'Creates 3 DEMO plants, demo users and sample history for every KPI, with conversion factors, a net-zero target and BRSR answers.'} All figures are invented. No email is sent to demo users. It can take a few minutes.</p>
      <div class="actions"><button type="button" class="btn alt" id="addDemo">${state.demoExists ? 'Reload demo data' : 'Add demo data'}</button></div>
      ${demoPassword ? html`<p>Demo logins: maker-pun@demo.example.com, checker-pun@demo.example.com, mgmt@demo.example.com, plantadmin@demo.example.com<br>Password for all of them: <code>${demoPassword}</code><br><span class="note">Note it now. It is not saved and disappears when you refresh the page.</span></p>` : ''}</div>
    <div class="card" style="border-color:#f0b4ae"><h2>Start Fresh</h2>
      <div class="two"><form class="form" id="resetDemo"><div class="wide"><b>Option 1: Clear demo data</b><div class="note">Genuine users, plants, KPIs, settings and branding are kept.</div></div>
        <label class="wide checks"><span><input type="checkbox" name="assignments" data-bool checked>Also remove demo assignments</span></label>
        <label class="wide checks"><span><input type="checkbox" name="demoMasters" data-bool>Also remove demo plants, users and KPIs</span></label>
        ${input('confirm', 'Type CLEAR DEMO DATA', '', 'autocomplete="off"')}<div class="actions"><button class="btn danger">Clear demo data</button></div></form>
      <form class="form" id="resetFull"><div class="wide"><b>Option 2: Complete system reset</b><div class="note">Deletes all entries, approvals and documents, plus whatever you tick. Audit logs and Super Admin access are kept.</div></div>
        <div class="wide checks">${[['assignments', 'Assignments'], ['kpis', 'KPI master'], ['plants', 'Plants'], ['users', 'Users (except Super Admins)'], ['periods', 'Custom periods'], ['company', 'Company settings and logo']].map(([k, l]) => html`<label><input type="checkbox" name="${k}" data-bool>${l}</label>`)}</div>
        <div class="wide actions"><button type="button" class="btn alt" id="backup">1. Take and download backup</button></div>
        ${input('confirm', '2. Type RESET ALL DATA', '', 'autocomplete="off"')}<div class="actions"><button class="btn danger">3. Reset system</button></div></form></div>
      <p class="note">Start Fresh requires a sign-in from the last 5 minutes. <button class="link" id="relog">Sign in again now</button></p></div>`);

  const submit = (id, fn, message) => {
    const form = $(id, el);
    if (form) form.onsubmit = async (e) => { e.preventDefault(); if (await run(e.submitter, () => fn(formData(form)), message)) reload(true); };
  };
  submit('#company', async (v) => {
    const file = $('#logo', el).files[0];
    if (file) v.logo = `data:${file.type};base64,${await readBase64(file)}`;
    await (file ? withProgress('Uploading the logo', () => api('company.save', v)) : api('company.save', v));
  }, 'Company settings saved.');
  submit('#system', (v) => api('system.save', v), 'Settings saved.');
  submit('#unit', (v) => api('units.save', v), 'Unit added.');
  el.querySelectorAll('[data-unit]').forEach((b) => { b.onclick = async () => { if (await run(b, () => api('units.save', { remove: b.dataset.unit }), 'Unit removed.')) reload(true); }; });
  submit('#period', (v) => api('periods.save', v), 'Period added.');
  const addDemo = $('#addDemo', el);
  if (addDemo) addDemo.onclick = async () => {
    const password = `Demo-${[...crypto.getRandomValues(new Uint32Array(3))].map((n) => n.toString(36)).join('').slice(0, 12)}`;
    const refresh = !!state.demoExists, label = addDemo.textContent;
    if (refresh && !confirm('Replace all demo records, including anything you typed into them? Live data is not touched.')) return;
    addDemo.textContent = 'Adding demo data…';
    if (await run(addDemo, () => withProgress(refresh ? 'Replacing demo data' : 'Uploading demo data', () => api('demo.generate', { password, refresh })), 'Demo data added.')) {
      state.filters = {};
      demoPassword = password;
      state.demo = true;
      reload(true);
    } else addDemo.textContent = label;
  };
  let backupId = '';
  $('#backup', el).onclick = (e) => run(e.target, async () => {
    const b = await api('backup.create');
    backupId = b.id;
    if (b.base64) download(b); else toast(`Backup is large: it is in Cloud Storage as backups/${b.id}.json`);
  }, 'Backup taken.');
  submit('#resetDemo', (v) => withProgress('Deleting demo data', () => api('reset.run', { mode: 'demo', confirm: v.confirm, options: v })), 'Demo data cleared.');
  submit('#resetFull', (v) => withProgress('Resetting the system', () => api('reset.run', { mode: 'full', confirm: v.confirm, backupId, options: v })), 'System reset complete.');
  $('#relog', el).onclick = () => signOut();
}
