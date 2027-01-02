// Conversion factors (Super Admin only; the server enforces this too).
import { api } from '../backend.js';
import { bindBulkDelete, html, state, $, show, run, table, openDrawer, closeDrawer, formData, input, select, liveOrDemo, withProgress, toast } from '../ui.js';

const num = (v) => (v === null || v === undefined ? '—' : String(v));
const SCOPE = { 0: 'None', 1: 'Scope 1', 2: 'Scope 2', 3: 'Scope 3' };
const LIKELY = {
  'ENG-ELEC': (n) => /electric/i.test(n) && !/solar|renewable|generat|export/i.test(n), 'ENG-DSL': (n) => /diesel|\bhsd\b/i.test(n),
  'ENG-PET': (n) => /petrol|gasoline/i.test(n), 'ENG-LPG': (n) => /\blpg\b/i.test(n), 'ENG-PNG': (n) => /\bpng\b|natural gas/i.test(n),
  'ENG-SOL': (n) => /solar/i.test(n), 'WST-UOIL': (n) => /(used|waste) oil/i.test(n),
};

// A KPI may use a bigger or smaller unit than the factor: L and KL, kg and MT.
const TIMES = { 'l>kl': 1000, 'kl>l': 0.001, 'kg>mt': 1000, 'mt>kg': 0.001 };
const times = (from, to) => (from.toLowerCase() === to.toLowerCase() ? 1 : TIMES[`${from}>${to}`.toLowerCase()]);
const scaled = (v, n) => (v === null ? null : Number((v * n).toPrecision(10)));
const NEW = 'new';
const CATEGORY_OF = (code) => (/^(ENG|GRID)-/.test(code) ? 'Energy' : /^(WM)-/.test(code) ? 'Water and waste' : 'Emissions');

