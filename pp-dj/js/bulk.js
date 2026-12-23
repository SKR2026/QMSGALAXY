// Generic Excel bulk-upload: template download → pick file → preview (valid / rejected rows with reasons) → commit valid rows
import { batchWrite } from './data.js';
import { state, isSuper, myPlant, ref } from './state.js';
import { $, esc, openModal, toast } from './ui.js';

export const ci = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
export const yn = (v, def = true) => { const s = String(v ?? '').trim().toLowerCase(); return s === '' ? def : ['y', 'yes', 'true', '1', 'active'].includes(s); };
export const numOr = (v, def) => { const s = String(v ?? '').trim(); if (s === '') return def; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
/** Plant column → plant id. Super Admin may name a plant (or leave blank / "ALL" for corporate-wide when allowAll); others always use their own plant. */
export function plantOf(row, { allowAll = false } = {}) {
  if (!isSuper()) return { id: myPlant() };
  const v = String(row.Plant ?? '').trim();
  if (!v || ci(v, 'ALL') || ci(v, 'Corporate')) return allowAll ? { id: 'ALL' } : { err: 'Plant is required' };
  const p = ref.plants.find(x => ci(x.name, v) || ci(x.code, v)); return p ? { id: p.id } : { err: `Plant "${v}" not found` };
}
export const byName = (collection, name, plantId) => ref[collection].find(x => x.active !== false && ci(x.name, name) && (!plantId || x.plantId === 'ALL' || x.plantId === plantId));

export function downloadTemplate(name, head, sample) {
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, ...(sample || [])]), 'Data');
  XLSX.writeFile(wb, `${name}_upload_template.xlsx`);
}
export async function readRows(file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  for (const [k, c] of Object.entries(sheet)) {        // real Excel date cells → yyyy-mm-dd, whatever format the cell shows
    if (k[0] === '!' || c.t !== 'd') continue;
    const d = new Date(new Date(c.v).getTime() + 12 * 3600e3); if (d.getFullYear() < 1901) continue;     // + 12 h: Excel midnights can read a few seconds early; times are left alone
    Object.assign(c, { t: 's', v: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }); delete c.w; delete c.z;
  }
  return XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false, dateNF: 'yyyy-mm-dd' });
}

/**
 * cfg: { title, name, head, sample, help, parse(rows) → [{label, errs:[], op:{col,id?,data}}], commit?(validOps, choice), choices?:[{v,l}], onDone() }
 * Default commit = batchWrite (adds createdAt/By, updatedAt/By). Rows with errors are never written.
 */
export function bulkUpload(cfg) {
  const m = openModal(`Bulk upload – ${cfg.title}`, `<p class="text-muted small">${cfg.help || 'Fill in the template (first row = column names) and upload it.'} Rows with errors are rejected and listed below; valid rows are still uploaded.</p>
    <div class="d-flex flex-wrap gap-2 align-items-center mb-3">${cfg.select ? `<label class="small fw-semibold mb-0">${esc(cfg.select.label)}</label><select id="bsel" class="form-select form-select-sm w-auto">${cfg.select.options.map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('')}</select>` : ''}<button class="btn btn-sm btn-outline-secondary" id="btpl"><i class="bi bi-download"></i> Download template</button><input type="file" id="bf" accept=".xlsx,.xls,.csv" class="form-control form-control-sm w-auto">
    ${(cfg.choices || []).map((c, i) => `<div class="form-check form-check-inline mb-0"><input class="form-check-input" type="radio" name="bch" id="bch${i}" value="${esc(c.v)}" ${i ? '' : 'checked'}><label class="form-check-label small" for="bch${i}">${esc(c.l)}</label></div>`).join('')}</div><div id="bprev"></div>`,
    { size: 'xl', footer: '<button class="btn btn-light" data-bs-dismiss="modal">Close</button><button class="btn btn-primary" id="bgo" disabled>Upload valid rows</button>' });
  let valid = [];
  $('#btpl', m.el).onclick = () => downloadTemplate(cfg.name || 'data', cfg.head, cfg.sample);
  $('#bf', m.el).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const rows = await readRows(f); if (!rows.length) throw new Error('The file has no data rows.');
      const missing = cfg.head.filter(h => !(cfg.optionalCols || []).includes(h) && !(h in rows[0]));
      if (missing.length) throw new Error(`Missing column(s): ${missing.join(', ')}. Use the template.`);
      const res = await cfg.parse(rows); valid = res.filter(r => !r.errs.length && r.op);
      $('#bprev', m.el).innerHTML = `<div class="alert alert-${res.length - valid.length ? 'warning' : 'success'}">${valid.length} valid / ${res.length - valid.length} rejected of ${res.length} rows</div>
        <div class="table-responsive" style="max-height:320px"><table class="table table-sm"><thead><tr><th>Row</th><th>Record</th><th>Result</th></tr></thead><tbody>${res.map((r, i) => `<tr><td>${i + 2}</td><td>${esc(r.label)}</td><td>${r.errs.length ? `<span class="text-danger">${esc(r.errs.join('; '))}</span>` : '<span class="text-success">OK</span>'}</td></tr>`).join('')}</tbody></table></div>`;
      $('#bgo', m.el).disabled = !valid.length;
    } catch (ex) { valid = []; $('#bprev', m.el).innerHTML = `<div class="alert alert-danger">${esc(ex.message)}</div>`; $('#bgo', m.el).disabled = true; }
  };
  $('#bgo', m.el).onclick = async () => {
    const b = $('#bgo', m.el); b.disabled = true; const choice = m.el.querySelector('[name=bch]:checked')?.value, sel = $('#bsel', m.el)?.value;
    try {
      const out = cfg.commit ? await cfg.commit(valid.map(v => v.op), choice, m, sel) : (await batchWrite(valid.map(v => v.op)), null);
      toast(cfg.doneMsg ? cfg.doneMsg(valid.length) : `${valid.length} record(s) uploaded`); if (out !== 'keep-open') m.close(); cfg.onDone?.();
    } catch (ex) { toast(ex.message, 'error'); b.disabled = false; }
  };
  return m;
}
