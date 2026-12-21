import { useState } from 'react';
import * as XLSX from 'xlsx';
import { Card, DataTable, Field, Loading, Modal, Page, Select, Tabs } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useAct, useApp, useLoad } from '../lib/app.jsx';
import { STAGES } from '@shared/constants.js';
import { mapAttendanceSheet, mapQfrtbSheet } from '@shared/importMap.js';
import { mergeSettings } from '@shared/frm.js';
import { fmtDMY } from '../lib/format.js';

export default function Settings() {
  const app = useApp(); const [tab, setTab] = useState(app.can('master.data', app.defaultPlant) ? 'depts' : 'timelines');
  const tabs = [...(app.can('master.plants') ? [{ value: 'plants', label: 'Plants' }] : []), { value: 'depts', label: 'Departments' }, { value: 'emps', label: 'Employees / Participants' }, { value: 'custs', label: 'Customers' }, { value: 'prods', label: 'Products' }, { value: 'timelines', label: 'Timelines & RYG' }, { value: 'email', label: 'Email Configuration' }, { value: 'maillog', label: 'Email Log' }, { value: 'import', label: 'Import PRD-F-20' }, { value: 'audit', label: 'Audit Log' }];
  return (<Page title="Master Settings" subtitle="Plants, masters, timelines, e-mail reminders, import and audit"><Tabs tabs={tabs} value={tab} onChange={setTab} />
    {tab === 'plants' && <Plants />}
    {tab === 'depts' && <Master col="departments" title="Departments" fields={[['code', 'Code'], ['name', 'Name']]} />}
    {tab === 'emps' && <Master col="employees" title="Employees / FRM participants" fields={[['name', 'Name'], ['deptId', 'Department', 'dept'], ['email', 'E-mail'], ['designation', 'Designation'], ['inFrm', 'Attends FRM', 'bool']]} />}
    {tab === 'custs' && <Master col="customers" title="Customers" fields={[['name', 'Name'], ['code', 'Code']]} />}
    {tab === 'prods' && <Master col="products" title="Products / programs" fields={[['name', 'Name'], ['code', 'Code']]} />}
    {tab === 'timelines' && <Timelines />}{tab === 'email' && <EmailConfig />}{tab === 'maillog' && <MailLog />}{tab === 'import' && <ImportTab />}{tab === 'audit' && <AuditLog />}</Page>);
}

function Plants() {
  const app = useApp(); const { act, busy } = useAct(); const [m, setM] = useState(null);
  const save = async () => { const r = await act(() => backend.call('saveMaster', { col: 'plants', id: m.id, data: { code: m.code, name: m.name, address: m.address, active: m.active !== false } }), 'Plant saved'); if (r) { setM(null); app.reloadMasters(); } };
  return (<Card title="Plants" actions={<button className="btn primary" onClick={() => setM({ active: true })}>+ Add plant</button>}><DataTable rows={app.masters.plants} columns={[{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'address', label: 'Address' }, { key: 'active', label: 'Status', value: (p) => (p.active === false ? 'Inactive' : 'Active') }, { key: 'x', label: '', render: (p) => <button className="btn sm" onClick={() => setM({ ...p })}>Edit</button> }]} />
    {m && <Modal title={m.id ? 'Edit plant' : 'Add plant'} onClose={() => setM(null)} footer={<><button className="btn" onClick={() => setM(null)}>Cancel</button><button className="btn primary" disabled={busy || !m.name || (!m.id && !m.code)} onClick={save}>Save</button></>}><div className="form"><Field label="Code (used in FRM numbers)"><input value={m.code || ''} maxLength={6} disabled={!!m.id} onChange={(e) => setM({ ...m, code: e.target.value.toUpperCase() })} /></Field><Field label="Name"><input value={m.name || ''} onChange={(e) => setM({ ...m, name: e.target.value })} /></Field><Field label="Address" wide><input value={m.address || ''} onChange={(e) => setM({ ...m, address: e.target.value })} /></Field><label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={m.active !== false} onChange={(e) => setM({ ...m, active: e.target.checked })} /> Active</label></div>{!m.id && <p className="muted">The 14 PRD-F-20 departments are created automatically for a new plant.</p>}</Modal>}</Card>);
}

function PlantPick({ value, onChange, perm = 'master.data' }) { const app = useApp(); return <Field label="Plant"><Select value={value} onChange={onChange} options={app.masters.plants.filter((p) => app.can(perm, p.id)).map((p) => ({ value: p.id, label: p.name }))} /></Field>; }

