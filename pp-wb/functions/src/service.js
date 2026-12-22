// SecureReport mail service: Gmail (16-letter App Password) + daily digest + overdue reminders for Top Management.
// Secrets (App Password, Mail PIN, settings JSON) live only in Google Secret Manager. Firestore holds non-secret send-state only.
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { analyse, DEFAULT_SLA, daysBetween, istDate, istHour } from './digest.js';
import { digestEmail, overdueEmail, plainText, testEmail } from './templates.js';

export const SECRET_PASSWORD = 'WB_GMAIL_APP_PASSWORD', SECRET_PIN = 'WB_MAIL_PIN', SECRET_CONFIG = 'WB_MAIL_CONFIG';
export class MailError extends Error { constructor(code, message) { super(message); this.code = code; } }
const bad = m => new MailError('invalid-argument', m), denied = m => new MailError('permission-denied', m), pre = m => new MailError('failed-precondition', m);

export const DEFAULT_CONFIG = { senderEmail: '', senderName: 'SecureReport', orgName: 'SecureReport', appUrl: '', recipients: [],
  digest: { enabled: true, hour: 8 }, overdue: { enabled: true, hour: 10, everyDays: 1, sla: { ...DEFAULT_SLA } } };

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
export const normalizeAppPassword = v => String(v || '').replace(/\s+/g, '');
export const validAppPassword = v => /^[a-zA-Z]{16}$/.test(normalizeAppPassword(v));
const int = (v, lo, hi, name) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`${name} must be a whole number from ${lo} to ${hi}`); return n; };

export function cleanConfig(c = {}) {
  const out = { ...DEFAULT_CONFIG, digest: { ...DEFAULT_CONFIG.digest }, overdue: { ...DEFAULT_CONFIG.overdue, sla: { ...DEFAULT_SLA } } };
  out.senderEmail = String(c.senderEmail || '').trim().toLowerCase(); if (out.senderEmail && !EMAIL.test(out.senderEmail)) throw bad('Sender Gmail address is not valid');
  out.senderName = String(c.senderName || 'SecureReport').trim().slice(0, 60) || 'SecureReport'; out.orgName = String(c.orgName || 'SecureReport').trim().slice(0, 60) || 'SecureReport';
  out.appUrl = String(c.appUrl || '').trim(); if (out.appUrl && !/^https:\/\/[^\s]+$/.test(out.appUrl)) throw bad('App link must start with https://');
  const rec = [...new Set((Array.isArray(c.recipients) ? c.recipients : String(c.recipients || '').split(/[\s,;]+/)).map(x => String(x).trim().toLowerCase()).filter(Boolean))];
  const badR = rec.find(x => !EMAIL.test(x)); if (badR) throw bad(`"${badR}" is not a valid e-mail address`); if (rec.length > 30) throw bad('At most 30 recipients');
  out.recipients = rec;
  out.digest.enabled = c.digest?.enabled !== false; out.digest.hour = int(c.digest?.hour ?? 8, 0, 23, 'Digest hour');
  out.overdue.enabled = c.overdue?.enabled !== false; out.overdue.hour = int(c.overdue?.hour ?? 10, 0, 23, 'Overdue reminder hour'); out.overdue.everyDays = int(c.overdue?.everyDays ?? 1, 1, 30, 'Reminder every (days)');
  for (const s of ['high', 'medium', 'low']) out.overdue.sla[s] = int(c.overdue?.sla?.[s] ?? DEFAULT_SLA[s], 1, 180, `Response time for ${s} severity`);
  return out;
}

