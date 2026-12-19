// Notification settings (Super Admin) + delivery log
import { crudPage, plantCol } from '../crud.js';
import { state, isSuper, ROLES, canWrite } from '../state.js';
import { list, callFn } from '../data.js';
import { db, doc, setDoc, serverTimestamp, orderBy, limit } from '../fb.js';
import { $, esc, toast, badge, fmtTs } from '../ui.js';

export const TYPES = {
  newEmployee: ['New employee added', ['plantAdmin'], 'immediate'], trainingAssigned: ['New training assigned', ['employee'], 'immediate'], upcomingTraining: ['Upcoming training schedule', ['employee', 'trainer'], 'daily'],
  trainingPending: ['Training pending', ['employee', 'deptHead'], 'weekly'], trainingOverdue: ['Training overdue', ['employee', 'deptHead', 'plantAdmin'], 'daily'], assessmentPending: ['Assessment pending', ['trainer'], 'weekly'],
  assessmentFailed: ['Failed assessment', ['employee', 'trainer', 'plantAdmin'], 'immediate'], certificationCompleted: ['Certification completed', ['employee', 'plantAdmin'], 'immediate'], refresherDue: ['Refresher training due', ['employee', 'deptHead'], 'daily'],
  effectivenessDue: ['Training effectiveness review due', ['trainer', 'deptHead'], 'weekly'], monthlyReportPending: ['Monthly training report pending', ['plantAdmin'], 'monthly']
};
const FREQ = ['immediate', 'daily', 'weekly', 'monthly', 'off'];

export async function render(root) {
  root.innerHTML = `<ul class="nav nav-tabs mb-3" id="nt"><li class="nav-item"><a class="nav-link active" data-t="s" href="#">Notification Settings</a></li><li class="nav-item"><a class="nav-link" data-t="l" href="#">Delivery Log</a></li></ul><div id="np"></div>`;
  const show = t => { root.querySelectorAll('#nt .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === t)); t === 's' ? settings($('#np', root)) : log($('#np', root)); };
  $('#nt', root).onclick = e => { const a = e.target.closest('[data-t]'); if (a) { e.preventDefault(); show(a.dataset.t); } }; show('s');
}

function settings(pane) {
  const cfg = state.settings.notifications || {}, w = canWrite('notifications'), roles = ['employee', 'trainer', 'deptHead', 'plantAdmin', 'superAdmin'];
  const T = k => ({ enabled: true, roles: TYPES[k][1], frequency: TYPES[k][2], ...(cfg.types?.[k] || {}) });
  pane.innerHTML = `<div class="panel"><h6>Which events send e-mail, to whom, and how often</h6><div class="table-responsive"><table class="table table-sm align-middle"><thead><tr><th>Event</th><th>On</th><th>Frequency</th>${roles.map(r => `<th class="text-center">${ROLES[r]}</th>`).join('')}</tr></thead><tbody>
    ${Object.entries(TYPES).map(([k, [l]]) => { const t = T(k); return `<tr data-k="${k}"><td>${esc(l)}</td><td><input type="checkbox" class="form-check-input" data-en ${t.enabled ? 'checked' : ''} ${w ? '' : 'disabled'}></td>
      <td><select class="form-select form-select-sm" data-fr ${w ? '' : 'disabled'}>${FREQ.map(f => `<option ${f === t.frequency ? 'selected' : ''}>${f}</option>`).join('')}</select></td>${roles.map(r => `<td class="text-center"><input type="checkbox" class="form-check-input" data-r="${r}" ${t.roles.includes(r) ? 'checked' : ''} ${w ? '' : 'disabled'}></td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
    <div class="row g-2 mb-3"><div class="col-md-6"><label class="form-label small">Always CC (comma-separated e-mails)</label><input id="cc" class="form-control form-control-sm" value="${esc(cfg.ccEmails || '')}" ${w ? '' : 'disabled'}></div></div>
    ${w ? '<button class="btn btn-primary btn-sm" id="sv">Save settings</button> <button class="btn btn-outline-secondary btn-sm" id="test">Send test e-mail to me</button>' : '<div class="text-muted small">Only the Super Admin can change these settings.</div>'}
    <div class="form-text mt-2">"Immediate" events are sent as they happen; daily / weekly / monthly events are produced by the scheduled job (07:30 IST). Mail is sent through Gmail by Cloud Functions – see README for the one-time app-password setup.</div></div>`;
  if (!w) return;
  $('#sv', pane).onclick = async () => {
    const types = {}; pane.querySelectorAll('tr[data-k]').forEach(tr => { types[tr.dataset.k] = { enabled: $('[data-en]', tr).checked, frequency: $('[data-fr]', tr).value, roles: [...tr.querySelectorAll('[data-r]:checked')].map(c => c.dataset.r) }; });
    await setDoc(doc(db, 'systemSettings', 'notifications'), { types, ccEmails: $('#cc', pane).value.trim(), updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true });
    state.settings.notifications = { ...cfg, types, ccEmails: $('#cc', pane).value.trim() }; toast('Notification settings saved');
  };
  $('#test', pane).onclick = async () => { try { await callFn('sendTestNotification'); toast('Test e-mail queued – check your inbox'); } catch (e) { toast(e.message, 'error'); } };
}

function log(pane) {
  crudPage(pane, {
    collection: 'notifications', title: 'Notification delivery log (latest 300)', write: false, exportName: 'notifications', pageSize: 25,
    load: () => list('notifications', [orderBy('createdAt', 'desc'), limit(300)]),
    columns: [plantCol(), { label: 'Queued', render: r => fmtTs(r.createdAt), exp: r => fmtTs(r.createdAt) }, { label: 'Event', render: r => esc(TYPES[r.type]?.[0] || r.type), exp: r => TYPES[r.type]?.[0] || r.type }, { label: 'To', render: r => esc((r.to || []).join(', ')), exp: r => (r.to || []).join(', ') }, { key: 'subject', label: 'Subject' }, { label: 'Status', render: r => badge(r.status), exp: r => r.status }, { key: 'error', label: 'Error' }],
    filters: [{ key: 'status', label: 'Status', options: ['Queued', 'Sent', 'Failed'] }]
  });
}
