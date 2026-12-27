// User management – all mutations go through the manageUser Cloud Function (Admin SDK)
import { crudPage } from '../crud.js';
import { ROLES, ref, opts, plantOpts, plantName, isSuper, myPlant, nm, state } from '../state.js';
import { callFn } from '../data.js';
import { bulkUpload, ci, plantOf, byName } from '../bulk.js';
import { workbook } from '../exporter.js';
import { $, esc, openForm, toast, badge, confirmBox, openModal } from '../ui.js';

const allowedRoles = () => isSuper() ? Object.keys(ROLES) : ['deptHead', 'trainer', 'employee'];
/** the login stores the employee record id ("plant__CODE"); the form shows just the code */
const codeOf = u => String(u.employeeId || '').split('__').slice(1).join('__');
const roleOpts = () => allowedRoles().map(r => ({ v: r, l: ROLES[r] }));

const fields = existing => [
  { key: 'name', label: 'Full name', required: true },
  { key: 'email', label: 'Email (login)', type: 'email', required: true, readonly: !!existing },
  { key: 'role', label: 'Role', type: 'select', required: true, options: roleOpts },
  isSuper() ? { key: 'plantId', label: 'Plant (not needed for Super Admin)', type: 'select', options: () => plantOpts() } : null,
  { key: 'departmentId', label: 'Department (Department Head)', type: 'select', dependsOn: 'plantId', options: v => opts('departments', { plantId: v.plantId || myPlant() }) },
  { key: 'employeeCode', label: 'Employee code (role = Employee / Trainer, links login to employee record)' },
  existing ? null : { key: 'password', label: 'Initial password (min 6 chars)', type: 'password', required: true }
];

