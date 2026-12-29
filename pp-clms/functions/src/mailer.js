import nodemailer from 'nodemailer';
import { readMail, resolveMail } from './mailConfig.js';

// Swap this function to use another provider; callers only need send({to, subject, text}).
export function createMailer({ host, port, user, pass, from }) {
  if (!host) {
    return { send: async () => { throw new Error('Email is not configured (SMTP_HOST is empty)'); } };
  }
  const transport = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: port !== 465, auth: { user, pass },
    connectionTimeout: 15000, greetingTimeout: 15000,
  });
  return { send: (m) => transport.sendMail({ from: from || user, ...m }) };
}

// Reads the Super Admin's sender settings only when something is actually sent.
export function savedMailer(db, defaults) {
  let ready;
  return {
    async send(m) {
      ready ||= readMail(db).then((saved) => createMailer(resolveMail(saved, defaults)));
      return (await ready).send(m);
    },
  };
}
