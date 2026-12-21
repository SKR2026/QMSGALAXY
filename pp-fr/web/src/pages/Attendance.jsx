import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, DataTable, ExportMenu, Field, Loading, Modal, Page, Select, Tabs } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useAct, useApp, useLoad } from '../lib/app.jsx';
import { attendanceStats, groupBy, loadAttendance } from '../lib/data.js';
import { exportXlsx } from '../lib/export.js';
import { daysInMonth, istToday, monthLabel } from '../lib/format.js';

const MONTH = istToday().slice(0, 7);
export default function Attendance() {
  const app = useApp(); const [tab, setTab] = useState('daily');
  const plants = app.scopeIds; const [plantId, setPlantId] = useState(plants.includes(app.defaultPlant) ? app.defaultPlant : plants[0]);
  const pid = plants.includes(plantId) ? plantId : plants[0];
  const tabs = [{ value: 'daily', label: 'Daily entry' }, { value: 'monthly', label: 'Monthly register' }, { value: 'dept', label: 'Department-wise %' }, { value: 'emp', label: 'Employee history' }, ...(plants.length > 1 ? [{ value: 'plants', label: 'Plant comparison' }] : [])];
  return (<Page title="FRM Attendance" subtitle="P = Present, A = Absent, D = Late" actions={plants.length > 1 && tab !== 'plants' ? <Field label="Plant"><Select value={pid} onChange={setPlantId} options={plants.map((p) => ({ value: p, label: app.plantName(p) }))} /></Field> : null}>
    <Tabs tabs={tabs} value={tab} onChange={setTab} />
    {!pid ? <div className="alert warn">No plant available.</div> : tab === 'daily' ? <Daily pid={pid} /> : tab === 'monthly' ? <Monthly pid={pid} /> : tab === 'dept' ? <DeptWise pid={pid} /> : tab === 'emp' ? <EmpHistory pid={pid} /> : <PlantComp />}</Page>);
}

function Daily({ pid }) {
  const app = useApp(); const { act, busy } = useAct(); const [date, setDate] = useState(istToday()); const [edit, setEdit] = useState({}); const [reason, setReason] = useState('');
  const emps = app.masters.employees.filter((e) => e.plantId === pid && e.inFrm !== false && e.active !== false);
  const { loading, data, reload } = useLoad(() => backend.list('meeting_attendance', { plantIds: [pid], where: [['date', '==', date]] }), [pid, date]);
  const cur = Object.fromEntries((data || []).map((a) => [a.employeeId, a.code])); const code = (id) => edit[id] ?? cur[id] ?? '';
  const changedExisting = Object.keys(edit).some((id) => cur[id] && cur[id] !== edit[id]);
  const canMark = app.can('attendance.mark', pid);
  const save = async () => {
    const entries = Object.entries(edit).filter(([id, c]) => c && cur[id] !== c).map(([employeeId, c]) => ({ employeeId, code: c })); if (!entries.length) return app.toast('Nothing to save', 'err');
    const r = await act(() => backend.call('saveAttendance', { plantId: pid, date, entries, reason }), 'Attendance saved'); if (r) { setEdit({}); setReason(''); reload(); }
  };
  return (<Card title="Record attendance" actions={<Field label="Meeting date"><input type="date" max={istToday()} value={date} onChange={(e) => { setDate(e.target.value); setEdit({}); }} /></Field>}>
    {loading ? <Loading /> : !emps.length ? <div className="empty">No FRM participants in this plant. Add employees in Master Settings → Employees.</div> : (<>
      <table className="tbl"><thead><tr><th>#</th><th>Name</th><th>Dept</th><th>Attendance</th></tr></thead><tbody>{emps.map((e, i) => (<tr key={e.id}><td>{i + 1}</td><td>{e.name}</td><td>{app.deptCode(e.deptId) || e.deptCode}</td><td><div className="seg" role="group" aria-label={`Attendance ${e.name}`}>{['P', 'D', 'A'].map((c) => <button key={c} disabled={!canMark} className={`${code(e.id) === c ? `on ${c}` : ''}`} onClick={() => setEdit({ ...edit, [e.id]: c })}>{c}</button>)}</div></td></tr>))}</tbody></table>
      {canMark && <div className="row wrap" style={{ marginTop: 10 }}><button className="btn" onClick={() => setEdit(Object.fromEntries(emps.filter((e) => !cur[e.id]).map((e) => [e.id, 'P'])))}>Mark all unmarked Present</button>{changedExisting && <input style={{ maxWidth: 320 }} placeholder="Reason for correcting recorded attendance" value={reason} onChange={(e) => setReason(e.target.value)} />}<button className="btn primary" disabled={busy || (changedExisting && reason.trim().length < 5)} onClick={save}>Save attendance</button></div>}</>)}</Card>);
}

