import { DEFAULT_DEPARTMENTS } from '../../shared/constants.js';
import { isEmail } from '../../shared/frm.js';
import { audit, denied, diff, getDoc, getProfile, invalid, need, nowIso, queryAll, requirePerm, str, strip } from '../core.js';

const SCHEMA = {
  departments: { fields: { code: (v) => str(v, 10).toUpperCase(), name: (v) => str(v, 100), headUserId: (v) => v || null }, req: ['code', 'name'] },
  employees: { fields: { name: (v) => str(v, 100), deptId: (v) => v || null, deptCode: (v) => str(v, 10).toUpperCase(), email: (v) => { const e = str(v, 200).toLowerCase(); if (e && !isEmail(e)) invalid('Employee e-mail is invalid'); return e; }, designation: (v) => str(v, 100), inFrm: (v) => !!v, userId: (v) => v || null }, req: ['name'] },
  customers: { fields: { name: (v) => str(v, 100), code: (v) => str(v, 20) }, req: ['name'] },
  products: { fields: { name: (v) => str(v, 100), code: (v) => str(v, 30), customerId: (v) => v || null }, req: ['name'] },
};

export async function saveMaster(ctx, d) {
  need(d, ['col']);
  if (d.col === 'plants') return savePlant(ctx, d);
  const sc = SCHEMA[d.col]; if (!sc) invalid('Unknown master');
  need(d, ['plantId']);
  const p = await requirePerm(ctx, 'master.data', d.plantId);
  await getDoc(ctx, 'plants', d.plantId, 'Plant');
  const data = d.data || {};
  const clean = {};
  for (const [k, fn] of Object.entries(sc.fields)) if (data[k] !== undefined) clean[k] = fn(data[k]);
  if (data.active !== undefined) clean.active = !!data.active;
  const existing = d.id ? await getDoc(ctx, d.col, d.id, d.col) : null;
  if (existing && existing.plantId !== d.plantId) denied();
  for (const k of sc.req) if (!existing || clean[k] !== undefined) if (!clean[k]) invalid(`'${k}' is required`);
  if (d.col === 'departments' && clean.code) {
    const dup = (await queryAll(ctx, 'departments', [['plantId', '==', d.plantId], ['code', '==', clean.code]])).filter((x) => x.id !== existing?.id);
    if (dup.length) invalid(`Department code ${clean.code} already exists in this plant`);
  }
  if (d.col === 'employees' && clean.deptId) { const dept = await getDoc(ctx, 'departments', clean.deptId, 'Department'); if (dept.plantId !== d.plantId) invalid('Department belongs to another plant'); clean.deptCode = dept.code; }
  const ref = existing ? ctx.db.collection(d.col).doc(existing.id) : ctx.db.collection(d.col).doc();
  if (existing) await ref.update({ ...clean, updatedAt: nowIso(ctx) });
  else await ref.set(strip({ inFrm: d.col === 'employees' ? true : undefined, active: true, ...clean, plantId: d.plantId, createdAt: nowIso(ctx), updatedAt: nowIso(ctx), createdBy: p.uid }));
  await audit(ctx, { plantId: d.plantId, entity: d.col, entityId: ref.id, action: existing ? 'update' : 'create', changes: existing ? diff(existing, clean, Object.keys(clean)) : { name: { from: null, to: clean.name || clean.code } } });
  return { id: ref.id };
}

async function savePlant(ctx, d) {
  const p = await requirePerm(ctx, 'master.plants');
  const x = d.data || {};
  const code = str(x.code, 6).toUpperCase(); const name = str(x.name, 100);
  const existing = d.id ? await getDoc(ctx, 'plants', d.id, 'Plant') : null;
  if (!existing && (!code || !name)) invalid('Plant code and name are required');
  if (existing && x.active === false && existing.active !== false) {
    const open = await queryAll(ctx, 'frm_concerns', [['plantId', '==', existing.id], ['status', '==', 'open']], { limit: 1 });
    if (open.length) invalid('Cannot deactivate a plant that still has open concerns');
  }
  if (!existing) {
    const dup = await queryAll(ctx, 'plants', [['code', '==', code]]); if (dup.length) invalid(`Plant code ${code} already exists`);
  }
  const upd = strip({ ...(name ? { name } : {}), ...(x.address !== undefined ? { address: str(x.address, 300) } : {}), ...(x.active !== undefined ? { active: !!x.active } : {}) });
  const id = existing ? existing.id : code.toLowerCase();
  if (existing) await ctx.db.collection('plants').doc(id).update({ ...upd, updatedAt: nowIso(ctx) });
  else {
    await ctx.db.collection('plants').doc(id).set({ code, name, active: true, ...upd, createdAt: nowIso(ctx), updatedAt: nowIso(ctx) });
    if (d.seedDepartments !== false) for (const [c, n] of DEFAULT_DEPARTMENTS) await ctx.db.collection('departments').doc(`${id}_${c.toLowerCase()}`).set({ plantId: id, code: c, name: n, active: true, createdAt: nowIso(ctx), updatedAt: nowIso(ctx) });
  }
  await audit(ctx, { plantId: id, entity: 'plants', entityId: id, action: existing ? 'update' : 'create', changes: existing ? diff(existing, upd, Object.keys(upd)) : { name: { from: null, to: name } } });
  return { id };
}

