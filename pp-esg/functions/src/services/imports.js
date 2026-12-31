'use strict';
// Excel templates and bulk import (users, KPIs, assignments, KPI data).
// Flow: upload -> preview with row-numbered errors -> confirm (the file is validated again).
const ExcelJS = require('exceljs');
const { COL, ROLES, MAKER_EDITABLE } = require('../core/constants');
const u = require('../core/util');
const c = require('./common');
const masters = require('./masters');
const { createAssignments } = require('./assignments');
const workflow = require('./workflow');
const past = require('./history');

const TEMPLATES = {
  plants: { roles: [ROLES.SUPER], columns: ['Plant Code*', 'Plant Name*', 'Location*', 'Plant Head', 'Status (Active/Inactive)'] },
  history: { roles: [ROLES.SUPER], columns: ['Plant Code*', 'KPI Code*', 'Reporting Period* (2025-04, FY2025-Q1, FY2025)', 'Value', 'Formula inputs (name=number; name=number)', 'Target', 'Remarks', 'Maker Email', 'Checker Email'] },
  users: { roles: [ROLES.SUPER], columns: ['Employee ID*', 'Employee Name*', 'Email ID*', 'Plant (codes, comma separated)', 'Department', 'Designation', 'Role* (maker, checker, management, plantadmin)', 'Reporting Manager', 'Status (Active/Inactive)'] },
  kpis: { roles: [ROLES.SUPER], columns: ['KPI Code*', 'KPI Name*', 'Category* (E/S/G)', 'Subcategory', 'Description', 'Unit*', 'Value Type (number/percent/boolean/text)', 'Formula', 'Frequency', 'Target', 'Better When (higher/lower)', 'Consolidation (sum/average/last/formula/none)', 'Plant Codes (blank = all)', 'Mandatory (Yes/No)', 'Document Required (Yes/No)', 'Status (Active/Inactive)', 'Framework', 'BRSR Reference'] },
  assignments: { roles: [ROLES.SUPER], columns: ['Plant Code*', 'KPI Code*', 'Maker Email*', 'Checker Email*', 'Reporting Period* (2026-04, FY2026-Q1, FY2026)', 'Due Date* (YYYY-MM-DD)', 'Target'] },
  data: { roles: [ROLES.SUPER, ROLES.MAKER], columns: ['Record ID (do not change)*', 'Plant', 'KPI Code', 'KPI Name', 'Period', 'Unit', 'Value', 'Formula inputs (name=number; name=number)', 'Remarks'] },
};
const spec = (ctx, type) => {
  const t = TEMPLATES[type];
  if (!t) throw u.bad('Unknown template.');
  c.requireRole(ctx, ...t.roles);
  return t;
};

// A Maker's own open entries; for the Super Admin, anyone's.
async function openEntries(ctx, f = {}) {
  const who = c.isSuper(ctx.user) ? f.makerId : ctx.user.id;
  const lists = await Promise.all(MAKER_EDITABLE.map((status) => ctx.store.query(COL.submissions, { status, ...(who ? { makerId: who } : {}) })));
  const subs = lists.flat().filter((s) => s.makerId && s.checkerId && (!f.plantId || s.plantId === f.plantId) && c.canSee(ctx.user, s));
  const [plants, kpis, users] = await Promise.all([ctx.store.query(COL.plants), ctx.store.query(COL.kpis), ctx.store.query(COL.users)]);
  const P = c.byId(plants), K = c.byId(kpis), U = c.byId(users);
  return subs.map((s) => ({ s, plant: P.get(s.plantId), kpi: K.get(s.kpiId), maker: U.get(s.makerId) }))
    .sort((a, b) => a.plant.name.localeCompare(b.plant.name) || a.s.periodStart.localeCompare(b.s.periodStart) || a.kpi.code.localeCompare(b.kpi.code));
}
// A row left without any figure is simply not imported.
const unfilled = (v) => !v[6] && !list(v[7]).some((p) => p.split('=')[1]?.trim());

