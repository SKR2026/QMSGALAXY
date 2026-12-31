'use strict';
// Starter library, demo data, backup/restore, Start Fresh, scheduled reminders.
const crypto = require('crypto');
const { COL, ROLES, STATUS } = require('../core/constants');
const u = require('../core/util');
const { bump } = require('../core/cache');
const periods = require('../core/periods');
const c = require('./common');
const masters = require('./masters');
const { createAssignments } = require('./assignments');
const workflow = require('./workflow');
const { showcase, inChunks } = require('./demo-showcase');
const { notify, retryFailed, submissionRows, sendDigests } = require('./notify');
const catalogue = require('./catalogue');
const esgCatalogue = require('./catalogue-esg');

// set: 'standard' (starter library) or 'graphs' (data KPIs behind the E, S and G graph list).
async function loadLibrary(ctx, { set = 'standard' } = {}) {
  c.requireRole(ctx, ROLES.SUPER);
  const graphs = u.oneOf(set, ['standard', 'graphs'], 'Library') === 'graphs';
  const existing = await ctx.store.query(COL.kpis);
  const have = new Set(existing.map((k) => k.code));
  let added = 0;
  for (const k of graphs ? esgCatalogue : catalogue) if (!have.has(k.code)) { await masters.saveKpi(ctx, k); added++; }
  // Put earlier hazardous / non-hazardous waste KPIs into their pie chart; nothing else is changed.
  for (const k of await ctx.store.query(COL.kpis)) {
    const charts = esgCatalogue.EXISTING_CHARTS[k.code];
    if (graphs && charts && !(k.charts || []).length) await ctx.store.set(COL.kpis, k.id, { ...k, charts });
  }
  return { added };
}

/* ---------- Demo data (every record flagged isDemo and named DEMO) ---------- */
const DEMO_KPIS = [['ENV-003', 100000], ['ENV-009', 5000], ['ENV-014', 75], ['ENV-018', 0], ['SOC-006', 400], ['SOC-009', 1], ['SOC-004', 15], ['GOV-001', null], ['GOV-012', 60], ['GOV-015', 0]];

