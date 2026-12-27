// Employee master: CRUD, Excel bulk upload, transfer between plants, employee training/competency record
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, state, opts, nm, masterOpts, plantOpts, plantName, isSuper, myPlant, activePlant, canWrite, competencyScale, levelName, levelLabel } from '../state.js';
import { openSkillCard } from '../lib/skillcard.js';
import { list, listBy, callFn, batchWrite, getOne, general } from '../data.js';
import { groupOf } from '../lib/qualify.js';
import { $, esc, openModal, openForm, toast, badge, fmtDate, tableView } from '../ui.js';
import { today } from '../calc.js';
import { loadCodeConfigs, saveCodeConfig, allocateCodes, fmtCode, isAuto } from '../lib/empcode.js';

const TYPES = ['Permanent', 'Temporary', 'Contractual'], STATUS = ['Active', 'Inactive', 'Transferred', 'Separated'];
const P = v => v?.plantId || activePlant() || myPlant();
let trainers = [], workstations = [], codeCfg = {};          // codeCfg: plantId → numbering settings (Plant Admin controlled)
const cfgOf = v => codeCfg[v?.plantId || activePlant() || myPlant()];
// workstations of the employee's department (and section, when the workstation is section-specific); 'ALL'-plant masters are shared
const workstationOpts = v => workstations
  .filter(w => w.active !== false && (w.plantId === 'ALL' || w.plantId === P(v)) && (!v.departmentId || !w.departmentId || w.departmentId === v.departmentId) && (!v.sectionId || !w.sectionId || w.sectionId === v.sectionId))
  .map(w => ({ v: w.id, l: `${w.code ? w.code + ' · ' : ''}${w.name}` })).sort((a, b) => a.l.localeCompare(b.l));

const fields = existing => [
  plantField() && { ...plantField(), col: 3 },
  { key: 'code', label: 'Employee Code', required: !!existing, readonly: !!existing || (isAuto(cfgOf()) && cfgOf().allowManual === false), col: 3,
    help: existing ? '' : isAuto(cfgOf()) ? (cfgOf().allowManual === false ? 'Issued automatically on save' : 'Leave blank to issue automatically') : 'HR employee number' },
  { key: 'name', label: 'Employee Name', required: true, col: 6 },
  { key: 'departmentId', label: 'Department', type: 'select', required: true, dependsOn: 'plantId', col: 3, options: v => opts('departments', { plantId: P(v) }) },
  { key: 'sectionId', label: 'Section', type: 'select', dependsOn: 'departmentId', col: 3, options: v => opts('sections', { plantId: P(v), filter: s => s.departmentId === v.departmentId }) },
  { key: 'workstationId', label: 'Workstation (primary)', type: 'select', dependsOn: ['departmentId', 'sectionId'], col: 3, options: v => workstationOpts(v) },
  { key: 'designationId', label: 'Designation', type: 'select', col: 3, options: v => opts('designations', { plantId: P(v) }) },
  { key: 'category', label: 'Employee Category', type: 'select', required: true, col: 3, options: () => masterOpts('employeeCategory') },
  { key: 'doj', label: 'Date of Joining', type: 'date', required: true, col: 3 },
  { key: 'empType', label: 'Employment Type', type: 'select', required: true, options: TYPES, col: 3 },
  { key: 'status', label: 'Employment Status', type: 'select', required: true, options: STATUS, col: 3 },
  { key: 'skillLevel', label: 'Skill Level', type: 'select', options: () => competencyScale().map(l => ({ v: l.level, l: l.name })), col: 3 },
  { key: 'managerName', label: 'Reporting Manager', col: 3 },
  { key: 'trainerId', label: 'Assigned Trainer', type: 'select', col: 3, options: v => trainers.filter(t => t.plantId === P(v)).map(t => ({ v: t.id, l: t.name })) },
  { key: 'qualification', label: 'Qualification', col: 3 },
  { key: 'email', label: 'Email (notifications)', type: 'email', col: 3 },
  { key: 'separationDate', label: 'Separation Date', type: 'date', col: 3 },
  { key: 'photo', label: 'Photograph', type: 'file', accept: 'image/*', folder: 'employee-photos', col: 9 }
];

