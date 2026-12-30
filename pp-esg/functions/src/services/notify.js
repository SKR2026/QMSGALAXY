'use strict';
// Email notifications. Every message has an event key; the log document id is derived from it,
// so the same event can never be mailed twice.
const crypto = require('crypto');
const { COL, STATUS_LABEL } = require('../core/constants');
const { companySettings } = require('./common');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render(company, m) {
  const rows = (m.rows || []).filter(([, v]) => v).map(([k, v]) =>
    `<tr><td style="padding:6px 16px 6px 0;color:#5b6577">${esc(k)}</td><td style="padding:6px 0;color:#111827">${esc(v)}</td></tr>`).join('');
  const list = m.list?.length ? `<ul style="padding-left:18px">${m.list.map((i) => `<li style="margin:4px 0">${esc(i)}</li>`).join('')}</ul>` : '';
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb">
<div style="background:${/^#[0-9a-f]{6}$/i.test(company.primaryColor) ? company.primaryColor : '#0b2545'};color:#fff;padding:18px 24px;font-size:18px">${esc(company.name)} — ESG Management</div>
<div style="padding:24px;font-size:14px;line-height:1.5">
<p>Dear ${esc(m.name)},</p><p>${esc(m.intro)}</p><table style="font-size:14px">${rows}</table>${list}
<p><strong>Action required:</strong> ${esc(m.action)}</p>
<p><a href="${esc(m.link)}" style="background:#0b2545;color:#fff;padding:10px 18px;text-decoration:none;display:inline-block">${esc(m.button || 'Open application')}</a></p>
</div></div>`;
  const text = [`Dear ${m.name},`, m.intro, ...(m.rows || []).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), ...(m.list || []), `Action required: ${m.action}`, m.link].join('\n');
  return { html, text };
}

async function deliver(ctx, log, message) {
  let status = 'sent', error = '';
  try {
    if (log.demo || ctx.config.emailMode === 'off') status = 'suppressed';
    else {
      const to = ctx.config.emailMode === 'redirect' ? ctx.config.redirectTo : log.to;
      await ctx.mailer.send({ to, subject: log.subject, ...message, fromName: log.fromName });
    }
  } catch (e) { status = 'failed'; error = String(e.message).slice(0, 300); }
  await ctx.store.set(COL.notifications, log.id, { ...log, status, error, attempts: (log.attempts || 0) + 1, updatedAt: ctx.now().toISOString() });
}

// msg: { eventKey, user, subject, intro, rows, list, action, link?, button?, demo?, secret? }
async function notify(ctx, msg) {
  if (!msg.user) return;
  const company = await companySettings(ctx);
  const id = crypto.createHash('sha256').update(`${msg.eventKey}|${msg.user.id}`).digest('hex').slice(0, 32);
  const content = { name: msg.user.name, intro: msg.intro, rows: msg.rows, list: msg.list, action: msg.action, link: msg.link || ctx.config.appUrl, button: msg.button };
  const log = {
    id, eventKey: msg.eventKey, userId: msg.user.id, to: msg.user.email, subject: `[ESG] ${msg.subject}`, fromName: company.name,
    demo: !!(msg.demo || msg.user.isDemo), status: 'queued', createdAt: ctx.now().toISOString(), attempts: 0,
    // Password links are credentials: never stored in the log, so those mails are not retried.
    content: msg.secret ? null : content,
  };
  try { await ctx.store.create(COL.notifications, id, log); }
  catch (e) { if (e.code === 'already-exists' || e.code === 6) return; throw e; }
  await deliver(ctx, log, render(company, content));
}

async function retryFailed(ctx) {
  const company = await companySettings(ctx);
  for (const log of await ctx.store.query(COL.notifications, { status: 'failed' })) {
    if (log.content && log.attempts < 3) await deliver(ctx, log, render(company, log.content));
  }
}

const submissionRows = (s, plant, kpi) => [
  ['Plant', plant?.name], ['KPI', `${kpi?.code} — ${kpi?.name}`], ['Reporting period', s.periodLabel],
  ['Current status', STATUS_LABEL[s.status]], ['Due date', s.dueDate],
];

module.exports = { notify, retryFailed, submissionRows, render };
