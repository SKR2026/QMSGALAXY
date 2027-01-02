// Lists of submissions and the record panel used by Maker, Checker and Super Admin.
import { api } from '../backend.js';
import { html, state, $, has, show, run, table, statusPill, openDrawer, closeDrawer, download, readBase64, formData, toast, bindBulkDelete, select, yearOptions, fiscalYear, pager, bindPager, bindSearch, withProgress } from '../ui.js';

const EDITABLE = ['NOT_STARTED', 'DRAFT', 'RETURNED_BY_CHECKER', 'RETURNED_BY_ADMIN'];

const VIEWS = {
  assignments: { title: 'My KPI Assignments' },
  entry: { title: 'Data Entry', action: 'Enter data' },
  submissions: { title: 'My Submissions' },
  checking: { title: 'Checker Approvals', action: 'Review' },
  final: { title: 'Super Admin Approvals', action: 'Review' },
  all: { title: 'All Submissions' },
};

function bindBulkApprove(el, ready, reload, direct) {
  const boxes = [...el.querySelectorAll('[data-approve]')];
  const button = $('#approveSelected', el);
  const chosen = () => boxes.filter((x) => x.checked).map((x) => ready.find((r) => r.id === x.dataset.approve));
  const update = () => { const n = chosen().length; button.disabled = !n; button.textContent = n ? `Approve selected (${n})` : 'Approve selected'; };
  $('#approveAll', el).onchange = (e) => { boxes.forEach((x) => { x.checked = e.target.checked; }); update(); };
  boxes.forEach((x) => { x.onchange = update; });
  button.onclick = async () => {
    const items = chosen().map(({ id, rev }) => ({ id, rev }));
    if (!window.confirm(`Give final approval to ${items.length} entry(ies)? Approved entries are locked.`)) return;
    let out;
    if (!await run(button, async () => { out = await api('final.bulk', { items, direct }); })) return;
    toast(`${out.approved} approved.${out.failures.length ? ` ${out.failures.length} not approved: ${out.failures[0].message}` : ''}`, !!out.failures.length);
    reload(true);
  };
}

