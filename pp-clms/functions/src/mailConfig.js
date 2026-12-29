// Email sender chosen by the Super Admin. Kept in `mail_settings/sender`, which no browser can
// read or write (see firestore.rules). The saved password is never sent back to the panel.
// Anything left blank falls back to the deployment settings (SMTP_* values and secret).
import { AppError } from './domain.js';
import { getDoc } from './repo.js';
import * as v from './validate.js';

export const PORTS = [465, 587];
const DEFAULT_HOST = 'smtp.gmail.com';

export const readMail = async (db) => (await getDoc(db, 'mail_settings', 'sender')) || {};

// "CLMS <a@b.com>" -> { name: 'CLMS', address: 'a@b.com' }
export function parseFrom(from, user) {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from || '');
  return m ? { name: m[1], address: m[2].trim() } : { name: '', address: String(from || user || '').trim() };
}

export function resolveMail(saved, defaults) {
  const own = Boolean(saved.user && saved.pass);
  const base = parseFrom(defaults.from, defaults.user);
  return {
    host: own ? saved.host || DEFAULT_HOST : defaults.host,
    port: own ? saved.port || 465 : defaults.port,
    user: own ? saved.user : defaults.user,
    pass: own ? saved.pass : defaults.pass,
    from: { name: saved.fromName || base.name, address: own ? saved.user : base.address },
  };
}

// Validate the form and return the record to store. A blank password keeps the saved one,
// but only while the address, server and port stay the same, so it cannot be redirected.
export function mailRecord(d, current) {
  const fromName = v.str(d.fromName, 'Sender name', { required: false, max: 60 });
  if (/[\r\n<>"]/.test(fromName)) throw new AppError('invalid-argument', 'Sender name cannot contain < > or quotes');
  const user = v.email(d.user, 'Sender email');
  if (!user) return { fromName, user: '', pass: '', host: '', port: 465 };
  const host = (v.str(d.host, 'SMTP server', { required: false, max: 120 }) || DEFAULT_HOST).toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) throw new AppError('invalid-argument', 'SMTP server is not a valid host name');
  const port = Number(d.port || 465);
  if (!PORTS.includes(port)) throw new AppError('invalid-argument', `SMTP port must be ${PORTS.join(' or ')}`);
  let pass = v.str(d.password, 'Password', { required: false, max: 200 });
  // Google shows app passwords in groups of four; the spaces are not part of them.
  if (host === DEFAULT_HOST) pass = pass.replace(/\s+/g, '');
  if (!pass) {
    const unchanged = current.pass && current.user === user && current.host === host && current.port === port;
    if (!unchanged) throw new AppError('invalid-argument', 'Enter the app password for this sender email');
    pass = current.pass;
  }
  return { fromName, user, pass, host, port };
}