// One row per source. The Super Admin ticks rows, and each is saved on an existing KPI or on a new one.
function defaultsDrawer(defaults, kpis, factors, reload) {
  const rows = defaults.map((d) => {
    const usable = [...kpis.values()].filter((k) => k.active && k.valueType === 'number' && times(d.unit, String(k.unit)));
    let found = usable.filter((k) => k.code.replace(/^DEMO-/, '') === d.code);
    if (!found.length) found = usable.filter((k) => LIKELY[d.code]?.(k.name));
    // With two possible KPIs nothing is chosen: a factor on both would count the same quantity twice.
    return { ...d, usable, chosen: found.length === 1 ? found[0].id : found.length ? '' : NEW, matched: found.length === 1 };
  });
  const figures = (v) => [v.energy === null ? '' : `${v.energy} GJ`, v.ghg === null ? '' : `${v.ghg} tCO2e`, v.mass === null ? '' : `${v.mass} t`, v.scope ? `Scope ${v.scope}` : ''].filter(Boolean).join(' · ');
  const groups = [...new Set(rows.map((d) => d.group))];
  const panel = openDrawer(html`<h2>Load default factors</h2>
    <p class="note">Tick what you need, then press Save at the bottom. Check the figures before you report them. A new KPI is created for a ticked row that has none. Figures already saved are kept as they are.</p>
    <form class="form"><label class="wide">Find<input type="search" id="find" placeholder="Type a name, e.g. diesel, steel, flight"></label>
    ${groups.map((g, i) => html`<details class="wide card" ${i ? '' : 'open'}><summary><b>${g}</b> (${rows.filter((d) => d.group === g).length})</summary>
      <label class="checks"><span><input type="checkbox" data-all>Tick all in this group</span></label>
      ${rows.filter((d) => d.group === g).map((d) => html`<div class="factor-row" data-find="${d.label.toLowerCase()} ${d.code.toLowerCase()}">
        <label class="checks"><span><input type="checkbox" name="use" value="${d.code}" ${d.matched ? 'checked' : ''}><b>${d.label}</b>&nbsp;(per ${d.unit})</span></label>
        ${d.values.map((v) => html`<div class="note">${d.values.length > 1 ? `From ${v.from}: ` : ''}${figures(v)} · ${v.source}</div>`)}
        <select name="${d.code}" aria-label="KPI for ${d.label}"><option value="" ${d.chosen ? '' : 'selected'}>Select a KPI</option>
          <option value="${NEW}" ${d.chosen === NEW ? 'selected' : ''}>Create new KPI ${d.code}</option>
          ${d.usable.map((k) => html`<option value="${k.id}" ${d.chosen === k.id ? 'selected' : ''}>${k.code} ${k.name} (${k.unit})</option>`)}</select></div>`)}</details>`)}
    <div class="wide actions"><button class="btn" id="saveDefaults">Save ticked factors</button></div></form>`);
  const form = $('form', panel);
  const button = $('#saveDefaults', form);
  const count = () => { const n = form.querySelectorAll('[name=use]:checked').length; button.textContent = n ? `Save ticked factors (${n})` : 'Save ticked factors'; };
  form.addEventListener('change', (e) => {
    if (e.target.matches('[data-all]')) e.target.closest('details').querySelectorAll('.factor-row:not([hidden]) [name=use]').forEach((x) => { x.checked = e.target.checked; });
    count();
  });
  $('#find', form).oninput = (e) => {
    const words = e.target.value.trim().toLowerCase();
    form.querySelectorAll('details').forEach((box) => {
      let shown = 0;
      box.querySelectorAll('.factor-row').forEach((row) => { row.hidden = !row.dataset.find.includes(words); shown += row.hidden ? 0 : 1; });
      box.hidden = !shown;
      if (words) box.open = !!shown;
    });
  };
  count();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const ticked = rows.filter((d) => form.querySelector(`[name=use][value="${d.code}"]`).checked).map((d) => ({ ...d, to: form.elements[d.code].value }));
    const missing = ticked.find((d) => !d.to);
    if (!ticked.length || missing) { toast(missing ? `Choose the KPI for ${missing.label}, or untick it.` : 'Tick at least one row.', true); return; }
    const chosen = ticked.filter((d) => d.to !== NEW).map((d) => d.to);
    if (new Set(chosen).size < chosen.length) { toast('The same KPI is chosen for two different sources.', true); return; }
    const fresh = ticked.filter((d) => d.to === NEW);
    if (fresh.length && !window.confirm(`${fresh.length} new KPI(s) will be added to ESG KPI Master. Continue?`)) return;
    let saved = 0, added = 0;
    const ok = await run(e.submitter, () => withProgress('Saving factors', async (bar) => {
      const total = fresh.length + ticked.reduce((n, d) => n + d.values.length, 0);
      const units = [...state.units];
      let done = 0;
      bar.set(0, total);
      for (const d of ticked) {
        let kpiId = d.to, unit = d.unit;
        if (d.to === NEW) {
          if (!units.some((x) => x.toLowerCase() === d.unit.toLowerCase())) { await api('units.save', { add: d.unit }); units.push(d.unit); }
          const codes = new Set([...kpis.values()].map((k) => k.code));
          const code = codes.has(d.code) ? `${d.code.slice(0, 28)}-2` : d.code;
          kpiId = (await api('kpis.save', { code, name: d.label, category: 'E', subcategory: CATEGORY_OF(d.code), unit: d.unit, valueType: 'number', direction: 'lower', isDemo: state.demo })).id;
          added++;
          bar.set(++done, total);
        } else unit = String(kpis.get(d.to).unit);
        const n = times(d.unit, unit);
        for (const v of d.values) {
          if (!factors.some((f) => f.kpiId === kpiId && f.from === v.from)) {
            await api('factors.save', { ...v, kpiId, scope: String(v.scope), energy: scaled(v.energy, n), ghg: scaled(v.ghg, n), mass: scaled(v.mass, n) });
            saved++;
          }
          bar.set(++done, total);
        }
      }
    }));
    if (ok) toast(saved ? `${saved} factor(s) saved${added ? `, ${added} KPI(s) added` : ''}.` : 'Those factors are already saved.');
    if (ok || saved || added) { closeDrawer(); reload(true); }
  };
}

