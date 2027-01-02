'use strict';
const { initializeApp } = require('firebase-admin/app');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { handle } = require('./src/api');
const { daily } = require('./src/services/admin');
const { sendDigests } = require('./src/services/notify');
const { runSchedules } = require('./src/services/schedules');
const { autoImport } = require('./src/services/vems');
const fb = require('./src/adapters/firebase');

initializeApp();

const GMAIL_APP_PASSWORD = defineSecret('GMAIL_APP_PASSWORD'); // Secret Manager, never in code
const GMAIL_USER = defineString('GMAIL_USER');
const APP_URL = defineString('APP_URL');
const EMAIL_MODE = defineString('EMAIL_MODE', { default: 'off' }); // live | redirect | off
const EMAIL_REDIRECT_TO = defineString('EMAIL_REDIRECT_TO', { default: '' });
const REGION = 'asia-south1';

let cached;
function deps() {
  cached ||= { store: fb.firestoreStore(), files: fb.storageFiles(), vems: fb.vemsReader };
  const appUrl = APP_URL.value();
  return {
    ...cached,
    auth: fb.firebaseAuth(appUrl),
    mailer: fb.gmailMailer(GMAIL_USER.value(), GMAIL_APP_PASSWORD.value()),
    now: () => new Date(),
    config: { appUrl, emailMode: EMAIL_MODE.value(), redirectTo: EMAIL_REDIRECT_TO.value() },
  };
}

exports.api = onCall({ region: REGION, secrets: [GMAIL_APP_PASSWORD], memory: '1GiB', timeoutSeconds: 540, maxInstances: 10 }, async (request) => {
  const identity = request.auth ? { uid: request.auth.uid, authTime: request.auth.token.auth_time } : null;
  try {
    return await handle(deps(), request.data, identity);
  } catch (e) {
    const known = ['invalid-argument', 'permission-denied', 'not-found', 'failed-precondition', 'unauthenticated'];
    if (known.includes(e.code)) throw new HttpsError(e.code, e.message, e.details);
    logger.error('api failure', { action: request.data?.action, error: e.stack });
    throw new HttpsError('internal', 'Something went wrong. Please try again.');
  }
});

exports.dailyReminders = onSchedule({ schedule: '0 8 * * *', timeZone: 'Asia/Kolkata', region: REGION, secrets: [GMAIL_APP_PASSWORD], timeoutSeconds: 540 },
  async () => {
    // New periods are opened first, so that today's reminders include them.
    logger.info('schedules', { opened: await runSchedules({ ...deps(), user: null }) });
    // A VEMS problem must not stop the reminders.
    try { logger.info('vems', await autoImport({ ...deps(), user: null })); } catch (e) { logger.error('vems import failed', { error: e.message }); }
    logger.info('reminders', await daily({ ...deps(), user: null }));
  });

// New KPI updates that nobody has sent with the button go out together every 2 hours.
exports.entryDigest = onSchedule({ schedule: '0 */2 * * *', timeZone: 'Asia/Kolkata', region: REGION, secrets: [GMAIL_APP_PASSWORD], timeoutSeconds: 540 },
  async () => { logger.info('digest', await sendDigests({ ...deps(), user: null })); });
