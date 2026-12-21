import { useState } from 'react';
import { Card, Confirm, Field, Loading, Modal, Page, Select } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useAct, useApp, useLoad } from '../lib/app.jsx';
import { loadMeetings } from '../lib/data.js';
import { minutesPdf } from '../lib/export.js';
import { daysInMonth, fmtDMY, istToday } from '../lib/format.js';

export default function Meetings() {
  const app = useApp(); const today = istToday(); const [ym, setYm] = useState(today.slice(0, 7)); const [modal, setModal] = useState(null);
  const from = `${ym}-01`; const to = `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}`;
  const { loading, error, data, reload } = useLoad(() => loadMeetings(app.scope, from, to), [JSON.stringify(app.scope), ym]);
  const first = new Date(`${from}T00:00:00Z`).getUTCDay(); const cells = [...Array(first).fill(null), ...Array.from({ length: daysInMonth(ym) }, (_, i) => i + 1)];
  const shift = (n) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); setYm(d.toISOString().slice(0, 7)); };
  const canManage = app.scopeIds.some((p) => app.can('meeting.manage', p));
  return (<Page title="Fast Response Meetings & MOM" subtitle="Schedule meetings, record attendance and minutes"
    actions={<>{canManage && <button className="btn primary" onClick={() => setModal({ t: 'edit', date: today })}>+ Schedule meeting</button>}</>}>
    <Card title={<span className="row"><button className="btn sm" onClick={() => shift(-1)}>‹</button>{new Date(`${from}T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}<button className="btn sm" onClick={() => shift(1)}>›</button></span>}>
      {loading && !data && <Loading />}{error && <Loading error={error} retry={reload} />}
      <div className="cal">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="hd">{d}</div>)}
        {cells.map((d, i) => { const date = d ? `${ym}-${String(d).padStart(2, '0')}` : null; return (<div key={i} className={date === today ? 'today' : ''}>{d}{date && (data || []).filter((m) => m.date === date).map((m) => <button key={m.id} className={`evt ${m.status}`} onClick={() => setModal({ t: 'view', m })}>{m.startTime} {app.scopeIds.length > 1 ? app.plantCode(m.plantId) : ''} {m.status === 'held' ? '✓' : ''}</button>)}</div>); })}</div></Card>
    <Card title="Meetings this month">{!data?.length ? <div className="empty">No meetings scheduled.</div> : <table className="tbl"><thead><tr><th>Date</th><th>Time</th><th>Plant</th><th>Venue</th><th>Status</th><th /></tr></thead><tbody>{data.map((m) => <tr key={m.id}><td>{fmtDMY(m.date)}</td><td>{m.startTime}</td><td>{app.plantName(m.plantId)}</td><td>{m.venue}</td><td><span className="tag">{m.status}</span></td><td><button className="btn sm" onClick={() => setModal({ t: 'view', m })}>Open</button></td></tr>)}</tbody></table>}</Card>
    {modal?.t === 'edit' && <MeetingForm init={modal.m || { date: modal.date }} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    {modal?.t === 'view' && <MeetingView m={modal.m} onClose={() => setModal(null)} onEdit={() => setModal({ t: 'edit', m: modal.m })} onChanged={() => { reload(); }} />}
  </Page>);
}

function MeetingForm({ init, onClose, onSaved }) {
  const app = useApp(); const { act, busy } = useAct(); const plants = app.masters.plants.filter((p) => app.can('meeting.manage', p.id));
  const [f, setF] = useState({ plantId: init.plantId || (plants.some((p) => p.id === app.defaultPlant) ? app.defaultPlant : plants[0]?.id), date: init.date, startTime: init.startTime || '09:00', venue: init.venue || '', agenda: init.agenda || 'Review of open FRM concerns, overdue actions and effectiveness checks.', coordinatorEmail: init.coordinatorEmail || app.profile.email || '', status: init.status || 'scheduled' });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { const r = await act(() => backend.call('saveMeeting', { ...(init.id ? { id: init.id } : {}), ...f }), 'Meeting saved'); if (r) onSaved(); };
  return (<Modal title={init.id ? 'Edit meeting' : 'Schedule meeting'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}><div className="form">
    <Field label="Plant"><Select value={f.plantId} onChange={set('plantId')} options={plants.map((p) => ({ value: p.id, label: p.name }))} disabled={!!init.id} /></Field><Field label="Date"><input type="date" value={f.date} onChange={(e) => set('date')(e.target.value)} /></Field>
    <Field label="Start time"><input type="time" value={f.startTime} onChange={(e) => set('startTime')(e.target.value)} /></Field><Field label="Venue"><input value={f.venue} onChange={(e) => set('venue')(e.target.value)} /></Field>
    <Field label="Coordinator e-mail" hint="Receives the 'attendance missing' reminder"><input type="email" value={f.coordinatorEmail} onChange={(e) => set('coordinatorEmail')(e.target.value)} /></Field>
    {init.id && <Field label="Status"><Select value={f.status} onChange={set('status')} options={['scheduled', 'held', 'cancelled'].map((x) => ({ value: x, label: x }))} /></Field>}
    <Field label="Agenda" wide><textarea rows={4} value={f.agenda} onChange={(e) => set('agenda')(e.target.value)} /></Field></div></Modal>);
}

function MeetingView({ m, onClose, onEdit, onChanged }) {
  const app = useApp(); const { act, busy } = useAct();
  const { loading, data, reload } = useLoad(async () => {
    const [min, att] = await Promise.all([backend.get('meeting_minutes', m.id), backend.list('meeting_attendance', { plantIds: [m.plantId], where: [['date', '==', m.date]] })]);
    return { min, att };
  }, [m.id]);
  const [mn, setMn] = useState(null); const minutes = mn || data?.min || { discussion: '', decisions: [], actionItems: [] };
  const upd = (k, v) => setMn({ ...minutes, [k]: v });
  const canMin = app.can('minutes.save', m.plantId); const canMgr = app.can('meeting.manage', m.plantId);
  const saveMin = async () => { const r = await act(() => backend.call('saveMinutes', { meetingId: m.id, ...minutes }), 'Minutes saved'); if (r) { reload(); onChanged(); } };
  const cancel = async () => { const r = await act(() => backend.call('saveMeeting', { id: m.id, plantId: m.plantId, date: m.date, status: 'cancelled', reason: 'Cancelled' }), 'Meeting cancelled'); if (r) { onChanged(); onClose(); } };
  const emps = Object.fromEntries(app.masters.employees.map((e) => [e.id, e]));
  return (<Modal wide title={`Meeting – ${app.plantName(m.plantId)} · ${fmtDMY(m.date)} ${m.startTime || ''}`} onClose={onClose} footer={<>{canMgr && m.status !== 'cancelled' && <button className="btn danger" disabled={busy} onClick={cancel}>Cancel meeting</button>}{canMgr && <button className="btn" onClick={onEdit}>Edit</button>}<button className="btn" disabled={loading} onClick={() => minutesPdf({ plantName: app.plantName(m.plantId), meeting: m, minutes: data?.min, attendance: data?.att || [] })}>⬇ MOM PDF</button></>}>
    {loading ? <Loading /> : (<><div className="grid g2"><div><b>Venue:</b> {m.venue || '—'}<br /><b>Status:</b> <span className="tag">{m.status}</span><br /><b>Agenda</b><div style={{ whiteSpace: 'pre-wrap' }}>{m.agenda}</div></div>
      <div><b>Attendance ({data.att.length ? 'recorded' : 'not recorded'})</b><div>{data.att.length ? data.att.map((a) => <div key={a.id}>{a.employeeName} – <b>{a.code}</b></div>) : (m.participantIds || []).map((id) => <div key={id} className="muted">{emps[id]?.name || id}</div>)}</div></div></div>
      <h4>Minutes of meeting</h4><div className="form"><Field label="Discussion" wide><textarea rows={4} readOnly={!canMin} value={minutes.discussion} onChange={(e) => upd('discussion', e.target.value)} /></Field>
        <Field label="Decisions (one per line)" wide><textarea rows={3} readOnly={!canMin} value={(minutes.decisions || []).join('\n')} onChange={(e) => upd('decisions', e.target.value.split('\n'))} /></Field>
        <Field label="Action items (one per line: action | owner | due YYYY-MM-DD)" wide><textarea rows={3} readOnly={!canMin} value={(minutes.actionItems || []).map((a) => [a.text, a.ownerName, a.dueDate].filter((x) => x !== undefined && x !== null).join(' | ')).join('\n')} onChange={(e) => upd('actionItems', e.target.value.split('\n').map((l) => { const [text, ownerName, dueDate] = l.split('|').map((x) => x.trim()); return { text: text || '', ownerName: ownerName || '', dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDate || '') ? dueDate : null }; }))} /></Field></div>
      {canMin && <button className="btn primary" disabled={busy} onClick={saveMin}>Save minutes</button>}</>)}</Modal>);
}
export { Confirm };
