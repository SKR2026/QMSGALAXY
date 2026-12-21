import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Field, Page, Select } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useApp, useAct, useLoad } from '../lib/app.jsx';
import { istToday } from '../lib/format.js';
import { PRIORITIES } from '@shared/constants.js';

export default function NewConcern() {
  const app = useApp(); const nav = useNavigate(); const { act, busy } = useAct();
  const plants = app.masters.plants.filter((p) => p.active !== false && app.can('concern.create', p.id));
  const [f, setF] = useState({ plantId: app.defaultPlant && plants.some((p) => p.id === app.defaultPlant) ? app.defaultPlant : plants[0]?.id || '', dateOpened: istToday(), source: 'CC', priority: 'Normal', customerConcernNo: '', customerId: '', productId: '', productName: '', whoCalled: '', whoAnswered: '', issueDescription: '', deptId: '', ownerUserId: '', ownerName: '', nextReportDate: '', forecastCloseDate: '' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const users = useLoad(() => (f.plantId ? backend.call('listUsers', { plantId: f.plantId }) : { users: [] }), [f.plantId]);
  useEffect(() => { setF((x) => ({ ...x, deptId: '', ownerUserId: '', customerId: '', productId: '' })); }, [f.plantId]);
  if (!plants.length) return <Page title="Create New Concern"><div className="alert warn">You do not have permission to create concerns.</div></Page>;
  const depts = app.masters.departments.filter((d) => d.plantId === f.plantId && d.active !== false);
  const custs = app.masters.customers.filter((d) => d.plantId === f.plantId && d.active !== false);
  const prods = app.masters.products.filter((d) => d.plantId === f.plantId && d.active !== false && (!f.customerId || !d.customerId || d.customerId === f.customerId));
  const ulist = (users.data?.users || []);
  const submit = async (e) => {
    e.preventDefault();
    const cust = custs.find((c) => c.id === f.customerId); const prod = prods.find((p) => p.id === f.productId);
    const body = { ...f, customerName: cust?.name || '', productName: prod?.name || f.productName };
    for (const k of ['nextReportDate', 'forecastCloseDate', 'ownerUserId']) if (!body[k]) delete body[k];
    if (!body.ownerUserId && !body.ownerName) return app.toast('Select or type the action owner', 'err');
    const r = await act(() => backend.call('createConcern', body), 'Concern created');
    if (r) nav(`/concerns/${r.id}`);
  };
  return (<Page title="Create New Concern" subtitle="A unique FRM number is generated automatically; the 10 corrective-action stages are created with the plant's target timelines">
    <Card><form className="form" onSubmit={submit}>
      <Field label="Plant *"><Select value={f.plantId} onChange={set('plantId')} options={plants.map((p) => ({ value: p.id, label: p.name }))} /></Field>
      <Field label="Date opened *"><input type="date" max={istToday()} value={f.dateOpened} onChange={(e) => set('dateOpened')(e.target.value)} required /></Field>
      <Field label="Who called"><input value={f.whoCalled} onChange={(e) => set('whoCalled')(e.target.value)} /></Field>
      <Field label="Who answered"><input value={f.whoAnswered} onChange={(e) => set('whoAnswered')(e.target.value)} /></Field>
      <Field label="Source"><Select value={f.source} onChange={set('source')} options={[{ value: 'CC', label: 'Customer concern (CC)' }, { value: 'INT', label: 'Internal (INT)' }]} /></Field>
      <Field label="Customer concern # / Field rep ranking"><input value={f.customerConcernNo} onChange={(e) => set('customerConcernNo')(e.target.value)} /></Field>
      <Field label="Customer"><Select value={f.customerId} onChange={set('customerId')} placeholder="— select —" options={custs.map((c) => ({ value: c.id, label: c.name }))} /></Field>
      <Field label="Program / product" hint="Pick from master or type below"><Select value={f.productId} onChange={set('productId')} placeholder="— type below —" options={prods.map((p) => ({ value: p.id, label: p.name }))} /></Field>
      {!f.productId && <Field label="Product name (free text)"><input value={f.productName} onChange={(e) => set('productName')(e.target.value)} /></Field>}
      <Field label="Issue description *" wide><textarea rows={3} required minLength={3} value={f.issueDescription} onChange={(e) => set('issueDescription')(e.target.value)} /></Field>
      <Field label="Department *"><Select value={f.deptId} onChange={set('deptId')} placeholder="— select —" options={depts.map((d) => ({ value: d.id, label: `${d.code} – ${d.name}` }))} aria-label="Department" required /></Field>
      <Field label="Action owner *" hint="Owners who are system users receive reminders"><Select value={f.ownerUserId} onChange={set('ownerUserId')} placeholder="— not a user (type name) —" options={ulist.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))} aria-label="Action owner" /></Field>
      {!f.ownerUserId && <Field label="Owner name (free text)"><input value={f.ownerName} onChange={(e) => set('ownerName')(e.target.value)} /></Field>}
      <Field label="Priority"><Select value={f.priority} onChange={set('priority')} options={PRIORITIES.map((p) => ({ value: p, label: p }))} /></Field>
      <Field label="Next report date by owner"><input type="date" value={f.nextReportDate} onChange={(e) => set('nextReportDate')(e.target.value)} /></Field>
      <Field label="Forecast closed date"><input type="date" value={f.forecastCloseDate} onChange={(e) => set('forecastCloseDate')(e.target.value)} /></Field>
      <div className="row wide" style={{ gridColumn: '1/-1' }}><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Create concern'}</button><button type="button" className="btn" onClick={() => nav('/board')}>Cancel</button></div>
    </form></Card></Page>);
}