export async function render(root) {
  trainers = (await list('users').catch(() => [])).filter(u => u.role === 'trainer');
  workstations = await list('workstations', [], { shared: true }).catch(() => []);
  codeCfg = await loadCodeConfigs();
  crudPage(root, {
    collection: 'employees', title: 'Employee Master', single: 'employee', write: canWrite('employees'), canDelete: isSuper(), formSize: 'xl', exportName: 'employees',
    fields, defaults: { empType: 'Permanent', status: 'Active', doj: today(), skillLevel: 0 },
    columns: [plantCol(), { key: 'code', label: 'Code' }, { key: 'name', label: 'Name', render: r => `${r.photo?.url ? `<img src="${esc(r.photo.url)}" class="rounded-circle me-2" width="24" height="24">` : ''}${esc(r.name)}`, exp: r => r.name },
      { key: 'departmentId', label: 'Department', lookup: 'departments' }, { key: 'sectionId', label: 'Section', lookup: 'sections' }, { key: 'designationId', label: 'Designation', lookup: 'designations' },
      { key: 'category', label: 'Category' }, { label: 'DOJ', render: r => fmtDate(r.doj), exp: r => r.doj }, { key: 'empType', label: 'Type' },
      { label: 'Skill', render: r => esc(levelLabel(r.skillLevel)), exp: r => levelLabel(r.skillLevel) }, { label: 'Status', render: r => badge(r.status), exp: r => r.status }],
    filters: [{ key: 'departmentId', label: 'Department', options: () => opts('departments', { plantId: activePlant() }) }, { key: 'status', label: 'Status', options: STATUS }, { key: 'empType', label: 'Type', options: TYPES }],
    toolbar: canWrite('employees') ? [{ id: 'bulk', label: 'Bulk upload', icon: 'upload' }, { id: 'tpl', label: 'Template', icon: 'download' }, { id: 'codes', label: 'Code numbering', icon: 'hash' }] : [],
    onToolbar: (id, reload) => id === 'bulk' ? bulk(reload) : id === 'codes' ? numbering(reload) : template(),
    rowActions: [{ act: 'view', icon: 'eye', title: 'Training & competency record' }, { act: 'card', icon: 'person-vcard', title: 'Employee skill card' }, ...(isSuper() ? [{ act: 'transfer', icon: 'arrow-left-right', title: 'Transfer to another plant', show: r => r.status === 'Active' }] : [])],
    onAction: (act, row, reload) => act === 'view' ? detail(row) : act === 'card' ? openSkillCard(row) : transfer(row, reload),
    beforeSave: async (d, existing) => {
      d.plantId = isSuper() ? d.plantId : myPlant();
      if (!existing) {                                                    // numbering rules are set by the Plant Admin (Code numbering)
        const c = codeCfg[d.plantId], typed = String(d.code || '').trim();
        if (isAuto(c)) { if (typed && c.allowManual === false) throw new Error('Employee codes are issued automatically in this plant – leave the code blank.'); if (!typed) d.code = (await allocateCodes(d.plantId, 1))[0]; }
        else if (!typed) throw new Error('Employee Code is required (automatic numbering is not switched on for this plant).');
      }
      d.code = String(d.code).trim().toUpperCase();
      if (!existing && await getOne('employees', `${d.plantId}__${d.code}`)) throw new Error(`Employee code ${d.code} already exists in this plant.`);
      if (!d.sectionId && groupOf(d.category, ref.masters, general().operatorKeyword) === 'Associate') toast('No Section selected – process-wise topics will not be found for this Associate.', 'warning');
      if (d.skillLevel !== '' && d.skillLevel != null) d.skillLevel = Number(d.skillLevel);
      d.trainerName = trainers.find(t => t.id === d.trainerId)?.name || '';
      if (['Separated', 'Inactive'].includes(d.status) && !d.separationDate) d.separationDate = today();
      return d;
    },
    idFn: d => `${d.plantId}__${d.code}`, label: r => `${r.code} ${r.name}`
  });
}

