import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { setGlobalOptions } from 'firebase-functions/v2';
import { createSecretStore } from './src/secrets.js';
import { createService, MailError } from './src/service.js';

initializeApp();
setGlobalOptions({ region: 'asia-south1', maxInstances: 5, timeoutSeconds: 120, memory: '512MiB' });
const svc = () => createService({ db: getFirestore(), secrets: createSecretStore() });
const callable = fn => onCall({ cors: true }, async req => {
  try { return await fn(svc(), req.data || {}); }
  catch (e) { if (e instanceof MailError) throw new HttpsError(e.code, e.message); console.error('mail function failed', e); throw new HttpsError('internal', 'The mail service failed. See the function log.'); }
});

export const mailStatus = callable((s) => s.status());
export const mailSetPin = callable((s, d) => s.setPin(d));
export const mailLoad = callable((s, d) => s.load(d));
export const mailSaveSettings = callable((s, d) => s.saveSettings(d));
export const mailSavePassword = callable((s, d) => s.savePassword(d));
export const mailRemovePassword = callable((s, d) => s.removePassword(d));
export const mailSendTest = callable((s, d) => s.sendTest(d));
export const mailSendNow = callable((s, d) => s.sendNow(d));

// Cloud Scheduler job (created by this deploy): every hour at :00 IST. The service sends the digest / overdue reminder only at the hours set in the app.
export const mailTick = onSchedule({ schedule: '0 * * * *', timeZone: 'Asia/Kolkata', retryCount: 0 }, async () => { console.log(JSON.stringify(await svc().tick())); });

// Cloud Scheduler job (created by this deploy): every 5 minutes. Sends one alert e-mail for reports that arrived since the last check (switch in Settings → Gmail & Digest).
export const mailAlertTick = onSchedule({ schedule: '*/5 * * * *', timeZone: 'Asia/Kolkata', retryCount: 0 }, async () => { console.log(JSON.stringify(await svc().alertNew())); });
