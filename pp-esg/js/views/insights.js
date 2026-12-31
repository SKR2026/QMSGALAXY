// Sankey Flow and Net-Zero Tracker tabs.
import { api } from '../backend.js';
import { html, state, $, has, show, run, table, select, formData, openDrawer, closeDrawer, liveOrDemo, yearOptions, fiscalYear } from '../ui.js';
import { sankey } from '../sankey.js';

const KINDS = [['energy', 'Energy'], ['ghg', 'GHG emissions'], ['water', 'Water'], ['waste', 'Waste']];
const EMPTY = {
  energy: 'No flow yet. Approve energy source entries and set their conversion factors.',
  ghg: 'No flow yet. Approve fuel or electricity entries and set their conversion factors with a scope.',
  water: 'No flow yet. Approve water withdrawal, consumption or discharge entries.',
  waste: 'No flow yet. Approve hazardous or non-hazardous waste and disposal entries.',
};
const fy = (y) => (state.company.fiscalYearStart === 1 ? `${y}` : `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`);
const plantSelect = (f) => select('plantId', 'Plant', liveOrDemo(state.plants).map((p) => [p.id, p.name]), f.plantId, 'All plants');

export async function flowView(el, reload) {
  const f = (state.filters.flow ||= { year: fiscalYear(), plantId: '', kind: 'energy' });
  const d = await api('insights.flow', { year: f.year, plantId: f.plantId, kind: f.kind, demo: state.demo });
  const title = KINDS.find(([k]) => k === d.kind)[1];
  el.innerHTML = String(html`<form class="filters">${select('year', 'Reporting year', yearOptions(), f.year)}${plantSelect(f)}</form>
    <nav class="submenu" aria-label="Flow type">${KINDS.map(([k, label]) => html`<button type="button" data-menu="${k}" class="${k === f.kind ? 'on' : ''}" aria-pressed="${k === f.kind}">${label}</button>`)}</nav>
    <div class="card"><h2>${title} flow (${d.unit})</h2>${d.links.length ? sankey(d.links, d.unit) : html`<div class="empty">${EMPTY[d.kind]}</div>`}
      <p class="note">Finally approved data only.${['water', 'waste'].includes(d.kind) ? ' The two sides differ when some entries are missing or not yet approved.' : ''}</p></div>
    ${d.links.length ? html`<div class="card">${table(['From', 'To', `Amount (${d.unit})`], d.links.map((l) => [l.from, l.to, show(l.value)]))}</div>` : ''}`);
  $('form', el).onchange = (e) => { Object.assign(f, formData(e.currentTarget)); reload(); };
  el.querySelectorAll('[data-menu]').forEach((b) => { b.onclick = () => { f.kind = b.dataset.menu; reload(); }; });
}

const STATUS = { on: ['On track', 'APPROVED'], off: ['Above pathway', 'late'], progress: ['Year in progress', 'DRAFT'], future: ['Planned', ''], none: ['No data', ''] };

// Bars show actual emissions, the line shows the pathway to the target.
function pathway(years) {
  const W = 900, H = 260, L = 8, B = 22, T = 18;
  const max = Math.max(...years.map((y) => Math.max(y.actual || 0, y.goal || 0)), 0) * 1.15 || 1;
  const slot = (W - L) / years.length, x = (i) => L + slot * i + slot / 2, y = (v) => T + (1 - v / max) * (H - T - B);
  const every = Math.ceil(years.length / 10);
  const line = years.map((r, i) => (r.goal === null ? null : `${x(i)},${y(r.goal)}`)).filter(Boolean);
  return html`<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Emissions against the reduction pathway"><line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="#cbd2de"/>
    ${years.map((r, i) => html`${r.actual === null ? '' : html`<rect x="${x(i) - Math.min(slot * 0.3, 24)}" y="${y(r.actual)}" width="${Math.min(slot * 0.6, 48)}" height="${H - B - y(r.actual)}" rx="3" fill="${r.status === 'off' ? '#b42318' : '#2e7d5a'}" fill-opacity="${r.status === 'progress' ? 0.45 : 0.85}"><title>${fy(r.year)}: ${show(r.actual)} tCO2e</title></rect>`}
      ${i % every ? '' : html`<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${fy(r.year).replace('FY 20', 'FY')}</text>`}`)}
    ${line.length > 1 ? html`<polyline fill="none" stroke="#0b2545" stroke-width="2" stroke-dasharray="6 4" points="${line.join(' ')}"/>` : ''}</svg>
    <div class="legend"><span><i style="background:#2e7d5a"></i>Actual</span><span><i style="background:#b42318"></i>Above pathway</span><span><i style="background:#0b2545"></i>Pathway</span></div>`;
}

