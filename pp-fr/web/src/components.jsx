import { useEffect, useMemo, useState } from 'react';
import { RYG_NAME } from './lib/format.js';

export const Ryg = ({ v, label }) => (v ? <span className={`ryg ryg-${v}`} title={RYG_NAME[v]}>{label ?? v}</span> : <span className="ryg ryg-none">–</span>);
export const Dot = ({ v, title }) => <span className={`dot dot-${v || 'none'}`} title={title || RYG_NAME[v] || ''} />;
export const Card = ({ title, actions, children, className = '' }) => (<section className={`card ${className}`}>{(title || actions) && <header className="card-h"><h3>{title}</h3><div className="row">{actions}</div></header>}{children}</section>);
export const Page = ({ title, subtitle, actions, children }) => (<div className="page"><div className="page-h"><div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div><div className="row wrap">{actions}</div></div>{children}</div>);
export const Loading = ({ error, retry }) => (error ? <div className="alert err">{error} {retry && <button className="btn sm" onClick={retry}>Retry</button>}</div> : <div className="muted pad">Loading…</div>);
export const Empty = ({ children = 'No records found.' }) => <div className="empty">{children}</div>;
export const Kpi = ({ label, value, sub, tone }) => (<div className={`kpi ${tone || ''}`}><div className="kpi-v">{value}</div><div className="kpi-l">{label}</div>{sub && <div className="kpi-s">{sub}</div>}</div>);

export function Modal({ title, onClose, children, wide, footer }) {
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  return (<div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><header><h3>{title}</h3><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></header><div className="modal-b">{children}</div>{footer && <footer>{footer}</footer>}</div></div>);
}
export const Field = ({ label, hint, children, wide }) => (<label className={`field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>);
export const Select = ({ value, onChange, options, placeholder, ...p }) => (<select value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...p}>{placeholder !== undefined && <option value="">{placeholder}</option>}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>);

// Sortable, client-paginated table. columns: {key,label,value?,render?,sort?,className?}
export function DataTable({ columns, rows, pageSize = 25, onRow, empty, dense, rowClass, footer }) {
  const [sort, setSort] = useState(null); const [page, setPage] = useState(0);
  const sorted = useMemo(() => { if (!sort) return rows; const c = columns.find((x) => x.key === sort.key); const val = (r) => (c.value ? c.value(r) : r[c.key]); return [...rows].sort((a, b) => { const x = val(a) ?? ''; const y = val(b) ?? ''; return (x < y ? -1 : x > y ? 1 : 0) * (sort.dir === 'desc' ? -1 : 1); }); }, [rows, sort, columns]);
  useEffect(() => setPage(0), [rows.length]);
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize)); const view = sorted.slice(page * pageSize, page * pageSize + pageSize);
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (<div><div className="tablewrap"><table className={`tbl ${dense ? 'dense' : ''}`}><thead><tr>{columns.map((c) => (<th key={c.key} className={c.className} onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'asc' }))} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>{c.label}{sort?.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>))}</tr></thead>
    <tbody>{view.map((r, i) => (<tr key={r.id || i} className={`${onRow ? 'click' : ''} ${rowClass ? rowClass(r) : ''}`} onClick={onRow ? () => onRow(r) : undefined}>{columns.map((c) => <td key={c.key} className={c.className}>{c.render ? c.render(r) : c.value ? c.value(r) : r[c.key]}</td>)}</tr>))}</tbody>{footer}</table></div>
    {pages > 1 && <div className="pager"><button className="btn sm" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Prev</button><span>Page {page + 1} / {pages} · {rows.length} rows</span><button className="btn sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next ›</button></div>}</div>);
}

export function ExportMenu({ onExcel, onCsv, onPdf, onPrint }) {
  return (<div className="row">{onExcel && <button className="btn sm" onClick={onExcel}>⬇ Excel</button>}{onCsv && <button className="btn sm" onClick={onCsv}>⬇ CSV</button>}{onPdf && <button className="btn sm" onClick={onPdf}>⬇ PDF</button>}{onPrint && <button className="btn sm" onClick={onPrint}>🖶 Print</button>}</div>);
}
export function Tabs({ tabs, value, onChange }) { return (<div className="tabs" role="tablist">{tabs.map((t) => <button key={t.value} role="tab" aria-selected={value === t.value} className={value === t.value ? 'on' : ''} onClick={() => onChange(t.value)}>{t.label}</button>)}</div>); }
export function Confirm({ title, text, onYes, onNo, yes = 'Confirm', needReason }) {
  const [reason, setReason] = useState('');
  return (<Modal title={title} onClose={onNo} footer={<><button className="btn" onClick={onNo}>Cancel</button><button className="btn primary" disabled={needReason && reason.trim().length < 5} onClick={() => onYes(reason.trim())}>{yes}</button></>}><p>{text}</p>{needReason && <Field label="Reason (required)"><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}</Modal>);
}
