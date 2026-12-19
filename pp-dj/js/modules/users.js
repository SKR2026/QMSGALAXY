// User management – all mutations go through the manageUser Cloud Function (Admin SDK)
import { crudPage } from '../crud.js';
import { ROLES, ref, opts, plantOpts, plantName, isSuper, myPlant, nm } from '../state.js';
import { callFn } from '../data.js';
import { esc, openForm, toast, badge, confirmBox, openModal } from '../ui.js';

const allowedRoles = () => isSuper() ? Object.keys(ROLES) : ['deptHead', 'trainer', 'employee'];
const roleOpts = () => allowedRoles().map(r => ({ v: r, l: ROLES[r] }));

const fields = existing => [
  { key: 'name', label: 'Full name', required: true },
  { key: 'email', label: 'Email (login)', type: 'email', required: true, readonly: !!existing },
  { key: 'role', label: 'Role', type: 'select', required: true, options: roleOpts },
  isSuper() ? { key: 'plantId', label: 'Plant (not needed for Super Admin)', type: 'select', options: () => plantOpts() } : null,
  { key: 'departmentId', label: 'Department (Department Head)', type: 'select', dependsOn: 'plantId', options: v => opts('departments', { plantId: v.plantId || myPlant() }) },
  { key: 'employeeCode', label: 'Employee code (role = Employee / Trainer, links login to employee record)' },
  existing ? null : { key: 'password', label: 'Initial password (min 8 chars)', type: 'password', required: true }
];

export async function render(root) {
  crudPage(root, {
    collection: 'users', title: 'Users', single: 'user', write: false, exportName: 'users',
    columns: [{ key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { label: 'Role', render: r => esc(ROLES[r.role] || r.role), exp: r => ROLES[r.role] },
      { label: 'Plant', render: r => esc(r.plantId ? plantName(r.plantId) : '—'), exp: r => plantName(r.plantId) }, { key: 'departmentId', label: 'Dept', lookup: 'departments' },
      { label: 'Status', render: r => badge(r.active ? 'Active' : 'Inactive'), exp: r => r.active ? 'Active' : 'Inactive' }],
    filters: [{ key: 'role', label: 'Role', options: Object.entries(ROLES).map(([v, l]) => ({ v, l })) }],
    toolbar: [{ id: 'add', label: 'Add user', icon: 'person-plus' }],
    onToolbar: (id, reload) => openForm({ title: 'Add user', fields: fields(null), values: { plantId: myPlant() || '' }, onSubmit: async v => { await callFn('manageUser', { action: 'create', ...v }); toast('User created'); reload(); } }),
    rowActions: [{ act: 'uedit', icon: 'pencil', title: 'Edit' }, { act: 'toggle', icon: 'power', title: 'Activate / deactivate', cls: 'outline-warning' }, { act: 'reset', icon: 'key', title: 'Password reset link' }],
    onAction: async (act, u, reload) => {
      try {
        if (act === 'uedit') return openForm({ title: 'Edit user', fields: fields(u), values: u, onSubmit: async v => { await callFn('manageUser', { action: 'update', uid: u.id, ...v }); toast('Updated'); reload(); } });
        if (act === 'toggle') {
          if (!(await confirmBox(`${u.active ? 'Deactivate' : 'Activate'} ${u.name}? ${u.active ? 'They will be signed out and blocked immediately.' : ''}`, { okLabel: u.active ? 'Deactivate' : 'Activate', cls: 'warning' }))) return;
          await callFn('manageUser', { action: 'setActive', uid: u.id, active: !u.active }); toast('Done'); reload();
        }
        if (act === 'reset') { const r = await callFn('manageUser', { action: 'resetPassword', uid: u.id }); openModal('Password reset link', `<p>Share this one-time link with ${esc(u.name)}:</p><textarea class="form-control" rows="4" readonly>${esc(r.link)}</textarea>`, { size: 'lg' }); }
      } catch (e) { toast(e.message, 'error'); }
    }
  });
}
