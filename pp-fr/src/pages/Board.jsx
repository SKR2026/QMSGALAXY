import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, DataTable, Dot, ExportMenu, Field, Loading, Page, Ryg, Select } from '../components.jsx';
import { useApp, useLoad } from '../lib/app.jsx';
import { loadConcerns, yearRange } from '../lib/data.js';
import { exportCsv, exportPdf, exportXlsx } from '../lib/export.js';
import { fmtDMY, istToday } from '../lib/format.js';
import { qfrtbColumns } from '../lib/qfrtb.js';
import { effectivenessStatus, commitmentStatus } from '@shared/ryg.js';
import { STAGE_BY_KEY, STAGE_KEYS } from '@shared/constants.js';
import { yearOptions } from './Dashboard.jsx';

export default function Board() {
  const app = useApp(); const nav = useNavigate(); const { scope, scopeIds, depById, selected } = app;
  const [year, setYear] = useState(istToday().slice(0, 4)); const [limit, setLimit] = useState(300);
  const [f, setF] = useState({ status: '', ryg: '', dept: '', priority: '', q: '' });
  const [from, to] = yearRange(year); const today = istToday();
  const { loading, error, data, reload } = useLoad(() => loadConcerns(scope, { from, to, limit }), [JSON.stringify(scope), year, limit]);
  const cols = useMemo(() => qfrtbColumns(app), [app.masters, selected]); // eslint-disable-line
  const rows = useMemo(() => (data || []).filter((c) => (!f.status || c.status === f.status) && (!f.ryg || c.ryg === f.ryg) && (!f.dept || c.deptId === f.dept) && (!f.priority || c.priority === f.priority)
    && (!f.q || `${c.frmNo} ${c.issueDescription} ${c.productName} ${c.ownerName} ${c.whoCalled} ${c.customerConcernNo}`.toLowerCase().includes(f.q.toLowerCase()))), [data, f]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const deptOpts = Object.values(depById).filter((d) => scopeIds.includes(d.plantId)).map((d) => ({ value: d.id, label: `${d.code}${scopeIds.length > 1 ? ` (${app.plantCode(d.plantId)})` : ''}` }));
  const table = [
    { key: 'frmNo', label: 'FRM No.', render: (r) => <b className="nowrap">{r.frmNo}</b>, value: (r) => r.frmNo },
    ...(scopeIds.length > 1 ? [{ key: 'plant', label: 'Plant', value: (r) => app.plantName(r.plantId) }] : []),
    { key: 'dateOpened', label: 'Opened', value: (r) => r.dateOpened, render: (r) => fmtDMY(r.dateOpened), className: 'nowrap' },
    { key: 'who', label: 'Called / Answered', value: (r) => `${r.whoCalled || ''}/${r.whoAnswered || ''}` },
    { key: 'cc', label: 'CC # / Src', value: (r) => [r.source, r.customerConcernNo].filter(Boolean).join(' ') },
    { key: 'product', label: 'Product', value: (r) => r.productName },
    { key: 'issue', label: 'Issue', render: (r) => <span>{r.priority === 'Critical' && <span className="tag crit">CRITICAL </span>}{r.issueDescription}</span>, value: (r) => r.issueDescription },
    { key: 'owner', label: 'Owner', value: (r) => r.ownerName },
    { key: 'stages', label: 'Stages (1→10)', render: (r) => <span className="nowrap">{STAGE_KEYS.map((k) => <Dot key={k} v={(r.st || {})[k]} title={`${STAGE_BY_KEY[k].short}: ${(r.st || {})[k] || '-'}`} />)}</span>, value: (r) => (r.overdueStages || 0) },
    { key: 'forecast', label: 'Forecast', value: (r) => r.forecastCloseDate || '', render: (r) => fmtDMY(r.forecastCloseDate), className: 'nowrap' },
    { key: 'actual', label: 'Actual close', value: (r) => r.actualCloseDate || '', render: (r) => fmtDMY(r.actualCloseDate), className: 'nowrap' },
    { key: 'ryg', label: 'RYG', render: (r) => <Ryg v={r.ryg} />, value: (r) => r.ryg },
    { key: 'eff', label: 'M1 M2 M3', render: (r) => (r.status === 'closed' ? <span className="nowrap">{[0, 1, 2].map((i) => <Dot key={i} v={effectivenessStatus((r.eff || [])[i], today)} title={`Month-${i + 1}`} />)}</span> : '–'), value: (r) => r.status },
    { key: 'dept', label: 'Dept', value: (r) => app.deptCode(r.deptId) },
    { key: 'age', label: 'Days', value: (r) => r.ageDays ?? '' },
    { key: 'st', label: 'Status', render: (r) => (r.status === 'closed' ? <span className="tag">Closed {commitmentStatus(r)}</span> : <span className="tag">Open</span>), value: (r) => r.status },
  ];
  const name = `QFRTB_${selected === 'ALL' ? 'AllPlants' : app.plantCode(selected)}_${year}`;
  return (<Page title="Quality Fast Response Tracking Board" subtitle="PRD-F-20 · all concerns with RYG status"
    actions={<><Field label="Year"><Select value={year} onChange={(v) => { setYear(v); setLimit(300); }} options={yearOptions()} /></Field>
      <ExportMenu onExcel={() => exportXlsx(name, [{ name: 'QFRTB', columns: cols, rows }])} onCsv={() => exportCsv(name, cols, rows)} onPdf={() => exportPdf(name, 'Quality Fast Response Tracking Board', cols, rows, { subtitle: `${selected === 'ALL' ? 'All plants' : app.plantName(selected)} · ${year}` })} />
      {app.can('concern.create', app.defaultPlant) && <button className="btn primary" onClick={() => nav('/concerns/new')}>+ New concern</button>}</>}>
    <div className="filters"><Field label="Search"><input value={f.q} onChange={(e) => set('q')(e.target.value)} placeholder="FRM no., issue, product, owner…" /></Field>
      <Field label="Status"><Select value={f.status} onChange={set('status')} placeholder="All" options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} /></Field>
      <Field label="RYG"><Select value={f.ryg} onChange={set('ryg')} placeholder="All" options={[{ value: 'R', label: 'Red' }, { value: 'Y', label: 'Yellow' }, { value: 'G', label: 'Green' }]} /></Field>
      <Field label="Department"><Select value={f.dept} onChange={set('dept')} placeholder="All" options={deptOpts} /></Field>
      <Field label="Priority"><Select value={f.priority} onChange={set('priority')} placeholder="All" options={['Normal', 'High', 'Critical'].map((x) => ({ value: x, label: x }))} /></Field></div>
    <Card>{loading && <Loading />}{error && <Loading error={error} retry={reload} />}
      {data && <DataTable columns={table} rows={rows} dense pageSize={25} onRow={(r) => nav(`/concerns/${r.id}`)} empty="No concerns match the filters." />}
      {data && data.length >= limit && <div className="pager"><button className="btn" onClick={() => setLimit(limit + 500)}>Load more records</button></div>}</Card></Page>);
}
