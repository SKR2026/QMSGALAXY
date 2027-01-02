'use strict';
// Fuel totals read from VEMS (the vehicle expense app, a separate Firebase project) and filled
// into this app's open monthly entries as drafts. VEMS is only ever read, never written.
const { COL, ROLES, STATUS, MAKER_EDITABLE, STATUS_LABEL } = require('../core/constants');
const u = require('../core/util');
const periods = require('../core/periods');
const c = require('./common');

const FUELS = ['Diesel', 'Petrol', 'CNG'];
const OWNERS = ['Company Owned', 'Leased', 'Employee Owned', 'Transporter / Vendor'];
// VEMS records litres (diesel, petrol) and kg (CNG).
const FACTOR = { Diesel: { l: 1, litre: 1, litres: 1, kl: 0.001 }, Petrol: { l: 1, litre: 1, litres: 1, kl: 0.001 }, CNG: { kg: 1, mt: 0.001 } };
const round = (n) => Math.round(n * 10000) / 10000;

const settings = async (ctx) => ({ projectId: 'skr-mom', plants: {}, kpis: {}, owners: ['Company Owned', 'Leased'], auto: false,
  ...((await ctx.store.get(COL.system, 'vems')) || {}) });

async function open(ctx, projectId) {
  if (!ctx.vems) throw u.bad('The VEMS link is not available here.');
  return ctx.vems(projectId);
}
async function read(ctx, projectId, fn) {
  try {
    return await fn(await open(ctx, projectId));
  } catch (e) {
    if (e.code === 'invalid-argument') throw e;
    if (e.code === 7 || /PERMISSION_DENIED|permission/i.test(e.message)) throw u.bad(`ESG is not yet allowed to read the VEMS project "${projectId}". Run the one-time access command in Cloud Shell, wait 5 minutes and try again.`);
    throw u.bad(`VEMS could not be read: ${e.message.slice(0, 200)}`);
  }
}

// Settings, and the VEMS plants to match them with.
async function status(ctx) {
  c.requireRole(ctx, ROLES.SUPER);
  const config = await settings(ctx);
  try {
    return { config, owners: OWNERS, vemsPlants: await read(ctx, config.projectId, (v) => v.plants()), error: '' };
  } catch (e) {
    return { config, owners: OWNERS, vemsPlants: [], error: e.message };
  }
}

async function save(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  const projectId = u.str(d.projectId, 'VEMS project ID', { max: 30 });
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) throw u.bad('The VEMS project ID is not valid.');
  const [plants, kpis] = await Promise.all([ctx.store.query(COL.plants), ctx.store.query(COL.kpis)]);
  const P = c.byId(plants), K = c.byId(kpis);
  const pairs = Object.entries(d.plants || {}).filter(([, id]) => id);
  if (pairs.some(([, id]) => !P.has(id) || P.get(id).isDemo)) throw u.bad('Choose an ESG plant from the list.');
  const chosen = {};
  for (const fuel of FUELS) {
    const id = d.kpis?.[fuel];
    if (!id) continue;
    const kpi = K.get(id);
    if (!kpi || kpi.isDemo || kpi.formula || (kpi.valueType || 'number') !== 'number') throw u.bad(`Choose a number KPI for ${fuel}.`);
    if (!FACTOR[fuel][String(kpi.unit).toLowerCase()]) throw u.bad(`${fuel}: the KPI unit must be ${fuel === 'CNG' ? 'kg or MT' : 'L or KL'}, not ${kpi.unit}.`);
    chosen[fuel] = id;
  }
  if (new Set(Object.values(chosen)).size < Object.keys(chosen).length) throw u.bad('Each fuel needs its own KPI.');
  const owners = [].concat(d.owners || []).filter((x) => OWNERS.includes(x));
  if (!owners.length) throw u.bad('Tick at least one vehicle ownership type.');
  const doc = { projectId, plants: Object.fromEntries(pairs), kpis: chosen, owners, auto: !!d.auto };
  const previous = await ctx.store.get(COL.system, 'vems');
  await ctx.store.set(COL.system, 'vems', doc);
  await c.audit(ctx, 'VEMS_SETTINGS', { recordId: 'vems', previous, next: doc });
  return { ok: true };
}

