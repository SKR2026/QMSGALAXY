import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, Field, Kpi, Loading, Page, Select } from '../components.jsx';
import { useApp, useLoad } from '../lib/app.jsx';
import { attendanceStats, deptTable, groupBy, loadAttendance, loadConcerns, loadOpenActions, yearRange } from '../lib/data.js';
import { istToday } from '../lib/format.js';
import { deptKpis, weeklySeries } from '@shared/ryg.js';

const C = { R: '#c62828', Y: '#f9a825', G: '#2e7d32', blue: '#2f80ed', navy: '#0b2447', grey: '#9aa7ba' };
export const yearOptions = () => { const y = Number(istToday().slice(0, 4)); return Array.from({ length: 12 }, (_, i) => ({ value: String(y - i), label: String(y - i) })); };

export default function Dashboard({ corporate }) {
  const { scope, scopeIds, selected, depById, plantName, corp } = useApp();
  const effScope = corporate ? (corp ? null : scope) : scope;
  const [year, setYear] = useState(istToday().slice(0, 4)); const [dept, setDept] = useState('');
  const today = istToday(); const [from, to] = yearRange(year);
  const { loading, error, data, reload } = useLoad(async () => {
    const [concerns, actions, att] = await Promise.all([loadConcerns(effScope, { from, to }), loadOpenActions(effScope), loadAttendance(effScope, from, to)]);
    return { concerns, actions, att };
  }, [JSON.stringify(effScope), year]);
  const v = useMemo(() => {
    if (!data) return null;
    const concerns = data.concerns.filter((c) => !dept || c.deptId === dept); const actions = data.actions.filter((a) => !dept || a.deptId === dept);
    const k = deptKpis(concerns); const open = concerns.filter((c) => c.status === 'open');
    const ryg = ['R', 'Y', 'G'].map((x) => ({ name: x === 'R' ? 'Red' : x === 'Y' ? 'Yellow' : 'Green', key: x, value: concerns.filter((c) => c.ryg === x).length })).filter((x) => x.value);
    const depts = deptTable(concerns, depById, actions, today);
    const attByDept = Object.entries(groupBy(data.att, (a) => a.deptId || 'none')).map(([id, rows]) => ({ name: depById[id]?.code || '—', ...attendanceStats(rows) }));
    return { k, ryg, depts, week: weeklySeries(concerns), attByDept, red: open.filter((c) => c.ryg === 'R').length, overdue: actions.filter((a) => a.targetDate < today).length, att: attendanceStats(data.att), dueSoon: actions.filter((a) => a.targetDate >= today && a.targetDate <= istToday(new Date(Date.now() + 3 * 864e5))).length };
  }, [data, dept, depById, today]);
  const depOpts = Object.values(depById).filter((d) => scopeIds.includes(d.plantId)).reduce((m, d) => { m[d.code] ||= { value: d.id, label: d.code }; return m; }, {});
  return (<Page title={corporate ? 'Corporate Dashboard' : 'Dashboard'} subtitle={corporate ? 'Consolidated across all plants' : selected === 'ALL' ? 'All my plants' : plantName(selected)}
    actions={<><Field label="Year"><Select value={year} onChange={setYear} options={yearOptions()} /></Field>{!corporate && <Field label="Department"><Select value={dept} onChange={setDept} placeholder="All" options={Object.values(depOpts)} /></Field>}</>}>
    {loading && <Loading />}{error && <Loading error={error} retry={reload} />}
    {v && (<>
      <div className="kpis" data-testid="kpis"><Kpi label="Total concerns" value={v.k.total} /><Kpi label="Open" value={v.k.open} tone="Y" /><Kpi label="Closed" value={v.k.closed} tone="G" /><Kpi label="Open – RED" value={v.red} tone="R" sub="> 40 days / critical overdue" /><Kpi label="Overdue actions" value={v.overdue} tone="R" /><Kpi label="Due in 3 days" value={v.dueSoon} tone="Y" /><Kpi label="Avg days to close" value={v.k.avgDaysToClose} /><Kpi label="Commitment %" value={`${v.k.commitmentPct}%`} sub="closed on/before forecast" tone="G" /><Kpi label="FRM attendance" value={`${v.att.pct}%`} sub={`${v.att.total} entries`} /></div>
      <div className="grid g2">
        <Card title="Issue status by department (total / open / closed)"><ResponsiveContainer width="100%" height={260}><BarChart data={v.depts}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="code" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="total" fill={C.navy} /><Bar dataKey="open" fill={C.Y} /><Bar dataKey="closed" fill={C.G} /></BarChart></ResponsiveContainer></Card>
        <Card title="Overall RYG of concerns"><ResponsiveContainer width="100%" height={260}><PieChart><Pie data={v.ryg} dataKey="value" nameKey="name" label outerRadius={90}>{v.ryg.map((e) => <Cell key={e.key} fill={C[e.key]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer></Card>
        <Card title="Average days to close by department"><ResponsiveContainer width="100%" height={260}><BarChart data={v.depts}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="code" /><YAxis /><Tooltip /><Bar dataKey="avgDaysToClose" name="Avg days" fill={C.blue} /></BarChart></ResponsiveContainer></Card>
        <Card title="Commitment level by department (%)"><ResponsiveContainer width="100%" height={260}><BarChart data={v.depts}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="code" /><YAxis domain={[0, 100]} /><Tooltip /><Bar dataKey="commitmentPct" name="Commitment %" fill={C.G} /></BarChart></ResponsiveContainer></Card>
        <Card title="Week-wise issue status"><ResponsiveContainer width="100%" height={260}><LineChart data={v.week}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="week" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Line dataKey="opened" stroke={C.Y} name="Opened" /><Line dataKey="closed" stroke={C.G} name="Closed" /></LineChart></ResponsiveContainer></Card>
        <Card title="Week-wise average days to close"><ResponsiveContainer width="100%" height={260}><LineChart data={v.week}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="week" /><YAxis /><Tooltip /><Line dataKey="avgDays" stroke={C.blue} name="Avg days" /></LineChart></ResponsiveContainer></Card>
        <Card title="FRM attendance by department (%)" className="g-span"><ResponsiveContainer width="100%" height={240}><BarChart data={v.attByDept}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis domain={[0, 100]} /><Tooltip /><Bar dataKey="pct" name="Attendance %" fill={C.navy} /></BarChart></ResponsiveContainer></Card>
      </div></>)}
  </Page>);
}
