// Plant, user, KPI and assignment management.
import { allRows } from './records.js';
import { api } from '../backend.js';
import { MENUS, menuOf, menusFor } from '../esg.js';
import { bindBulkDelete, html, state, $, has, show, run, table, openDrawer, closeDrawer, formData, input, select, options, checks, statusPill, liveOrDemo, yearOptions, fiscalYear, toast, pager, bindPager, bindSearch, withProgress } from '../ui.js';

const ROLE_LABEL = { superadmin: 'Super Admin', maker: 'Maker', checker: 'Checker', management: 'Management', plantadmin: 'Plant Admin', developer: 'Developer' };
const yesNo = (v) => (v === false ? 'Inactive' : 'Active');
const plantName = (id) => state.plants.find((p) => p.id === id)?.name || '—';
const flag = (name, label, on) => html`<label class="checks"><span><input type="checkbox" name="${name}" data-bool ${on ? 'checked' : ''}>${label}</span></label>`;

// big: a wide window with more columns, so that a long form fits without scrolling.
function editor(title, fields, save, reload, big = false) {
  const panel = openDrawer(html`<h2>${title}</h2><form class="form">${fields}<div class="wide actions"><button class="btn">Save</button></div></form>`);
  if (big) { const form = $('form', panel); form.classList.add('big'); form.parentElement.classList.add('big'); }
  $('form', panel).onsubmit = async (e) => {
    e.preventDefault();
    const out = await run(e.submitter, () => save(formData(e.target)), 'Saved.');
    if (out) { if (out.warning) toast(out.warning, true); closeDrawer(); await reload(true); }
  };
  return panel;
}
const bind = (el, fn) => el.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => fn(b.dataset.edit); });
const header = (label) => html`<div class="actions" style="margin:0 0 12px"><button class="btn" data-edit="">${label}</button></div>`;

export async function plantsView(el, reload) {
  const users = await api('users.list');
  const count = (id) => users.filter((u) => u.plantIds.includes(id)).length;
  el.innerHTML = String(html`${header('Add plant')}<div class="card">${table(['Code', 'Plant', 'Location', 'Plant Head', 'Users', 'Status', ''],
    liveOrDemo(state.plants).map((p) => [p.code, p.name, p.location, p.headName, count(p.id), yesNo(p.active), html`<button class="btn alt sm" data-edit="${p.id}">Edit</button>`]))}</div>`);
  bind(el, (id) => {
    const p = state.plants.find((x) => x.id === id) || { active: true };
    editor(id ? 'Edit plant' : 'Add plant', html`<div class="wide note">${id ? `Plant ID: ${id}` : 'A unique Plant ID is generated automatically.'}</div>
      ${input('name', 'Plant name', p.name, 'required')}${input('code', 'Plant code', p.code, 'required')}
      ${input('location', 'Location', p.location, 'required')}${input('headName', 'Plant head', p.headName)}${flag('active', 'Active', p.active !== false)}`,
      (v) => api('plants.save', { ...v, id: id || undefined }), reload);
  });
}

