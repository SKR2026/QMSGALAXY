// Conversion factors (Super Admin only; the server enforces this too).
import { api } from '../backend.js';
import { bindBulkDelete, html, state, $, show, run, table, openDrawer, closeDrawer, formData, input, select, liveOrDemo, withProgress } from '../ui.js';

const num = (v) => (v === null || v === undefined ? '—' : String(v));
const SCOPE = { 0: 'None', 1: 'Scope 1', 2: 'Scope 2' };

export async function factorsView(el, reload) {
  const { factors, suggestions } = await api('factors.list');
  const kpis = new Map(liveOrDemo(state.kpis).map((k) => [k.id, k]));
  const saved = factors.filter((f) => kpis.has(f.kpiId));
  const pending = suggestions.filter((f) => kpis.has(f.kpiId));
  const name = (id) => html`<b>${kpis.get(id).code}</b> ${kpis.get(id).name}`;
  const cells = (f) => [name(f.kpiId), f.unit, f.from, num(f.energy), num(f.ghg), num(f.mass), SCOPE[f.scope], f.renewable ? 'Yes' : 'No', f.source];
  const HEAD = ['Source KPI', 'Per 1', 'Applies from', 'GJ', 'tCO2e', 'Tonnes', 'Scope', 'Renewable', 'Source of figure'];
  el.innerHTML = String(html`<div class="actions" style="margin:0 0 12px"><button class="btn" id="add">Add factor</button></div>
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
  el.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => edit(saved[b.dataset.edit], 'Edit factor'); });
  el.querySelectorAll('[data-use]').forEach((b) => { b.onclick = () => edit(pending[b.dataset.use], 'Review suggested factor'); });
  el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (confirm('Delete this factor? Figures that used it will be recalculated.') && await run(b, () => withProgress('Deleting', () => api('factors.delete', { id: b.dataset.del })), 'Deleted.')) reload(); }; });
}