// Monthly totals per ESG plant and fuel, and the records that were left out with the reason.
async function totals(ctx, config, month) {
  const [vemsPlants, vehicles, expenses] = await read(ctx, config.projectId, (v) => Promise.all([v.plants(), v.vehicles(), v.expenses(`${month}-01`, `${month}-31`)]));
  const V = c.byId(vehicles), P = c.byId(vemsPlants);
  const sums = new Map(), left = new Map();
  const leave = (why) => left.set(why, (left.get(why) || 0) + 1);
  for (const e of expenses) {
    const vehicle = V.get(e.vehicleId);
    // The category is the fuel; the general category "Fuel" takes the vehicle's fuel type.
    if (e.category !== 'Fuel' && !FUELS.includes(e.category)) continue;
    const fuel = FUELS.includes(e.category) ? e.category : vehicle?.fuel;
    if (!vehicle) { leave('Vehicle no longer in VEMS'); continue; }
    if (!FUELS.includes(fuel)) { leave(`Fuel type ${fuel || 'not set'} is not imported`); continue; }
    const owner = vehicle.ownerType || 'Company Owned';
    if (!config.owners.includes(owner)) { leave(`${owner} vehicle`); continue; }
    const qty = Number(e.fuelQty);
    if (!(qty > 0)) { leave('No fuel quantity'); continue; }
    const vemsPlant = e.plantId || vehicle.plantId;
    const plantId = config.plants[vemsPlant];
    if (!plantId) { leave(`VEMS plant ${P.get(vemsPlant)?.name || 'unknown'} is not matched`); continue; }
    if (!config.kpis[fuel]) { leave(`No KPI chosen for ${fuel}`); continue; }
    const key = `${plantId}|${fuel}`;
    const sum = sums.get(key) || { plantId, fuel, qty: 0, count: 0 };
    sum.qty += qty; sum.count++;
    sums.set(key, sum);
  }
  return { sums: [...sums.values()], left: [...left].map(([reason, count]) => ({ reason, count })) };
}

// What may happen to one entry. A typed figure and a submitted or approved record are never replaced.
function decide(s, value) {
  if (!s) return 'No monthly assignment for this plant and KPI';
  if (!s.makerId) return 'Past record, not changed';
  if (!MAKER_EDITABLE.includes(s.status)) return `${STATUS_LABEL[s.status]}, not changed (has ${s.value})`;
  if (s.value === value) return 'Already up to date';
  if (s.value !== null && !(s.source === 'VEMS' && s.value === s.vemsValue)) return `Typed figure ${s.value} kept`;
  return '';
}

async function run(ctx, config, month, dryRun) {
  const today = u.todayIST(ctx.now()).slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '') || month >= today) throw u.bad('Choose a month that has ended.');
  const { sums, left } = await totals(ctx, config, month);
  const [plants, kpis] = await Promise.all([ctx.store.query(COL.plants), ctx.store.query(COL.kpis)]);
  const P = c.byId(plants), K = c.byId(kpis);
  const rows = [];
  let written = 0;
  for (const sum of sums) {
    const kpi = K.get(config.kpis[sum.fuel]);
    const factor = kpi && FACTOR[sum.fuel][String(kpi.unit).toLowerCase()];
    const row = { plant: P.get(sum.plantId)?.name || sum.plantId, fuel: sum.fuel, quantity: round(sum.qty), count: sum.count, kpi: kpi?.code || '', unit: kpi?.unit || '', value: null };
    rows.push(row);
    if (!factor) { row.result = 'The chosen KPI or its unit has changed. Save the settings again.'; continue; }
    const value = row.value = round(sum.qty * factor);
    const found = (await ctx.store.query(COL.submissions, { kpiId: kpi.id, plantId: sum.plantId }))
      .find((s) => !s.isDemo && s.periodStart === month && s.periodEnd === month);
    const why = decide(found, value);
    if (why || dryRun) { row.result = why || 'Will be filled as a draft'; continue; }
    await ctx.store.transaction(async (tx) => {
      const s = await tx.get(COL.submissions, found.id);
      const now = decide(s, value);
      if (now) { row.result = now; return; }
      const at = ctx.now().toISOString();
      const note = `Imported from VEMS: ${sum.count} fuel record(s), ${round(sum.qty)} ${sum.fuel === 'CNG' ? 'kg' : 'L'}`;
      tx.set(COL.submissions, s.id, { ...s, value, inputs: {}, source: 'VEMS', vemsValue: value, enteredBy: 'VEMS import', loggedAt: at, loggedBy: ctx.user?.id || 'system',
        remarks: !s.remarks || s.remarks.startsWith('Imported from VEMS') ? note : s.remarks,
        status: s.status === STATUS.NOT_STARTED ? STATUS.DRAFT : s.status, rev: s.rev + 1, updatedAt: at });
      c.auditTx(ctx, tx, 'DATA_UPDATE', { plantId: s.plantId, recordId: s.id, previous: { value: s.value }, next: { value, source: 'VEMS' } });
      row.result = 'Filled as a draft';
      written++;
    });
  }
  return { month, rows, left, written };
}

async function importMonth(ctx, d) {
  c.requireRole(ctx, ROLES.SUPER);
  return run(ctx, await settings(ctx), d.month, !!d.dryRun);
}

// Daily: last month's drafts follow VEMS until somebody types over them or submits them.
async function autoImport(ctx) {
  const config = await settings(ctx);
  if (!config.auto) return { skipped: true };
  const month = periods.addMonths(u.todayIST(ctx.now()).slice(0, 7), -1);
  const out = await run(ctx, config, month, false);
  return { month, written: out.written };
}

module.exports = { status, save, importMonth, autoImport };