function Master({ col, title, fields }) {
  const app = useApp(); const { act, busy } = useAct(); const [pid, setPid] = useState(app.masters.plants.find((p) => p.id === app.defaultPlant && app.can('master.data', p.id))?.id || app.masters.plants.find((p) => app.can('master.data', p.id))?.id || '');
  const [m, setM] = useState(null); const rows = app.masters[col].filter((r) => r.plantId === pid);
  const depts = app.masters.departments.filter((d) => d.plantId === pid && d.active !== false);
  const save = async () => { const data = {}; for (const [k, , t] of fields) if (m[k] !== undefined) data[k] = t === 'bool' ? !!m[k] : m[k]; data.active = m.active !== false; const r = await act(() => backend.call('saveMaster', { col, plantId: pid, id: m.id, data }), 'Saved'); if (r) { setM(null); app.reloadMasters(); } };
  const toggle = async (r) => { await act(() => backend.call('saveMaster', { col, plantId: pid, id: r.id, data: { active: r.active === false } }), r.active === false ? 'Activated' : 'Deactivated'); app.reloadMasters(); };
  if (!pid) return <div className="alert warn">You do not manage master data for any plant.</div>;
  return (<Card title={title} actions={<><PlantPick value={pid} onChange={setPid} /><button className="btn primary" onClick={() => setM({ active: true, inFrm: true })}>+ Add</button></>}>
    <DataTable rows={rows} columns={[...fields.map(([k, label, t]) => ({ key: k, label, value: (r) => (t === 'dept' ? app.deptCode(r[k]) : t === 'bool' ? (r[k] === false ? 'No' : 'Yes') : r[k] || '') })), { key: 'st', label: 'Status', value: (r) => (r.active === false ? 'Inactive' : 'Active') }, { key: 'x', label: '', render: (r) => (<div className="row"><button className="btn sm" onClick={() => setM({ ...r })}>Edit</button><button className="btn sm" onClick={() => toggle(r)}>{r.active === false ? 'Activate' : 'Deactivate'}</button></div>) }]} />
    {m && <Modal title={m.id ? `Edit ${title}` : `Add ${title}`} onClose={() => setM(null)} footer={<><button className="btn" onClick={() => setM(null)}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}><div className="form">{fields.map(([k, label, t]) => (<Field key={k} label={label}>{t === 'dept' ? <Select value={m[k] || ''} onChange={(v) => setM({ ...m, [k]: v })} placeholder="—" options={depts.map((d) => ({ value: d.id, label: `${d.code} – ${d.name}` }))} /> : t === 'bool' ? <input type="checkbox" style={{ width: 'auto' }} checked={m[k] !== false} onChange={(e) => setM({ ...m, [k]: e.target.checked })} /> : <input value={m[k] || ''} onChange={(e) => setM({ ...m, [k]: e.target.value })} />}</Field>))}</div></Modal>}</Card>);
}

const useSettings = (scope) => useLoad(async () => { const g = await backend.get('application_settings', 'global'); const p = scope !== 'global' ? await backend.get('application_settings', scope) : null; return { raw: scope === 'global' ? g || {} : p || {}, merged: mergeSettings(g || {}, scope === 'global' ? {} : p || {}) }; }, [scope]);

