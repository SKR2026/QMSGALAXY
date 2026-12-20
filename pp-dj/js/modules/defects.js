// Defect-Based Learning: capture learning from customer defects / internal rejections and link it to training
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, activePlant, myPlant, isSuper, state, nm, periodYear } from '../state.js';
import { list, getOne, batchWrite, save } from '../data.js';
import { $, esc, openForm, toast, badge, fmtDate } from '../ui.js';
import { ci, numOr, plantOf, byName } from '../bulk.js';
import { today, addDays, MONTHS, monthKeys, mkey, groupBy, defectImplemented } from '../calc.js';

const charts = {};
export const destroy = () => { Object.values(charts).forEach(c => c.destroy()); for (const k in charts) delete charts[k]; };
const mk = (id, cfg) => { charts[id]?.destroy(); charts[id] = new Chart(document.getElementById(id), { ...cfg, options: { maintainAspectRatio: false, ...cfg.options } }); };
const newId = () => 'DF-' + new Date().toISOString().slice(2, 7).replace('-', '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
const P = v => v?.plantId || activePlant() || myPlant();

// Laid out on a 12-column grid so the whole form fits one screen (modal size 'xxl', compact)
const fields = () => [
  plantField() && { ...plantField(), col: 3 }, { key: 'defectId', label: 'Defect ID', readonly: true, col: 2, help: 'Auto-generated' }, { key: 'date', label: 'Date', type: 'date', required: true, col: 2 },
  { key: 'defectType', label: 'Type', type: 'select', required: true, options: DEFECT_TYPES, col: 3 }, { key: 'qty', label: 'Quantity', type: 'number', min: 0, col: 2 },
  { key: 'departmentId', label: 'Department', type: 'select', required: true, dependsOn: 'plantId', options: v => opts('departments', { plantId: P(v) }), col: 3 },
  { key: 'process', label: 'Process', col: 3 }, { key: 'customer', label: 'Customer', col: 3 }, { key: 'employeeCodes', label: 'Employees to train (codes, comma-separated)', col: 3 },
  { key: 'description', label: 'Defect description', type: 'textarea', rows: 2, required: true, col: 6 }, { key: 'rootCause', label: 'Root cause', type: 'textarea', rows: 2, col: 6 },
  { key: 'corrective', label: 'Corrective action', type: 'textarea', rows: 2, col: 4 }, { key: 'preventive', label: 'Preventive action', type: 'textarea', rows: 2, col: 4 }, { key: 'learning', label: 'Learning identified', type: 'textarea', rows: 2, col: 4 },
  { key: 'photo', label: 'Defect photograph', type: 'file', accept: 'image/*', folder: 'defects', col: 3 }, { key: 'attachment', label: 'Supporting document', type: 'file', folder: 'defects', col: 3 },
  { key: 'manRelated', label: 'Man-related defect', type: 'checkbox', inline: true, col: 2 }, { key: 'trainingRequired', label: 'Training required', type: 'checkbox', inline: true, col: 2 }, { key: 'trainingStatus', label: 'Training status', type: 'select', options: ['Not Required', 'Pending', 'In Progress', 'Completed'], col: 2 },
  { key: 'effectiveness', label: 'Effectiveness verification', type: 'select', options: ['Pending', 'Verified – Effective', 'Verified – Not Effective'], col: 4 }, { key: 'effectivenessRemarks', label: 'Verification remarks', col: 8 }
];

const DEFECT_TYPES = ['Customer Defect', 'Internal Rejection'], TRAINING_STATUS = ['Not Required', 'Pending', 'In Progress', 'Completed'], EFFECTIVENESS = ['Pending', 'Verified – Effective', 'Verified – Not Effective'];
const T = (r, k) => String(r[k] ?? '').trim();
const pick = (list, v) => list.find(x => ci(x, v));
const yes = v => ['y', 'yes', 'true', '1'].includes(String(v ?? '').trim().toLowerCase());
/** accepts yyyy-mm-dd, dd-mm-yyyy, dd/mm/yyyy → yyyy-mm-dd (or '' when invalid) */
export function normDate(v) {
  const s = String(v ?? '').trim(); let y, m, d, x;
  if ((x = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/))) [, y, m, d] = x; else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [, d, m, y] = x; else return '';
  const dt = new Date(Date.UTC(+y, +m - 1, +d)); return dt.getUTCFullYear() === +y && dt.getUTCMonth() === +m - 1 && dt.getUTCDate() === +d ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
}

