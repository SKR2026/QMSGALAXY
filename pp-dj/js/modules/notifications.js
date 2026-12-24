// Notification settings (Super Admin) + delivery log
import { crudPage, plantCol } from '../crud.js';
import { state, isSuper, ROLES, canWrite } from '../state.js';
import { list, callFn, latest } from '../data.js';
import { db, doc, setDoc, serverTimestamp } from '../fb.js';
import { $, esc, toast, badge, fmtTs } from '../ui.js';

export const TYPES = {
  newEmployee: ['New employee added', ['plantAdmin'], 'immediate'], trainingAssigned: ['New training assigned', ['employee'], 'immediate'], upcomingTraining: ['Upcoming training schedule', ['employee', 'trainer'], 'daily'],
  trainingPending: ['Training pending', ['employee', 'deptHead'], 'weekly'], trainingOverdue: ['Training overdue', ['employee', 'deptHead', 'plantAdmin'], 'daily'], assessmentPending: ['Assessment pending', ['trainer'], 'weekly'],
  assessmentFailed: ['Failed assessment', ['employee', 'trainer', 'plantAdmin'], 'immediate'], certificationCompleted: ['Certification completed', ['employee', 'plantAdmin'], 'immediate'], refresherDue: ['Refresher training due', ['employee', 'deptHead'], 'daily'],
  effectivenessDue: ['Training effectiveness review due', ['trainer', 'deptHead'], 'weekly'], monthlyReportPending: ['Monthly training report pending', ['plantAdmin'], 'monthly'],
  extFeedbackDue: ['External training feedback – 24 h', ['employee', 'deptHead'], 'daily'], effSheetDue: ['Effectiveness sheet – 90 days', ['employee', 'deptHead', 'plantAdmin'], 'daily'],
  trainingRequestRaised: ['Training request raised', ['superAdmin'], 'immediate'], trainingRequestDecided: ['Training request approved / rejected', ['deptHead', 'plantAdmin'], 'immediate']
};
const FREQ = ['immediate', 'daily', 'weekly', 'monthly', 'off'];

