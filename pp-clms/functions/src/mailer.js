import nodemailer from 'nodemailer';

// Swap this function to use another provider; callers only need send({to, subject, text}).
export function createMailer({ host, port, user, pass, from }) {
  if (!host) {
    return { send: async () => { throw new Error('Email is not configured (SMTP_HOST is empty)'); } };
  }
  const transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
  return { send: (m) => transport.sendMail({ from: from || user, ...m }) };
}
