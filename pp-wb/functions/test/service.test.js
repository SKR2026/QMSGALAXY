import test from 'node:test';
import assert from 'node:assert/strict';
import { memorySecrets } from '../src/secrets.js';
import { createService, SECRET_PASSWORD, SECRET_CONFIG, SECRET_PIN } from '../src/service.js';
import { analyse, istDate, istHour } from '../src/digest.js';

// ---- tiny in-memory Firestore
const mkDb = (docs = {}) => {
  const store = new Map(Object.entries(docs));
  const ref = p => ({ get: async () => ({ data: () => store.get(p), exists: store.has(p) }), set: async (d, o) => store.set(p, o?.merge ? { ...(store.get(p) || {}), ...d } : d) });
  return { store, doc: ref, collection: c => { const q = (f = () => true) => ({ doc: id => ref(`${c}/${id}`), where: (field, op, val) => q(d => f(d) && d[field] >= val), get: async () => ({ docs: [...store].filter(([k, d]) => k.startsWith(c + '/') && f(d)).map(([k, d]) => ({ id: k.split('/')[1], data: () => d })) }) }); return q(); } };
};
const DAY = 86400000, T0 = Date.parse('2026-12-22T03:00:00Z');   // 08:30 IST on 22 Dec 2026
const ago = d => new Date(T0 - d * DAY).toISOString();
const REPORTS = {
  'wb_reports/WB-1': { id: 'WB-1', title: 'SECRET TITLE ALPHA', description: 'SECRET DESCRIPTION', empName: 'Reporter Name', empCode: 'E77', category: 'Safety', plantName: 'Plant 1', severity: 'high', status: 'new', date: ago(5) },          // overdue (SLA 3)
  'wb_reports/WB-2': { id: 'WB-2', title: 't', category: 'Fraud', plantName: 'Plant 2', severity: 'medium', status: 'reviewing', date: ago(9) },                                                                                  // overdue (SLA 7)
  'wb_reports/WB-3': { id: 'WB-3', category: 'Safety', plantName: 'Plant 1', severity: 'low', status: 'new', date: ago(2) },                                                                                               // fine
  'wb_reports/WB-4': { id: 'WB-4', category: 'HR', plantName: 'Plant 1', severity: 'high', status: 'resolved', date: ago(30) },                                                                                              // resolved
  'wb_reports/WB-5': { id: 'WB-5', category: 'HR', plantName: 'Plant 2', severity: 'low', status: 'reviewing', date: new Date(T0 - 3600000).toISOString() }
};
function setup({ now = T0, db = mkDb(REPORTS), secrets = memorySecrets(), accept = true } = {}) {
  const sent = [], verified = [];
  const svc = createService({ db, secrets, now: () => now, transportFactory: (user, pass) => ({ verify: async () => { verified.push([user, pass]); if (!accept) throw new Error('535 bad'); }, sendMail: async m => { sent.push({ ...m, user, pass }); } }) });
  return { svc, db, secrets, sent, verified, setNow: n => { now = n; } };
}
async function ready(ctx, over = {}) {
  await ctx.svc.setPin({ pin: 'correct-horse' });
  await ctx.svc.saveSettings({ pin: 'correct-horse', config: { senderEmail: 'Sender@gmail.com', orgName: 'Acme Corp', appUrl: 'https://example.com/securereport/', recipients: 'ceo@acme.com, cfo@acme.com;ceo@acme.com', ...over } });
  await ctx.svc.savePassword({ pin: 'correct-horse', appPassword: 'abcd efgh ijkl mnop' });
}

test('IST helpers and analysis: SLA by severity decides what is overdue', () => {
  assert.equal(istDate(Date.parse('2026-12-22T19:00:00Z')), '2026-12-23'); assert.equal(istHour(Date.parse('2026-12-22T03:30:00Z')), 9);
  const a = analyse(Object.values(REPORTS), { now: T0 });
  assert.deepEqual([a.total, a.open, a.newCount, a.reviewing, a.resolved, a.last24h], [5, 4, 2, 2, 1, 1]);
  assert.deepEqual(a.overdue.map(r => [r.id, r.over]), [['WB-2', 2], ['WB-1', 2]]);   // both 2 days over; WB-2 older
  assert.deepEqual(a.openBySeverity, { high: 1, medium: 1, low: 2 }); assert.equal(a.byPlant[0][0], 'Plant 1');
});