// ---------- code numbering (Plant Admin / Super Admin) ----------
function numbering(reload) {
  const pid = activePlant(); if (!pid) return toast('Select one plant in the plant bar first – numbering is set per plant.', 'error');
  const c = codeCfg[pid] || { mode: 'manual', prefix: '', digits: 5, next: 1, allowManual: true };
  openForm({
    title: `Employee code numbering – ${plantName(pid)}`, size: 'md', values: { ...c, allowManual: c.allowManual !== false },
    fields: [{ key: 'mode', label: 'How are employee codes created?', type: 'select', required: true, col: 12, options: [{ v: 'manual', l: 'Manual – typed in (e.g. the HR employee number)' }, { v: 'auto', l: 'Automatic – the system issues the next number' }] },
      { key: 'prefix', label: 'Prefix (optional)', col: 4, help: 'e.g. E or YNR-' }, { key: 'digits', label: 'Number length', type: 'number', min: 0, max: 10, col: 4, help: 'zero-padded, e.g. 5 → 00101' }, { key: 'next', label: 'Next number', type: 'number', min: 1, col: 4, help: 'next code issued' },
      { key: 'allowManual', label: 'Also allow typing a code by hand while automatic is on', type: 'checkbox', col: 12 }],
    onSubmit: async v => { const saved = await saveCodeConfig(pid, v); codeCfg[pid] = saved; toast(saved.mode === 'auto' ? `Automatic numbering on – next code ${fmtCode(saved, saved.next)}` : 'Manual numbering – codes are typed in'); reload(); }
  });
}

