import { api } from '../backend.js';
import { html, state, $, has, show, table, statusPill, select, formData, yearOptions, monthOptions, fiscalYear, liveOrDemo } from '../ui.js';
import { openRecord } from './records.js';
import { categoryView, bindCategory, categoryRows } from './category.js';
import { userStatusHtml, bindUserStatus } from './user-status.js';

const CAT = { E: 'Environment', S: 'Social', G: 'Governance' };
const COLOR = { overall: '#0b2545', E: '#2e7d5a', S: '#2563aa', G: '#7048a8' };
const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
const stat = (label, value, cls = '', extra = '') => html`<div class="card stat ${cls}"><span>${label}</span><b>${value}</b>${extra}</div>`;
const hbar = (label, value, cls) => html`<div class="hbar"><span>${label}</span><div class="bar" title="${pct(value)}"><i class="${cls}" style="width:${value || 0}%"></i></div><span>${pct(value)}</span></div>`;
const delta = (now, before) => {
  if (now === null || before === null) return html`<span>No earlier data to compare</span>`;
  const d = Math.round((now - before) * 10) / 10;
  return html`<span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)} vs previous period</span>`;
};

function trendChart(trend) {
  const W = 640, H = 165, L = 30, B = 22, T = 8;
  const x = (i) => L + (i * (W - L - 12)) / 11, y = (v) => T + (1 - v / 100) * (H - T - B);
  const line = (key) => {
    const pts = trend.map((t, i) => (t[key] === null ? null : [x(i), y(t[key]), t])).filter(Boolean);
    return html`<polyline fill="none" stroke="${COLOR[key]}" stroke-width="${key === 'overall' ? 3 : 1.8}" points="${pts.map((p) => `${p[0]},${p[1]}`).join(' ')}"/>
      ${pts.map(([px, py, t]) => html`<circle cx="${px}" cy="${py}" r="3.5" fill="${COLOR[key]}"><title>${t.label}: ${key === 'overall' ? 'Overall' : CAT[key]} ${t[key]}</title></circle>`)}`;
  };
  return html`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Monthly score trend">
    ${[0, 25, 50, 75, 100].map((v) => html`<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e6ee"/><text x="0" y="${y(v) + 3}">${v}</text>`)}
    ${trend.map((t, i) => html`<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${t.label.slice(0, 3)}</text>`)}
    ${['E', 'S', 'G', 'overall'].map(line)}</svg>
    <div class="legend">${['overall', 'E', 'S', 'G'].map((k) => html`<span><i style="background:${COLOR[k]}"></i>${CAT[k] || 'Overall'}</span>`)}</div>`;
}

async function workDashboard(el, reload) {
  const { rows, approved } = await api('rows.work', { demo: state.demo });
  const mine = [], cards = [];
  if (has('maker')) {
    const list = rows.filter((r) => r.makerId === state.user.id);
    const open = list.filter((r) => ['NOT_STARTED', 'DRAFT', 'RETURNED_BY_CHECKER', 'RETURNED_BY_ADMIN'].includes(r.status));
    cards.push(stat('To enter', open.length, 'O'), stat('Returned to you', open.filter((r) => r.status.startsWith('RETURNED')).length),
      stat('Overdue', open.filter((r) => r.overdue).length), stat('With Checker / Super Admin', list.filter((r) => ['SUBMITTED', 'PENDING_ADMIN'].includes(r.status)).length),
      stat('Approved this year', approved));
    mine.push(...open);
  }
  if (has('checker')) {
    const queue = rows.filter((r) => r.checkerId === state.user.id && r.status === 'SUBMITTED');
    cards.push(stat('Waiting for your check', queue.length, 'S'));
    mine.push(...queue);
  }
  mine.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  el.innerHTML = String(html`<div class="grid">${cards}</div><div class="card"><h2>Your next actions</h2>
    ${table(['Plant', 'KPI', 'Period', 'Due', 'Status', ''], mine.slice(0, 50).map((r) => [r.plantName, r.kpiName, r.periodLabel, r.dueDate, statusPill(r),
      html`<button class="btn sm" data-open="${r.id}">${r.status === 'SUBMITTED' && r.checkerId === state.user.id ? 'Review' : 'Enter'}</button>`]), 'You are all caught up.')}</div>`);
  el.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openRecord(b.dataset.open, reload); });
}

const TABS = [['', 'Overview'], ['E', 'Environment'], ['S', 'Social'], ['G', 'Governance'], ['users', 'Submission status']];
// Makers and Checkers see the same dashboard, built from their own KPIs only (the server limits the rows),
// with their to-do list as one more tab.
const isWorker = () => !has('superadmin', 'management', 'plantadmin');
const tabBar = (current) => html`<div class="tabs" role="tablist">${(isWorker() ? [...TABS, ['actions', 'My actions']] : TABS).map(([k, label]) => html`<button type="button" role="tab" aria-selected="${k === current}" class="${k === current ? 'on' : ''}" data-tab="${k}">${label}</button>`)}</div>`;
const bindTabs = (el, reload) => el.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { state.filters.dashboardTab = b.dataset.tab; reload(); }; });

// One-tap Plant / Year / Month filters.
function pillBar(f) {
  const row = (label, key, list) => html`<div class="pillrow" role="group" aria-label="${label}"><span>${label}</span>${list.map(([v, text]) => {
    const on = String(v) === String(f[key] ?? '');
    return html`<button type="button" data-f="${key}" data-v="${v}" aria-pressed="${on}" class="${on ? 'on' : ''}">${text}</button>`;
  })}</div>`;
  return html`<div class="pillbar">
    ${row('Plant', 'plantId', [['', 'All plants'], ...liveOrDemo(state.plants).map((p) => [p.id, p.name])])}
    <div class="pillgroup">${row('Year', 'year', yearOptions().slice(1, 4).map(([v, t]) => [v, t.replace(/20(\d\d)-/, '$1-')]))}<i class="sep" aria-hidden="true"></i>${row('Month', 'month', [['', 'All'], ...monthOptions()])}</div></div>`;
}
const bindPills = (el, f, reload) => el.querySelectorAll('[data-f]').forEach((b) => {
  b.onclick = () => {
    const next = { ...f, [b.dataset.f]: b.dataset.v };
    if (b.dataset.f === 'month' && b.dataset.v) next.quarter = '';
    state.filters.dashboard = next;
    reload();
  };
});

export async function dashboardView(el, reload) {
  const f = (state.filters.dashboard ||= { year: fiscalYear() });
  const tab = state.filters.dashboardTab || '';
  if (tab === 'actions' && isWorker()) {
    el.innerHTML = String(html`${tabBar(tab)}<div id="work"></div>`);
    bindTabs(el, reload);
    await workDashboard($('#work', el), reload);
    return;
  }
  if (tab === 'users') {
    let rows = await api('rows.list', { demo: state.demo, year: f.year, plantId: f.plantId, slim: 'people' });
    // Here a month means the entries of that reporting month only.
    if (f.month) rows = rows.filter((r) => Number(r.periodEnd.slice(5)) === Number(f.month));
    el.innerHTML = String(html`${pillBar(f)}${tabBar(tab)}${userStatusHtml(rows)}`);
    bindTabs(el, reload);
    bindPills(el, f, reload);
    bindUserStatus(el, rows);
    return;
  }
  if (tab) {
    const { rows, factors } = await categoryRows(f, tab);
    el.innerHTML = String(html`${pillBar(f)}${tabBar(tab)}${categoryView(rows, factors, tab)}`);
    bindTabs(el, reload);
    bindPills(el, f, reload);
    bindCategory(el, tab, reload);
    return;
  }
  const d = await api('dashboard', { ...f, demo: state.demo });
  const n = d.counts;
  el.innerHTML = String(html`${pillBar(f)}
    ${tabBar('')}
    <form class="filters">
      ${select('quarter', 'Quarter', [1, 2, 3, 4].map((q) => [q, `Q${q}`]), f.quarter, 'All')}
      ${select('category', 'ESG category', Object.entries(CAT), f.category, 'All')}
      ${select('kpiId', 'KPI', liveOrDemo(state.kpis).map((k) => [k.id, `${k.code} ${k.name}`]), f.kpiId, 'All KPIs')}
      ${select('status', 'Approval status', [...Object.entries(state.statusLabels), ['OVERDUE', 'Overdue']], f.status, 'All')}
    </form>
    <div class="grid">
      ${stat('Overall ESG score', show(d.scores.overall), 'O', delta(d.scores.overall, d.previous.overall))}
      ${['E', 'S', 'G'].map((k) => stat(`${CAT[k]} score`, show(d.scores[k]), k, delta(d.scores[k], d.previous[k])))}
    </div>
    <div class="grid">
      ${stat('Reporting completion', pct(n.completion), '', html`<div class="bar"><i style="width:${n.completion || 0}%"></i></div><span>${n.approved} of ${n.total} approved</span>`)}
      ${stat('Pending with Maker', n.pendingMaker)}${stat('Pending with Checker', n.pendingChecker)}
      ${stat('Pending with Super Admin', n.pendingAdmin)}${stat('Overdue', n.overdue, '', n.overdue ? html`<span class="down">Needs follow-up</span>` : '')}
    </div>
    <p class="note">Scores run from 0 to 100: average achievement against target, using finally approved data only. KPIs without a target are not scored.</p>
    <div class="two">
      <div class="card"><h2>Month-wise trend</h2>${trendChart(d.trend)}</div>
      <div class="card"><h2>Category performance</h2>${['E', 'S', 'G'].map((k) => hbar(CAT[k], d.scores[k], k))}
        <h2 style="margin-top:20px">Plant comparison</h2>${d.plants.length ? d.plants.map((p) => hbar(p.name, p.overall, '')) : html`<div class="empty">No data for this selection.</div>`}</div>
    </div>
    <div class="card"><h2>Plant ranking</h2>${table(['Rank', 'Plant', 'Overall', 'Environment', 'Social', 'Governance', 'Completion', 'Overdue'],
      d.plants.map((p) => [show(p.rank), p.name, show(p.overall), show(p.E), show(p.S), show(p.G), pct(p.completion), p.overdue]))}</div>
    <div class="card"><h2>KPI target versus achievement</h2>${table(['KPI', 'Category', 'Actual', 'Target', 'Unit', 'Achievement', 'Approved'],
      d.kpis.map((k) => [html`<b>${k.code}</b> ${k.name}`, CAT[k.category], show(k.actual), show(k.target), k.unit,
        k.achievement === null || !k.count ? '—' : html`<div class="bar"><i class="${k.category}" style="width:${k.achievement}%"></i></div>${k.achievement}%`, `${k.count} of ${k.total}`]))}</div>`);
  bindTabs(el, reload);
  bindPills(el, f, reload);
  $('form', el).onchange = (e) => {
    const next = { ...f, ...formData(e.currentTarget) };
    if (e.target.name === 'month' && next.month) next.quarter = '';
    if (e.target.name === 'quarter' && next.quarter) next.month = '';
    state.filters.dashboard = next;
    reload();
  };
}