export async function usersView(el, reload) {
  const users = (await api('users.list')).filter((u) => u.roles.includes('superadmin') || !!u.isDemo === state.demo);
  // Others are not told who the Developer is: the server marks that account only as "locked".
  const developer = users.find((u) => u.locked || u.roles.includes('developer'));
  // Developer is offered only while there is no such account, or on that account itself.
  const roleList = (u) => Object.entries(ROLE_LABEL).filter(([r]) => (r === 'developer' ? has('superadmin') && (!developer || (has('developer') && developer.id === u.id)) : has('superadmin') || ['maker', 'checker'].includes(r)));
  const locked = (u) => u.locked || (u.roles.includes('developer') && !has('developer'));
  el.innerHTML = String(html`<div class="actions" style="margin:0 0 12px"><button class="btn" data-edit="">Add user</button>${has('superadmin') ? html`<button type="button" class="btn alt" id="transfer">Transfer KPIs by user ID</button>` : ''}</div><div class="card">${has('superadmin') ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="pickAll">Select all</span></label>
      <button type="button" class="btn danger sm" id="deleteSelected" disabled>Delete selected</button></div>` : ''}${table([...(has('superadmin') ? [''] : []), 'Employee ID', 'Name', 'Email', 'Roles', 'Plants', 'Status', ''],
    users.map((u) => [...(has('superadmin') ? [u.id === state.user.id || u.locked || u.roles.includes('developer') ? '' : html`<input type="checkbox" data-pick="${u.id}" aria-label="Select ${u.name}">`] : []), u.employeeId, u.name, u.email, u.roles.map((r) => ROLE_LABEL[r]).join(', '), u.plantIds.map(plantName).join(', '), yesNo(u.active),
      locked(u) ? '' : has('superadmin') || u.roles.every((r) => ['maker', 'checker'].includes(r))
        ? html`<button class="btn alt sm" data-edit="${u.id}">Edit</button> <button class="btn alt sm" data-reset="${u.id}">Reset password</button> ${has('superadmin') && u.id !== state.user.id && !u.roles.includes('developer') ? html`<button class="btn danger sm" data-delete="${u.id}">Delete</button>` : ''}` : '']))}</div>`);
  if (has('superadmin')) {
    bindBulkDelete(el, 'users.delete', 'user(s)', reload);
    $('#transfer', el).onclick = () => transferDrawer(reload);
  }
  el.querySelectorAll('[data-reset]').forEach((b) => { b.onclick = () => run(b, () => api('users.reset', { id: b.dataset.reset }), 'Password reset email sent.'); });
  bind(el, (id) => {
    const u = users.find((x) => x.id === id) || { active: true, roles: [], plantIds: [] };
    editor(id ? 'Edit user' : 'Add user', html`${input('employeeId', 'Employee ID', u.employeeId, 'required')}${input('name', 'Employee name', u.name, 'required')}
      ${input('email', 'Email ID', u.email, 'required type="email"')}${input('department', 'Department', u.department)}
      ${input('designation', 'Designation', u.designation)}${input('reportingManager', 'Reporting manager', u.reportingManager)}
      ${checks('roles', 'Roles', roleList(u), u.roles)}${checks('plantIds', 'Plants', liveOrDemo(state.plants).map((p) => [p.id, p.name]), u.plantIds)}
      ${flag('active', 'Active', u.active !== false)}${id ? '' : html`<div class="wide note">The user receives an email with a link to set their own password.</div>`}`,
      (v) => api('users.save', { ...v, id: id || undefined }), reload, true);
  });
}

export async function kpisView(el, reload) {
  const f = (state.filters.kpis ||= {});
  const words = String(f.search || '').trim().toLowerCase();
  const kpis = liveOrDemo(state.kpis).filter((k) => (!f.category || k.category === f.category)
    && (!words || `${k.code} ${k.name} ${menuOf(k)}`.toLowerCase().includes(words) || `${k.code} ${k.name}`.toLowerCase() === words));
  el.innerHTML = String(html`<div class="actions" style="margin:0 0 12px"><button class="btn" data-edit="">Add KPI</button>${state.demo ? '' : html`<button class="btn alt" id="library">Load standard KPI library</button><button class="btn alt" id="graphs">Load ESG graph-list KPIs</button>`}</div>
    <form class="filters">${select('category', 'ESG category', Object.entries(state.categories), f.category, 'All')}
      <label>Search KPI<input type="search" name="search" value="${f.search || ''}" placeholder="Type code, name or sub-menu"></label></form>
    <div class="card">${has('superadmin') && kpis.length ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="pickAll">Select all ${kpis.length}</span></label>
      <button type="button" class="btn danger sm" id="deleteSelected" disabled>Delete selected</button></div>` : ''}${table([...(has('superadmin') ? [''] : []), 'Code', 'KPI', 'Category', 'Sub-menu', 'Unit', 'Frequency', 'Target', 'Framework / BRSR', 'Status', ''],
      kpis.map((k) => [...(has('superadmin') ? [html`<input type="checkbox" data-pick="${k.id}" aria-label="Select ${k.code}">`] : []), k.code, k.name, state.categories[k.category], menuOf(k), k.unit, k.frequency, show(k.target), [k.framework, k.brsrRef].filter(Boolean).join(' · '), yesNo(k.active), html`<button class="btn alt sm" data-edit="${k.id}">Edit</button>${has('superadmin') ? html` <button class="btn danger sm" data-delete="${k.id}">Delete</button>` : ''}`]),
      words ? 'No KPI matches this search.' : 'No KPIs yet. Load the standard library or add your own.')}</div>`);
  $('form', el).onchange = (e) => { if (e.target.name === 'search') return; Object.assign(f, formData(e.currentTarget)); reload(); };
  bindSearch(el, f, reload);
  if (has('superadmin') && kpis.length) bindBulkDelete(el, 'kpis.delete', 'KPI(s)', reload);
  const lib = $('#library', el);
  const load = (button, set) => { if (button) button.onclick = async () => { const r = await run(button, () => api('kpis.library', { set })); if (r) { toast(`${r.added} KPIs added.`); reload(true); } }; };
  load(lib, 'standard');
  load($('#graphs', el), 'graphs');
  bind(el, (id) => {
    const k = state.kpis.find((x) => x.id === id) || { active: true, mandatory: true, plantIds: [], inputs: [], category: 'E' };
    const list = (a) => a.map((v) => [v, v]);
    const panel = editor(id ? 'Edit KPI' : 'Add KPI', html`${input('code', 'KPI code', k.code, 'required')}${input('name', 'KPI name', k.name, 'required')}
      ${select('category', 'ESG category', Object.entries(state.categories), k.category)}${input('subcategory', 'Sub-menu (pick or type a new one)', k.subcategory, 'list="menus"')}<datalist id="menus"></datalist>
      ${input('charts', 'Pie chart (optional), e.g. Waste by type=Plastic', (k.charts || []).map((c) => `${c.group}=${c.part}`).join('; '))}
      <label class="span2">Description<textarea name="description" rows="1">${k.description}</textarea></label>
      <label>Measurement unit<select name="unit" required>${options(state.units.map((x) => [x, x]), state.units.find((x) => x.toLowerCase() === String(k.unit || '').toLowerCase()), 'Choose a unit')}</select></label>${select('valueType', 'Value type', list(['number', 'percent', 'boolean', 'text']), k.valueType)}
      ${input('formula', 'Calculation formula (optional), e.g. recycled / generated * 100', k.formula)}
      ${input('inputLabels', 'Input names, e.g. recycled=Waste recycled; generated=Waste generated', (k.inputs || []).map((i) => `${i.key}=${i.label}`).join('; '))}
      ${select('frequency', 'Reporting frequency', list(['monthly', 'quarterly', 'halfyearly', 'annual', 'custom']), k.frequency)}
      ${input('target', 'Default target', k.target, 'inputmode="decimal"')}
      ${select('direction', 'Better when', [['higher', 'Higher is better'], ['lower', 'Lower is better']], k.direction)}
      ${select('aggregation', 'Consolidation across periods / plants', [['sum', 'Add up'], ['average', 'Average'], ['first', 'Earliest value'], ['last', 'Latest value'], ['formula', 'Recalculate from inputs'], ['none', 'Do not consolidate']], k.aggregation, 'Automatic')}
      ${input('framework', 'Framework (Custom, BRSR, …)', k.framework || 'Custom')}${input('brsrRef', 'BRSR reference (mapping)', k.brsrRef)}${input('otherRefs', 'Other framework references', k.otherRefs)}
      ${checks('plantIds', 'Applicable plants (none ticked = all)', liveOrDemo(state.plants).map((p) => [p.id, p.name]), k.plantIds)}
      <div class="wide checks">${flag('mandatory', 'Mandatory', k.mandatory !== false)}${flag('evidenceRequired', 'Supporting document required', k.evidenceRequired)}${flag('active', 'Active', k.active !== false)}</div>`,
      (v) => {
        const pairs = (text) => text.split(';').map((p) => p.split('=').map((x) => x.trim())).filter((p) => p.length === 2);
        return api('kpis.save', { ...v, id: id || undefined, inputs: pairs(v.inputLabels).map(([key, label]) => ({ key, label })), charts: pairs(v.charts).map(([group, part]) => ({ group, part })) });
      }, reload, true);
    const category = $('[name=category]', panel);
    const suggest = () => { $('#menus', panel).innerHTML = String(html`${(MENUS[category.value] ? menusFor(category.value, liveOrDemo(state.kpis)) : []).map((m) => html`<option value="${m}"></option>`)}`); };
    category.onchange = suggest;
    suggest();
  });
}

