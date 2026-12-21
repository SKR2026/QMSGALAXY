import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, DataTable, ExportMenu, Field, Loading, Page, Select } from '../components.jsx';
import { useApp, useLoad } from '../lib/app.jsx';
import { attendanceStats, groupBy, loadAttendance, loadConcerns, loadOpenActions, yearRange } from '../lib/data.js';
import { exportCsv, exportXlsx } from '../lib/export.js';
import { istToday } from '../lib/format.js';
import { deptKpis } from '@shared/ryg.js';
import { yearOptions } from './Dashboard.jsx';

const useYearData = (scope, year, withAtt) => useLoad(async () => {
  const [from, to] = yearRange(year);
  const [concerns, actions, att] = await Promise.all([loadConcerns(scope, { from, to }), loadOpenActions(scope), withAtt ? loadAttendance(scope, from, to) : []]);
  return { concerns, actions, att };
}, [JSON.stringify(scope), year]);

export function DeptPerformance() {
  const app = useApp(); const [year, setYear] = useState(istToday().slice(0, 4)); const today = istToday();
  const { loading, error, data, reload } = useYearData(app.scope, year, true);
  const rows = useMemo(() => {
    if (!data) return [];
    const key = (id) => app.deptCode(id) || 'UNK';
    const g = groupBy(data.concerns, (c) => key(c.deptId)); const ga = groupBy(data.actions, (a) => key(a.deptId)); const gt = groupBy(data.att, (a) => key(a.deptId));
    return Object.keys({ ...g, ...ga }).map((code) => { const k = deptKpis(g[code] || []); const open = (g[code] || []).filter((c) => c.status === 'open');
      return { id: code, code, name: app.masters.departments.find((d) => d.code === code)?.name || code, ...k, red: open.filter((c) => c.ryg === 'R').length, pendingActions: (ga[code] || []).length, overdueActions: (ga[code] || []).filter((a) => a.targetDate < today).length, attPct: attendanceStats(gt[code] || []).pct }; }).sort((a, b) => b.total - a.total);
  }, [data, app.masters.departments, today]); // eslint-disable-line
  const cols = [{ key: 'code', label: 'Dept' }, { key: 'name', label: 'Department' }, { key: 'total', label: 'Total' }, { key: 'open', label: 'Open' }, { key: 'closed', label: 'Closed' }, { key: 'red', label: 'Open RED' }, { key: 'pendingActions', label: 'Pending actions' }, { key: 'overdueActions', label: 'Overdue actions' }, { key: 'avgDaysToClose', label: 'Avg days to close' }, { key: 'commitmentPct', label: 'Commitment %' }, { key: 'attPct', label: 'FRM attendance %' }];
  return (<Page title="Department Performance" subtitle={app.selected === 'ALL' ? 'All plants in scope' : app.plantName(app.selected)} actions={<><Field label="Year"><Select value={year} onChange={setYear} options={yearOptions()} /></Field><ExportMenu onExcel={() => exportXlsx(`Dept_Performance_${year}`, [{ name: 'Departments', columns: cols, rows }])} onCsv={() => exportCsv(`Dept_Performance_${year}`, cols, rows)} /></>}>
    {loading && <Loading />}{error && <Loading error={error} retry={reload} />}
    {data && <><Card title="Concerns and actions by department"><ResponsiveContainer width="100%" height={280}><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="code" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="open" fill="#f9a825" name="Open" /><Bar dataKey="closed" fill="#2e7d32" name="Closed" /><Bar dataKey="overdueActions" fill="#c62828" name="Overdue actions" /></BarChart></ResponsiveContainer></Card>
      <Card title="Department scorecard"><DataTable columns={cols} rows={rows} pageSize={50} /></Card></>}</Page>);
}

export function PlantComparison() {
  const app = useApp(); const [year, setYear] = useState(istToday().slice(0, 4)); const today = istToday();
  const { loading, error, data, reload } = useYearData(app.scope, year, true);
  const rows = useMemo(() => (data ? app.scopeIds.map((pid) => { const c = data.concerns.filter((x) => x.plantId === pid); const a = data.actions.filter((x) => x.plantId === pid); const k = deptKpis(c);
    return { id: pid, plant: app.plantName(pid), ...k, red: c.filter((x) => x.status === 'open' && x.ryg === 'R').length, overdueActions: a.filter((x) => x.targetDate < today).length, attPct: attendanceStats(data.att.filter((x) => x.plantId === pid)).pct }; }) : []), [data]); // eslint-disable-line
  const cols = [{ key: 'plant', label: 'Plant' }, { key: 'total', label: 'Total' }, { key: 'open', label: 'Open' }, { key: 'closed', label: 'Closed' }, { key: 'red', label: 'Open RED' }, { key: 'overdueActions', label: 'Overdue actions' }, { key: 'avgDaysToClose', label: 'Avg days to close' }, { key: 'commitmentPct', label: 'Commitment %' }, { key: 'attPct', label: 'FRM attendance %' }];
  return (<Page title="Plant Comparison" subtitle="Corporate view – all plants side by side" actions={<><Field label="Year"><Select value={year} onChange={setYear} options={yearOptions()} /></Field><ExportMenu onExcel={() => exportXlsx(`Plant_Comparison_${year}`, [{ name: 'Plants', columns: cols, rows }])} /></>}>
    {loading && <Loading />}{error && <Loading error={error} retry={reload} />}
    {data && <><div className="grid g2"><Card title="Open vs closed"><ResponsiveContainer width="100%" height={260}><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="plant" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="open" fill="#f9a825" name="Open" /><Bar dataKey="closed" fill="#2e7d32" name="Closed" /><Bar dataKey="red" fill="#c62828" name="Open RED" /></BarChart></ResponsiveContainer></Card>
      <Card title="Avg days to close · Commitment % · Attendance %"><ResponsiveContainer width="100%" height={260}><BarChart data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="plant" /><YAxis /><Tooltip /><Legend /><Bar dataKey="avgDaysToClose" fill="#2f80ed" name="Avg days" /><Bar dataKey="commitmentPct" fill="#2e7d32" name="Commitment %" /><Bar dataKey="attPct" fill="#0b2447" name="Attendance %" /></BarChart></ResponsiveContainer></Card></div>
      <Card title="Plant scorecard"><DataTable columns={cols} rows={rows} pageSize={50} /></Card></>}</Page>);
}
