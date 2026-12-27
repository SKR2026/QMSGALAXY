// Tick boxes + "Delete selected" for any list (Super Admin only). The caller draws the table and calls sync() after every draw.
import { isSuper } from '../state.js';
import { $, esc, toast, confirmBox } from '../ui.js';

/**
 * bar: element for "Select all" + the button · table: element holding the table · visible(): rows shown by search / filters (all pages)
 * delOne(row): removes one record · redraw(): draws the table again · after(): reload once the deleting is finished
 * Returns { column, sync }, or null for anyone who is not Super Admin.
 */
export function multiDelete({ bar, table, visible, delOne, redraw, after, canPick = () => true, nameOf = r => r.name || r.title || r.id, title = 'this list', verb = 'Delete', warning = 'Records that use them will lose that link.', parallel = 8 }) {
  if (!isSuper()) return null;
  const picked = new Set();
  let busy = false;
  bar.innerHTML = '<div class="d-flex flex-wrap gap-3 align-items-center mb-2"><label class="small"><input type="checkbox" class="form-check-input me-1" data-all> <span data-alltext>Select all</span></label><button type="button" class="btn btn-sm btn-danger" data-delsel disabled></button></div>';
  const all = $('[data-all]', bar), button = $('[data-delsel]', bar);
  const pickable = () => visible().filter(canPick);
  /** only rows that are ticked AND currently shown can be deleted */
  const selected = () => pickable().filter(r => picked.has(r.id));
  const sync = () => {
    if (busy) return;
    const total = pickable().length, n = selected().length;
    all.checked = !!total && n === total; all.indeterminate = n > 0 && n < total; all.disabled = !total;
    $('[data-alltext]', bar).textContent = `Select all (${total})`;
    button.disabled = !n; button.innerHTML = `<i class="bi bi-trash"></i> ${verb} selected${n ? ` (${n})` : ''}`;
  };
  table.onchange = e => { const id = e.target.dataset?.pick; if (id === undefined) return; if (e.target.checked) picked.add(id); else picked.delete(id); sync(); };
  all.onchange = () => { pickable().forEach(r => all.checked ? picked.add(r.id) : picked.delete(r.id)); redraw(); };
  button.onclick = async () => {
    const rows = selected(); if (!rows.length) return;
    const names = rows.slice(0, 8).map(nameOf).join(', ');
    if (!(await confirmBox(`${verb} ${rows.length} record(s) from ${title}: ${names}${rows.length > 8 ? ` and ${rows.length - 8} more` : ''}? ${warning} This cannot be undone.`, { okLabel: `${verb} ${rows.length}` }))) return;
    busy = true; button.disabled = true; all.disabled = true;
    let done = 0; const failed = [];
    for (let i = 0; i < rows.length; i += parallel) {
      button.textContent = `Working… ${i} of ${rows.length}`;
      await Promise.all(rows.slice(i, i + parallel).map(async r => {
        try { await delOne(r); picked.delete(r.id); done++; } catch (e) { failed.push(`${nameOf(r)}: ${e.message}`); }
      }));
    }
    busy = false;
    toast(failed.length ? `${done} done, ${failed.length} failed – ${failed.slice(0, 2).join('; ')}` : `${done} record(s): ${verb.toLowerCase()} done`, failed.length ? 'error' : undefined);
    await after();
  };
  const column = { label: '', render: r => canPick(r) ? `<input type="checkbox" class="form-check-input" data-pick="${esc(r.id)}" aria-label="Select ${esc(nameOf(r))}" ${picked.has(r.id) ? 'checked' : ''}>` : '' };
  return { column, sync };
}
