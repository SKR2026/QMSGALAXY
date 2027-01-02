'use strict';
// Firestore / Storage / Auth / Gmail behind the same interface as the in-memory test store.
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { getAuth } = require('firebase-admin/auth');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { initializeApp, getApps } = require('firebase-admin/app');

function firestoreStore() {
  const db = getFirestore();
  db.settings({ ignoreUndefinedProperties: true });
  const ref = (c, id) => db.collection(c).doc(id);
  const data = (snap) => (snap.exists ? { ...snap.data(), id: snap.id } : null);
  const q = (c, where = {}) => Object.entries(where).reduce((acc, [k, v]) => acc.where(k, '==', v), db.collection(c));
  const many = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  return {
    get: async (c, id) => data(await ref(c, id).get()),
    // opts: { orderBy, limit } returns the newest first (indexes are in firestore.indexes.json).
    query: async (c, where, opts = {}) => {
      let out = q(c, where);
      if (opts.orderBy) out = out.orderBy(opts.orderBy, 'desc');
      if (opts.limit) out = out.limit(opts.limit);
      return many(await out.get());
    },
    set: (c, id, d) => ref(c, id).set({ ...d, id }),
    create: (c, id, d) => ref(c, id).create({ ...d, id }),
    delete: (c, id) => ref(c, id).delete(),
    transaction: (fn) => db.runTransaction((t) => fn({
      get: async (c, id) => data(await t.get(ref(c, id))),
      query: async (c, where) => many(await t.get(q(c, where))),
      set: (c, id, d) => t.set(ref(c, id), { ...d, id }),
      create: (c, id, d) => t.create(ref(c, id), { ...d, id }),
      delete: (c, id) => t.delete(ref(c, id)),
    })),
  };
}

function storageFiles() {
  const file = (p) => getStorage().bucket().file(p);
  return {
    save: (p, buf, contentType) => file(p).save(buf, { contentType, resumable: false }),
    read: async (p) => (await file(p).download())[0],
    delete: (p) => file(p).delete({ ignoreNotFound: true }),
  };
}

function firebaseAuth(appUrl) {
  const auth = getAuth();
  return {
    createUser: async ({ email, password, disabled }) => (await auth.createUser({ email, password: password || crypto.randomBytes(24).toString('base64'), disabled })).uid,
    updateUser: (uid, patch) => auth.updateUser(uid, patch),
    deleteUser: (uid) => auth.deleteUser(uid).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; }),
    revoke: (uid) => auth.revokeRefreshTokens(uid),
    resetLink: (email) => auth.generatePasswordResetLink(email, { url: appUrl }),
  };
}

function gmailMailer(user, pass) {
  let transport;
  return {
    send: ({ to, subject, html, text, fromName }) => {
      if (!user || !pass) throw new Error('Gmail is not configured');
      transport ||= nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: pass.replace(/\s/g, '') } });
      return transport.sendMail({ from: { name: fromName || 'ESG Management', address: user }, to, subject, html, text });
    },
  };
}

// Read-only view of the VEMS project. Access is granted once with IAM (see docs/DEPLOYMENT.md).
function vemsReader(projectId) {
  const name = `vems-${projectId}`;
  const db = getFirestore(getApps().find((a) => a.name === name) || initializeApp({ projectId }, name));
  const list = async (query) => (await query.get()).docs.map((d) => ({ ...d.data(), id: d.id }));
  return {
    plants: () => list(db.collection('vems_plants')),
    vehicles: () => list(db.collection('vems_vehicles')),
    expenses: (from, to) => list(db.collection('vems_expenses').where('date', '>=', from).where('date', '<=', to)),
  };
}

module.exports = { vemsReader, firestoreStore, storageFiles, firebaseAuth, gmailMailer };
