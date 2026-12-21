import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, Confirm, Dot, Field, Loading, Modal, Page, Ryg, Select, Tabs } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useAct, useApp, useLoad } from '../lib/app.jsx';
import { fmtDMY, istToday } from '../lib/format.js';
import { PRIORITIES, STAGES } from '@shared/constants.js';
import { effectivenessStatus, stageStatus } from '@shared/ryg.js';

const load = async (id) => {
  const c = await backend.get('frm_concerns', id); if (!c) throw new Error('Concern not found or you do not have access');
  const stages = await backend.list('corrective_actions', { plantIds: [c.plantId], where: [['concernId', '==', id]] });
  return { c, stages: Object.fromEntries(stages.map((s) => [s.stageKey, s])) };
};

export default function ConcernDetail() {
  const { id } = useParams(); const app = useApp(); const nav = useNavigate(); const { act } = useAct(); const today = istToday();
  const { loading, error, data, reload } = useLoad(() => load(id), [id]);
  const [modal, setModal] = useState(null); const [tab, setTab] = useState('stages');
  if (loading && !data) return <Page title="Concern"><Loading /></Page>;
  if (error) return <Page title="Concern"><Loading error={error} /></Page>;
  const { c, stages } = data; const closed = c.status === 'closed';
  const manage = app.can('stage.manage', c.plantId); const canEdit = app.can('concern.edit', c.plantId);
  const done = async (fn, msg) => { const r = await act(fn, msg); if (r !== undefined) { setModal(null); reload(); } return r; };
  return (<Page title={<span>{c.frmNo} <Ryg v={c.ryg} label={{ R: 'RED', Y: 'YELLOW', G: 'GREEN' }[c.ryg]} /> {c.deleted && <span className="tag crit">DELETED</span>}</span>} subtitle={`${app.plantName(c.plantId)} · ${app.deptName(c.deptId)} · ${closed ? 'Closed' : 'Open'} · ${c.ageDays ?? ''} day(s)${c.rygOverride ? ' · RYG overridden (approved)' : ''}`}
    actions={<>{canEdit && !closed && !c.deleted && <button className="btn" onClick={() => setModal({ t: 'edit' })}>Edit</button>}{app.can('concern.close', c.plantId) && !closed && !c.deleted && <button className="btn primary" onClick={() => setModal({ t: 'close' })}>Close concern</button>}
      {closed && app.can('concern.reopen', c.plantId) && <button className="btn" onClick={() => setModal({ t: 'reopen' })}>Re-open</button>}
      {app.can('ryg.override', c.plantId) && !c.deleted && <button className="btn" onClick={() => setModal({ t: 'ryg' })}>RYG override</button>}
      {app.can('concern.delete', c.plantId) && !c.deleted && <button className="btn danger" onClick={() => setModal({ t: 'delete' })}>Delete</button>}
      {c.deleted && app.can('concern.delete', c.plantId) && <button className="btn" onClick={() => done(() => backend.call('restoreConcern', { concernId: c.id }), 'Restored')}>Restore</button>}
      <button className="btn" onClick={() => nav('/board')}>← Board</button></>}>
    <Card title="Concern details"><div className="grid g3" style={{ fontSize: 13 }}>
      <div><b>Issue</b><br />{c.issueDescription}</div><div><b>Customer / product</b><br />{[c.customerName, c.productName].filter(Boolean).join(' – ') || '—'}<br /><span className="muted">{c.source === 'CC' ? 'Customer concern' : 'Internal'} {c.customerConcernNo}</span></div>
      <div><b>Owner</b><br />{c.ownerName}<br /><span className="muted">{c.ownerEmail}</span></div>
      <div><b>Opened</b> {fmtDMY(c.dateOpened)} (wk {c.openingWeek})<br /><b>Who called / answered</b> {c.whoCalled || '—'} / {c.whoAnswered || '—'}</div>
      <div><b>Forecast close</b> {fmtDMY(c.forecastCloseDate) || '—'} (wk {c.forecastWeek ?? '—'})<br /><b>Next report</b> {fmtDMY(c.nextReportDate) || '—'}</div>
      <div><b>Actual close</b> {fmtDMY(c.actualCloseDate) || '—'} (wk {c.closingWeek ?? '—'})<br /><b>Customer closed</b> {fmtDMY(c.customerCloseDate) || '—'}<br /><b>Days to close</b> {c.avgDaysToClose ?? '—'} · <b>Priority</b> {c.priority}</div></div>
      {c.rygOverride && <div className="alert info" style={{ marginTop: 8 }}>RYG override <Ryg v={c.rygOverride.value} /> approved by {c.rygOverride.approvedByName}: {c.rygOverride.reason}</div>}</Card>
    <Tabs value={tab} onChange={setTab} tabs={[{ value: 'stages', label: 'Corrective actions (10 stages)' }, ...(closed ? [{ value: 'eff', label: 'Effectiveness checks' }] : []), ...(app.can('audit.view', c.plantId) ? [{ value: 'audit', label: 'Audit trail' }] : [])]} />
    {tab === 'stages' && (<Card><div className="tablewrap"><table className="tbl dense"><thead><tr><th>#</th><th>Stage</th><th>Responsible</th><th>Target</th><th>Actual</th><th>RYG</th><th>Remarks</th><th>Docs</th><th>Verified</th><th /></tr></thead><tbody>
      {STAGES.map((sd) => { const s = stages[sd.key]; if (!s) return null; const st = closed && !s.actualDate && !s.na ? 'NA' : stageStatus(s, today); const mine = s.responsibleId === app.profile.uid || c.ownerUserId === app.profile.uid || (app.profile.role === 'deptHead' && app.profile.deptId === c.deptId);
        return (<tr key={sd.key} className={`stage-row ${st === 'R' ? 'late' : ''}`}><td>{sd.seq}</td><td><b>{sd.label}</b></td><td>{s.responsibleName || '—'}</td><td className="nowrap">{fmtDMY(s.targetDate)}{s.targetHistory?.length ? <span title={`Revised ${s.targetHistory.length}×`}> ⟳</span> : null}</td><td className="nowrap">{fmtDMY(s.actualDate) || (s.na ? 'N/A' : '')}</td><td><Dot v={st} /></td><td style={{ maxWidth: 260 }}>{s.remarks}</td><td>{s.evidence?.length || ''}</td><td>{s.verification?.status === 'verified' ? '✔' : s.verification?.status === 'rejected' ? '✖' : ''}</td>
          <td>{!closed && !c.deleted && (manage || mine) && <button className="btn sm" onClick={() => setModal({ t: 'stage', s })}>Update</button>}</td></tr>); })}</tbody></table></div></Card>)}
    {tab === 'eff' && <EffTab c={c} app={app} today={today} onRecord={(m) => setModal({ t: 'eff', m })} />}
    {tab === 'audit' && <AuditTab c={c} />}
    {modal?.t === 'stage' && <StageModal c={c} s={modal.s} manage={manage} users={app} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    {modal?.t === 'edit' && <EditModal c={c} app={app} onClose={() => setModal(null)} onSave={(patch, reason) => done(() => backend.call('updateConcern', { concernId: c.id, patch, reason }), 'Saved')} />}
    {modal?.t === 'close' && <CloseModal c={c} stages={stages} app={app} onClose={() => setModal(null)} onSave={(b) => done(() => backend.call('closeConcern', { concernId: c.id, ...b }), 'Concern closed')} />}
    {modal?.t === 'reopen' && <Confirm title="Re-open concern" text="Re-opening cancels the pending effectiveness checks." needReason yes="Re-open" onNo={() => setModal(null)} onYes={(reason) => done(() => backend.call('reopenConcern', { concernId: c.id, reason }), 'Re-opened')} />}
    {modal?.t === 'delete' && <Confirm title="Delete concern" text="The record is soft-deleted (kept in the audit trail) and can be restored." needReason yes="Delete" onNo={() => setModal(null)} onYes={(reason) => done(async () => { await backend.call('deleteConcern', { concernId: c.id, reason }); return true; }, 'Deleted')} />}
    {modal?.t === 'ryg' && <RygModal c={c} onClose={() => setModal(null)} onSave={(value, reason) => done(() => backend.call('overrideRyg', { concernId: c.id, value, reason }), 'RYG updated')} />}
    {modal?.t === 'eff' && <EffModal c={c} m={modal.m} onClose={() => setModal(null)} onSave={(b) => done(() => backend.call('saveEffectiveness', { concernId: c.id, month: modal.m, ...b }), 'Effectiveness check saved')} />}
  </Page>);
}

function StageModal({ c, s, manage, onClose, onSaved }) {
  const app = useApp(); const { act, busy } = useAct();
  const users = useLoad(() => backend.call('listUsers', { plantId: c.plantId }), [c.plantId]);
  const [f, setF] = useState({ responsibleId: s.responsibleId || '', responsibleName: s.responsibleName || '', targetDate: s.targetDate || '', actualDate: s.actualDate || '', initiated: !!s.initiated, na: !!s.na, remarks: s.remarks || '', vStatus: s.verification?.status || 'pending', vNote: s.verification?.note || '', reason: '' });
  const [ev, setEv] = useState(s.evidence || []); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const patch = { remarks: f.remarks, initiated: f.initiated, actualDate: f.actualDate || null };
    if (manage) {
      if (f.targetDate !== s.targetDate) patch.targetDate = f.targetDate; if (f.na !== !!s.na) patch.na = f.na;
      if (f.responsibleId !== (s.responsibleId || '')) patch.responsibleId = f.responsibleId || null; if (!f.responsibleId && f.responsibleName !== s.responsibleName) patch.responsibleName = f.responsibleName;
      if (f.vStatus !== (s.verification?.status || 'pending') || f.vNote !== (s.verification?.note || '')) patch.verification = { status: f.vStatus, note: f.vNote };
    }
    for (const k of ['remarks', 'initiated']) if (patch[k] === (k === 'remarks' ? s.remarks || '' : !!s.initiated)) delete patch[k];
    if ((patch.actualDate || null) === (s.actualDate || null)) delete patch.actualDate;
    if (!Object.keys(patch).length) return onClose();
    const r = await act(() => backend.call('updateStage', { concernId: c.id, stageKey: s.stageKey, patch, reason: f.reason }), 'Stage updated'); if (r) onSaved();
  };
  const upload = async (e) => {
    const file = e.target.files[0]; if (!file) return; if (file.size > 10 * 1024 * 1024) return app.toast('File must be under 10 MB', 'err');
    const path = `plants/${c.plantId}/concerns/${c.id}/${s.stageKey}_${Date.now()}_${file.name.replace(/[^\w.-]/g, '_')}`;
    const r = await act(async () => { await backend.upload(path, file); return backend.call('addEvidence', { concernId: c.id, stageKey: s.stageKey, path, name: file.name, contentType: file.type, size: file.size }); }, 'Document attached');
    if (r) setEv((x) => [...x, { path, name: file.name }]); e.target.value = '';
  };
  const open = async (p) => window.open(await backend.url(p), '_blank', 'noopener');
  const needReason = manage && f.targetDate > (s.targetDate || '');
  return (<Modal wide title={`${STAGES.find((x) => x.key === s.stageKey).label} – ${c.frmNo}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
    <div className="form">
      <Field label="Responsible person">{manage ? <Select value={f.responsibleId} onChange={set('responsibleId')} placeholder={f.responsibleName ? `${f.responsibleName} (free text)` : '— select —'} options={(users.data?.users || []).map((u) => ({ value: u.id, label: u.name }))} /> : <input value={s.responsibleName} readOnly />}</Field>
      <Field label="Target date"><input type="date" value={f.targetDate} disabled={!manage} onChange={(e) => set('targetDate')(e.target.value)} /></Field>
      <Field label="Actual completion date"><input type="date" max={istToday()} value={f.actualDate} onChange={(e) => set('actualDate')(e.target.value)} /></Field>
      <Field label="Status"><div className="row"><label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={f.initiated} onChange={(e) => set('initiated')(e.target.checked)} /> Initiated / in progress</label>{manage && <label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={f.na} onChange={(e) => set('na')(e.target.checked)} /> Not applicable</label>}</div></Field>
      <Field label="Remarks" wide><textarea rows={3} value={f.remarks} onChange={(e) => set('remarks')(e.target.value)} /></Field>
      {needReason && <Field label="Reason for extending the target (required)" wide><input value={f.reason} onChange={(e) => set('reason')(e.target.value)} /></Field>}
      <Field label="Supporting documents / photographs" wide><input type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" onChange={upload} /><div>{ev.map((x) => <button key={x.path} className="btn sm" onClick={() => open(x.path)}>📎 {x.name}</button>)}</div></Field>
      {manage && <><Field label="Verification"><Select value={f.vStatus} onChange={set('vStatus')} options={[{ value: 'pending', label: 'Pending' }, { value: 'verified', label: 'Verified' }, { value: 'rejected', label: 'Rejected' }]} /></Field><Field label="Verification note"><input value={f.vNote} onChange={(e) => set('vNote')(e.target.value)} /></Field></>}
      {s.targetHistory?.length > 0 && <div className="wide muted" style={{ gridColumn: '1/-1', fontSize: 12 }}>Target history: {s.targetHistory.map((h) => `${fmtDMY(h.from)}→${fmtDMY(h.to)} (${h.reason || 'no reason'})`).join('; ')}</div>}
    </div></Modal>);
}

function EditModal({ c, app, onClose, onSave }) {
  const [f, setF] = useState({ issueDescription: c.issueDescription, whoCalled: c.whoCalled || '', whoAnswered: c.whoAnswered || '', source: c.source, customerConcernNo: c.customerConcernNo || '', productName: c.productName || '', deptId: c.deptId, ownerName: c.ownerName || '', ownerEmail: c.ownerEmail || '', priority: c.priority, dateOpened: c.dateOpened, nextReportDate: c.nextReportDate || '', forecastCloseDate: c.forecastCloseDate || '', customerCloseDate: c.customerCloseDate || '', reason: '' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v })); const depts = app.masters.departments.filter((d) => d.plantId === c.plantId);
  const sensitive = f.priority !== c.priority || f.dateOpened !== c.dateOpened;
  const save = () => { const { reason, ...rest } = f; const patch = {}; for (const [k, v] of Object.entries(rest)) if ((v || '') !== (c[k] || '')) patch[k] = v; onSave(patch, reason); };
  return (<Modal wide title={`Edit ${c.frmNo}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={sensitive && f.reason.length < 5} onClick={save}>Save</button></>}><div className="form">
    <Field label="Date opened"><input type="date" value={f.dateOpened} onChange={(e) => set('dateOpened')(e.target.value)} /></Field><Field label="Priority"><Select value={f.priority} onChange={set('priority')} options={PRIORITIES.map((p) => ({ value: p, label: p }))} /></Field>
    <Field label="Issue description" wide><textarea rows={3} value={f.issueDescription} onChange={(e) => set('issueDescription')(e.target.value)} /></Field>
    <Field label="Who called"><input value={f.whoCalled} onChange={(e) => set('whoCalled')(e.target.value)} /></Field><Field label="Who answered"><input value={f.whoAnswered} onChange={(e) => set('whoAnswered')(e.target.value)} /></Field>
    <Field label="Customer concern #"><input value={f.customerConcernNo} onChange={(e) => set('customerConcernNo')(e.target.value)} /></Field><Field label="Product"><input value={f.productName} onChange={(e) => set('productName')(e.target.value)} /></Field>
    <Field label="Department"><Select value={f.deptId} onChange={set('deptId')} options={depts.map((d) => ({ value: d.id, label: `${d.code} – ${d.name}` }))} /></Field><Field label="Owner name"><input value={f.ownerName} onChange={(e) => set('ownerName')(e.target.value)} /></Field>
    <Field label="Owner e-mail"><input type="email" value={f.ownerEmail} onChange={(e) => set('ownerEmail')(e.target.value)} /></Field><Field label="Next report date"><input type="date" value={f.nextReportDate} onChange={(e) => set('nextReportDate')(e.target.value)} /></Field>
    <Field label="Forecast closed date"><input type="date" value={f.forecastCloseDate} onChange={(e) => set('forecastCloseDate')(e.target.value)} /></Field><Field label="Customer closed date"><input type="date" value={f.customerCloseDate} onChange={(e) => set('customerCloseDate')(e.target.value)} /></Field>
    {sensitive && <Field label="Reason for changing opening date / priority (required)" wide><input value={f.reason} onChange={(e) => set('reason')(e.target.value)} /></Field>}</div></Modal>);
}