export function createService({ db, secrets, now = () => Date.now(), transportFactory } = {}) {
  const makeTransport = transportFactory || ((user, pass) => nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } }));
  const stateRef = () => db.collection('wb_mail_state').doc('state'), guardRef = () => db.collection('wb_mail_state').doc('guard');
  const readConfig = async () => { const raw = await secrets.get(SECRET_CONFIG); try { return raw ? cleanConfig(JSON.parse(raw)) : cleanConfig({}); } catch { return cleanConfig({}); } };
  const readState = async () => (await stateRef().get()).data() || {};

  // ---- Mail PIN (scrypt). Protects every change. Without a PIN nothing can be changed. 5 wrong tries lock the panel for 15 minutes.
  const scrypt = (pin, salt) => new Promise((res, rej) => crypto.scrypt(String(pin), salt, 32, (e, k) => (e ? rej(e) : res(k))));
  async function authorise(pin) {
    const raw = await secrets.get(SECRET_PIN); if (!raw) throw pre('Link your login password first (Settings → Gmail & Digest).');
    const g = (await guardRef().get()).data() || {}; if (g.lockUntil && g.lockUntil > now()) throw denied(`Too many wrong PIN attempts. Try again in ${Math.ceil((g.lockUntil - now()) / 60000)} minute(s).`);
    const { salt, hash } = JSON.parse(raw); const got = await scrypt(pin || '', Buffer.from(salt, 'hex'));
    if (crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'))) { if (g.fails) await guardRef().set({ fails: 0, lockUntil: 0 }); return; }
    const fails = (g.fails || 0) + 1; await guardRef().set({ fails: fails >= 5 ? 0 : fails, lockUntil: fails >= 5 ? now() + 15 * 60000 : 0 });
    throw denied(fails >= 5 ? 'Wrong PIN. Locked for 15 minutes.' : `Wrong PIN (${5 - fails} attempt(s) left).`);
  }
  const hashPin = async pin => { const salt = crypto.randomBytes(16); return JSON.stringify({ salt: salt.toString('hex'), hash: (await scrypt(pin, salt)).toString('hex') }); };

  async function logoAttachment() {
    try {
      const d = (await db.collection('settings').doc('appLogo').get()).data(); const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/s.exec(d?.logoData || '');
      return m ? { cid: 'orglogo', att: { filename: 'logo.' + (m[1] === 'image/png' ? 'png' : 'jpg'), content: Buffer.from(m[2], 'base64'), contentType: m[1], cid: 'orglogo' } } : null;
    } catch { return null; }
  }
  const dateLabel = () => new Date(now() + 330 * 60000).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  async function deliver(cfg, subject, html, to = cfg.recipients) {
    const pass = await secrets.get(SECRET_PASSWORD); if (!pass) throw pre('The Gmail App Password has not been saved yet.'); if (!cfg.senderEmail) throw pre('Sender Gmail address is not saved yet.'); if (!to.length) throw pre('Add at least one Top Management e-mail address.');
    const logo = await logoAttachment(); const t = makeTransport(cfg.senderEmail, pass);
    await t.sendMail({ from: `"${cfg.senderName.replace(/"/g, '')}" <${cfg.senderEmail}>`, to: to.join(', '), subject, html, text: plainText(html), attachments: logo ? [logo.att] : [] });
  }
  const render = async (kind, cfg, reports) => {
    const logo = await logoAttachment(), a = analyse(reports, { now: now(), sla: cfg.overdue.sla }), o = { orgName: cfg.orgName, appUrl: cfg.appUrl, dateLabel: dateLabel(), logoCid: logo ? 'orglogo' : null, sla: cfg.overdue.sla };
    if (kind === 'overdue') return { a, subject: `⏰ ${a.overdue.length} overdue case${a.overdue.length === 1 ? '' : 's'} – ${cfg.orgName}`, html: overdueEmail(a, o) };
    return { a, subject: `📊 Daily case digest – ${a.open} open${a.overdue.length ? `, ${a.overdue.length} overdue` : ''} – ${cfg.orgName}`, html: digestEmail(a, o) };
  };
  const loadReports = async () => (await db.collection('wb_reports').get()).docs.map(d => ({ id: d.id, ...d.data() }));

  return {
    async status() {
      const [pin, pass, st, cfg] = await Promise.all([secrets.get(SECRET_PIN), secrets.get(SECRET_PASSWORD), readState(), readConfig()]);
      return { pinSet: !!pin, passwordSet: !!pass, configured: !!(pass && cfg.senderEmail && cfg.recipients.length), lastDigestDate: st.lastDigestDate || null, lastOverdueDate: st.lastOverdueDate || null, lastError: st.lastError || null };
    },
    async setPin({ pin, currentPin }) {
      if (typeof pin !== 'string' || pin.length < 6 || pin.length > 128) throw bad('The unlock secret must be 6 to 128 characters');
      if (await secrets.get(SECRET_PIN)) await authorise(currentPin);
      await secrets.set(SECRET_PIN, await hashPin(pin)); return { ok: true };
    },
    async load({ pin }) { await authorise(pin); const [cfg, s] = await Promise.all([readConfig(), this.status()]); return { config: cfg, ...s }; },
    async saveSettings({ pin, config }) { await authorise(pin); const cfg = cleanConfig(config); await secrets.set(SECRET_CONFIG, JSON.stringify(cfg)); return { ok: true, config: cfg }; },
    async savePassword({ pin, appPassword }) {
      await authorise(pin);
      if (!validAppPassword(appPassword)) throw bad('A Gmail App Password has exactly 16 letters (spaces are ignored). Create it at myaccount.google.com/apppasswords');
      const cfg = await readConfig(); if (!cfg.senderEmail) throw pre('Save the sender Gmail address first, then the App Password.');
      try { await makeTransport(cfg.senderEmail, normalizeAppPassword(appPassword)).verify(); }
      catch { throw pre(`Gmail did not accept this App Password for ${cfg.senderEmail}. Check that 2-Step Verification is on, the password was created for this account, and it was typed correctly.`); }
      await secrets.set(SECRET_PASSWORD, normalizeAppPassword(appPassword)); await stateRef().set({ passwordUpdatedAt: new Date(now()).toISOString() }, { merge: true }); return { ok: true, sender: cfg.senderEmail };
    },
    async removePassword({ pin }) { await authorise(pin); await secrets.remove(SECRET_PASSWORD); return { ok: true }; },
    async sendTest({ pin, to }) {
      await authorise(pin); const cfg = await readConfig(); const target = to ? [String(to).trim().toLowerCase()] : (cfg.recipients.length ? cfg.recipients : [cfg.senderEmail]);
      if (!EMAIL.test(target[0] || '')) throw bad('Enter a valid e-mail address for the test');
      const logo = await logoAttachment(); await deliver(cfg, `✅ SecureReport test e-mail – ${cfg.orgName}`, testEmail({ orgName: cfg.orgName, appUrl: cfg.appUrl, dateLabel: dateLabel(), logoCid: logo ? 'orglogo' : null }), target); return { ok: true, to: target };
    },
    async sendNow({ pin, kind }) {
      await authorise(pin); if (!['digest', 'overdue'].includes(kind)) throw bad('kind must be digest or overdue'); const cfg = await readConfig();
      const r = await render(kind, cfg, await loadReports());
      if (kind === 'overdue' && !r.a.overdue.length) return { ok: true, sent: false, message: 'No case is overdue right now, so no reminder was sent.' };
      await deliver(cfg, r.subject, r.html); return { ok: true, sent: true, to: cfg.recipients.length, open: r.a.open, overdue: r.a.overdue.length };
    },
    /** Hourly Cloud Scheduler tick: sends what is due for the IST hour, at most once per day (overdue: every N days). */
    async tick() {
      const t = now(), today = istDate(t), h = istHour(t), cfg = await readConfig(), res = { today, hour: h, digest: 'skipped', overdue: 'skipped' };
      if (!(await secrets.get(SECRET_PASSWORD)) || !cfg.senderEmail || !cfg.recipients.length) { res.reason = 'not configured'; return res; }
      const st = await readState(), inWin = at => h >= at && h < at + 4; let reports = null; const patch = {};
      try {
        if (cfg.digest.enabled && inWin(cfg.digest.hour) && st.lastDigestDate !== today) {
          reports ||= await loadReports(); const r = await render('digest', cfg, reports); await deliver(cfg, r.subject, r.html); patch.lastDigestDate = today; patch.lastDigestAt = new Date(t).toISOString(); res.digest = 'sent';
        }
        if (cfg.overdue.enabled && inWin(cfg.overdue.hour) && (!st.lastOverdueDate || daysBetween(st.lastOverdueDate, today) >= cfg.overdue.everyDays)) {
          reports ||= await loadReports(); const r = await render('overdue', cfg, reports);
          if (r.a.overdue.length) { await deliver(cfg, r.subject, r.html); patch.lastOverdueDate = today; patch.lastOverdueAt = new Date(t).toISOString(); res.overdue = 'sent'; } else res.overdue = 'nothing overdue';
        }
        patch.lastError = null;
      } catch (e) { patch.lastError = `${new Date(t).toISOString()} ${String(e.message).slice(0, 200)}`; res.error = patch.lastError; }
      if (Object.keys(patch).length) await stateRef().set(patch, { merge: true });
      return res;
    }
  };
}