// ---------- bulk upload ----------
const HEAD = ['Employee Code', 'Employee Name', 'Plant', 'Department', 'Section', 'Designation', 'Category', 'Date of Joining', 'Employment Type', 'Reporting Manager', 'Qualification', 'Skill Level', 'Email'];
function template() {
  const ws = XLSX.utils.aoa_to_sheet([HEAD, ['E1001', 'Sample Name', plantName(activePlant() || myPlant()) || 'Plant name', 'Assembly', 'Line 1', 'Operator', 'Operator', today(), 'Permanent', 'Mr. Manager', 'ITI', 0, 'name@company.com']]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Employees'); XLSX.writeFile(wb, 'employee_upload_template.xlsx');
}
const normDate = v => {
  const s = String(v || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/))) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
};
const ci = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function bulk(reload) {
  const m = openModal('Bulk upload employees', `<p class="text-muted small">Use the template. Department, Section, Designation and Category must match existing masters (names, case-insensitive). Duplicate employee codes are rejected. Leave <b>Employee Code</b> blank to have it issued automatically (only where the Plant Admin has switched on automatic numbering).</p>
    <input type="file" id="bf" accept=".xlsx,.xls,.csv" class="form-control"><div id="bprev" class="mt-3"></div>`,
    { size: 'xl', footer: '<button class="btn btn-light" data-bs-dismiss="modal">Close</button><button class="btn btn-primary" id="bgo" disabled>Upload valid rows</button>' });
  let valid = [], existingIds = new Set();
  $('#bf', m.el).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true }), ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { defval: '', raw: false, dateNF: 'yyyy-mm-dd' });
    const existing = existingIds = new Set((await list('employees')).map(x => x.id)), seen = new Set(), res = []; valid = [];
    rows.forEach((r, i) => {
      const errs = [], pl = isSuper() ? ref.plants.find(p => ci(p.name, r.Plant) || ci(p.code, r.Plant)) : { id: myPlant() };
      if (!pl) errs.push('Plant not found');
      const pid = pl?.id, code = String(r['Employee Code']).trim().toUpperCase(), name = String(r['Employee Name']).trim();
      const cfg = codeCfg[pid], auto = !code && isAuto(cfg);
      if (!code && !auto) errs.push(isAuto(cfg) ? 'Code missing' : 'Code missing (automatic numbering is not switched on for this plant)'); if (!name) errs.push('Name missing');
      if (code && isAuto(cfg) && cfg.allowManual === false) errs.push('Codes are issued automatically in this plant – leave Employee Code blank');
      const id = auto ? null : `${pid}__${code}`;
      if (id) { if (existing.has(id)) errs.push('Duplicate code (already in system)'); if (seen.has(id)) errs.push('Duplicate code in file'); seen.add(id); }
      const pick = (c, v) => ref[c].find(x => (x.plantId === pid || x.plantId === 'ALL') && ci(x.name, v));
      const dep = pick('departments', r.Department); if (!dep) errs.push('Department not found');
      const sec = r.Section ? ref.sections.find(s => (s.plantId === pid || s.plantId === 'ALL') && s.departmentId === dep?.id && ci(s.name, r.Section)) : null; if (r.Section && !sec) errs.push('Section not found');
      const des = r.Designation ? pick('designations', r.Designation) : null; if (r.Designation && !des) errs.push('Designation not found');
      const cat = masterOpts('employeeCategory').find(c => ci(c.v, r.Category)); if (!cat) errs.push('Category not found');
      const doj = normDate(r['Date of Joining']); if (!doj) errs.push('Invalid joining date (use YYYY-MM-DD)');
      const et = TYPES.find(t => ci(t, r['Employment Type'] || 'Permanent')); if (!et) errs.push('Employment type invalid');
      const slRaw = String(r['Skill Level'] ?? '').trim(), byName = competencyScale().find(x => x.name.toLowerCase() === slRaw.toLowerCase()), sl = slRaw === '' ? 0 : byName ? Number(byName.level) : Number(slRaw); if (isNaN(sl) || sl < 0 || sl > 4) errs.push('Skill level must be Bronze, Silver, Gold or Diamond (or 1–4, blank = not assessed)');
      res.push({ n: i + 2, code: auto ? '(automatic)' : code, name, errs });
      if (!errs.length) valid.push({ col: 'employees', id, auto, data: { code, name, plantId: pid, departmentId: dep.id, sectionId: sec?.id || '', designationId: des?.id || '', category: cat.v, doj, empType: et, managerName: r['Reporting Manager'] || '', qualification: r.Qualification || '', skillLevel: sl, email: r.Email || '', status: 'Active', source: 'bulk-upload' } });
    });
    $('#bprev', m.el).innerHTML = `<div class="alert alert-${res.some(r => r.errs.length) ? 'warning' : 'success'}">${valid.length} valid / ${res.length - valid.length} rejected of ${res.length} rows</div>
      <div class="table-responsive" style="max-height:300px"><table class="table table-sm"><thead><tr><th>Row</th><th>Code</th><th>Name</th><th>Result</th></tr></thead><tbody>${res.map(r => `<tr><td>${r.n}</td><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${r.errs.length ? `<span class="text-danger">${esc(r.errs.join('; '))}</span>` : '<span class="text-success">OK</span>'}</td></tr>`).join('')}</tbody></table></div>`;
    $('#bgo', m.el).disabled = !valid.length;
  };
  $('#bgo', m.el).onclick = async () => {
    $('#bgo', m.el).disabled = true;
    try {
      valid.filter(v => !v.auto).forEach(v => existingIds.add(v.id));     // codes typed in the same file are taken too
      for (const pid of [...new Set(valid.filter(v => v.auto).map(v => v.data.plantId))]) {     // issue codes now (not at preview) so numbers are never wasted
        const rows = valid.filter(v => v.auto && v.data.plantId === pid), codes = await allocateCodes(pid, rows.length, existingIds);
        rows.forEach((v, i) => { v.data.code = codes[i]; v.id = `${pid}__${codes[i]}`; });
      }
      await batchWrite(valid.map(({ auto, ...o }) => o)); toast(`${valid.length} employees uploaded. New-joiner training is generated automatically.`); m.close(); reload(); }
    catch (e) { toast(e.message, 'error'); $('#bgo', m.el).disabled = false; }
  };
}

