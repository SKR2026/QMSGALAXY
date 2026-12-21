import { useState } from 'react';
import { Card, Confirm, DataTable, Field, Loading, Modal, Page, Select } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useAct, useApp, useLoad } from '../lib/app.jsx';
import { ROLES } from '@shared/constants.js';
import { MANAGEABLE_ROLES } from '@shared/rbac.js';

export default function Users() {
  const app = useApp(); const { act, busy } = useAct(); const [m, setM] = useState(null); const [link, setLink] = useState(''); const [confirm, setConfirm] = useState(null);
  const { loading, error, data, reload } = useLoad(() => backend.call('listUsers', { includeInactive: true }), []);
  if (!app.can('user.manage')) return <Page title="User Management"><div className="alert warn">You are not permitted to manage users.</div></Page>;
  const roles = MANAGEABLE_ROLES[app.profile.role] || []; const plants = app.masters.plants.filter((p) => app.profile.role !== 'plantQms' || app.profile.plantIds.includes(p.id));
  const corpRole = (r) => ['superAdmin', 'corporateQms', 'topManagement'].includes(r);
  const save = async () => {
    const body = { name: m.name, role: m.role, plantIds: m.plantIds || [], deptId: m.deptId || null, phone: m.phone || '' };
    const r = await act(() => backend.call('manageUser', m.id ? { action: 'update', uid: m.id, ...body } : { action: 'create', email: m.email, ...body }), m.id ? 'User updated' : 'User created');
    if (r) { setM(null); if (r.passwordSetupLink) setLink(r.passwordSetupLink); reload(); }
  };
  const toggle = (u) => act(async () => { await backend.call('manageUser', { action: 'setActive', uid: u.id, active: !u.active }); reload(); return true; }, u.active ? 'User deactivated' : 'User activated');
  const reset = async (u) => { const r = await act(() => backend.call('manageUser', { action: 'resetPassword', uid: u.id })); if (r) setLink(r.passwordSetupLink); };
  const depts = app.masters.departments.filter((d) => (m?.plantIds || []).includes(d.plantId));
  return (<Page title="User Management" subtitle="Role-based access: every user is limited to the plants assigned here" actions={<button className="btn primary" onClick={() => setM({ role: roles.includes('deptHead') ? 'deptHead' : roles[0], plantIds: plants.length === 1 ? [plants[0].id] : [] })}>+ Add user</button>}>
    {loading && <Loading />}{error && <Loading error={error} retry={reload} />}
    {data && <Card><DataTable columns={[{ key: 'name', label: 'Name' }, { key: 'email', label: 'E-mail' }, { key: 'role', label: 'Role', value: (u) => ROLES[u.role] }, { key: 'plants', label: 'Plants', value: (u) => (corpRole(u.role) ? 'All' : u.plantIds.map((p) => app.plantName(p)).join(', ')) }, { key: 'dept', label: 'Dept', value: (u) => app.deptCode(u.deptId) }, { key: 'active', label: 'Status', value: (u) => (u.active ? 'Active' : 'Inactive') },
      { key: 'x', label: '', render: (u) => (MANAGEABLE_ROLES[app.profile.role] || []).includes(u.role) && u.id !== app.profile.uid ? <div className="row"><button className="btn sm" onClick={() => setM({ ...u })}>Edit</button><button className="btn sm" onClick={() => reset(u)}>Reset password</button><button className="btn sm" onClick={() => (u.active ? setConfirm(u) : toggle(u))}>{u.active ? 'Deactivate' : 'Activate'}</button></div> : null }]} rows={data.users} pageSize={50} /></Card>}
    {m && <Modal title={m.id ? 'Edit user' : 'Add user'} onClose={() => setM(null)} footer={<><button className="btn" onClick={() => setM(null)}>Cancel</button><button className="btn primary" disabled={busy || !m.name || (!m.id && !m.email)} onClick={save}>Save</button></>}><div className="form">
      <Field label="Name"><input value={m.name || ''} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field><Field label="E-mail"><input type="email" disabled={!!m.id} value={m.email || ''} onChange={(e) => setM({ ...m, email: e.target.value })} /></Field>
      <Field label="Role"><Select value={m.role} onChange={(v) => setM({ ...m, role: v })} options={roles.map((r) => ({ value: r, label: ROLES[r] }))} /></Field><Field label="Phone"><input value={m.phone || ''} onChange={(e) => setM({ ...m, phone: e.target.value })} /></Field>
      {!corpRole(m.role) && <Field label="Plants" wide><div className="row wrap">{plants.map((p) => <label key={p.id} className="row"><input type="checkbox" style={{ width: 'auto' }} checked={(m.plantIds || []).includes(p.id)} onChange={(e) => setM({ ...m, plantIds: e.target.checked ? [...(m.plantIds || []), p.id] : m.plantIds.filter((x) => x !== p.id) })} /> {p.name}</label>)}</div></Field>}
      {['deptHead', 'participant'].includes(m.role) && <Field label="Department (for department-head actions)"><Select value={m.deptId || ''} onChange={(v) => setM({ ...m, deptId: v })} placeholder="—" options={depts.map((d) => ({ value: d.id, label: `${d.code} – ${d.name}${app.masters.plants.length > 1 ? ` (${app.plantCode(d.plantId)})` : ''}` }))} /></Field>}</div>
      {!m.id && <p className="muted">The user receives an e-mail to set a password (when Gmail is configured); otherwise a setup link is shown to you.</p>}</Modal>}
    {link && <Modal title="Password setup link" onClose={() => setLink('')}><p>Share this one-time link with the user securely:</p><textarea readOnly rows={4} value={link} onFocus={(e) => e.target.select()} /></Modal>}
    {confirm && <Confirm title="Deactivate user" text={`${confirm.name} will no longer be able to sign in.`} yes="Deactivate" onNo={() => setConfirm(null)} onYes={() => { toggle(confirm); setConfirm(null); }} />}</Page>);
}
