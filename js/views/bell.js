// Notification bell in the top bar.
import { api } from '../backend.js';
import { html, state, $, run } from '../ui.js';
import { openRecord } from './records.js';
import { clearCache } from '../cache.js';

let box = { unread: 0, items: [] };
let loadedAt = 0;

function paint() {
  const badge = $('#bellCount');
  if (!badge) return;
  badge.textContent = box.unread > 99 ? '99+' : String(box.unread);
  badge.hidden = !box.unread;
  $('#bell').setAttribute('aria-label', `Notifications, ${box.unread} unread`);
}

export async function refreshBell(force) {
  if (!state.user) return;
  if (!force && Date.now() - loadedAt < 60e3) return paint();
  loadedAt = Date.now();
  // A failed refresh stays quiet: the screen the user is on matters more.
  const before = box.unread;
  try { box = await api('inbox.list'); } catch { return; }
  // Something new has happened, so saved figures may be out of date.
  if (box.unread > before) clearCache();
  paint();
}
export const resetBell = () => { box = { unread: 0, items: [] }; loadedAt = 0; };

export function bindBell(go, reload) {
  const panel = $('#bellPanel'), button = $('#bell');
  const close = () => { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); };
  const draw = () => {
    panel.innerHTML = String(html`<div class="bell-head"><b>Notifications</b>${box.unread ? html`<button type="button" class="link" id="readAll">Mark all read</button>` : ''}</div>
      ${box.items.length ? box.items.map((n) => html`<button type="button" class="bell-item ${n.read ? '' : 'unread'}" data-note="${n.id}">
        <b>${n.title}</b><span>${n.text}</span><small>${new Date(n.createdAt).toLocaleString('en-IN')}</small></button>`) : html`<div class="empty">No notifications yet.</div>`}`);
    const all = $('#readAll', panel);
    if (all) all.onclick = () => run(all, async () => { await api('inbox.read', { all: true }); await refreshBell(true); draw(); });
    panel.querySelectorAll('[data-note]').forEach((b) => { b.onclick = async () => {
      const note = box.items.find((n) => n.id === b.dataset.note);
      close();
      await run(null, async () => { if (!note.read) await api('inbox.read', { id: note.id }); });
      refreshBell(true);
      if (note.recordId) openRecord(note.recordId, reload);
      else if (note.view) go(note.view);
    }; });
  };
  button.onclick = async (e) => {
    e.stopPropagation();
    if (!panel.hidden) return close();
    await refreshBell(true);
    draw();
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
  };
  panel.onclick = (e) => e.stopPropagation();
  document.onclick = close;
  document.onkeydown = (e) => { if (e.key === 'Escape') close(); };
}

// Look for new ones while the page is visible.
setInterval(() => { if (document.visibilityState === 'visible') refreshBell(true); }, 3 * 60e3);
