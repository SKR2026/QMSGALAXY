'use strict';
// Single entry point. Authenticates, loads the user's live record, then dispatches.
const { COL, ROLES, STATUS_LABEL, CATEGORIES } = require('./core/constants');
const { AppError, denied, bad } = require('./core/util');
const c = require('./services/common');
const m = require('./services/masters');
const a = require('./services/assignments');
const w = require('./services/workflow');
const q = require('./services/queries');
const imp = require('./services/imports');
const rep = require('./services/reports');
const adm = require('./services/admin');
const del = require('./services/deletions');

const { SUPER, MAKER, CHECKER, MGMT, PLANT } = ROLES;
const ANY = [SUPER, MAKER, CHECKER, MGMT, PLANT];

async function bootstrap(ctx) {
  const [company, system, plants, kpis, periods] = await Promise.all([c.companySettings(ctx), c.systemSettings(ctx), m.listPlants(ctx), m.listKpis(ctx), m.listPeriods(ctx)]);
  const demoExists = (await ctx.store.query(COL.plants, { isDemo: true })).length > 0;
  // Makers and Checkers are sent only the KPIs assigned to them.
  let visible = kpis;
  if (!c.has(ctx.user, SUPER, MGMT, PLANT)) {
    const subs = await ctx.store.query(COL.submissions);
    const mine = new Set(subs.filter((s) => c.canSee(ctx.user, s)).map((s) => s.kpiId));
    visible = kpis.filter((k) => mine.has(k.id));
  }
  return { user: ctx.user, company, system, plants, kpis: visible, periods, demoExists, statusLabels: STATUS_LABEL, categories: CATEGORIES };
}
async function sessionStart(ctx) {
  await c.audit(ctx, 'LOGIN', { recordId: ctx.user.id });
  return { ok: true };
}

const ROUTES = {
  'session.start': [ANY, sessionStart], bootstrap: [ANY, bootstrap],
  'plants.save': [[SUPER], m.savePlant],
  'users.list': [[SUPER, PLANT], m.listUsers], 'users.save': [[SUPER, PLANT], m.saveUser], 'users.reset': [[SUPER, PLANT], m.adminPasswordReset],
  'users.delete': [[SUPER], del.deleteUsers], 'entries.delete': [[SUPER], del.deleteEntries],
  'kpis.save': [[SUPER], m.saveKpi], 'kpis.library': [[SUPER], adm.loadLibrary],
  'periods.save': [[SUPER], m.savePeriod], 'company.save': [[SUPER], m.saveCompany], 'system.save': [[SUPER], m.saveSystem],
  'assignments.create': [[SUPER], a.createAssignments], 'assignments.update': [[SUPER], a.updateAssignment],
  'assignments.reassign': [[SUPER], a.reassignUser], 'assignments.delete': [[SUPER], a.deleteAssignment],
  'entry.save': [[MAKER], w.saveEntry], 'entry.submit': [[MAKER], w.submit],
  'doc.upload': [[MAKER], w.uploadDocument], 'doc.remove': [[MAKER], w.removeDocument], 'doc.download': [ANY, w.downloadDocument],
  'check.decide': [[CHECKER], w.checkerDecision], 'final.decide': [[SUPER], w.adminDecision], 'final.reopen': [[SUPER], w.reopen],
  'rows.list': [ANY, q.rows], 'rows.detail': [ANY, q.detail], dashboard: [ANY, q.dashboard],
  'audit.list': [[SUPER], q.auditTrail], 'notifications.list': [[SUPER], q.notificationLog],
  'import.template': [[SUPER, MAKER], imp.template], 'import.preview': [[SUPER, MAKER], imp.preview],
  'import.commit': [[SUPER, MAKER], imp.commit], 'import.history': [[SUPER, MAKER], imp.history],
  'report.export': [ANY, rep.exportReport],
  'demo.generate': [[SUPER], adm.generateDemo], 'backup.create': [[SUPER], adm.createBackup], 'reset.run': [[SUPER], adm.startFresh],
};

// request: { action, data }, identity: { uid, authTime } | null
async function handle(deps, request, identity) {
  const { action, data } = request || {};
  if (action === 'password.forgot') return m.forgotPassword({ ...deps, user: null }, data || {});
  if (!identity?.uid) throw new AppError('unauthenticated', 'Please sign in.');
  const route = Object.hasOwn(ROUTES, action) ? ROUTES[action] : null;
  if (!route) throw bad('Unknown action.');
  const user = await deps.store.get(COL.users, identity.uid);
  if (!user || !user.active) throw denied('Your account is not active. Contact the Super Admin.');
  const ctx = { ...deps, user: { ...user, id: identity.uid }, authTime: identity.authTime };
  c.requireRole(ctx, ...route[0]);
  return route[1](ctx, data || {});
}

module.exports = { handle, ROUTES };