function Monthly({ pid }) {
  const app = useApp(); const { act } = useAct(); const [ym, setYm] = useState(MONTH); const [cell, setCell] = useState(null);
  const emps = app.masters.employees.filter((e) => e.plantId === pid && (e.inFrm !== false) && e.active !== false);
  const { loading, data, reload } = useLoad(() => backend.list('meeting_attendance', { plantIds: [pid], where: [['month', '==', ym]] }), [pid, ym]);
  const days = daysInMonth(ym); const map = useMemo(() => { const m = {}; for (const a of data || []) (m[a.employeeId] ||= {})[Number(a.date.slice(8))] = a.code; return m; }, [data]);
  const total = (id) => { const v = Object.values(map[id] || {}); return { n: v.length, p: v.filter((x) => x === 'P').length, d: v.filter((x) => x === 'D').length, a: v.filter((x) => x === 'A').length }; };
  const aoa = [['S.No', 'Name', 'Dept', ...Array.from({ length: days }, (_, i) => i + 1), 'Total Meetings', 'Ontime Presence', 'Late', 'Total Presence', 'Total Absent'], ...emps.map((e, i) => { const t = total(e.id); return [i + 1, e.name, app.deptCode(e.deptId), ...Array.from({ length: days }, (_, d) => map[e.id]?.[d + 1] || ''), t.n, t.p, t.d, t.p + t.d, t.a]; })];
  const save = async (code, reason) => { const r = await act(() => backend.call('saveAttendance', { plantId: pid, date: cell.date, entries: [{ employeeId: cell.e.id, code }], reason }), 'Attendance updated'); if (r) { setCell(null); reload(); } };
  return (<Card title={`Attendance register – ${monthLabel(ym)}`} actions={<><input type="month" value={ym} max={MONTH} onChange={(e) => setYm(e.target.value)} /><ExportMenu onExcel={() => exportXlsx(`FRM_Attendance_${app.plantCode(pid)}_${ym}`, [{ name: 'Attendance', aoa }])} onPrint={() => window.print()} /></>}>
    {loading ? <Loading /> : <div className="tablewrap"><div className="print-title"><b>FRM Attendance – {app.plantName(pid)} – {monthLabel(ym)}</b></div><table className="att"><thead><tr><th>#</th><th>Name</th><th>Dept</th>{Array.from({ length: days }, (_, i) => <th key={i}>{i + 1}</th>)}<th>Total</th><th>On-time</th><th>Late</th><th>Present</th><th>Absent</th></tr></thead><tbody>
      {emps.map((e, i) => { const t = total(e.id); return (<tr key={e.id}><td>{i + 1}</td><td className="n">{e.name}</td><td>{app.deptCode(e.deptId)}</td>{Array.from({ length: days }, (_, d) => { const c = map[e.id]?.[d + 1] || ''; const date = `${ym}-${String(d + 1).padStart(2, '0')}`; const ok = app.can('attendance.mark', pid) && date <= istToday(); return <td key={d} className={`${c} ${ok ? 'click' : ''}`} onClick={ok ? () => setCell({ e, date, c }) : undefined}>{c}</td>; })}<td>{t.n}</td><td>{t.p}</td><td>{t.d}</td><td><b>{t.p + t.d}</b></td><td>{t.a}</td></tr>); })}</tbody></table></div>}
    {cell && <CellModal cell={cell} corrector={app.can('attendance.correct', pid)} onClose={() => setCell(null)} onSave={save} />}</Card>);
}
function CellModal({ cell, corrector, onClose, onSave }) {
  const [c, setC] = useState(cell.c || 'P'); const [reason, setReason] = useState(''); const existing = !!cell.c;
  return (<Modal title={`${cell.e.name} – ${cell.date}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={(existing && (!corrector || reason.trim().length < 5)) || c === cell.c} onClick={() => onSave(c, reason)}>{existing ? 'Correct entry' : 'Save'}</button></>}>
    <div className="seg">{['P', 'D', 'A'].map((x) => <button key={x} className={c === x ? `on ${x}` : ''} onClick={() => setC(x)}>{x}</button>)}</div>
    {existing && (corrector ? <Field label="Reason for correction (logged in audit trail)"><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field> : <div className="alert warn">Only QMS roles can correct recorded attendance.</div>)}</Modal>);
}

function useRange(initYear = true) { const [mode, setMode] = useState(initYear ? 'year' : 'month'); const [v, setV] = useState(initYear ? istToday().slice(0, 4) : MONTH); return { mode, setMode, v, setV, from: mode === 'year' ? `${v}-01-01` : `${v}-01`, to: mode === 'year' ? `${v}-12-31` : `${v}-31` }; }
function RangePicker({ r }) { return (<div className="row"><Select value={r.mode} onChange={(m) => { r.setMode(m); r.setV(m === 'year' ? istToday().slice(0, 4) : MONTH); }} options={[{ value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} />{r.mode === 'month' ? <input type="month" value={r.v} onChange={(e) => r.setV(e.target.value)} /> : <input type="number" value={r.v} min="2010" max="2100" onChange={(e) => r.setV(e.target.value)} style={{ width: 90 }} />}</div>); }

function DeptWise({ pid }) {
  const app = useApp(); const r = useRange(); const { loading, data } = useLoad(() => loadAttendance([pid], r.from, r.to), [pid, r.from, r.to]);
  const rows = Object.entries(groupBy(data || [], (a) => a.deptId || 'none')).map(([id, list]) => ({ id, dept: app.deptCode(id) || '—', ...attendanceStats(list) })).sort((a, b) => b.pct - a.pct);
  return (<Card title="Department-wise attendance %" actions={<RangePicker r={r} />}>{loading ? <Loading /> : <><ResponsiveContainer width="100%" height={240}><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="dept" /><YAxis domain={[0, 100]} /><Tooltip /><Bar dataKey="pct" name="Attendance %" fill="#19376d" /></BarChart></ResponsiveContainer>
    <DataTable columns={[{ key: 'dept', label: 'Dept' }, { key: 'total', label: 'Entries' }, { key: 'P', label: 'On-time' }, { key: 'D', label: 'Late' }, { key: 'A', label: 'Absent' }, { key: 'pct', label: 'Attendance %' }]} rows={rows} /></>}</Card>);
}
function EmpHistory({ pid }) {
  const app = useApp(); const emps = app.masters.employees.filter((e) => e.plantId === pid && e.inFrm !== false); const [eid, setEid] = useState(''); const r = useRange();
  const { loading, data } = useLoad(() => (eid ? backend.list('meeting_attendance', { plantIds: [pid], where: [['employeeId', '==', eid], ['date', '>=', r.from], ['date', '<=', r.to]] }) : []), [pid, eid, r.from, r.to]);
  const st = attendanceStats(data || []);
  return (<Card title="Employee attendance history" actions={<><Select value={eid} onChange={setEid} placeholder="Select employee" options={emps.map((e) => ({ value: e.id, label: e.name }))} /><RangePicker r={r} /></>}>{!eid ? <div className="empty">Select an employee.</div> : loading ? <Loading /> : <><p><b>{st.pct}%</b> attendance · {st.P} on-time · {st.D} late · {st.A} absent · {st.total} meetings</p><DataTable dense columns={[{ key: 'date', label: 'Date' }, { key: 'code', label: 'Code' }, { key: 'corrected', label: 'Corrected', value: (a) => (a.corrected ? 'Yes' : '') }]} rows={[...(data || [])].sort((a, b) => (a.date < b.date ? 1 : -1))} /></>}</Card>);
}
function PlantComp() {
  const app = useApp(); const r = useRange(false); const { loading, data } = useLoad(() => loadAttendance(app.scope, r.from, r.to), [JSON.stringify(app.scope), r.from, r.to]);
  const rows = Object.entries(groupBy(data || [], (a) => a.plantId)).map(([id, list]) => ({ id, plant: app.plantName(id), ...attendanceStats(list) })).sort((a, b) => b.pct - a.pct);
  return (<Card title="Plant-wise attendance comparison" actions={<RangePicker r={r} />}>{loading ? <Loading /> : <><ResponsiveContainer width="100%" height={240}><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="plant" /><YAxis domain={[0, 100]} /><Tooltip /><Bar dataKey="pct" name="Attendance %" fill="#2f80ed" /></BarChart></ResponsiveContainer><DataTable columns={[{ key: 'plant', label: 'Plant' }, { key: 'total', label: 'Entries' }, { key: 'P', label: 'On-time' }, { key: 'D', label: 'Late' }, { key: 'A', label: 'Absent' }, { key: 'pct', label: 'Attendance %' }]} rows={rows} /></>}</Card>);
}