test('Unlock secret (hash of the Super Admin login password): required, 6+ chars, locks after 5 wrong tries, current PIN needed to change it', async () => {
  const c = setup(); await assert.rejects(c.svc.load({ pin: 'x' }), /Link your login password first/);
  await assert.rejects(c.svc.setPin({ pin: '123' }), /6 to 128/); await c.svc.setPin({ pin: 'correct-horse' });
  assert.ok(!(c.secrets.m.get(SECRET_PIN) || '').includes('correct-horse'), 'PIN is stored hashed');
  for (let i = 0; i < 4; i++) await assert.rejects(c.svc.load({ pin: 'wrong' }), /Wrong PIN/);
  await assert.rejects(c.svc.load({ pin: 'wrong' }), /Locked for 15 minutes/);
  await assert.rejects(c.svc.load({ pin: 'correct-horse' }), /Too many wrong PIN attempts/);
  c.setNow(T0 + 16 * 60000); assert.ok((await c.svc.load({ pin: 'correct-horse' })).config);
  await assert.rejects(c.svc.setPin({ pin: 'another-pin-1', currentPin: 'nope' }), /Wrong PIN/); await c.svc.setPin({ pin: 'another-pin-1', currentPin: 'correct-horse' }); await c.svc.load({ pin: 'another-pin-1' });
});

test('settings are validated; the App Password is verified against Gmail and stored only in Secret Manager', async () => {
  const c = setup(); await c.svc.setPin({ pin: 'correct-horse' });
  await assert.rejects(c.svc.saveSettings({ pin: 'correct-horse', config: { senderEmail: 'nope' } }), /not valid/);
  await assert.rejects(c.svc.saveSettings({ pin: 'correct-horse', config: { recipients: 'a@b.co, bad' } }), /not a valid e-mail/);
  await assert.rejects(c.svc.saveSettings({ pin: 'correct-horse', config: { appUrl: 'http://x' } }), /https/);
  await assert.rejects(c.svc.saveSettings({ pin: 'correct-horse', config: { digest: { hour: 25 } } }), /Digest hour/);
  await assert.rejects(c.svc.savePassword({ pin: 'correct-horse', appPassword: 'abcdefghijklmnop' }), /sender Gmail address first/);
  await c.svc.saveSettings({ pin: 'correct-horse', config: { senderEmail: 'sender@gmail.com', recipients: ['ceo@acme.com'] } });
  await assert.rejects(c.svc.savePassword({ pin: 'correct-horse', appPassword: 'short' }), /exactly 16 letters/); await assert.rejects(c.svc.savePassword({ pin: 'correct-horse', appPassword: 'abcd1234abcd1234' }), /exactly 16 letters/);
  const bad = setup({ accept: false }); await bad.svc.setPin({ pin: 'correct-horse' }); await bad.svc.saveSettings({ pin: 'correct-horse', config: { senderEmail: 'sender@gmail.com' } });
  await assert.rejects(bad.svc.savePassword({ pin: 'correct-horse', appPassword: 'abcdefghijklmnop' }), /did not accept/); assert.ok(!bad.secrets.m.has(SECRET_PASSWORD));
  await c.svc.savePassword({ pin: 'correct-horse', appPassword: 'ABCD efgh IJKL mnop' }); assert.equal(c.secrets.m.get(SECRET_PASSWORD), 'ABCDefghIJKLmnop'); assert.deepEqual(c.verified.at(-1), ['sender@gmail.com', 'ABCDefghIJKLmnop']);
  const dump = JSON.stringify([...c.db.store]) + c.secrets.m.get(SECRET_CONFIG); assert.ok(!dump.includes('ABCDefgh'), 'password never in Firestore or settings');
  const st = await c.svc.status(); assert.equal(st.passwordSet, true); assert.ok(!JSON.stringify(st).includes('ABCD'));
  await c.svc.removePassword({ pin: 'correct-horse' }); assert.equal((await c.svc.status()).passwordSet, false);
});

