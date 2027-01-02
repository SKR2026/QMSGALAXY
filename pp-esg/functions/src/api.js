'use strict';
// Single entry point. Authenticates, loads the user's live record, then dispatches.
const { COL, ROLES, STATUS_LABEL, CATEGORIES } = require('./core/constants');
const { AppError, denied, bad } = require('./core/util');
const { forRequest } = require('./core/cache');
const c = require('./services/common');
const m = require('./services/masters');
const a = require('./services/assignments');
const w = require('./services/workflow');
const q = require('./services/queries');
const imp = require('./services/imports');
const rep = require('./services/reports');
const adm = require('./services/admin');
const mailer = require('./services/notify');
const sch = require('./services/schedules');
const del = require('./services/deletions');
const vems = require('./services/vems');
const fac = require('./services/factors');
const brsr = require('./services/brsr');
const inbox = require('./services/inbox');
const ins = require('./services/insights');
const u = require('./core/util');
const calendar = require('./core/periods');

const { SUPER, MAKER, CHECKER, MGMT, PLANT } = ROLES;
const ANY = [SUPER, MAKER, CHECKER, MGMT, PLANT];

async function bootstrap(ctx) {
  const [company, system, plants, kpis, periods] = await Promise.all([c.companySettings(ctx), c.systemSettings(ctx), m.listPlants(ctx), m.listKpis(ctx), m.listPeriods(ctx)]);
  const demoExists = (await ctx.store.query(COL.plants, { isDemo: true })).length > 0;
  // Makers and Checkers are sent only the KPIs assigned to them.
  let visible = kpis;
  if (!c.has(ctx.user, SUPER, MGMT, PLANT)) {
    // Their own records for last year, this year and next year are enough to know their KPIs.
    const year = calendar.fiscalYearOf(u.todayIST(ctx.now()).slice(0, 7), company.fiscalYearStart);
    const own = [year - 1, year, year + 1].flatMap((fiscalYear) => ['makerId', 'checkerId'].map((key) => ctx.store.query(COL.submissions, { [key]: ctx.user.id, fiscalYear })));
    const mine = new Set((await Promise.all(own)).flat().filter((s) => c.canSee(ctx.user, s)).map((s) => s.kpiId));
    visible = kpis.filter((k) => mine.has(k.id));
  }
  return { user: ctx.user, company, system: c.has(ctx.user, ROLES.DEV) ? system : c.hideDeveloper(system), units: m.unitList(system.units, kpis), plants, kpis: visible, periods, demoExists, statusLabels: STATUS_LABEL, categories: CATEGORIES };
}
async function sessionStart(ctx) {
  await c.audit(ctx, 'LOGIN', { recordId: ctx.user.id });
  return { ok: true };
}

