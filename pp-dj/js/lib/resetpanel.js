// Master Settings → Start afresh (Super Admin): delete the data entered while testing. The deleting is done on the server (functions/reset.js).
import { callFn, list, loadRef } from '../data.js';
import { state, isSuper } from '../state.js';
import { renderFilterBar } from '../filterbar.js';
import { LABELS } from './demopanel.js';
import { $, esc, toast, confirmBox } from '../ui.js';

const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
const chips = o => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span class="badge text-bg-light border me-1 mb-1">${esc(LABELS[k] || k)}: ${n}</span>`).join('') || '<span class="text-muted small">nothing</span>';

/** one Excel sheet per list, so that nothing is lost if something real was typed in by mistake */
async function backup(names) {
  const wb = window.XLSX.utils.book_new();
  const cell = v => { if (v?.toDate) return v.toDate().toISOString(); const s = v && typeof v === 'object' ? JSON.stringify(v) : v; return typeof s === 'string' && s.length > 32000 ? `${s.slice(0, 32000)}…` : s; };
  for (const name of names) {
    const rows = await list(name, [], { scoped: false }).catch(() => null);
    if (rows?.length) window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cell(v)])))), name.slice(0, 31));
    else if (!rows) window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet([{ note: 'This list could not be read and is NOT in the backup' }]), name.slice(0, 31));
  }
  window.XLSX.writeFile(wb, `DOJO_backup_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function resetPanel(pane) {
  if (!isSuper()) { pane.innerHTML = '<div class="alert alert-warning">Only the Super Admin can do this.</div>'; return; }
  pane.innerHTML = `<div class="panel"><h6><i class="bi bi-eraser me-1"></i>Start afresh – delete data entered for testing</h6>
    <div class="alert alert-danger py-2 small">This deletes records permanently, in <b>all plants</b>. It cannot be undone. Download the backup first; it is an Excel copy for reference and cannot be loaded back automatically. Attached files are not in it.</div>
    <div class="form-check mb-1"><input class="form-check-input" type="radio" name="rm" id="rm1" value="records" checked><label class="form-check-label" for="rm1"><b>Records only</b> – plans, assignments, results, certificates, defects, requests, manpower figures, logs. Plants, departments, employees, training modules, question papers, library and skill set-up are kept.</label></div>
    <div class="form-check mb-2"><input class="form-check-input" type="radio" name="rm" id="rm2" value="all"><label class="form-check-label" for="rm2"><b>Everything</b> – records and also plants, departments, employees, modules, question papers, library and skill set-up.</label></div>
    <div class="form-check mb-3"><input class="form-check-input" type="checkbox" id="rl"><label class="form-check-label" for="rl">Also delete all logins except Super Admin (<span id="rn">…</span>)</label></div>
    <div class="small text-muted mb-3">Always kept: Super Admin logins, branding and signatories, system rules, e-mail set-up, attendance API key.</div>
    <div id="rc" class="mb-3 small text-muted">Counting…</div>
    <div class="d-flex flex-wrap gap-2 align-items-center"><button class="btn btn-outline-secondary" id="rb"><i class="bi bi-download me-1"></i>Download backup</button>
      <input class="form-control" id="rt" style="max-width:220px" placeholder="Type DELETE to enable" autocomplete="off"><button class="btn btn-danger" id="rgo" disabled><i class="bi bi-trash me-1"></i>Delete now</button></div>
    <div id="ro" class="mt-3"></div></div>`;
  let info = null, working = false;
  const mode = () => pane.querySelector('[name=rm]:checked').value;
  const lists = () => [...Object.keys(info?.records || {}), ...(mode() === 'all' ? Object.keys(info?.setup || {}) : [])];
  const draw = () => {
    $('#rc', pane).innerHTML = info ? `<div class="mb-1">Will be deleted (<b>${sum(info.records) + (mode() === 'all' ? sum(info.setup) : 0)}</b> records):</div>${chips({ ...info.records, ...(mode() === 'all' ? info.setup : {}) })}` : 'Counting…';
    $('#rn', pane).textContent = info ? info.logins : '…';
    $('#rgo', pane).disabled = working || !info || $('#rt', pane).value.trim() !== 'DELETE';
    $('#rb', pane).disabled = working || !info;
  };
  const count = async () => { try { info = await callFn('resetAppStatus'); draw(); } catch (e) { $('#rc', pane).innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; } };
  pane.querySelectorAll('[name=rm]').forEach(r => r.onchange = draw); $('#rt', pane).oninput = draw;
  $('#rb', pane).onclick = async () => { working = true; draw(); try { await backup([...lists(), ...($('#rl', pane).checked ? ['users'] : [])]); toast('Backup downloaded'); } catch (e) { toast(e.message, 'error'); } working = false; draw(); };
  $('#rgo', pane).onclick = async () => {
    const m = mode(), logins = $('#rl', pane).checked;
    if (!(await confirmBox(`Permanently delete ${m === 'all' ? 'ALL data, including employees and set-up' : 'all training records'}${logins ? ' and all logins except Super Admin' : ''}? This cannot be undone.`, { okLabel: 'Delete permanently' }))) return;
    working = true; draw(); $('#ro', pane).innerHTML = '<div class="text-muted"><span class="spinner-border spinner-border-sm me-2"></span>Deleting – please wait…</div>';
    try {
      const r = await callFn('resetAppData', { mode: m, logins, confirm: 'DELETE' });
      $('#ro', pane).innerHTML = `<div class="alert alert-success py-2 mb-0">Deleted <b>${r.deleted}</b> records${r.logins ? `, ${r.logins} logins` : ''}${r.files ? `, ${r.files} attached files` : ''}.${m === 'all' ? ' Next: add your plants, then press <b>Load defaults</b> in the Defaults tab.' : ''}</div>${r.loginsNotDeleted?.length ? `<div class="alert alert-warning py-2 mt-2 mb-0">Logins not deleted: ${esc(r.loginsNotDeleted.join(', '))}</div>` : ''}`;
      $('#rt', pane).value = ''; info = null; await loadRef(); state.plantFilter = 'ALL';
      const bar = document.getElementById('filter-bar'); if (bar) renderFilterBar(bar, 'master', () => dispatchEvent(new CustomEvent('dojo:plant', { detail: state.plantFilter })));
      await count();
    } catch (e) { $('#ro', pane).innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
    working = false; draw();
  };
  count();
}