// ---------- bulk upload (Excel/CSV → validated rows → batch write). Photos / attachments are added later via Edit. ----------
const BULK_HEAD = ['Plant', 'Date', 'Type', 'Department', 'Quantity', 'Process', 'Customer', 'Defect Description', 'Root Cause', 'Corrective Action', 'Preventive Action', 'Learning Identified', 'Man Related', 'Training Required', 'Training Status', 'Employee Codes', 'Effectiveness', 'Effectiveness Remarks'];
export const defectsBulk = () => ({
  name: 'defects', head: BULK_HEAD, optionalCols: BULK_HEAD.filter(h => !['Date', 'Type', 'Department', 'Defect Description'].includes(h)),
  sample: [['Pune', today(), 'Customer Defect', 'Assembly', 1, 'Welding', 'ABC Motors', 'Weld porosity on bracket', 'Wrong gas flow', 'Re-inspect lot', 'Gas flow check each shift', 'Check gas flow before start', 'Yes', 'Yes', 'Pending', 'E001, E002', 'Pending', '']],
  help: 'Required: Date (yyyy-mm-dd or dd-mm-yyyy), Type (Customer Defect / Internal Rejection), Department (existing master), Defect Description. Plant is used only by Super Admin. Defect IDs are generated automatically; add photos later via Edit.',
  parse: async (rows, existing = []) => {
    const emps = new Set((await list('employees')).map(e => e.id));
    return rows.map(r => {
      const errs = [], pl = plantOf(r), date = normDate(r.Date), type = pick(DEFECT_TYPES, T(r, 'Type')), desc = T(r, 'Defect Description');
      if (pl.err) errs.push(pl.err);
      if (!date) errs.push('Date missing or invalid (use yyyy-mm-dd or dd-mm-yyyy)'); if (!type) errs.push('Type must be Customer Defect or Internal Rejection');
      if (!desc) errs.push('Defect description missing');
      const dep = T(r, 'Department') ? byName('departments', T(r, 'Department'), pl.id) : null; if (!dep) errs.push(T(r, 'Department') ? `Department "${T(r, 'Department')}" not found` : 'Department missing');
      const qty = numOr(r.Quantity, 1); if (Number.isNaN(qty) || qty < 0) errs.push('Quantity must be a number ≥ 0');
      const ts = T(r, 'Training Status') ? pick(TRAINING_STATUS, T(r, 'Training Status')) : '', ef = T(r, 'Effectiveness') ? pick(EFFECTIVENESS, T(r, 'Effectiveness')) : 'Pending';
      if (T(r, 'Training Status') && !ts) errs.push(`Training Status must be one of: ${TRAINING_STATUS.join(', ')}`); if (!ef) errs.push(`Effectiveness must be one of: ${EFFECTIVENESS.join(', ')}`);
      const codes = T(r, 'Employee Codes').split(/[,;\s]+/).map(c => c.trim().toUpperCase()).filter(Boolean), ids = [];
      for (const c of codes) { const id = `${pl.id}__${c}`; if (!emps.has(id)) errs.push(`Employee ${c} not found in this plant`); else ids.push(id); }
      const trainingRequired = yes(r['Training Required']);
      const data = { plantId: pl.id, defectId: newId(), date, defectType: type, departmentId: dep?.id || '', qty, process: T(r, 'Process'), customer: T(r, 'Customer'), description: desc, rootCause: T(r, 'Root Cause'), corrective: T(r, 'Corrective Action'), preventive: T(r, 'Preventive Action'), learning: T(r, 'Learning Identified'),
        manRelated: yes(r['Man Related']), trainingRequired, trainingStatus: ts || (trainingRequired ? 'Pending' : 'Not Required'), employeeCodes: codes.join(', '), employeeIds: ids, effectiveness: ef, effectivenessRemarks: T(r, 'Effectiveness Remarks'), source: 'bulk-upload' };
      return { label: desc.slice(0, 50) || '(blank)', errs, op: errs.length ? null : { col: 'defectLearning', data } };
    });
  }
});

