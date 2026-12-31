// Environment / Social / Governance tabs: one sub-menu for each topic in the ESG graph list.
import { api } from '../backend.js';
import { html, state, show, table, liveOrDemo } from '../ui.js';
import { kpiSeries, consolidate } from '../analytics.js';
import { VIEWS, RATES, menuOf, menusFor, grouped, total, converted, sumAmount, slices, chartGroups, tonnesPer, rateTable } from '../esg.js';

const CAT = { E: 'Environment', S: 'Social', G: 'Governance' };
const stat = (label, value, cls = '') => html`<div class="card stat ${cls}"><span>${label}</span><b>${value}</b></div>`;
const STANDING = { on: ['On target', 'APPROVED'], near: ['Close to target', 'DRAFT'], off: ['Off target', 'late'], none: ['No target', ''] };
const TREND = { better: ['▲ Improving', 'APPROVED'], worse: ['▼ Worsening', 'late'], stable: ['► Stable', ''], new: ['Not enough history', ''] };
const TONE = { on: '#2e7d5a', near: '#d69e00', off: '#b42318', none: '#7b879c' };
const SLICE = ['#2e7d5a', '#2563aa', '#d69e00', '#7048a8', '#c2410c', '#0f766e', '#be185d', '#4d7c0f', '#64748b', '#92400e'];
const monthName = (m) => `${new Date(2000, Number(m.slice(5)) - 1).toLocaleString('en', { month: 'short' })} ${m.slice(2, 4)}`;
const pill = ([label, cls]) => html`<span class="pill ${cls}">${label}</span>`;
const start = () => state.company.fiscalYearStart;
const view = () => state.filters.view || 'month';

// The selected year, or three years for the year-on-year view. A chosen month means "up to that month".
export async function categoryRows(f, category) {
  const years = view() === 'year' ? [f.year - 2, f.year - 1, Number(f.year)] : [f.year];
  const [{ factors }, ...sets] = await Promise.all([api('factors.list'), ...years.map((year) => api('rows.list', { demo: state.demo, year, plantId: f.plantId, category, slim: 'figures' }))]);
  let rows = sets.flat();
  if (f.month) {
    // Position in the financial year, so every year is compared over the same months.
    const at = (m) => (m - start() + 12) % 12;
    rows = rows.filter((r) => at(Number(r.periodEnd.slice(5))) <= at(Number(f.month)));
  }
  return { rows, factors };
}

// Vertical bars, or a line for month-on-month.
function bars(data, unit, { line = false, top = 0, height = 135 } = {}) {
  let list = data.filter((d) => typeof d.value === 'number');
  if (top) list = [...list].sort((a, b) => b.value - a.value).slice(0, top);
  if (!list.length) return html`<div class="empty">No finally approved data yet.</div>`;
  const W = 420, H = height, T = 16, B = 18, max = Math.max(...list.map((d) => d.value), 0) * 1.1 || 1;
  const slot = W / Math.max(list.length, 4), w = Math.min(slot * 0.6, 46);
  const x = (i) => slot * i + slot / 2, y = (v) => T + (1 - Math.max(v, 0) / max) * (H - T - B);
  return html`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${unit}"><line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="#cbd2de"/>
    ${line && list.length > 1 ? html`<polyline fill="none" stroke="#2563aa" stroke-width="2" points="${list.map((d, i) => `${x(i)},${y(d.value)}`).join(' ')}"/>` : ''}
    ${list.map((d, i) => html`${line && list.length > 1 ? html`<circle cx="${x(i)}" cy="${y(d.value)}" r="3.5" fill="#2563aa"><title>${d.label}: ${show(d.value)} ${unit}</title></circle>`
      : html`<rect x="${x(i) - w / 2}" y="${y(d.value)}" width="${w}" height="${H - B - y(d.value)}" rx="3" fill="#2563aa" fill-opacity="0.85"><title>${d.label}: ${show(d.value)} ${unit}</title></rect>`}
      <text x="${x(i)}" y="${y(d.value) - 5}" text-anchor="middle">${show(d.value)}</text>
      <text x="${x(i)}" y="${H - 6}" text-anchor="middle">${String(d.label).slice(0, list.length > 6 ? 8 : 16)}</text>`)}</svg>`;
}

