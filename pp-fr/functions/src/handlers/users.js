import { ROLES } from '../../shared/constants.js';
import { isEmail } from '../../shared/frm.js';
import { MANAGEABLE_ROLES, hasRole, plantAllowed } from '../../shared/rbac.js';
import { audit, denied, diff, fail, getDoc, getProfile, invalid, loadSettings, need, nowIso, queryAll, requirePerm, str, strip } from '../core.js';
import { randomBytes } from 'node:crypto';

export async function manageUser(ctx, d) {
  need(d, ['action']);
  const me = await requirePerm(ctx, 'user.manage');
  const allowedRoles = MANAGEABLE_ROLES[me.role] || [];
  const checkScope = (u) => { if (me.role === 'plantQms' && !(u.plantIds || []).every((p) => plantAllowed(me, p))) denied('You can only manage users of your own plant'); };
  if (d.action === 'create') {
    need(d, ['email', 'name', 'role']);
    const email = str(d.email, 200).toLowerCase(); if (!isEmail(email)) invalid('E-mail is invalid');
    if (!ROLES[d.role]) invalid('Unknown role'); if (!allowedRoles.includes(d.role)) denied('You cannot assign this role');
    const plantIds = Array.isArray(d.plantIds) ? d.plantIds : [];
    if (!['superAdmin', 'corporateQms', 'topManagement'].includes(d.role) && !plantIds.length) invalid('Assign at least one plant');
    for (const pid of plantIds) { await getDoc(ctx, 'plants', pid, 'Plant'); }
    checkScope({ plantIds });
    if ((await queryAll(ctx, 'users', [['email', '==', email]], { limit: 1 })).length) invalid('A user with this e-mail already exists');
    let rec;
    try { rec = await ctx.auth.createUser({ email, displayName: str(d.name, 100), password: randomBytes(18).toString('base64url') }); }
    catch (e) { if (e.code === 'auth/email-already-exists') { rec = await ctx.auth.getUserByEmail(email); } else throw e; }
    const doc = strip({ email, name: str(d.name, 100), role: d.role, plantIds, deptId: d.deptId || null, employeeId: d.employeeId || null, phone: str(d.phone, 20), active: true, createdAt: nowIso(ctx), createdBy: me.uid });
    await ctx.db.collection('users').doc(rec.uid).set(doc);
    await audit(ctx, { plantId: plantIds[0] || null, entity: 'user', entityId: rec.uid, action: 'create', changes: { email: { from: null, to: email }, role: { from: null, to: d.role } } });
    const link = await ctx.auth.generatePasswordResetLink(email);
    let mailed = false;
    if (d.sendInvite !== false && ctx.mailer?.configured) {
      const s = await loadSettings(ctx, plantIds[0]);
      if (s.email?.senderEmail) { try { await ctx.mailer.send({ from: s.email.senderEmail, fromName: s.email.fromName, to: [email], cc: [], subject: 'Your Polyplastics FRM account', html: `<p>Hello ${str(d.name, 100)},</p><p>An account has been created for you in the Fast Response Meeting system (${ROLES[d.role]}).</p><p><a href="${link}">Set your password</a></p>`, text: `Set your password: ${link}` }); mailed = true; } catch { mailed = false; } }
    }
    return { uid: rec.uid, inviteMailed: mailed, passwordSetupLink: mailed ? undefined : link };
  }
  need(d, ['uid']);
  const u = await getDoc(ctx, 'users', d.uid, 'User');
  if (!allowedRoles.includes(u.role)) denied('You cannot manage this user');
  checkScope(u);
  if (d.action === 'update') {
    const upd = {};
    if (d.name !== undefined) upd.name = str(d.name, 100);
    if (d.phone !== undefined) upd.phone = str(d.phone, 20);
    if (d.deptId !== undefined) upd.deptId = d.deptId || null;
    if (d.employeeId !== undefined) upd.employeeId = d.employeeId || null;
    if (d.role !== undefined) { if (!allowedRoles.includes(d.role)) denied('You cannot assign this role'); if (d.uid === me.uid && d.role !== me.role) invalid('You cannot change your own role'); upd.role = d.role; }
    if (d.plantIds !== undefined) { if (!Array.isArray(d.plantIds)) invalid('plantIds must be a list'); checkScope({ plantIds: d.plantIds }); upd.plantIds = d.plantIds; }
    const ch = diff(u, upd, Object.keys(upd));
    await ctx.db.collection('users').doc(u.id).update({ ...upd, updatedAt: nowIso(ctx) });
    if (upd.name) await ctx.auth.updateUser(u.id, { displayName: upd.name });
    await audit(ctx, { plantId: u.plantIds?.[0] || null, entity: 'user', entityId: u.id, action: 'update', changes: ch });
    return { ok: true };
  }
  if (d.action === 'setActive') {
    if (d.uid === me.uid) invalid('You cannot deactivate your own account');
    const active = !!d.active;
    if (!active && u.role === 'superAdmin') { const others = (await queryAll(ctx, 'users', [['role', '==', 'superAdmin'], ['active', '==', true]])).filter((x) => x.id !== u.id); if (!others.length) invalid('At least one active Super Admin is required'); }
    await ctx.db.collection('users').doc(u.id).update({ active, updatedAt: nowIso(ctx) });
    await ctx.auth.updateUser(u.id, { disabled: !active });
    await audit(ctx, { plantId: u.plantIds?.[0] || null, entity: 'user', entityId: u.id, action: active ? 'activate' : 'deactivate' });
    return { ok: true };
  }
  if (d.action === 'resetPassword') {
    const link = await ctx.auth.generatePasswordResetLink(u.email);
    await audit(ctx, { plantId: u.plantIds?.[0] || null, entity: 'user', entityId: u.id, action: 'password-reset-link' });
    return { passwordSetupLink: link };
  }
  fail('invalid-argument', 'Unknown action');
}

// Directory of users. Any active member may list the active users of their own plants (owner pickers);
// admins (user.manage) may list everyone in scope, including inactive users.
export async function listUsers(ctx, d) {
  const me = await getProfile(ctx);
  const full = hasRole(me, 'user.manage');
  let list = await queryAll(ctx, 'users', []);
  if (d.plantId) {
    if (!plantAllowed(me, d.plantId)) denied();
    list = list.filter((u) => ['superAdmin', 'corporateQms'].includes(u.role) || (u.plantIds || []).includes(d.plantId));
  } else {
    if (!full) denied();
    if (me.role === 'plantQms') list = list.filter((u) => (u.plantIds || []).some((p) => plantAllowed(me, p)));
  }
  if (!(full && d.includeInactive)) list = list.filter((u) => u.active !== false);
  return { users: list.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, plantIds: u.plantIds || [], deptId: u.deptId || null, phone: u.phone || '', active: u.active !== false })) };
}
