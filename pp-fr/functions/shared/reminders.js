// Decides WHICH e-mails are due today. Pure: no I/O. The Cloud Function loads data, calls
// planReminders(), then sends/deduplicates through the email_logs collection.
import { DEFAULT_SETTINGS, STAGE_BY_KEY } from './constants.js';
import { addDays, addMonths, diffDays, fmtDMY } from './dates.js';
import { overallRyg, stageStatus } from './ryg.js';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RYG_COL = { R: '#c62828', Y: '#f9a825', G: '#2e7d32', NA: '#757575' };
const RYG_TXT = { R: 'RED', Y: 'YELLOW', G: 'GREEN', NA: 'N/A' };
const uniq = (a) => [...new Set(a.filter(Boolean).map((x) => x.trim().toLowerCase()))];
const hashKey = (s) => { let h = 5381; for (const c of s) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h.toString(36); };
export const linkFor = (base, concernId) => `${(base || '').replace(/\/$/, '')}/#/concerns/${concernId}`;

function shell(title, intro, tableHtml, footer = '') {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;color:#1a2a44;max-width:900px">
<div style="background:#0b2447;color:#fff;padding:12px 16px;font-size:16px;font-weight:600">${esc(title)}</div>
<div style="padding:14px 16px;border:1px solid #d6e0f0;border-top:0"><p style="margin:0 0 12px">${intro}</p>${tableHtml}${footer}
<p style="color:#6b7a90;font-size:12px;margin-top:16px">Automatic message from the Polyplastics Fast Response Meeting system. Do not reply to this e-mail.</p></div></div>`;
}
function rowsTable(rows) {
  const th = 'style="text-align:left;background:#e8f0fb;padding:6px 8px;border:1px solid #d6e0f0;font-size:12px"';
  const td = 'style="padding:6px 8px;border:1px solid #d6e0f0;font-size:13px;vertical-align:top"';
  return `<table style="border-collapse:collapse;width:100%"><tr>${['Plant', 'FRM No.', 'Issue', 'Action pending', 'Responsible', 'Target date', 'RYG', 'Link'].map((h) => `<th ${th}>${h}</th>`).join('')}</tr>${rows.map((r) =>
    `<tr><td ${td}>${esc(r.plant)}</td><td ${td}><b>${esc(r.frmNo)}</b></td><td ${td}>${esc(r.issue)}</td><td ${td}>${esc(r.action)}${r.note ? `<br><i style="color:#6b7a90">${esc(r.note)}</i>` : ''}</td><td ${td}>${esc(r.responsible)}</td><td ${td}>${esc(fmtDMY(r.target))}</td><td ${td}><span style="background:${RYG_COL[r.ryg]};color:#fff;padding:2px 8px;border-radius:10px;font-size:11px">${RYG_TXT[r.ryg]}</span></td><td ${td}><a href="${esc(r.link)}">Open</a></td></tr>`).join('')}</table>`;
}
const rowsText = (rows) => rows.map((r) => `- [${r.plant}] ${r.frmNo} | ${r.issue} | ${r.action} | ${r.responsible} | target ${fmtDMY(r.target)} | ${RYG_TXT[r.ryg]} | ${r.link}`).join('\n');

export function planReminders(input) {
  const { today, plants = {}, settingsByPlant = {}, users = [], employees = [], concerns = [], actions = [], meetings = [], attendanceMeetingIds = [], effChecks = [], only } = input;
  const wants = (t) => !only || only.includes(t);
  const attSet = new Set(attendanceMeetingIds);
  const cById = Object.fromEntries(concerns.map((c) => [c.id, c]));
  const out = [];
  const cfgOf = (pid) => settingsByPlant[pid] || DEFAULT_SETTINGS;
  const activeUsers = users.filter((u) => u.active !== false && u.email);
  const inPlant = (u, pid) => u.role === 'corporateQms' || u.role === 'superAdmin' || (u.plantIds || []).includes(pid);
  const byRole = (pid, role) => activeUsers.filter((u) => u.role === role && inPlant(u, pid));
  const emailsOf = (list) => list.map((u) => u.email);
  const ccFor = (pid) => uniq(cfgOf(pid).email?.ccAlways || []);
  const baseOf = (pid) => cfgOf(pid).email?.appBaseUrl || '';
  const plantName = (pid) => plants[pid]?.name || pid;
  const emailForResponsible = (a, c) => a.responsibleEmail || (activeUsers.find((u) => u.uid === a.responsibleId) || {}).email || c.ownerEmail || (activeUsers.find((u) => u.uid === c.ownerUserId) || {}).email;
  const deptHeads = (c) => emailsOf(activeUsers.filter((u) => u.role === 'deptHead' && inPlant(u, c.plantId) && u.deptId && u.deptId === c.deptId));
  const fallback = (pid) => emailsOf(byRole(pid, 'plantQms'));

  const rowOf = (a, c, extra = {}) => ({
    plant: plantName(c.plantId), frmNo: c.frmNo, issue: c.issueDescription, action: STAGE_BY_KEY[a.stageKey]?.label || a.stageKey,
    responsible: a.responsibleName || c.ownerName || '—', target: a.targetDate, ryg: stageStatus(a, today, cfgOf(c.plantId)), link: linkFor(baseOf(c.plantId), c.id), ...extra,
  });

  const groups = new Map();
  const addGroup = (type, pid, to, cc, row, subjectFn, introFn) => {
    const toU = uniq(to); if (!toU.length) return;
    const k = `${type}|${pid}|${toU.slice().sort().join(',')}`;
    if (!groups.has(k)) groups.set(k, { type, pid, to: toU, cc: uniq(cc), rows: [], subjectFn, introFn });
    groups.get(k).rows.push(row);
  };

  // 2 + 3 + 4  : action due / overdue / escalation
  for (const a of actions) {
    const c = cById[a.concernId]; if (!c || c.status !== 'open' || c.deleted || a.done || a.na || !a.targetDate) continue;
    const cfg = cfgOf(c.plantId); const R = cfg.reminders || {}; if (R.enabled === false) continue;
    const d = diffDays(today, a.targetDate); const cc = ccFor(c.plantId);
    const owner = [emailForResponsible(a, c)]; const toOwner = owner[0] ? owner : fallback(c.plantId);
    if (d >= 0 && (R.dueDaysBefore || []).includes(d) && wants('due')) {
      addGroup('due', c.plantId, toOwner, cc, rowOf(a, c, { note: d === 0 ? 'Due TODAY' : `Due in ${d} day(s)` }),
        (n) => `[FRM] ${n} action(s) due soon`, () => 'The following Fast Response actions assigned to you are approaching their target date:');
    }
    if (d < 0) {
      const late = -d;
      if (R.overdueDaily !== false && wants('overdue')) {
        addGroup('overdue', c.plantId, [...toOwner, ...deptHeads(c)], cc, rowOf(a, c, { note: `Overdue by ${late} day(s)` }),
          (n) => `[FRM] OVERDUE: ${n} action(s) past target date`, () => 'The following Fast Response actions are overdue. Please complete them or update the target with justification:');
      }
      const esc1 = R.escalation || {};
      if (esc1.enabled !== false && c.priority === 'Critical' && late >= (esc1.plantHeadAfterOverdueDays ?? 1) && wants('escalation')) {
        const bucket = Math.floor((late - (esc1.plantHeadAfterOverdueDays ?? 1)) / Math.max(1, esc1.repeatEveryDays || 3));
        addGroup('esc-plant', c.plantId, emailsOf(byRole(c.plantId, 'plantHead')).concat(fallback(c.plantId)), cc, rowOf(a, c, { note: `CRITICAL – overdue by ${late} day(s)`, _b: bucket }),
          (n) => `[FRM][ESCALATION] ${n} critical action(s) overdue`, () => 'ESCALATION: critical Fast Response concerns have overdue actions:');
      }
    }
  }
  // prolonged-open concerns -> corporate QMS
  for (const c of concerns) {
    if (c.status !== 'open' || c.deleted || !wants('escalation')) continue;
    const cfg = cfgOf(c.plantId); const e = cfg.reminders?.escalation || {}; if (cfg.reminders?.enabled === false || e.enabled === false) continue;
    const age = diffDays(c.dateOpened, today);
    if (age > (cfg.prolongedDays ?? 60)) {
      const bucket = Math.floor((age - cfg.prolongedDays) / Math.max(1, e.repeatEveryDays || 3));
      const row = { plant: plantName(c.plantId), frmNo: c.frmNo, issue: c.issueDescription, action: 'Concern unresolved', note: `Open for ${age} days`, responsible: c.ownerName || '—', target: c.forecastCloseDate || '', ryg: overallRyg(c, [], today, cfg), link: linkFor(baseOf(c.plantId), c.id), _b: bucket };
      addGroup('esc-corp', c.plantId, emailsOf(activeUsers.filter((u) => u.role === 'corporateQms')).concat(emailsOf(byRole(c.plantId, 'plantHead'))), ccFor(c.plantId), row,
        (n) => `[FRM][ESCALATION] ${n} concern(s) unresolved beyond ${cfg.prolongedDays} days`, () => 'ESCALATION: the following concerns have been open for a prolonged period:');
    }
  }
  // 5: effectiveness
  for (const k of effChecks) {
    if (!wants('effectiveness')) break;
    const c = cById[k.concernId] || input.closedConcernsById?.[k.concernId]; if (!c || c.deleted || k.result) continue;
    const cfg = cfgOf(c.plantId); const E = cfg.reminders?.effectiveness || {}; if (cfg.reminders?.enabled === false || E.enabled === false) continue;
    const off = diffDays(k.dueDate, today); const lead = E.leadDays ?? 3; const every = Math.max(1, E.repeatEveryDays || 3);
    if (!(off === -lead || off === 0 || (off > 0 && off % every === 0))) continue;
    const to = [c.ownerEmail, ...fallback(c.plantId)];
    addGroup('effectiveness', c.plantId, to, ccFor(c.plantId), { plant: plantName(c.plantId), frmNo: c.frmNo, issue: c.issueDescription, action: `Month-${k.month} effectiveness check`, note: off > 0 ? `Overdue by ${off} day(s)` : off === 0 ? 'Due TODAY' : `Due in ${-off} day(s)`, responsible: c.ownerName || '—', target: k.dueDate, ryg: off > 0 ? 'R' : 'Y', link: linkFor(baseOf(c.plantId), c.id) },
      (n) => `[FRM] ${n} effectiveness check(s) pending`, () => 'The following post-closure effectiveness checks need to be recorded:');
  }
  for (const g of groups.values()) {
    const key = `${g.type}:${hashKey(`${g.pid}|${g.to.slice().sort().join(',')}`)}:${today}${g.type.startsWith('esc') ? `:b${g.rows[0]._b ?? 0}` : ''}`;
    out.push({ key, type: g.type, plantId: g.pid, to: g.to, cc: g.cc.filter((x) => !g.to.includes(x)), subject: g.subjectFn(g.rows.length),
      html: shell(g.subjectFn(g.rows.length).replace('[FRM]', 'FRM'), g.introFn(), rowsTable(g.rows)), text: `${g.introFn()}\n${rowsText(g.rows)}`, count: g.rows.length });
  }

  // 1: meeting reminders (day before + same day)
  for (const m of meetings) {
    if (!wants('meeting') || m.status === 'cancelled' || m.deleted) continue;
    const R = cfgOf(m.plantId).reminders || {}; if (R.enabled === false) continue;
    const d = diffDays(today, m.date); const kind = d === 1 && R.meetingDayBefore !== false ? 'D-1' : d === 0 && R.meetingSameDay !== false ? 'D0' : null; if (!kind) continue;
    const part = (m.participantIds || []).map((id) => employees.find((e) => e.id === id)).filter(Boolean);
    const to = [...part.map((p) => p.email), m.coordinatorEmail, ...emailsOf(byRole(m.plantId, 'plantHead'))];
    const dueToday = concerns.filter((c) => c.plantId === m.plantId && c.status === 'open').length;
    const table = `<table style="border-collapse:collapse"><tr><td style="padding:3px 10px 3px 0"><b>Plant</b></td><td>${esc(plantName(m.plantId))}</td></tr><tr><td><b>Date / time</b></td><td>${esc(fmtDMY(m.date))} ${esc(m.startTime || '')}</td></tr><tr><td><b>Venue</b></td><td>${esc(m.venue || '—')}</td></tr><tr><td><b>Open concerns</b></td><td>${dueToday}</td></tr></table><p><b>Agenda</b></p><div style="white-space:pre-wrap">${esc(m.agenda || 'Review of open FRM concerns, overdue actions and effectiveness checks.')}</div><p><b>Participants</b>: ${esc(part.map((p) => `${p.name}${p.deptCode ? ` (${p.deptCode})` : ''}`).join(', ') || '—')}</p><p><a href="${esc((baseOf(m.plantId) || '').replace(/\/$/, ''))}/meetings">Open meeting in application</a></p>`;
    const subj = `[FRM] Fast Response Meeting ${kind === 'D-1' ? 'tomorrow' : 'today'} – ${plantName(m.plantId)} ${fmtDMY(m.date)} ${m.startTime || ''}`.trim();
    const toU = uniq(to); if (!toU.length) continue;
    out.push({ key: `meeting:${m.id}:${kind}`, type: 'meeting', plantId: m.plantId, to: toU, cc: ccFor(m.plantId).filter((x) => !toU.includes(x)), subject: subj, html: shell(subj, `Fast Response Meeting reminder (${kind === 'D-1' ? 'one day before' : 'meeting day'}).`, table), text: `${subj}\nVenue: ${m.venue || '-'}\nAgenda:\n${m.agenda || '-'}`, count: 1 });
  }
  // 6: missing attendance -> coordinator (meeting date reached, attendance not recorded)
  for (const m of meetings) {
    if (!wants('attendance') || m.status === 'cancelled' || m.deleted || attSet.has(m.id)) continue;
    const R = cfgOf(m.plantId).reminders || {}; if (R.enabled === false || R.attendance?.enabled === false) continue;
    if (m.date > today || (m.date === today && !input.afterMeetingHours)) continue;
    const to = uniq([m.coordinatorEmail, ...fallback(m.plantId)]); if (!to.length) continue;
    const subj = `[FRM] Attendance not recorded – ${plantName(m.plantId)} meeting of ${fmtDMY(m.date)}`;
    out.push({ key: `attendance:${m.id}:${today}`, type: 'attendance', plantId: m.plantId, to, cc: [], subject: subj, html: shell(subj, `Attendance has not been recorded for the Fast Response Meeting held on <b>${esc(fmtDMY(m.date))}</b> at ${esc(plantName(m.plantId))}. Please record attendance (P / A / D).`, `<p><a href="${esc((baseOf(m.plantId) || '').replace(/\/$/, ''))}/attendance">Open attendance</a></p>`), text: `${subj}\nPlease record attendance in the application.`, count: 1 });
  }
  return out;
}
export { addDays, addMonths };