function Timelines() {
  const app = useApp(); const { act, busy } = useAct();
  const scopes = [...(app.can('settings.global') ? [{ value: 'global', label: 'All plants (default)' }] : []), ...app.masters.plants.filter((p) => app.can('settings.plant', p.id)).map((p) => ({ value: p.id, label: p.name }))];
  const [scope, setScope] = useState(scopes[0]?.value || 'global'); const s = useSettings(scope);
  const [f, setF] = useState(null); const cur = f && f.scope === scope ? f : s.data ? { scope, stageDays: { ...s.data.merged.stageDays }, openRedDays: s.data.merged.openRedDays, prolongedDays: s.data.merged.prolongedDays, redIfNotInitiated: s.data.merged.redIfNotInitiated !== false } : null;
  if (!cur) return <Loading />;
  const set = (patch) => setF({ ...cur, ...patch });
  const save = async () => { await act(() => backend.call('saveSettings', { scope, data: { stageDays: cur.stageDays, openRedDays: +cur.openRedDays, prolongedDays: +cur.prolongedDays, redIfNotInitiated: cur.redIfNotInitiated } }), 'Timelines saved'); s.reload(); };
  return (<Card title="Corrective-action timelines & RYG thresholds" actions={<Select value={scope} onChange={(v) => { setScope(v); setF(null); }} options={scopes} />}>
    <p className="muted">Target = days after the concern's opening date. Defaults follow PRD-F-20 (Containment 24 H, Root cause / Corrective action 7 D, Validated 8 D, PFMEA / Std work / Lessons 10 D). Changes apply to concerns created afterwards.</p>
    <div className="form">{STAGES.map((st) => <Field key={st.key} label={`${st.seq}. ${st.label}`}><input type="number" min="0" max="365" value={cur.stageDays[st.key] ?? ''} onChange={(e) => set({ stageDays: { ...cur.stageDays, [st.key]: e.target.value } })} /></Field>)}
      <Field label="Overall RED when open longer than (days)"><input type="number" min="1" value={cur.openRedDays} onChange={(e) => set({ openRedDays: e.target.value })} /></Field><Field label="Escalate to Corporate QMS after (days open)"><input type="number" min="1" value={cur.prolongedDays} onChange={(e) => set({ prolongedDays: e.target.value })} /></Field>
      <label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={cur.redIfNotInitiated} onChange={(e) => set({ redIfNotInitiated: e.target.checked })} /> A stage that is not initiated is RED (PRD-F-20 rule)</label></div>
    <div style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={save}>Save timelines</button></div></Card>);
}