// ---------- transfer (server-side: history preserved, records follow the employee) ----------
function transfer(emp, reload) {
  openForm({
    title: `Transfer ${emp.name}`, submitLabel: 'Transfer', values: { effectiveDate: today() },
    fields: [{ key: 'toPlantId', label: 'Destination plant', type: 'select', required: true, options: () => plantOpts().filter(p => p.v !== emp.plantId) },
      { key: 'departmentId', label: 'Department', type: 'select', required: true, dependsOn: 'toPlantId', options: v => opts('departments', { plantId: v.toPlantId }) },
      { key: 'sectionId', label: 'Section', type: 'select', dependsOn: 'departmentId', options: v => opts('sections', { plantId: v.toPlantId, filter: s => s.departmentId === v.departmentId }) },
      { key: 'effectiveDate', label: 'Effective date', type: 'date', required: true }, { key: 'reason', label: 'Reason', type: 'textarea', col: 12 }],
    onSubmit: async v => { await callFn('transferEmployee', { employeeId: emp.id, ...v }); toast('Employee transferred – training history retained'); reload(); }
  });
}

// ---------- employee record ----------
async function detail(emp) {
  const m = openModal(`${emp.code} – ${emp.name}`, '<div class="text-center py-4"><div class="spinner-border"></div></div>', { size: 'xl' });
  const [asg, comp, certs, res] = await Promise.all(['trainingAssignments', 'competencyRecords', 'certificates', 'assessmentResults'].map(c => listBy(c, 'employeeId', emp.id)));
  const skills = ref.byId; const t = (cols, rows) => `<div class="table-responsive"><table class="table table-sm"><thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('') || '<tr><td class="text-muted">No records</td></tr>'}</tbody></table></div>`;
  const hist = (emp.transferHistory || []).map(h => `${fmtDate(h.date)}: ${esc(plantName(h.fromPlantId))} → ${esc(plantName(h.toPlantId))} (${esc(h.reason || '')})`).join('<br>');
  $('.modal-body', m.el).innerHTML = `<div class="row mb-3"><div class="col-md-8"><b>${esc(nm('departments', emp.departmentId))}</b> · ${esc(emp.category || '')} · ${esc(emp.empType || '')} · DOJ ${fmtDate(emp.doj)} ${badge(emp.status)}<div class="small text-muted">${hist}</div></div></div>
    <h6>Training history</h6>${t([['Training', r => esc(r.moduleName)], ['Type', r => esc(r.type)], ['Due', r => fmtDate(r.dueDate)], ['Completed', r => fmtDate(r.completedDate)], ['Score', r => r.lastScore ?? ''], ['Status', r => badge(r.status)]], asg.sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || '')))}
    <h6>Assessment history</h6>${t([['Date', r => fmtDate(r.date)], ['Training', r => esc(r.moduleName)], ['Method', r => esc(r.method)], ['Attempt', r => r.attempt], ['Score', r => r.pct + '%'], ['Result', r => badge(r.result)]], res.sort((a, b) => (b.date || '').localeCompare(a.date || '')))}
    <h6>Competency history</h6>${t([['Date', r => fmtDate(r.assessedDate)], ['Skill', r => esc(r.skillName)], ['Level', r => esc(levelName(r.level))], ['By', r => esc(r.assessedByName || '')], ['Approval', r => badge(r.approvalStatus)]], comp.sort((a, b) => (b.assessedDate || '').localeCompare(a.assessedDate || '')))}
    <h6>Certificates</h6>${t([['Certificate', r => esc(r.certNo || '—')], ['Training', r => esc(r.moduleName)], ['Date', r => fmtDate(r.completedDate)], ['Status', r => badge(r.status)]], certs)}`;
}
