// DOJO Learning Library: central digital library with revision tracking and employee-wise learning assignments
import { crudPage, plantField, plantCol } from '../crud.js';
import { ref, opts, canWrite, isSuper, isEmployee, activePlant, myPlant, state, nm } from '../state.js';
import { list, listBy, getOne } from '../data.js';
import { esc, badge, fmtDate, openModal, tableView } from '../ui.js';
import { today, addDays } from '../calc.js';
import { assignWizard } from '../lib/assign.js';
import { openMaterial, assignmentFor } from '../lib/readflow.js';

const CATS = ['PDF Document', 'PowerPoint Presentation', 'Training Video', 'Work Instruction', 'SOP', 'Quality Alert', 'Safety Instruction', 'Defect Photograph', 'Process Learning Document'];

export async function render(root) {
  const exams = (await list('assessments', [], { shared: true })).filter(a => a.active !== false && a.method === 'MCQ (online)' && a.questions?.length);
  const write = canWrite('library'), emp = isEmployee() ? await getOne('employees', state.profile.employeeId) : null;
  crudPage(root, {
    collection: 'learningMaterials', title: 'DOJO Learning Library', single: 'learning material', write, canDelete: isSuper(), shared: true, exportName: 'learning_library', formSize: 'lg',
    defaults: { status: 'Active', version: '1.0', plantId: isSuper() ? 'ALL' : undefined },
    fields: [plantField(true), { key: 'title', label: 'Title', required: true }, { key: 'category', label: 'Category', type: 'select', required: true, options: CATS, col: 4 },
      { key: 'departmentId', label: 'Department (blank = all)', type: 'select', dependsOn: 'plantId', options: v => opts('departments', { plantId: v.plantId || activePlant() }), col: 4 },
      { key: 'version', label: 'Revision / version', required: true, col: 2 }, { key: 'status', label: 'Status', type: 'select', required: true, options: ['Active', 'Obsolete'], col: 2 },
      { key: 'file', label: 'File (PDF / PPT / video / image)', type: 'file', folder: 'library', required: true, col: 12 },
      { key: 'moduleId', label: 'Training module (optional) – employees assigned this module get a “Read material” button for this file', type: 'select', options: () => opts('trainingModules'), col: 12 },
      { key: 'examId', label: 'Exam after reading (optional) – employee is asked to take it; passing issues the certificate automatically', type: 'select', options: () => exams.map(a => ({ v: a.id, l: `${a.title} – ${ref.byId.trainingModules[a.moduleId]?.name || ''}` })), col: 12 },
      { key: 'revisionNote', label: 'Revision note (what changed)', type: 'textarea', col: 12 }, { key: 'description', label: 'Description', type: 'textarea', col: 12 }],
    load: async () => {
      let rows = (await list('learningMaterials', [], { shared: true })).sort((a, b) => (a.title || '').localeCompare(b.title));
      if (emp) rows = rows.filter(m => m.status !== 'Obsolete' && (!m.departmentId || m.departmentId === emp.departmentId)); return rows;
    },
    columns: [plantCol(), { key: 'title', label: 'Title' }, { key: 'category', label: 'Category' }, { key: 'scope', label: 'Scope' }, { key: 'departmentId', label: 'Department', lookup: 'departments' }, { key: 'version', label: 'Rev' },
      { label: 'Status', render: r => badge(r.status), exp: r => r.status }, { label: 'Exam', render: r => r.examId ? '<i class="bi bi-patch-check text-success"></i> Yes' : '', exp: r => r.examId ? 'Yes' : '' }, { label: 'File', render: r => esc(r.file?.name || ''), exp: r => r.file?.name }],
    filters: [{ key: 'category', label: 'Category', options: CATS }, { key: 'scope', label: 'Scope', options: ['Corporate', 'Plant', 'Department'] }, { key: 'status', label: 'Status', options: ['Active', 'Obsolete'] }],
    rowActions: [{ act: 'view', icon: 'eye', title: 'Read online', cls: 'outline-primary' }, ...(write ? [{ act: 'assign', icon: 'person-plus', title: 'Assign to employees' }, { act: 'who', icon: 'people', title: 'Assignment status' }, { act: 'rev', icon: 'clock-history', title: 'Revision history' }] : [])],
    onAction: async (act, m, reload) => {
      if (act === 'view') { const mine = emp ? await listBy('trainingAssignments', 'employeeId', emp.id) : []; return openMaterial(m, assignmentFor(m, mine), { assessments: exams, code: emp?.code, onDone: reload }); }
      if (act === 'rev') {
        const revs = [...(m.revisions || []), { version: m.version, file: m.file, date: 'current', note: m.revisionNote }];
        return openModal(`Revision history – ${m.title}`, `<table class="table table-sm"><thead><tr><th>Rev</th><th>Date</th><th>Note</th><th>File</th></tr></thead><tbody>${revs.reverse().map(r => `<tr><td>${esc(r.version)}</td><td>${esc(r.date)}</td><td>${esc(r.note || '')}</td><td>${r.file?.url ? `<a href="${esc(r.file.url)}" target="_blank">${esc(r.file.name || 'file')}</a>` : ''}</td></tr>`).join('')}</tbody></table>`);
      }
      if (act === 'who') {
        const rows = await listBy('trainingAssignments', 'materialId', m.id);
        const mm = openModal(`Assigned – ${m.title}`, '<div data-t></div>'); return tableView(mm.el.querySelector('[data-t]'), { cols: [{ label: 'Code', render: r => esc(r.employeeCode) }, { label: 'Employee', render: r => esc(r.employeeName) }, { label: 'Assigned by', render: r => fmtDate(r.dueDate) }, { label: 'Acknowledged', render: r => r.ackAt ? badge('Completed').replace('Completed', fmtDate(r.ackAt)) : badge('Pending') }], rows, pageSize: 20 });
      }
      const pid = m.plantId === 'ALL' ? (activePlant() || myPlant() || '') : m.plantId;
      const ex = exams.find(a => a.id === m.examId);       // a linked exam: assign under the exam's training module so the exam, result and certificate work
      assignWizard({ plan: { virtual: true, id: 'MAT_' + m.id, title: m.title, plantId: pid, plannedDate: addDays(today(), 14), departmentId: m.departmentId, moduleId: ex?.moduleId || m.moduleId }, type: 'learning', defaults: { extra: { materialId: m.id, examId: ex ? ex.id : '', ...(ex ? { assessmentRequired: true } : {}) } }, onDone: reload });
    },
    beforeSave: async (d, ex) => {
      d.scope = d.plantId === 'ALL' ? 'Corporate' : d.departmentId ? 'Department' : 'Plant';
      d.revisions = ex?.revisions || [];
      if (ex && ex.file?.url && d.file?.url !== ex.file.url) d.revisions = [...d.revisions, { version: ex.version, file: ex.file, date: today(), note: ex.revisionNote || '' }];   // keep previous revision
      return d;
    }
  });
}
