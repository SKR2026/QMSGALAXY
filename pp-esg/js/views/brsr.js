// BRSR report: figures from approved data, text from the Super Admin.
import { api } from '../backend.js';
import { html, state, $, has, show, run, table, select, formData, openDrawer, closeDrawer, download, liveOrDemo, yearOptions, fiscalYear } from '../ui.js';

export async function brsrView(el, reload) {
  const f = (state.filters.brsr ||= { year: fiscalYear(), plantId: '', section: 'A' });
  const r = await api('brsr.get', { year: f.year, plantId: f.plantId, demo: state.demo });
  const section = r.sections.find((s) => s.key === f.section) || r.sections[0];
  const short = (s) => (s.key.length === 1 ? `Section ${s.key}` : `Principle ${s.key.slice(1)}`);
  el.innerHTML = String(html`<form class="filters">${select('year', 'Reporting year', yearOptions(), f.year)}
      ${select('plantId', 'Plant', liveOrDemo(state.plants).map((p) => [p.id, p.name]), f.plantId, 'All plants')}</form>
    <div class="actions" style="margin:0 0 12px"><button class="btn" data-format="pdf">Download PDF</button><button class="btn alt" data-format="xlsx">Download Excel</button></div>
    <p class="note">${r.reported} of ${r.total} items have something reported for ${r.period} (${r.coverage}). Figures use finally approved data only. Check the layout against SEBI's current BRSR format before filing.</p>
    <nav class="submenu" aria-label="BRSR sections">${r.sections.map((s) => html`<button type="button" data-menu="${s.key}" class="${s.key === section.key ? 'on' : ''}" aria-pressed="${s.key === section.key}">${short(s)}</button>`)}</nav>
    <div class="card"><h2>${section.title}</h2>
      ${has('superadmin') ? html`<div class="actions" style="margin:0 0 6px"><button type="button" class="btn alt sm" id="edit">Enter responses for this section</button></div>` : ''}
      ${section.items.map((i) => html`<div class="brsr-item"><h3>${i.no}. ${i.title} ${i.reported ? '' : html`<span class="pill late">Not reported</span>`}</h3>
        ${i.response ? html`<p class="brsr-text">${i.response}</p>` : ''}
        ${i.lines.length ? table(['Disclosure', 'Unit', r.period, r.previousPeriod, ''], i.lines.map((l) => [l.label, l.unit, show(l.current), show(l.previous), l.note])) : ''}</div>`)}</div>`);
  $('form', el).onchange = (e) => { Object.assign(f, formData(e.currentTarget)); reload(); };
  el.querySelectorAll('[data-menu]').forEach((b) => { b.onclick = () => { f.section = b.dataset.menu; reload(); }; });
  el.querySelectorAll('[data-format]').forEach((b) => { b.onclick = () => run(b, async () => download(await api('brsr.export', { year: f.year, plantId: f.plantId, demo: state.demo, format: b.dataset.format })), 'Report ready.'); });
  const edit = $('#edit', el);
  if (edit) edit.onclick = () => {
    const panel = openDrawer(html`<h2>${section.title}</h2><form class="form">
      ${section.key === 'A' ? html`<label class="wide">Turnover for ${r.period}, INR crore (used for intensity figures)<input name="turnover" inputmode="decimal" value="${r.turnover ?? ''}"></label>` : ''}
      ${section.items.map((i) => html`<label class="wide">${i.no}. ${i.title}<textarea name="${i.id}" rows="3" maxlength="4000">${i.response}</textarea></label>`)}
      <div class="wide actions"><button class="btn">Save</button></div></form>`);
    $('form', panel).onsubmit = async (e) => {
      e.preventDefault();
      const { turnover, ...responses } = formData(e.target);
      if (await run(e.submitter, () => api('brsr.save', { year: f.year, demo: state.demo, responses, turnover }), 'Saved.')) { closeDrawer(); reload(); }
    };
  };
}
