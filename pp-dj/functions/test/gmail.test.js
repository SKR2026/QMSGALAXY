// Loads functions/index.js against mocked firebase/nodemailer and exercises the Gmail configuration endpoints.
const Module = require('module'), assert = require('assert');
const store = new Map(), added = [], sent = [];
const snap = p => ({ exists: store.has(p), data: () => store.get(p), id: p.split('/').pop(), ref: docRef(p) });
const docRef = p => ({ get: async () => snap(p), set: async (d, o) => store.set(p, o?.merge ? { ...(store.get(p) || {}), ...d } : d), update: async d => store.set(p, { ...store.get(p), ...d }) });
const fs = { doc: docRef, collection: c => ({ add: async d => { added.push([c, d]); return { id: 'x' }; }, where: () => ({ get: async () => ({ docs: [] }) }), get: async () => ({ docs: [] }) }), batch: () => ({ set() {}, update() {}, delete() {}, commit: async () => {} }) };
class HttpsError extends Error { constructor(code, m) { super(m); this.code = code; } }
let failSend = null;
const mocks = {
  'firebase-functions/v2/https': { onCall: (a, b) => b || a, onRequest: (o, fn) => fn, HttpsError },
  'firebase-functions/v2/firestore': { onDocumentCreated: (p, fn) => fn, onDocumentUpdated: (p, fn) => fn, onDocumentWritten: (p, fn) => fn, onDocumentDeleted: (p, fn) => fn },
  'firebase-functions/v2/scheduler': { onSchedule: (o, fn) => fn },
  'firebase-functions/v2': { setGlobalOptions() {} },
  'firebase-admin': Object.assign(() => {}, { initializeApp() {}, firestore: Object.assign(() => fs, { FieldValue: { serverTimestamp: () => 'TS', delete: () => null, increment: n => n, arrayUnion: (...a) => a }, Timestamp: { fromDate: d => d, now: () => 'NOW' } }), auth: () => ({}) }),
  nodemailer: { createTransport: c => ({ sendMail: async m => { if (failSend) throw new Error(failSend); sent.push({ auth: c.auth, ...m }); } }) }
};
const orig = Module._load; Module._load = function (r, ...a) { return mocks[r] || orig.call(this, r, ...a); };
const F = require('../index.js'); Module._load = orig;
store.set('users/sa', { role: 'superAdmin', active: true, name: 'Admin', email: 'admin@co.com' }); store.set('users/pa', { role: 'plantAdmin', active: true, plantId: 'P1' });
const sa = { auth: { uid: 'sa' } }; let n = 0; const T = async (name, f) => { await f(); n++; console.log('  ✓', name); };
(async () => {
  await T('module loads and exposes the Gmail endpoints', () => ['getGmailConfig', 'saveGmailConfig', 'sendTestNotification', 'deliverNotification'].forEach(k => assert.strictEqual(typeof F[k], 'function', k)));
  await T('only Super Admin may read or save the configuration', async () => { for (const fn of [F.getGmailConfig, F.saveGmailConfig]) await assert.rejects(fn({ auth: { uid: 'pa' }, data: {} }), e => e.code === 'permission-denied'); await assert.rejects(F.getGmailConfig({ data: {} }), e => e.code === 'unauthenticated'); });
  await T('not configured yet → empty config, no password', async () => assert.deepStrictEqual(await F.getGmailConfig({ ...sa, data: {} }), { user: '', fromName: 'DOJO 2.0', hasPassword: false, updatedAt: null }));
  await T('validation: bad address / short password / missing password', async () => {
    await assert.rejects(F.saveGmailConfig({ ...sa, data: { user: 'nope', appPassword: 'abcdefghijklmnop' } }), e => e.code === 'invalid-argument');
    await assert.rejects(F.saveGmailConfig({ ...sa, data: { user: 'a@gmail.com', appPassword: 'abc' } }), e => e.code === 'invalid-argument');
    await assert.rejects(F.saveGmailConfig({ ...sa, data: { user: 'a@gmail.com' } }), e => e.code === 'invalid-argument');
  });
  await T('save: spaces stripped, stored server-side, never returned', async () => {
    assert.deepStrictEqual(await F.saveGmailConfig({ ...sa, data: { user: ' Dojo@Gmail.com ', fromName: 'Dojo', appPassword: 'abcd efgh ijkl mnop' } }), { ok: true });
    assert.strictEqual(store.get('mailConfig/gmail').pass, 'abcdefghijklmnop'); assert.strictEqual(store.get('mailConfig/gmail').user, 'dojo@gmail.com');
    const c = await F.getGmailConfig({ ...sa, data: {} }); assert.strictEqual(c.hasPassword, true); assert.ok(!JSON.stringify(c).includes('abcdefgh'));
  });
  await T('blank password on a later save keeps the stored one', async () => { await F.saveGmailConfig({ ...sa, data: { user: 'dojo@gmail.com', fromName: 'New name', appPassword: '' } }); assert.strictEqual(store.get('mailConfig/gmail').pass, 'abcdefghijklmnop'); assert.strictEqual(store.get('mailConfig/gmail').fromName, 'New name'); });
  await T('test e-mail is sent with the saved credentials; failures give a readable message', async () => {
    const r = await F.sendTestNotification({ ...sa, data: {} }); assert.strictEqual(r.to, 'admin@co.com'); assert.deepStrictEqual(sent[0].auth, { user: 'dojo@gmail.com', pass: 'abcdefghijklmnop' });
    failSend = 'Invalid login: 535-5.7.8 Username and Password not accepted'; await assert.rejects(F.sendTestNotification({ ...sa, data: {} }), e => /rejected the login/.test(e.message)); failSend = null;
  });
  await T('queued notifications are delivered with the saved credentials and marked Sent', async () => {
    store.set('notifications/n1', { status: 'Queued', to: ['x@y.com'], subject: 's', body: 'b' }); await F.deliverNotification({ data: { data: () => store.get('notifications/n1'), ref: docRef('notifications/n1') } });
    assert.strictEqual(store.get('notifications/n1').status, 'Sent'); assert.strictEqual(sent.at(-1).to, 'x@y.com');
  });
  await T('delivery without configuration is marked Failed with a clear reason', async () => {
    store.delete('mailConfig/gmail'); store.set('notifications/n2', { status: 'Queued', to: ['x@y.com'], subject: 's', body: 'b' }); await F.deliverNotification({ data: { data: () => store.get('notifications/n2'), ref: docRef('notifications/n2') } });
    assert.strictEqual(store.get('notifications/n2').status, 'Failed'); assert.ok(/not configured/.test(store.get('notifications/n2').error));
  });
  console.log(`${n} gmail function tests passed`);
})().catch(e => { console.error(e); process.exit(1); });