const FREQUENCY = { monthly: 'Monthly', quarterly: 'Quarterly', halfyearly: 'Half-yearly', annual: 'Yearly' };

export async function assignView(el, reload) {
  const f = (state.filters.assign ||= { year: fiscalYear() });
  const [users, out, schedules] = await Promise.all([api('users.list'), api('rows.page', { demo: state.demo, year: f.year, plantId: f.plantId, page: f.page }),
    api('schedules.list', { demo: state.demo, plantId: f.plantId })]);
  const nameOf = (list, id) => list.find((x) => x.id === id)?.name || '—';
  const kpiOf = (id) => { const k = state.kpis.find((x) => x.id === id); return k ? `${k.code} ${k.name}` : id; };
  const rows = out.rows;
  const removable = rows.filter((r) => r.status === 'NOT_STARTED');
  const people = (role, plantId) => liveOrDemo(users).filter((u) => u.active && u.roles.includes(role) && (!plantId || u.plantIds.includes(plantId))).map((u) => [u.id, u.name]);
  const plants = liveOrDemo(state.plants).filter((p) => p.active);
  el.innerHTML = String(html`
    <div class="actions" style="margin:0 0 12px"><button class="btn" id="new">Assign KPIs</button><button class="btn alt" id="move">Transfer KPIs by user ID</button><a class="btn alt" href="./" data-view="bulk" style="text-decoration:none">Bulk upload</a></div>
    <form class="filters">${select('year', 'Reporting year', yearOptions(), f.year)}${select('plantId', 'Plant', plants.map((p) => [p.id, p.name]), f.plantId, 'All plants')}</form>
        <details class="card"><summary><b>Recurring assignments (${schedules.length})</b></summary><p class="note">Each new period opens by itself on its first day. Stop ends future periods; entries already opened stay.</p>
      ${schedules.length ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="stopAll">Select all ${schedules.length}</span></label>
      <button type="button" class="btn danger sm" id="stopSelected" disabled>Delete selected</button></div>` : ''}${table(['', 'Plant', 'KPI', 'Frequency', 'Maker', 'Checker', 'Next period', ''], schedules.map((s) => [html`<input type="checkbox" data-sched="${s.id}" aria-label="Select recurring assignment">`, nameOf(state.plants, s.plantId), kpiOf(s.kpiId), FREQUENCY[s.frequency], nameOf(users, s.makerId), nameOf(users, s.checkerId),
        s.problem ? html`${s.nextLabel}<div class="errors">Waiting: ${s.problem}</div>` : s.nextLabel, html`<button class="btn alt sm" data-stop="${s.id}">Stop</button>`]), 'None yet. Use Assign KPIs.')}</details>
    <div class="card">${removable.length ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="pickAll">Select all ${removable.length} not started on this page</span></label>
      <button type="button" class="btn danger sm" id="deleteSelected" disabled>Delete selected</button></div>` : ''}${table(['', 'Plant', 'KPI', 'Period', 'Maker', 'Checker', 'Due', 'Target', 'Status', ''], rows.map((r) => [r.status === 'NOT_STARTED' ? html`<input type="checkbox" data-pick="${r.id}" aria-label="Select ${r.kpiCode} ${r.periodLabel}">` : '', r.plantName, `${r.kpiCode} ${r.kpiName}`, r.periodLabel, r.makerName, r.checkerName, r.dueDate, show(r.target), statusPill(r),
      r.status === 'APPROVED' ? '' : html`<button class="btn alt sm" data-edit="${r.id}">Change</button>${r.status === 'NOT_STARTED' ? html` <button class="btn alt sm" data-del="${r.id}">Remove</button>` : ''}`]))}${pager(out)}</div>`);
  if (removable.length) bindBulkDelete(el, 'assignments.bulkDelete', 'assignment(s)', reload);
  const ticks = [...el.querySelectorAll('[data-sched]')], stopSelected = $('#stopSelected', el);
  if (stopSelected) {
    const update = () => { const n = ticks.filter((x) => x.checked).length; stopSelected.disabled = !n; stopSelected.textContent = n ? `Delete selected (${n})` : 'Delete selected'; };
    $('#stopAll', el).onchange = (e) => { ticks.forEach((x) => { x.checked = e.target.checked; }); update(); };
    ticks.forEach((x) => { x.onchange = update; });
    stopSelected.onclick = async () => {
      const ids = ticks.filter((x) => x.checked).map((x) => x.dataset.sched);
      if (!confirm(`Delete ${ids.length} recurring assignment(s)? No new periods will open for them. Entries already opened stay.`)) return;
      if (await run(stopSelected, () => withProgress('Deleting', async (bar) => { for (const [i, id] of ids.entries()) { bar.set(i, ids.length); await api('schedules.stop', { id }); } bar.set(ids.length, ids.length); }), `${ids.length} deleted.`)) reload();
    };
  }
  el.querySelectorAll('[data-stop]').forEach((b) => { b.onclick = async () => { if (confirm('Stop opening new periods for this KPI?') && await run(b, () => withProgress('Deleting', () => api('schedules.stop', { id: b.dataset.stop })), 'Stopped.')) reload(); }; });
  el.exportData = async () => [
    { name: 'Assignments', head: ['Plant', 'KPI code', 'KPI', 'Period', 'Maker', 'Checker', 'Due', 'Target', 'Status'],
      body: (await allRows({ demo: state.demo, year: f.year, plantId: f.plantId })).map((r) => [r.plantName, r.kpiCode, r.kpiName, r.periodLabel, r.makerName, r.checkerName, r.dueDate, r.target ?? '', r.statusLabel]) },
    { name: 'Recurring assignments', head: ['Plant', 'KPI', 'Frequency', 'Maker', 'Checker', 'Next period'],
      body: schedules.map((s) => [nameOf(state.plants, s.plantId), kpiOf(s.kpiId), FREQUENCY[s.frequency], nameOf(users, s.makerId), nameOf(users, s.checkerId), s.nextLabel]) },
  ];
  $('form', el).onchange = (e) => { state.filters.assign = formData(e.currentTarget); reload(); };
  bindPager(el, f, reload);
  el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (confirm('Remove this assignment?') && await run(b, () => withProgress('Deleting', () => api('assignments.delete', { id: b.dataset.del })), 'Removed.')) reload(); }; });
  bind(el, (id) => {
    const r = rows.find((x) => x.id === id);
    editor(`${r.kpiCode} · ${r.plantName} · ${r.periodLabel}`, html`${select('makerId', 'Maker', people('maker', r.plantId), r.makerId)}${select('checkerId', 'Checker', people('checker', r.plantId), r.checkerId)}
      ${input('dueDate', 'Due date', r.dueDate, 'type="date"')}${input('target', 'Target', r.target, 'inputmode="decimal"')}${input('remarks', 'Reason for change', '')}`,
      (v) => api('assignments.update', { ...v, id }), reload);
  });
  $('#move', el).onclick = () => transferDrawer(reload);
  $('#new', el).onclick = () => newAssignment(plants, people, reload);
}

