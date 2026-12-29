import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, computeExpiry, dueEvent, effectivePolicy, evaluate, todayIn } from '../functions/src/domain.js';
import { appConfig, publicBrand, rateLimiter, validateLicense } from '../functions/src/api.js';
import { runDailyCheck, retryFailed } from '../functions/src/notifications.js';
import { verifyToken } from '../sdk/src/verify.js';
import { findSpot } from '../shared-components/badge.js';
import { toCsv } from '../frontend/src/export.js';
import { setup } from './helpers.js';

const lic = (o) => ({ id: 'l', type: 'annual', startDate: '2026-01-01', expiryDate: '2027-12-25', activatedAt: 'x', ...o });
const at = (iso, o) => evaluate({ license: lic(o), application: {}, company: {}, now: new Date(iso) });

test('expiry dates, including month ends and leap years', () => {
  assert.equal(computeExpiry('annual', '2026-12-25'), '2027-12-24');
  assert.equal(computeExpiry('monthly', '2027-01-31'), '2027-02-28');
  assert.equal(computeExpiry('monthly', '2028-01-31'), '2028-02-29');
  assert.equal(computeExpiry('quarterly', '2027-01-01'), '2027-03-31');
  assert.equal(computeExpiry('trial', '2027-01-01'), '2027-01-14');
  assert.equal(computeExpiry('perpetual', '2027-01-01'), null);
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.throws(() => computeExpiry('custom', '2027-01-01', { customExpiry: '2026-01-01' }));
  assert.throws(() => computeExpiry('annual', '2027-02-30'));
});

test('status follows the date in the licence timezone', () => {
  assert.equal(todayIn('Asia/Kolkata', new Date('2026-12-25T19:00:00Z')), '2026-12-26');
  assert.equal(at('2026-06-01T00:00:00Z').text, 'License Valid Until: 25 Dec 2027');
  assert.equal(at('2027-12-10T06:00:00Z').text, 'License Expires in 15 Days');
  assert.equal(at('2027-12-22T06:00:00Z').level, 'critical');
  assert.equal(at('2027-12-25T06:00:00Z').status, 'expiring_soon');
  assert.equal(at('2027-12-25T19:00:00Z').status, 'expired'); // already the 26th in India
  assert.equal(at('2027-01-01T00:00:00Z', { suspendedAt: 'x' }).status, 'suspended');
  assert.equal(at('2027-01-01T00:00:00Z', { activatedAt: null }).status, 'not_activated');
  assert.equal(at('2099-01-01T00:00:00Z', { type: 'perpetual', expiryDate: null }).status, 'perpetual');
});

test('nothing is enforced until an application is live', () => {
  assert.equal(effectivePolicy({ expiryPolicy: 'full_lock', migrationStage: 'parallel' }, 'expired'), 'warning');
  assert.equal(effectivePolicy({ expiryPolicy: 'full_lock', migrationStage: 'live' }, 'expired'), 'full_lock');
  assert.equal(effectivePolicy({ expiryPolicy: 'full_lock', migrationStage: 'live' }, 'not_activated'), 'warning');
});

test('reminder thresholds, including a missed run', () => {
  const ev = (r, status = 'expiring_soon') => dueEvent({ remainingDays: r, status });
  assert.equal(ev(31, 'active'), null);
  assert.equal(ev(30), 'before_30');
  assert.equal(ev(14), 'before_15');
  assert.equal(ev(0), 'before_0');
  assert.equal(ev(-1, 'expired'), 'after_1');
  assert.equal(ev(-9, 'expired'), 'after_7');
  assert.equal(ev(-1, 'suspended'), null);
});

async function withApp(extra = {}) {
  const s = await setup();
  const r = await s.admin('createApplication', {
    id: 'qms-galaxy', name: 'QMS Galaxy', companyId: s.companyId, url: 'https://qms.example', ownerEmail: 'owner@a.example',
    license: { type: 'custom', startDate: '2026-01-01', expiryDate: '2027-01-09' }, ...extra,
  });
  const call = (o = {}, body = {}) => validateLicense(
    { db: s.db, signingKey: s.signingKey, now: s.ctx.now, ...o.deps },
    { body: { applicationId: 'qms-galaxy', companyId: s.companyId, publicKey: r.publicKey, ...body }, origin: 'https://qms.example', ip: '1', ...o },
  );
  return { ...s, publicKey: r.publicKey, call };
}