export async function recordsView(el, key, reload) {
  const view = VIEWS[key];
  const f = (state.filters[key] ||= { year: ['all', 'assignments', 'submissions'].includes(key) ? fiscalYear() : '' });
  const onBehalf = key === 'entry' && has('superadmin');
  const makers = onBehalf ? (await api('users.list')).filter((x) => x.roles.includes('maker') && !!x.isDemo === state.demo) : [];
  const query = { makerId: f.makerId, scope: key, demo: state.demo, year: f.year || undefined, plantId: f.plantId, status: f.status, search: f.search };
  const out = await api('rows.page', { ...query, page: f.page });
  const rows = out.rows;
  const canDelete = key === 'all' && has('superadmin') && rows.length > 0;
  // The Super Admin can also approve directly: submitted entries, and open entries that already hold a figure.
  const direct = key === 'checking' || key === 'entry';
  const approvable = (r) => (key === 'final' ? r.status === 'PENDING_ADMIN' : key === 'checking' ? r.status === 'SUBMITTED' : EDITABLE.includes(r.status) && r.value !== null);
  const ready = (key === 'final' || direct) && has('superadmin') ? rows.filter(approvable) : [];
  const canMail = ['entry', 'submissions', 'checking', 'final'].includes(key);
  const pending = canMail ? (await api('mail.pending')).count : 0;
  const unlocks = key === 'final' && has('superadmin') ? (await api('rows.page', { scope: 'unlock', demo: state.demo })).rows : [];
  // The export covers every page of the current selection, not only the one shown.
  el.exportData = async () => [{ name: view.title, head: ['Plant', 'KPI code', 'KPI', 'Period', 'Due', 'Value', 'Unit', 'Target', 'Status', 'Log date', 'Supplier factor (tCO2e)', 'Supplier quantity', 'Supplier and document'],
    body: (await allRows(query)).map((r) => [r.plantName, r.kpiCode, r.kpiName, r.periodLabel, r.dueDate, r.value ?? '', r.unit, r.target ?? '', `${r.statusLabel}${r.overdue ? ' (overdue)' : ''}`, logDate(r.loggedAt), r.supplierFactor ?? '', r.supplierFactor == null ? '' : r.supplierQty ?? r.value, r.supplierRef || '']) }];
  const words = String(f.search || '').trim().toLowerCase();
  const stale = words && rows.some((r) => !`${r.kpiCode} ${r.kpiName}`.toLowerCase().includes(words));
  el.innerHTML = String(html`
    ${stale ? html`<div class="errors">Search needs the updated server. Run the Cloud Shell deploy command, then reload this page.</div>` : ''}
    ${unlocks.length ? html`<div class="card" style="margin-bottom:12px"><h2>Unlock requests (${unlocks.length})</h2>
      ${table(['Plant', 'KPI', 'Period', 'Requested by', 'Reason', ''], unlocks.map((r) => [r.plantName, html`<b>${r.kpiCode}</b> ${r.kpiName}`, r.periodLabel,
        `${r.unlockRequest.byName}, ${logDate(r.unlockRequest.at)}`, r.unlockRequest.reason, html`<button class="btn sm" data-open="${r.id}">Review</button>`]))}</div>` : ''}
    <form class="filters">
      ${select('year', 'Reporting year', yearOptions(), f.year, key === 'all' ? undefined : 'All years')}
      ${select('plantId', 'Plant', state.plants.filter((p) => !!p.isDemo === state.demo).map((p) => [p.id, p.name]), f.plantId, 'All plants')}
      ${select('status', 'Status', [...Object.entries(state.statusLabels), ['OVERDUE', 'Overdue']], f.status, 'All statuses')}
      ${onBehalf ? select('makerId', 'Maker', makers.map((x) => [x.id, `${x.employeeId} ${x.name}`]), f.makerId, 'All Makers') : ''}
      <label>Search KPI<input type="search" name="search" value="${f.search || ''}" placeholder="Type code or name" list="kpiList"></label>
      <datalist id="kpiList">${state.kpis.filter((k) => !!k.isDemo === state.demo).map((k) => html`<option value="${k.code} ${k.name}"></option>`)}</datalist>
    </form>
    ${canMail ? html`<div class="actions" style="margin:0 0 10px"><button type="button" class="btn" id="sendMail" ${pending ? '' : 'disabled'}>Send email notification${pending ? ` (${pending})` : ''}</button>
      <span class="note">${pending ? 'One consolidated email to the next level. If you do not press it, it goes within 2 hours.' : 'No new entries waiting to be emailed.'}</span></div>` : ''}
    <div class="card">${canDelete ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="pickAll">Select all ${rows.length} on this page</span></label>
      <button type="button" class="btn danger sm" id="deleteSelected" disabled>Delete selected</button></div>` : ''}${ready.length ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="approveAll">Select all ${ready.length} on this page</span></label>
      <button type="button" class="btn sm" id="approveSelected" disabled>Approve selected</button></div>` : ''}${table([...(canDelete || ready.length ? [''] : []), 'Plant', 'KPI', 'Period', 'Due', 'Value', 'Target', 'Status', 'Log date', ''],
    rows.map((r) => [...(canDelete ? [html`<input type="checkbox" data-pick="${r.id}" aria-label="Select ${r.kpiCode} ${r.periodLabel}">`] : []), ...(ready.length ? [approvable(r) ? html`<input type="checkbox" data-approve="${r.id}" aria-label="Select ${r.kpiCode} ${r.periodLabel}">` : ''] : []), r.plantName, html`<b>${r.kpiCode}</b> ${r.kpiName}`, r.periodLabel, r.dueDate, `${show(r.value)}${r.value === null ? '' : ` ${r.unit}`}`, show(r.target), statusPill(r), logDate(r.loggedAt) || '—',
      html`<button class="btn alt sm" data-open="${r.id}">${view.action || 'View'}</button>`]))}${pager(out)}</div>`);
  $('form', el).onchange = (e) => { if (e.target.name === 'search') return; Object.assign(f, formData(e.currentTarget), { page: 1 }); reload(); };
  bindSearch(el, f, reload);
  bindPager(el, f, reload);
  if (ready.length) bindBulkApprove(el, ready, reload, direct);
  const send = $('#sendMail', el);
  if (send) send.onclick = async () => {
    let out;
    if (!await run(send, async () => { out = await api('mail.send'); })) return;
    toast(out.failed ? 'The email could not be sent. It will be tried again automatically.' : out.emails ? `${out.emails} email(s) sent covering ${out.entries} update(s).` : 'No email sent: email is switched off, or there was nothing new.', !!out.failed);
    reload(true);
  };
  if (canDelete) bindBulkDelete(el, 'entries.delete', 'entry(ies) with their history and documents', reload);
  el.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openRecord(b.dataset.open, reload); });
}

