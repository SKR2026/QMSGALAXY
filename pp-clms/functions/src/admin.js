// Every admin read and write goes through here: authorise, validate, apply, audit.
import {
  AppError, LICENSE_TYPES, POLICIES, STAGES, addDays, computeExpiry, evaluate, todayIn,
} from './domain.js';
import * as v from './validate.js';
import { randomKey, sha256 } from './keys.js';
import { getDoc, getSettings, mustGet, rows } from './repo.js';
import { manualReminder } from './notifications.js';
import { mailRecord, parseFrom, readMail, resolveMail } from './mailConfig.js';

export const ROLES = ['super_admin', 'company_admin', 'app_admin'];
const actions = {};
const define = (name, roles, fn) => { actions[name] = { roles, fn }; };
const SUPER = ['super_admin'];
const ANY = ROLES;

export async function runAction(ctx, name, data = {}) {
  if (!ctx.uid) throw new AppError('unauthenticated', 'Sign in required');
  const user = await getDoc(ctx.db, 'users', ctx.uid);
  if (!user || user.active === false || !ROLES.includes(user.role)) throw new AppError('permission-denied', 'No access to CLMS');
  const action = Object.hasOwn(actions, name) ? actions[name] : null;
  if (!action) throw new AppError('invalid-argument', 'Unknown action');
  if (!action.roles.includes(user.role)) throw new AppError('permission-denied', 'Your role cannot do this');
  return action.fn({ ...ctx, user, now: ctx.now || new Date() }, data || {});
}

const stamp = (ctx) => ctx.now.toISOString();
async function audit(ctx, action, target, details = {}) {
  await ctx.db.collection('audit_logs').doc().set({ at: stamp(ctx), by: ctx.uid, byEmail: ctx.user.email, action, target, details });
}
const canSee = (user, app) => user.role === 'super_admin'
  || (user.role === 'company_admin' && app.companyId === user.companyId)
  || (user.role === 'app_admin' && (user.appIds || []).includes(app.id));

async function visibleApps(ctx) {
  const col = ctx.db.collection('applications');
  if (ctx.user.role === 'company_admin') return rows(await col.where('companyId', '==', ctx.user.companyId || '-').get());
  const all = rows(await col.get());
  return all.filter((a) => canSee(ctx.user, a));
}

// ---- reads -----------------------------------------------------------------
define('me', ANY, async ({ db, user }) => ({ email: user.email, role: user.role, name: user.name || '', logo: (await getSettings(db)).brandLogo || '' }));

define('overview', ANY, async (ctx) => {
  const [apps, settings] = await Promise.all([visibleApps(ctx), getSettings(ctx.db)]);
  const companies = rows(await ctx.db.collection('companies').get())
    .filter((c) => ctx.user.role === 'super_admin' || apps.some((a) => a.companyId === c.id) || c.id === ctx.user.companyId);
  const licenses = new Map(rows(await ctx.db.collection('licenses').get()).map((l) => [l.id, l]));
  const ids = new Set(apps.map((a) => a.id));
  const history = rows(await ctx.db.collection('license_history').get()).filter((h) => ids.has(h.applicationId));
  return {
    today: todayIn(settings.timezone, ctx.now),
    companies,
    applications: apps.map((app) => {
      const license = licenses.get(app.currentLicenseId) || null;
      const company = companies.find((c) => c.id === app.companyId);
      return { ...app, companyName: company?.name || '', license, state: evaluate({ license, application: app, company, settings, now: ctx.now }) };
    }),
    renewals: history.filter((h) => h.action === 'renew' || h.action === 'extend').map((h) => ({ at: h.at, applicationId: h.applicationId })),
  };
});

