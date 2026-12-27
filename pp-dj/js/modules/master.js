// Master Settings (Super Admin): plants, departments, sections, designations, categories, modules, scales, system settings
import { crudPage, plantField, plantCol } from '../crud.js';
import { state, ref, opts, nm, plantOpts, plantName, competencyScale, isSuper } from '../state.js';
import { loadRef, list, general, save, getOne, log } from '../data.js';
import { GROUPS, AUDIENCE, ATTEMPTS, ATTEMPT_TEXT, groupOf, attemptEvery } from '../lib/qualify.js';
import { ci, yn, numOr, plantOf, byName } from '../bulk.js';
import { logoFromFile, setCachedLogo, applyLogo } from '../brand.js';
import { demoPanel } from '../lib/demopanel.js';
import { resetPanel } from '../lib/resetpanel.js';
import { db, doc, setDoc, getDoc, serverTimestamp } from '../fb.js';
import { $, esc, toast, badge, openModal, confirmBox } from '../ui.js';
import { DEFAULT_COMPANY } from '../certpdf.js';

const A = { v: 'ALL', l: 'All Plants (Corporate)' };
const plantSel = () => ({ key: 'plantId', label: 'Plant', type: 'select', required: true, options: () => plantOpts(true) });
const deptLabel = d => `${d.name}${d.plantId === 'ALL' ? '' : ' – ' + plantName(d.plantId)}`;
const deptOpts = v => ref.departments.filter(d => !v?.plantId || v.plantId === 'ALL' || d.plantId === v.plantId || d.plantId === 'ALL').map(d => ({ v: d.id, l: deptLabel(d) }));
const activeCol = { label: 'Status', render: r => badge(r.active === false ? 'Inactive' : 'Active'), exp: r => r.active === false ? 'Inactive' : 'Active' };
const pcol = { label: 'Plant', render: r => esc(plantName(r.plantId)), exp: r => plantName(r.plantId) };
const act = { key: 'active', label: 'Active', type: 'checkbox', default: true, col: 3 };
const masterTab = (type, title, extra = []) => ({
  id: type, label: title,
  cfg: () => ({
    collection: 'masters', title, single: title, cons: [], exportName: type, write: true, bulk: BULK.master(type, extra.some(e => e.key === 'days'), extra.some(e => e.key === 'group')), afterBulk: reloadRef,
    load: async () => ref.masters.filter(m => m.type === type).map(m => (type === 'employeeCategory' ? { ...m, group: groupOf(m.name, ref.masters, general().operatorKeyword), attemptEvery: m.attemptEvery || 'auto' } : m)),
    defaults: type === 'employeeCategory' ? { active: true, attemptEvery: 'auto' } : undefined,
    fields: [{ key: 'name', label: 'Name', required: true }, ...extra, act],
    columns: [{ key: 'name', label: 'Name' }, ...extra.map(e => ({ key: e.key, label: e.label, render: e.render, exp: e.render })), activeCol],
    beforeSave: d => ({ ...d, type, plantId: 'ALL' }), afterSave: reloadRef
  })
});
async function reloadRef() { await loadRef(); }