// Staff replacement: type the old and new user ID, check, then confirm.
function transferDrawer(reload) {
  const panel = openDrawer(html`<h2>Transfer KPIs to another user</h2><form class="form">
    ${input('fromId', 'Old user ID (Employee ID)', '', 'required autocomplete="off"')}${input('toId', 'New user ID (Employee ID)', '', 'required autocomplete="off"')}
    <label class="checks wide"><span><input type="checkbox" name="deactivate" data-bool>Also deactivate the old user's login</span></label>
    <div class="wide actions"><button class="btn">Check</button></div></form><div id="preview"></div>`);
  const form = $('form', panel), box = $('#preview', panel);
  form.oninput = () => { box.innerHTML = ''; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formData(form);
    const p = await run(e.submitter, () => api('assignments.transfer', { ...v, dryRun: true }));
    if (!p) return;
    const grants = [...p.addRoles.map((r) => `${ROLE_LABEL[r]} role`), ...p.addPlants.map((n) => `access to ${n}`)];
    box.innerHTML = String(html`<div class="card" style="margin-top:14px"><p><b>${p.from.name}</b> (${p.from.employeeId}) → <b>${p.to.name}</b> (${p.to.employeeId})</p>
      <p>${p.total} open KPI record(s) will move: ${p.asMaker} as Maker, ${p.asChecker} as Checker.</p>
      ${p.recurring ? html`<p>${p.recurring} recurring assignment(s) will also move, for all future periods.</p>` : ''}
      ${grants.length ? html`<p>${p.to.name} will also be given: <b>${grants.join(', ')}</b>.</p>` : ''}
      ${p.skipped.length ? html`<div class="errors"><b>${p.skipped.length} will stay with ${p.from.name}:</b>${p.skipped.slice(0, 10).map((s) => html`<div>${s}</div>`)}</div>` : ''}
      <p class="note">Finally approved records keep the name of the person who did the work.</p>
      <div class="actions"><button type="button" class="btn ok" id="confirm">Confirm transfer</button></div></div>`);
    $('#confirm', box).onclick = async (ev) => {
      const out = await run(ev.target, () => api('assignments.transfer', v));
      if (out) { toast(`${out.moved} KPI record(s) transferred to ${out.to.name}.`); closeDrawer(); await reload(true); }
    };
  };
}

