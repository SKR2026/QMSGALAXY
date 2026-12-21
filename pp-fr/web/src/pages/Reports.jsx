import { useMemo, useState } from 'react';
import { Card, DataTable, ExportMenu, Field, Loading, Page, Select } from '../components.jsx';
import { useApp, useLoad } from '../lib/app.jsx';
import { attendanceStats, deptTable, groupBy, loadAttendance, loadConcerns, loadOpenActions } from '../lib/data.js';
import { exportCsv, exportPdf, exportXlsx } from '../lib/export.js';
import { fmtDMY, istToday } from '../lib/format.js';
import { qfrtbColumns } from '../lib/qfrtb.js';
import { STAGE_BY_KEY } from '@shared/constants.js';
import { effectivenessStatus } from '@shared/ryg.js';
import { weeklySeries } from '@shared/ryg.js';

const TYPES = [['prd', 'PRD-F-20 Consolidated Fast Response Meeting Report'], ['open', 'Open concerns (RYG)'], ['overdue', 'Overdue actions'], ['dept', 'Department performance'], ['eff', 'Effectiveness checks (Month-1/2/3)'], ['att', 'Attendance summary by employee']];

export default function Reports() {
  const app = useApp(); const today = istToday(); const [type, setType] = useState('prd');
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`); const [to, setTo] = useState(today);
  const { loading, error, data, reload } = useLoad(async () => {
    const [concerns, actions, att] = await Promise.all([loadConcerns(app.scope, { from, to }), loadOpenActions(app.scope), loadAttendance(app.scope, from, to)]);
    return { concerns, actions, att };
  }, [JSON.stringify(app.scope), from, to]);
  const cols0 = useMemo(() => qfrtbColumns(app), [app.masters, app.selected]); // eslint-disable-line
  const rep = useMemo(() => {
    if (!data) return null;
    const T = (columns, rows) => ({ columns, rows });
    if (type === 'prd') return T(cols0, data.concerns);
    if (type === 'open') return T(cols0.filter((c) => !['actual', 'custClosed', 'm1', 'm2', 'm3', 'cw'].includes(c.key)), data.concerns.filter((c) => c.status === 'open').sort((a, b) => 'RYG'.indexOf(a.ryg) - 'RYG'.indexOf(b.ryg)));
    if (type === 'overdue') return T([{ key: 'plant', label: 'Plant', value: (a) => app.plantName(a.plantId) }, { key: 'frm', label: 'FRM No.', value: (a) => a.frmNo }, { key: 'issue', label: 'Issue', value: (a) => a.issueDescription }, { key: 'act', label: 'Action pending', value: (a) => STAGE_BY_KEY[a.stageKey]?.label }, { key: 'resp', label: 'Responsible', value: (a) => a.responsibleName }, { key: 'dept', label: 'Dept', value: (a) => app.deptCode(a.deptId) }, { key: 'target', label: 'Target date', value: (a) => fmtDMY(a.targetDate) }, { key: 'late', label: 'Days overdue', value: (a) => Math.round((new Date(today) - new Date(a.targetDate)) / 864e5) }, { key: 'pr', label: 'Priority', value: (a) => a.priority }], data.actions.filter((a) => a.targetDate < today).sort((a, b) => (a.targetDate < b.targetDate ? -1 : 1)));
    if (type === 'dept') { const rows = Object.entries(groupBy(deptTable(data.concerns, app.depById, data.actions, today), (r) => r.code)).map(([code, l]) => ({ id: code, ...l[0], total: l.reduce((s, x) => s + x.total, 0), open: l.reduce((s, x) => s + x.open, 0), closed: l.reduce((s, x) => s + x.closed, 0) })); return T([{ key: 'code', label: 'Dept' }, { key: 'name', label: 'Department' }, { key: 'total', label: 'Total' }, { key: 'open', label: 'Open' }, { key: 'closed', label: 'Closed' }, { key: 'avgDaysToClose', label: 'Avg days to close' }, { key: 'commitmentPct', label: 'Commitment %' }, { key: 'overdueActions', label: 'Overdue actions' }], rows); }
    if (type === 'eff') { const rows = []; for (const c of data.concerns.filter((x) => x.status === 'closed')) (c.eff || []).forEach((e, i) => e && rows.push({ id: `${c.id}${i}`, c, e, m: i + 1 })); return T([{ key: 'plant', label: 'Plant', value: (r) => app.plantName(r.c.plantId) }, { key: 'frm', label: 'FRM No.', value: (r) => r.c.frmNo }, { key: 'issue', label: 'Issue', value: (r) => r.c.issueDescription }, { key: 'm', label: 'Check', value: (r) => `Month-${r.m}` }, { key: 'due', label: 'Due', value: (r) => fmtDMY(r.e.dueDate) }, { key: 'res', label: 'Result', value: (r) => r.e.result || 'Pending' }, { key: 'st', label: 'RYG', value: (r) => ({ R: 'Red', Y: 'Yellow', G: 'Green' }[effectivenessStatus(r.e, today)] || '') }, { key: 'on', label: 'Checked on', value: (r) => fmtDMY(r.e.checkedDate) }], rows); }
    const byE = groupBy(data.att, (a) => a.employeeId);
    return T([{ key: 'plant', label: 'Plant', value: (r) => app.plantName(r.plantId) }, { key: 'name', label: 'Employee' }, { key: 'dept', label: 'Dept', value: (r) => app.deptCode(r.deptId) }, { key: 'total', label: 'Meetings' }, { key: 'P', label: 'On-time' }, { key: 'D', label: 'Late' }, { key: 'A', label: 'Absent' }, { key: 'pct', label: 'Attendance %' }], Object.entries(byE).map(([id, l]) => ({ id, name: l[0].employeeName, plantId: l[0].plantId, deptId: l[0].deptId, ...attendanceStats(l) })));
  }, [data, type, cols0]); // eslint-disable-line
  const name = `${TYPES.find((t) => t[0] === type)[1].split(' ')[0]}_${today}`;
  const prdSheets = () => [{ name: 'QFRTB', columns: cols0, rows: data.concerns }, { name: 'Dashboard', columns: [{ key: 'week', label: 'Week' }, { key: 'opened', label: 'Opened' }, { key: 'closed', label: 'Closed' }, { key: 'avgDays', label: 'Avg days to close' }], rows: weeklySeries(data.concerns) }, { name: 'Attendance', columns: [{ key: 'date', label: 'Date' }, { key: 'employeeName', label: 'Name' }, { key: 'dept', label: 'Dept', value: (a) => app.deptCode(a.deptId) }, { key: 'code', label: 'P/A/D' }], rows: [...data.att].sort((a, b) => (a.date < b.date ? -1 : 1)) }];
  return (<Page title="Reports & Analytics" subtitle="Excel, PDF and CSV exports · print-friendly PRD-F-20 layout"
    actions={rep && <ExportMenu onExcel={() => exportXlsx(name, type === 'prd' ? prdSheets() : [{ name: 'Report', columns: rep.columns, rows: rep.rows }])} onCsv={() => exportCsv(name, rep.columns, rep.rows)} onPdf={() => exportPdf(name, TYPES.find((t) => t[0] === type)[1], rep.columns, rep.rows, { subtitle: `${app.selected === 'ALL' ? 'All plants' : app.plantName(app.selected)} · ${fmtDMY(from)} to ${fmtDMY(to)}` })} onPrint={() => window.print()} />}>
    <div className="filters"><Field label="Report"><Select value={type} onChange={setType} options={TYPES.map(([value, label]) => ({ value, label }))} /></Field><Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
    {loading && <Loading />}{error && <Loading error={error} retry={reload} />}
    {rep && <Card><div className="print-title"><h2>{TYPES.find((t) => t[0] === type)[1]}</h2><div>{app.selected === 'ALL' ? 'All plants' : app.plantName(app.selected)} · {fmtDMY(from)} – {fmtDMY(to)} · PRD-F-20/03</div></div><DataTable dense pageSize={type === 'prd' ? 40 : 25} columns={rep.columns.map((c) => ({ ...c, render: c.value ? (r) => c.value(r) : undefined }))} rows={rep.rows} empty="No data for this period." /></Card>}</Page>);
}