// ---------- bulk-upload definitions (Excel template → validated rows → batch write) ----------
/** row(r) → { label, data, errs } ; key(data) identifies duplicates (against existing rows and inside the file) */
const mkBulk = (col, head, sample, row, key, optionalCols = []) => ({
  name: col, head, sample, optionalCols,
  parse: (rows, existing) => {
    const seen = new Set(existing.map(key));
    return rows.map(r => {
      const { label, data, errs = [] } = row(r); const e = [...errs];
      if (data && !e.length) { const k = key(data); if (seen.has(k)) e.push('Already exists / duplicate in file'); else seen.add(k); }
      return { label: label || '(blank)', errs: e, op: e.length ? null : { col, data } };
    });
  }
});
const T = (r, k) => String(r[k] ?? '').trim();
/** department by department (common topics first), then stage / step ascending */
const byDeptOrder = (a, b) => {
  const name = (col, id) => ref.byId[col]?.[id]?.name || '';
  return name('departments', a.departmentId).localeCompare(name('departments', b.departmentId)) || name('sections', a.sectionId).localeCompare(name('sections', b.sectionId))
    || (a.stage || 'S9').localeCompare(b.stage || 'S9') || (Number(a.step) || 999) - (Number(b.step) || 999) || String(a.name).localeCompare(String(b.name));
};
export const BULK = {
  plants: () => { const b = mkBulk('plants', ['Plant Name', 'Plant Code', 'Location'], [['Pune Plant', 'P1', 'Pune']], r => { const name = T(r, 'Plant Name'), code = T(r, 'Plant Code').toUpperCase(), errs = []; if (!name) errs.push('Plant name missing'); if (!code) errs.push('Plant code missing'); return { label: name, errs, data: { name, code, location: T(r, 'Location'), active: true } }; }, d => d.code.toLowerCase(), ['Location']); return b; },
  departments: () => mkBulk('departments', ['Plant', 'Department', 'Code'], [['ALL', 'Assembly', 'ASM']], r => { const pl = plantOf(r, { allowAll: true }), name = T(r, 'Department'), errs = []; if (pl.err) errs.push(pl.err); if (!name) errs.push('Department missing'); return { label: name, errs, data: { plantId: pl.id, name, code: T(r, 'Code'), active: true } }; }, d => `${d.plantId}|${d.name.toLowerCase()}`, ['Code']),
  sections: () => mkBulk('sections', ['Plant', 'Department', 'Section'], [['ALL', 'Assembly', 'Line 1']], r => { const pl = plantOf(r, { allowAll: true }), name = T(r, 'Section'), errs = []; if (pl.err) errs.push(pl.err); if (!name) errs.push('Section missing'); const dep = byName('departments', T(r, 'Department'), pl.id); if (!dep) errs.push('Department not found'); return { label: name, errs, data: { plantId: pl.id, departmentId: dep?.id || '', name, active: true } }; }, d => `${d.plantId}|${d.departmentId}|${d.name.toLowerCase()}`),
  designations: () => mkBulk('designations', ['Plant', 'Designation'], [['ALL', 'Operator']], r => { const pl = plantOf(r, { allowAll: true }), name = T(r, 'Designation'), errs = []; if (pl.err) errs.push(pl.err); if (!name) errs.push('Designation missing'); return { label: name, errs, data: { plantId: pl.id, name, active: true } }; }, d => `${d.plantId}|${d.name.toLowerCase()}`),
  master: (type, extra, grouped) => mkBulk('masters', extra ? ['Name', 'Interval (days)'] : grouped ? ['Name', 'Assessment Group', 'Attempts Allowed'] : ['Name'], [extra ? ['Monthly', 30] : grouped ? ['Associates', 'Associate', 'Once a day'] : ['Sample']], r => { const name = T(r, 'Name'), errs = [], data = { type, plantId: 'ALL', name, active: true }; if (!name) errs.push('Name missing'); if (grouped) { const g = GROUPS.find(x => ci(x.v, T(r, 'Assessment Group'))); if (!g) errs.push('Assessment Group must be Associate or STAMAN'); else data.group = g.v; const f = T(r, 'Attempts Allowed'), o = f && Object.entries(ATTEMPT_TEXT).find(([, l]) => ci(l, f)); if (f && !o) errs.push('Attempts Allowed must be: ' + Object.values(ATTEMPT_TEXT).join(', ')); else data.attemptEvery = o ? o[0] : 'auto'; } if (extra) { const d = numOr(r['Interval (days)'], NaN); if (!(d > 0)) errs.push('Interval (days) must be a positive number'); data.days = d; } return { label: name, errs, data }; }, d => d.name.toLowerCase(), grouped ? ['Attempts Allowed'] : []),
  trainingCategories: () => mkBulk('trainingCategories', ['Plant', 'Category', 'Applicability', 'Description'], [['ALL', 'Safety Training', 'Both', '']], r => { const pl = plantOf(r, { allowAll: true }), name = T(r, 'Category'), errs = [], kind = ['New Joiner', 'Existing Employee', 'Both'].find(k => ci(k, T(r, 'Applicability') || 'Existing Employee')); if (pl.err) errs.push(pl.err); if (!name) errs.push('Category missing'); if (!kind) errs.push('Applicability must be New Joiner, Existing Employee or Both'); return { label: name, errs, data: { plantId: pl.id, name, kind, description: T(r, 'Description'), active: true } }; }, d => `${d.plantId}|${d.name.toLowerCase()}`, ['Description']),
  trainingModules: () => mkBulk('trainingModules', ['Plant', 'Module Name', 'Training Category', 'Department', 'Section', 'Applies To', 'Auto-assign to new joiners', 'Stage', 'Step No.', 'Due within (days of joining)', 'Duration (hrs)', 'Pass %', 'Max attempts', 'Assessment required', 'Refresher every (days)', 'Issue certificate', 'Description'],
    [['ALL', 'Fire safety', 'Safety Training', '', '', 'Both', 'Yes', 'S1', 1, 5, 1, 70, 3, 'No', 365, 'No', '']],
    r => {
      const pl = plantOf(r, { allowAll: true }), name = T(r, 'Module Name'), errs = []; if (pl.err) errs.push(pl.err); if (!name) errs.push('Module name missing');
      const cat = byName('trainingCategories', T(r, 'Training Category'), pl.id); if (!cat) errs.push('Training category not found');
      const dep = T(r, 'Department') ? byName('departments', T(r, 'Department'), pl.id) : null; if (T(r, 'Department') && !dep) errs.push('Department not found');
      const sec = T(r, 'Section') ? ref.sections.find(x => ci(x.name, T(r, 'Section')) && (!dep || x.departmentId === dep.id) && (x.plantId === 'ALL' || x.plantId === pl.id)) : null; if (T(r, 'Section') && !sec) errs.push('Section not found');
      const aud = AUDIENCE.find(x => ci(x.v, T(r, 'Applies To') || 'Both')); if (!aud) errs.push('Applies To must be Both, Associate or STAMAN');
      const nj = yn(r['Auto-assign to new joiners'], false), stage = T(r, 'Stage').toUpperCase(); if (nj && aud?.v !== 'STAMAN' && !['S1', 'S2', 'S3', 'S4'].includes(stage)) errs.push('Stage must be S1–S4 for new-joiner modules of Associates');
      const step = numOr(r['Step No.'], 0); if (!(step >= 0 && Number.isInteger(step))) errs.push('Step No. must be a whole number (1, 2, 3 …) or blank');
      const n = (k, d) => numOr(r[k], d), due = n('Due within (days of joining)', 30), dur = n('Duration (hrs)', 1), pass = n('Pass %', 70), att = n('Max attempts', 3), fr = n('Refresher every (days)', 0);
      if ([due, dur, pass, att, fr].some(Number.isNaN) || pass < 0 || pass > 100 || att < 1) errs.push('Check the numeric columns (Pass % 0–100, attempts ≥ 1)');
      return { label: name, errs, data: { plantId: pl.id, name, categoryId: cat?.id || '', departmentId: dep?.id || sec?.departmentId || '', sectionId: sec?.id || '', audience: aud?.v || 'Both', newJoinerApplies: nj, stage: aud?.v !== 'STAMAN' && ['S1', 'S2', 'S3', 'S4'].includes(stage) ? stage : '', step: aud?.v !== 'Associate' && step > 0 ? step : '', dueAfterDays: due, durationHrs: dur, passPct: pass, maxAttempts: att, assessmentRequired: yn(r['Assessment required'], false), frequencyDays: fr, certificate: yn(r['Issue certificate'], false), description: T(r, 'Description'), active: true } };
    }, d => `${d.plantId}|${d.name.toLowerCase()}`, ['Description', 'Section', 'Applies To', 'Step No.'])
};