test('digest + overdue e-mails: rounded template, correct numbers, NO reporter identity or report text', async () => {
  const c = setup(); await ready(c);
  const d = await c.svc.sendNow({ pin: 'correct-horse', kind: 'digest' }); assert.equal(d.sent, true); assert.equal(d.to, 2);
  const o = await c.svc.sendNow({ pin: 'correct-horse', kind: 'overdue' }); assert.equal(o.sent, true);
  const [dm, om] = c.sent; assert.deepEqual(dm.to.split(', '), ['ceo@acme.com', 'cfo@acme.com']); assert.equal(dm.pass, 'abcdefghijklmnop'); assert.match(dm.from, /sender@gmail.com/);
  assert.match(dm.subject, /Daily case digest – 4 open, 2 overdue – Acme Corp/); assert.match(om.subject, /2 overdue cases/);
  for (const m of [dm, om]) {
    assert.match(m.html, /border-radius:26px/); assert.match(m.html, /border-radius:999px/); assert.match(m.html, /border-radius:16px/); assert.match(m.html, /https:\/\/example.com\/securereport\//);
    for (const secret of ['SECRET TITLE', 'SECRET DESCRIPTION', 'Reporter Name', 'E77']) assert.ok(!m.html.includes(secret) && !m.text.includes(secret), 'leaked ' + secret);
    assert.ok(m.text.length > 100 && !/<[a-z]/.test(m.text), 'plain-text alternative');
  }
  assert.match(dm.html, /Daily case digest/); assert.match(dm.html, />4</); assert.match(dm.html, /WB-1/); assert.match(om.html, /\+2 d/); assert.match(om.html, /High 3 days/);
  const t = await c.svc.sendTest({ pin: 'correct-horse', to: 'me@x.com' }); assert.deepEqual(t.to, ['me@x.com']); assert.match(c.sent.at(-1).subject, /test/i);
});

test('company logo (PNG) is embedded inline; escapes HTML in plant / category names', async () => {
  const db = mkDb({ ...REPORTS, 'settings/appLogo': { logoData: 'data:image/png;base64,iVBORw0KGgo=' }, 'wb_reports/WB-9': { id: 'WB-9', category: '<script>x</script>', plantName: 'A&B', severity: 'high', status: 'new', date: ago(10) } });
  const c = setup({ db }); await ready(c); await c.svc.sendNow({ pin: 'correct-horse', kind: 'digest' });
  const m = c.sent[0]; assert.equal(m.attachments[0].cid, 'orglogo'); assert.match(m.html, /src="cid:orglogo"/); assert.ok(!m.html.includes('<script>x'), 'escaped'); assert.match(m.html, /A&amp;B/);
});

test('hourly Cloud Scheduler tick: sends at the set hours, once per day; overdue every N days; nothing if nothing overdue', async () => {
  const c = setup({ now: Date.parse('2026-12-22T01:30:00Z') }); await ready(c, { digest: { hour: 8 }, overdue: { hour: 10, everyDays: 2 } });   // 07:00 IST
  assert.deepEqual((await c.svc.tick()).digest, 'skipped'); assert.equal(c.sent.length, 0);
  c.setNow(Date.parse('2026-12-22T02:35:00Z')); let r = await c.svc.tick(); assert.equal(r.digest, 'sent'); assert.equal(r.overdue, 'skipped'); assert.equal(c.sent.length, 1);        // 08:05 IST
  c.setNow(Date.parse('2026-12-22T03:35:00Z')); r = await c.svc.tick(); assert.equal(r.digest, 'skipped'); assert.equal(c.sent.length, 1);                                          // 09:05 – digest already sent today
  c.setNow(Date.parse('2026-12-22T04:35:00Z')); r = await c.svc.tick(); assert.equal(r.overdue, 'sent'); assert.equal(c.sent.length, 2); assert.match(c.sent[1].subject, /overdue/);  // 10:05 IST
  c.setNow(Date.parse('2026-12-23T04:35:00Z')); r = await c.svc.tick(); assert.equal(r.digest, 'sent'); assert.equal(r.overdue, 'skipped'); assert.equal(c.sent.length, 3);        // next day: digest only (overdue every 2 days)
  c.setNow(Date.parse('2026-12-24T04:35:00Z')); r = await c.svc.tick(); assert.equal(r.overdue, 'sent'); assert.equal(c.sent.length, 5);
  c.setNow(Date.parse('2026-12-22T15:00:00Z')); assert.equal((await c.svc.tick()).digest, 'skipped');                                                                              // 20:30 IST – outside window
  const clean = setup({ db: mkDb({ 'wb_reports/WB-3': REPORTS['wb_reports/WB-3'] }), now: Date.parse('2026-12-22T04:35:00Z') }); await ready(clean); assert.equal((await clean.svc.tick()).overdue, 'nothing overdue'); assert.equal(clean.sent.length, 1);
});

test('tick records a Gmail failure without throwing and retries within the window; not-configured is a no-op', async () => {
  const none = setup(); assert.equal((await none.svc.tick()).reason, 'not configured');
  const c = setup({ now: Date.parse('2026-12-22T02:35:00Z') }); await ready(c); let fail = true; const orig = c.svc;
  const svc2 = createService({ db: c.db, secrets: c.secrets, now: () => Date.parse('2026-12-22T02:35:00Z'), transportFactory: () => ({ verify: async () => {}, sendMail: async () => { if (fail) throw new Error('smtp down'); c.sent.push(1); } }) });
  let r = await svc2.tick(); assert.match(r.error, /smtp down/); assert.match((await svc2.status()).lastError, /smtp down/);
  fail = false; r = await svc2.tick(); assert.equal(r.digest, 'sent'); assert.equal((await svc2.status()).lastError, null); void orig;
});

test('disabled switches and missing recipients send nothing', async () => {
  const c = setup({ now: Date.parse('2026-12-22T04:35:00Z') }); await ready(c, { digest: { enabled: false }, overdue: { enabled: false } }); assert.deepEqual([(await c.svc.tick()).digest, (await c.svc.tick()).overdue], ['skipped', 'skipped']);
  const e = setup(); await e.svc.setPin({ pin: 'correct-horse' }); await e.svc.saveSettings({ pin: 'correct-horse', config: { senderEmail: 's@gmail.com' } }); await e.svc.savePassword({ pin: 'correct-horse', appPassword: 'abcdefghijklmnop' });
  await assert.rejects(e.svc.sendNow({ pin: 'correct-horse', kind: 'digest' }), /at least one Top Management/);
});

test('new-incident alert: first run ignores old reports, then one e-mail per new report batch, no identity, no repeats, retries after failure', async () => {
  const db = mkDb(REPORTS), c = setup({ db, now: T0 }); await ready(c);
  // 08:30 IST: WB-5 (1 h old) is older than 10 min -> baseline only
  assert.equal((await c.svc.alertNew()).sent, 0); assert.equal(c.sent.length, 0);
  // a new high report arrives 2 minutes later
  c.setNow(T0 + 120000); db.store.set('wb_reports/WB-9', { id: 'WB-9', title: 'SECRET TITLE NINE', description: 'SECRET DESCRIPTION', empName: 'Reporter Name', category: 'Safety', plantName: 'Plant 3', severity: 'high', status: 'new', date: new Date(T0 + 60000).toISOString() });
  let r = await c.svc.alertNew(); assert.equal(r.sent, 1); assert.equal(c.sent.length, 1);
  const m = c.sent[0]; assert.match(m.subject, /New high incident reported – WB-9/); assert.deepEqual(m.to.split(', '), ['ceo@acme.com', 'cfo@acme.com']);
  assert.match(m.html, /border-radius:26px/); assert.match(m.html, /WB-9/); assert.match(m.html, /Plant 3/); assert.doesNotMatch(m.html, /SECRET|Reporter Name|E77/);
  assert.equal((await c.svc.alertNew()).sent, 0); assert.equal(c.sent.length, 1, 'no repeat');
  // two more at once -> one e-mail; resolved one is not alerted
  c.setNow(T0 + 600000); db.store.set('wb_reports/WB-10', { id: 'WB-10', category: 'HR', plantName: 'Plant 1', severity: 'low', status: 'new', date: new Date(T0 + 500000).toISOString() });
  db.store.set('wb_reports/WB-11', { id: 'WB-11', category: 'HR', plantName: 'Plant 1', severity: 'medium', status: 'new', date: new Date(T0 + 510000).toISOString() }); db.store.set('wb_reports/WB-12', { id: 'WB-12', category: 'HR', plantName: 'P', severity: 'low', status: 'resolved', date: new Date(T0 + 520000).toISOString() });
  r = await c.svc.alertNew(); assert.equal(r.sent, 2); assert.equal(c.sent.length, 2); assert.match(c.sent[1].subject, /2 new incident reports/);
  // Gmail failure: recorded, not marked as sent, retried on the next tick
  c.setNow(T0 + 900000); db.store.set('wb_reports/WB-13', { id: 'WB-13', category: 'HR', plantName: 'P', severity: 'low', status: 'new', date: new Date(T0 + 800000).toISOString() });
  let fail = true; const svc2 = createService({ db, secrets: c.secrets, now: () => T0 + 900000, transportFactory: () => ({ verify: async () => {}, sendMail: async mm => { if (fail) throw new Error('smtp down'); c.sent.push(mm); } }) });
  r = await svc2.alertNew(); assert.match(r.error, /smtp down/); assert.match((await svc2.status()).lastError, /smtp down/);
  fail = false; r = await svc2.alertNew(); assert.equal(r.sent, 1); assert.equal((await svc2.status()).lastError, null); assert.ok((await svc2.status()).lastAlertAt);
});

test('new-incident alert can be switched off; sample alert uses the latest report', async () => {
  const c = setup(); await ready(c, { newCase: { enabled: false } }); assert.equal((await c.svc.alertNew()).skipped, true);
  const s = await c.svc.sendNow({ pin: 'correct-horse', kind: 'alert' }); assert.equal(s.sent, true); assert.match(c.sent.at(-1).subject, /^\[Sample\] 🚨 New low incident reported – WB-5/);
  assert.equal((await setup({ db: mkDb({}) }).svc.status()).lastAlertAt, null);
});