async function template(ctx, { type, plantId, makerId, demo }) {
  const t = spec(ctx, type);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(t.columns);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } };
  ws.columns.forEach((col, i) => { col.width = Math.max(16, t.columns[i].length + 2); });
  if (type === 'history') {
    ws.getColumn(3).numFmt = '@'; // keep periods as typed
    const codes = wb.addWorksheet('Codes');
    codes.addRow(['Plant Code', 'Plant', '', 'KPI Code', 'KPI', 'Unit', 'Formula inputs']);
    const plants = await ctx.store.query(COL.plants), kpis = await ctx.store.query(COL.kpis);
    for (let n = 0; n < Math.max(plants.length, kpis.length); n++) {
      const p = plants[n], k = kpis[n];
      codes.addRow([p?.code, p?.name, '', k?.code, k?.name, k?.unit, k?.inputs.map((x) => x.key).join('; ')]);
    }
    codes.columns.forEach((col) => { col.width = 22; });
  }
  if (type === 'data') {
    ws.getCell(1, 10).value = 'Maker (information)';
    ws.getColumn(10).width = 24;
    const entries = (await openEntries(ctx, { plantId, makerId })).filter((e) => !c.isSuper(ctx.user) || !!e.s.isDemo === !!demo);
    for (const { s, plant, kpi, maker } of entries.slice(0, 500)) {
      ws.addRow([s.id, plant.name, kpi.code, kpi.name, s.periodLabel, kpi.unit, s.value ?? '', kpi.inputs.map((i) => `${i.key}=${s.inputs[i.key] ?? ''}`).join('; '), s.remarks, maker?.name]);
    }
  }
  return { name: `template-${type}.xlsx`, base64: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64') };
}

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') return cellText(v.result ?? v.text ?? v.richText?.map((r) => r.text).join('') ?? '');
  return String(v).trim();
}
async function readRows(base64, columns) {
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (!buf.length || buf.length > 2 * 1024 * 1024) throw u.bad('Upload an .xlsx file under 2 MB.');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw u.bad('This is not a readable .xlsx file.'); }
  const ws = wb.worksheets[0];
  if (!ws) throw u.bad('The workbook is empty.');
  const norm = (s) => cellText(s).replace(/\s*[*(].*$/, '').toLowerCase();
  const wrong = columns.filter((h, i) => norm(ws.getRow(1).getCell(i + 1).value) !== norm(h));
  if (wrong.length) throw u.bad(`Columns do not match the template. Expected: ${wrong.map((w) => w.replace(/\s*[*(].*$/, '')).join(', ')}.`);
  const out = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const cells = columns.map((_, i) => cellText(row.getCell(i + 1).value));
    if (cells.some(Boolean)) out.push({ row: n, cells });
  });
  if (!out.length) throw u.bad('No data rows found.');
  if (out.length > 500) throw u.bad('Import at most 500 rows at a time.');
  return out;
}

const yes = (v) => !/^(no|n|false|inactive)$/i.test(v);
const list = (v) => v.split(/[,;]/).map((x) => x.trim()).filter(Boolean);