const TABS = [
  { id: 'plants', label: 'Plants', cfg: () => ({
    collection: 'plants', title: 'Plants', single: 'plant', write: true, canDelete: false, bulk: BULK.plants(), afterBulk: reloadRef, load: async () => ref.plants,
    fields: [{ key: 'name', label: 'Plant Name', required: true }, { key: 'code', label: 'Plant Code', required: true, col: 3 }, { key: 'location', label: 'Location' }, act],
    columns: [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Plant' }, { key: 'location', label: 'Location' }, activeCol],
    afterSave: async () => { await reloadRef(); }, defaults: { active: true }
  }) },
  { id: 'departments', label: 'Departments', cfg: () => ({
    collection: 'departments', bulk: BULK.departments(), afterBulk: reloadRef, title: 'Departments', single: 'department', write: true, shared: true,
    fields: [plantSel(), { key: 'name', label: 'Department', required: true }, { key: 'code', label: 'Code', col: 3 }, act],
    columns: [pcol, { key: 'name', label: 'Department' }, { key: 'code', label: 'Code' }, activeCol], afterSave: reloadRef, defaults: { active: true }
  }) },
  { id: 'sections', label: 'Sections', cfg: () => ({
    collection: 'sections', bulk: BULK.sections(), afterBulk: reloadRef, title: 'Sections', single: 'section', write: true, shared: true,
    fields: [plantSel(), { key: 'departmentId', label: 'Department', type: 'select', required: true, dependsOn: 'plantId', options: deptOpts }, { key: 'name', label: 'Section', required: true }, act],
    columns: [pcol, { key: 'departmentId', label: 'Department', lookup: 'departments' }, { key: 'name', label: 'Section' }, activeCol], afterSave: reloadRef, defaults: { active: true }
  }) },
  { id: 'designations', label: 'Designations', cfg: () => ({
    collection: 'designations', bulk: BULK.designations(), afterBulk: reloadRef, title: 'Designations', single: 'designation', write: true, shared: true,
    fields: [plantSel(), { key: 'name', label: 'Designation', required: true }, act],
    columns: [pcol, { key: 'name', label: 'Designation' }, activeCol], afterSave: reloadRef, defaults: { active: true, plantId: 'ALL' }
  }) },
  masterTab('employeeCategory', 'Employee Categories', [{ key: 'group', label: 'Assessment group', type: 'select', required: true, options: GROUPS, col: 6, render: r => groupOf(r.name, ref.masters, general().operatorKeyword) },
    { key: 'attemptEvery', label: 'Test attempts allowed (per topic)', type: 'select', options: ATTEMPTS, col: 6, render: r => ATTEMPT_TEXT[attemptEvery(r.name, ref.masters, general().operatorKeyword)] }]),
  masterTab('skillCategory', 'Skill Categories'),
  masterTab('trainingFrequency', 'Training Frequencies', [{ key: 'days', label: 'Interval (days)', type: 'number', required: true, col: 3 }]),
  { id: 'trainingCategories', label: 'Training Categories', cfg: () => ({
    collection: 'trainingCategories', bulk: BULK.trainingCategories(), afterBulk: reloadRef, title: 'Training Categories', single: 'training category', write: true, shared: true,
    fields: [plantSel(), { key: 'name', label: 'Category', required: true },
      { key: 'kind', label: 'Applicability', type: 'select', required: true, options: ['New Joiner', 'Existing Employee', 'Both'] },
      { key: 'description', label: 'Description', type: 'textarea', col: 12 }, act],
    columns: [pcol, { key: 'name', label: 'Category' }, { key: 'kind', label: 'Applicability' }, activeCol], afterSave: reloadRef, defaults: { active: true, plantId: 'ALL', kind: 'Existing Employee' }
  }) },
  { id: 'trainingModules', label: 'Training Modules', cfg: () => ({
    collection: 'trainingModules', bulk: BULK.trainingModules(), afterBulk: reloadRef, title: 'Training Modules', single: 'training module', write: true, shared: true, formSize: 'xl', pageSize: 20,
    fields: [plantSel(), { key: 'name', label: 'Module Name', required: true },
      { key: 'categoryId', label: 'Training Category', type: 'select', required: true, options: () => opts('trainingCategories') },
      { key: 'departmentId', label: 'Department (blank = all)', type: 'select', dependsOn: 'plantId', options: deptOpts },
      { key: 'sectionId', label: 'Section / process (for Associates, blank = all)', type: 'select', dependsOn: ['plantId', 'departmentId'], options: v => ref.sections.filter(s => s.active !== false && s.departmentId === v?.departmentId).map(s => ({ v: s.id, l: s.name })) },
      { key: 'audience', label: 'Applies to', type: 'select', options: AUDIENCE },
      { key: 'newJoinerApplies', label: 'Auto-assign to new joiners', type: 'checkbox', col: 4 },
      { key: 'stage', label: 'Associates: stage (S1 → S4)', type: 'select', col: 4, options: [{ v: 'S1', l: 'Stage 1 – Induction' }, { v: 'S2', l: 'Stage 2 – Departmental' }, { v: 'S3', l: 'Stage 3 – Practical / OJT' }, { v: 'S4', l: 'Stage 4 – Final Assessment' }] },
      { key: 'step', label: 'STAMAN: Step No. in the department (1, 2, 3 …)', type: 'number', min: 1, col: 4 },
      { key: 'dueAfterDays', label: 'Due within (days of joining)', type: 'number', min: 0, col: 4 },
      { key: 'durationHrs', label: 'Planned duration (hrs)', type: 'number', min: 0, step: '0.25', col: 3 },
      { key: 'assessmentRequired', label: 'Assessment required', type: 'checkbox', col: 3 },
      { key: 'passPct', label: 'Passing %', type: 'number', min: 0, max: 100, col: 3 },
      { key: 'maxAttempts', label: 'Max attempts', type: 'number', min: 1, col: 3 },
      { key: 'frequencyDays', label: 'Refresher every (days, 0 = none)', type: 'number', min: 0, col: 4 },
      { key: 'certificate', label: 'Issue certificate on completion', type: 'checkbox', col: 4 }, act,
      { key: 'description', label: 'Description / criteria', type: 'textarea', col: 12 }],
    load: async () => (await list('trainingModules', [], { shared: true })).map(m => ({ ...m, audience: m.audience || 'Both' })).sort(byDeptOrder),
    filters: [{ key: 'audience', label: 'Applies to', options: AUDIENCE }, { key: 'departmentId', label: 'Department', options: () => opts('departments') }, { key: 'sectionId', label: 'Section / process', options: () => opts('sections') }],
    beforeSave: d => ({ ...d, stage: d.audience === 'STAMAN' ? '' : d.stage || '', step: d.audience === 'Associate' || !(Number(d.step) > 0) ? '' : Math.floor(Number(d.step)) }),
    columns: [pcol, { key: 'stage', label: 'Stage (Assoc.)' }, { key: 'step', label: 'Step (STAMAN)' }, { key: 'name', label: 'Module' }, { key: 'categoryId', label: 'Category', lookup: 'trainingCategories' }, { key: 'departmentId', label: 'Department', lookup: 'departments' }, { key: 'sectionId', label: 'Section / process', lookup: 'sections' }, { label: 'For', render: r => esc(r.audience || 'Both'), exp: r => r.audience || 'Both' },
      { key: 'dueAfterDays', label: 'Due (days)' }, { key: 'passPct', label: 'Pass %' }, { key: 'frequencyDays', label: 'Refresher (d)' },
      { label: 'Assess', render: r => r.assessmentRequired ? '✔' : '', exp: r => r.assessmentRequired ? 'Y' : 'N' }, activeCol],
    afterSave: async (d, existing, id) => { await reloadRef(); if (!existing) setTimeout(() => import('./assessment.js').then(a => a.offerQuestionBank(id, d)), 450); }, defaults: { active: true, plantId: 'ALL', audience: 'Both', passPct: 70, maxAttempts: 3, dueAfterDays: 30, frequencyDays: 0 }
  }) }
];

export async function render(root) {
  root.innerHTML = `<ul class="nav nav-tabs mb-3 flex-wrap" id="mtabs">${TABS.map((t, i) => `<li class="nav-item"><a class="nav-link ${i ? '' : 'active'}" href="#" data-t="${t.id}">${t.label}</a></li>`).join('')}
    <li class="nav-item"><a class="nav-link" href="#" data-t="branding"><i class="bi bi-image text-info me-1"></i>Branding</a></li><li class="nav-item"><a class="nav-link" href="#" data-t="competency">Competency Scale</a></li><li class="nav-item"><a class="nav-link" href="#" data-t="settings">System Rules</a></li><li class="nav-item"><a class="nav-link" href="#" data-t="seed">Defaults</a></li><li class="nav-item"><a class="nav-link" href="#" data-t="demo"><i class="bi bi-database-gear text-warning me-1"></i>Demo data</a></li>${isSuper() ? '<li class="nav-item"><a class="nav-link" href="#" data-t="reset"><i class="bi bi-eraser text-danger me-1"></i>Start afresh</a></li>' : ''}</ul><div id="mpane"></div>`;
  const pane = $('#mpane', root);
  const show = id => {
    root.querySelectorAll('#mtabs .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === id));
    if (id === 'branding') return branding(pane);
    if (id === 'competency') return competency(pane);
    if (id === 'settings') return settings(pane);
    if (id === 'seed') return seed(pane);
    if (id === 'demo') return demoPanel(pane);
    if (id === 'reset') return resetPanel(pane);
    crudPage(pane, TABS.find(t => t.id === id).cfg());
  };
  $('#mtabs', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } };
  show('plants');
}

// ---------- branding (logo on the login window and above the sidebar) ----------
async function branding(pane) {
  const brand = (await getDoc(doc(db, 'systemSettings', 'branding'))).data() || {};
  let logo = brand.logo || '', pending = null;
  const CERT = [['company', 'Company name on the certificate', DEFAULT_COMPANY, 12], ['leftName', 'Left signatory – name', 'blank = the trainer’s name', 6], ['leftTitle', 'Left signatory – designation', 'e.g. Head – QMS | Quality Management System', 6],
    ['rightName', 'Right signatory – name', 'blank = no name printed', 4], ['rightTitle', 'Right signatory – designation', 'e.g. Jt. Managing Director', 4], ['rightOrg', 'Right signatory – company', 'blank = company name', 4]];
  const pub = (await getDoc(doc(db, 'systemSettings', 'public'))).data() || {};
  const draw = () => {
    pane.innerHTML = `<div class="panel"><h6>Branding logo</h6>
      <p class="text-muted small mb-3">The logo is shown on the <b>login window</b> and <b>above the sidebar</b> (smaller when the sidebar is collapsed). PNG with a transparent background works best; it is resized to fit 480 × 160 px.</p>
      <div class="row g-3"><div class="col-md-5"><div class="logo-preview" id="lp">${(pending || logo) ? `<img alt="Logo preview" src="${pending || logo}">` : '<span class="text-muted small">No logo uploaded – the default icon is used</span>'}</div></div>
      <div class="col-md-7"><label class="form-label small fw-semibold">Choose logo image</label><input type="file" id="lf" class="form-control mb-3" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml">
        <div id="lm" class="small mb-2"></div>
        <button class="btn btn-primary btn-sm" id="lsv" ${pending ? '' : 'disabled'}><i class="bi bi-upload me-1"></i>Save logo</button>
        <button class="btn btn-outline-danger btn-sm ms-1" id="lrm" ${logo ? '' : 'disabled'}><i class="bi bi-trash me-1"></i>Remove logo</button></div></div></div>
      <div class="panel mt-3"><h6>Certificate</h6><p class="text-muted small">Company name and the two signature blocks printed on every certificate.</p>
        <div class="row g-2">${CERT.map(([k, l, ph, col]) => `<div class="col-md-${col}"><label class="form-label small fw-semibold">${l}</label><input id="ct-${k}" class="form-control form-control-sm" maxlength="90" value="${esc(brand[k] || '')}" placeholder="${esc(ph)}"></div>`).join('')}</div>
        <button class="btn btn-primary btn-sm mt-3" id="ctsv">Save certificate details</button></div>
      <div class="panel mt-3"><h6>Public access (no sign-in)</h6><p class="text-muted small">Switch these off to block the screens that open without a user ID and password.</p>
        <div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" id="pbx" ${pub.exam !== false ? 'checked' : ''}><label class="form-check-label" for="pbx"><b>Exam by QR / link</b> – employees enter only their employee code</label></div>
        <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pbt" ${pub.topMgmt !== false ? 'checked' : ''}><label class="form-check-label" for="pbt"><b>Top Management tab</b> on the login window – the same dashboard as the Super Admin (all four tabs), employee names/codes hidden, no drill-down lists</label></div></div>`;
    const savePub = async () => { try { await setDoc(doc(db, 'systemSettings', 'public'), { exam: $('#pbx', pane).checked, topMgmt: $('#pbt', pane).checked, updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true }); log('Update', 'systemSettings', 'public', 'Public access changed'); toast('Saved'); } catch (e) { toast(e.message, 'error'); } };
    $('#ctsv', pane).onclick = async () => {
      const v = Object.fromEntries(CERT.map(([k]) => [k, $(`#ct-${k}`, pane).value.trim()]));
      try { await setDoc(doc(db, 'systemSettings', 'branding'), { ...v, updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true }); Object.assign(brand, v); log('Update', 'branding', 'certificate', 'Certificate details changed'); toast('Certificate details saved'); } catch (e) { toast(e.message, 'error'); }
    };
    $('#pbx', pane).onchange = savePub; $('#pbt', pane).onchange = savePub;
    $('#lf', pane).onchange = async e => {
      const m = $('#lm', pane);
      try { pending = await logoFromFile(e.target.files[0]); draw(); } catch (ex) { pending = null; m.className = 'small mb-2 text-danger'; m.textContent = ex.message; }
    };
    const store = async v => {
      await setDoc(doc(db, 'systemSettings', 'branding'), { logo: v, updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true });
      logo = v; pending = null; setCachedLogo(v); applyLogo(v); log('Update', 'branding', 'logo', v ? 'Logo uploaded' : 'Logo removed'); draw(); toast(v ? 'Logo saved' : 'Logo removed');
    };
    $('#lsv', pane).onclick = () => pending && store(pending).catch(e => toast(e.message, 'error'));
    $('#lrm', pane).onclick = async () => { if (await confirmBox('Remove the logo?', { okLabel: 'Remove' })) store('').catch(e => toast(e.message, 'error')); };
  };
  draw();
}

// ---------- competency scale ----------
function competency(pane) {
  const lv = competencyScale().map(x => ({ ...x }));
  const draw = () => {
    pane.innerHTML = `<div class="panel"><h6>Competency Scale – four levels (Bronze · Silver · Gold · Diamond)</h6><div class="small text-muted mb-2">The number of levels is fixed at four; you can rename them or change the colours. Level 1 is the lowest, level 4 the highest.</div><div id="rows">${lv.map((l, i) => `<div class="row g-2 mb-2" data-i="${i}">
      <div class="col-2"><input class="form-control form-control-sm" type="number" value="${l.level}" data-k="level" readonly></div>
      <div class="col-7"><input class="form-control form-control-sm" value="${esc(l.name)}" data-k="name"></div>
      <div class="col-2"><input class="form-control form-control-sm form-control-color" type="color" value="${l.color || '#2f80ed'}" data-k="color"></div>
      </div>`).join('')}</div>
      <button class="btn btn-sm btn-primary" id="sv">Save scale</button></div>`;
    pane.querySelectorAll('[data-k]').forEach(el => el.oninput = () => { const r = el.closest('[data-i]'); lv[r.dataset.i][el.dataset.k] = el.dataset.k === 'level' ? Number(el.value) : el.value; });
    $('#sv', pane).onclick = async () => {
      if (lv.some(l => !String(l.name || '').trim())) return toast('Every level needs a name.', 'error');
      await setDoc(doc(db, 'systemSettings', 'competency'), { levels: lv.sort((a, b) => a.level - b.level), updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true });
      state.settings.competency = { levels: lv }; toast('Competency scale saved');
    };
  };
  draw();
}

// ---------- system rules ----------
function settings(pane) {
  const g = general();
  const F = [['newJoinerWindowDays', 'Days a joiner stays in the New-Joiner tracker'], ['defaultPassPct', 'Default passing %'], ['maxAttempts', 'Max assessment attempts (default)'],
    ['effectivenessReviewDays', 'Effectiveness review due after (days)'], ['effectivenessThresholdPct', 'Effective if avg. improvement ≥ (%)'], ['fyStartMonth', 'Financial year starts in month (1–12, April = 4)'], ['hiringLeadMonths', 'Recruitment lead time (months) for hiring alerts']];
  pane.innerHTML = `<div class="panel"><h6>Business rules</h6><form id="sf" class="row g-3">${F.map(([k, l]) => `<div class="col-md-4"><label class="form-label small fw-semibold">${l}</label><input class="form-control" type="number" name="${k}" value="${g[k]}"></div>`).join('')}
    <div class="col-md-4"><label class="form-label small fw-semibold">Operator category keyword</label><input class="form-control" name="operatorKeyword" value="${esc(g.operatorKeyword || 'operator')}"><div class="form-text">Employees whose category contains this word count as operators.</div></div>
    <div class="col-12"><button class="btn btn-primary">Save</button></div></form></div>`;
  $('#sf', pane).onsubmit = async e => {
    e.preventDefault(); const o = {}; new FormData(e.target).forEach((v, k) => o[k] = k === 'operatorKeyword' ? v : Number(v));
    await setDoc(doc(db, 'systemSettings', 'general'), { ...o, updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true });
    state.settings.general = { ...state.settings.general, ...o }; toast('Settings saved');
  };
}

// ---------- idempotent seeding ----------
const CATS = [['induction', 'Induction Training', 'New Joiner'], ['departmental', 'Departmental Training', 'New Joiner'], ['ojt', 'Practical / OJT Training', 'New Joiner'], ['final', 'Final Assessment', 'New Joiner'],
  ['regular', 'Regular Training', 'Existing Employee'], ['refresher', 'Refresher Training', 'Existing Employee'], ['skill', 'Skill Enhancement Training', 'Existing Employee'],
  ['interproc', 'Inter-Process / Inter-Department Training', 'Existing Employee'], ['newproc', 'New Process / New Product Development Training', 'Existing Employee'],
  ['absence', 'Training after > 30 Days Absence', 'Existing Employee'], ['quality', 'Quality Improvement Training', 'Both'], ['safety', 'Safety Training', 'Both'],
  ['customer', 'Customer-Specific Training', 'Existing Employee'], ['mgmt', 'Special Management-Assigned Training', 'Existing Employee'], ['defect', 'Defect-Based Learning', 'Existing Employee']];
const S1 = ['Company introduction', 'Company policies', 'Safety induction', 'Fire safety', 'Emergency evacuation', 'PPE requirements', 'Quality awareness', '5S', 'Environmental awareness', 'Information security and document control'];
const S2 = ['Department-specific procedures', 'Work instructions', 'Process flow', 'Machine and equipment awareness', 'Quality checkpoints', 'Safety precautions', 'Defect identification'];
const S3 = ['Practical demonstration', 'Job observation', 'Hands-on training', 'Trainer evaluation', 'Practical competency assessment'];
const S4 = ['Written examination', 'Practical examination', 'Trainer assessment', 'Department Head approval', 'Final competency status'];
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function seed(pane) {
  pane.innerHTML = `<div class="panel"><h6>Load default masters</h6><p class="text-muted">Creates the standard DOJO training categories, the four new-joiner stages (with their topics as training modules), employee categories, skill categories and training frequencies.
    Existing records are <b>never overwritten</b> – only missing defaults are added. Everything stays editable in the other tabs.</p><button class="btn btn-primary" id="go">Load defaults</button><div id="out" class="mt-3 small"></div></div>`;
  $('#go', pane).onclick = async () => {
    if (!(await confirmBox('Add missing default masters?', { okLabel: 'Add', cls: 'primary' }))) return;
    const out = $('#out', pane); let added = 0;
    const put = async (c, id, data) => { const r = doc(db, c, id); if (!(await getDoc(r)).exists()) { await setDoc(r, { ...data, plantId: 'ALL', active: true, createdAt: serverTimestamp(), createdBy: state.user.uid, updatedAt: serverTimestamp() }); added++; } };
    try {
      for (const [k, n, kind] of CATS) await put('trainingCategories', 'seed_' + k, { name: n, kind });
      const stages = [['S1', S1, 'induction', 5, 'Induction'], ['S2', S2, 'departmental', 14, 'Departmental'], ['S3', S3, 'ojt', 30, 'OJT'], ['S4', S4, 'final', 45, 'Final']];
      for (const [st, items, cat, due] of stages)
        for (const it of items) await put('trainingModules', `seed_${st}_${slug(it)}`, { name: it, stage: st, step: Number(st.slice(1)), categoryId: 'seed_' + cat, newJoinerApplies: true, dueAfterDays: due, durationHrs: 1, passPct: 70, maxAttempts: 3, assessmentRequired: st === 'S4' || it === 'Safety induction', frequencyDays: 0, certificate: it === 'Final competency status' });
      for (const [n, group] of [['Associates', 'Associate'], ['STAMAN', 'STAMAN'], ['Operator', 'Associate'], ['Supervisor', 'STAMAN'], ['Engineer', 'STAMAN'], ['Staff', 'STAMAN'], ['Trainee', 'Associate']].filter(([x]) => !ref.masters.some(m => m.type === 'employeeCategory' && String(m.name).toLowerCase() === x.toLowerCase()))) await put('masters', 'seed_cat_' + slug(n), { type: 'employeeCategory', name: n, group });
      for (const n of ['Process', 'Quality', 'Safety', 'Maintenance']) await put('masters', 'seed_skill_' + slug(n), { type: 'skillCategory', name: n });
      for (const [n, d] of [['Monthly', 30], ['Quarterly', 90], ['Half-yearly', 180], ['Yearly', 365]]) await put('masters', 'seed_freq_' + slug(n), { type: 'trainingFrequency', name: n, days: d });
      await setDoc(doc(db, 'systemSettings', 'general'), { ...general(), updatedAt: serverTimestamp() }, { merge: true });
      await loadRef(); out.innerHTML = `<div class="alert alert-success">Done – ${added} new default record(s) added.</div>`;
    } catch (e) { out.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
  };
}
