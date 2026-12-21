import { AppError, nowIso, strip } from './core.js';
import { istParts } from '../shared/dates.js';

const MAX_ATTEMPTS = 5;
const safeId = (k) => k.replace(/[/\s]/g, '_').slice(0, 480);

// Gmail API sender. Credentials come ONLY from Firebase Secret Manager (see index.js defineSecret).
export function createGmailMailer({ clientId, clientSecret, refreshToken }) {
  const configured = !!(clientId && clientSecret && refreshToken);
  return {
    configured,
    async send({ from, fromName, to, cc, subject, html, text }) {
      if (!configured) throw new Error('Gmail credentials are not configured');
      const { google } = await import('googleapis');
      const MailComposer = (await import('nodemailer/lib/mail-composer/index.js')).default;
      const auth = new google.auth.OAuth2(clientId, clientSecret);
      auth.setCredentials({ refresh_token: refreshToken });
      const gmail = google.gmail({ version: 'v1', auth });
      const raw = await new Promise((res, rej) => new MailComposer({ from: fromName ? `"${fromName}" <${from}>` : from, to, cc, subject, html, text }).compile().build((e, b) => (e ? rej(e) : res(b))));
      const r = await gmail.users.messages.send({ userId: 'me', requestBody: { raw: raw.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') } });
      return { id: r.data.id };
    },
  };
}

// Deduplicating delivery. email_logs/{key}.create() fails when the key already exists, so a reminder
// is never sent twice, even if the scheduler fires twice. Failed sends are retried by retryEmails.
export async function deliver(ctx, m, { users = [], senderOf } = {}) {
  const ref = ctx.db.collection('email_logs').doc(safeId(m.key));
  const base = { key: m.key, type: m.type, plantId: m.plantId || null, to: m.to, cc: m.cc || [], subject: m.subject, createdAt: nowIso(ctx), attempts: 0 };
  try { await ref.create({ ...base, status: 'queued', payload: { html: m.html, text: m.text } }); }
  catch (e) { if (!/exist/i.test(String(e.message)) && e.code !== 6) throw e; return { skipped: true, key: m.key }; }
  const r = await attemptSend(ctx, ref, { ...base, payload: { html: m.html, text: m.text } }, 0, senderOf);
  if (r.status === 'sent') {
    for (const u of users) if (m.to.includes((u.email || '').toLowerCase())) await ctx.db.collection('notifications').doc(safeId(`${m.key}_${u.uid}`)).set(strip({ userId: u.uid, plantId: m.plantId || null, title: m.subject, body: `${m.count || 1} item(s)`, link: '', type: m.type, read: false, createdAt: nowIso(ctx) }));
  }
  return r;
}

async function attemptSend(ctx, ref, log, prevAttempts, senderOf) {
  const attempts = prevAttempts + 1;
  if (!ctx.mailer || !ctx.mailer.configured) { await ref.update({ status: 'pending-config', error: 'Gmail credentials not configured', nextRetryAt: new Date(ctx.now.getTime() + 30 * 60000).toISOString() }); return { status: 'pending-config', key: log.key }; }
  const sender = senderOf ? await senderOf(log.plantId) : { from: '', fromName: '' };
  if (!sender.from) { await ref.update({ status: 'pending-config', error: 'Sender Gmail account is not set in Email Configuration', nextRetryAt: new Date(ctx.now.getTime() + 30 * 60000).toISOString() }); return { status: 'pending-config', key: log.key }; }
  try {
    const r = await ctx.mailer.send({ ...sender, to: log.to, cc: log.cc, subject: log.subject, html: log.payload.html, text: log.payload.text });
    await ref.update({ status: 'sent', attempts, sentAt: nowIso(ctx), error: null, messageId: r?.id || null, nextRetryAt: null });
    return { status: 'sent', key: log.key };
  } catch (err) {
    await ref.update({ status: attempts >= MAX_ATTEMPTS ? 'failed-final' : 'failed', attempts, error: String(err.message || err).slice(0, 500), nextRetryAt: new Date(ctx.now.getTime() + attempts * 15 * 60000).toISOString() });
    return { status: 'failed', key: log.key, error: String(err.message || err) };
  }
}

export async function retryEmails(ctx, { senderOf } = {}) {
  const res = { retried: 0, sent: 0, expired: 0 };
  const cutoff = new Date(ctx.now.getTime() - 36 * 3600000).toISOString();
  for (const st of ['failed', 'pending-config']) {
    const snap = await ctx.db.collection('email_logs').where('status', '==', st).limit(300).get();
    for (const d of snap.docs) {
      const l = d.data();
      if (l.createdAt < cutoff) { await d.ref.update({ status: 'expired' }); res.expired++; continue; }
      if (l.nextRetryAt && l.nextRetryAt > nowIso(ctx)) continue;
      res.retried++;
      const r = await attemptSend(ctx, d.ref, l, st === 'failed' ? l.attempts || 0 : l.attempts || 0, senderOf);
      if (r.status === 'sent') res.sent++;
    }
  }
  return res;
}

export const senderResolver = (ctx, loadSettings) => async (plantId) => {
  const s = await loadSettings(ctx, plantId);
  return { from: s.email?.senderEmail || '', fromName: s.email?.fromName || 'FRM' };
};
export { istParts, AppError };
