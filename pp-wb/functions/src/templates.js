// E-mail templates: rounded cards, soft shadows, pill badges. Inline CSS + tables only (works in Gmail / Outlook / mobile).
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEV = { high: ['#b42318', '#fee4e2', 'High'], medium: ['#b54708', '#fef0c7', 'Medium'], low: ['#067647', '#d1fadf', 'Low'] };
const ST = { new: ['#175cd3', '#d1e9ff', 'New'], reviewing: ['#6941c6', '#ebe9fe', 'Reviewing'], resolved: ['#067647', '#d1fadf', 'Resolved'] };
const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
const pill = ([fg, bg, label]) => `<span style="${FONT}display:inline-block;padding:3px 11px;border-radius:999px;background:${bg};color:${fg};font-size:12px;font-weight:700;">${label}</span>`;
const sevPill = s => pill(SEV[s] || SEV.medium), stPill = s => pill(ST[s] || ST.new);

function tile(label, value, fg, bg) {
  return `<td width="25%" style="padding:6px;"><table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${bg};border-radius:16px;"><tr><td align="center" style="padding:16px 6px;${FONT}">
    <div style="font-size:28px;font-weight:800;color:${fg};line-height:1.1;">${value}</div><div style="font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#475467;margin-top:5px;">${esc(label)}</div></td></tr></table></td>`;
}
function bar(label, n, max, colour) {
  const w = max ? Math.max(4, Math.round(100 * n / max)) : 0;
  return `<tr><td style="padding:5px 0;${FONT}font-size:13px;color:#344054;width:34%;">${esc(label)}</td><td style="padding:5px 0;width:56%;"><div style="background:#eef2f7;border-radius:999px;height:12px;"><div style="background:${colour};border-radius:999px;height:12px;width:${w}%;"></div></div></td><td align="right" style="padding:5px 0 5px 8px;${FONT}font-size:13px;font-weight:700;color:#101828;width:10%;">${n}</td></tr>`;
}
const section = (title, inner) => `<tr><td style="padding:8px 24px 6px;"><div style="${FONT}font-size:13px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#667085;margin:14px 0 8px;">${esc(title)}</div>
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#ffffff;border:1px solid #e4e7ec;border-radius:16px;"><tr><td style="padding:12px 16px;">${inner}</td></tr></table></td></tr>`;

function caseTable(rows, { overdue }) {
  if (!rows.length) return `<div style="${FONT}font-size:14px;color:#067647;padding:8px 0;">✓ Nothing to show – all clear.</div>`;
  const head = ['Case', 'Category · Plant', 'Severity', overdue ? 'Overdue' : 'Age'].map((h, i) => `<th align="${i > 1 ? 'center' : 'left'}" style="${FONT}font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#667085;padding:6px 6px;border-bottom:1px solid #eaecf0;">${h}</th>`).join('');
  const body = rows.map(r => `<tr><td style="${FONT}padding:10px 6px;font-size:13px;font-weight:700;color:#101828;border-bottom:1px solid #f2f4f7;white-space:nowrap;">${esc(r.id)}</td>
    <td style="${FONT}padding:10px 6px;font-size:13px;color:#475467;border-bottom:1px solid #f2f4f7;">${esc(r.category)}<br><span style="color:#98a2b3;font-size:12px;">${esc(r.plant)}</span></td>
    <td align="center" style="padding:10px 6px;border-bottom:1px solid #f2f4f7;">${sevPill(r.severity)}</td>
    <td align="center" style="${FONT}padding:10px 6px;font-size:13px;border-bottom:1px solid #f2f4f7;white-space:nowrap;">${overdue ? `<span style="display:inline-block;padding:3px 11px;border-radius:999px;background:#fee4e2;color:#b42318;font-weight:800;font-size:12px;">+${r.over} d</span><div style="color:#98a2b3;font-size:11px;margin-top:3px;">${r.age} d old · SLA ${r.sla} d</div>` : `${r.age} d · ${stPill(r.status)}`}</td></tr>`).join('');
  return `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${head}</tr>${body}</table>`;
}