// Each parser returns {items:[{row,payload,summary}], errors:[{row,message}]}
async function parse(ctx, type, data, demo) {
  const items = [], errors = [];
  const [plants, users, kpis] = await Promise.all([ctx.store.query(COL.plants), ctx.store.query(COL.users), ctx.store.query(COL.kpis)]);
  const plantByCode = new Map(plants.map((p) => [p.code, p]));
  const plantIds = (v) => list(v).map((code) => { const p = plantByCode.get(u.slug(code)); if (!p) throw u.bad(`Unknown plant code "${code}".`); return p.id; });
  const seen = new Map();
  const unique = (key, row, label) => { if (seen.has(key)) throw u.bad(`Duplicate ${label}: also on row ${seen.get(key)}.`); seen.set(key, row); };
  const open = type === 'data' ? new Map((await openEntries(ctx)).map((e) => [e.s.id, e])) : null;

  const pastData = type === 'history' ? await past.context(ctx) : null;

  for (const { row, cells: v } of data) {
    if (type === 'data' && unfilled(v)) continue;
    try {
      let payload, summary;
      if (type === 'history') {
        ({ item: payload, summary } = past.parseRow(ctx, pastData, v));
      } else if (type === 'plants') {
        payload = { code: u.slug(u.str(v[0], 'Plant code', { max: 20 })), name: u.str(v[1], 'Plant name'), location: u.str(v[2], 'Location'), headName: v[3], active: yes(v[4]) };
        unique(payload.code, row, 'plant code');
        if (plantByCode.has(payload.code)) throw u.bad(`Plant code ${payload.code} already exists.`);
        summary = `${payload.code} — ${payload.name}, ${payload.location}`;
      } else if (type === 'users') {
        const mail = u.email(v[2]);
        const roles = list(v[6].toLowerCase());
        if (roles.includes(ROLES.SUPER) || roles.includes(ROLES.DEV)) throw u.bad('Create Super Admins and the Developer one at a time, not by upload.');
        payload = { employeeId: u.str(v[0], 'Employee ID'), name: u.str(v[1], 'Employee name'), email: mail, plantIds: plantIds(v[3]), department: v[4], designation: v[5], roles, reportingManager: v[7], active: yes(v[8]) };
        if (!roles.length) throw u.bad('Role is required.');
        roles.forEach((r) => u.oneOf(r, Object.values(ROLES), 'Role'));
        if (roles.some((r) => r !== ROLES.MGMT) && !payload.plantIds.length) throw u.bad('Plant is required for this role.');
        unique(`e:${mail}`, row, 'email'); unique(`i:${payload.employeeId.toLowerCase()}`, row, 'Employee ID');
        if (users.some((x) => x.email === mail)) throw u.bad('A user with this email already exists.');
        if (users.some((x) => x.employeeId.toLowerCase() === payload.employeeId.toLowerCase())) throw u.bad('This Employee ID already exists.');
        summary = `${payload.name} <${mail}> — ${roles.join(', ')}`;
      } else if (type === 'kpis') {
        payload = { code: v[0], name: v[1], category: v[2].toUpperCase().charAt(0), subcategory: v[3], description: v[4], unit: v[5], valueType: v[6].toLowerCase() || 'number', formula: v[7],
          frequency: v[8].toLowerCase().replace(/[^a-z]/g, '') || 'monthly', target: v[9], direction: v[10].toLowerCase() || 'higher', aggregation: v[11].toLowerCase() || undefined,
          plantIds: plantIds(v[12]), mandatory: yes(v[13]), evidenceRequired: /^(yes|y|true)$/i.test(v[14]), active: yes(v[15]), framework: v[16] || 'Custom', brsrRef: v[17] };
        payload.unit = masters.pickUnit(await masters.currentUnits(ctx), payload.unit);
        const clean = masters.cleanKpi(payload);
        unique(clean.code, row, 'KPI code');
        if (kpis.some((k) => k.code === clean.code)) throw u.bad(`KPI code ${clean.code} already exists.`);
        summary = `${clean.code} — ${clean.name}`;
      } else if (type === 'assignments') {
        const plant = plantByCode.get(u.slug(v[0])); if (!plant) throw u.bad(`Unknown plant code "${v[0]}".`);
        const kpi = kpis.find((k) => k.code === u.slug(v[1])); if (!kpi) throw u.bad(`Unknown KPI code "${v[1]}".`);
        const person = (m, l) => { const x = users.find((y) => y.email === m.toLowerCase()); if (!x) throw u.bad(`${l} email "${m}" not found.`); return x.id; };
        payload = { row, plantId: plant.id, kpiId: kpi.id, makerId: person(v[2], 'Maker'), checkerId: person(v[3], 'Checker'), periodKey: v[4], dueDate: v[5], target: v[6] };
        unique(`${plant.id}|${kpi.id}|${v[4]}`, row, 'assignment');
        await createAssignments(ctx, { items: [payload], dryRun: true });
        summary = `${plant.code} | ${kpi.code} | ${v[4]} | due ${v[5]}`;
      } else {
        const e = open.get(v[0]);
        if (!e) throw u.bad('Record ID is unknown, not open to you, or locked after submission.');
        unique(v[0], row, 'record');
        const inputs = Object.fromEntries(list(v[7]).map((p) => p.split('=').map((x) => x.trim())));
        payload = { id: v[0], value: v[6], inputs, remarks: v[8] };
        const { value } = workflow.computeValue(e.kpi, payload, { complete: true });
        summary = `${e.plant.code} | ${e.kpi.code} | ${e.s.periodLabel} = ${value}`;
      }
      items.push({ row, payload, summary });
    } catch (e) {
      if (!e.code) throw e;
      errors.push({ row, message: e.details?.[0]?.message || e.message });
    }
  }
  return { items, errors };
}