async function generateDemo(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const password = u.str(d.password, 'Demo user password', { max: 60 });
  if (password.length < 8) throw u.bad('Use a demo password of at least 8 characters.');
  // "refresh" replaces the demo records; genuine records are never touched.
  if (d.refresh === true) await clearDemo(ctx);
  else if ((await ctx.store.query(COL.plants, { isDemo: true })).length) throw u.bad('Demo data already exists. Use "Reload demo data", or clear it with Start Fresh.');
  const company = await c.companySettings(ctx);
  const plants = [];
  for (const [code, name, location] of [['DEMO-PUN', 'DEMO Pune Works', 'Pune'], ['DEMO-CHE', 'DEMO Chennai Unit', 'Chennai'], ['DEMO-VAD', 'DEMO Vadodara Plant', 'Vadodara']]) {
    const { id } = await masters.savePlant(ctx, { code, name, location, headName: 'Demo Plant Head', isDemo: true });
    plants.push({ id, code });
  }
  const mk = async (key, name, roles, plantIds) => {
    const user = { employeeId: `DEMO-${key}`, name, email: `${key.toLowerCase()}@demo.example.com`, roles, plantIds, isDemo: true, password, department: 'Demo' };
    const { id } = await masters.saveUser(ctx, user);
    return { id, name, roles, plantIds, email: user.email, isDemo: true, active: true };
  };
  const people = [];
  for (const p of plants) {
    const s = p.code.slice(5);
    people.push({ plant: p, maker: await mk(`MAKER-${s}`, `Demo Maker ${s}`, [ROLES.MAKER], [p.id]), checker: await mk(`CHECKER-${s}`, `Demo Checker ${s}`, [ROLES.CHECKER], [p.id]) });
  }
  await mk('MGMT', 'Demo Management', [ROLES.MGMT], []);
  await mk('PLANTADMIN', 'Demo Plant Admin', [ROLES.PLANT], [plants[0].id]);

  const kpis = [];
  for (const [code, target] of DEMO_KPIS) {
    const base = catalogue.find((k) => k.code === code);
    const { id } = await masters.saveKpi(ctx, { ...base, code: `DEMO-${code}`, name: `DEMO ${base.name}`, target, isDemo: true, evidenceRequired: false });
    kpis.push({ ...base, id, target });
  }
  const fy = company.fiscalYearStart;
  const thisMonth = u.todayIST(ctx.now()).slice(0, 7);
  const months = [-4, -3, -2, -1].map((n) => periods.addMonths(thisMonth, n));
  const items = [];
  for (const { plant, maker, checker } of people) {
    for (const k of kpis) for (const m of months) {
      items.push({ plantId: plant.id, kpiId: k.id, makerId: maker.id, checkerId: checker.id, periodKey: m, dueDate: `${periods.addMonths(m, 1)}-10`, target: k.target });
    }
  }
  await createAssignments(ctx, { items, silent: true });

  // Demo entries go through the real workflow functions, acting as the demo users.
  let i = 0, latestCount = 0;
  const factor = (n) => 0.78 + ((n * 37) % 40) / 100;
  for (const { plant, maker, checker } of people) {
    const as = (user) => ({ ...ctx, user });
    for (const k of kpis) for (const [mi, m] of months.entries()) {
      i++;
      const id = `${plant.id}_${k.id}_${m}`;
      const latest = mi === months.length - 1;
      // Older months are approved; the latest month is spread across every stage.
      const stage = !latest ? 'approved' : ['notstarted', 'draft', 'submitted', 'checked', 'returned', 'approved'][latestCount++ % 6];
      if (stage === 'notstarted') continue;
      const f = factor(i);
      let value, inputs;
      if (k.formula) {
        const base = k.code === 'SOC-009' ? { lti: i % 3 === 0 ? 1 : 0, man_hours: 500000 } : { [k.inputs[0].key]: Math.round((k.target || 50) * f), [k.inputs[1].key]: 100 };
        inputs = base;
      } else if (k.valueType === 'boolean') value = i % 11 === 0 ? 'No' : 'Yes';
      else value = k.target === 0 ? (i % 7 === 0 ? 1 : 0) : Math.round(k.target * f);
      await workflow.saveEntry(as(maker), { id, value, inputs, remarks: 'DEMO entry' });
      if (stage === 'draft') continue;
      await workflow.submit(as(maker), { id });
      if (stage === 'submitted') continue;
      let s = await ctx.store.get(COL.submissions, id);
      if (stage === 'returned') { await workflow.checkerDecision(as(checker), { id, rev: s.rev, decision: 'return', remarks: 'DEMO: please attach the meter reading sheet.' }); continue; }
      await workflow.checkerDecision(as(checker), { id, rev: s.rev, decision: 'approve', remarks: 'DEMO verified' });
      if (stage === 'checked') continue;
      s = await ctx.store.get(COL.submissions, id);
      await workflow.adminDecision(ctx, { id, rev: s.rev, decision: 'approve' });
    }
  }
  // Sample entries are all made today, so date most of them before their due date for the "By due date" figure.
  const sent = (await ctx.store.query(COL.submissions, { isDemo: true })).filter((x) => x.submittedAt);
  await inChunks(sent.map((x, n) => ({ ...x, submittedAt: n % 6 === 0 ? x.submittedAt : `${x.dueDate}T05:00:00.000Z` })), (x) => ctx.store.set(COL.submissions, x.id, x));
  const more = await showcase(ctx, { people, fyStart: fy, firstWorkflowMonth: months[0],
    existing: await Promise.all(kpis.map(async (k) => ({ ...(await ctx.store.get(COL.kpis, k.id)), id: k.id, code: k.code }))) });
  await c.audit(ctx, 'DEMO_GENERATE', { next: { plants: plants.length, assignments: items.length, ...more } });
  return { plants: plants.length, assignments: items.length, ...more, logins: ['maker-pun', 'checker-pun', 'mgmt', 'plantadmin'].map((x) => `${x}@demo.example.com`) };
}

/* ---------- Backup and restore ---------- */
const BACKUP_COLS = ['plants', 'users', 'kpis', 'assignments', 'schedules', 'periods', 'submissions', 'versions', 'approvals', 'documents', 'audit', 'company', 'system', 'imports', 'notifications', 'factors', 'brsr', 'targets'];

