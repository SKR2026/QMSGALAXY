'use strict';
// Email notifications. Every message has an event key; the log document id is derived from it,
// so the same event can never be mailed twice.
const crypto = require('crypto');
const { COL, STATUS_LABEL } = require('../core/constants');
const { companySettings } = require('./common');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render(company, m) {
  const color = /^#[0-9a-f]{6}$/i.test(company.primaryColor) ? company.primaryColor : '#0b2545';
  const font = 'font-family:Segoe UI,Helvetica,Arial,sans-serif';
  const details = (m.rows || []).filter(([, v]) => v);
  const rows = details.map(([k, v], i) => {
    const line = i ? 'border-top:1px solid #e5eaf1;' : '';
    return `<tr><td style="${line}padding:10px 16px;color:#5b6577;font-size:13px;width:38%;vertical-align:top">${esc(k)}</td><td style="${line}padding:10px 16px 10px 0;color:#111827;font-size:14px;font-weight:600;word-break:break-word">${esc(v)}</td></tr>`;
  }).join('');
  const box = rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8fb;border:1px solid #e5eaf1;border-radius:12px;border-collapse:separate;margin:0 0 20px">${rows}</table>` : '';
  const list = m.list?.length ? `<ul style="padding-left:20px;margin:0 0 20px">${m.list.map((i) => `<li style="margin:6px 0">${esc(i)}</li>`).join('')}</ul>` : '';
  const html = `<div style="background:#eef2f7;padding:28px 12px;${font}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;border-collapse:separate;overflow:hidden">
<tr><td style="background:${color};border-radius:15px 15px 0 0;padding:24px 28px;color:#ffffff">
<div style="font-size:20px;font-weight:700">${esc(company.name)}</div>
<div style="font-size:13px;opacity:.85;margin-top:4px">Environment, Social &amp; Governance</div></td></tr>
<tr><td style="padding:28px;font-size:14px;line-height:1.6;color:#1f2937">
<p style="margin:0 0 12px;font-size:16px">Dear ${esc(m.name)},</p><p style="margin:0 0 20px">${esc(m.intro)}</p>${box}${list}
<div style="background:#fff8e6;border:1px solid #f5dfa3;border-radius:10px;padding:12px 16px;margin:0 0 24px"><strong>Action required:</strong> ${esc(m.action)}</div>
<div style="text-align:center"><a href="${esc(m.link)}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 32px;border-radius:999px">${esc(m.button || 'Open application')}</a></div>
</td></tr>
<tr><td style="border-top:1px solid #e5eaf1;padding:16px 28px;text-align:center;font-size:12px;color:#7b8494">This is an automatic message from the ESG Management System. Please do not reply.</td></tr>
</table></div>`;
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
  return status;
}

// msg: { eventKey, user, subject, intro, rows, list, action, link?, button?, demo?, secret?, recordId?, view? }
async function notify(ctx, msg) {
  if (!msg.user) return;
  const company = await companySettings(ctx);
  const id = crypto.createHash('sha256').update(`${msg.eventKey}|${msg.user.id}`).digest('hex').slice(0, 32);
  const content = { name: msg.user.name, intro: msg.intro, rows: msg.rows, list: msg.list, action: msg.action, link: msg.link || ctx.config.appUrl, button: msg.button };
  const log = {
    id, eventKey: msg.eventKey, recordId: msg.recordId || null, view: msg.view || null, userId: msg.user.id, to: msg.user.email, subject: `[ESG] ${msg.subject}`, fromName: company.name,
    demo: !!(msg.demo || msg.user.isDemo), status: 'queued', createdAt: ctx.now().toISOString(), attempts: 0,
    // Password links are credentials: never stored in the log, so those mails are not retried.
    content: msg.secret ? null : content,
  };
  try { await ctx.store.create(COL.notifications, id, log); }
  catch (e) { if (e.code === 'already-exists' || e.code === 6) return (await ctx.store.get(COL.notifications, id))?.status; throw e; }
  return deliver(ctx, log, render(company, content));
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