function CloseModal({ c, stages, app, onClose, onSave }) {
  const pending = STAGES.filter((s) => stages[s.key] && !stages[s.key].na && !stages[s.key].actualDate);
  const [f, setF] = useState({ actualCloseDate: istToday(), customerCloseDate: c.customerCloseDate || '', remarks: '', force: false, reason: '' }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const canForce = app.can('ryg.override', c.plantId);
  const ok = (!pending.length || (f.force && f.reason.length >= 5)) && f.actualCloseDate;
  return (<Modal title={`Close ${c.frmNo}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => onSave({ actualCloseDate: f.actualCloseDate, customerCloseDate: f.customerCloseDate || undefined, remarks: f.remarks, force: f.force || undefined, reason: f.reason })}>Close concern</button></>}>
    {pending.length > 0 && <div className="alert warn"><b>{pending.length} stage(s) not completed:</b> {pending.map((s) => s.short).join(', ')}.{canForce ? <label className="row"><input type="checkbox" style={{ width: 'auto' }} checked={f.force} onChange={(e) => set('force')(e.target.checked)} /> Force closure (Plant Head / Corporate approval, reason required)</label> : ' Complete or mark them N/A first.'}</div>}
    <div className="form"><Field label="Actual closed date"><input type="date" max={istToday()} value={f.actualCloseDate} onChange={(e) => set('actualCloseDate')(e.target.value)} /></Field><Field label="Customer closed date"><input type="date" value={f.customerCloseDate} onChange={(e) => set('customerCloseDate')(e.target.value)} /></Field>
      <Field label="Closure remarks" wide><textarea rows={2} value={f.remarks} onChange={(e) => set('remarks')(e.target.value)} /></Field>{f.force && <Field label="Reason for forced closure" wide><input value={f.reason} onChange={(e) => set('reason')(e.target.value)} /></Field>}</div>
    <p className="muted">Closing verifies the concern (Green) and schedules Month-1, Month-2 and Month-3 effectiveness checks.</p></Modal>);
}
function RygModal({ c, onClose, onSave }) {
  const [v, setV] = useState(c.rygOverride?.value || 'G'); const [reason, setReason] = useState('');
  return (<Modal title="Override overall RYG (authorised)" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button>{c.rygOverride && <button className="btn" onClick={() => onSave(null, 'clear')}>Clear override</button>}<button className="btn primary" disabled={reason.length < 10} onClick={() => onSave(v, reason)}>Apply</button></>}>
    <div className="alert info">The calculated status is <Ryg v={c.ryg} />. Overrides are audited and need a written justification.</div><div className="form"><Field label="New status"><Select value={v} onChange={setV} options={[{ value: 'R', label: 'Red' }, { value: 'Y', label: 'Yellow' }, { value: 'G', label: 'Green' }]} /></Field><Field label="Justification (min 10 characters)" wide><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div></Modal>);
}
function EffTab({ c, app, today, onRecord }) {
  return (<Card><table className="tbl"><thead><tr><th>Check</th><th>Due</th><th>Status</th><th>Result</th><th>Checked on</th><th /></tr></thead><tbody>{[0, 1, 2].map((i) => { const e = (c.eff || [])[i]; if (!e) return null; return (<tr key={i}><td>Month-{i + 1}</td><td>{fmtDMY(e.dueDate)}</td><td><Dot v={effectivenessStatus(e, today)} /></td><td>{e.result || 'Pending'}</td><td>{fmtDMY(e.checkedDate)}</td><td>{!e.result && app.can('effectiveness.save', c.plantId) && <button className="btn sm" onClick={() => onRecord(i + 1)}>Record result</button>}</td></tr>); })}</tbody></table></Card>);
}
function EffModal({ c, m, onClose, onSave }) {
  const [f, setF] = useState({ result: 'OK', checkedDate: istToday(), remarks: '' }); const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  return (<Modal title={`Month-${m} effectiveness check`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onSave(f)}>Save</button></>}><div className="form"><Field label="Result"><Select value={f.result} onChange={set('result')} options={[{ value: 'OK', label: 'OK – no recurrence' }, { value: 'NOK', label: 'NOK – recurrence / ineffective' }]} /></Field><Field label="Checked on"><input type="date" min={c.actualCloseDate} max={istToday()} value={f.checkedDate} onChange={(e) => set('checkedDate')(e.target.value)} /></Field><Field label="Remarks" wide><textarea rows={2} value={f.remarks} onChange={(e) => set('remarks')(e.target.value)} /></Field></div></Modal>);
}
function AuditTab({ c }) {
  const { loading, error, data } = useLoad(() => backend.list('audit_logs', { plantIds: [c.plantId], where: [['frmNo', '==', c.frmNo]] }).then((r) => r.sort((a, b) => (a.at < b.at ? 1 : -1))), [c.id]);
  if (loading) return <Loading />; if (error) return <Loading error={error} />;
  return (<Card>{!data.length ? <div className="empty">No audit entries</div> : <div className="tablewrap"><table className="tbl dense"><thead><tr><th>When</th><th>User</th><th>Action</th><th>Item</th><th>Changes</th><th>Reason</th></tr></thead><tbody>{data.map((l) => (<tr key={l.id}><td className="nowrap">{new Date(l.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td><td>{l.byName} <span className="muted">({l.byRole})</span></td><td>{l.action}</td><td>{l.entityId?.split('/').slice(1).join('/') || l.entity}</td><td>{Object.entries(l.changes || {}).map(([k, v]) => <div key={k}><b>{k}</b>: {String(v.from ?? '—')} → {JSON.stringify(v.to)?.replace(/^"|"$/g, '')}</div>)}</td><td>{l.reason}</td></tr>))}</tbody></table></div>}</Card>);
}
