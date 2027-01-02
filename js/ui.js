// Small UI helpers. html`` escapes every interpolated value unless it is itself html``.
import * as backend from './backend.js';

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = (v) => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === null || v === undefined || v === false ? '' : escape(v);
export const html = (strings, ...vals) => new Safe(strings.reduce((out, s, i) => out + s + (i < vals.length ? part(vals[i]) : ''), ''));

export const state = { user: null, company: {}, plants: [], kpis: [], periods: [], demo: false, filters: {} };
export const $ = (sel, root = document) => root.querySelector(sel);
export const has = (...roles) => roles.some((r) => state.user.roles.includes(r));
export const show = (v) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : v);

export function toast(message, isError) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' err' : ''}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), isError ? 9000 : 4000);
}

// A blocking progress bar for deleting and uploading. With a total it shows how far the work has got;
// without one (a single step on the server) it moves and counts the seconds.
export function progress(title) {
  const el = document.createElement('div');
  el.className = 'progress';
  el.innerHTML = String(html`<div role="dialog" aria-modal="true" aria-label="${title}" tabindex="-1"><b>${title}</b>
    <div class="bar" role="progressbar" aria-label="${title}" aria-valuemin="0" aria-valuemax="100"><i></i></div>
    <p><span></span><span></span></p><p class="note">Please keep this page open.</p></div>`);
  document.body.append(el);
  const bar = el.querySelector('.bar'), [left, right] = el.querySelectorAll('p span');
  const stay = (e) => { e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', stay);
  const started = Date.now();
  let known = false;
  const seconds = () => { if (!known) right.textContent = `${Math.round((Date.now() - started) / 1000)} s`; };
  const timer = setInterval(seconds, 1000);
  const focused = document.activeElement;
  el.firstElementChild.focus();
  const set = (done, total, note) => {
    known = total > 0;
    const percent = known ? Math.min(100, Math.round((done / total) * 100)) : 0;
    bar.classList.toggle('moving', !known);
    bar.firstElementChild.style.width = known ? `${percent}%` : '';
    if (known) bar.setAttribute('aria-valuenow', percent); else bar.removeAttribute('aria-valuenow');
    left.textContent = note || (known ? `${done} of ${total}` : 'Working…');
    if (known) right.textContent = `${percent}%`; else seconds();
  };
  set(0, 0);
  return { set, close() { clearInterval(timer); window.removeEventListener('beforeunload', stay); el.remove(); focused?.focus?.(); } };
}
export async function withProgress(title, fn) {
  const bar = progress(title);
  try { return await fn(bar); } finally { bar.close(); }
}

// Runs an action with a busy button and consistent success / error messages.
export async function run(button, fn, success) {
  if (button) button.disabled = true;
  try {
    const out = await fn();
    if (success) toast(success);
    return out ?? true;
  } catch (e) {
    const rows = Array.isArray(e.details) ? ` ${e.details.slice(0, 5).map((d) => `Row ${d.row}: ${d.message}`).join(' ')}` : '';
    toast(backend.errorText(e) + rows, true);
    return false;
  } finally { if (button) button.disabled = false; }
}

export const options = (list, selected, blank) => html`${blank !== undefined ? html`<option value="">${blank}</option>` : ''}${list.map(([v, l]) => html`<option value="${v}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${l}</option>`)}`;
export const select = (name, label, list, selected, blank) => html`<label>${label}<select name="${name}">${options(list, selected, blank)}</select></label>`;
export const input = (name, label, value = '', attrs = '') => html`<label>${label}<input name="${name}" value="${value ?? ''}" ${new Safe(attrs)}></label>`;
export const checks = (name, label, list, selected = []) => html`<div class="wide"><div class="note">${label}</div><div class="checks">${list.map(([v, l]) => html`<label><input type="checkbox" name="${name}" value="${v}" ${selected.includes(v) ? 'checked' : ''}>${l}</label>`)}</div></div>`;

export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.type === 'file') continue;
    if (el.type === 'checkbox') {
      if (el.dataset.bool !== undefined) out[el.name] = el.checked;
      else { out[el.name] ||= []; if (el.checked) out[el.name].push(el.value); }
    } else out[el.name] = el.value;
  }
  return out;
}

export const table = (head, rows, empty = 'Nothing to show yet.') => rows.length
  ? html`<div class="scroll"><table><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>`
  : html`<div class="empty">${empty}</div>`;