function EmailConfig() {
  const app = useApp(); const { act, busy } = useAct(); const isGlobal = app.can('settings.global');
  const scopes = [...(isGlobal ? [{ value: 'global', label: 'All plants (default)' }] : []), ...app.masters.plants.filter((p) => app.can('settings.plant', p.id)).map((p) => ({ value: p.id, label: p.name }))];
  const [scope, setScope] = useState(scopes[0]?.value || 'global'); const s = useSettings(scope); const [f, setF] = useState(null);
  const base = s.data?.merged; const cur = f && f.scope === scope ? f : base ? { scope, senderEmail: base.email.senderEmail || '', fromName: base.email.fromName || '', ccAlways: (base.email.ccAlways || []).join(', '), appBaseUrl: base.email.appBaseUrl || (window.location.origin + import.meta.env.BASE_URL.replace(/\/$/, '')), ...JSON.parse(JSON.stringify(base.reminders)), due: (base.reminders.dueDaysBefore || []).join(',') } : null;
  const [out, setOut] = useState('');
  if (!cur) return <Loading />;
  const set = (p) => setF({ ...cur, ...p }); const chk = (k, label) => <label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={cur[k] !== false} onChange={(e) => set({ [k]: e.target.checked })} /> {label}</label>;
  const save = async () => {
    const data = { reminders: { enabled: cur.enabled !== false, meetingDayBefore: cur.meetingDayBefore !== false, meetingSameDay: cur.meetingSameDay !== false, overdueDaily: cur.overdueDaily !== false, dueDaysBefore: String(cur.due).split(',').map((x) => x.trim()).filter(Boolean).map(Number), escalation: { ...cur.escalation }, effectiveness: { ...cur.effectiveness }, attendance: { ...cur.attendance } }, email: { fromName: cur.fromName, ccAlways: cur.ccAlways.split(',').map((x) => x.trim()).filter(Boolean), appBaseUrl: cur.appBaseUrl, ...(scope === 'global' ? { senderEmail: cur.senderEmail } : {}) } };
    await act(() => backend.call('saveSettings', { scope, data }), 'E-mail configuration saved'); s.reload();
  };
  return (<><Card title="Email configuration (Gmail API)" actions={<Select value={scope} onChange={(v) => { setScope(v); setF(null); }} options={scopes} />}>
    <div className="alert info">Gmail credentials are <b>never stored here</b>: they live in Firebase Secret Manager (<code>GMAIL_CLIENT_ID</code>, <code>GMAIL_CLIENT_SECRET</code>, <code>GMAIL_REFRESH_TOKEN</code>). See docs/GMAIL_SETUP.md. The sender must be the Gmail account that authorised the refresh token.</div>
    <div className="form"><Field label="Sender Gmail account" hint={scope !== 'global' ? 'Set at the global level only' : ''}><input type="email" disabled={scope !== 'global'} value={cur.senderEmail} onChange={(e) => set({ senderEmail: e.target.value })} /></Field><Field label="Sender display name"><input value={cur.fromName} onChange={(e) => set({ fromName: e.target.value })} /></Field>
      <Field label="Always CC (comma separated)"><input value={cur.ccAlways} onChange={(e) => set({ ccAlways: e.target.value })} /></Field><Field label="Application URL (used in e-mail links)"><input value={cur.appBaseUrl} onChange={(e) => set({ appBaseUrl: e.target.value })} /></Field></div>
    <h4>Reminder rules</h4><div className="grid g2">{chk('enabled', 'Reminders enabled')}{chk('meetingDayBefore', 'Meeting reminder – day before')}{chk('meetingSameDay', 'Meeting reminder – meeting day (with agenda)')}{chk('overdueDaily', 'Daily overdue reminder (owner + department head)')}</div>
    <div className="form" style={{ marginTop: 10 }}><Field label="Action due reminders – days before target" hint="e.g. 3,1,0"><input value={cur.due} onChange={(e) => set({ due: e.target.value })} /></Field>
      <Field label="Escalate critical overdue to Plant Head after (days overdue)"><input type="number" min="0" value={cur.escalation.plantHeadAfterOverdueDays} onChange={(e) => set({ escalation: { ...cur.escalation, plantHeadAfterOverdueDays: +e.target.value } })} /></Field>
      <Field label="Repeat escalations every (days)"><input type="number" min="1" value={cur.escalation.repeatEveryDays} onChange={(e) => set({ escalation: { ...cur.escalation, repeatEveryDays: +e.target.value } })} /></Field>
      <Field label="Effectiveness reminder – days before due"><input type="number" min="0" value={cur.effectiveness.leadDays} onChange={(e) => set({ effectiveness: { ...cur.effectiveness, leadDays: +e.target.value } })} /></Field></div>
    <div className="row wrap" style={{ marginTop: 10 }}><label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={cur.escalation.enabled !== false} onChange={(e) => set({ escalation: { ...cur.escalation, enabled: e.target.checked } })} /> Escalations enabled</label><label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={cur.effectiveness.enabled !== false} onChange={(e) => set({ effectiveness: { ...cur.effectiveness, enabled: e.target.checked } })} /> Effectiveness reminders</label><label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={cur.attendance.enabled !== false} onChange={(e) => set({ attendance: { enabled: e.target.checked } })} /> Missing-attendance reminder</label></div>
    <div className="row wrap" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={save}>Save configuration</button>
      {isGlobal && <><button className="btn" disabled={busy} onClick={async () => { const r = await act(() => backend.call('sendTestEmail', {}), 'Test e-mail sent'); if (r) setOut(`Test e-mail sent to ${r.sentTo}`); }}>Send test e-mail</button><button className="btn" disabled={busy} onClick={async () => { const r = await act(() => backend.call('runRemindersNow', {})); if (r) setOut(`Planned ${r.planned}: sent ${r.sent}, already sent ${r.skipped}, waiting for Gmail config ${r.pending}, failed ${r.failed}`); }}>Run reminders now</button></>}</div>{out && <div className="alert info" style={{ marginTop: 8 }}>{out}</div>}</Card>
    <p className="muted">Schedule (Asia/Kolkata): meeting, due, overdue, escalation and effectiveness reminders 08:00 daily · missing-attendance check 18:00 · failed e-mails retried every 30 minutes.</p></>);
}

function MailLog() {
  const app = useApp(); const { loading, error, data, reload } = useLoad(() => backend.list('email_logs', { plantIds: app.scope, orderBy: ['createdAt', 'desc'], limit: 100 }), [JSON.stringify(app.scope)]);
  if (!app.can('emaillog.view')) return <div className="alert warn">Not permitted.</div>;
  return (<Card title="Email delivery log (latest 100)" actions={<button className="btn sm" onClick={reload}>Refresh</button>}>{loading && <Loading />}{error && <Loading error={error} />}{data && <DataTable dense columns={[{ key: 'createdAt', label: 'Created', render: (r) => new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), value: (r) => r.createdAt }, { key: 'plant', label: 'Plant', value: (r) => app.plantName(r.plantId) }, { key: 'type', label: 'Type' }, { key: 'subject', label: 'Subject' }, { key: 'to', label: 'To', value: (r) => (r.to || []).join(', ') }, { key: 'status', label: 'Status' }, { key: 'attempts', label: 'Tries' }, { key: 'error', label: 'Error' }]} rows={data} />}</Card>);
}
function AuditLog() {
  const app = useApp(); const { loading, error, data } = useLoad(() => backend.list('audit_logs', { plantIds: app.scope, orderBy: ['at', 'desc'], limit: 200 }), [JSON.stringify(app.scope)]);
  if (!app.can('audit.view')) return <div className="alert warn">Not permitted.</div>;
  return (<Card title="Audit trail (latest 200)">{loading && <Loading />}{error && <Loading error={error} />}{data && <DataTable dense columns={[{ key: 'at', label: 'When', value: (r) => r.at, render: (r) => new Date(r.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) }, { key: 'plant', label: 'Plant', value: (r) => app.plantName(r.plantId) }, { key: 'by', label: 'User', value: (r) => r.byName }, { key: 'entity', label: 'Entity' }, { key: 'frmNo', label: 'FRM' }, { key: 'action', label: 'Action' }, { key: 'reason', label: 'Reason' }]} rows={data} />}</Card>);
}

