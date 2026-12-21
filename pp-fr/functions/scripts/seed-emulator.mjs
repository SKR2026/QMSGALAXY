// Local development only: seeds the Firebase emulators with one user per role (all plants, demo data).
//   firebase emulators:start            (terminal 1)
//   SEED_PASSWORD='choose-one' npm run seed-emulator     (terminal 2)
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { DEFAULT_DEPARTMENTS, DEFAULT_PLANTS } from '../shared/constants.js';

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080'; process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
const password = process.env.SEED_PASSWORD; if (!password || password.length < 8) { console.error('Set SEED_PASSWORD (min 8 chars) for the emulator users.'); process.exit(1); }
initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-frm' }); const auth = getAuth(); const db = getFirestore(); const now = new Date().toISOString();
for (const p of DEFAULT_PLANTS) { const id = p.code.toLowerCase(); await db.collection('plants').doc(id).set({ ...p, active: true, createdAt: now }); for (const [c, n] of DEFAULT_DEPARTMENTS) await db.collection('departments').doc(`${id}_${c.toLowerCase()}`).set({ plantId: id, code: c, name: n, active: true }); }
const users = [['superadmin', 'superAdmin', []], ['corporate', 'corporateQms', []], ['topmgmt', 'topManagement', []], ['qms', 'plantQms', ['ynr']], ['planthead', 'plantHead', ['ynr']], ['depthead', 'deptHead', ['ynr'], 'ynr_mld'], ['participant', 'participant', ['ynr']]];
for (const [n, role, plantIds, deptId] of users) { const email = `${n}@example.test`; const u = await auth.createUser({ email, password, displayName: n }).catch(() => auth.getUserByEmail(email)); await db.collection('users').doc(u.uid).set({ email, name: n, role, plantIds, deptId: deptId || null, active: true, createdAt: now }); }
for (const [i, nm] of ['Krishan Kumar', 'Santosh Rahul', 'Rakesh'].entries()) await db.collection('employees').doc(`ynr_e${i}`).set({ plantId: 'ynr', name: nm, deptId: i ? 'ynr_mld' : 'ynr_qaf', deptCode: i ? 'MLD' : 'QAF', inFrm: true, active: true, createdAt: now });
console.log('Seeded emulator. Sign in as superadmin@example.test / qms@example.test / ... with SEED_PASSWORD.');