// ---------- bulk create ----------
const genPw = () => { const L = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz', D = '23456789', r = n => crypto.getRandomValues(new Uint32Array(n)); return [...r(9)].map(x => L[x % L.length]).join('') + [...r(3)].map(x => D[x % D.length]).join(''); };
export const usersBulk = reload => ({
  title: 'Users', name: 'users', head: ['Full Name', 'Email', 'Role', 'Plant', 'Department', 'Employee Code', 'Initial Password'], optionalCols: ['Plant', 'Department', 'Employee Code', 'Initial Password'],
  sample: [['Sample Name', 'name@company.com', 'Trainer', 'Pune Plant', '', 'E1001', '']],
  help: `Roles: ${allowedRoles().map(r => ROLES[r]).join(', ')}. Leave <b>Initial Password</b> blank to auto-generate (min 6 characters if you type one). After the upload you can download the credentials once – share them securely; users can change their password with the key button in the header.`,
  parse: rows => { const seen = new Set(); return rows.map(r => {
    const T = k => String(r[k] ?? '').trim(), errs = [], name = T('Full Name'), email = T('Email').toLowerCase();
    if (!name) errs.push('Name missing'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push('Invalid email'); else if (seen.has(email)) errs.push('Duplicate email in file'); seen.add(email);
    const role = allowedRoles().find(k => ci(k, T('Role')) || ci(ROLES[k], T('Role'))); if (!role) errs.push(`Role must be one of: ${allowedRoles().map(k => ROLES[k]).join(', ')}`);
    const pl = role === 'superAdmin' ? { id: '' } : plantOf(r); if (pl.err) errs.push(pl.err);
    const dep = T('Department') ? byName('departments', T('Department'), pl.id) : null; if (T('Department') && !dep) errs.push('Department not found');
    if (['employee'].includes(role) && !T('Employee Code')) errs.push('Employee code is required for role Employee');
    const pw = T('Initial Password'); if (pw && pw.length < 6) errs.push('Password must be at least 6 characters');
    return { label: `${name} <${email}>`, errs, op: errs.length ? null : { name, email, role, plantId: pl.id, departmentId: dep?.id || '', employeeCode: T('Employee Code'), password: pw || genPw(), generated: !pw } };
  }); },
  commit: async (ops, _c, m) => {                      // one Cloud Function call per user (creates the Auth account + profile); 3 at a time
    const out = []; let i = 0;
    await Promise.all([0, 1, 2].map(async () => { while (i < ops.length) { const o = ops[i++]; try { const { generated, ...d } = o; await callFn('manageUser', { action: 'create', ...d }); out.push([o.name, o.email, ROLES[o.role], o.password, 'Created']); } catch (e) { out.push([o.name, o.email, ROLES[o.role], '', 'FAILED: ' + e.message]); } } }));
    const ok = out.filter(r => r[4] === 'Created').length;
    $('.modal-body', m.el).innerHTML = `<div class="alert alert-${ok === out.length ? 'success' : 'warning'}">${ok} user(s) created, ${out.length - ok} failed.</div><div class="table-responsive" style="max-height:340px"><table class="table table-sm"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead><tbody>${out.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td class="${r[4] === 'Created' ? 'text-success' : 'text-danger'}">${esc(r[4])}</td></tr>`).join('')}</tbody></table></div>
      <button class="btn btn-sm btn-outline-success" id="cred"><i class="bi bi-file-earmark-excel"></i> Download credentials (Excel)</button> <span class="small text-muted">This is the only time the passwords are shown.</span>`;
    $('#cred', m.el).onclick = () => workbook('new_user_credentials', { Users: [['Name', 'Email', 'Role', 'Initial password', 'Status'], ...out] });
    $('#bgo', m.el).remove(); reload(); return 'keep-open';
  },
  doneMsg: n => `${n} user(s) processed`
});

export async function render(root) {
  crudPage(root, {
    collection: 'users', title: 'Users', single: 'user', write: false, exportName: 'users',
    delOne: u => callFn('manageUser', { action: 'delete', uid: u.id }), delShow: u => u.id !== state.user?.uid, delParallel: 3,
    delWarning: 'Their sign-in is removed. Employee records, training history and results are kept.',
    columns: [{ key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { label: 'Role', render: r => esc(ROLES[r.role] || r.role), exp: r => ROLES[r.role] },
      { label: 'Plant', render: r => esc(r.plantId ? plantName(r.plantId) : '—'), exp: r => plantName(r.plantId) }, { key: 'departmentId', label: 'Dept', lookup: 'departments' }, { label: 'Employee code', render: r => esc(codeOf(r)), exp: r => codeOf(r) },
      { label: 'Status', render: r => badge(r.active ? 'Active' : 'Inactive'), exp: r => r.active ? 'Active' : 'Inactive' }],
    filters: [{ key: 'role', label: 'Role', options: Object.entries(ROLES).map(([v, l]) => ({ v, l })) }],
    toolbar: [{ id: 'add', label: 'Add user', icon: 'person-plus' }, { id: 'bulk', label: 'Bulk upload', icon: 'upload' }],
    onToolbar: (id, reload) => id === 'bulk' ? bulkUpload(usersBulk(reload)) : openForm({ title: 'Add user', fields: fields(null), values: { plantId: myPlant() || '' }, onSubmit: async v => { await callFn('manageUser', { action: 'create', ...v }); toast('User created'); reload(); } }),
    rowActions: [{ act: 'uedit', icon: 'pencil', title: 'Edit' }, { act: 'toggle', icon: 'power', title: 'Activate / deactivate', cls: 'outline-warning' }, { act: 'reset', icon: 'key', title: 'Password reset link' }, { act: 'udel', icon: 'trash', title: 'Delete user (Super Admin)', cls: 'outline-danger', show: u => isSuper() && u.id !== state.user?.uid }],
    onAction: async (act, u, reload) => {
      try {
        if (act === 'uedit') return openForm({ title: 'Edit user', fields: fields(u), values: { ...u, employeeCode: codeOf(u) }, onSubmit: async v => { await callFn('manageUser', { action: 'update', uid: u.id, ...v }); toast('Updated'); reload(); } });
        if (act === 'toggle') {
          if (!(await confirmBox(`${u.active ? 'Deactivate' : 'Activate'} ${u.name}? ${u.active ? 'They will be signed out and blocked immediately.' : ''}`, { okLabel: u.active ? 'Deactivate' : 'Activate', cls: 'warning' }))) return;
          await callFn('manageUser', { action: 'setActive', uid: u.id, active: !u.active }); toast('Done'); reload();
        }
        if (act === 'udel') {
          if (!(await confirmBox(`Delete ${u.name} (${u.email}) permanently? Their sign-in is removed and cannot be restored. The employee record, training history and results are kept.`, { okLabel: 'Delete user', cls: 'danger' }))) return;
          await callFn('manageUser', { action: 'delete', uid: u.id }); toast('User deleted'); reload(); return;
        }
        if (act === 'reset') { const r = await callFn('manageUser', { action: 'resetPassword', uid: u.id }); openModal('Password reset link', `<p>Share this one-time link with ${esc(u.name)}:</p><textarea class="form-control" rows="4" readonly>${esc(r.link)}</textarea>`, { size: 'lg' }); }
      } catch (e) { toast(e.message, 'error'); }
    }
  });
}