define('appDetail', ANY, async (ctx, { applicationId }) => {
  const app = await mustGet(ctx.db, 'applications', applicationId);
  if (!canSee(ctx.user, app)) throw new AppError('permission-denied', 'Not your application');
  const by = async (col) => rows(await ctx.db.collection(col).where('applicationId', '==', app.id).get());
  const [licenses, history] = await Promise.all([by('licenses'), by('license_history')]);
  let integration = null;
  if (ctx.user.role === 'super_admin') {
    const i = await getDoc(ctx.db, 'app_integrations', app.id);
    if (i) {
      const { secretHash, previousSecretHash, ...safe } = i;
      integration = { ...safe, hasSecret: Boolean(secretHash) };
    }
  }
  const desc = (a, b) => String(b.createdAt || b.at).localeCompare(String(a.createdAt || a.at));
  return { application: app, licenses: licenses.sort(desc), history: history.sort(desc), integration };
});

define('report', ['super_admin', 'company_admin'], async (ctx, { kind }) => {
  const ids = new Set((await visibleApps(ctx)).map((a) => a.id));
  const col = v.oneOf(kind, ['license_history', 'notification_logs'], 'kind');
  const snap = await ctx.db.collection(col).orderBy(col === 'license_history' ? 'at' : 'createdAt', 'desc').limit(2000).get();
  return rows(snap).filter((r) => ids.has(r.applicationId));
});

define('auditLog', SUPER, async (ctx) => rows(await ctx.db.collection('audit_logs').orderBy('at', 'desc').limit(500).get()));
define('listUsers', SUPER, async (ctx) => rows(await ctx.db.collection('users').get()));
define('getSettings', SUPER, async (ctx) => getSettings(ctx.db));

// ---- companies -------------------------------------------------------------
define('saveCompany', SUPER, async (ctx, d) => {
  const doc = {
    name: v.str(d.name, 'Company name'),
    contactEmail: v.email(d.contactEmail, 'Contact email'),
    adminEmails: v.emails(d.adminEmails, 'Admin emails'),
    address: v.str(d.address, 'Address', { required: false, max: 500 }),
    timezone: v.timezone(d.timezone),
    active: d.active !== false,
    updatedAt: stamp(ctx),
  };
  const col = ctx.db.collection('companies');
  let ref;
  if (d.id) {
    await mustGet(ctx.db, 'companies', d.id);
    ref = col.doc(d.id);
    await ref.update(doc);
  } else {
    ref = col.doc();
    await ref.set({ ...doc, createdAt: stamp(ctx) });
  }
  await audit(ctx, d.id ? 'company.update' : 'company.create', ref.id, { name: doc.name, active: doc.active });
  return { id: ref.id };
});

// ---- applications ----------------------------------------------------------
function appFields(d) {
  const logo = v.str(d.logo, 'Logo', { required: false, max: 150000 });
  if (logo && !/^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(logo)) throw new AppError('invalid-argument', 'Logo must be an https URL or a PNG/JPEG/WebP image');
  return {
    name: v.str(d.name, 'Application name'),
    companyId: v.str(d.companyId, 'Company'),
    description: v.str(d.description, 'Description', { required: false, max: 1000 }),
    url: v.url(d.url, 'Application URL'),
    firebaseProjectId: v.str(d.firebaseProjectId, 'Firebase project ID', { required: false }),
    version: v.str(d.version, 'Version', { required: false, max: 40 }),
    logo,
    ownerEmail: v.email(d.ownerEmail, 'Owner email'),
    active: d.active !== false,
    badgeEnabled: d.badgeEnabled !== false,
    expiryPolicy: v.oneOf(d.expiryPolicy, POLICIES, 'Expiry policy', 'warning'),
    migrationStage: v.oneOf(d.migrationStage, STAGES, 'Migration stage', 'registered'),
    badge: {
      slot: v.str(d.badge?.slot, 'Badge slot selector', { required: false }),
      header: v.str(d.badge?.header, 'Header selector', { required: false }),
      align: v.oneOf(d.badge?.align, ['left', 'center', 'right'], 'Alignment', 'right'),
    },
    restrictedSelectors: v.str(d.restrictedSelectors, 'Restricted selectors', { required: false, max: 1000 }),
    notify: {
      enabled: d.notify?.enabled !== false,
      companyAdmin: d.notify?.companyAdmin !== false,
      appOwner: d.notify?.appOwner !== false,
      superAdmin: d.notify?.superAdmin !== false,
      extra: v.emails(d.notify?.extra, 'Other recipients'),
    },
  };
}