const LOCK = html`<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
// Finally approved entries carry a lock: they change only after the Super Admin unlocks them.
export const statusPill = (r) => html`<span class="pill ${r.status}" title="${r.status === 'APPROVED' ? 'Locked' : ''}">${r.status === 'APPROVED' ? LOCK : ''}${r.statusLabel}</span>${r.unlockPending ? html` <span class="pill DRAFT">Unlock requested</span>` : ''}${r.overdue ? html` <span class="pill late">Overdue</span>` : ''}`;

export function openDrawer(content) {
  const d = $('#drawer');
  d.innerHTML = String(html`<div class="panel" role="dialog" aria-modal="true"><button class="btn alt sm" data-close style="float:right">Close</button>${content}</div>`);
  d.hidden = false;
  d.querySelector('[data-close]').onclick = closeDrawer;
  return d.querySelector('.panel');
}
export const closeDrawer = () => { $('#drawer').hidden = true; $('#drawer').innerHTML = ''; };

export function download({ name, base64 }) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const readBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = reject;
  r.readAsDataURL(file);
});

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fiscalYear() {
  const now = new Date();
  return now.getMonth() + 1 >= state.company.fiscalYearStart ? now.getFullYear() : now.getFullYear() - 1;
}
export const yearOptions = () => Array.from({ length: 6 }, (_, i) => { const y = fiscalYear() + 1 - i; return [y, state.company.fiscalYearStart === 1 ? `${y}` : `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`]; });
export const monthOptions = () => Array.from({ length: 12 }, (_, i) => { const m = ((state.company.fiscalYearStart - 1 + i) % 12) + 1; return [m, MONTHS[m - 1]]; });
export const liveOrDemo = (list) => list.filter((x) => !!x.isDemo === state.demo);

// Checkboxes [data-pick] + #pickAll + #deleteSelected, plus optional single [data-delete] buttons.
export function bindBulkDelete(el, action, what, reload) {
  const picks = () => [...el.querySelectorAll('[data-pick]')];
  const chosen = () => picks().filter((x) => x.checked).map((x) => x.dataset.pick);
  const button = el.querySelector('#deleteSelected');
  const update = () => { const n = chosen().length; button.disabled = !n; button.textContent = n ? `Delete selected (${n})` : 'Delete selected'; };
  const all = el.querySelector('#pickAll');
  if (all) all.onchange = () => { picks().forEach((x) => { x.checked = all.checked; }); update(); };
  picks().forEach((x) => { x.onchange = update; });
  const remove = async (from, ids) => {
    const typed = window.prompt(`Permanently delete ${ids.length} ${what}?\nThis cannot be undone. Type DELETE to confirm.`);
    if (typed === null) return;
    let deleted = 0;
    const failures = [];
    // Small batches, so the bar moves as records go.
    const size = Math.min(50, Math.max(1, Math.ceil(ids.length / 20)));
    const ok = await run(from, () => withProgress('Deleting', async (bar) => {
      bar.set(0, ids.length);
      for (let i = 0; i < ids.length; i += size) {
        const out = await backend.api(action, { ids: ids.slice(i, i + size), confirm: typed });
        deleted += out.deleted; failures.push(...(out.failures || []));
        bar.set(Math.min(i + size, ids.length), ids.length);
      }
    }));
    if (ok) toast(`${deleted} deleted.${failures.length ? ` Not deleted: ${failures.slice(0, 3).map((f) => `${f.name}: ${f.message}`).join(' ')}${failures.length > 3 ? ` And ${failures.length - 3} more.` : ''}` : ''}`, !!failures.length);
    if (!ok && deleted) toast(`Stopped after deleting ${deleted} of ${ids.length}.`, true);
    if (deleted) reload(true);
  };
  button.onclick = () => remove(button, chosen());
  el.querySelectorAll('[data-delete]').forEach((b) => { b.onclick = () => remove(b, [b.dataset.delete]); });
}

// Filters as you type. The screen is drawn again, so the cursor is put back in the box.
let searchTimer;
export function bindSearch(el, f, reload) {
  const box = el.querySelector('[name=search]');
  if (!box) return;
  box.form.onsubmit = (e) => e.preventDefault();
  box.oninput = () => {
    Object.assign(f, { search: box.value, page: 1 });
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      if (!box.isConnected) return; // another screen is open
      await reload();
      const next = document.querySelector('#view [name=search]');
      if (next && (document.activeElement === document.body || !document.activeElement)) { next.focus(); next.value = ''; next.value = f.search; }
    }, 500);
  };
}

// Previous / Next under a long list.
export const pager = (out) => (out.pages > 1 ? html`<div class="pager"><button type="button" class="btn alt sm" data-page="${out.page - 1}" ${out.page <= 1 ? 'disabled' : ''}>Previous</button>
  <span>Page ${out.page} of ${out.pages} · ${out.total.toLocaleString('en-IN')} records</span>
  <button type="button" class="btn alt sm" data-page="${out.page + 1}" ${out.page >= out.pages ? 'disabled' : ''}>Next</button></div>` : '');
export const bindPager = (el, f, reload) => el.querySelectorAll('[data-page]').forEach((b) => { b.onclick = () => { f.page = Number(b.dataset.page); reload(); }; });
