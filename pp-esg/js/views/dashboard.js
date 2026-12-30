import { api } from '../backend.js';
import { html, state, $, has, show, table, statusPill, select, formData, yearOptions, monthOptions, fiscalYear, liveOrDemo } from '../ui.js';
import { openRecord } from './records.js';
import { kpiSeries } from '../analytics.js';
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
  const W = 640, H = 220, L = 30, B = 22, T = 8;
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
  const rows = await api('rows.list', { demo: state.demo });
  const mine = [], cards = [];
  if (has('maker')) {
    const list = rows.filter((r) => r.makerId === state.user.id);
    const open = list.filter((r) => ['NOT_STARTED', 'DRAFT', 'RETURNED_BY_CHECKER', 'RETURNED_BY_ADMIN'].includes(r.status));
    cards.push(stat('To enter', open.length, 'O'), stat('Returned to you', open.filter((r) => r.status.startsWith('RETURNED')).length),
      stat('Overdue', open.filter((r) => r.overdue).length), stat('With Checker / Super Admin', list.filter((r) => ['SUBMITTED', 'PENDING_ADMIN'].includes(r.status)).length),
      stat('Finally approved', list.filter((r) => r.status === 'APPROVED').length));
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

const STANDING = { on: ['On target', 'APPROVED'], near: ['Close to target', 'DRAFT'], off: ['Off target', 'late'], none: ['No target', ''] };
const TREND = { better: ['▲ Improving', 'APPROVED'], worse: ['▼ Worsening', 'late'], stable: ['► Stable', ''], new: ['Not enough history', ''] };
const TONE = { on: '#2e7d5a', near: '#d69e00', off: '#b42318', none: '#7b879c' };
const monthName = (m) => `${new Date(2000, Number(m.slice(5)) - 1).toLocaleString('en', { month: 'short' })} ${m.slice(2, 4)}`;
const pill = ([label, cls]) => html`<span class="pill ${cls}">${label}</span>`;

// Monthly actual as bars (coloured by standing) with the target as a dashed line.
function kpiChart(k) {
  const W = 420, H = 180, L = 6, T = 20, B = 20;
  const top = Math.max(...k.months.flatMap((m) => [m.actual, m.target]).filter((v) => typeof v === 'number'), 0) * 1.1 || 1;
  const y = (v) => T + (1 - Math.max(v, 0) / top) * (H - T - B);
  const slot = (W - 2 * L) / Math.max(k.months.length, 4), w = Math.min(slot * 0.6, 46);
  const x = (i) => L + slot * i + slot / 2;
  return html`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${k.name} by month">
    <line x1="${L}" x2="${W - L}" y1="${H - B}" y2="${H - B}" stroke="#cbd2de"/>
    ${k.months.map((m, i) => (typeof m.actual !== 'number' ? '' : html`<rect x="${x(i) - w / 2}" y="${y(m.actual)}" width="${w}" height="${H - B - y(m.actual)}" rx="3"
        fill="${TONE[m.standing]}" fill-opacity="${m.count < m.total ? 0.4 : 0.85}"><title>${monthName(m.month)}: ${show(m.actual)} ${k.unit}, target ${show(m.target)}, ${m.count} of ${m.total} approved</title></rect>
      <text x="${x(i)}" y="${y(Math.max(m.actual, m.target ?? 0)) - 5}" text-anchor="middle">${show(m.actual)}${m.count < m.total ? '*' : ''}</text>`))}
    ${k.months.map((m, i) => (typeof m.target !== 'number' ? '' : html`<line x1="${x(i) - slot / 2 + 3}" x2="${x(i) + slot / 2 - 3}" y1="${y(m.target)}" y2="${y(m.target)}" stroke="#0b2545" stroke-width="1.6" stroke-dasharray="5 3"/>`))}
    ${k.months.map((m, i) => html`<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${monthName(m.month)}</text>`)}</svg>`;
}

function kpiCard(k) {
  const head = html`<h2><small class="note">${k.code}</small><br>${k.name}</h2>`;
  if (!k.last) return html`<div class="card kpi">${head}<div class="empty">No finally approved data yet.</div></div>`;
  const numeric = typeof k.last.actual === 'number';
  const scale = Math.max(...k.plants.map((p) => (typeof p.value === 'number' ? p.value : 0)), 0) || 1;
  return html`<div class="card kpi" style="border-top:4px solid ${TONE[k.standing]}">${head}
    <p>${pill(STANDING[k.standing])} ${pill(TREND[k.trend])}</p>
    <div class="now"><b>${show(k.last.actual)}</b> ${k.unit}<span class="note">${monthName(k.last.month)}${k.last.count < k.last.total ? ` (only ${k.last.count} of ${k.last.total} entries approved)` : ''}${typeof k.last.target === 'number' ? ` · target ${show(k.last.target)}` : ''}${numeric ? ` · ${k.direction === 'lower' ? 'lower' : 'higher'} is better` : ''}${k.change === undefined || k.change === null ? '' : ` · ${k.change > 0 ? '+' : ''}${k.change}% on earlier months`}</span></div>
    ${numeric ? kpiChart(k) : html`<div class="checks">${k.months.map((m) => html`<span class="pill ${m.standing === 'on' ? 'APPROVED' : m.standing === 'off' ? 'late' : ''}">${monthName(m.month)}: ${show(m.actual)}</span>`)}</div>`}
    ${k.plants.length > 1 ? html`<div class="note">By plant, ${monthName(k.last.month)}</div>${k.plants.map((p) => (typeof p.value === 'number'
      ? html`<div class="hbar"><span>${p.name}</span><div class="bar" title="target ${show(p.target)}"><i style="width:${(Math.max(p.value, 0) / scale) * 100}%;background:${TONE[p.standing]}"></i></div><span>${show(p.value)}</span></div>`
      : html`<div class="note">${p.name}: ${show(p.value)}</div>`))}` : ''}</div>`;
}

function categoryTab(rows, key) {
  const list = kpiSeries(rows, key);
  if (!list.length) return html`<div class="card"><div class="empty">No ${CAT[key]} KPIs for this selection.</div></div>`;
  const attention = list.filter((k) => k.last && (k.standing === 'off' || k.trend === 'worse'));
  const n = (test) => list.filter(test).length;
  return html`<div class="grid">
      ${stat('On target', n((k) => k.standing === 'on'), 'E')}${stat('Close to target', n((k) => k.standing === 'near'))}
      ${stat('Off target', n((k) => k.standing === 'off'))}${stat('Worsening', n((k) => k.trend === 'worse'))}${stat('No approved data', n((k) => !k.last))}
    </div>
    <div class="card"><h2>Needs management attention</h2>${table(['KPI', 'Latest', 'Target', 'Standing', 'Trend'],
      attention.map((k) => [html`<b>${k.code}</b> ${k.name}`, `${show(k.last.actual)} ${k.unit} (${monthName(k.last.month)})`, show(k.last.target), pill(STANDING[k.standing]), pill(TREND[k.trend])]),
      'No KPI is off target or worsening.')}</div>
    <p class="note">Finally approved data only. Dashed line = target. Faded bar with * = not every entry for that month is approved yet. Trend compares the latest month with the average of up to three earlier months, for the same plants; changes under 2% count as stable.</p>
    <div class="kpis">${list.map(kpiCard)}</div>`;
}

const TABS = [['', 'Overview'], ['E', 'Environment'], ['S', 'Social'], ['G', 'Governance'], ['users', 'Submission status']];
const tabBar = (current) => html`<div class="tabs" role="tablist">${TABS.map(([k, label]) => html`<button type="button" role="tab" aria-selected="${k === current}" class="${k === current ? 'on' : ''}" data-tab="${k}">${label}</button>`)}</div>`;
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
  if (!has('superadmin', 'management', 'plantadmin')) return workDashboard(el, reload);
  const f = (state.filters.dashboard ||= { year: fiscalYear() });
  const tab = state.filters.dashboardTab || '';
  if (tab === 'users') {
    let rows = await api('rows.list', { demo: state.demo, year: f.year, plantId: f.plantId });
    // Here a month means the entries of that reporting month only.
    if (f.month) rows = rows.filter((r) => Number(r.periodEnd.slice(5)) === Number(f.month));
    el.innerHTML = String(html`${tabBar(tab)}${pillBar(f)}${userStatusHtml(rows)}`);
    bindTabs(el, reload);
    bindPills(el, f, reload);
    bindUserStatus(el, rows);
    return;
  }
  if (tab) {
    let rows = await api('rows.list', { demo: state.demo, year: f.year, plantId: f.plantId });
    if (f.month) {
      // A chosen month means "position as of that month", so earlier months stay for the trend.
      const m = Number(f.month);
      const upTo = `${m >= state.company.fiscalYearStart ? Number(f.year) : Number(f.year) + 1}-${String(m).padStart(2, '0')}`;
      rows = rows.filter((r) => r.periodEnd <= upTo);
    }
    el.innerHTML = String(html`${tabBar(tab)}${pillBar(f)}${f.month ? html`<p class="note">Position up to the selected month.</p>` : ''}${categoryTab(rows, tab)}`);
    bindTabs(el, reload);
    bindPills(el, f, reload);
    return;
  }
  const d = await api('dashboard', { ...f, demo: state.demo });
  const n = d.counts;
  el.innerHTML = String(html`${tabBar('')}
    ${pillBar(f)}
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