function ImportTab() {
  const app = useApp(); const { act } = useAct(); const [pid, setPid] = useState(app.masters.plants.find((p) => app.can('import', p.id))?.id || ''); const [q, setQ] = useState(null); const [a, setA] = useState(null); const [log, setLog] = useState([]); const [busy, setBusy] = useState(false);
  const read = async (e) => {
    const file = e.target.files[0]; if (!file) return; const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }); const say = [];
    if (wb.Sheets.QFRTB) { const rows = XLSX.utils.sheet_to_json(wb.Sheets.QFRTB, { header: 1, range: 6, defval: null, raw: true }); const m = mapQfrtbSheet(rows, {}); setQ(m); say.push(`QFRTB: ${m.rows.length} concerns readable, ${m.skipped.length} rows skipped (no date/issue)`); } else say.push('No QFRTB sheet found');
    if (wb.Sheets.Attendance) { const at = mapAttendanceSheet(XLSX.utils.sheet_to_json(wb.Sheets.Attendance, { header: 1, defval: null, raw: true })); setA(at); say.push(`Attendance: ${at.people.length} people${at.month ? `, month ${at.month}` : ' (month not detected – cannot import)'}`); }
    setLog(say);
  };
  const run = async () => {
    setBusy(true); const say = [...log];
    try {
      let tot = { imported: 0, duplicates: 0, invalid: 0 };
      for (let i = 0; i < q.rows.length; i += 100) { const r = await backend.call('importHistorical', { plantId: pid, rows: q.rows.slice(i, i + 100) }); for (const k of Object.keys(tot)) tot[k] += r[k]; if (r.errors?.length) say.push(...r.errors); setLog([...say, `Imported ${tot.imported}/${q.rows.length}…`]); }
      say.push(`Concerns: imported ${tot.imported}, already present ${tot.duplicates}, invalid ${tot.invalid}`);
      if (a?.month) { const r = await backend.call('importAttendance', { plantId: pid, month: a.month, people: a.people }); say.push(`Attendance: ${r.marks} entries, ${r.employeesCreated} employees created`); }
      setLog(say); app.toast('Import finished'); app.reloadMasters();
    } catch (e) { setLog([...say, `Stopped: ${e.message}`]); app.toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (<Card title="Import historical data from PRD-F-20 Excel"><div className="alert info">Reads the legacy workbook sheets <b>QFRTB</b> and <b>Attendance</b>. Re-importing the same file is safe: existing items are skipped. Unknown department codes are created automatically.</div>
    <div className="form"><PlantPick value={pid} onChange={setPid} perm="import" /><Field label="PRD-F-20 workbook (.xlsx)"><input type="file" accept=".xlsx,.xlsm" onChange={read} /></Field></div>
    {log.length > 0 && <ul>{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    {q && <button className="btn primary" disabled={busy || !pid} onClick={run}>{busy ? 'Importing…' : `Import into ${app.plantName(pid)}`}</button>}
    {q && <details style={{ marginTop: 10 }}><summary>Preview first rows</summary><DataTable dense rows={q.rows.slice(0, 20).map((r, i) => ({ ...r, id: i }))} columns={[{ key: 'legacyItemNo', label: 'Item' }, { key: 'dateOpened', label: 'Opened', value: (r) => fmtDMY(r.dateOpened) }, { key: 'issueDescription', label: 'Issue' }, { key: 'deptCode', label: 'Dept' }, { key: 'actualCloseDate', label: 'Closed', value: (r) => fmtDMY(r.actualCloseDate) }]} /></details>}</Card>);
}
