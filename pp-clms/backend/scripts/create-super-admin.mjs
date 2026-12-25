// Usage: node backend/scripts/create-super-admin.mjs <project-id> <email>
// Needs `gcloud auth application-default login`. Then use "Forgot password" to set the password.
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const [projectId, email] = process.argv.slice(2);
if (!projectId || !email) { console.error('Usage: create-super-admin.mjs <project-id> <email>'); process.exit(1); }
initializeApp({ projectId });
let user;
try { user = await getAuth().getUserByEmail(email); } catch (e) {
  if (e.code !== 'auth/user-not-found') throw e;
  user = await getAuth().createUser({ email });
}
await getFirestore().collection('users').doc(user.uid).set({ email: email.toLowerCase(), role: 'super_admin', active: true }, { merge: true });
console.log(`${email} is now a CLMS Super Admin in ${projectId}`);