define('createApplication', SUPER, async (ctx, d) => {
  const id = v.str(d.id, 'Application ID', { max: 60 });
  if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(id)) throw new AppError('invalid-argument', 'Application ID: 3-60 lowercase letters, digits or hyphens');
  const fields = appFields({ ...d, migrationStage: 'registered' });
  await mustGet(ctx.db, 'companies', fields.companyId);
  // Validate the optional first license before anything is written.
  const license = d.license?.type ? await buildLicense(ctx, { id, companyId: fields.companyId }, d.license) : null;
  const publicKey = randomKey('pk', 18);
  const ref = ctx.db.collection('applications').doc(id);
  await ctx.db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw new AppError('already-exists', 'That Application ID is already registered');
    tx.create(ref, { ...fields, currentLicenseId: null, createdAt: stamp(ctx) });
    tx.set(ctx.db.collection('app_integrations').doc(id), { publicKey, allowedOrigins: fields.url ? [new URL(fields.url).origin] : [], createdAt: stamp(ctx) });
  });
  await audit(ctx, 'application.create', id, { name: fields.name });
  if (license) await storeLicense(ctx, ref, license, 'generate');
  return { id, publicKey };
});

define('updateApplication', SUPER, async (ctx, d) => {
  const before = await mustGet(ctx.db, 'applications', d.id);
  const fields = appFields({ ...before, ...d });
  await mustGet(ctx.db, 'companies', fields.companyId);
  await ctx.db.collection('applications').doc(before.id).update({ ...fields, updatedAt: stamp(ctx) });
  if (fields.companyId !== before.companyId && before.currentLicenseId) {
    await ctx.db.collection('licenses').doc(before.currentLicenseId).update({ companyId: fields.companyId });
  }
  const changed = Object.fromEntries(Object.keys(fields)
    .filter((k) => k !== 'logo' && JSON.stringify(fields[k]) !== JSON.stringify(before[k]))
    .map((k) => [k, { from: before[k] ?? null, to: fields[k] }]));
  await audit(ctx, 'application.update', before.id, changed);
  return { id: before.id };
});

// An application can be deleted only when nothing is licensed under it any more.
// License history and the audit log are kept as the record of what happened.
define('deleteApplication', SUPER, async (ctx, { applicationId }) => {
  const app = await mustGet(ctx.db, 'applications', applicationId);
  const byApp = async (col) => rows(await ctx.db.collection(col).where('applicationId', '==', app.id).get());
  const [licenses, notices, settings] = await Promise.all([byApp('licenses'), byApp('notification_logs'), getSettings(ctx.db)]);
  const company = await getDoc(ctx.db, 'companies', app.companyId);
  const ref = ctx.db.collection('applications').doc(app.id);
  await ctx.db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    if (!fresh) throw new AppError('not-found', 'Already deleted');
    const license = fresh.currentLicenseId ? (await tx.get(ctx.db.collection('licenses').doc(fresh.currentLicenseId))).data() : null;
    if (license && !license.revokedAt && evaluate({ license, application: fresh, company, settings, now: ctx.now }).status !== 'expired') {
      throw new AppError('failed-precondition', 'Revoke the current license before deleting this application');
    }
    tx.delete(ref);
    tx.delete(ctx.db.collection('app_integrations').doc(app.id));
    licenses.forEach((l) => tx.delete(ctx.db.collection('licenses').doc(l.id)));
    // Unsent reminders must not go out for an application that no longer exists.
    notices.filter((n) => n.status !== 'sent').forEach((n) => tx.delete(ctx.db.collection('notification_logs').doc(n.id)));
  });
  await audit(ctx, 'application.delete', app.id, { name: app.name, companyId: app.companyId, licenses: licenses.map((l) => l.key) });
  return { id: app.id };
});

define('setOrigins', SUPER, async (ctx, { applicationId, origins }) => {
  await mustGet(ctx.db, 'applications', applicationId);
  const list = String(origins || '').split(/[,\s]+/).filter(Boolean).map((o) => new URL(v.url(o, 'Origin')).origin).slice(0, 20);
  await ctx.db.collection('app_integrations').doc(applicationId).update({ allowedOrigins: list });
  await audit(ctx, 'integration.origins', applicationId, { origins: list });
  return { origins: list };
});

