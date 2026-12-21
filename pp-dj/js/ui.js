// UI kit: toasts, modals, form builder, paginated table
import { uploadFile } from './data.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const fmtDate = s => { if (!s) return ''; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? esc(s) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
export const fmtTs = t => { const d = t?.toDate ? t.toDate() : null; return d ? d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
export const spinner = (msg = 'Loading…') => `<div class="text-center text-muted py-5"><div class="spinner-border spinner-border-sm me-2"></div>${esc(msg)}</div>`;

const BADGE = {
  Completed: 'success', Active: 'success', Pass: 'success', Issued: 'success', Effective: 'success', Approved: 'success', Verified: 'success', Sent: 'success',
  Pending: 'warning', Planned: 'secondary', Scheduled: 'info', 'In Progress': 'primary', 'Assessment Pending': 'warning', 'Reassessment Required': 'warning',
  Overdue: 'danger', Failed: 'danger', Fail: 'danger', Cancelled: 'dark', Postponed: 'secondary', Inactive: 'secondary', Separated: 'dark', Transferred: 'info',
  Obsolete: 'secondary', Skipped: 'secondary', 'Pending Approval': 'warning', Proposed: 'info', 'Partially Effective': 'warning', 'Not Effective': 'danger', Queued: 'warning', Rejected: 'danger',
  Identified: 'info', 'Trainee Submitted': 'info', 'HOD Rated': 'primary', Closed: 'success', Late: 'danger', 'On time': 'success', Due: 'warning', Submitted: 'success', 'Submitted late': 'danger', Inadequate: 'danger', Adequate: 'success'
};
export const badge = s => s ? `<span class="badge text-bg-${BADGE[s] || 'secondary'}">${esc(s)}</span>` : '';

export function toast(msg, type = 'success') {
  let c = $('#toasts');
  if (!c) { c = document.createElement('div'); c.id = 'toasts'; c.className = 'toast-container position-fixed top-0 end-0 p-3'; c.style.zIndex = 2000; document.body.append(c); }
  const el = document.createElement('div');
  el.className = `toast align-items-center text-bg-${type === 'error' ? 'danger' : type} border-0`;
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${esc(msg)}</div><button class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>`;
  c.append(el); const t = new bootstrap.Toast(el, { delay: type === 'error' ? 7000 : 3500 }); t.show(); el.addEventListener('hidden.bs.toast', () => el.remove());
}

export function openModal(title, bodyHtml, { size = 'lg', footer = '' } = {}) {
  const el = document.createElement('div'); el.className = 'modal fade'; el.tabIndex = -1;
  el.innerHTML = `<div class="modal-dialog modal-${size === 'xxl' ? 'xl modal-xxl' : size} modal-dialog-scrollable"><div class="modal-content">
    <div class="modal-header"><h5 class="modal-title">${esc(title)}</h5><button class="btn-close" data-bs-dismiss="modal"></button></div>
    <div class="modal-body">${bodyHtml}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ''}</div></div>`;
  document.body.append(el); const m = new bootstrap.Modal(el); m.show();
  el.addEventListener('hidden.bs.modal', () => { m.dispose(); el.remove(); });
  return { el, close: () => m.hide() };
}

export function confirmBox(msg, { okLabel = 'Delete', cls = 'danger' } = {}) {
  return new Promise(res => {
    const { el, close } = openModal('Please confirm', `<p class="mb-0">${esc(msg)}</p>`, { size: 'sm', footer: `<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-${cls}" data-ok>${esc(okLabel)}</button>` });
    let ok = false; $('[data-ok]', el).onclick = () => { ok = true; close(); };
    el.addEventListener('hidden.bs.modal', () => res(ok));
  });
}

