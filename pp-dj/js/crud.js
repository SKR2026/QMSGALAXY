// Generic, config-driven list + add/edit/delete page used by most modules
import { list, save, remove } from './data.js';
import { state, isSuper, plantOpts, nm, plantName, inSelPeriod } from './state.js';
import { $, esc, openForm, tableView, toast, confirmBox, btn } from './ui.js';
import { toExcel, toPDF } from './exporter.js';
import { bulkUpload, downloadTemplate } from './bulk.js';
import { multiDelete } from './lib/multidel.js';

export const plantField = (withAll = false) => isSuper() ? { key: 'plantId', label: 'Plant', type: 'select', required: true, options: () => plantOpts(withAll) } : null;
export const plantCol = () => isSuper() ? { label: 'Plant', render: r => esc(plantName(r.plantId)), exp: r => plantName(r.plantId) } : null;

/**
 * cfg: {collection,title,fields,columns,filters,write,canDelete,defaults,rowActions,onAction,toolbar,onToolbar,
 *       load(),beforeSave(data,existing),afterSave(),idFn(data),shared,cons,pageSize,exportName,label(row),
 *       bulkDelete,delOne(row),delShow(row),delWarning}
 * Super Admin gets tick boxes + "Delete selected" wherever single delete is allowed. delOne/delShow: for lists with their own delete; bulkDelete:false switches it off.
 */
