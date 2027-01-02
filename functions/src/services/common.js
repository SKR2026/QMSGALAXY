'use strict';
const { COL, ROLES } = require('../core/constants');
const { denied, newId } = require('../core/util');

// Audit records are only ever created, never updated or deleted, by application code.
function auditRecord(ctx, action, fields = {}) {
  const id = `${ctx.now().toISOString().replace(/[^0-9]/g, '')}-${newId().slice(0, 8)}`;
  return [id, {
    userId: ctx.user?.id || 'system', userName: ctx.user?.name || 'System', role: ctx.user?.roles?.join(',') || 'system',
    plantId: fields.plantId || null, action, recordId: fields.recordId || null,
    previous: fields.previous ?? null, next: fields.next ?? null, remarks: fields.remarks || '',
    timestamp: ctx.now().toISOString(),
  }];
}
const audit = (ctx, action, fields) => ctx.store.create(COL.audit, ...auditRecord(ctx, action, fields));
const auditTx = (ctx, tx, action, fields) => tx.create(COL.audit, ...auditRecord(ctx, action, fields));

const has = (user, ...roles) => roles.some((r) => user.roles.includes(r));
const isSuper = (u) => has(u, ROLES.SUPER);

// Plants whose data this user may look at. null = all plants.
function visiblePlants(user) {
  if (has(user, ROLES.SUPER, ROLES.MGMT)) return null;
  return new Set(user.plantIds || []);
}

// Row-level rule: who may open one submission.
function canSee(user, s) {
  if (has(user, ROLES.SUPER, ROLES.MGMT)) return true;
  if (!(user.plantIds || []).includes(s.plantId)) return false;
  if (has(user, ROLES.PLANT)) return true;
  if (has(user, ROLES.MAKER) && s.makerId === user.id) return true;
  return has(user, ROLES.CHECKER) && s.checkerId === user.id;
}

// Management-only access: figures and evidence stay hidden until final approval.
function restricted(user, s) {
  if (!has(user, ROLES.MGMT) || isSuper(user) || s.status === 'APPROVED') return false;
  const involved = s.makerId === user.id || s.checkerId === user.id || (has(user, ROLES.PLANT) && (user.plantIds || []).includes(s.plantId));
  return !involved;
}

function requireRole(ctx, ...roles) {
  if (!has(ctx.user, ...roles)) throw denied();
}

async function companySettings(ctx) {
  return {
    name: 'Your Company', address: '', email: '', logo: '', primaryColor: '#0b2545', fiscalYearStart: 4,
    ...((await ctx.store.get(COL.company, 'main')) || {}),
  };
}
async function systemSettings(ctx) {
  return {
    reminderDaysBefore: 3, overdueEveryDays: 3, maxFileMB: 5,
    ...((await ctx.store.get(COL.system, 'main')) || {}),
  };
}

// The Developer role is known only to the Developer: everyone else sees an ordinary Super Admin.
function hideDeveloper(value) {
  if (Array.isArray(value)) return value.filter((x) => x !== ROLES.DEV).map(hideDeveloper);
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'developerApprovalMail').map(([k, v]) => [k,
    k === 'role' && typeof v === 'string' ? v.split(',').filter((r) => r !== ROLES.DEV).join(',') : hideDeveloper(v)]));
}

const byId = (rows) => new Map(rows.map((r) => [r.id, r]));

module.exports = { audit, auditTx, has, isSuper, visiblePlants, canSee, restricted, requireRole, companySettings, systemSettings, byId, hideDeveloper };
