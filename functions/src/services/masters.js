'use strict';
// Plants, users, KPI master, custom periods, company and workflow settings.
const { COL, ROLES, CATEGORIES, STATUS } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const { compile } = require('../core/formula');
const c = require('./common');
const { notify } = require('./notify');

/* ---------- Plants ---------- */
async function savePlant(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const existing = d.id ? await ctx.store.get(COL.plants, d.id) : null;
  if (d.id && !existing) throw u.notFound('Plant not found.');
  const code = u.slug(u.str(d.code, 'Plant code', { max: 20 }));
  const plant = {
    code, name: u.str(d.name, 'Plant name'), location: u.str(d.location, 'Location'),
    headName: u.str(d.headName, 'Plant head', { required: false }),
    active: d.active !== false, isDemo: existing ? !!existing.isDemo : !!d.isDemo,
    createdAt: existing?.createdAt || ctx.now().toISOString(),
  };
  const same = await ctx.store.query(COL.plants, { code });
  if (same.some((p) => p.id !== d.id)) throw u.bad(`Plant code ${code} is already in use.`);
  const id = d.id || `PLT-${u.newId().slice(0, 10).toUpperCase()}`;
  await ctx.store.set(COL.plants, id, plant);
  await c.audit(ctx, existing ? 'PLANT_UPDATE' : 'PLANT_CREATE', { plantId: id, recordId: id, previous: existing, next: plant });
  return { id };
}

