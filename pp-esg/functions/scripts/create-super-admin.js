'use strict';
// First Super Admin. Usage (Cloud Shell, inside functions/):
//   node scripts/create-super-admin.js <projectId> <email> "<Full Name>"
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

async function main() {
  const [projectId, email, name] = process.argv.slice(2);
  if (!projectId || !email || !name) throw new Error('Usage: node scripts/create-super-admin.js <projectId> <email> "<Full Name>"');
  initializeApp({ projectId });
  const auth = getAuth();
  const user = await auth.getUserByEmail(email).catch(async (e) => {
    if (e.code !== 'auth/user-not-found') throw e;
    return auth.createUser({ email, password: require('crypto').randomBytes(24).toString('base64') });
  });
  const ref = getFirestore().collection('users').doc(user.uid);
  if ((await ref.get()).exists) throw new Error('This account already has an ESG profile.');
  await ref.set({ id: user.uid, name, email: email.toLowerCase(), employeeId: 'SA-001', roles: ['superadmin'], plantIds: [], active: true, isDemo: false,
    department: '', designation: '', reportingManager: '', createdAt: new Date().toISOString() });
  await getFirestore().collection('audit_logs').add({ userId: 'bootstrap', userName: 'Bootstrap script', role: 'system', action: 'USER_CREATE', recordId: user.uid, timestamp: new Date().toISOString() });
  console.log('Super Admin created.');
  try { console.log('Set your password here:\n' + (await auth.generatePasswordResetLink(email))); }
  catch { console.log('Now set the password: Firebase console > Authentication > Users > (this user) > Reset password.'); }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
