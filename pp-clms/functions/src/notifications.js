import { AppError, dueEvent, formatDate } from './domain.js';
import { evaluateApp, getDoc, getSettings, rows } from './repo.js';
import { sha256 } from './keys.js';
import { renderEmail } from './email.js';

export const MAX_ATTEMPTS = 5;
const STALE_MS = 15 * 60000;

async function recipients(db, app, company) {
  const n = app.notify || {};
  const list = [...(n.extra || [])];
  if (n.companyAdmin !== false) list.push(...(company?.adminEmails || []), company?.contactEmail);
  if (n.appOwner !== false) list.push(app.ownerEmail);
  const users = rows(await db.collection('users').get()).filter((u) => u.active !== false);
  if (n.superAdmin !== false) list.push(...users.filter((u) => u.role === 'super_admin').map((u) => u.email));
  list.push(...users.filter((u) => u.role === 'app_admin' && u.appIds?.includes(app.id)).map((u) => u.email));
  return [...new Set(list.filter(Boolean).map((e) => e.toLowerCase()))];
}

export function compose({ app, company, license, result, settings }) {
  const validity = result.remainingDays === null ? 'Not applicable'
    : result.remainingDays < 0 ? `Expired ${-result.remainingDays} day(s) ago`
      : `${result.remainingDays} day(s)`;
  const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ');
  const status = result.status.replace('_', ' ');
  const expiry = license.expiryDate ? formatDate(license.expiryDate) : 'Perpetual';
  return {
    // Kept small in the log; the HTML is built from it at send time.
    card: {
      color: result.color, headline: result.text, status, expiry, validity,
      company: company.name, application: app.name, licenseId: license.key,
      instructions: settings.renewalInstructions || '',
    },
    subject: clean(`[CLMS] ${app.name} (${company.name}): ${result.text}`),
    text: [
      `Company Name: ${company.name}`,
      `Application Name: ${app.name}`,
      `License ID: ${license.key}`,
      `Current License Status: ${status}`,
      `License Expiry Date: ${expiry}`,
      `Remaining Validity: ${validity}`,
      '',
      'Renewal Instructions:',
      settings.renewalInstructions,
    ].join('\n'),
  };
}

// Claim the log entry in a transaction, then send. Two workers cannot both claim it.
export async function deliver(db, mailer, id, now = new Date()) {
  const ref = db.collection('notification_logs').doc(id);
  const entry = await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data();
    const stale = d.status === 'sending' && now - Date.parse(d.lastAttemptAt) > STALE_MS;
    if (!(d.status === 'queued' || d.status === 'failed' || stale) || d.attempts >= MAX_ATTEMPTS) return null;
    tx.update(ref, { status: 'sending', attempts: d.attempts + 1, lastAttemptAt: now.toISOString() });
    return { ...d, attempts: d.attempts + 1 };
  });
  if (!entry) return null;
  try {
    await mailer.send({ to: entry.recipient, subject: entry.subject, text: entry.text, ...(entry.card && { html: renderEmail(entry.card) }) });
    await ref.update({ status: 'sent', sentAt: now.toISOString(), error: null });
    return 'sent';
  } catch (e) {
    const wait = 2 ** entry.attempts * 15 * 60000;
    await ref.update({ status: 'failed', error: String(e.message).slice(0, 300), nextAttemptAt: new Date(now.getTime() + wait).toISOString() });
    return 'failed';
  }
}

async function enqueue(db, id, doc) {
  try {
    await db.collection('notification_logs').doc(id).create(doc);
    return true;
  } catch (e) {
    if (e.code === 6 || e.code === 'already-exists') return false; // already queued: no duplicates
    throw e;
  }
}

export async function runDailyCheck(db, mailer, now = new Date()) {
  const settings = await getSettings(db);
  const summary = { queued: 0, sent: 0, failed: 0 };
  for (const app of rows(await db.collection('applications').get())) {
    if (!app.active || app.notify?.enabled === false) continue;
    try {
      const { license, company, result } = await evaluateApp(db, app, { settings, now });
      const event = dueEvent(result, settings);
      if (!license || !event || company?.active === false) continue;
      const mail = compose({ app, company, license, result, settings });
      for (const to of await recipients(db, app, company)) {
        const id = `${license.id}_${license.expiryDate}_${event}_${sha256(to).slice(0, 16)}`;
        const added = await enqueue(db, id, {
          applicationId: app.id, companyId: app.companyId, licenseId: license.id, event, recipient: to, ...mail,
          status: 'queued', attempts: 0, createdAt: now.toISOString(),
        });
        if (!added) continue;
        summary.queued += 1;
        const r = await deliver(db, mailer, id, now);
        if (r) summary[r] += 1;
      }
    } catch (e) {
      console.error(`Notification check failed for ${app.id}`, e); // one bad record must not stop the rest
    }
  }
  return summary;
}

export async function retryFailed(db, mailer, now = new Date()) {
  const pending = rows(await db.collection('notification_logs').where('status', 'in', ['queued', 'failed', 'sending']).get());
  let sent = 0;
  for (const n of pending) {
    if (n.status === 'failed' && n.nextAttemptAt > now.toISOString()) continue;
    if (n.status === 'queued' && now - Date.parse(n.createdAt) < STALE_MS) continue;
    if ((await deliver(db, mailer, n.id, now)) === 'sent') sent += 1;
  }
  return sent;
}

export async function manualReminder(db, mailer, app, now = new Date()) {
  const settings = await getSettings(db);
  const { license, company, result } = await evaluateApp(db, app, { settings, now });
  if (!license) throw new AppError('failed-precondition', 'No license to remind about');
  const list = await recipients(db, app, company);
  if (!list.length) throw new AppError('failed-precondition', 'No recipients configured');
  const recent = await getDoc(db, 'applications', app.id);
  if (recent.lastManualReminderAt && now - Date.parse(recent.lastManualReminderAt) < 5 * 60000) {
    throw new AppError('resource-exhausted', 'A reminder was sent in the last 5 minutes');
  }
  await db.collection('applications').doc(app.id).update({ lastManualReminderAt: now.toISOString() });
  const mail = compose({ app, company, license, result, settings });
  const summary = { sent: 0, failed: 0 };
  for (const to of list) {
    const id = `manual_${license.id}_${now.getTime()}_${sha256(to).slice(0, 16)}`;
    await enqueue(db, id, {
      applicationId: app.id, companyId: app.companyId, licenseId: license.id, event: 'manual', recipient: to, ...mail,
      status: 'queued', attempts: 0, createdAt: now.toISOString(),
    });
    const r = await deliver(db, mailer, id, now);
    if (r) summary[r] += 1;
  }
  return summary;
}