async function listPlants(ctx) {
  const vis = c.visiblePlants(ctx.user);
  return (await ctx.store.query(COL.plants)).filter((p) => !vis || vis.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- Users ---------- */
const PLANT_ADMIN_MAY_GRANT = [ROLES.MAKER, ROLES.CHECKER];

function cleanUser(d) {
  const roles = [...new Set([].concat(d.roles || []).filter(Boolean))];
  if (!roles.length) throw u.bad('Select at least one role.');
  roles.forEach((r) => u.oneOf(r, Object.values(ROLES), 'Role'));
  // The Developer has every Super Admin function; the extra role only protects the account.
  if (roles.includes(ROLES.DEV) && !roles.includes(ROLES.SUPER)) roles.unshift(ROLES.SUPER);
  if (roles.includes(ROLES.SUPER) && roles.some((r) => r !== ROLES.SUPER && r !== ROLES.DEV)) throw u.bad('Super Admin cannot be combined with other roles.');
  return {
    employeeId: u.str(d.employeeId, 'Employee ID', { max: 40 }), name: u.str(d.name, 'Employee name'),
    email: u.email(d.email), department: u.str(d.department, 'Department', { required: false }),
    designation: u.str(d.designation, 'Designation', { required: false }),
    reportingManager: u.str(d.reportingManager, 'Reporting manager', { required: false }),
    roles, plantIds: [...new Set([].concat(d.plantIds || []).filter(Boolean))], active: d.active !== false,
  };
}

// Plant Admins may only manage Maker/Checker accounts inside their own plants.
function checkUserScope(actor, target, current = target) {
  if (current.roles.includes(ROLES.DEV) && !c.has(actor, ROLES.DEV)) throw u.denied('This account is protected. Only its owner can change it.');
  if (c.isSuper(actor)) return;
  if (!c.has(actor, ROLES.PLANT)) throw u.denied();
  if (target.roles.some((r) => !PLANT_ADMIN_MAY_GRANT.includes(r))) throw u.denied('Plant Admins can manage only Maker and Checker accounts.');
  if (!target.plantIds.length || target.plantIds.some((p) => !actor.plantIds.includes(p))) throw u.denied('That user is outside your plants.');
}

const notSent = (status) => (status === 'suppressed'
  ? 'Email sending is switched off (EMAIL_MODE=off).'
  : 'Gmail did not accept it. Check GMAIL_USER and the App Password.');

async function sendSetPassword(ctx, user, kind) {
  const link = await ctx.auth.resetLink(user.email);
  const map = {
    created: ['Your ESG account has been created', 'An account has been created for you.', 'Set your password, then sign in.'],
    reset: ['Password reset', 'A password reset was requested for your account.', 'Set a new password. Ignore this mail if you did not ask for it.'],
  };
  const [subject, intro, action] = map[kind];
  return notify(ctx, { eventKey: `${kind}:${user.id}:${ctx.now().toISOString().slice(0, 16)}`, user, subject, intro, action, link, button: 'Set password', secret: true,
    rows: [['Login email', user.email], ['Application', ctx.config.appUrl]] });
}

async function saveUser(ctx, d) {
  const existing = d.id ? await ctx.store.get(COL.users, d.id) : null;
  if (d.id && !existing) throw u.notFound('User not found.');
  if (existing) checkUserScope(ctx.user, existing);
  const user = cleanUser(d);
  checkUserScope(ctx.user, user, existing || { roles: [] });
  if (existing && existing.email !== user.email && !c.isSuper(ctx.user)) throw u.denied('Only the Super Admin can change a login email.');
  const plants = c.byId(await ctx.store.query(COL.plants));
  user.plantIds.forEach((p) => { if (!plants.has(p)) throw u.bad('Unknown plant selected.'); });
  if (user.roles.some((r) => [ROLES.MAKER, ROLES.CHECKER, ROLES.PLANT].includes(r)) && !user.plantIds.length) throw u.bad('Map at least one plant for this role.');
  user.isDemo = existing ? !!existing.isDemo : !!d.isDemo;
  if (user.plantIds.some((p) => !!plants.get(p).isDemo !== user.isDemo)) throw u.bad('Demo users use demo plants only, and genuine users use genuine plants only.');

  const all = await ctx.store.query(COL.users);
  if (all.some((x) => x.id !== d.id && x.email === user.email)) throw u.bad(`Email ${user.email} is already in use.`);
  if (all.some((x) => x.id !== d.id && x.employeeId.toLowerCase() === user.employeeId.toLowerCase())) throw u.bad(`Employee ID ${user.employeeId} is already in use.`);
  if (user.roles.includes(ROLES.DEV)) {
    // One account only. While there is none, a Super Admin may create it; afterwards only the Developer holds it.
    if (!c.isSuper(ctx.user)) throw u.denied();
    if (user.isDemo) throw u.bad('A demo account cannot be the Developer.');
    if (all.some((x) => x.id !== d.id && x.roles.includes(ROLES.DEV))) {
      if (!c.has(ctx.user, ROLES.DEV)) throw u.denied();
      throw u.bad('There is already a Developer account.');
    }
  }
  if (existing?.roles.includes(ROLES.DEV) && (!user.active || !user.roles.includes(ROLES.DEV))) throw u.bad('The Developer account cannot be deactivated or lose the Developer role.');
  if (existing && existing.roles.includes(ROLES.SUPER) && (!user.active || !user.roles.includes(ROLES.SUPER))) {
    if (existing.id === ctx.user.id) throw u.bad('You cannot remove your own Super Admin access.');
    if (all.filter((x) => x.active && x.roles.includes(ROLES.SUPER)).length < 2) throw u.bad('At least one active Super Admin is required.');
  }

  let id = d.id;
  if (!existing) {
    id = await ctx.auth.createUser({ email: user.email, password: user.isDemo && c.isSuper(ctx.user) ? d.password : undefined, disabled: !user.active });
  } else {
    await ctx.auth.updateUser(id, { email: user.email, disabled: !user.active });
    if (!user.active || user.roles.join() !== existing.roles.join()) await ctx.auth.revoke(id);
  }
  const record = { ...user, createdAt: existing?.createdAt || ctx.now().toISOString() };
  await ctx.store.set(COL.users, id, record);
  await c.audit(ctx, existing ? 'USER_UPDATE' : 'USER_CREATE', { recordId: id, previous: existing, next: record });
  let mailStatus;
  if (!existing && !user.isDemo && user.active) mailStatus = await sendSetPassword(ctx, { ...record, id }, 'created');
  if (existing && !existing.active && user.active) {
    await notify(ctx, { eventKey: `activated:${id}:${ctx.now().toISOString()}`, user: { ...record, id }, subject: 'Your account is active', intro: 'Your ESG account has been activated.', action: 'Sign in to continue.' });
  }
  let warning = mailStatus && mailStatus !== 'sent' ? `User saved, but the set-password email was NOT sent. ${notSent(mailStatus)}` : undefined;
  if (existing && existing.active && !user.active) {
    const open = (await ctx.store.query(COL.submissions)).filter((s) => (s.makerId === id || s.checkerId === id) && s.status !== STATUS.APPROVED);
    if (open.length) warning = `${open.length} open KPI assignment(s) still point to this user. Reassign them under KPI Assignment.`;
  }
  return { id, warning };
}

async function listUsers(ctx) {
  c.requireRole(ctx, ROLES.SUPER, ROLES.PLANT);
  const all = await ctx.store.query(COL.users);
  const mine = c.isSuper(ctx.user) ? all : all.filter((x) => x.plantIds.some((p) => ctx.user.plantIds.includes(p)) && !x.roles.includes(ROLES.SUPER));
  const shown = c.has(ctx.user, ROLES.DEV) ? mine
    : mine.map((x) => (x.roles.includes(ROLES.DEV) ? { ...c.hideDeveloper(x), locked: true } : x));
  return shown.sort((a, b) => a.name.localeCompare(b.name));
}

async function adminPasswordReset(ctx, { id }) {
  const user = await ctx.store.get(COL.users, id);
  if (!user) throw u.notFound('User not found.');
  checkUserScope(ctx.user, user);
  if (user.isDemo) throw u.bad('Demo accounts do not receive email.');
  const status = await sendSetPassword(ctx, user, 'reset');
  if (status !== 'sent') throw u.conflict(`Email NOT sent. ${notSent(status)}`);
  await c.audit(ctx, 'PASSWORD_RESET_SENT', { recordId: id });
  return { ok: true };
}

// Public endpoint. Always answers the same way so it cannot be used to discover accounts.
async function forgotPassword(ctx, d) {
  const address = u.email(d.email);
  // Same answer for every address, so this does not reveal which accounts exist.
  if (ctx.config.emailMode === 'off') throw u.conflict('Email sending is switched off. Please ask your administrator.');
  const [user] = await ctx.store.query(COL.users, { email: address });
  if (user && user.active && !user.isDemo) {
    const recent = (await ctx.store.query(COL.notifications, { userId: user.id }))
      .some((n) => n.eventKey.startsWith('reset:') && ctx.now() - new Date(n.createdAt) < 5 * 60e3);
    if (!recent) await sendSetPassword(ctx, user, 'reset');
  }
  return { ok: true };
}

/* ---------- Unit master ---------- */
const DEFAULT_UNITS = ['%', 'Count', 'GJ', 'Headcount', 'Hours', 'INR', 'INR lakh', 'KL', 'L', 'MT', 'Man-hours', 'Nos', 'SCM', 'Text', 'Yes/No', 'kWh', 'kg', 'mg/m3', 'per million man-hours', 'tCO2e'];
const sameUnit = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
// The saved list (or the standard one), plus any unit a KPI already uses. One spelling for each unit.
function unitList(saved, kpis) {
  const out = [];
  for (const unit of [...(saved || DEFAULT_UNITS), ...kpis.map((k) => k.unit)]) if (unit && !out.some((x) => sameUnit(x, unit))) out.push(unit);
  return out.sort((a, b) => a.localeCompare(b));
}
const currentUnits = async (ctx) => unitList((await c.systemSettings(ctx)).units, await ctx.store.query(COL.kpis));
// A unit entered for a KPI must be one from the list; it is stored in the list's spelling.
function pickUnit(units, value, current) {
  if (current && value === current) return current;
  const found = units.find((x) => sameUnit(x, String(value ?? '').trim()));
  if (!found) throw u.bad(`Measurement unit "${value ?? ''}" is not in the Unit Master. The Super Admin can add it under Settings.`);
  return found;
}
async function saveUnits(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const prev = await c.systemSettings(ctx);
  const kpis = await ctx.store.query(COL.kpis);
  let units = unitList(prev.units, kpis);
  if (d.add !== undefined) {
    const unit = u.str(d.add, 'Unit', { max: 40 });
    if (units.some((x) => sameUnit(x, unit))) throw u.bad(`${unit} is already in the list.`);
    units.push(unit);
  } else {
    const unit = u.str(d.remove, 'Unit', { max: 40 });
    const used = kpis.filter((k) => sameUnit(k.unit, unit)).length;
    if (used) throw u.bad(`${unit} is used by ${used} KPI(s), so it cannot be removed.`);
    units = units.filter((x) => x !== unit);
  }
  await ctx.store.set(COL.system, 'main', { ...prev, units });
  await c.audit(ctx, 'SETTINGS_UPDATE', { previous: { units: prev.units || null }, next: { units } });
  return { ok: true };
}
// The Add / Edit KPI window: as saveKpi, but the unit comes from the Unit Master.
async function saveKpiFromForm(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const existing = d.id ? await ctx.store.get(COL.kpis, d.id) : null;
  return saveKpi(ctx, { ...d, unit: pickUnit(await currentUnits(ctx), d.unit, existing?.unit) });
}

/* ---------- KPI master ---------- */
// Pie-chart grouping: [{group, part}]. At most 4 charts per KPI.
const cleanCharts = (v) => [].concat(v || []).filter((x) => x && x.group && x.part).slice(0, 4)
  .map((x) => ({ group: u.str(x.group, 'Chart name', { max: 80 }), part: u.str(x.part, 'Slice name', { max: 60 }) }));
function cleanKpi(d) {
  const valueType = u.oneOf(d.valueType || 'number', ['number', 'percent', 'boolean', 'text'], 'Value type');
  const formula = u.str(d.formula, 'Formula', { required: false, max: 300 });
  let inputs = [].concat(d.inputs || []).filter((i) => i && i.key);
  if (formula) {
    if (!['number', 'percent'].includes(valueType)) throw u.bad('Formulas apply to number or percentage KPIs only.');
    const { vars } = compile(formula);
    inputs = vars.map((k) => ({ key: k, label: inputs.find((i) => i.key === k)?.label || k }));
  } else inputs = [];
  let aggregation = u.oneOf(d.aggregation || (formula ? 'formula' : valueType === 'number' ? 'sum' : valueType === 'percent' ? 'average' : 'last'),
    ['sum', 'average', 'first', 'last', 'formula', 'none'], 'Consolidation method');
  if (aggregation === 'formula' && !formula) throw u.bad('Consolidation by formula needs a formula.');
  if (['boolean', 'text'].includes(valueType) && !['last', 'none'].includes(aggregation)) aggregation = 'last';
  return {
    charts: cleanCharts(d.charts),
    code: u.slug(u.str(d.code, 'KPI code', { max: 30 })), name: u.str(d.name, 'KPI name'),
    category: u.oneOf(d.category, Object.keys(CATEGORIES), 'ESG category'),
    subcategory: u.str(d.subcategory, 'Subcategory', { required: false }),
    description: u.str(d.description, 'Description', { required: false, max: 1000 }),
    unit: u.str(d.unit, 'Measurement unit', { max: 40 }), valueType, formula, inputs, aggregation,
    direction: u.oneOf(d.direction || 'higher', ['higher', 'lower'], 'Better when'),
    frequency: u.oneOf(d.frequency || 'monthly', periods.TYPES, 'Reporting frequency'),
    target: u.num(d.target, 'Target', { required: false }),
    plantIds: [].concat(d.plantIds || []).filter(Boolean), // empty = all plants
    mandatory: d.mandatory !== false, evidenceRequired: !!d.evidenceRequired, active: d.active !== false,
    framework: u.str(d.framework || 'Custom', 'Framework', { max: 40 }),
    brsrRef: u.str(d.brsrRef, 'BRSR reference', { required: false }),
    otherRefs: u.str(d.otherRefs, 'Other framework references', { required: false }),
  };
}

async function saveKpi(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const existing = d.id ? await ctx.store.get(COL.kpis, d.id) : null;
  if (d.id && !existing) throw u.notFound('KPI not found.');
  const kpi = { ...cleanKpi(d), isDemo: existing ? !!existing.isDemo : !!d.isDemo };
  const same = await ctx.store.query(COL.kpis, { code: kpi.code });
  if (same.some((k) => k.id !== d.id)) throw u.bad(`KPI code ${kpi.code} is already in use.`);
  const id = d.id || `KPI-${u.newId().slice(0, 10).toUpperCase()}`;
  if (existing && (existing.valueType !== kpi.valueType || existing.formula !== kpi.formula || existing.unit !== kpi.unit)) {
    if ((await ctx.store.query(COL.submissions, { kpiId: id })).some((s) => s.status !== STATUS.NOT_STARTED)) {
      throw u.bad('Unit, value type and formula cannot change once data exists. Deactivate this KPI and create a new one.');
    }
  }
  await ctx.store.set(COL.kpis, id, kpi);
  await c.audit(ctx, existing ? 'KPI_UPDATE' : 'KPI_CREATE', { recordId: id, previous: existing, next: kpi });
  return { id };
}
const listKpis = async (ctx) => (await ctx.store.query(COL.kpis)).sort((a, b) => a.code.localeCompare(b.code));

/* ---------- Periods and settings ---------- */
async function savePeriod(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const month = (v, l) => { const s = u.str(v, l); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw u.bad(`${l} must be YYYY-MM.`); return s; };
  const p = { name: u.str(d.name, 'Period name'), start: month(d.start, 'Start month'), end: month(d.end, 'End month') };
  if (p.end < p.start) throw u.bad('End month is before start month.');
  const id = `C-${u.newId().slice(0, 8)}`;
  await ctx.store.set(COL.periods, id, p);
  await c.audit(ctx, 'PERIOD_CREATE', { recordId: id, next: p });
  return { id };
}
const listPeriods = (ctx) => ctx.store.query(COL.periods);

async function saveCompany(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const prev = await c.companySettings(ctx);
  const next = { ...prev };
  if (d.name !== undefined) next.name = u.str(d.name, 'Company name');
  if (d.address !== undefined) next.address = u.str(d.address, 'Address', { required: false, max: 500 });
  if (d.email !== undefined) next.email = d.email ? u.email(d.email, 'Corporate email') : '';
  if (d.primaryColor !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(d.primaryColor)) throw u.bad('Theme colour must look like #0b2545.');
    next.primaryColor = d.primaryColor;
  }
  if (d.fiscalYearStart !== undefined) {
    const m = u.num(d.fiscalYearStart, 'Financial year start month');
    if (!Number.isInteger(m) || m < 1 || m > 12) throw u.bad('Financial year start month must be 1 to 12.');
    if (m !== prev.fiscalYearStart && (await ctx.store.query(COL.assignments)).length) throw u.bad('The financial year cannot change while assignments exist.');
    next.fiscalYearStart = m;
  }
  if (d.logo !== undefined) {
    if (d.logo) {
      const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(d.logo);
      const head = m && Buffer.from(m[2].slice(0, 16), 'base64').toString('hex');
      if (!m || !(m[1] === 'png' ? head.startsWith('89504e47') : head.startsWith('ffd8ff'))) throw u.bad('Logo must be a PNG or JPEG image.');
      if (m[2].length > 700000) throw u.bad('Logo must be under 500 KB.');
    }
    next.logo = d.logo;
  }
  delete next.id;
  await ctx.store.set(COL.company, 'main', next);
  await c.audit(ctx, d.logo !== undefined ? 'LOGO_CHANGE' : 'COMPANY_UPDATE', { previous: { ...prev, logo: prev.logo ? '(image)' : '' }, next: { ...next, logo: next.logo ? '(image)' : '' } });
  return { ok: true };
}

async function saveSystem(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const prev = await c.systemSettings(ctx);
  const int = (v, l, min, max) => { const n = u.num(v, l); if (!Number.isInteger(n) || n < min || n > max) throw u.bad(`${l} must be between ${min} and ${max}.`); return n; };
  const next = {
    ...(prev.units ? { units: prev.units } : {}),
    ...(prev.developerApprovalMail ? { developerApprovalMail: true } : {}),
    reminderDaysBefore: int(d.reminderDaysBefore, 'Reminder days before due date', 0, 30),
    overdueEveryDays: int(d.overdueEveryDays, 'Overdue reminder interval', 1, 30),
    maxFileMB: int(d.maxFileMB, 'Maximum file size (MB)', 1, 5),
  };
  await ctx.store.set(COL.system, 'main', next);
  await c.audit(ctx, 'SETTINGS_UPDATE', { previous: prev, next });
  return { ok: true };
}

async function saveDeveloperMail(ctx, d) {
  c.requireRole(ctx, ROLES.DEV);
  const on = d.on === true;
  await ctx.store.set(COL.system, 'main', { ...((await ctx.store.get(COL.system, 'main')) || {}), developerApprovalMail: on });
  await c.audit(ctx, 'DEVELOPER_SETTING', { next: { developerApprovalMail: on } });
  return { on };
}

module.exports = { saveDeveloperMail, savePlant, listPlants, saveUser, listUsers, adminPasswordReset, forgotPassword, saveKpi, listKpis, cleanKpi, savePeriod, listPeriods, saveCompany, saveSystem, unitList, currentUnits, pickUnit, saveUnits, saveKpiFromForm };
