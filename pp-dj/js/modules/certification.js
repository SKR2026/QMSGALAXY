// Certification: approval workflow + PDF certificates
import { crudPage, plantCol } from '../crud.js';
import { ref, nm, canWrite, isEmployee, state, plantName } from '../state.js';
import { list, listBy, save } from '../data.js';
import { serverTimestamp } from '../fb.js';
import { esc, toast, badge, fmtDate, confirmBox } from '../ui.js';
import { makeCertificate, trainerOf } from '../certpdf.js';

const certNo = c => `${(ref.byId.plants[c.plantId]?.code || 'PL')}/${new Date().getFullYear()}/${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
const pdf = async c => makeCertificate({ ...c, trainerName: await trainerOf(c), departmentName: nm('departments', c.departmentId) });

export async function render(root) {
  const approve = canWrite('certification');
  crudPage(root, {
    collection: 'certificates', title: isEmployee() ? 'My Certificates' : 'Certification', write: false, exportName: 'certificates',
    load: async () => (isEmployee() ? (await listBy('certificates', 'employeeId', state.profile.employeeId)).filter(c => c.status === 'Issued') : await list('certificates')).sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || '')),
    columns: [plantCol(), { key: 'certNo', label: 'Certificate No' }, { key: 'employeeCode', label: 'Code' }, { key: 'employeeName', label: 'Employee' }, { key: 'departmentId', label: 'Dept', lookup: 'departments' },
      { key: 'moduleName', label: 'Training' }, { label: 'Score', render: r => r.score != null ? r.score + '%' : '', exp: r => r.score }, { label: 'Completed', render: r => fmtDate(r.completedDate), exp: r => r.completedDate }, { label: 'Status', render: r => badge(r.status), exp: r => r.status }],
    filters: isEmployee() ? [] : [{ key: 'status', label: 'Status', options: ['Pending Approval', 'Issued'] }],
    rowActions: [...(approve ? [{ act: 'approve', icon: 'patch-check', title: 'Approve & issue', cls: 'outline-success', show: r => r.status === 'Pending Approval' }] : []), { act: 'pdf', icon: 'file-earmark-pdf', title: 'Download PDF', show: r => r.status === 'Issued' || !isEmployee() }],
    onAction: async (act, c, reload) => {
      if (act === 'pdf') return pdf(c);
      if (!(await confirmBox(`Approve competency of ${c.employeeName} for "${c.moduleName}" and issue the certificate?`, { okLabel: 'Approve & issue', cls: 'success' }))) return;
      try {
        await save('certificates', c.id, { status: 'Issued', certNo: certNo(c), approvedBy: state.user.uid, approvedByName: state.profile.name, approvedAt: serverTimestamp(), issuedAt: serverTimestamp() }, { label: `${c.employeeCode} ${c.moduleName}` });
        toast('Certificate issued'); reload();
      } catch (e) { toast(e.message, 'error'); }
    }
  });
}
