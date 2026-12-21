import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { logger, setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { AppError, getProfile, requirePerm, loadSettings } from './src/core.js';
import { createGmailMailer, deliver, retryEmails, senderResolver } from './src/mail.js';
import * as concerns from './src/handlers/concerns.js';
import * as meetings from './src/handlers/meetings.js';
import * as master from './src/handlers/master.js';
import * as users from './src/handlers/users.js';
import * as importer from './src/handlers/importer.js';
import { runRecompute, runReminders } from './src/handlers/jobs.js';
import { markRead } from './src/handlers/notifications.js';

initializeApp();
setGlobalOptions({ region: 'asia-south1', maxInstances: 20, timeoutSeconds: 60, memory: '512MiB' });

// Gmail credentials live ONLY in Firebase Secret Manager:  firebase functions:secrets:set GMAIL_CLIENT_ID  (etc.)
const GMAIL_CLIENT_ID = defineSecret('GMAIL_CLIENT_ID');
const GMAIL_CLIENT_SECRET = defineSecret('GMAIL_CLIENT_SECRET');
const GMAIL_REFRESH_TOKEN = defineSecret('GMAIL_REFRESH_TOKEN');
const secrets = [GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN];

// The mailer is built lazily so functions that do not bind the Gmail secrets never touch them.
const makeCtx = (uid) => {
  let mailer;
  return { db: getFirestore(), auth: getAuth(), uid, now: new Date(),
    get mailer() { return (mailer ||= createGmailMailer({ clientId: GMAIL_CLIENT_ID.value(), clientSecret: GMAIL_CLIENT_SECRET.value(), refreshToken: GMAIL_REFRESH_TOKEN.value() })); } };
};

const callable = (fn, opts = {}) => onCall({ cors: true, ...opts }, async (req) => {
  try { return await fn(makeCtx(req.auth?.uid), req.data || {}); }
  catch (e) { if (e instanceof AppError) throw new HttpsError(e.code, e.message); logger.error('Unhandled', e); throw new HttpsError('internal', 'Unexpected server error'); }
});

export const createConcern = callable(concerns.createConcern);
export const updateConcern = callable(concerns.updateConcern);
export const updateStage = callable(concerns.updateStage);
export const addEvidence = callable(concerns.addEvidence);
export const closeConcern = callable(concerns.closeConcern);
export const reopenConcern = callable(concerns.reopenConcern);
export const overrideRyg = callable(concerns.overrideRyg);
export const saveEffectiveness = callable(concerns.saveEffectiveness);
export const deleteConcern = callable(concerns.deleteConcern);
export const restoreConcern = callable(concerns.restoreConcern);
export const saveMeeting = callable(meetings.saveMeeting);
export const saveMinutes = callable(meetings.saveMinutes);
export const saveAttendance = callable(meetings.saveAttendance);
export const saveMaster = callable(master.saveMaster);
export const saveSettings = callable(master.saveSettings);
export const manageUser = callable(users.manageUser, { secrets });
export const listUsers = callable(users.listUsers);
export const importHistorical = callable(importer.importHistorical, { timeoutSeconds: 300 });
export const importAttendance = callable(importer.importAttendance, { timeoutSeconds: 300 });
export const markNotificationsRead = callable(markRead);

export const sendTestEmail = callable(async (ctx, d) => {
  await requirePerm(ctx, 'settings.global');
  const s = await loadSettings(ctx, null);
  if (!ctx.mailer.configured) throw new AppError('failed-precondition', 'Gmail secrets are not configured (see docs/GMAIL_SETUP.md)');
  if (!s.email?.senderEmail) throw new AppError('failed-precondition', 'Set the sender Gmail account first');
  const p = await getProfile(ctx); const to = d.to || p.email;
  try { await ctx.mailer.send({ from: s.email.senderEmail, fromName: s.email.fromName, to: [to], cc: [], subject: '[FRM] Test e-mail', html: '<p>Gmail integration is working.</p>', text: 'Gmail integration is working.' }); }
  catch (e) { throw new AppError('unavailable', `Gmail send failed: ${String(e.message).slice(0, 200)}`); }
  return { sentTo: to };
}, { secrets });

// Manual run of the reminder engine (Email Configuration -> "Run reminders now").
export const runRemindersNow = callable(async (ctx) => { await requirePerm(ctx, 'settings.global'); return runReminders(ctx, { afterMeetingHours: true }); }, { secrets, timeoutSeconds: 300 });

const sched = (schedule, fn, extra = {}) => onSchedule({ schedule, timeZone: 'Asia/Kolkata', secrets, timeoutSeconds: 540, ...extra }, async () => { const ctx = makeCtx(null); const r = await fn(ctx); logger.info('scheduled run', r); });
export const morningReminders = sched('0 8 * * *', (ctx) => runReminders(ctx, { afterMeetingHours: false, only: ['meeting', 'due', 'overdue', 'escalation', 'effectiveness'] }));
export const eveningAttendanceCheck = sched('0 18 * * *', (ctx) => runReminders(ctx, { afterMeetingHours: true, only: ['attendance'] }));
export const nightlyRecompute = sched('30 0 * * *', runRecompute);
export const retryFailedEmails = sched('every 30 minutes', (ctx) => retryEmails(ctx, { senderOf: senderResolver(ctx, loadSettings) }));
export { deliver };
