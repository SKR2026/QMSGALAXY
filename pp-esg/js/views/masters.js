// Plant, user, KPI and assignment management.
import { api } from '../backend.js';
import { bindBulkDelete, html, state, $, has, show, run, table, openDrawer, closeDrawer, formData, input, select, checks, statusPill, liveOrDemo, yearOptions, fiscalYear, toast } from '../ui.js';

const ROLE_LABEL = { superadmin: 'Super Admin', maker: 'Maker', checker: 'Checker', management: 'Management', plantadmin: 'Plant Admin' };
const yesNo = (v) => (v === false ? 'Inactive' : 'Active');
const plantName = (id) => state.plants.find((p) => p.id === id)?.name || '—';
const flag = (name, label, on) => html`<label class="checks"><span><input type="checkbox" name="${name}" data-bool ${on ? 'checked' : ''}>${label}</span></label>`;

function editor(title, fields, save, reload) {
  const panel = openDrawer(html`<h2>${title}</h2><form class="form">${fields}<div class="wide actions"><button class="btn">Save</button></div></form>`);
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
  const roleList = Object.entries(ROLE_LABEL).filter(([r]) => has('superadmin') || ['maker', 'checker'].includes(r));
  el.innerHTML = String(html`${header('Add user')}<div class="card">${has('superadmin') ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="pickAll">Select all</span></label>
      <button type="button" class="btn danger sm" id="deleteSelected" disabled>Delete selected</button></div>` : ''}${table([...(has('superadmin') ? [''] : []), 'Employee ID', 'Name', 'Email', 'Roles', 'Plants', 'Status', ''],
    users.map((u) => [...(has('superadmin') ? [u.id === state.user.id ? '' : html`<input type="checkbox" data-pick="${u.id}" aria-label="Select ${u.name}">`] : []), u.employeeId, u.name, u.email, u.roles.map((r) => ROLE_LABEL[r]).join(', '), u.plantIds.map(plantName).join(', '), yesNo(u.active),
      has('superadmin') || u.roles.every((r) => ['maker', 'checker'].includes(r))
        ? html`<button class="btn alt sm" data-edit="${u.id}">Edit</button> <button class="btn alt sm" data-reset="${u.id}">Reset password</button> ${has('superadmin') && u.id !== state.user.id ? html`<button class="btn danger sm" data-delete="${u.id}">Delete</button>` : ''}` : '']))}</div>`);
  if (has('superadmin')) bindBulkDelete(el, 'users.delete', 'user(s)', reload);
  el.querySelectorAll('[data-reset]').forEach((b) => { b.onclick = () => run(b, () => api('users.reset', { id: b.dataset.reset }), 'Password reset email sent.'); });
  bind(el, (id) => {
    const u = users.find((x) => x.id === id) || { active: true, roles: [], plantIds: [] };
    editor(id ? 'Edit user' : 'Add user', html`${input('employeeId', 'Employee ID', u.employeeId, 'required')}${input('name', 'Employee name', u.name, 'required')}
      ${input('email', 'Email ID', u.email, 'required type="email"')}${input('department', 'Department', u.department)}
      ${input('designation', 'Designation', u.designation)}${input('reportingManager', 'Reporting manager', u.reportingManager)}
      ${checks('roles', 'Roles', roleList, u.roles)}${checks('plantIds', 'Plants', liveOrDemo(state.plants).map((p) => [p.id, p.name]), u.plantIds)}
      ${flag('active', 'Active', u.active !== false)}${id ? '' : html`<div class="wide note">The user receives an email with a link to set their own password.</div>`}`,
      (v) => api('users.save', { ...v, id: id || undefined }), reload);
  });
}

export async function kpisView(el, reload) {
  const f = (state.filters.kpis ||= {});
  const kpis = liveOrDemo(state.kpis).filter((k) => !f.category || k.category === f.category);
  el.innerHTML = String(html`<div class="actions" style="margin:0 0 12px"><button class="btn" data-edit="">Add KPI</button>${state.demo ? '' : html`<button class="btn alt" id="library">Load standard KPI library</button>`}</div>
    <form class="filters">${select('category', 'ESG category', Object.entries(state.categories), f.category, 'All')}</form>
    <div class="card">${table(['Code', 'KPI', 'Category', 'Unit', 'Frequency', 'Target', 'Framework / BRSR', 'Status', ''],
      kpis.map((k) => [k.code, k.name, state.categories[k.category], k.unit, k.frequency, show(k.target), [k.framework, k.brsrRef].filter(Boolean).join(' · '), yesNo(k.active), html`<button class="btn alt sm" data-edit="${k.id}">Edit</button>`]),
      'No KPIs yet. Load the standard library or add your own.')}</div>`);
  $('form', el).onchange = (e) => { state.filters.kpis = formData(e.currentTarget); reload(); };
  const lib = $('#library', el);
  if (lib) lib.onclick = async () => { const r = await run(lib, () => api('kpis.library')); if (r) { toast(`${r.added} KPIs added.`); reload(true); } };
  bind(el, (id) => {
    const k = state.kpis.find((x) => x.id === id) || { active: true, mandatory: true, plantIds: [], inputs: [], category: 'E' };
    const list = (a) => a.map((v) => [v, v]);
    editor(id ? 'Edit KPI' : 'Add KPI', html`${input('code', 'KPI code', k.code, 'required')}${input('name', 'KPI name', k.name, 'required')}
      ${select('category', 'ESG category', Object.entries(state.categories), k.category)}${input('subcategory', 'Subcategory', k.subcategory)}
      <label class="wide">Description<textarea name="description" rows="2">${k.description}</textarea></label>
      ${input('unit', 'Measurement unit', k.unit, 'required')}${select('valueType', 'Value type', list(['number', 'percent', 'boolean', 'text']), k.valueType)}
      ${input('formula', 'Calculation formula (optional), e.g. recycled / generated * 100', k.formula)}
      ${input('inputLabels', 'Input names, e.g. recycled=Waste recycled; generated=Waste generated', (k.inputs || []).map((i) => `${i.key}=${i.label}`).join('; '))}
      ${select('frequency', 'Reporting frequency', list(['monthly', 'quarterly', 'halfyearly', 'annual', 'custom']), k.frequency)}
      ${input('target', 'Default target', k.target, 'inputmode="decimal"')}
      ${select('direction', 'Better when', [['higher', 'Higher is better'], ['lower', 'Lower is better']], k.direction)}
      ${select('aggregation', 'Consolidation across periods / plants', [['sum', 'Add up'], ['average', 'Average'], ['last', 'Latest value'], ['formula', 'Recalculate from inputs'], ['none', 'Do not consolidate']], k.aggregation, 'Automatic')}
      ${input('framework', 'Framework (Custom, BRSR, …)', k.framework || 'Custom')}${input('brsrRef', 'BRSR reference (mapping)', k.brsrRef)}${input('otherRefs', 'Other framework references', k.otherRefs)}
      ${checks('plantIds', 'Applicable plants (none ticked = all)', liveOrDemo(state.plants).map((p) => [p.id, p.name]), k.plantIds)}
      ${flag('mandatory', 'Mandatory', k.mandatory !== false)}${flag('evidenceRequired', 'Supporting document required', k.evidenceRequired)}${flag('active', 'Active', k.active !== false)}`,
      (v) => api('kpis.save', { ...v, id: id || undefined, inputs: v.inputLabels.split(';').map((p) => p.split('=')).filter((p) => p.length === 2).map(([key, label]) => ({ key: key.trim(), label: label.trim() })) }), reload);
  });
}

export async function assignView(el, reload) {
  const f = (state.filters.assign ||= { year: fiscalYear() });
  const [users, rows] = await Promise.all([api('users.list'), api('rows.list', { demo: state.demo, year: f.year, plantId: f.plantId })]);
  const people = (role, plantId) => liveOrDemo(users).filter((u) => u.active && u.roles.includes(role) && (!plantId || u.plantIds.includes(plantId))).map((u) => [u.id, u.name]);
  const plants = liveOrDemo(state.plants).filter((p) => p.active);
  el.innerHTML = String(html`
    <div class="actions" style="margin:0 0 12px"><button class="btn" id="new">Assign KPIs</button><button class="btn alt" id="move">Reassign a user's open work</button><a class="btn alt" href="./" data-view="bulk" style="text-decoration:none">Bulk upload</a></div>
    <form class="filters">${select('year', 'Reporting year', yearOptions(), f.year)}${select('plantId', 'Plant', plants.map((p) => [p.id, p.name]), f.plantId, 'All plants')}</form>
    <div class="card">${table(['Plant', 'KPI', 'Period', 'Maker', 'Checker', 'Due', 'Target', 'Status', ''], rows.map((r) => [r.plantName, `${r.kpiCode} ${r.kpiName}`, r.periodLabel, r.makerName, r.checkerName, r.dueDate, show(r.target), statusPill(r),
      r.status === 'APPROVED' ? '' : html`<button class="btn alt sm" data-edit="${r.id}">Change</button>${r.status === 'NOT_STARTED' ? html` <button class="btn alt sm" data-del="${r.id}">Remove</button>` : ''}`]))}</div>`);
  $('form', el).onchange = (e) => { state.filters.assign = formData(e.currentTarget); reload(); };
  el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (confirm('Remove this assignment?') && await run(b, () => api('assignments.delete', { id: b.dataset.del }), 'Removed.')) reload(); }; });
  bind(el, (id) => {
    const r = rows.find((x) => x.id === id);
    editor(`${r.kpiCode} · ${r.plantName} · ${r.periodLabel}`, html`${select('makerId', 'Maker', people('maker', r.plantId), r.makerId)}${select('checkerId', 'Checker', people('checker', r.plantId), r.checkerId)}
      ${input('dueDate', 'Due date', r.dueDate, 'type="date"')}${input('target', 'Target', r.target, 'inputmode="decimal"')}${input('remarks', 'Reason for change', '')}`,
      (v) => api('assignments.update', { ...v, id }), reload);
  });
  $('#move', el).onclick = () => {
    const all = liveOrDemo(users).map((u) => [u.id, `${u.name} (${u.roles.join(', ')})${u.active ? '' : ' — inactive'}`]);
    editor('Reassign open work', html`${select('fromUserId', 'From', all, '', 'Select')}${select('toUserId', 'To', all.filter((x) => !x[1].endsWith('inactive')), '', 'Select')}<div class="wide note">Approved records are not changed.</div>`,
      async (v) => { const out = await api('assignments.reassign', v); return { warning: out.skipped.length ? `${out.moved} moved, ${out.skipped.length} skipped. ${out.skipped[0]}` : '' }; }, reload);
  };
  $('#new', el).onclick = () => newAssignment(plants, people, reload);
}

function newAssignment(plants, people, reload) {
  const panel = openDrawer(html`<h2>Assign KPIs</h2><form class="form">
    ${select('plantId', 'Plant', plants.map((p) => [p.id, p.name]), '', 'Select')}
    ${select('category', 'ESG category', Object.entries(state.categories), '', 'All')}
    <div class="wide"><div class="note">KPIs (tick one or many)</div><div class="checks" id="kpis" style="max-height:220px;overflow:auto">Select a plant first.</div>
      <button type="button" class="link" id="all">Select all shown</button></div>
    <label>Maker<select name="makerId"></select></label><label>Checker<select name="checkerId"></select></label>
    ${input('periodKey', 'Reporting period: 2026-04, FY2026-Q1, FY2026-H1 or FY2026', new Date().toISOString().slice(0, 7), 'required')}
    ${state.periods.length ? select('custom', 'or a custom period', state.periods.map((p) => [p.id, p.name]), '', 'None') : ''}
    ${input('repeat', 'Number of consecutive periods', 1, 'type="number" min="1" max="24"')}
    ${input('dueDate', 'First due date', '', 'type="date" required')}
    ${input('target', 'Target (blank = KPI default)', '', 'inputmode="decimal"')}
    <div class="wide actions"><button class="btn">Assign</button></div></form>`);
  const form = $('form', panel);
  const refresh = () => {
    const { plantId, category } = form.elements;
    const kpis = liveOrDemo(state.kpis).filter((k) => k.active && (!category.value || k.category === category.value) && (!k.plantIds.length || k.plantIds.includes(plantId.value)));
    $('#kpis', panel).innerHTML = String(html`${plantId.value ? kpis.map((k) => html`<label style="width:100%"><input type="checkbox" name="kpiIds" value="${k.id}">${k.code} ${k.name}</label>`) : 'Select a plant first.'}`);
    for (const role of ['maker', 'checker']) form.elements[`${role}Id`].innerHTML = String(html`<option value="">Select</option>${people(role, plantId.value).map(([v, l]) => html`<option value="${v}">${l}</option>`)}`);
  };
  form.elements.plantId.onchange = refresh;
  form.elements.category.onchange = refresh;
  $('#all', panel).onclick = () => panel.querySelectorAll('[name=kpiIds]').forEach((c) => { c.checked = true; });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formData(form);
    const items = (v.kpiIds || []).map((kpiId) => ({ kpiId, plantId: v.plantId, makerId: v.makerId, checkerId: v.checkerId, periodKey: v.custom || v.periodKey, dueDate: v.dueDate, target: v.target }));
    const out = await run(e.submitter, () => api('assignments.create', { items, repeat: v.repeat }));
    if (out) { toast(`${out.count} assignment(s) created.`); closeDrawer(); reload(); }
  };
}