define('rotateKey', SUPER, async (ctx, { applicationId, kind }) => {
  await mustGet(ctx.db, 'applications', applicationId);
  const ref = ctx.db.collection('app_integrations').doc(applicationId);
  const current = await getDoc(ctx.db, 'app_integrations', applicationId);
  v.oneOf(kind, ['public', 'secret', 'revoke_secret'], 'kind');
  let value = null;
  if (kind === 'public') {
    value = randomKey('pk', 18);
    await ref.update({ publicKey: value });
  } else if (kind === 'secret') {
    value = randomKey('sk', 32);
    // The old secret keeps working for 7 days so apps can switch without downtime.
    await ref.update({
      secretHash: sha256(value),
      previousSecretHash: current.secretHash || null,
      previousSecretUntil: new Date(ctx.now.getTime() + 7 * 86400000).toISOString(),
    });
  } else {
    await ref.update({ secretHash: null, previousSecretHash: null });
  }
  await audit(ctx, `integration.rotate_${kind}`, applicationId);
  return { value };
});

// ---- licenses --------------------------------------------------------------
async function buildLicense(ctx, app, d) {
  const settings = await getSettings(ctx.db);
  const type = v.oneOf(d.type, LICENSE_TYPES, 'License type');
  const startDate = d.startDate ? v.date(d.startDate, 'Start date') : todayIn(settings.timezone, ctx.now);
  return {
    applicationId: app.id,
    companyId: app.companyId,
    key: `LIC-${randomKey('x', 9).slice(2).toUpperCase()}`,
    type,
    startDate,
    validFrom: startDate,
    expiryDate: computeExpiry(type, startDate, { customExpiry: d.expiryDate, trialDays: settings.trialDays }),
    activatedAt: d.activate === false ? null : stamp(ctx),
    suspendedAt: null,
    revokedAt: null,
    createdAt: stamp(ctx),
    createdBy: ctx.uid,
  };
}

const snapshot = (l) => (l ? {
  type: l.type, startDate: l.startDate, expiryDate: l.expiryDate,
  activatedAt: l.activatedAt, suspendedAt: l.suspendedAt, revokedAt: l.revokedAt,
} : null);

function historyEntry(ctx, license, licenseId, action, before, note) {
  return {
    at: stamp(ctx), by: ctx.user.email, action, note: note || '', licenseId,
    applicationId: license.applicationId, companyId: license.companyId,
    before: snapshot(before), after: snapshot(license),
  };
}

// Make `license` the application's current one, superseding the old one, atomically.
async function storeLicense(ctx, appRef, license, action, { expectedCurrent, note } = {}) {
  const ref = ctx.db.collection('licenses').doc();
  await ctx.db.runTransaction(async (tx) => {
    const app = (await tx.get(appRef)).data();
    if (expectedCurrent !== undefined && app.currentLicenseId !== expectedCurrent) {
      throw new AppError('aborted', 'The license changed while you were editing. Reload and retry.');
    }
    const oldRef = app.currentLicenseId ? ctx.db.collection('licenses').doc(app.currentLicenseId) : null;
    const old = oldRef ? (await tx.get(oldRef)).data() : null;
    if (oldRef) tx.update(oldRef, { supersededAt: stamp(ctx), supersededBy: ref.id });
    tx.create(ref, license);
    tx.update(appRef, { currentLicenseId: ref.id });
    tx.set(ctx.db.collection('license_history').doc(), historyEntry(ctx, license, ref.id, action, old, note));
  });
  await audit(ctx, `license.${action}`, license.applicationId, { licenseId: ref.id, expiryDate: license.expiryDate });
  return ref.id;
}

define('generateLicense', SUPER, async (ctx, d) => {
  const app = await mustGet(ctx.db, 'applications', d.applicationId);
  const license = await buildLicense(ctx, app, d);
  const id = await storeLicense(ctx, ctx.db.collection('applications').doc(app.id), license, 'generate', { note: v.str(d.note, 'Note', { required: false, max: 500 }) });
  return { id };
});