// All pages of a list, for export.
export async function allRows(query) {
  const rows = [];
  for (let page = 1, pages = 1; page <= pages && rows.length < 20000; page++) {
    const out = await api('rows.page', { ...query, page, export: true });
    rows.push(...out.rows); pages = out.pages;
  }
  return rows;
}

// Date and time in India, e.g. 31/12/2026, 02:41 pm.
const logDate = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

export async function openRecord(id, reload) {
  const d = await run(null, () => api('rows.detail', { id }));
  if (!d) return;
  const { row: r, kpi } = d;
  const canEdit = EDITABLE.includes(r.status) && !!r.makerId && (has('superadmin') || (has('maker') && r.makerId === state.user.id));
  const canCheck = r.status === 'SUBMITTED' && (has('superadmin') || (has('checker') && r.checkerId === state.user.id));
  const canFinal = has('superadmin') && r.status === 'PENDING_ADMIN';
  const canDecideUnlock = has('superadmin') && r.status === 'APPROVED' && r.unlockPending;
  const canReopen = has('superadmin') && r.status === 'APPROVED' && !r.unlockPending;
  const myLocked = has('maker') && r.makerId === state.user.id && r.status === 'APPROVED';

  const field = () => {
    if (kpi.formula) return html`${kpi.inputs.map((i) => html`<label>${i.label}<input name="in_${i.key}" inputmode="decimal" value="${r.inputs[i.key] ?? ''}"></label>`)}
      <div class="wide note">Calculated as: ${kpi.formula}. Result: <b>${show(r.value)} ${kpi.unit}</b></div>`;
    if (kpi.valueType === 'boolean') return select('value', `${kpi.name}?`, [['Yes', 'Yes'], ['No', 'No']], r.value, 'Select');
    if (kpi.valueType === 'text') return html`<label class="wide">Details<textarea name="value" rows="4">${r.value}</textarea></label>`;
    const value = html`<label>Value (${kpi.unit})<input name="value" inputmode="decimal" value="${r.value ?? ''}"></label>`;
    if (d.averageFactor === null) return value;
    const own = typeof r.supplierFactor === 'number';
    return html`${value}
      ${select('basis', 'Emission factor to use', [['average', `Average: ${d.averageFactor} tCO2e per ${kpi.unit}`], ['supplier', "Supplier's own factor"]], own ? 'supplier' : 'average')}
      <label data-supplier>Supplier's factor (tCO2e per ${kpi.unit})<input name="supplierFactor" inputmode="decimal" value="${r.supplierFactor ?? ''}"></label>
      <label data-supplier>Quantity from this supplier (${kpi.unit})<input name="supplierQty" inputmode="decimal" value="${r.supplierQty ?? ''}" placeholder="Blank = the whole value"></label>
      <label class="wide" data-supplier>Supplier name and document<input name="supplierRef" maxlength="300" value="${r.supplierRef || ''}"></label>
      <div class="wide note" data-supplier>The supplier's factor replaces the average for this quantity. Any remaining quantity uses the average.${kpi.unit === 'MT' ? ' A figure in kg CO2e per kg is the same number as tCO2e per MT.' : ''}</div>`;
  };

  const panel = openDrawer(html`
    <h2>${r.kpiCode} — ${r.kpiName}</h2>
    <p>${statusPill(r)}</p>
    <p class="note">${r.plantName} · ${r.periodLabel} · Due ${r.dueDate} · Target ${show(r.target)} ${kpi.unit}<br>Maker: ${r.makerName} · Checker: ${r.checkerName}${r.enteredBy ? html`<br><b>Entered by ${r.enteredBy} on behalf of the Maker.</b>` : ''}${canEdit && r.makerId !== state.user.id ? html`<br><b>You are entering this on behalf of ${r.makerName}.</b>` : ''}${kpi.description ? html`<br>${kpi.description}` : ''}${!canEdit && r.loggedAt ? html`<br>Log date: ${logDate(r.loggedAt)}` : ''}</p>
    ${r.returnRemarks ? html`<div class="errors"><b>Returned for correction:</b> ${r.returnRemarks}</div>` : ''}
    ${canEdit ? html`<div class="form" style="margin-bottom:10px">${select('period', 'Data is being filled for', d.periods.map((p) => [p.id, `${p.label} — ${p.status}`]), id)}
      <label>Log date (recorded automatically)<input value="${logDate(r.loggedAt) || 'Recorded when you save'}" readonly></label></div>
      <form class="form" id="entry">${field()}<label class="wide">Remarks<textarea name="remarks" rows="2">${r.remarks}</textarea></label></form>`
      : html`<p style="font-size:22px;margin:6px 0"><b>${show(r.value)}</b> ${r.value === null ? '' : kpi.unit}</p>
        ${Object.entries(r.inputs || {}).map(([k, v]) => html`<div class="note">${kpi.inputs.find((i) => i.key === k)?.label || k}: ${show(v)}</div>`)}
        ${typeof r.supplierFactor === 'number' ? html`<div class="note"><b>Supplier's factor: ${r.supplierFactor} tCO2e per ${kpi.unit}</b> for ${r.supplierQty ?? r.value} ${kpi.unit} (${r.supplierRef})${d.averageFactor === null ? '' : `. Average: ${d.averageFactor}`}</div>` : ''}
        ${r.remarks ? html`<p>Maker remarks: ${r.remarks}</p>` : ''}`}
    <h2 style="margin-top:18px">Supporting documents ${kpi.evidenceRequired ? '(required)' : ''}</h2>
    ${table(['File', 'Size', ''], d.documents.map((doc) => [doc.current ? doc.name : `${doc.name} (earlier version)`, `${Math.ceil(doc.size / 1024)} KB`, html`<button class="btn alt sm" data-get="${doc.id}">Download</button> ${canEdit && doc.current ? html`<button class="btn alt sm" data-remove="${doc.id}">Remove</button>` : ''}`]), 'No documents attached.')}
    ${canEdit ? html`<input type="file" id="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx,.csv">
      <div class="actions"><button class="btn alt" data-do="save">Save draft</button><button class="btn" data-do="submit">Submit to Checker</button>${has('superadmin') ? html`<button class="btn ok" data-do="direct">Save and approve</button>` : ''}</div>
      <p class="note">After you submit, the entry is locked. You can edit it again only if it is returned.</p>` : ''}
    ${canCheck || canFinal ? html`<div class="form"><label class="wide">Remarks (required to return)<textarea id="remarks" rows="3"></textarea></label></div>
      <div class="actions"><button class="btn ok" data-do="approve">${canFinal ? 'Give final approval' : 'Approve'}</button><button class="btn danger" data-do="return">Return for correction</button></div>` : ''}
    ${myLocked ? (r.unlockPending ? html`<p class="note">Unlock requested on ${logDate(r.unlockRequest.at)}: ${r.unlockRequest.reason}. Waiting for the Super Admin.</p>`
      : html`<div class="form"><label class="wide">To correct this locked entry, give the reason<textarea id="why" rows="2"></textarea></label></div>
      <div class="actions"><button class="btn" data-do="ask">Request unlock</button></div>`) : ''}
    ${canDecideUnlock ? html`<div class="errors"><b>${r.unlockRequest.byName} asks to unlock:</b> ${r.unlockRequest.reason}</div>
      <div class="form"><label class="wide">Your remarks (required to reject)<textarea id="remarks" rows="2"></textarea></label></div>
      <div class="actions"><button class="btn ok" data-do="unlock">Unlock for editing</button><button class="btn danger" data-do="refuse">Reject request</button></div>` : ''}
    ${canReopen ? html`<div class="form"><label class="wide">Reason for correction<textarea id="remarks" rows="2"></textarea></label></div>
      <div class="actions"><button class="btn danger" data-do="reopen">Unlock for correction</button></div>
      <p class="note">The approved version is kept. The correction goes through Maker, Checker and Super Admin again.</p>` : ''}
    <h2 style="margin-top:20px">Approval history</h2>
    ${table(['When', 'Who', 'Action', 'Remarks'], d.history.map((h) => [new Date(h.timestamp).toLocaleString('en-IN'), h.userName, h.action.replace('-', ' '), h.remarks]), 'Not submitted yet.')}
    <h2 style="margin-top:20px">Submitted versions</h2>
    ${table(['Version', 'Value', 'Submitted by', 'When'], d.versions.map((v) => [v.version, show(v.value), v.submittedByName, new Date(v.submittedAt).toLocaleString('en-IN')]), 'None yet.')}`);

  let rev = r.rev;
  const month = $('[name=period]', panel);
  if (month) {
    let typed = false;
    $('#entry', panel).oninput = () => { typed = true; };
    month.onchange = () => {
      if (typed && !window.confirm('The figures you typed are not saved. Change the month anyway?')) { month.value = id; return; }
      openRecord(month.value, reload);
    };
  }
  const basis = $('[name=basis]', panel);
  const showSupplier = () => panel.querySelectorAll('[data-supplier]').forEach((x) => { x.style.display = basis.value === 'supplier' ? '' : 'none'; });
  if (basis) { basis.onchange = showSupplier; showSupplier(); }
  const values = () => {
    const raw = formData($('#entry', panel));
    const inputs = Object.fromEntries(Object.entries(raw).filter(([k]) => k.startsWith('in_')).map(([k, v]) => [k.slice(3), v]));
    const own = raw.basis === 'supplier';
    if (own && !String(raw.supplierFactor).trim()) throw new Error("Enter the supplier's factor, or choose the average.");
    const supplier = basis ? { supplierFactor: own ? raw.supplierFactor : '', supplierQty: own ? raw.supplierQty : '', supplierRef: own ? raw.supplierRef : '' } : {};
    return { id, rev, value: raw.value, inputs, remarks: raw.remarks, ...supplier };
  };
  const done = () => { closeDrawer(); reload(); };
  const actions = {
    save: async () => { await api('entry.save', values()); await openRecord(id, reload); reload(); },
    submit: async () => { rev = (await api('entry.save', values())).rev; await api('entry.submit', { id, rev }); done(); },
    approve: async () => { await api(canFinal ? 'final.decide' : 'check.decide', { id, rev, decision: 'approve', remarks: $('#remarks', panel).value }); done(); },
    return: async () => { await api(canFinal ? 'final.decide' : 'check.decide', { id, rev, decision: 'return', remarks: $('#remarks', panel).value }); done(); },
    direct: async () => { rev = (await api('entry.save', values())).rev; await api('entry.approve', { id, rev }); done(); },
    reopen: async () => { await api('final.reopen', { id, remarks: $('#remarks', panel).value }); done(); },
    ask: async () => { await api('unlock.request', { id, remarks: $('#why', panel).value }); done(); },
    unlock: async () => { await api('unlock.decide', { id, decision: 'approve', remarks: $('#remarks', panel).value }); done(); },
    refuse: async () => { await api('unlock.decide', { id, decision: 'reject', remarks: $('#remarks', panel).value }); done(); },
  };
  const message = { save: 'Draft saved.', submit: 'Submitted to Checker.', approve: 'Approved.', return: 'Returned for correction.', direct: 'Approved and locked.', reopen: 'Unlocked.', ask: 'Unlock request sent.', unlock: 'Unlocked. The Maker can now edit it.', refuse: 'Request rejected.' };
  panel.querySelectorAll('[data-do]').forEach((b) => { b.onclick = () => run(b, actions[b.dataset.do], message[b.dataset.do]); });
  panel.querySelectorAll('[data-get]').forEach((b) => { b.onclick = () => run(b, async () => download(await api('doc.download', { documentId: b.dataset.get }))); });
  panel.querySelectorAll('[data-remove]').forEach((b) => { b.onclick = () => run(b, async () => { await withProgress('Deleting the document', () => api('doc.remove', { id, documentId: b.dataset.remove })); await openRecord(id, reload); }); });
  const file = $('#file', panel);
  if (file) file.onchange = () => run(null, async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    if (chosen.size > state.system.maxFileMB * 1024 * 1024) { toast(`Files must be ${state.system.maxFileMB} MB or smaller.`, true); return; }
    await api('entry.save', values()); // keep typed figures while attaching
    await withProgress(`Uploading ${chosen.name}`, async () => api('doc.upload', { id, name: chosen.name, base64: await readBase64(chosen) }));
    toast('Document attached.');
    await openRecord(id, reload);
  });
}
