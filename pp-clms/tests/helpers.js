import { generateKeyPairSync } from 'node:crypto';
import { fakeDb } from './fake-db.js';
import { runAction } from '../functions/src/admin.js';

export async function setup(now = new Date('2026-12-25T10:00:00Z')) {
  const db = fakeDb();
  const sent = [];
  const mailer = { fail: false, async send(m) { if (this.fail) throw new Error('smtp down'); sent.push(m); } };
  const identity = { ensureUser: async (e) => `uid-${e}`, setDisabled: async () => {} };
  await db.collection('users').doc('root').set({ email: 'root@example.com', role: 'super_admin', active: true });
  const ctx = { db, mailer, identity, now, mailDefaults: { host: 'smtp.gmail.com', port: 465, user: 'sender@example.com', pass: 'x', from: '' }, createMailer: () => mailer };
  const as = (uid) => (action, data) => runAction({ ...ctx, uid }, action, data);
  const admin = as('root');
  const { id: companyId } = await admin('saveCompany', { name: 'Company A', adminEmails: 'boss@a.example' });
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    db, sent, mailer, ctx, as, admin, companyId,
    signingKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    verifyKey: publicKey.export({ format: 'jwk' }),
  };
}