function shell({ accent, accent2, icon, title, subtitle, body, orgName, appUrl, cta, logoCid, footerNote }) {
  const logo = logoCid ? `<img src="cid:${logoCid}" alt="" height="40" style="display:block;border-radius:10px;background:#fff;padding:4px;height:40px;">` : `<div style="width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,.2);color:#fff;font-size:20px;line-height:40px;text-align:center;font-weight:800;">${esc((orgName || 'S').slice(0, 1))}</div>`;
  const btn = appUrl ? `<tr><td align="center" style="padding:18px 24px 6px;"><a href="${esc(appUrl)}" style="${FONT}display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 30px;border-radius:999px;box-shadow:0 6px 16px ${accent}55;">${esc(cta)}</a></td></tr>` : '';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:#eef2f9;">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#eef2f9;"><tr><td align="center" style="padding:32px 12px;">
 <table width="640" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:640px;background:#f9fafb;border-radius:26px;overflow:hidden;box-shadow:0 12px 40px rgba(16,24,40,.12);">
  <tr><td style="background:${accent};background-image:linear-gradient(135deg,${accent},${accent2});padding:26px 28px 30px;border-radius:26px 26px 0 0;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr><td width="52" valign="middle">${logo}</td>
    <td valign="middle" style="${FONT}color:#ffffffcc;font-size:13px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;">${esc(orgName)}</td></tr></table>
    <div style="${FONT}color:#ffffff;font-size:26px;font-weight:800;margin-top:18px;line-height:1.25;">${icon} ${esc(title)}</div>
    <div style="${FONT}color:#ffffffd9;font-size:14px;margin-top:6px;">${esc(subtitle)}</div></td></tr>
  ${body}${btn}
  <tr><td style="padding:22px 28px 26px;${FONT}font-size:12px;line-height:1.6;color:#98a2b3;text-align:center;">${footerNote}<br>Confidential – for Top Management only. Reporter identities and report contents are never included in these e-mails.</td></tr>
 </table></td></tr></table></body></html>`;
}

export function digestEmail(a, { orgName, appUrl, dateLabel, logoCid }) {
  const maxSev = Math.max(1, ...Object.values(a.openBySeverity)), maxPl = Math.max(1, ...a.byPlant.map(x => x[1]), 1), maxCat = Math.max(1, ...a.byCategory.map(x => x[1]), 1);
  const tiles = `<tr><td style="padding:16px 18px 0;"><table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${tile('Open cases', a.open, '#175cd3', '#eff8ff')}${tile('New · 24 h', a.last24h, '#6941c6', '#f4f3ff')}${tile('Overdue', a.overdue.length, a.overdue.length ? '#b42318' : '#067647', a.overdue.length ? '#fef3f2' : '#ecfdf3')}${tile('Resolved', a.resolved, '#067647', '#ecfdf3')}</tr></table></td></tr>`;
  const status = `<table width="100%" cellpadding="0" cellspacing="0" role="presentation">${bar('New (not yet opened)', a.newCount, Math.max(a.open, 1), '#2e90fa')}${bar('Under review', a.reviewing, Math.max(a.open, 1), '#7a5af8')}${bar('Resolved', a.resolved, Math.max(a.total, 1), '#12b76a')}</table>`;
  const sev = `<table width="100%" cellpadding="0" cellspacing="0" role="presentation">${bar('High', a.openBySeverity.high, maxSev, '#f04438')}${bar('Medium', a.openBySeverity.medium, maxSev, '#f79009')}${bar('Low', a.openBySeverity.low, maxSev, '#12b76a')}</table>`;
  const plants = a.byPlant.length ? `<table width="100%" cellpadding="0" cellspacing="0" role="presentation">${a.byPlant.map(([p, n]) => bar(p, n, maxPl, '#175cd3')).join('')}</table>` : `<div style="${FONT}font-size:14px;color:#667085;">No open cases.</div>`;
  const cats = a.byCategory.length ? `<table width="100%" cellpadding="0" cellspacing="0" role="presentation">${a.byCategory.map(([p, n]) => bar(p, n, maxCat, '#7a5af8')).join('')}</table>` : '';
  const alert = a.overdue.length ? `<tr><td style="padding:14px 24px 0;"><div style="${FONT}background:#fef3f2;border:1px solid #fecdca;border-radius:16px;padding:13px 16px;font-size:14px;color:#b42318;font-weight:600;">⚠ ${a.overdue.length} case${a.overdue.length > 1 ? 's are' : ' is'} past the response time (High ${a.overdueBySeverity.high} · Medium ${a.overdueBySeverity.medium} · Low ${a.overdueBySeverity.low}).</div></td></tr>` : '';
  const body = tiles + alert + section('Where the open cases stand', status) + section('Open cases by severity', sev) + section('Open cases by plant', plants) + (cats ? section('Top categories (open)', cats) : '')
    + section(a.overdue.length ? 'Most overdue cases' : 'Oldest open cases', caseTable(a.overdue.length ? a.overdue.slice(0, 8) : a.oldestOpen.map(r => ({ ...r })), { overdue: !!a.overdue.length }));
  return shell({ accent: '#1d4ed8', accent2: '#7c3aed', icon: '📊', title: 'Daily case digest', subtitle: `${dateLabel} · ${a.total} reports on record · ${a.last7d} in the last 7 days`, body, orgName, appUrl, cta: 'Open SecureReport', logoCid, footerNote: 'Sent automatically every day by SecureReport.' });
}

export function overdueEmail(a, { orgName, appUrl, dateLabel, logoCid, sla }) {
  const o = a.overdue, shown = o.slice(0, 25);
  const tiles = `<tr><td style="padding:16px 18px 0;"><table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>${tile('Overdue cases', o.length, '#b42318', '#fef3f2')}${tile('High', a.overdueBySeverity.high, '#b42318', '#fff1f3')}${tile('Medium', a.overdueBySeverity.medium, '#b54708', '#fffaeb')}${tile('Low', a.overdueBySeverity.low, '#067647', '#ecfdf3')}</tr></table></td></tr>`;
  const rule = `<tr><td style="padding:14px 24px 0;"><div style="${FONT}background:#fffaeb;border:1px solid #fedf89;border-radius:16px;padding:12px 16px;font-size:13px;color:#93370d;">Response time allowed: <b>High ${sla.high} days</b> · <b>Medium ${sla.medium} days</b> · <b>Low ${sla.low} days</b> from the day a report was received. Please make sure each case below is reviewed and moved forward.</div></td></tr>`;
  const body = tiles + rule + section(`Overdue cases${o.length > shown.length ? ` (top ${shown.length} of ${o.length})` : ''}`, caseTable(shown, { overdue: true }));
  return shell({ accent: '#d92d20', accent2: '#f79009', icon: '⏰', title: 'Overdue case reminder', subtitle: `${dateLabel} · ${o.length} case${o.length > 1 ? 's need' : ' needs'} attention`, body, orgName, appUrl, cta: 'Review overdue cases', logoCid, footerNote: 'Reminder sent automatically by SecureReport until the cases are resolved.' });
}

export function newCaseEmail(cases, { total, high, orgName, appUrl, dateLabel, logoCid, receivedLabel }) {
  const card = c => `<tr><td style="padding:8px 24px 0;"><table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#ffffff;border:1px solid #e4e7ec;border-left:6px solid ${(SEV[c.severity] || SEV.medium)[0]};border-radius:16px;"><tr><td style="padding:16px 18px;${FONT}">
    <div style="font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:#98a2b3;font-weight:700;">Case</div>
    <div style="font-size:20px;font-weight:800;color:#101828;margin:2px 0 10px;">${esc(c.id)}</div>
    <div style="font-size:14px;color:#475467;line-height:1.8;">${esc(c.category)} · ${esc(c.plant)}<br><span style="color:#98a2b3;font-size:12px;">Received ${esc(receivedLabel(c.t))}</span></div>
    <div style="margin-top:10px;">${sevPill(c.severity)} ${stPill(c.status)}</div></td></tr></table></td></tr>`;
  const intro = `<tr><td style="padding:20px 28px 6px;${FONT}font-size:15px;line-height:1.7;color:#344054;">${total > 1 ? `<b>${total} new reports</b> have been submitted` : 'A <b>new report</b> has been submitted'} through SecureReport. Please open the portal to review ${total > 1 ? 'them' : 'it'} and decide the next step. For confidentiality, the report text and the reporter's identity are never sent by e-mail.</td></tr>`;
  const more = total > cases.length ? `<tr><td style="padding:12px 28px 0;${FONT}font-size:13px;color:#667085;">…and ${total - cases.length} more. Open SecureReport to see all of them.</td></tr>` : '';
  return shell({ accent: high ? '#dc2626' : '#1d4ed8', accent2: high ? '#f97316' : '#7c3aed', icon: '🚨', title: total > 1 ? `${total} new incident reports` : 'New incident reported', subtitle: dateLabel, body: intro + cases.map(card).join('') + more, orgName, appUrl, cta: 'Open SecureReport', logoCid, footerNote: 'Sent automatically as soon as a new report arrives.' });
}

export function testEmail({ orgName, appUrl, logoCid, dateLabel }) {
  const body = `<tr><td style="padding:22px 28px 6px;${FONT}font-size:15px;line-height:1.7;color:#344054;">Gmail is connected. A <b>new-incident alert</b> (within a few minutes of each report), the <b>daily digest</b> and the <b>overdue reminders</b> will reach the Top Management recipients at the times you set in <i>Settings → Gmail &amp; Digest</i>.</td></tr>`;
  return shell({ accent: '#067647', accent2: '#12b76a', icon: '✅', title: 'Test e-mail', subtitle: dateLabel, body, orgName, appUrl, cta: 'Open SecureReport', logoCid, footerNote: 'This is a test message.' });
}

const strip = h => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<br\s*\/?>/g, '\n').replace(/<\/(tr|div|p)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
export const plainText = strip;
