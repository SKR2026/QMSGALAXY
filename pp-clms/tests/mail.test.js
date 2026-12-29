import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMail } from '../functions/src/mailConfig.js';
import { setup } from './helpers.js';

const defaults = { host: 'smtp.gmail.com', port: 465, user: 'qms@gmail.com', pass: 'default-pass', from: 'CLMS <qms@gmail.com>' };

async function withMail() {
  const s = await setup();
  const used = [];
  s.ctx.mailDefaults = defaults;
  s.ctx.createMailer = (config) => ({ async send(m) { used.push({ config, m }); } });
  return { ...s, used, admin: s.as('root') };
}

test('nothing saved: the deployment sender is used unchanged', () => {
  const r = resolveMail({}, defaults);
  assert.deepEqual(r.from, { name: 'CLMS', address: 'qms@gmail.com' });
  assert.equal(r.pass, 'default-pass');
});

test('name only: same account and password, new display name', async () => {
  const s = await withMail();
  await s.admin('saveMailSettings', { fromName: 'QMS Galaxy' });
  const r = resolveMail(s.db.dump('mail_settings')[0], defaults);
  assert.deepEqual(r.from, { name: 'QMS Galaxy', address: 'qms@gmail.com' });
  assert.equal(r.pass, 'default-pass');
});

test('own account: password needed, kept secret, and tied to address and server', async () => {
  const s = await withMail();
  const form = { fromName: 'QMS Galaxy', user: 'Alerts@Example.com', host: 'smtp.gmail.com', port: '465' };
  await assert.rejects(s.admin('saveMailSettings', form), /app password/);
  await s.admin('saveMailSettings', { ...form, password: 'abcd efgh ijkl mnop' });
  await s.admin('saveMailSettings', { ...form, fromName: 'Renamed' }); // blank keeps it
  assert.equal(s.db.dump('mail_settings')[0].pass, 'abcdefghijklmnop');
  await assert.rejects(s.admin('saveMailSettings', { ...form, host: 'evil.example.com' }), /app password/);
  await assert.rejects(s.admin('saveMailSettings', { ...form, user: 'other@example.com' }), /app password/);
  const shown = JSON.stringify(await s.admin('getMailSettings'));
  assert.ok(!shown.includes('abcdefgh') && !shown.includes('default-pass'));
  assert.ok(!JSON.stringify(s.db.dump('audit_logs')).includes('abcdefgh'));
  await s.admin('saveMailSettings', { fromName: '', user: '' }); // back to default, password removed
  assert.equal(s.db.dump('mail_settings')[0].pass, '');
});

test('test email goes only to the signed-in Super Admin and saves nothing', async () => {
  const s = await withMail();
  await s.admin('testMail', { fromName: 'QMS Galaxy', to: 'someone@else.com' });
  assert.equal(s.used[0].m.to, 'root@example.com');
  assert.equal(s.db.dump('mail_settings').length, 0);
});

test('only a Super Admin can read or change the sender', async () => {
  const s = await withMail();
  await s.db.collection('users').doc('c').set({ email: 'c@x.com', role: 'company_admin', active: true, companyId: s.companyId });
  for (const a of ['getMailSettings', 'saveMailSettings', 'testMail']) await assert.rejects(s.as('c')(a, {}), /role/);
});
