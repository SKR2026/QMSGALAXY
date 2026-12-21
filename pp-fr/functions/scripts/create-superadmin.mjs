// Bootstraps a project: first Super Admin + the six plants with the PRD-F-20 departments + default settings.
//   gcloud auth application-default login
//   npm run create-superadmin -- --project <PROJECT_ID> --email you@company.com --name "Your Name"
// No password is accepted on the command line; a one-time password-setup link is printed instead.
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { randomBytes } from 'node:crypto';
import { DEFAULT_DEPARTMENTS, DEFAULT_PLANTS } from '../shared/constants.js';

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const project = arg('project'); const email = (arg('email') || '').toLowerCase(); const name = arg('name') || 'Super Admin';
if (!project || !email) { console.error('Usage: npm run create-superadmin -- --project <id> --email <email> [--name "Name"] [--no-plants]'); process.exit(1); }
initializeApp({ projectId: project }); const auth = getAuth(); const db = getFirestore(); const now = new Date().toISOString();

let rec; try { rec = await auth.getUserByEmail(email); } catch { rec = await auth.createUser({ email, displayName: name, password: randomBytes(18).toString('base64url') }); }
await db.collection('users').doc(rec.uid).set({ email, name, role: 'superAdmin', plantIds: [], active: true, createdAt: now, createdBy: 'bootstrap' }, { merge: true });
if (!process.argv.includes('--no-plants')) {
  for (const p of DEFAULT_PLANTS) {
    const id = p.code.toLowerCase(); const ref = db.collection('plants').doc(id);
    if (!(await ref.get()).exists) { await ref.set({ ...p, active: true, createdAt: now, updatedAt: now }); for (const [c, n] of DEFAULT_DEPARTMENTS) await db.collection('departments').doc(`${id}_${c.toLowerCase()}`).set({ plantId: id, code: c, name: n, active: true, createdAt: now, updatedAt: now }); }
  }
}
const g = db.collection('application_settings').doc('global'); if (!(await g.get()).exists) await g.set({ email: { senderEmail: '', fromName: 'Polyplastics FRM', ccAlways: [], appBaseUrl: '' }, updatedAt: now });
console.log(`Super Admin ready: ${email}\nSet your password with this one-time link:\n${await auth.generatePasswordResetLink(email)}`);
