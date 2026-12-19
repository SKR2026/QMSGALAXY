#!/usr/bin/env node
/**
 * One-time bootstrap: creates the first Super Admin (Auth user + users/{uid} profile) and, optionally, the first plant.
 *
 *   cd functions && npm install
 *   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json
 *   node scripts/bootstrap-super-admin.js admin@company.com "Admin Name" 'StrongPassw0rd!' ["Plant Name" PLANTCODE]
 *
 * Safe to re-run: existing users/plants are updated, never duplicated, and no other data is touched.
 */
const admin = require('firebase-admin');
admin.initializeApp();
const [email, name, password, plantName, plantCode] = process.argv.slice(2);
if (!email || !name || !password) { console.error('Usage: node scripts/bootstrap-super-admin.js <email> "<name>" <password> ["Plant Name" PLANTCODE]'); process.exit(1); }
(async () => {
  const db = admin.firestore();
  let u; try { u = await admin.auth().getUserByEmail(email); console.log('Auth user exists:', u.uid); } catch { u = await admin.auth().createUser({ email, password, displayName: name }); console.log('Auth user created:', u.uid); }
  await db.doc(`users/${u.uid}`).set({ name, email, role: 'superAdmin', plantId: '', departmentId: '', employeeId: '', active: true, createdAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  if (plantName) { const id = (plantCode || plantName).toLowerCase().replace(/[^a-z0-9]+/g, '-'); await db.doc(`plants/${id}`).set({ name: plantName, code: plantCode || id.toUpperCase(), active: true, createdAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }); console.log('Plant ready:', id); }
  const g = db.doc('systemSettings/general'); if (!(await g.get()).exists) await g.set({ newJoinerWindowDays: 90, defaultPassPct: 70, maxAttempts: 3, effectivenessReviewDays: 30, effectivenessThresholdPct: 10, operatorKeyword: 'operator' });
  console.log('Done. Sign in at /login.html, then open Master Settings → Defaults to load the standard masters.');
})().catch(e => { console.error(e); process.exit(1); });