test('validation returns a signed response and refuses bad callers', async () => {
  const s = await withApp();
  const ok = await s.call({}, { nonce: 'n1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.remainingDays, 15);
  const p = await verifyToken(ok.body.token, s.verifyKey);
  assert.equal(p.status, 'expiring_soon');
  assert.equal(p.nonce, 'n1');
  const [h, b, sig] = ok.body.token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...p, status: 'active' })).toString('base64url');
  assert.equal(await verifyToken(`${h}.${forged}.${sig}`, s.verifyKey), null);
  assert.ok(b);
  assert.equal((await s.call({ origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.call({}, { publicKey: 'pk_wrong' })).status, 401);
  assert.equal((await s.call({}, { companyId: 'other' })).status, 401);
  assert.equal((await s.call({ secret: 'sk_wrong' })).status, 401);
});

test('server secret works, rotates with a grace period, and can be revoked', async () => {
  const s = await withApp();
  const rotate = async (kind) => (await s.admin('rotateKey', { applicationId: 'qms-galaxy', kind })).value;
  const first = await rotate('secret');
  const second = await rotate('secret');
  assert.equal((await s.call({ secret: first })).status, 200);
  assert.equal((await s.call({ secret: second })).status, 200);
  assert.equal((await s.call({ secret: first, deps: { now: new Date('2027-01-05T00:00:00Z') } })).status, 401);
  await rotate('revoke_secret');
  assert.equal((await s.call({ secret: second })).status, 401);
  assert.ok(!JSON.stringify(s.db.dump('app_integrations')).includes(second));
});

test('rate limit', async () => {
  const s = await withApp();
  const limit = rateLimiter(2);
  const codes = [];
  for (let i = 0; i < 3; i += 1) codes.push((await s.call({ deps: { limit } })).status);
  assert.deepEqual(codes, [200, 200, 429]);
});

test('renew, extend, suspend, reactivate, revoke keep history', async () => {
  const s = await withApp();
  const op = (name, more) => s.admin('licenseAction', { applicationId: 'qms-galaxy', op: name, ...more });
  await op('renew', { type: 'annual' });
  let o = (await s.admin('overview')).applications[0];
  assert.equal(o.license.startDate, '2027-01-10');
  assert.equal(o.state.status, 'active'); // early renewal does not interrupt the running term
  assert.equal(o.state.expiryDate, '2028-01-09');
  await op('extend', { expiryDate: '2028-02-01' });
  await assert.rejects(op('extend', { expiryDate: '2027-02-01' }));
  await op('suspend');
  assert.equal((await s.call()).body.status, 'suspended');
  await op('reactivate');
  await op('revoke');
  await assert.rejects(op('reactivate'), /revoked/);
  const d = await s.admin('appDetail', { applicationId: 'qms-galaxy' });
  assert.equal(d.licenses.length, 2);
  assert.deepEqual(d.history.map((h) => h.action).sort(), ['extend', 'generate', 'reactivate', 'renew', 'revoke', 'suspend']);
  assert.ok(s.db.dump('audit_logs').length >= 7);
});

test('an application is deleted only without an active license, and history stays', async () => {
  const s = await withApp();
  const del = () => s.admin('deleteApplication', { applicationId: 'qms-galaxy' });
  await assert.rejects(del(), /Revoke/);
  await s.admin('licenseAction', { applicationId: 'qms-galaxy', op: 'suspend' });
  await assert.rejects(del(), /Revoke/);
  await s.admin('licenseAction', { applicationId: 'qms-galaxy', op: 'revoke' });
  await del();
  for (const col of ['applications', 'app_integrations', 'licenses']) assert.equal(s.db.dump(col).length, 0, col);
  assert.ok(s.db.dump('license_history').length >= 3);
  assert.ok(s.db.dump('audit_logs').some((a) => a.action === 'application.delete'));
  assert.equal((await s.call()).status, 401);
});

test('roles only see and change what they should', async () => {
  const s = await withApp();
  const { id: other } = await s.admin('saveCompany', { name: 'Company B' });
  await s.admin('createApplication', { id: 'hr-system', name: 'HR', companyId: other });
  await s.admin('saveUser', { email: 'c@a.example', role: 'company_admin', companyId: s.companyId });
  await s.admin('saveUser', { email: 'p@a.example', role: 'app_admin', appIds: 'hr-system' });
  const company = s.as('uid-c@a.example');
  const appAdmin = s.as('uid-p@a.example');
  assert.deepEqual((await company('overview')).applications.map((a) => a.id), ['qms-galaxy']);
  assert.deepEqual((await appAdmin('overview')).applications.map((a) => a.id), ['hr-system']);
  await assert.rejects(company('appDetail', { applicationId: 'hr-system' }), /Not your/);
  for (const a of ['licenseAction', 'generateLicense', 'saveCompany', 'listUsers', 'auditLog', 'rotateKey', 'saveSettings']) {
    await assert.rejects(company(a, {}), /role/, a);
  }
  assert.equal((await company('appDetail', { applicationId: 'qms-galaxy' })).integration, null);
  await assert.rejects(s.as('stranger')('overview'), /No access/);
  await assert.rejects(s.as(undefined)('overview'), /Sign in/);
  await s.admin('saveUser', { email: 'c@a.example', role: 'company_admin', companyId: s.companyId, active: false });
  await assert.rejects(company('overview'), /No access/);
});

test('notifications: no duplicates, failures logged and retried', async () => {
  const s = await withApp();
  s.mailer.fail = true;
  const first = await runDailyCheck(s.db, s.mailer, s.ctx.now);
  assert.deepEqual(first, { queued: 3, sent: 0, failed: 3 }); // company admin, owner, super admin
  s.mailer.fail = false;
  assert.equal((await runDailyCheck(s.db, s.mailer, s.ctx.now)).queued, 0);
  assert.equal(await retryFailed(s.db, s.mailer, s.ctx.now), 0); // back-off not yet elapsed
  assert.equal(await retryFailed(s.db, s.mailer, new Date('2026-12-25T12:00:00Z')), 3);
  assert.equal(s.sent.length, 3);
  assert.match(s.sent[0].text, /License ID: LIC-/);
  assert.equal((await s.admin('sendReminder', { applicationId: 'qms-galaxy' })).sent, 3);
  await assert.rejects(s.admin('sendReminder', { applicationId: 'qms-galaxy' }), /last 5 minutes/);
});

test('badge geometry never returns an overlapping spot', () => {
  const box = { left: 0, right: 400, top: 0, bottom: 60, width: 400, height: 60 };
  const obs = [{ left: 0, right: 100, top: 10, bottom: 50, height: 40 }, { left: 300, right: 400, top: 10, bottom: 50, height: 40 }];
  const spot = findSpot(box, obs, 150);
  assert.ok(spot.left >= 108 && spot.left + 150 <= 292);
  assert.equal(findSpot(box, obs, 200), null);
});

test('CSV export neutralises spreadsheet formulas', () => {
  assert.equal(toCsv(['a'], [['=1+1']]), '"a"\r\n"\'=1+1"');
});

test('one-line config is given only to allowed origins', async () => {
  const s = await withApp();
  const get = (applicationId, origin) => appConfig({ db: s.db, signingKey: s.signingKey }, { applicationId, origin, ip: '1' });
  const ok = await get('qms-galaxy', 'https://qms.example');
  assert.equal(ok.body.publicKey, s.publicKey);
  assert.equal(ok.body.verifyKey.x, s.verifyKey.x);
  assert.ok(!('d' in ok.body.verifyKey)); // never the private part
  assert.equal((await get('qms-galaxy', 'https://evil.example')).status, 403);
  assert.equal((await get('no-such-app', 'https://qms.example')).status, 403);
});

test('branding logo is saved, kept, removed and validated', async () => {
  const { admin } = await setup();
  const base = await admin('getSettings');
  const send = (extra) => admin('saveSettings', { ...base, reminderDays: base.reminderDays.join(','), postExpiryDays: base.postExpiryDays.join(','), renewalInstructions: 'x', ...extra });
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  await send({ brandLogo: logo });
  assert.equal((await admin('me')).logo, logo);
  await send({ brandLogo: undefined });
  assert.equal((await admin('me')).logo, logo);
  await assert.rejects(send({ brandLogo: 'https://example.com/a.png' }));
  await send({ brandLogo: '' });
  assert.equal((await admin('me')).logo, '');
});

test('public branding endpoint returns only the logo', async () => {
  const { db, admin } = await setup();
  const base = await admin('getSettings');
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  await admin('saveSettings', { ...base, reminderDays: base.reminderDays.join(','), postExpiryDays: base.postExpiryDays.join(','), renewalInstructions: 'x', brandLogo: logo });
  assert.deepEqual(await publicBrand({ db }, { ip: 'x' }), { status: 200, body: { brandLogo: logo } });
});