function donut(parts, unit) {
  const sum = parts.reduce((a, p) => a + p.value, 0);
  if (!sum) return html`<div class="empty">No finally approved data yet.</div>`;
  let at = 25; // start at twelve o'clock (circumference is 100)
  return html`<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="Share by part">${parts.map((p, i) => {
    const share = (p.value / sum) * 100, offset = at;
    at = (at - share + 100) % 100;
    return html`<circle cx="21" cy="21" r="15.9155" fill="none" stroke="${SLICE[i % SLICE.length]}" stroke-width="8" stroke-dasharray="${share} ${100 - share}" stroke-dashoffset="${offset}"><title>${p.label}: ${show(p.value)} ${unit}</title></circle>`;
  })}</svg><ul>${parts.map((p, i) => html`<li><i style="background:${SLICE[i % SLICE.length]}"></i>${p.label}<b>${show(p.value)} ${unit}</b> (${Math.round((p.value / sum) * 1000) / 10}%)</li>`)}</ul></div>`;
}

const chartCard = (title, body, note = '') => html`<div class="card"><h2>${title}</h2>${body}${note ? html`<p class="note">${note}</p>` : ''}</div>`;
const viewName = () => ({ location: 'by location', month: 'month by month', quarter: 'by quarter', year: 'by year' })[view()];
const series = (items, sum) => grouped(items, view(), start()).map((g) => ({ label: g.label, value: sum(g.rows) }));
const trendBars = (items, sum, unit, top) => bars(series(items, sum), unit, { line: view() === 'month', top: view() === 'location' ? top : 0 });

// Energy (GJ) or GHG (tCO2e) worked out from the source quantities and the conversion factors.
function conversionCards(rows, factors, measure, top) {
  const unit = measure === 'energy' ? 'GJ' : 'tCO2e', title = measure === 'energy' ? 'Energy consumption' : 'GHG emissions';
  const { items, missing } = converted(rows, factors, measure);
  if (!items.length) {
    return [chartCard(`${title} (${unit})`, html`<div class="empty">Nothing to calculate yet. This needs finally approved source figures (electricity, fuels, solar) and their conversion factors, which the Super Admin sets under Conversion Factors.</div>`)];
  }
  const note = missing.length ? `Left out for some months because no factor applies: ${missing.join(', ')}.` : '';
  const out = [chartCard(`${title} (${unit}), ${viewName()}`, trendBars(items, sumAmount, unit, top), note),
    chartCard(`${title} by source`, donut(slices(items, (r) => r.kpiName), unit))];
  if (measure === 'energy') out.push(chartCard('Renewable and non-renewable energy', donut(slices(items, (r) => (r.renewable ? 'Renewable' : 'Non-renewable')), unit)));
  else out.push(chartCard('Scope 1 and Scope 2', donut(slices(items.filter((r) => r.scope), (r) => `Scope ${r.scope}`), unit)));
  return out;
}

// One doughnut and one trend for every chart group among these KPIs.
function groupCards(rows, kpis, factors) {
  return [...chartGroups(kpis)].flatMap(([name, members]) => {
    const part = new Map(members.map((m) => [m.kpi.id, m.part]));
    // "KL" and "kL" are one unit.
    const units = [...new Map(members.map((m) => [String(m.kpi.unit).toLowerCase(), m.kpi.unit])).values()];
    let list = rows.filter((r) => r.status === 'APPROVED' && part.has(r.kpiId) && typeof r.value === 'number');
    let unit = units[0], note = '';
    if (units.length > 1) { // e.g. waste in kg and used oil in litres: compare in tonnes
      const skipped = new Set();
      list = list.flatMap((r) => {
        const t = tonnesPer(factors, r);
        if (t === null) { skipped.add(r.kpiName); return []; }
        return [{ ...r, value: r.value * t }];
      });
      unit = 'MT';
      if (skipped.size) note = `Not included, no conversion factor to tonnes: ${[...skipped].join(', ')}.`;
    }
    if (!list.length) return [];
    const byPart = [...new Set(part.values())].map((label) => ({ label, value: total(list.filter((r) => part.get(r.kpiId) === label)) })).filter((p) => p.value > 0);
    return [chartCard(name, donut(byPart, unit), note), chartCard(`${name}: total ${viewName()}`, trendBars(list, total, unit, 0))];
  });
}