async function createBackup(ctx) {
  c.requireRole(ctx, ROLES.SUPER);
  const data = {};
  for (const key of BACKUP_COLS) data[COL[key]] = await ctx.store.query(COL[key]);
  const id = u.newId();
  const body = Buffer.from(JSON.stringify({ format: 'esg-backup-1', createdAt: ctx.now().toISOString(), data }));
  await ctx.files.save(`backups/${id}.json`, body, 'application/json');
  await ctx.store.set(COL.backups, id, { createdBy: ctx.user.id, createdAt: ctx.now().toISOString(), size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex') });
  await c.audit(ctx, 'BACKUP_CREATE', { recordId: id });
  // Large backups stay in Storage only (callable responses are limited to about 10 MB).
  return { id, name: `esg-backup-${ctx.now().toISOString().slice(0, 10)}.json`, base64: body.length < 6e6 ? body.toString('base64') : null };
}

// Used by scripts/restore-backup.mjs. Audit records are only added, never overwritten.
async function restore(ctx, backup) {
  if (backup?.format !== 'esg-backup-1') throw u.bad('Not an ESG backup file.');
  let count = 0;
  for (const [name, docs] of Object.entries(backup.data)) {
    for (const d of docs) {
      if (name === COL.audit) { try { await ctx.store.create(name, d.id, d); count++; } catch (e) { if (e.code !== 'already-exists' && e.code !== 6) throw e; } }
      else { await ctx.store.set(name, d.id, d); count++; }
    }
  }
  await bump(ctx.store);
  return { count };
}

/* ---------- Start Fresh ---------- */
const PHRASE = { demo: 'CLEAR DEMO DATA', full: 'RESET ALL DATA' };

// Deletes in parallel groups, so that large clean-ups finish within the time limit.
async function wipe(ctx, key, match = () => true) {
  const found = (await ctx.store.query(COL[key])).filter(match);
  await inChunks(found, async (d) => {
    if (key === 'documents') await ctx.files.delete(d.path);
    await ctx.store.delete(COL[key], d.id);
  });
  return found.length;
}
async function clearDemo(ctx) {
  const demo = (x) => x.isDemo === true;
  for (const key of ['submissions', 'versions', 'approvals', 'documents', 'assignments', 'schedules', 'brsr', 'targets', 'factors', 'plants', 'kpis']) await wipe(ctx, key, demo);
  await wipe(ctx, 'notifications', (x) => x.demo === true);
  await removeUsers(ctx, demo);
}
async function removeUsers(ctx, match) {
  for (const user of await ctx.store.query(COL.users)) {
    if (user.roles.includes(ROLES.SUPER) || !match(user)) continue; // Super Admin access is always preserved
    await ctx.auth.deleteUser(user.id);
    await ctx.store.delete(COL.users, user.id);
  }
}

async function startFresh(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const mode = u.oneOf(d.mode, ['demo', 'full'], 'Reset option');
  if (d.confirm !== PHRASE[mode]) throw u.bad(`Type "${PHRASE[mode]}" exactly to confirm.`);
  if (!ctx.authTime || ctx.now() / 1000 - ctx.authTime > 300) throw u.conflict('For safety, sign out, sign in again and retry within 5 minutes.');
  const opt = d.options || {};
  await c.audit(ctx, 'RESET_START', { next: { mode, options: opt } });
  const removed = {};
  if (mode === 'demo') {
    const demo = (x) => x.isDemo === true;
    for (const key of ['submissions', 'versions', 'approvals', 'documents']) removed[key] = await wipe(ctx, key, demo);
    removed.notifications = await wipe(ctx, 'notifications', (x) => x.demo === true);
    removed.brsr = await wipe(ctx, 'brsr', demo);
    removed.targets = await wipe(ctx, 'targets', demo);
    // Assignments whose entries are gone either get a fresh blank record or are removed.
    if (opt.assignments !== false) { removed.assignments = await wipe(ctx, 'assignments', demo); await wipe(ctx, 'schedules', demo); }
    else for (const a of await ctx.store.query(COL.assignments, { isDemo: true })) {
      await ctx.store.set(COL.submissions, a.id, { ...a, status: STATUS.NOT_STARTED, value: null, inputs: {}, remarks: '', documentIds: [], version: 0, rev: 0, updatedAt: ctx.now().toISOString() });
    }
    if (opt.demoMasters) {
      if (opt.assignments === false) throw u.bad('Demo assignments must be removed along with demo plants, users and KPIs.');
      await removeUsers(ctx, demo);
      removed.plants = await wipe(ctx, 'plants', demo);
      removed.kpis = await wipe(ctx, 'kpis', demo);
      removed.factors = await wipe(ctx, 'factors', demo);
    }
  } else {
    const [backup] = d.backupId ? [await ctx.store.get(COL.backups, d.backupId)] : [null];
    if (!backup || ctx.now() - new Date(backup.createdAt) > 15 * 60e3) throw u.conflict('Take a fresh backup (less than 15 minutes old) before a complete reset.');
    if ((opt.plants || opt.kpis || opt.users) && !opt.assignments) throw u.bad('Removing plants, users or KPIs also requires removing assignments.');
    for (const key of ['submissions', 'versions', 'approvals', 'documents', 'notifications', 'imports', 'brsr', 'targets']) removed[key] = await wipe(ctx, key);
    if (opt.assignments) { removed.assignments = await wipe(ctx, 'assignments'); await wipe(ctx, 'schedules'); }
    else for (const a of await ctx.store.query(COL.assignments)) {
      await ctx.store.set(COL.submissions, a.id, { ...a, status: STATUS.NOT_STARTED, value: null, inputs: {}, remarks: '', documentIds: [], version: 0, rev: 0, updatedAt: ctx.now().toISOString() });
    }
    if (opt.users) await removeUsers(ctx, () => true);
    if (opt.plants) {
      removed.plants = await wipe(ctx, 'plants');
      for (const x of await ctx.store.query(COL.users)) await ctx.store.set(COL.users, x.id, { ...x, plantIds: [] });
    }
    if (opt.kpis) { removed.kpis = await wipe(ctx, 'kpis'); removed.factors = await wipe(ctx, 'factors'); }
    if (opt.periods) removed.periods = await wipe(ctx, 'periods');
    if (opt.company) removed.company = await wipe(ctx, 'company');
  }
  await c.audit(ctx, 'RESET_COMPLETE', { next: { mode, removed } });
  return { removed };
}

/* ---------- Daily reminders ---------- */
async function daily(ctx) {
  const sys = await c.systemSettings(ctx);
  const today = u.todayIST(ctx.now());
  const soon = u.todayIST(new Date(ctx.now().getTime() + sys.reminderDaysBefore * 86400e3));
  // Only records still waiting for the Maker are read.
  const waiting = async () => (await Promise.all([STATUS.NOT_STARTED, STATUS.DRAFT, STATUS.RETURNED_BY_CHECKER, STATUS.RETURNED_BY_ADMIN]
    .map((status) => ctx.store.query(COL.submissions, { isDemo: false, status })))).flat();
  const [subs, plants, kpis, users] = await Promise.all([waiting(), ctx.store.query(COL.plants), ctx.store.query(COL.kpis), ctx.store.query(COL.users)]);
  const P = c.byId(plants), K = c.byId(kpis), U = c.byId(users);
  let sent = 0;
  for (const s of subs) {
    if (!U.get(s.makerId)?.active) continue;
    const late = s.dueDate < today;
    if (!late && s.dueDate > soon) continue;
    const bucket = late ? `overdue:${Math.floor((Date.parse(today) - Date.parse(s.dueDate) - 1) / 86400e3 / sys.overdueEveryDays)}` : 'upcoming';
    await notify(ctx, {
      eventKey: `${bucket}:${s.id}:${s.dueDate}`, recordId: s.id, user: U.get(s.makerId), subject: late ? 'Overdue submission' : 'Submission due soon',
      intro: late ? 'This KPI submission is past its due date.' : 'This KPI submission is due soon.',
      rows: submissionRows(s, P.get(s.plantId), K.get(s.kpiId)), action: 'Enter and submit the data.',
      queue: { title: late ? 'Overdue submission' : 'Submission due soon', entryStatus: s.status, reminder: true,
        line: `${late ? 'Overdue' : 'Due soon'}: ${K.get(s.kpiId)?.code} ${K.get(s.kpiId)?.name} | ${P.get(s.plantId)?.name} | ${s.periodLabel} | due ${s.dueDate}` },
    });
    sent++;
  }
  await sendDigests(ctx, { reminder: true });
  await retryFailed(ctx);
  return { considered: sent };
}

module.exports = { loadLibrary, generateDemo, createBackup, restore, startFresh, daily, PHRASE };