// ---------- form builder ----------
const optList = (o, vals) => (typeof o === 'function' ? o(vals) : o || []).map(x => (typeof x === 'object' ? x : { v: x, l: x }));
function fieldHtml(f, vals) {
  const v = vals[f.key] ?? f.default ?? '', col = f.col || 6, req = f.required ? 'required' : '';
  const lab = `<label class="form-label small fw-semibold">${esc(f.label)}${f.required ? ' <span class="text-danger">*</span>' : ''}</label>`;
  const nameA = `name="${f.key}" ${req} ${f.readonly ? 'readonly' : ''} ${f.disabled ? 'disabled' : ''}`;
  let inp;
  switch (f.type) {
    case 'textarea': inp = `<textarea class="form-control" rows="${f.rows || 3}" ${nameA}>${esc(v)}</textarea>`; break;
    case 'select': inp = `<select class="form-select" ${nameA}><option value="">${f.required ? '— select —' : '— none —'}</option>${optList(f.options, vals).map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(v) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`; break;
    case 'multiselect': inp = `<select multiple class="form-select" size="5" ${nameA}>${optList(f.options, vals).map(o => `<option value="${esc(o.v)}" ${(v || []).includes(o.v) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`; break;
    case 'checkbox': return `<div class="col-md-${col}"><div class="form-check ${f.inline ? 'mt-2 pt-1' : 'mt-4'}"><input class="form-check-input" type="checkbox" ${nameA.replace(req, '')} ${v === true || v === 'true' ? 'checked' : ''}><label class="form-check-label">${esc(f.label)}</label></div></div>`;
    case 'file': inp = `<input type="file" class="form-control" ${f.accept ? `accept="${f.accept}"` : ''} name="${f.key}">${v?.url ? `<div class="small mt-1"><a href="${esc(v.url)}" target="_blank">Current: ${esc(v.name || 'file')}</a></div>` : ''}`; break;
    default: inp = `<input class="form-control" type="${f.type || 'text'}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step ? `step="${f.step}"` : ''} value="${esc(v)}" ${nameA}>`;
  }
  return `<div class="col-md-${col}">${lab}${inp}${f.help ? `<div class="form-text">${esc(f.help)}</div>` : ''}</div>`;
}

/** Modal form. onSubmit(values) may throw to show an inline error; modal closes on success. */
export function openForm({ title, fields, values = {}, size = 'lg', submitLabel = 'Save', onSubmit, uploadPlant, compact = false }) {
  return new Promise(resolve => {
    fields = fields.filter(Boolean);
    const m = openModal(title, `<form novalidate><div class="alert alert-danger d-none" data-err></div><div class="row ${compact ? 'g-2 form-compact' : 'g-3'}">${fields.map(f => fieldHtml(f, values)).join('')}</div></form>`,
      { size, footer: `<button class="btn btn-light" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" data-save>${esc(submitLabel)}</button>` });
    const form = $('form', m.el), errBox = $('[data-err]', m.el), saveBtn = $('[data-save]', m.el);
    const read = () => {
      const out = {};
      for (const f of fields) {
        const el = form.elements[f.key]; if (!el) continue;
        if (f.type === 'checkbox') out[f.key] = el.checked;
        else if (f.type === 'multiselect') out[f.key] = [...el.selectedOptions].map(o => o.value);
        else if (f.type === 'number') out[f.key] = el.value === '' ? null : Number(el.value);
        else if (f.type === 'file') out[f.key] = el.files[0] || values[f.key] || null;
        else out[f.key] = typeof el.value === 'string' ? el.value.trim() : el.value;
      }
      return out;
    };
    for (const f of fields.filter(x => x.dependsOn)) {          // dependent dropdowns (dependsOn may be one key or a list)
      for (const dk of [].concat(f.dependsOn)) {
        const dep = form.elements[dk]; if (!dep) continue;
        dep.addEventListener('change', () => {
          const sel = form.elements[f.key], cur = read();
          sel.innerHTML = `<option value="">— select —</option>` + optList(f.options, cur).map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('');
        });
      }
    }
    form.onsubmit = e => { e.preventDefault(); saveBtn.click(); };
    saveBtn.onclick = async () => {
      errBox.classList.add('d-none');
      const vals = read();
      for (const f of fields) {
        if (f.required && f.type !== 'checkbox' && (vals[f.key] === '' || vals[f.key] == null || (Array.isArray(vals[f.key]) && !vals[f.key].length))) {
          errBox.textContent = `${f.label} is required.`; errBox.classList.remove('d-none'); return;
        }
      }
      saveBtn.disabled = true; saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Saving…';
      try {
        for (const f of fields.filter(x => x.type === 'file')) {
          if (vals[f.key] instanceof File) vals[f.key] = await uploadFile(vals[f.key], f.folder || 'misc', vals.plantId || uploadPlant);
        }
        await onSubmit(vals); m.close(); resolve(vals);
      } catch (e) { errBox.textContent = e.message || String(e); errBox.classList.remove('d-none'); saveBtn.disabled = false; saveBtn.textContent = submitLabel; }
    };
    m.el.addEventListener('hidden.bs.modal', () => resolve(null));
  });
}

// ---------- paginated table ----------
/** cols: [{label, render(row)|key, cls}] ; actions(row) → html of buttons carrying data-act */
export function tableView(el, { cols, rows, pageSize = 25, actions, onAction, empty = 'No records found.', onRowClick }) {
  let page = 1; const pages = () => Math.max(1, Math.ceil(rows.length / pageSize));
  const draw = () => {
    if (page > pages()) page = pages();
    const slice = rows.slice((page - 1) * pageSize, page * pageSize);
    el.innerHTML = `<div class="table-responsive"><table class="table table-sm table-hover align-middle dojo-table"><thead><tr>${cols.map(c => `<th class="${c.cls || ''}">${esc(c.label)}</th>`).join('')}${actions ? '<th></th>' : ''}</tr></thead>
      <tbody>${slice.length ? slice.map((r, i) => `<tr data-i="${(page - 1) * pageSize + i}" ${onRowClick ? 'class="clickable"' : ''}>${cols.map(c => `<td class="${c.cls || ''}">${c.render ? c.render(r) : esc(r[c.key])}</td>`).join('')}${actions ? `<td class="text-nowrap text-end">${actions(r)}</td>` : ''}</tr>`).join('') : `<tr><td colspan="${cols.length + 1}" class="text-center text-muted py-4">${esc(empty)}</td></tr>`}</tbody></table></div>
      <div class="d-flex justify-content-between align-items-center small text-muted"><span>${rows.length} record(s)</span>
      <div class="btn-group btn-group-sm"><button class="btn btn-outline-secondary" data-pg="-1" ${page <= 1 ? 'disabled' : ''}>‹</button><button class="btn btn-outline-secondary disabled">${page} / ${pages()}</button><button class="btn btn-outline-secondary" data-pg="1" ${page >= pages() ? 'disabled' : ''}>›</button></div></div>`;
  };
  el.onclick = e => {
    const pg = e.target.closest('[data-pg]'); if (pg) { page += Number(pg.dataset.pg); draw(); return; }
    const a = e.target.closest('[data-act]'), tr = e.target.closest('tr[data-i]');
    if (a && tr && onAction) { e.stopPropagation(); onAction(a.dataset.act, rows[Number(tr.dataset.i)], a); }
    else if (tr && onRowClick) onRowClick(rows[Number(tr.dataset.i)]);
  };
  draw(); return { redraw: draw };
}
export const btn = (act, icon, title, cls = 'outline-secondary') => `<button class="btn btn-sm btn-${cls} py-0 px-1" data-act="${act}" title="${esc(title)}"><i class="bi bi-${icon}"></i></button>`;

export function drill(title, cols, rows) {
  const m = openModal(title, '<div data-t></div>', { size: 'xl' });
  tableView($('[data-t]', m.el), { cols, rows, pageSize: 15 });
}