define('licenseAction', SUPER, async (ctx, d) => {
  const app = await mustGet(ctx.db, 'applications', d.applicationId);
  if (!app.currentLicenseId) throw new AppError('failed-precondition', 'This application has no license yet');
  const current = await mustGet(ctx.db, 'licenses', app.currentLicenseId);
  const op = v.oneOf(d.op, ['activate', 'renew', 'extend', 'suspend', 'revoke', 'reactivate'], 'op');
  const note = v.str(d.note, 'Note', { required: false, max: 500 });
  if (current.revokedAt) throw new AppError('failed-precondition', 'A revoked license cannot change. Generate a new one.');

  if (op === 'renew') {
    if (current.type === 'perpetual') throw new AppError('failed-precondition', 'Perpetual licenses are not renewed');
    const settings = await getSettings(ctx.db);
    const today = todayIn(settings.timezone, ctx.now);
    const contiguous = current.expiryDate >= today;
    const startDate = contiguous ? addDays(current.expiryDate, 1) : today;
    const next = await buildLicense(ctx, app, { type: d.type || current.type, startDate, expiryDate: d.expiryDate });
    // An early renewal must not interrupt the term that is still running.
    if (contiguous) next.validFrom = current.validFrom || current.startDate;
    next.suspendedAt = current.suspendedAt;
    next.activatedAt = current.activatedAt || stamp(ctx);
    return { id: await storeLicense(ctx, ctx.db.collection('applications').doc(app.id), next, 'renew', { expectedCurrent: current.id, note }) };
  }

  const patch = {};
  if (op === 'activate') {
    if (current.activatedAt) throw new AppError('failed-precondition', 'Already activated');
    patch.activatedAt = stamp(ctx);
  } else if (op === 'extend') {
    const expiry = v.date(d.expiryDate, 'New expiry date');
    if (current.type === 'perpetual' || expiry <= current.expiryDate) throw new AppError('invalid-argument', 'New expiry must be later than the current one');
    patch.expiryDate = expiry;
  } else if (op === 'suspend') {
    if (current.suspendedAt) throw new AppError('failed-precondition', 'Already suspended');
    patch.suspendedAt = stamp(ctx);
  } else if (op === 'reactivate') {
    if (!current.suspendedAt) throw new AppError('failed-precondition', 'Only a suspended license can be reactivated');
    patch.suspendedAt = null;
  } else patch.revokedAt = stamp(ctx);

  const ref = ctx.db.collection('licenses').doc(current.id);
  await ctx.db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    if (fresh.supersededAt || fresh.revokedAt) throw new AppError('aborted', 'The license changed. Reload and retry.');
    tx.update(ref, patch);
    tx.set(ctx.db.collection('license_history').doc(), historyEntry(ctx, { ...fresh, ...patch }, current.id, op, fresh, note));
  });
  await audit(ctx, `license.${op}`, app.id, { licenseId: current.id, ...patch });
  return { id: current.id };
});

// ---- users, settings, reminders ---------------------------------------------
define('saveUser', SUPER, async (ctx, d) => {
  const email = v.email(d.email, 'Email', true);
  const role = v.oneOf(d.role, ROLES, 'Role');
  const doc = {
    email, role,
    name: v.str(d.name, 'Name', { required: false }),
    companyId: role === 'company_admin' ? v.str(d.companyId, 'Company') : null,
    appIds: role === 'app_admin' ? String(d.appIds || '').split(/[,\s]+/).filter(Boolean) : [],
    active: d.active !== false,
  };
  if (role === 'app_admin' && !doc.appIds.length) throw new AppError('invalid-argument', 'List at least one Application ID');
  const existing = rows(await ctx.db.collection('users').where('email', '==', email).get())[0];
  if (existing?.id === ctx.uid && (!doc.active || role !== 'super_admin')) throw new AppError('failed-precondition', 'You cannot remove your own Super Admin access');
  const uid = existing?.id || (await ctx.identity.ensureUser(email));
  await ctx.db.collection('users').doc(uid).set({ ...doc, updatedAt: stamp(ctx) }, { merge: true });
  await ctx.identity.setDisabled(uid, !doc.active);
  await audit(ctx, existing ? 'user.update' : 'user.create', uid, { email, role, active: doc.active });
  return { id: uid };
});