async function preview(ctx, { type, base64 }) {
  const t = spec(ctx, type);
  const { items, errors } = await parse(ctx, type, await readRows(base64, t.columns));
  return { valid: items.map(({ row, summary }) => ({ row, summary })), errors };
}

// Imports only when every row is valid. Data rows follow the normal workflow and locking.
// The app sends "from" and "count" to take a few rows at a time and show progress. The first call
// checks the whole file; later ones check only their own rows.
async function commit(ctx, { type, base64, fileName, submit, approve, job, from, count }) {
  const t = spec(ctx, type);
  const data = await readRows(base64, t.columns);
  const batched = count !== undefined && type !== 'assignments';
  const start = batched ? Math.max(0, Math.trunc(Number(from)) || 0) : 0;
  const end = batched ? Math.min(data.length, start + Math.min(100, Math.max(1, Math.trunc(Number(count)) || 20))) : data.length;
  const slice = data.slice(start, end);
  let { items, errors } = await parse(ctx, type, start ? slice : data);
  if (errors.length && !start) throw u.bad('Fix the errors and upload again. Nothing was imported.', errors);
  const rows = new Set(slice.map((r) => r.row));
  items = items.filter((i) => rows.has(i.row));
  const failures = errors.map(({ row, message }) => ({ row, message }));
  let imported = 0;
  if (type === 'assignments') imported = (await createAssignments(ctx, { items: items.map((i) => i.payload) })).count;
  else {
    for (const { row, payload } of items) {
      try {
        if (type === 'history') await past.save(ctx, payload);
        else if (type === 'plants') await masters.savePlant(ctx, payload);
        else if (type === 'users') await masters.saveUser(ctx, payload);
        else if (type === 'kpis') await masters.saveKpi(ctx, payload);
        else {
          await workflow.saveEntry(ctx, payload);
          if (approve && c.isSuper(ctx.user)) {
            try { await workflow.approveDirect(ctx, { id: payload.id }); }
            catch (e) { failures.push({ row, message: `Saved as draft, not approved: ${e.message}` }); }
          } else if (submit) {
            try { await workflow.submit(ctx, { id: payload.id }); }
            catch (e) { failures.push({ row, message: `Saved as draft, not submitted: ${e.message}` }); }
          }
        }
        imported++;
      } catch (e) { failures.push({ row, message: e.message }); }
    }
  }
  // One history record for the whole file, added to after each batch.
  const id = batched && /^[\w-]{8,64}$/.test(job || '') ? `${ctx.user.id}_${job}` : u.newId();
  const before = start ? await ctx.store.get(COL.imports, id) : null;
  const record = { type, fileName: u.str(fileName, 'File name', { required: false }), rows: (before?.rows || 0) + items.length + errors.length,
    imported: (before?.imported || 0) + imported, failures: [...(before?.failures || []), ...failures], userId: ctx.user.id, userName: ctx.user.name, timestamp: ctx.now().toISOString() };
  await ctx.store.set(COL.imports, id, record);
  const next = end < data.length ? end : null;
  if (next === null) await c.audit(ctx, 'DATA_IMPORT', { recordId: id, next: { type, imported: record.imported, failed: record.failures.length } });
  return { imported, failures, next, total: data.length };
}

async function history(ctx) {
  const all = await ctx.store.query(COL.imports, c.isSuper(ctx.user) ? {} : { userId: ctx.user.id });
  return all.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 100);
}

module.exports = { template, preview, commit, history, TEMPLATES };