const num = (v, lo, hi, name) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) invalid(`${name} must be between ${lo} and ${hi}`); return n; };
const emails = (a) => (Array.isArray(a) ? a : []).map((e) => str(e, 200).toLowerCase()).filter(Boolean).map((e) => { if (!isEmail(e)) invalid(`Invalid e-mail: ${e}`); return e; });

export function sanitizeSettings(x = {}) {
  const o = {};
  if (x.stageDays) { o.stageDays = {}; for (const [k, v] of Object.entries(x.stageDays)) o.stageDays[k] = num(v, 0, 365, `Target days for ${k}`); }
  if (x.openRedDays !== undefined) o.openRedDays = num(x.openRedDays, 1, 365, 'Red threshold');
  if (x.prolongedDays !== undefined) o.prolongedDays = num(x.prolongedDays, 1, 730, 'Prolonged threshold');
  if (x.redIfNotInitiated !== undefined) o.redIfNotInitiated = !!x.redIfNotInitiated;
  const r = x.reminders;
  if (r) {
    o.reminders = {};
    for (const k of ['enabled', 'meetingDayBefore', 'meetingSameDay', 'overdueDaily']) if (r[k] !== undefined) o.reminders[k] = !!r[k];
    if (r.dueDaysBefore) o.reminders.dueDaysBefore = [...new Set(r.dueDaysBefore.map((n) => num(n, 0, 30, 'Due-reminder day')))].sort((a, b) => b - a);
    if (r.escalation) o.reminders.escalation = { enabled: r.escalation.enabled !== false, plantHeadAfterOverdueDays: num(r.escalation.plantHeadAfterOverdueDays ?? 1, 0, 60, 'Escalation days'), repeatEveryDays: num(r.escalation.repeatEveryDays ?? 3, 1, 30, 'Escalation repeat') };
    if (r.effectiveness) o.reminders.effectiveness = { enabled: r.effectiveness.enabled !== false, leadDays: num(r.effectiveness.leadDays ?? 3, 0, 30, 'Lead days'), repeatEveryDays: num(r.effectiveness.repeatEveryDays ?? 3, 1, 30, 'Repeat days') };
    if (r.attendance) o.reminders.attendance = { enabled: r.attendance.enabled !== false };
  }
  if (x.email) {
    o.email = {};
    if (x.email.senderEmail !== undefined) { const e = str(x.email.senderEmail, 200).toLowerCase(); if (e && !isEmail(e)) invalid('Sender e-mail is invalid'); o.email.senderEmail = e; }
    if (x.email.fromName !== undefined) o.email.fromName = str(x.email.fromName, 80);
    if (x.email.ccAlways !== undefined) o.email.ccAlways = emails(x.email.ccAlways);
    if (x.email.appBaseUrl !== undefined) { const u = str(x.email.appBaseUrl, 200); if (u && !/^https?:\/\/[^\s]+$/.test(u)) invalid('Application URL must start with http(s)://'); o.email.appBaseUrl = u.replace(/\/$/, ''); }
  }
  return o;
}

export async function saveSettings(ctx, d) {
  need(d, ['scope']);
  const global = d.scope === 'global';
  const p = await requirePerm(ctx, global ? 'settings.global' : 'settings.plant', global ? undefined : d.scope);
  if (!global) await getDoc(ctx, 'plants', d.scope, 'Plant');
  const clean = sanitizeSettings(d.data);
  if (!global && clean.email) delete clean.email.senderEmail; // one authorised Gmail sender – set globally
  const ref = ctx.db.collection('application_settings').doc(global ? 'global' : d.scope);
  const s = await ref.get();
  const merge = (a, b) => { const r = { ...a }; for (const [k, v] of Object.entries(b)) r[k] = v && typeof v === 'object' && !Array.isArray(v) && r[k] && typeof r[k] === 'object' ? merge(r[k], v) : v; return r; };
  const next = merge(s.exists ? s.data() : {}, clean);
  await ref.set({ ...next, updatedAt: nowIso(ctx), updatedBy: p.uid });
  await audit(ctx, { plantId: global ? null : d.scope, entity: 'settings', entityId: d.scope, action: 'update', changes: diff(s.exists ? s.data() : {}, next, Object.keys(clean)) });
  return { ok: true };
}
export { getProfile };
