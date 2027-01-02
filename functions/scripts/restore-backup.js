'use strict';
// Restores an in-app JSON backup into a project. Test it on the dev project first.
//   node scripts/restore-backup.js <projectId> <backup.json> --yes
// Restores database records and recreates missing login accounts (users then reset their password).
const fs = require('fs');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { firestoreStore } = require('../src/adapters/firebase');
const { restore } = require('../src/services/admin');

async function main() {
  const [projectId, file, yes] = process.argv.slice(2);
  if (!projectId || !file || yes !== '--yes') throw new Error('Usage: node scripts/restore-backup.js <projectId> <backup.json> --yes');
  initializeApp({ projectId });
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { count } = await restore({ store: firestoreStore(), now: () => new Date() }, backup);
  let accounts = 0;
  for (const u of backup.data.users || []) {
    try { await getAuth().getUser(u.id); }
    catch (e) {
      if (e.code !== 'auth/user-not-found') throw e;
      await getAuth().createUser({ uid: u.id, email: u.email, disabled: !u.active, password: require('crypto').randomBytes(24).toString('base64') });
      accounts++;
    }
  }
  console.log(`Restored ${count} records, recreated ${accounts} login account(s).`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