define('saveSettings', SUPER, async (ctx, d) => {
  const whole = (x, name, min, max) => {
    const n = Number(x);
    if (!Number.isInteger(n) || n < min || n > max) throw new AppError('invalid-argument', `${name} must be ${min}-${max}`);
    return n;
  };
  const doc = {
    timezone: v.timezone(d.timezone) || 'Asia/Kolkata',
    warningDays: whole(d.warningDays, 'Warning days', 1, 365),
    criticalDays: whole(d.criticalDays, 'Critical days', 0, 365),
    trialDays: whole(d.trialDays, 'Trial days', 1, 365),
    reminderDays: v.dayList(d.reminderDays, 'Reminder days', 0),
    postExpiryDays: v.dayList(d.postExpiryDays, 'Post-expiry days', 1),
    renewalInstructions: v.str(d.renewalInstructions, 'Renewal instructions', { max: 1000 }),
  };
  if (doc.criticalDays > doc.warningDays) throw new AppError('invalid-argument', 'Critical days cannot exceed warning days');
  // A request without brandLogo keeps the saved logo; an empty string removes it.
  doc.brandLogo = d.brandLogo === undefined ? (await getSettings(ctx.db)).brandLogo || '' : v.str(d.brandLogo, 'Branding logo', { required: false, max: 150000 });
  if (doc.brandLogo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(doc.brandLogo)) throw new AppError('invalid-argument', 'Branding logo must be a PNG, JPEG or WebP image');
  await ctx.db.collection('system_settings').doc('global').set(doc);
  await audit(ctx, 'settings.update', 'global', { ...doc, brandLogo: doc.brandLogo ? '(image)' : '' });
  return doc;
});

// ---- email sender ------------------------------------------------------------
define('getMailSettings', SUPER, async (ctx) => {
  const saved = await readMail(ctx.db);
  const base = parseFrom(ctx.mailDefaults?.from, ctx.mailDefaults?.user);
  return {
    fromName: saved.fromName || '', user: saved.user || '', host: saved.host || '', port: saved.port || 465,
    hasPassword: Boolean(saved.pass), defaultName: base.name, defaultAddress: base.address,
  };
});

define('saveMailSettings', SUPER, async (ctx, d) => {
  const current = await readMail(ctx.db);
  const record = mailRecord(d, current);
  await ctx.db.collection('mail_settings').doc('sender').set({ ...record, updatedAt: stamp(ctx), updatedBy: ctx.uid });
  // The password itself is never logged.
  await audit(ctx, 'settings.email', 'sender', {
    fromName: record.fromName, user: record.user, host: record.host, port: record.port, passwordChanged: record.pass !== (current.pass || ''),
  });
  return { saved: true };
});

// Tries the values on screen, before they are saved. Goes only to the signed-in Super Admin.
define('testMail', SUPER, async (ctx, d) => {
  const record = mailRecord(d, await readMail(ctx.db));
  const config = resolveMail(record, ctx.mailDefaults);
  try {
    await ctx.createMailer(config).send({
      to: ctx.user.email, subject: '[CLMS] Test email',
      text: 'This is a test email from CLMS. If you received it, the sender settings work.',
    });
  } catch (e) {
    await audit(ctx, 'notification.test', 'sender', { from: config.from.address, ok: false });
    throw new AppError('failed-precondition', `Test email failed: ${String(e.message).slice(0, 200)}`);
  }
  await audit(ctx, 'notification.test', 'sender', { from: config.from.address, ok: true });
  return { to: ctx.user.email };
});

define('sendReminder', SUPER, async (ctx, { applicationId }) => {
  const app = await mustGet(ctx.db, 'applications', applicationId);
  const result = await manualReminder(ctx.db, ctx.mailer, app, ctx.now);
  await audit(ctx, 'notification.manual', app.id, result);
  return result;
});
