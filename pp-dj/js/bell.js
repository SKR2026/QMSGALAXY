// Bell icon in the top bar: the signed-in user's own alerts, updated live
import { db, collection, doc, query, where, orderBy, limit, onSnapshot, setDoc } from './fb.js';
import { state, canView } from './state.js';
import { $, esc, fmtTs } from './ui.js';

let stop = null;

export function initBell(go) {
  const box = $('#bell-box'); if (!box) return;
  stop?.();
  let rows = [];
  const btn = $('#bell', box), count = $('#bell-count', box), listEl = $('#bell-list', box), all = $('#bell-all', box);
  const markRead = r => setDoc(doc(db, 'userAlerts', r.id), { read: true }, { merge: true }).catch(e => console.warn('mark read failed', e));
  const draw = () => {
    const n = rows.filter(r => !r.read).length;
    count.textContent = n > 9 ? '9+' : String(n); count.classList.toggle('d-none', !n); all.classList.toggle('d-none', !n);
    btn.setAttribute('aria-label', n ? `Notifications, ${n} unread` : 'Notifications');
    listEl.innerHTML = rows.map(r => `<button type="button" class="bell-item${r.read ? '' : ' unread'}" data-id="${esc(r.id)}"><span class="t">${esc(r.title)}</span><span class="x">${esc(r.text)}</span><span class="d">${esc(fmtTs(r.createdAt))}</span></button>`).join('')
      || '<div class="text-muted small text-center py-4">No notifications yet.</div>';
  };
  draw();
  const mine = where('uid', '==', state.user.uid), ms = r => r.createdAt?.toMillis?.() ?? Date.now();
  let unsub;
  const listen = indexed => onSnapshot(query(collection(db, 'userAlerts'), mine, ...(indexed ? [orderBy('createdAt', 'desc'), limit(30)] : [])),
    s => { rows = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b) - ms(a)).slice(0, 30); draw(); },
    e => {
      if (indexed && e.code === 'failed-precondition') { unsub = listen(false); return; }        // index not deployed (yet): sort in the browser instead
      console.warn('notifications', e); listEl.innerHTML = '<div class="text-muted small text-center py-4">Notifications are not available right now.</div>';
    });
  const first = listen(true); unsub ||= first; stop = () => unsub();
  all.onclick = () => rows.filter(r => !r.read).forEach(markRead);
  listEl.onclick = e => {
    const r = rows.find(x => x.id === e.target.closest('[data-id]')?.dataset.id); if (!r) return;
    if (!r.read) markRead(r);
    if (r.page && canView(r.page)) { window.bootstrap?.Dropdown.getOrCreateInstance(btn).hide(); go(r.page); }
  };
}