export async function render(root) {
  root.innerHTML = `<div class="row g-3 mb-3">
    <div class="col-lg-4"><div class="panel"><h6>Top 5 recurring defects</h6><div class="chart-box"><canvas id="d1"></canvas></div></div></div>
    <div class="col-lg-4"><div class="panel"><h6>Customer defect vs internal rejection trend (${periodYear()})</h6><div class="chart-box"><canvas id="d2"></canvas></div></div></div>
    <div class="col-lg-4"><div class="panel"><h6>Learning identified vs implemented</h6><div class="chart-box"><canvas id="d3"></canvas></div></div></div>
    <div class="col-12"><div class="panel"><h6>Defect-learning examples – last month</h6><div id="ex" class="row g-2"></div></div></div></div><div id="dt"></div>`;
  let byDefect = new Map();
  const draw = rows => {
    const yr = rows.filter(r => (r.date || '').startsWith(periodYear())), ks = monthKeys(periodYear());
    const rec = [...groupBy(rows, r => (r.description || '').toLowerCase().trim().slice(0, 50)).entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 5);
    mk('d1', { type: 'bar', data: { labels: rec.map(([k]) => k.slice(0, 22) || '—'), datasets: [{ label: 'Occurrences', data: rec.map(([, v]) => v.length), backgroundColor: '#0b3c6f' }] }, options: { indexAxis: 'y', plugins: { legend: { display: false } } } });
    const tr = t => ks.map(k => yr.filter(r => r.defectType === t && mkey(r.date) === k).reduce((s, r) => s + (Number(r.qty) || 1), 0));
    mk('d2', { type: 'line', data: { labels: MONTHS, datasets: [{ label: 'Customer defects', data: tr('Customer Defect'), borderColor: '#eb5757', tension: .3 }, { label: 'Internal rejection', data: tr('Internal Rejection'), borderColor: '#2f80ed', tension: .3 }] } });
    const ident = ks.map(k => yr.filter(r => mkey(r.date) === k && r.learning).length), impl = ks.map(k => yr.filter(r => mkey(r.date) === k && r.learning && defectImplemented(r, byDefect)).length);
    mk('d3', { type: 'bar', data: { labels: MONTHS, datasets: [{ label: 'Identified', data: ident, backgroundColor: '#8ec5ff' }, { label: 'Implemented', data: impl, backgroundColor: '#0b3c6f' }] } });
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); const lm = d.toISOString().slice(0, 7), ex = rows.filter(r => mkey(r.date) === lm && r.learning).slice(0, 6);
    $('#ex', root).innerHTML = ex.length ? ex.map(r => `<div class="col-md-4"><div class="border rounded p-2 h-100"><div class="small text-muted">${fmtDate(r.date)} · ${esc(nm('departments', r.departmentId))} · ${esc(r.process || '')}</div><div><b>${esc((r.description || '').slice(0, 90))}</b></div><div class="small">📘 ${esc((r.learning || '').slice(0, 140))}</div></div></div>`).join('') : '<div class="text-muted">No defect learning recorded last month.</div>';
  };
  crudPage($('#dt', root), { dateKey: 'date',
    collection: 'defectLearning', title: 'Defect learning register', single: 'defect', write: canWrite('defects'), formSize: 'xxl', formCompact: true, bulk: defectsBulk(), exportName: 'defect_learning', fields, defaults: { date: today(), trainingStatus: 'Not Required', effectiveness: 'Pending', qty: 1 },
    load: async () => {
      const [rows, asg] = await Promise.all([list('defectLearning'), list('trainingAssignments')]); byDefect = groupBy(asg.filter(a => a.defectId), a => a.defectId);
      rows.forEach(r => { r.implemented = r.learning ? defectImplemented(r, byDefect) : false; }); rows.sort((a, b) => (b.date || '').localeCompare(a.date || '')); draw(rows); return rows;
    },
    columns: [plantCol(), { key: 'defectId', label: 'ID' }, { label: 'Date', render: r => fmtDate(r.date), exp: r => r.date }, { key: 'defectType', label: 'Type' }, { key: 'departmentId', label: 'Dept', lookup: 'departments' }, { key: 'process', label: 'Process' }, { key: 'customer', label: 'Customer' },
      { label: 'Defect', render: r => esc((r.description || '').slice(0, 60)), exp: r => r.description }, { label: 'Learning', render: r => esc((r.learning || '').slice(0, 50)), exp: r => r.learning },
      { label: 'Implemented', render: r => r.learning ? badge(r.implemented ? 'Completed' : 'Pending') : '', exp: r => r.implemented ? 'Yes' : 'No' }, { key: 'effectiveness', label: 'Effectiveness' }],
    filters: [{ key: 'defectType', label: 'Type', options: ['Customer Defect', 'Internal Rejection'] }, { key: 'departmentId', label: 'Dept', options: () => opts('departments', { plantId: activePlant() }) }],
    rowActions: canWrite('defects') ? [{ act: 'train', icon: 'person-plus', title: 'Create training for listed employees', show: r => r.trainingRequired && r.employeeIds?.length }] : [],
    onAction: (act, d, reload) => openForm({
      title: `Train employees on ${d.defectId}`, size: 'md', values: { dueDate: addDays(today(), 14) }, submitLabel: 'Create assignments',
      fields: [{ key: 'moduleId', label: 'Training module (optional)', type: 'select', options: () => opts('trainingModules').filter(o => !ref.byId.trainingModules[o.v]?.newJoinerApplies), col: 12 }, { key: 'dueDate', label: 'Due date', type: 'date', required: true, col: 12 }],
      onSubmit: async v => {
        const m = ref.byId.trainingModules[v.moduleId], emps = (await list('employees')).filter(e => d.employeeIds.includes(e.id));
        await batchWrite(emps.map(e => ({ col: 'trainingAssignments', data: { plantId: e.plantId, employeeId: e.id, employeeCode: e.code, employeeName: e.name, departmentId: e.departmentId, sectionId: e.sectionId || '', moduleId: v.moduleId || '', moduleName: m?.name || `Defect learning: ${(d.learning || d.description || '').slice(0, 60)}`, categoryId: m?.categoryId || 'seed_defect', type: 'existing', stage: '', status: 'Pending', dueDate: v.dueDate, attempts: 0, assessmentRequired: !!m?.assessmentRequired, defectId: d.id, source: 'defect-learning' } })));
        await save('defectLearning', d.id, { trainingStatus: 'In Progress' }, { label: d.defectId }); toast(`${emps.length} assignment(s) created`); reload();
      }
    }),
    beforeSave: async d => {
      d.plantId = isSuper() ? d.plantId : myPlant(); if (!d.defectId) d.defectId = newId();
      const codes = String(d.employeeCodes || '').split(/[,;\s]+/).map(c => c.trim().toUpperCase()).filter(Boolean), ids = [];
      for (const c of codes) { const e = await getOne('employees', `${d.plantId}__${c}`); if (!e) throw new Error(`Employee code ${c} not found in this plant.`); ids.push(e.id); }
      d.employeeIds = ids; if (d.trainingRequired && d.trainingStatus === 'Not Required') d.trainingStatus = 'Pending'; return d;
    },
    label: r => r.defectId
  });
}
