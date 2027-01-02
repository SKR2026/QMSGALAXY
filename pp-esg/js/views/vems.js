// Import of vehicle fuel from VEMS (Super Admin). Shown on the Bulk Upload screen.
import { api } from '../backend.js';
import { html, state, $, run, table, formData, input, select, checks, toast, openDrawer, closeDrawer, liveOrDemo } from '../ui.js';

const lastMonth = () => { const d = new Date(); d.setDate(0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

async function settingsDrawer() {
  const s = await api('vems.status');
  const { config } = s;
  const plants = liveOrDemo(state.plants).map((p) => [p.id, p.name]);
  const kpis = (units) => [...state.kpis.values()].filter((k) => !k.isDemo && k.active && !k.formula && k.valueType === 'number' && units.includes(String(k.unit).toLowerCase()))
    .sort((a, b) => a.code.localeCompare(b.code)).map((k) => [k.id, `${k.code} ${k.name} (${k.unit})`]);
  const panel = openDrawer(html`<h2>VEMS link</h2>
    ${s.error ? html`<div class="errors">${s.error}</div>` : ''}
    <form class="form">
      ${input('projectId', 'VEMS Firebase project ID', config.projectId)}
      ${select('kpi_Diesel', 'Diesel from vehicles goes to KPI (L or KL)', kpis(['l', 'litre', 'litres', 'kl']), config.kpis.Diesel, 'Do not import')}
      ${select('kpi_Petrol', 'Petrol from vehicles goes to KPI (L or KL)', kpis(['l', 'litre', 'litres', 'kl']), config.kpis.Petrol, 'Do not import')}
      ${select('kpi_CNG', 'CNG from vehicles goes to KPI (kg or MT)', kpis(['kg', 'mt']), config.kpis.CNG, 'Do not import')}
      ${s.vemsPlants.map((p) => select(`plant_${p.id}`, `VEMS plant "${p.name || p.code}" is ESG plant`, plants, config.plants[p.id], 'Do not import'))}
      ${checks('owners', 'Vehicles to count', s.owners.map((o) => [o, o]), config.owners)}
      <label class="checks"><span><input type="checkbox" name="auto" ${config.auto ? 'checked' : ''}>Fill last month's drafts automatically every morning</span></label>
    </form>
    <p class="note">Use KPIs that hold vehicle fuel only, and assign them monthly. Fuel for generators or boilers belongs in separate KPIs.</p>
    <div class="actions"><button class="btn" id="vemsSave">Save</button></div>`);
  $('#vemsSave', panel).onclick = (e) => run(e.target, async () => {
    const form = $('form', panel);
    const raw = formData(form);
    const pick = (prefix) => Object.fromEntries(Object.entries(raw).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]));
    // Plants already matched are kept when VEMS cannot be read just now.
    await api('vems.save', { projectId: raw.projectId, kpis: pick('kpi_'), plants: s.error ? config.plants : pick('plant_'),
      owners: [...form.querySelectorAll('[name=owners]:checked')].map((x) => x.value), auto: form.elements.auto.checked });
    // The plant list appears only after VEMS can be read, so the panel is opened again.
    closeDrawer();
    toast('VEMS settings saved.');
    if (s.error) await settingsDrawer();
  });
}

export function vemsCard(el) {
  el.insertAdjacentHTML('beforeend', String(html`<div class="card" id="vems"><h2>Import vehicle fuel from VEMS</h2>
    <form class="form" onsubmit="return false">${input('month', 'Month', lastMonth(), 'type="month"')}</form>
    <div class="actions"><button class="btn alt" id="vemsSettings">VEMS link settings</button><button class="btn" id="vemsPreview">Preview</button></div>
    <div id="vemsResult"></div></div>`));
  const card = $('#vems', el), result = $('#vemsResult', card);
  const month = () => $('[name=month]', card).value;
  const show = (out, done) => {
    result.innerHTML = String(html`${table(['Plant', 'Fuel', 'VEMS quantity', 'ESG KPI', 'Value', 'Result'],
      out.rows.map((r) => [r.plant, r.fuel, `${r.quantity} ${r.fuel === 'CNG' ? 'kg' : 'L'} (${r.count})`, r.kpi, r.value === null ? '' : `${r.value} ${r.unit}`, r.result]), 'No vehicle fuel found for this month with these settings.')}
      ${out.left.length ? html`<p class="note">Left out: ${out.left.map((x) => `${x.count} × ${x.reason}`).join('; ')}.</p>` : ''}
      ${!done && out.rows.some((r) => r.result === 'Will be filled as a draft') ? html`<div class="actions"><button class="btn ok" id="vemsImport">Import as drafts</button></div>` : ''}`);
    const go = $('#vemsImport', result);
    if (go) go.onclick = () => run(go, async () => {
      const saved = await api('vems.import', { month: out.month });
      show(saved, true);
      toast(`${saved.written} entry(ies) filled as drafts.`);
    });
  };
  $('[name=month]', card).onchange = () => { result.innerHTML = ''; };
  $('#vemsSettings', card).onclick = (e) => run(e.target, settingsDrawer);
  $('#vemsPreview', card).onclick = (e) => run(e.target, async () => show(await api('vems.import', { month: month(), dryRun: true })));
}
