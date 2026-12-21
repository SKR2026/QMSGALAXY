import { DEFAULT_SETTINGS } from '../shared/constants.js';
import { isYmd, istToday } from '../shared/dates.js';
import { mergeSettings } from '../shared/frm.js';
import { can, hasRole, plantAllowed } from '../shared/rbac.js';

export class AppError extends Error { constructor(code, message) { super(message); this.code = code; } }
export const fail = (code, msg) => { throw new AppError(code, msg); };
export const invalid = (msg) => fail('invalid-argument', msg);
export const denied = (msg = 'You are not allowed to do this') => fail('permission-denied', msg);

export const nowIso = (ctx) => ctx.now.toISOString();
export const todayOf = (ctx) => istToday(ctx.now);

export function strip(v) {
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, strip(x)]));
  return v;
}

export const str = (v, max = 500) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));
export function need(d, keys) { for (const k of keys) if (d[k] === undefined || d[k] === null || d[k] === '') invalid(`'${k}' is required`); }
export function ymd(v, name) { if (!isYmd(v)) invalid(`'${name}' must be a valid date (YYYY-MM-DD)`); return v; }

export async function getProfile(ctx) {
  if (ctx._profile) return ctx._profile;
  if (!ctx.uid) fail('unauthenticated', 'Please sign in');
  const s = await ctx.db.collection('users').doc(ctx.uid).get();
  if (!s.exists || s.data().active === false) denied('Your account is not active in the FRM system');
  ctx._profile = { uid: ctx.uid, ...s.data() };
  return ctx._profile;
}
// Server-side RBAC: role must hold the permission AND (for plant roles) be assigned to that plant.
export async function requirePerm(ctx, perm, plantId) {
  const p = await getProfile(ctx);
  if (!hasRole(p, perm)) denied();
  if (plantId !== undefined) { if (!plantId) invalid("'plantId' is required"); if (!plantAllowed(p, plantId)) denied('You do not have access to this plant'); }
  return p;
}
export { can, hasRole, plantAllowed };

export async function getDoc(ctx, col, id, label = col) {
  if (!id) invalid(`'${label}' id missing`);
  const s = await ctx.db.collection(col).doc(String(id)).get();
  if (!s.exists) fail('not-found', `${label} not found`);
  return { id: s.id, ...s.data() };
}

export async function loadSettings(ctx, plantId) {
  const g = await ctx.db.collection('application_settings').doc('global').get();
  const p = plantId ? await ctx.db.collection('application_settings').doc(plantId).get() : null;
  return mergeSettings(g.exists ? g.data() : {}, p && p.exists ? p.data() : {});
}

export function diff(before, after, keys) {
  const ch = {};
  for (const k of keys) { const a = JSON.stringify(before?.[k] ?? null); const b = JSON.stringify(after?.[k] ?? null); if (a !== b) ch[k] = { from: before?.[k] ?? null, to: after?.[k] ?? null }; }
  return ch;
}

export async function audit(ctx, e) {
  const p = ctx._profile || {};
  await ctx.db.collection('audit_logs').add(strip({
    plantId: e.plantId || null, entity: e.entity, entityId: e.entityId || null, frmNo: e.frmNo || null, action: e.action,
    changes: e.changes || null, reason: e.reason || null, byUid: p.uid || ctx.uid || 'system', byName: p.name || (ctx.uid ? '' : 'system'), byRole: p.role || null, at: nowIso(ctx),
  }));
}

export async function notify(ctx, { userId, plantId, title, body, link, type = 'info', id }) {
  if (!userId) return;
  const ref = id ? ctx.db.collection('notifications').doc(id) : ctx.db.collection('notifications').doc();
  await ref.set(strip({ userId, plantId: plantId || null, title, body: body || '', link: link || '', type, read: false, createdAt: nowIso(ctx) }));
}

export async function queryAll(ctx, col, filters = [], { limit = 5000 } = {}) {
  let q = ctx.db.collection(col);
  for (const [f, op, v] of filters) q = q.where(f, op, v);
  const s = await q.limit(limit).get();
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export { DEFAULT_SETTINGS };
