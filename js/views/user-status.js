// "Submission status" dashboard tab: who has submitted, who is pending, who is overdue.
import { html, show, table, statusPill } from '../ui.js';

const TO_SUBMIT = ['NOT_STARTED', 'DRAFT', 'RETURNED_BY_CHECKER', 'RETURNED_BY_ADMIN'];

export function userStatus(rows) {
  const makers = new Map(), checkers = new Map();
  const add = (map, id, name, r) => {
    if (!id) return; // past data uploads have no Maker or Checker
    const x = map.get(id) || { id, name: name || 'Deleted user', plants: new Set(), rows: [] };
    x.plants.add(r.plantName); x.rows.push(r); map.set(id, x);
  };
  rows.forEach((r) => { add(makers, r.makerId, r.makerName, r); add(checkers, r.checkerId, r.checkerName, r); });
  const count = (list, ...statuses) => list.filter((r) => statuses.includes(r.status)).length;
  const maker = [...makers.values()].map((x) => {
    const sent = x.rows.filter((r) => r.submittedAt && !r.historical);
    const onTime = sent.filter((r) => new Date(r.submittedAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) <= r.dueDate).length;
    const open = x.rows.filter((r) => TO_SUBMIT.includes(r.status));
    return { ...x, assigned: x.rows.length, open, pending: open.length, overdue: open.filter((r) => r.overdue).length,
      returned: count(x.rows, 'RETURNED_BY_CHECKER', 'RETURNED_BY_ADMIN'), inReview: count(x.rows, 'SUBMITTED', 'PENDING_ADMIN'),
      approved: count(x.rows, 'APPROVED'), submittedPct: Math.round(((x.rows.length - open.length) / x.rows.length) * 100),
      onTimePct: sent.length ? Math.round((onTime / sent.length) * 100) : null };
  }).sort((a, b) => b.overdue - a.overdue || b.pending - a.pending || a.name.localeCompare(b.name));
  const checker = [...checkers.values()].map((x) => ({ ...x, total: x.rows.length, waiting: count(x.rows, 'SUBMITTED'),
    checked: count(x.rows, 'PENDING_ADMIN', 'APPROVED') })).sort((a, b) => b.waiting - a.waiting || a.name.localeCompare(b.name));
  return { maker, checker };
}

const names = (set) => [...set].join(', ');
const bad = (n) => (n ? html`<b class="down">${n}</b>` : 0);

export function userStatusHtml(rows) {
  const { maker, checker } = userStatus(rows);
  const total = (k) => maker.reduce((a, x) => a + x[k], 0);
  return html`<div class="grid">
      ${[['Makers', maker.length], ['Entries assigned', total('assigned')], ['Yet to submit', total('pending')], ['Overdue', total('overdue')], ['Finally approved', total('approved')]]
    .map(([label, value]) => html`<div class="card stat"><span>${label}</span><b>${value}</b></div>`)}</div>
    <div class="card"><h2>Maker submission status</h2>${table(['Maker', 'Plant', 'Assigned', 'Yet to submit', 'Overdue', 'Returned', 'In review', 'Approved', 'Submitted', 'By due date', ''],
    maker.map((x) => [x.name, names(x.plants), x.assigned, x.pending, bad(x.overdue), x.returned, x.inReview, x.approved,
      html`<div class="bar"><i style="width:${x.submittedPct}%"></i></div>${x.submittedPct}%`, x.onTimePct === null ? '—' : `${x.onTimePct}%`,
      x.pending ? html`<button type="button" class="btn alt sm" data-user="${x.id}">Show pending</button>` : '']), 'No entries for this selection.')}</div>
    <div id="pendingList"></div>
    <div class="card"><h2>Checker status</h2>${table(['Checker', 'Plant', 'Assigned', 'Waiting for check', 'Checked'],
    checker.map((x) => [x.name, names(x.plants), x.total, bad(x.waiting), x.checked]), 'No entries for this selection.')}</div>`;
}

export function bindUserStatus(el, rows) {
  const { maker } = userStatus(rows);
  el.querySelectorAll('[data-user]').forEach((b) => {
    b.onclick = () => {
      const x = maker.find((m) => m.id === b.dataset.user);
      const box = el.querySelector('#pendingList');
      box.innerHTML = String(html`<div class="card"><h2>Pending with ${x.name}</h2>${table(['Plant', 'KPI', 'Period', 'Due', 'Target', 'Status'],
        x.open.map((r) => [r.plantName, html`<b>${r.kpiCode}</b> ${r.kpiName}`, r.periodLabel, r.overdue ? html`<b class="down">${r.dueDate}</b>` : r.dueDate, show(r.target), statusPill(r)]))}</div>`);
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
  });
}
