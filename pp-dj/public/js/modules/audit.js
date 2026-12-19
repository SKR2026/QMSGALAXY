// Audit trail (immutable activityLogs)
import { crudPage, plantCol } from '../crud.js';
import { list } from '../data.js';
import { orderBy, limit } from '../fb.js';
import { fmtTs, esc } from '../ui.js';

export async function render(root) {
  crudPage(root, {
    collection: 'activityLogs', title: 'Audit Trail (latest 500)', write: false, pageSize: 30, exportName: 'audit_trail',
    load: () => list('activityLogs', [orderBy('createdAt', 'desc'), limit(500)]),
    columns: [{ label: 'Time', render: r => fmtTs(r.createdAt), exp: r => fmtTs(r.createdAt) }, { key: 'userName', label: 'User' }, { key: 'role', label: 'Role' }, plantCol(),
      { key: 'action', label: 'Action' }, { key: 'entity', label: 'Entity' }, { key: 'entityId', label: 'Record' }, { label: 'Detail', render: r => esc(r.detail) , exp: r => r.detail }],
    filters: [{ key: 'action', label: 'Action', options: ['CREATE', 'UPDATE', 'DELETE', 'TRANSFER', 'USER', 'ASSESSMENT', 'COMPLETE'] }, { key: 'entity', label: 'Entity', options: ['employees', 'trainingPlans', 'trainingAssignments', 'users', 'skillMatrices', 'competencyRecords', 'certificates', 'learningMaterials', 'defectLearning', 'plants', 'trainingModules'] }]
  });
}