export async function netZeroView(el, reload) {
  const f = (state.filters.netzero ||= { plantId: '' });
  const d = await api('insights.netzero', { plantId: f.plantId, demo: state.demo });
  const t = d.target;
  const done = d.years.filter((y) => y.status === 'on' || y.status === 'off').at(-1);
  const cut = done && d.base ? Math.round((1 - done.actual / d.base) * 1000) / 10 : null;
  const stat = (label, value) => html`<div class="card stat"><span>${label}</span><b>${value}</b></div>`;
  el.innerHTML = String(html`<form class="filters">${plantSelect(f)}</form>
    ${has('superadmin') ? html`<div class="actions" style="margin:0 0 12px"><button class="btn" id="target">${t ? 'Change target' : 'Set target'}</button></div>` : ''}
    ${t ? html`<div class="grid">${stat(`Base year ${fy(t.baseYear)}`, d.base === null ? 'No data' : `${show(d.base)} t`)}${stat('Target', `${t.reductionPct}% lower by ${fy(t.targetYear)}`)}
      ${stat(done ? `Change by ${fy(done.year)}` : 'Change so far', cut === null ? '—' : `${cut >= 0 ? '▼' : '▲'} ${Math.abs(cut)}%`)}${stat('Latest full year', done ? STATUS[done.status][0] : 'No data')}</div>`
      : html`<div class="card"><div class="empty">No target set yet.${has('superadmin') ? '' : ' Ask the Super Admin to set one.'}</div></div>`}
    <div class="card"><h2>Emissions and pathway (tCO2e)</h2>${d.years.some((r) => r.actual !== null) ? pathway(d.years) : html`<div class="empty">No emissions yet. Approve fuel or electricity entries and set their conversion factors with a scope.</div>`}
      <p class="note">${d.basis === 'calculated' ? 'Calculated from approved fuel and electricity entries using your conversion factors.' : 'Taken from the approved Scope 1 and Scope 2 KPIs (ENV-005, ENV-006).'} Offsets and removals are not counted.</p></div>
    <div class="card">${table(['Year', 'Scope 1', 'Scope 2', 'Scope 3', 'Total', 'Pathway', 'Status'], d.years.map((r) => [fy(r.year), show(r.scope1), show(r.scope2), show(r.scope3), show(r.actual), show(r.goal),
      html`<span class="pill ${STATUS[r.status][1]}">${STATUS[r.status][0]}</span>`]))}</div>`);
  $('form', el).onchange = (e) => { Object.assign(f, formData(e.currentTarget)); reload(); };
  const button = $('#target', el);
  if (button) button.onclick = () => {
    const panel = openDrawer(html`<h2>Net-zero target</h2><form class="form">
      <label>Base year (first year of the financial year)<input name="baseYear" inputmode="numeric" required value="${t?.baseYear ?? d.current}"></label>
      <label>Target year<input name="targetYear" inputmode="numeric" required value="${t?.targetYear ?? ''}"></label>
      <label>Reduction from base year, percent<input name="reductionPct" inputmode="decimal" required value="${t?.reductionPct ?? ''}"></label>
      <div class="wide actions"><button class="btn">Save target</button></div></form>`);
    $('form', panel).onsubmit = async (e) => {
      e.preventDefault();
      if (await run(e.submitter, () => api('insights.target', { ...formData(e.target), demo: state.demo }), 'Target saved.')) { closeDrawer(); reload(); }
    };
  };
}