export function crudPage(root, cfg) {
  const S = { rows: [], q: '', f: {} };
  const cols = cfg.columns.filter(Boolean);
  root.innerHTML = `<div class="d-flex flex-wrap gap-2 align-items-center mb-3">
    ${cfg.title ? `<h5 class="mb-0 me-auto">${esc(cfg.title)}</h5>` : '<span class="me-auto"></span>'}
    <input class="form-control form-control-sm w-auto" data-q placeholder="Search…">
    ${(cfg.filters || []).map((f, i) => `<select class="form-select form-select-sm w-auto" data-f="${i}"><option value="">${esc(f.label)}: All</option>${(typeof f.options === 'function' ? f.options() : f.options).map(o => { o = typeof o === 'object' ? o : { v: o, l: o }; return `<option value="${esc(o.v)}">${esc(o.l)}</option>`; }).join('')}</select>`).join('')}
    ${(cfg.toolbar || []).map(t => `<button class="btn btn-sm btn-outline-primary" data-tb="${t.id}"><i class="bi bi-${t.icon || 'lightning'}"></i> ${esc(t.label)}</button>`).join('')}
    ${cfg.bulk && cfg.write ? `<button class="btn btn-sm btn-outline-secondary" data-btpl title="Download Excel template"><i class="bi bi-download"></i> Template</button><button class="btn btn-sm btn-outline-primary" data-bulk><i class="bi bi-upload"></i> Bulk upload</button>` : ''}
    <button class="btn btn-sm btn-outline-success" data-xl><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="btn btn-sm btn-outline-danger" data-pf><i class="bi bi-file-earmark-pdf"></i> PDF</button>
    ${cfg.write ? `<button class="btn btn-sm btn-primary" data-add><i class="bi bi-plus-lg"></i> Add</button>` : ''}</div>
    <div data-bd></div><div data-tbl></div>`;
  const tbl = $('[data-tbl]', root); let view;
  const fieldsFor = existing => (typeof cfg.fields === 'function' ? cfg.fields(existing) : cfg.fields);
  const filtered = () => S.rows.filter(r =>
    (!cfg.dateKey || inSelPeriod(r[cfg.dateKey])) &&
    (cfg.filters || []).every((f, i) => !S.f[i] || String(f.get ? f.get(r) : r[f.key]) === S.f[i]) &&
    (!S.q || cols.some(c => String(c.exp ? c.exp(r) : c.render ? c.render(r) : r[c.key]).replace(/<[^>]+>/g, '').toLowerCase().includes(S.q))));
  const draw = () => {
    const rows = filtered();
    const tcols = cols.map(c => ({ ...c, render: c.render || (c.lookup ? r => esc(nm(c.lookup, r[c.key])) : undefined) }));
    if (multi) tcols.unshift(multi.column);
    view = tableView(tbl, {
      cols: tcols, rows, pageSize: cfg.pageSize || 25,
      actions: r => `${(cfg.rowActions || []).filter(a => !a.show || a.show(r)).map(a => btn(a.act, a.icon, a.title, a.cls)).join(' ')}${cfg.write && cfg.canEdit !== false ? ' ' + btn('edit', 'pencil', 'Edit') : ''}${cfg.write && cfg.canDelete !== false ? ' ' + btn('del', 'trash', 'Delete', 'outline-danger') : ''}`,
      onAction: (act, row) => act === 'edit' ? edit(row) : act === 'del' ? del(row) : cfg.onAction?.(act, row, reload)
    });
    multi?.sync();
  };
  async function reload() {
    tbl.innerHTML = '<div class="text-center text-muted py-5"><div class="spinner-border spinner-border-sm me-2"></div>Loading…</div>';
    try { S.rows = cfg.load ? await cfg.load() : await list(cfg.collection, cfg.cons || [], { shared: !!cfg.shared }); draw(); }
    catch (e) { tbl.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
  }
  async function edit(existing) {
    await openForm({
      title: (existing ? 'Edit ' : 'Add ') + (cfg.single || cfg.title || 'record'),
      fields: fieldsFor(existing), values: existing || (typeof cfg.defaults === 'function' ? cfg.defaults() : cfg.defaults) || {}, size: cfg.formSize || 'lg', compact: !!cfg.formCompact,
      onSubmit: async vals => {
        let data = { ...vals };
        if (cfg.beforeSave) data = (await cfg.beforeSave(data, existing)) || data;
        const savedId = await save(cfg.collection, existing?.id, data, { newId: !existing && cfg.idFn ? cfg.idFn(data) : null, label: cfg.label?.(data) });
        toast('Saved'); await cfg.afterSave?.(data, existing, savedId); reload();
      }
    });
  }
  async function del(row) {
    if (!(await confirmBox(`Delete "${cfg.label?.(row) || row.name || row.title || row.id}"? This cannot be undone.`))) return;
    try { await remove(cfg.collection, row.id, cfg.label?.(row) || row.name || row.title, row.plantId); toast('Deleted'); await (cfg.afterDelete || cfg.afterBulk)?.(); reload(); }
    catch (e) { toast(e.message, 'error'); }
  }
  const nameOf = r => cfg.label?.(r) || r.name || r.title || r.id;
  const multi = cfg.bulkDelete !== false && (cfg.delOne || (cfg.write && cfg.canDelete !== false)) ? multiDelete({
    bar: $('[data-bd]', root), table: tbl, visible: filtered, redraw: () => draw(), title: cfg.title || cfg.single || 'this list', nameOf, canPick: cfg.delShow,
    ...(cfg.delWarning ? { warning: cfg.delWarning } : {}), ...(cfg.delParallel ? { parallel: cfg.delParallel } : {}),
    delOne: cfg.delOne || (r => remove(cfg.collection, r.id, nameOf(r), r.plantId)),
    after: async () => { await (cfg.afterDelete || cfg.afterBulk)?.(); await reload(); }
  }) : null;
  root.onclick = e => {
    if (e.target.closest('[data-add]')) edit(null);
    else if (e.target.closest('[data-bulk]')) bulkUpload({ title: cfg.title || cfg.single, ...cfg.bulk, parse: rows => cfg.bulk.parse(rows, S.rows), onDone: async () => { await cfg.afterBulk?.(); reload(); } });
    else if (e.target.closest('[data-btpl]')) downloadTemplate(cfg.bulk.name || cfg.exportName || 'data', cfg.bulk.head, cfg.bulk.sample);
    else if (e.target.closest('[data-pf]')) toPDF(cfg.exportName || cfg.collection || 'export', cfg.title || cfg.single || 'Export', cols, filtered());
    else if (e.target.closest('[data-xl]')) toExcel(cfg.exportName || cfg.collection || 'export', cols, filtered());
    else { const t = e.target.closest('[data-tb]'); if (t) cfg.onToolbar?.(t.dataset.tb, reload, S.rows); }
  };
  $('[data-q]', root).oninput = e => { S.q = e.target.value.toLowerCase(); draw(); };
  root.querySelectorAll('[data-f]').forEach(s => s.onchange = () => { S.f[s.dataset.f] = s.value; draw(); });
  reload(); return { reload, rows: () => S.rows };
}
