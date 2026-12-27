// Existing-employee training: regular, refresher, skill, inter-process, new product, absence, quality, safety, customer, management-assigned
import { crudPage, plantCol } from '../crud.js';
import { ref, opts, canWrite, activePlant, nm } from '../state.js';
import { list, remove } from '../data.js';
import { esc, toast } from '../ui.js';
import { assignmentCols, assignmentActions, handleAssignmentAction, assignWizard, effStatus } from '../lib/assign.js';
import { plantCol as pc } from '../crud.js';

export async function render(root) {
  const write = canWrite('existing');
  crudPage(root, { dateKey: 'dueDate',
    title: 'Existing Employee Training', collection: 'trainingAssignments', write: false, exportName: 'existing_employee_training', pageSize: 30,
    delOne: a => remove('trainingAssignments', a.id, `${a.employeeCode} ${a.moduleName}`, a.plantId), delShow: a => a.status !== 'Completed', delWarning: 'Completed trainings cannot be selected.',
    label: a => `${a.employeeCode} ${a.moduleName}`,
    load: async () => (await list('trainingAssignments')).filter(a => a.type !== 'newJoiner' && a.type !== 'learning').sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '')),
    columns: [plantCol(), ...assignmentCols().filter(c => c.label !== 'Stage'), { key: 'categoryId', label: 'Category', lookup: 'trainingCategories' }, { key: 'trainerName', label: 'Trainer' }],
    filters: [
      { key: 'categoryId', label: 'Category', options: () => ref.trainingCategories.filter(c => c.kind !== 'New Joiner').map(c => ({ v: c.id, l: c.name })) },
      { key: 'departmentId', label: 'Department', options: () => opts('departments', { plantId: activePlant() }) },
      { get: effStatus, label: 'Status', options: ['Pending', 'In Progress', 'Assessment Pending', 'Reassessment Required', 'Overdue', 'Completed', 'Failed', 'Cancelled'] }],
    toolbar: write ? [{ id: 'assign', label: 'Assign training', icon: 'person-plus' }] : [],
    onToolbar: (id, reload) => assignWizard({ onDone: reload }),
    rowActions: write ? assignmentActions : [],
    onAction: (act, a, reload) => handleAssignmentAction(act, a, reload)
  });
}