// Monthly actual as bars (coloured by standing) with the target as a dashed line.
function monthlyChart(k) {
  const W = 420, H = 215, L = 2, T = 16, B = 18;
  const top = Math.max(...k.months.flatMap((m) => [m.actual, m.target]).filter((v) => typeof v === 'number'), 0) * 1.1 || 1;
  const y = (v) => T + (1 - Math.max(v, 0) / top) * (H - T - B);
  const slot = (W - 2 * L) / Math.max(k.months.length, 4), w = Math.min(slot * 0.72, 56);
  const x = (i) => L + slot * i + slot / 2;
  return html`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${k.name} by month">
    <line x1="${L}" x2="${W - L}" y1="${H - B}" y2="${H - B}" stroke="#cbd2de"/>
    ${k.months.map((m, i) => (typeof m.actual !== 'number' ? '' : html`<rect x="${x(i) - w / 2}" y="${y(m.actual)}" width="${w}" height="${H - B - y(m.actual)}" rx="3"
        fill="${TONE[m.standing]}" fill-opacity="${m.count < m.total ? 0.4 : 0.85}"><title>${monthName(m.month)}: ${show(m.actual)} ${k.unit}, target ${show(m.target)}, ${m.count} of ${m.total} approved</title></rect>
      <text x="${x(i)}" y="${y(Math.max(m.actual, m.target ?? 0)) - 5}" text-anchor="middle">${show(m.actual)}${m.count < m.total ? '*' : ''}</text>`))}
    ${k.months.map((m, i) => (typeof m.target !== 'number' ? '' : html`<line x1="${x(i) - slot / 2 + 3}" x2="${x(i) + slot / 2 - 3}" y1="${y(m.target)}" y2="${y(m.target)}" stroke="#0b2545" stroke-width="1.6" stroke-dasharray="5 3"/>`))}
    ${k.months.map((m, i) => html`<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${monthName(m.month)}</text>`)}</svg>`;
}

// One KPI in the chosen view. Monthly keeps the target line and standing.
function kpiCard(k, rows) {
  const head = html`<h2><small class="note">${k.code}</small><br>${k.name}</h2>`;
  const tags = html`<p class="tags">${pill(STANDING[k.standing])} ${pill(TREND[k.trend])}</p>`;
  if (!k.last) return html`<div class="card kpi">${head}<div class="empty">No finally approved data yet.</div></div>`;
  const numeric = typeof k.last.actual === 'number';
  const own = rows.filter((r) => r.kpiId === k.id);
  const groups = grouped(own, view(), start()).map((g) => ({ label: g.label, value: consolidate(g.rows).actual }));
  let body;
  if (!numeric) body = html`<div class="checks">${groups.filter((g) => g.value !== null).map((g) => html`<span class="pill">${g.label}: ${show(g.value)}</span>`)}</div>`;
  else body = view() === 'month' ? monthlyChart(k) : bars(groups, k.unit, { height: 215 });
  return html`<div class="card kpi" style="border-top:4px solid ${TONE[k.standing]}">
    <div class="khead"><div>${head}<span class="note">${monthName(k.last.month)}${k.last.count < k.last.total ? ` (only ${k.last.count} of ${k.last.total} entries approved)` : ''}${typeof k.last.target === 'number' ? ` · target ${show(k.last.target)}` : ''}${numeric ? ` · ${k.direction === 'lower' ? 'lower' : 'higher'} is better` : ''}${k.change === undefined || k.change === null ? '' : ` · ${k.change > 0 ? '+' : ''}${k.change}% on earlier months`}</span></div>
      <div class="side">${tags}<div class="now"><b>${show(k.last.actual)}</b> ${k.unit}</div></div></div>
    ${body}</div>`;
}

