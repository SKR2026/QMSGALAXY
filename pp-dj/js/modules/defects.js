// Defect-Based Learning: capture learning from customer defects / internal rejections and link it to training
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, activePlant, myPlant, isSuper, state, nm, periodYear } from '../state.js';
import { list, getOne, batchWrite, save } from '../data.js';
import { $, esc, openForm, toast, badge, fmtDate } from '../ui.js';
import { today, addDays, MONTHS, monthKeys, mkey, groupBy, defectImplemented } from '../calc.js';

const charts = {};
export const destroy = () => { Object.values(charts).forEach(c => c.destroy()); for (const k in charts) delete charts[k]; };
const mk = (id, cfg) => { charts[id]?.destroy(); charts[id] = new Chart(document.getElementById(id), { ...cfg, options: { maintainAspectRatio: false, ...cfg.options } }); };
const newId = () => 'DF-' + new Date().toISOString().slice(2, 7).replace('-', '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
const P = v => v?.plantId || activePlant() || myPlant();

const fields = () => [
  plantField(), { key: 'defectId', label: 'Defect ID', readonly: true, col: 3, help: 'Auto-generated' }, { key: 'date', label: 'Date', type: 'date', required: true, col: 3 },
  { key: 'defectType', label: 'Type', type: 'select', required: true, options: ['Customer Defect', 'Internal Rejection'], col: 3 }, { key: 'qty', label: 'Quantity', type: 'number', min: 0, col: 3 },
  { key: 'departmentId', label: 'Department', type: 'select', required: true, dependsOn: 'plantId', options: v => opts('departments', { plantId: P(v) }), col: 4 },
  { key: 'process', label: 'Process', col: 4 }, { key: 'customer', label: 'Customer', col: 4 },
  { key: 'description', label: 'Defect description', type: 'textarea', required: true, col: 12 }, { key: 'photo', label: 'Defect photograph', type: 'file', accept: 'image/*', folder: 'defects', col: 6 }, { key: 'attachment', label: 'Supporting document', type: 'file', folder: 'defects', col: 6 },
  { key: 'rootCause', label: 'Root cause', type: 'textarea', col: 6 }, { key: 'corrective', label: 'Corrective action', type: 'textarea', col: 6 }, { key: 'preventive', label: 'Preventive action', type: 'textarea', col: 6 },
  { key: 'learning', label: 'Learning identified', type: 'textarea', col: 6 },
  { key: 'manRelated', label: 'Man-related defect', type: 'checkbox', col: 3, help: 'Caused by operator skill / handling – drives “Defect mapping with man”' }, { key: 'trainingRequired', label: 'Training required', type: 'checkbox', col: 3 }, { key: 'trainingStatus', label: 'Training completion status', type: 'select', options: ['Not Required', 'Pending', 'In Progress', 'Completed'], col: 3 },
  { key: 'employeeCodes', label: 'Employees to be trained (codes, comma-separated)', col: 6 },
  { key: 'effectiveness', label: 'Effectiveness verification', type: 'select', options: ['Pending', 'Verified – Effective', 'Verified – Not Effective'], col: 4 }, { key: 'effectivenessRemarks', label: 'Verification remarks', col: 8 }
];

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
    collection: 'defectLearning', title: 'Defect learning register', single: 'defect', write: canWrite('defects'), formSize: 'xl', exportName: 'defect_learning', fields, defaults: { date: today(), trainingStatus: 'Not Required', effectiveness: 'Pending', qty: 1 },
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
