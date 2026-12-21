import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Dot, Field, Kpi, Loading, Modal, Page } from '../components.jsx';
import { backend } from '../lib/backend.js';
import { useAct, useApp, useLoad } from '../lib/app.jsx';
import { addDays, fmtDMY, istToday } from '../lib/format.js';
import { STAGE_BY_KEY } from '@shared/constants.js';
import { stageStatus } from '@shared/ryg.js';

export default function MyActions() {
  const app = useApp(); const nav = useNavigate(); const { act } = useAct(); const today = istToday(); const uid = app.profile.uid; const [done, setDone] = useState(null);
  const { loading, error, data, reload } = useLoad(async () => {
    const mine = await backend.list('corrective_actions', { plantIds: app.profile.plantIds?.length ? app.profile.plantIds : null, where: [['responsibleId', '==', uid], ['done', '==', false]] });
    let dept = [];
    if (app.profile.role === 'deptHead' && app.profile.deptId) dept = await backend.list('corrective_actions', { plantIds: app.profile.plantIds, where: [['deptId', '==', app.profile.deptId], ['done', '==', false]] });
    const all = [...new Map([...mine, ...dept].map((a) => [a.id, a])).values()].filter((a) => a.concernStatus === 'open' && !a.na);
    return all.sort((a, b) => (a.targetDate < b.targetDate ? -1 : 1));
  }, [uid]);
  const groups = useMemo(() => { const l = data || []; const wk = addDays(today, 7); return [['Overdue', l.filter((a) => a.targetDate < today), 'R'], ['Due today', l.filter((a) => a.targetDate === today), 'Y'], ['Next 7 days', l.filter((a) => a.targetDate > today && a.targetDate <= wk), 'Y'], ['Later', l.filter((a) => a.targetDate > wk), 'G']]; }, [data, today]);
  return (<Page title="My Pending Actions" subtitle={`Open corrective actions assigned to you${app.profile.role === 'deptHead' ? ' and your department' : ''}`}>
    {loading && <Loading />}{error && <Loading error={error} retry={reload} />}
    {data && (<><div className="kpis"><Kpi label="Overdue" value={groups[0][1].length} tone="R" /><Kpi label="Due today" value={groups[1][1].length} tone="Y" /><Kpi label="Next 7 days" value={groups[2][1].length} tone="Y" /><Kpi label="Total pending" value={data.length} /></div>
      {!data.length && <div className="alert info">🎉 You have no pending actions.</div>}
      {groups.filter(([, l]) => l.length).map(([title, list, tone]) => (<Card key={title} title={`${title} (${list.length})`}><div className="tablewrap"><table className="tbl dense"><thead><tr><th>FRM No.</th><th>Issue</th><th>Action pending</th><th>Responsible</th><th>Target</th><th>Late by</th><th>RYG</th><th /></tr></thead><tbody>{list.map((a) => (<tr key={a.id} className={tone === 'R' ? 'stage-row late' : ''}><td><b>{a.frmNo}</b><div className="muted">{app.plantName(a.plantId)}</div></td><td>{a.priority === 'Critical' && <span className="tag crit">CRITICAL </span>}{a.issueDescription}</td><td>{STAGE_BY_KEY[a.stageKey]?.label}</td><td>{a.responsibleName}</td><td className="nowrap">{fmtDMY(a.targetDate)}</td><td>{a.targetDate < today ? `${Math.round((new Date(today) - new Date(a.targetDate)) / 864e5)} d` : ''}</td><td><Dot v={stageStatus(a, today)} /></td>
        <td className="nowrap"><button className="btn sm primary" onClick={() => setDone(a)}>Mark complete</button> <button className="btn sm" onClick={() => nav(`/concerns/${a.concernId}`)}>Open</button></td></tr>))}</tbody></table></div></Card>))}</>)}
    {done && <CompleteModal a={done} onClose={() => setDone(null)} onSave={async (b) => { const r = await act(() => backend.call('updateStage', { concernId: done.concernId, stageKey: done.stageKey, patch: b }), 'Action completed'); if (r) { setDone(null); reload(); } }} />}</Page>);
}
function CompleteModal({ a, onClose, onSave }) {
  const [d, setD] = useState(istToday()); const [r, setR] = useState('');
  return (<Modal title={`Complete: ${STAGE_BY_KEY[a.stageKey]?.short} – ${a.frmNo}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onSave({ actualDate: d, remarks: r || undefined })}>Complete</button></>}><div className="form"><Field label="Completion date"><input type="date" max={istToday()} value={d} onChange={(e) => setD(e.target.value)} /></Field><Field label="Remarks" wide><textarea rows={3} value={r} onChange={(e) => setR(e.target.value)} /></Field></div><p className="muted">Open the concern to attach photographs / documents.</p></Modal>);
}