export async function factorsView(el, reload) {
  const { factors, suggestions, defaults = [] } = await api('factors.list');
  const kpis = new Map(liveOrDemo(state.kpis).map((k) => [k.id, k]));
  const saved = factors.filter((f) => kpis.has(f.kpiId));
  const pending = suggestions.filter((f) => kpis.has(f.kpiId));
  const name = (id) => html`<b>${kpis.get(id).code}</b> ${kpis.get(id).name}`;
  const cells = (f) => [name(f.kpiId), f.unit, f.from, num(f.energy), num(f.ghg), num(f.mass), SCOPE[f.scope], f.renewable ? 'Yes' : 'No', f.source];
  const HEAD = ['Source KPI', 'Per 1', 'Applies from', 'GJ', 'tCO2e', 'Tonnes', 'Scope', 'Renewable', 'Source of figure'];
  el.innerHTML = String(html`<div class="actions" style="margin:0 0 12px"><button class="btn" id="add">Add factor</button> <button type="button" class="btn alt" id="defaults">Load default factors</button></div>
    <div class="card"><h2>Factors in use</h2>${saved.length ? html`<div class="actions" style="margin:0 0 10px"><label class="checks"><span><input type="checkbox" id="pickAll">Select all ${saved.length}</span></label>
      <button type="button" class="btn danger sm" id="deleteSelected" disabled>Delete selected</button></div>` : ''}${table(['', ...HEAD, ''], saved.map((f, i) => [html`<input type="checkbox" data-pick="${f.id}" aria-label="Select factor for ${kpis.get(f.kpiId).code} from ${f.from}">`, ...cells(f), html`<button class="btn alt sm" data-edit="${i}">Edit</button> <button class="btn danger sm" data-del="${f.id}">Delete</button>`]),
      'No factors yet, so energy (GJ) and GHG (tCO2e) are not calculated.')}
      <p class="note">A factor applies from its month until a later one for the same KPI. To record a new year's value, add a new factor rather than editing the old one, so past figures stay the same. Every change is in the audit trail.</p></div>
    ${pending.length ? html`<div class="card"><h2>Suggested factors, not in use until you save them</h2>${table([...HEAD, ''], pending.map((f, i) => [...cells(f), html`<button class="btn alt sm" data-use="${i}">Review and save</button>`]))}
      <p class="note">Check each figure against your own bills, fuel test certificates and reporting standard. Fuel factors count CO2 only.</p></div>` : ''}`);
  const edit = (f, title) => {
    const list = [...kpis.values()].filter((k) => k.valueType === 'number').map((k) => [k.id, `${k.code} ${k.name} (${k.unit})`]);
    const panel = openDrawer(html`<h2>${title}</h2><form class="form">
      <div class="wide">${select('kpiId', 'Source KPI', list, f.kpiId, 'Select')}</div>
      ${input('from', 'Applies from (month)', f.from, 'type="month" required')}${input('energy', 'GJ per unit', f.energy, 'inputmode="decimal"')}
      ${input('ghg', 'tCO2e per unit', f.ghg, 'inputmode="decimal"')}${input('mass', 'Tonnes per unit', f.mass, 'inputmode="decimal"')}
      ${select('scope', 'Emission scope', Object.entries(SCOPE), f.scope ?? 0)}
      <label class="checks"><span><input type="checkbox" name="renewable" data-bool ${f.renewable ? 'checked' : ''}>Renewable energy</span></label>
      <label class="wide">Source of the figure<input name="source" value="${f.source || ''}" required></label>
      <div class="wide actions"><button class="btn">Save factor</button></div></form>`);
    $('form', panel).onsubmit = async (e) => {
      e.preventDefault();
      if (await run(e.submitter, () => api('factors.save', formData(e.target)), 'Factor saved.')) { closeDrawer(); reload(); }
    };
  };
  if (saved.length) bindBulkDelete(el, 'factors.bulkDelete', 'factor(s). Figures that used them will be recalculated', reload);
  $('#add', el).onclick = () => edit({}, 'Add factor');
  $('#defaults', el).onclick = () => (defaults.length ? defaultsDrawer(defaults, kpis, saved, reload)
    : toast('Default factors need the updated server. Run the Cloud Shell deploy command.', true));
  el.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => edit(saved[b.dataset.edit], 'Edit factor'); });
  el.querySelectorAll('[data-use]').forEach((b) => { b.onclick = () => edit(pending[b.dataset.use], 'Review suggested factor'); });
  el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (confirm('Delete this factor? Figures that used it will be recalculated.') && await run(b, () => withProgress('Deleting', () => api('factors.delete', { id: b.dataset.del })), 'Deleted.')) reload(); }; });
}