function summary(rows, factors, category) {
  const list = kpiSeries(rows, category);
  const attention = list.filter((k) => k.last && (k.standing === 'off' || k.trend === 'worse'));
  const n = (test) => list.filter(test).length;
  let headline = '';
  if (category === 'E') {
    const byCode = (...codes) => rows.filter((r) => r.status === 'APPROVED' && codes.includes(String(r.kpiCode).replace(/^DEMO-/, '')));
    const water = byCode('ENV-009'), waste = byCode('ENV-012', 'ENV-013');
    const measured = (title, items) => chartCard(`${title}, ${viewName()}`, trendBars(items, total, items[0]?.unit || '', 5));
    headline = html`<div class="kpis headline">${conversionCards(rows, factors, 'energy', 5)}${conversionCards(rows, factors, 'ghg', 5)}
      ${measured('Water consumption', water)}${measured('Waste generation', waste)}</div>
      <p class="note">By location shows the top 5 plants.</p>`;
  }
  return html`${headline}<div class="grid">
      ${stat('On target', n((k) => k.standing === 'on'), 'E')}${stat('Close to target', n((k) => k.standing === 'near'))}
      ${stat('Off target', n((k) => k.standing === 'off'))}${stat('Worsening', n((k) => k.trend === 'worse'))}${stat('No approved data', n((k) => !k.last))}
    </div>
    <div class="card"><h2>Needs management attention</h2>${table(['KPI', 'Latest', 'Target', 'Standing', 'Trend'],
      attention.map((k) => [html`<b>${k.code}</b> ${k.name}`, `${show(k.last.actual)} ${k.unit} (${monthName(k.last.month)})`, show(k.last.target), pill(STANDING[k.standing]), pill(TREND[k.trend])]),
      'No KPI is off target or worsening.')}</div>`;
}

function topic(rows, factors, category, menu, kpis) {
  const mine = kpis.filter((k) => k.category === category && menuOf(k) === menu);
  // Waste Targets: the waste streams shown against their monthly targets.
  const listed = menu === 'Waste Targets' ? [...mine, ...kpis.filter((k) => (k.charts || []).some((c) => c.group === 'Waste by type'))] : mine;
  const ids = new Set(listed.map((k) => k.id));
  const own = rows.filter((r) => ids.has(r.kpiId));
  const derived = [];
  if (menu === 'Energy') derived.push(...conversionCards(rows, factors, 'energy', 0));
  if (menu === 'GHG Emission') derived.push(...conversionCards(rows, factors, 'ghg', 0));
  if (menu !== 'Waste Targets') derived.push(...groupCards(own, listed, factors));
  const rates = menu !== 'Hires and Turnover' ? [] : RATES.map((rate) => [rate[0], rateTable(rows, kpis, view(), start(), rate)]).filter(([, data]) => data.length)
    .map(([name, data]) => chartCard(`${name} (%)`, table([view() === 'location' ? 'Plant' : 'Period', 'All', 'Male', 'Female'], data.map((d) => [d.label, show(d.all), show(d.male), show(d.female)])),
      'People who joined or left, divided by the average of opening and closing head count.'));
  const cards = kpiSeries(own, category);
  if (!derived.length && !rates.length && !cards.length) {
    return html`<div class="card"><div class="empty">No ${menu} KPIs are assigned for this selection.${listed.length ? '' : ' The Super Admin can add them under ESG KPI Master.'}</div></div>`;
  }
  return html`${derived.length || rates.length ? html`<div class="kpis headline">${derived}${rates}</div>` : ''}<div class="kpis">${cards.map((k) => kpiCard(k, own))}</div>`;
}

export function categoryView(rows, factors, category) {
  const kpis = liveOrDemo(state.kpis);
  const menus = menusFor(category, kpis);
  const chosen = (state.filters.menu ||= {})[category];
  const menu = menus.includes(chosen) ? chosen : '';
  const button = (attr, value, label, on) => html`<button type="button" data-${attr}="${value}" aria-pressed="${on}" class="${on ? 'on' : ''}">${label}</button>`;
  return html`<nav class="submenu" aria-label="${CAT[category]} topics">${['', ...menus].map((m) => button('menu', m, m || 'Summary', m === menu))}</nav>
    <div class="pillrow" role="group" aria-label="Chart view"><span>View</span>${VIEWS.map(([k, label]) => button('chart', k, label, k === view()))}</div>
    <p class="note">${state.filters.dashboard?.month ? 'Position up to the selected month. ' : ''}Finally approved data only.${view() === 'month' ? ' Dashed line = target. Faded bar with * = not every entry for that month is approved yet.' : ''}</p>
    ${menu ? topic(rows, factors, category, menu, kpis) : summary(rows, factors, category)}`;
}

export function bindCategory(el, category, reload) {
  el.querySelectorAll('[data-menu]').forEach((b) => { b.onclick = () => { state.filters.menu[category] = b.dataset.menu; reload(); }; });
  el.querySelectorAll('[data-chart]').forEach((b) => { b.onclick = () => { state.filters.view = b.dataset.chart; reload(); }; });
}