async function newAssignment(plants, people, reload) {
  // Totals the app calculates from saved conversion factors are left out of the list.
  const { calculated = [] } = await api('factors.list');
  const skipped = liveOrDemo(state.kpis).filter((k) => calculated.includes(k.id));
  const panel = openDrawer(html`<h2>Assign KPIs</h2><form class="form">
    ${select('plantId', 'Plant', plants.map((p) => [p.id, p.name]), '', 'Select')}
    ${select('category', 'ESG category', Object.entries(state.categories), '', 'All')}<label>Sub-menu<select name="menu"></select></label>
    <div class="wide"><div class="note">KPIs (tick one or many)</div><div class="checks" id="kpis" style="max-height:220px;overflow:auto">Select a plant first.</div>
      <button type="button" class="link" id="all">Select all shown</button>
      ${skipped.length ? html`<div class="note">Not listed, because the app calculates them from your conversion factors: ${skipped.map((k) => k.code).join(', ')}.</div>` : ''}</div>
    <label>Maker<select name="makerId"></select></label><label>Checker<select name="checkerId"></select></label>
    ${select('frequency', 'Frequency', Object.entries(FREQUENCY), 'monthly')}
    ${input('startMonth', 'Start from', new Date().toISOString().slice(0, 7), 'type="month" required')}
    ${input('dueDay', 'Due on this day of the month after the period', 10, 'type="number" min="1" max="28" required')}
    ${input('target', 'Target (blank = KPI default)', '', 'inputmode="decimal"')}
    <div class="wide actions"><button class="btn">Assign</button></div></form>`);
  const form = $('form', panel);
  const refresh = () => {
    const { plantId, category, menu } = form.elements;
    const usable = liveOrDemo(state.kpis).filter((k) => k.active && !calculated.includes(k.id) && (!category.value || k.category === category.value) && (!k.plantIds.length || k.plantIds.includes(plantId.value)));
    const menus = [...new Set(usable.map(menuOf))].sort(), chosen = menus.includes(menu.value) ? menu.value : '';
    menu.innerHTML = String(html`<option value="">All</option>${menus.map((m) => html`<option value="${m}" ${m === chosen ? 'selected' : ''}>${m}</option>`)}`);
    const kpis = usable.filter((k) => !chosen || menuOf(k) === chosen);
    $('#kpis', panel).innerHTML = String(html`${plantId.value ? kpis.map((k) => html`<label style="width:100%"><input type="checkbox" name="kpiIds" value="${k.id}">${k.code} ${k.name}</label>`) : 'Select a plant first.'}`);
    for (const role of ['maker', 'checker']) form.elements[`${role}Id`].innerHTML = String(html`<option value="">Select</option>${people(role, plantId.value).map(([v, l]) => html`<option value="${v}">${l}</option>`)}`);
  };
  form.elements.plantId.onchange = refresh;
  form.elements.category.onchange = refresh;
  form.elements.menu.onchange = refresh;
  refresh();
  $('#all', panel).onclick = () => panel.querySelectorAll('[name=kpiIds]').forEach((c) => { c.checked = true; });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formData(form);
    const items = (v.kpiIds || []).map((kpiId) => ({ kpiId, plantId: v.plantId, makerId: v.makerId, checkerId: v.checkerId, target: v.target }));
    const out = await run(e.submitter, () => api('schedules.create', { items, frequency: v.frequency, startMonth: v.startMonth, dueDay: v.dueDay }));
    if (out) { toast(`${out.schedules} KPI(s) assigned. ${out.count ? `${out.count} entry(ies) opened now.` : 'The current period is already assigned, so the next one will open by itself.'}`); closeDrawer(); reload(); }
  };
}
