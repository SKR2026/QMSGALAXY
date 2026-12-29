import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineInt, defineSecret, defineString } from 'firebase-functions/params';
import { runAction } from './src/admin.js';
import { appConfig, publicBrand, rateLimiter, validateLicense } from './src/api.js';
import { AppError } from './src/domain.js';
import { createMailer, savedMailer } from './src/mailer.js';
import { retryFailed, runDailyCheck } from './src/notifications.js';

initializeApp();
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });

const SIGNING_KEY = defineSecret('CLMS_SIGNING_KEY');
const SMTP_PASSWORD = defineSecret('SMTP_PASSWORD');
const SMTP_HOST = defineString('SMTP_HOST', { default: 'smtp.gmail.com' });
const SMTP_PORT = defineInt('SMTP_PORT', { default: 465 });
const SMTP_USER = defineString('SMTP_USER', { default: '' });
const SMTP_FROM = defineString('SMTP_FROM', { default: '' });

// Used until the Super Admin saves a different sender in Settings.
const mailDefaults = () => ({
  host: SMTP_HOST.value(), port: SMTP_PORT.value(), user: SMTP_USER.value(),
  pass: SMTP_PASSWORD.value(), from: SMTP_FROM.value(),
});
const mailer = () => savedMailer(getFirestore(), mailDefaults());
const identity = {
  async ensureUser(email) {
    try { return (await getAuth().getUserByEmail(email)).uid; } catch (e) {
      if (e.code !== 'auth/user-not-found') throw e;
      return (await getAuth().createUser({ email })).uid; // no password: user sets it via "Forgot password"
    }
  },
  async setDisabled(uid, disabled) {
    await getAuth().updateUser(uid, { disabled });
    if (disabled) await getAuth().revokeRefreshTokens(uid);
  },
};

export const adminApi = onCall({ secrets: [SMTP_PASSWORD] }, async (req) => {
  try {
    return await runAction(
      { db: getFirestore(), uid: req.auth?.uid, identity, mailer: mailer(), mailDefaults: mailDefaults(), createMailer },
      req.data?.action, req.data?.data,
    );
  } catch (e) {
    if (e instanceof AppError) throw new HttpsError(e.code, e.message);
    console.error(e);
    throw new HttpsError('internal', 'Something went wrong');
  }
});

const limit = rateLimiter(300);

export const licenseApi = onRequest({ secrets: [SIGNING_KEY], invoker: 'public' }, async (req, res) => {
  const origin = req.get('origin') || '';
  res.set('Vary', 'Origin');
  res.set('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '3600' });
    return res.status(204).send('');
  }
  const ip = req.get('fastly-client-ip') || req.ip;
  if (req.method === 'GET' && /\/v1\/brand\/?$/.test(req.path)) {
    try {
      const out = await publicBrand({ db: getFirestore(), limit }, { ip });
      res.set('Access-Control-Allow-Origin', '*');
      return res.status(out.status).json(out.body);
    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: 'internal' });
    }
  }
  if (req.method === 'GET' && /\/v1\/config\/?$/.test(req.path)) {
    try {
      const out = await appConfig({ db: getFirestore(), signingKey: SIGNING_KEY.value(), limit }, { applicationId: req.query.app, origin, ip });
      if (out.status === 200) res.set('Access-Control-Allow-Origin', origin);
      return res.status(out.status).json(out.body);
    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: 'internal' });
    }
  }
  if (req.method !== 'POST' || !/\/v1\/validate\/?$/.test(req.path)) return res.status(404).json({ error: 'not_found' });
  try {
    const out = await validateLicense(
      { db: getFirestore(), signingKey: SIGNING_KEY.value(), limit },
      { body: req.body, origin, ip, secret: /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1] },
    );
    if (out.status === 200) res.set('Access-Control-Allow-Origin', origin);
    return res.status(out.status).json(out.body);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'internal' });
  }
});

export const dailyLicenseCheck = onSchedule(
  { schedule: '0 9 * * *', timeZone: 'Asia/Kolkata', secrets: [SMTP_PASSWORD], timeoutSeconds: 540 },
  async () => { console.log(await runDailyCheck(getFirestore(), mailer())); },
);
export const retryNotifications = onSchedule(
  { schedule: 'every 60 minutes', secrets: [SMTP_PASSWORD], timeoutSeconds: 540 },
  async () => { console.log({ resent: await retryFailed(getFirestore(), mailer()) }); },
);