const ROUTES = {
  'session.start': [ANY, sessionStart], bootstrap: [ANY, bootstrap],
  'plants.save': [[SUPER], m.savePlant],
  'users.list': [[SUPER, PLANT], m.listUsers], 'users.save': [[SUPER, PLANT], m.saveUser], 'users.reset': [[SUPER, PLANT], m.adminPasswordReset],
  'users.delete': [[SUPER], del.deleteUsers], 'entries.delete': [[SUPER], del.deleteEntries], 'kpis.delete': [[SUPER], del.deleteKpis],
  'assignments.bulkDelete': [[SUPER], del.deleteAssignments], 'factors.bulkDelete': [[SUPER], del.deleteFactors],
  'schedules.create': [[SUPER], sch.createSchedules], 'schedules.list': [[SUPER], sch.listSchedules], 'schedules.stop': [[SUPER], sch.stopSchedule],
  'mail.pending': [[SUPER, ROLES.MAKER, ROLES.CHECKER], mailer.myPending], 'mail.send': [[SUPER, ROLES.MAKER, ROLES.CHECKER], mailer.sendMine],
  'kpis.save': [[SUPER], m.saveKpiFromForm], 'units.save': [[SUPER], m.saveUnits], 'kpis.library': [[SUPER], adm.loadLibrary],
  'vems.status': [[SUPER], vems.status], 'vems.save': [[SUPER], vems.save], 'vems.import': [[SUPER], vems.importMonth],
  'factors.list': [ANY, fac.listFactors], 'factors.save': [[SUPER], fac.saveFactor], 'factors.delete': [[SUPER], fac.deleteFactor],
  'brsr.get': [[SUPER, MGMT, PLANT], brsr.build], 'brsr.export': [[SUPER, MGMT, PLANT], brsr.exportBrsr], 'brsr.save': [[SUPER], brsr.save],
  'inbox.list': [ANY, inbox.list], 'inbox.read': [ANY, inbox.read],
  'periods.save': [[SUPER], m.savePeriod], 'company.save': [[SUPER], m.saveCompany], 'system.save': [[SUPER], m.saveSystem], 'developer.mail': [[ROLES.DEV], m.saveDeveloperMail],
  'assignments.create': [[SUPER], a.createAssignments], 'assignments.update': [[SUPER], a.updateAssignment],
  'assignments.transfer': [[SUPER], a.transferUser], 'assignments.delete': [[SUPER], a.deleteAssignment],
  'entry.save': [[MAKER, SUPER], w.saveEntry], 'entry.submit': [[MAKER, SUPER], w.submit],
  'doc.upload': [[MAKER, SUPER], w.uploadDocument], 'doc.remove': [[MAKER, SUPER], w.removeDocument], 'doc.download': [ANY, w.downloadDocument],
  'entry.approve': [[SUPER], w.approveDirect],
  'check.decide': [[CHECKER, SUPER], w.checkerDecision], 'final.decide': [[SUPER], w.adminDecision], 'final.bulk': [[SUPER], w.adminBulkApprove], 'final.reopen': [[SUPER], w.reopen],
  'unlock.request': [[MAKER], w.requestUnlock], 'unlock.decide': [[SUPER], w.decideUnlock],
  'rows.list': [ANY, q.rows], 'rows.page': [ANY, q.page], 'rows.work': [ANY, q.work],
  'insights.flow': [[SUPER, MGMT, PLANT], ins.flow], 'insights.netzero': [[SUPER, MGMT, PLANT], ins.netZero], 'insights.target': [[SUPER], ins.saveTarget], 'rows.detail': [ANY, q.detail], dashboard: [ANY, q.dashboard],
  'audit.list': [[SUPER], q.auditTrail], 'notifications.list': [[SUPER], q.notificationLog],
  'import.template': [[SUPER, MAKER], imp.template], 'import.preview': [[SUPER, MAKER], imp.preview],
  'import.commit': [[SUPER, MAKER], imp.commit], 'import.history': [[SUPER, MAKER], imp.history],
  'report.export': [ANY, rep.exportReport], 'table.export': [ANY, rep.exportTable],
  'demo.generate': [[SUPER], adm.generateDemo], 'backup.create': [[SUPER], adm.createBackup], 'reset.run': [[SUPER], adm.startFresh],
};

// For the sign-in page, so it needs no login: only what is meant to be shown there.
async function brand(ctx) {
  const { name, logo, primaryColor } = await c.companySettings(ctx);
  return { name, logo, primaryColor };
}

// request: { action, data }, identity: { uid, authTime } | null
async function handle(deps, request, identity) {
  const { action, data } = request || {};
  if (action === 'brand.get') return brand({ ...deps, user: null });
  if (action === 'password.forgot') return m.forgotPassword({ ...deps, user: null }, data || {});
  if (!identity?.uid) throw new AppError('unauthenticated', 'Please sign in.');
  const route = Object.hasOwn(ROUTES, action) ? ROUTES[action] : null;
  if (!route) throw bad('Unknown action.');
  const user = await deps.store.get(COL.users, identity.uid);
  if (!user || !user.active) throw denied('Your account is not active. Contact the Super Admin.');
  const scope = forRequest(deps.store);
  const ctx = { ...deps, store: scope.store, user: { ...user, id: identity.uid }, authTime: identity.authTime };
  c.requireRole(ctx, ...route[0]);
  try {
    return await route[1](ctx, data || {});
  } finally {
    await scope.finish();
  }
}

module.exports = { handle, ROUTES };