export async function render(root) {
  root.innerHTML = `<ul class="nav nav-tabs mb-3" id="nt"><li class="nav-item"><a class="nav-link active" data-t="s" href="#">Notification Settings</a></li>${isSuper() ? '<li class="nav-item"><a class="nav-link" data-t="g" href="#"><i class="bi bi-envelope-at-fill text-danger me-1"></i>E-mail (Gmail) setup</a></li>' : ''}<li class="nav-item"><a class="nav-link" data-t="l" href="#">Delivery Log</a></li></ul><div id="np"></div>`;
  const show = t => { root.querySelectorAll('#nt .nav-link').forEach(a => a.classList.toggle('active', a.dataset.t === t)); t === 's' ? settings($('#np', root)) : t === 'g' ? gmail($('#np', root)) : log($('#np', root)); };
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
    <div class="form-text mt-2">"Immediate" events are sent as they happen; daily / weekly / monthly events are produced by the scheduled job (07:30 IST). Mail is sent through Gmail by Cloud Functions – configure the sender under <b>E-mail (Gmail) setup</b>.</div></div>`;
  if (!w) return;
  $('#sv', pane).onclick = async () => {
    const types = {}; pane.querySelectorAll('tr[data-k]').forEach(tr => { types[tr.dataset.k] = { enabled: $('[data-en]', tr).checked, frequency: $('[data-fr]', tr).value, roles: [...tr.querySelectorAll('[data-r]:checked')].map(c => c.dataset.r) }; });
    await setDoc(doc(db, 'systemSettings', 'notifications'), { types, ccEmails: $('#cc', pane).value.trim(), updatedAt: serverTimestamp(), updatedBy: state.user.uid }, { merge: true });
    state.settings.notifications = { ...cfg, types, ccEmails: $('#cc', pane).value.trim() }; toast('Notification settings saved');
  };
  $('#test', pane).onclick = async () => { try { const r = await callFn('sendTestNotification'); toast(`Test e-mail sent to ${r.to} – check your inbox`); } catch (e) { toast(e.message, 'error'); } };
}

async function gmail(pane) {
  pane.innerHTML = '<div class="panel text-muted">Loading…</div>';
  let c; try { c = await callFn('getGmailConfig'); } catch (e) {
    const hint = /^(internal|not-found|unavailable)$/i.test(e.message) ? '<div class="small mt-2">The Gmail functions could not be reached. They are probably not deployed yet – run <code>firebase deploy --only functions,firestore:rules</code> (region asia-south1), then reload this page. Check <code>firebase functions:log</code> if it persists.</div>' : '';
    pane.innerHTML = `<div class="alert alert-danger"><b>${esc(e.message)}</b>${hint}</div>`; return;
  }
  pane.innerHTML = `<div class="panel"><h6>Gmail sender configuration</h6>
    <p class="text-muted small">All notification e-mails are sent from this Gmail / Google Workspace account. Turn on <b>2-Step Verification</b> for the account, then create an
      <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">App password</a> – Google shows it as 16 letters (e.g. <code>abcd efgh ijkl mnop</code>). Your normal Gmail password will not work.</p>
    <div id="gm" class="alert d-none py-2"></div>
    <form id="gf" class="row g-3" autocomplete="off">
      <div class="col-md-6"><label class="form-label small fw-semibold">Gmail address <span class="text-danger">*</span></label><input id="gu" type="email" class="form-control" required value="${esc(c.user)}" placeholder="dojo.notifications@yourcompany.com"></div>
      <div class="col-md-6"><label class="form-label small fw-semibold">Sender name</label><input id="gn" class="form-control" maxlength="60" value="${esc(c.fromName)}"></div>
      <div class="col-md-6"><label class="form-label small fw-semibold">App password (16 characters) ${c.hasPassword ? '' : '<span class="text-danger">*</span>'}</label>
        <div class="input-group"><input id="gp" type="password" class="form-control font-monospace" maxlength="19" autocomplete="new-password" spellcheck="false" placeholder="${c.hasPassword ? '•••• •••• •••• ••••  (saved – leave blank to keep)' : 'xxxx xxxx xxxx xxxx'}"><button type="button" class="btn btn-outline-secondary" id="gs" title="Show / hide"><i class="bi bi-eye"></i></button></div>
        <div class="form-text"><span id="gc">0</span>/16 characters · spaces are ignored · stored on the server only and never shown again.</div></div>
      <div class="col-12"><button class="btn btn-primary btn-sm" id="gsv"><i class="bi bi-save me-1"></i>Save</button>
        <button type="button" class="btn btn-outline-secondary btn-sm ms-1" id="gt" ${c.hasPassword ? '' : 'disabled'}><i class="bi bi-send me-1"></i>Send test e-mail to me</button>
        ${c.hasPassword ? '<span class="badge text-bg-success ms-2">Password saved</span>' : '<span class="badge text-bg-warning ms-2">Not configured</span>'}</div>
    </form></div>`;
  const msg = (t, k = 'danger') => { const m = $('#gm', pane); m.className = `alert alert-${k} py-2`; m.textContent = t; };
  const len = () => $('#gp', pane).value.replace(/\s+/g, '').length;
  $('#gp', pane).oninput = () => { $('#gc', pane).textContent = len(); $('#gc', pane).className = len() === 16 ? 'text-success fw-bold' : ''; };
  $('#gs', pane).onclick = () => { const i = $('#gp', pane); i.type = i.type === 'password' ? 'text' : 'password'; };
  $('#gf', pane).onsubmit = async e => {
    e.preventDefault(); const pw = $('#gp', pane).value;
    if (pw && len() !== 16) return msg('The app password must be exactly 16 characters (spaces are ignored).');
    const b = $('#gsv', pane); b.disabled = true;
    try { await callFn('saveGmailConfig', { user: $('#gu', pane).value.trim(), fromName: $('#gn', pane).value.trim(), appPassword: pw }); toast('Gmail configuration saved'); gmail(pane); }
    catch (ex) { msg(ex.message); b.disabled = false; }
  };
  $('#gt', pane).onclick = async () => { const b = $('#gt', pane); b.disabled = true; try { const r = await callFn('sendTestNotification'); msg(`Test e-mail sent to ${r.to}.`, 'success'); } catch (ex) { msg(ex.message); } b.disabled = false; };
}

function log(pane) {
  crudPage(pane, {
    collection: 'notifications', title: 'Notification delivery log (latest 300)', write: false, exportName: 'notifications', pageSize: 25,
    load: () => latest('notifications', 300),
    columns: [plantCol(), { label: 'Queued', render: r => fmtTs(r.createdAt), exp: r => fmtTs(r.createdAt) }, { label: 'Event', render: r => esc(TYPES[r.type]?.[0] || r.type), exp: r => TYPES[r.type]?.[0] || r.type }, { label: 'To', render: r => esc((r.to || []).join(', ')), exp: r => (r.to || []).join(', ') }, { key: 'subject', label: 'Subject' }, { label: 'Status', render: r => badge(r.status), exp: r => r.status }, { key: 'error', label: 'Error' }],
    filters: [{ key: 'status', label: 'Status', options: ['Queued', 'Sent', 'Failed', 'Skipped'] }]
  });
}
